#!/usr/bin/env python3
"""review.py — run a list of review items through Investigate, with code deciding what counts.

Security assurance plan, step 6b. Generic: what to review is in the items and the kind
descriptors the mission supplies; this script only orchestrates and checks.

    python3 review.py --items items.jsonl --kinds <dir> --state <dir> --reference <name>
                      [--max-calls 40]

For each item, in order:
  1. Due?     skipped when a stored verdict exists and no file it depends on (the item's own and
              those its answer cited) has changed at the reference copy's commit. A change to
              the review's instructions, the producer's facts or this script never brings a
              verdict back, nor does its age: unchanged code is not reviewed twice.
  2. One Investigate run with the kind's skill, schema and question, and the item's briefing.
  3. An investigation cut short answers from what it had: that answer is kept, marked with what
     it did not finish, when it settles the question and code accepts its citations (below);
     otherwise it is incomplete, asked once more on the next run, then set aside.
     A positive answer (the kind's `positive` rule) is accepted by code: every cited file and
     line exists at the commit and every quote is found within three lines of its line; above
     low severity a reproduction is required. Accepted, it is a finding: a lead for the agent,
     who verifies it by reading the code. An unresolved answer (the kind's `unresolved` values)
     is asked once more on the next run, then set aside; it is never a verdict.
  4. A negative answer is re-checked when the item is selected (--recheck-bands, or a
     --recheck-negatives share chosen by a hash of the item and the commit): a second
     investigation, told that the first found nothing, looks for what it missed. A re-check
     that finds an accepted positive makes the item `disputed`, a lead carrying both answers.
     The false positive costs the agent a reading; the false negative would never be seen.
  5. The verdict is stored with its dependencies (each with its hash at the commit), so the
     next run can tell what changed.

Writes, under --state: verdicts.json (the store), ledger.jsonl (every item examined, appended),
runs/<stamp>/findings.json and summary.json (its `stoppedBy` is the limit that ended the run, empty
when it reached every item; its `notReviewed` lists the items without a verdict). Prints the
summary, without that list. Stops starting new
investigations once --max-calls, the time or the day's budget is reached, the Tool API
refuses one for a spend cap, or three in a row have failed (the provider down or out of credit);
the items left are recorded as deferred.

One run at a time per state: a run holds an exclusive lock on <state>/.lock, and a run that
finds it held stops at once (exit 0, saying so). A store that no longer parses is kept aside
(verdicts.json.corrupt-<stamp>) and every verdict that still parses is recovered; the others are
reviewed again as new items.
"""
import argparse
import fcntl
import hashlib
import json
import os
import re
import sys
import time

import work_queue
from dataclasses import dataclass, field
from evidence import (REFERENCE_ROOT, Reference, ReferenceNotReady, accept, file_hash,  # noqa: F401
                      load_reference, text_hash)

RISKS = ("boundary", "platform", "ordinary")
# How long to wait for the reference copy after a machine restart, as the producers do.
REFERENCE_WAIT_SECONDS = 300


# ── Kinds and items ──────────────────────────────────────────────────────────


@dataclass
class Kind:
    kind: str
    question: str  # a template: {field} from the item's facts
    skill: str
    schema: dict
    risk: str  # "boundary" | "platform" | "ordinary"
    positive_field: str
    positive_values: list
    # Values of the positive field that settle nothing (e.g. "could-not-establish").
    unresolved_values: list = field(default_factory=list)
    # The instruction given to the investigator that re-checks a negative answer.
    recheck_skill: str | None = None
    severity_field: str | None = None
    reproduction_field: str | None = None
    evidence_field: str = "evidence"
    max_turns: int | None = None  # the investigation's turn budget; Investigate's default if unset
    max_usd: float | None = None  # what one investigation may spend; Investigate's default if unset



KIND_KEYS = {"kind", "question", "skill", "schema", "risk", "positive", "unresolved",
             "recheck_skill", "severity_field", "reproduction_field", "evidence_field",
             "max_turns", "max_usd"}


def load_kinds(directory: str) -> dict:
    kinds = {}
    for name in sorted(os.listdir(directory)):
        if not name.endswith(".json"):
            continue
        with open(os.path.join(directory, name), encoding="utf-8") as f:
            d = json.load(f)
        unknown = sorted(set(d) - KIND_KEYS)
        if unknown:
            raise ValueError(f"{name}: unknown fields {unknown}")
        if d.get("risk") not in RISKS:
            raise ValueError(f"{name}: risk must be one of {sorted(RISKS)}")
        pos = d["positive"]
        # A skill path may be relative to the descriptor's folder (a team skill's own files).
        for key in ("skill", "recheck_skill"):
            if d.get(key) and not os.path.isabs(d[key]):
                d[key] = os.path.normpath(os.path.join(directory, d[key]))
        kinds[d["kind"]] = Kind(
            kind=d["kind"], question=d["question"], skill=d["skill"], schema=d["schema"],
            risk=d["risk"], positive_field=pos["field"], positive_values=pos["values"],
            unresolved_values=d.get("unresolved", []), recheck_skill=d.get("recheck_skill"),
            severity_field=d.get("severity_field"), reproduction_field=d.get("reproduction_field"),
            evidence_field=d.get("evidence_field", "evidence"), max_turns=d.get("max_turns"),
            max_usd=d.get("max_usd"),
        )
    return kinds


def load_items(path: str) -> list:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


# ── Fingerprints ─────────────────────────────────────────────────────────────


def dependencies(ref: Reference, item: dict, cited: list) -> list:
    """The files a verdict depends on (the item's own and those its answer cites), each with its
    hash at the commit. Only the code and configuration under review count: a change to the
    review's own instructions, to the producer's facts or to the pipeline never brings a verdict
    back."""
    files = sorted(set(item.get("deps", {}).get("files", [])) | set(cited))
    return [{"dep": f"file:{p}", "hash": file_hash(ref, p)} for p in files]


def changed(ref: Reference, item: dict, stored: dict) -> str | None:
    """The first file the stored verdict depends on whose content differs now, or a file the item
    now depends on that the verdict did not; None when the code under review is unchanged.
    Entries of other kinds in older stores are ignored."""
    recorded = set()
    for d in stored.get("deps", []):
        name = d["dep"]
        if not name.startswith("file:"):
            continue
        recorded.add(name[5:])
        if file_hash(ref, name[5:]) != d["hash"]:
            return name
    for p in sorted(set(item.get("deps", {}).get("files", [])) - recorded):
        return f"file:{p}"
    return None


def due(ref, item, stored) -> str | None:
    """Why the item must be reviewed now, or None to skip it."""
    if not stored:
        return "new"
    what = changed(ref, item, stored)
    return f"changed: {what}" if what else None


# ── The pipeline ─────────────────────────────────────────────────────────────

@dataclass
class Budget:
    max_calls: int
    used: int = 0
    # time.monotonic() after which no investigation starts, so a run ends (and is recorded)
    # before the job's wall-clock limit kills it.
    deadline: float | None = None
    # Money: the day's spend against its budget (work_queue.DaySpend), and this run's.
    day: "work_queue.DaySpend | None" = None
    spent_usd: float = 0.0
    stopped: str = ""  # which limit refused the last take: calls | time | daily budget | spend cap
    # Set when the Tool API refuses an investigation for a spend cap: no further one is started.
    halted: str = ""
    # What all of one item's investigations together may cost; None = no item limit.
    item_usd: float | None = None
    # Investigations that failed one after another: past MAX_FAILURES_IN_A_ROW the cause is not the
    # item (the model provider is down or out of credit, the Tool API unreachable), so the run
    # stops starting them.
    failures_in_a_row: int = 0

    def take(self, n: int = 1) -> bool:
        if self.halted:
            self.stopped = self.halted
        elif self.used + n > self.max_calls:
            self.stopped = "calls"
        elif self.deadline is not None and time.monotonic() >= self.deadline:
            self.stopped = "time"
        elif self.day is not None and self.day.exhausted(time.time()):
            self.stopped = "daily budget"
        else:
            self.used += n
            return True
        return False

    def charge(self, usd: float) -> None:
        self.spent_usd += usd
        if self.day is not None:
            self.day.add(usd, time.time())


@dataclass
class Outcome:
    item_id: str
    status: str  # skipped | deferred | held | negative | finding | disputed | rejected | unresolved | incomplete | set-aside | over-budget | failed
    reason: str = ""
    answer: dict | None = None
    problems: list = field(default_factory=list)
    cost_usd: float = 0.0
    # For a negative selected for a re-check: done | deferred | incomplete | unresolved | failed |
    # rejected. Only `done` counts towards the false-negative rate.
    recheck: str = ""
    # For a disputed item: the first investigation's negative answer (`answer` is the re-check's).
    first_answer: dict | None = None
    # A lead from an investigation cut short: what it did not finish.
    incomplete: str = ""


def is_positive(kind: Kind, answer: dict) -> bool:
    return answer.get(kind.positive_field) in kind.positive_values


def is_unresolved(kind: Kind, answer: dict) -> bool:
    return answer.get(kind.positive_field) in kind.unresolved_values


@dataclass
class Recheck:
    """Which negative answers get a second investigation: every one in `bands`, and `share`
    percent of the rest, chosen by a hash of the item and the commit (reproducible)."""
    share: int = 0
    bands: frozenset = frozenset()

    def selects(self, item: dict, commit: str) -> bool:
        if str(item.get("band", "")) in self.bands:
            return True
        digest = hashlib.sha256(f"{item['id']}@{commit}".encode()).hexdigest()
        return int(digest[:8], 16) % 100 < self.share


class Incomplete(Exception):
    """An investigation that ran out of time, turns or money. It still carries the answer written
    from what it had: when that answer settles the question and its citations check out, it is
    kept (`kept_answer`), with what it did not finish."""

    def __init__(self, message: str, answer: dict | None = None):
        super().__init__(message)
        self.answer = answer


def kept_answer(kind, ref, e: Incomplete) -> dict | None:
    """The answer of an investigation cut short, when it settles the question (positive or
    negative, not unresolved) and code accepts every citation, at least one: told to answer from
    what it had, the investigator answered and showed where it looked; only the rest of its
    checks were not finished. An unresolved or uncited answer cut short settles nothing."""
    a = e.answer
    if isinstance(a, dict) and not is_unresolved(kind, a) and not accept(ref, kind, a):
        return a
    return None


class OverBudget(Exception):
    """The item's budget cannot cover its next investigation: no verdict, until something changes."""


# Investigate's own default cap; an item budget never gives one investigation more than this.
INVESTIGATE_DEFAULT_USD = 0.5
# Less than this left for an item is not enough to start an investigation worth having.
MIN_INVESTIGATION_USD = 0.05


COST_IN_ERROR = re.compile(r"\(cost_usd ([0-9.eE+-]+)\)\s*$")


def cost_of_error(e: Exception) -> float:
    """Investigate puts the cost of a failed investigation at the end of its error."""
    m = COST_IN_ERROR.search(str(e))
    try:
        return float(m.group(1)) if m else 0.0
    except ValueError:
        return 0.0


def review_item(item, kind, ref, investigate, budget, recheck=None) -> tuple:
    """(Outcome, the answer to store or None); the outcome carries what its investigations cost."""
    before = budget.spent_usd
    try:
        outcome, answer = _review_item(item, kind, ref, investigate, budget,
                                       (recheck or Recheck()).selects(item, ref.commit))
    except Incomplete as e:  # never stored: the next run asks again
        outcome, answer = Outcome(item["id"], "incomplete", str(e)[:500]), None
    except OverBudget as e:  # stored as a marker: not asked again until something changes
        outcome, answer = Outcome(item["id"], "over-budget", str(e)[:500]), None
    outcome.cost_usd = round(budget.spent_usd - before, 6)
    return outcome, answer


def _charged(investigate, budget):
    """Investigate, with every call's cost charged to the budget, whether it answered or failed."""
    def call(**kw):
        try:
            out = investigate(**kw)
        except Exception as e:
            budget.charge(cost_of_error(e))
            raise
        budget.charge(float(out.get("cost_usd", 0) or 0))
        return out
    return call


def _review_item(item, kind, ref, investigate, budget, recheck: bool) -> tuple:
    iid = item["id"]
    question = kind.question.format(**item.get("facts", {}))
    investigate = _charged(investigate, budget)
    start = budget.spent_usd

    def cap(stage):
        """This investigation's money cap: the kind's, within what is left of the item's budget."""
        own = kind.max_usd
        if budget.item_usd is None:
            return own
        left = budget.item_usd - (budget.spent_usd - start)
        if left < MIN_INVESTIGATION_USD:
            raise OverBudget(f"the item's ${budget.item_usd} budget was spent before the {stage} "
                             f"(${round(budget.spent_usd - start, 4)} so far)")
        return round(min(own or INVESTIGATE_DEFAULT_USD, left), 4)

    def ask(briefing, stage="investigation"):
        extra = {"max_turns": kind.max_turns} if kind.max_turns else {}
        usd = cap(stage)
        if usd:
            extra["max_usd"] = usd
        out = investigate(question=question, answer_schema=kind.schema, skill_file=kind.skill,
                          briefing=briefing, reference=ref.name,
                          call_id=call_id_of(iid, ref.commit, stage), **extra)
        if out.get("incomplete"):
            inc = out["incomplete"]
            raise Incomplete(f"{stage} ran out of {inc.get('reason')}: {inc.get('note', '')}",
                             out.get("answer"))
        return out["answer"]

    if not budget.take():
        return Outcome(iid, "deferred", f"budget: {budget.stopped}"), None
    try:
        first = ask(briefing_of(item, ref))
    except Incomplete as e:
        budget.failures_in_a_row = 0
        kept = kept_answer(kind, ref, e)
        if kept is None:
            raise
        status = "finding" if is_positive(kind, kept) else "negative"
        return Outcome(iid, status, answer=kept, incomplete=str(e)[:500]), kept
    except OverBudget:
        raise
    except Exception as e:  # an investigation that fails is recorded, never fatal to the run
        if refused(e, budget):
            return Outcome(iid, "deferred", f"budget: {budget.stopped}"), None
        return failed(iid, e, budget), None
    budget.failures_in_a_row = 0
    if is_unresolved(kind, first):
        return Outcome(iid, "unresolved", f"{kind.positive_field}: {first.get(kind.positive_field)}",
                       answer=first), None
    if is_positive(kind, first):
        problems = accept(ref, kind, first)
        if problems:
            return Outcome(iid, "rejected", "acceptance", answer=first, problems=problems), first
        return Outcome(iid, "finding", answer=first), first
    if not recheck:
        return Outcome(iid, "negative", answer=first), first
    return _recheck(item, kind, ref, budget, ask, first)


# Failed investigations in a row after which a run starts no other.
MAX_FAILURES_IN_A_ROW = 3


def note_failure(e: Exception, budget: Budget) -> None:
    """One more investigation failed; the third in a row halts the run."""
    budget.failures_in_a_row += 1
    if budget.failures_in_a_row >= MAX_FAILURES_IN_A_ROW and not budget.halted:
        budget.halted = (f"{MAX_FAILURES_IN_A_ROW} investigations failed in a row, "
                         f"the last: {str(e)[:200]}")


def failed(iid: str, e: Exception, budget: Budget) -> "Outcome":
    note_failure(e, budget)
    return Outcome(iid, "failed", str(e)[:300])


def refused(e: Exception, budget: Budget) -> bool:
    """A spend-cap refusal from the Tool API (magi_tool.Refused): the investigation was never
    started, and none will be until the cap is raised, so the run stops starting them."""
    if not getattr(e, "refused", False):
        return False
    budget.halted = "spend cap"
    budget.stopped = budget.halted
    return True


def call_id_of(iid: str, commit: str | None, stage: str) -> str:
    """The name of one investigation within the run: a run restarted after a crash asks it again
    under the same name, and the Tool API continues it or returns its answer at no cost."""
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", str(iid))[:80]
    return f"{safe}:{(commit or 'none')[:12]}:{re.sub(r'[^a-z-]', '_', stage)[:20]}"


def briefing_of(item: dict, ref) -> str:
    """The item's briefing; when it was written at another commit than the reference copy's
    (`commit`, set by the producer), a line saying how to read the code as the briefing shows it."""
    text = item.get("briefing", "")
    at = item.get("commit")
    if at and at != ref.commit:
        text = (f"The repository is at a later commit than this briefing (`{at[:12]}`): read a file as "
                f"the briefing shows it with `git show {at[:12]}:<path>`.\n\n{text}")
    return text


def _recheck(item, kind, ref, budget, ask, first) -> tuple:
    """A second investigation of a negative answer, told to look for what the first missed. The
    negative stands unless the re-check finds a positive that code accepts."""
    iid = item["id"]
    if not budget.take():
        return Outcome(iid, "negative", f"re-check not run: budget: {budget.stopped}",
                       answer=first, recheck="deferred"), first
    instruction = ""
    if kind.recheck_skill and os.path.exists(kind.recheck_skill):
        with open(kind.recheck_skill, encoding="utf-8") as f:
            instruction = f.read().strip()
    briefing = (f"{briefing_of(item, ref)}\n\n## A re-check\n\n{instruction}\n\n"
                f"The earlier investigation's answer:\n\n```json\n{json.dumps(first, indent=2)}\n```")
    try:
        second = ask(briefing, stage="re-check")
    except Incomplete as e:
        lead = kept_answer(kind, ref, e)
        if lead is None or not is_positive(kind, lead):
            return Outcome(iid, "negative", f"re-check stopped: {str(e)[:300]}", answer=first,
                           recheck="incomplete"), first
        return Outcome(iid, "disputed", "the re-check, cut short, found what the first did not",
                       answer=lead, recheck="done", first_answer=first,
                       incomplete=str(e)[:500]), lead
    except OverBudget as e:
        return Outcome(iid, "negative", f"re-check stopped: {str(e)[:300]}", answer=first,
                       recheck="incomplete"), first
    except Exception as e:
        if refused(e, budget):
            return Outcome(iid, "negative", f"re-check not run: budget: {budget.stopped}",
                           answer=first, recheck="deferred"), first
        note_failure(e, budget)
        return Outcome(iid, "negative", f"re-check failed: {str(e)[:300]}", answer=first,
                       recheck="failed"), first
    if is_unresolved(kind, second):
        return Outcome(iid, "negative", "the re-check could not establish an answer",
                       answer=first, recheck="unresolved"), first
    if not is_positive(kind, second):
        return Outcome(iid, "negative", answer=first, recheck="done"), first
    problems = accept(ref, kind, second)
    if problems:
        return Outcome(iid, "negative", "the re-check's positive did not pass acceptance",
                       answer=first, problems=problems, recheck="rejected"), first
    return Outcome(iid, "disputed", "the re-check found what the first investigation did not",
                   answer=second, recheck="done", first_answer=first), second


def cited_files(kind: Kind, answer: dict | None) -> list:
    if not answer:
        return []
    return [e["file"] for e in answer.get(kind.evidence_field) or []
            if isinstance(e, dict) and isinstance(e.get("file"), str)]


# Outcomes that leave an item on the to-do list for the next run.
LEFT = ("deferred", "incomplete", "unresolved", "failed", "held")
# Outcomes the agent is told about: leads to verify by reading the code.
LEADS = ("finding", "disputed")
# Answers that settle nothing: asked once more, then set aside.
RETRIED = ("incomplete", "unresolved")
# Stored markers (no verdict) that keep an item out of the runs until something it depends on
# changes or the agent pins it.
SET_ASIDE = ("over-budget", "set-aside")
# An item that comes back incomplete or unresolved this many times in a row is set aside: asking
# again would spend the same money for the same answer, and wake the agent every run.
MAX_INCOMPLETE = 2


def _why_again(stored, pinned: bool) -> str | None:
    """Why an unchanged item with a marker is due anyway: a retry after one incomplete or
    unresolved answer, or a pin after it was set aside."""
    status = (stored or {}).get("status")
    if status in RETRIED and stored.get("attempts", 1) < MAX_INCOMPLETE:
        return f"retry after {status}"
    if status in SET_ASIDE and pinned:
        return f"pinned after {status}"
    return None


def _marker(ref, kind, item, now, status, why, attempts=None) -> dict:
    m = {"kind": kind.kind, "status": status, "answer": None, "commit": ref.commit,
         "reviewedAt": now, "why": why, "deps": dependencies(ref, item, [])}
    if attempts is not None:
        m["attempts"] = attempts
    return m


def run(items, kinds, ref, store, investigate, budget, now, save=None,
        overrides=None, seen=None, recheck=None) -> list:
    """Reviews the due items in the queue's order (work_queue.order); `save(store)` after each
    new verdict, so a run cut short keeps them."""
    outcomes, due_items = [], []
    for item in items:
        kind = kinds.get(item.get("kind"))
        if kind is None:
            outcomes.append(Outcome(item.get("id", "?"), "failed", f"unknown kind {item.get('kind')!r}"))
            continue
        stored = store.get(item["id"])
        why = due(ref, item, stored)
        if why is None:
            pinned = (overrides or {}).get(item["id"], {}).get("pin") == "top"
            why = _why_again(stored, pinned)
        if why is None:
            outcomes.append(Outcome(item["id"], "skipped", "unchanged"))
        else:
            due_items.append((item, why))
    overrides = overrides or {}
    work, held = work_queue.order(due_items, overrides, seen or {}, now)
    for item, why in held:
        outcomes.append(Outcome(item["id"], "held", overrides[item["id"]]["reason"][:300]))
    for item, why in work:
        kind = kinds[item["kind"]]
        outcome, answer = review_item(item, kind, ref, investigate, budget, recheck)
        outcome.reason = outcome.reason or why
        if outcome.status in RETRIED:
            prior = store.get(item["id"]) or {}
            again = why.startswith("retry after ")
            attempts = prior.get("attempts", 1) + 1 if again else 1
            if attempts >= MAX_INCOMPLETE:
                outcome.reason = (f"{outcome.status} {attempts} times in a row; "
                                  f"{outcome.reason}")[:500]
                outcome.status = "set-aside"
            store[item["id"]] = _marker(ref, kind, item, now, outcome.status, outcome.reason,
                                        attempts)
            if save is not None:
                save(store)
        elif outcome.status == "over-budget":
            store[item["id"]] = _marker(ref, kind, item, now, "over-budget", outcome.reason)
            if save is not None:
                save(store)
        elif answer is not None:
            store[item["id"]] = {
                "kind": kind.kind, "status": outcome.status, "answer": answer,
                "commit": ref.commit, "reviewedAt": now, "why": why,
                "deps": dependencies(ref, item, cited_files(kind, answer)),
                **({"recheck": outcome.recheck} if outcome.recheck else {}),
                **({"firstAnswer": outcome.first_answer} if outcome.first_answer else {}),
                **({"incomplete": outcome.incomplete} if outcome.incomplete else {}),
            }
            if save is not None:
                save(store)
        outcomes.append(outcome)
    return outcomes


# ── Command line ─────────────────────────────────────────────────────────────


def not_reviewed(outcomes, store) -> list:
    """The items this run leaves without a verdict: those left for the next run, those whose
    answer's citations failed, and those an earlier run set aside (this one skipped them)."""
    without = (*LEFT, *SET_ASIDE, "rejected")
    now = {o.item_id: (store.get(o.item_id, {}).get("status", "") if o.status == "skipped"
                       else o.status) for o in outcomes}
    return [{"item": i, "status": s} for i, s in now.items() if s in without]


def recheck_counts(outcomes) -> dict:
    """Re-checks run and how many found what the first investigation missed: their ratio is the
    false-negative rate, the measure of whether the share re-checked is enough."""
    done = sum(1 for o in outcomes if o.recheck == "done")
    disputed = sum(1 for o in outcomes if o.status == "disputed")
    return {"rechecked": done, "disputed": disputed,
            "falseNegativeRate": round(disputed / done, 3) if done else None,
            "recheckNotRun": sum(1 for o in outcomes if o.recheck and o.recheck != "done")}


def _write_json(path: str, value) -> None:
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(value, f, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


# A top-level entry of the store as json.dump(indent=1) writes it: one space, the key, the value.
_STORE_ENTRY = re.compile(r'^ ("(?:[^"\\]|\\.)*"): ', re.M)


def load_store(path: str, now: float) -> tuple:
    """(store, a note when it had to be recovered). A store that does not parse (two runs once
    wrote it at the same time) is kept aside, and each entry that still parses on its own and
    looks like a verdict is recovered; the others are reviewed again as new."""
    if not os.path.exists(path):
        return {}, None
    with open(path, encoding="utf-8") as f:
        text = f.read()
    try:
        return json.loads(text), None
    except ValueError as e:
        problem = str(e)
    aside = f"{path}.corrupt-{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime(now))}"
    os.replace(path, aside)
    decoder, store, entries = json.JSONDecoder(), {}, 0
    for m in _STORE_ENTRY.finditer(text):
        entries += 1
        try:
            key = json.loads(m.group(1))
            value, _ = decoder.raw_decode(text, m.end())
        except ValueError:
            continue
        if isinstance(value, dict) and "status" in value and key not in store:
            store[key] = value
    _write_json(path, store)
    return store, (f"the store did not parse ({problem}); kept aside as {os.path.basename(aside)}; "
                   f"recovered {len(store)} of about {entries} verdicts, the rest are reviewed again")


def hold_state(state_dir: str):
    """The state's lock, held until the process ends; None when another run holds it."""
    f = open(os.path.join(state_dir, ".lock"), "a")  # noqa: SIM115 — held for the run's life
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        f.close()
        return None
    return f


def main(argv: list, investigate=None, reference_root: str = REFERENCE_ROOT) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--items", required=True)
    ap.add_argument("--kinds", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--reference", required=True)
    ap.add_argument("--max-calls", type=int, default=40)
    ap.add_argument("--max-minutes", type=float, default=None,
                    help="start no investigation after this many minutes; the rest is deferred")
    ap.add_argument("--max-usd-per-day", type=float, default=None,
                    help="start no investigation once today's spend (UTC) reaches this; the rest is deferred")
    ap.add_argument("--max-usd-per-item", type=float, default=None,
                    help="what all of one item's investigations may cost; past it the item is over-budget")
    ap.add_argument("--recheck-negatives", type=int, default=0, metavar="PERCENT",
                    help="share of negative answers investigated a second time (0-100)")
    ap.add_argument("--recheck-bands", default="",
                    help="comma-separated bands whose negative answers are always re-checked")
    ap.add_argument("--reference-root", default=reference_root, help=argparse.SUPPRESS)
    ap.add_argument("--reference-wait-seconds", type=float, default=REFERENCE_WAIT_SECONDS,
                    help=argparse.SUPPRESS)
    a = ap.parse_args(argv)
    if not 0 <= a.recheck_negatives <= 100:
        ap.error("--recheck-negatives must be between 0 and 100")
    recheck = Recheck(a.recheck_negatives,
                      frozenset(b.strip() for b in a.recheck_bands.split(",") if b.strip()))

    if investigate is None:
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..",
                                        "run-background", "scripts"))
        import magi_tool  # noqa: E402 — only when run as a real job
        investigate = magi_tool.investigate

    os.makedirs(a.state, exist_ok=True)
    lock = hold_state(a.state)
    if lock is None:
        print(f"review: another run is working {a.state}; this one stops (nothing reviewed)",
              file=sys.stderr)
        return 0
    store_path = os.path.join(a.state, "verdicts.json")
    store, recovered = load_store(store_path, time.time())
    if recovered:
        print(f"review: {recovered}", file=sys.stderr)
    try:
        ref = load_reference(a.reference, a.reference_root, a.reference_wait_seconds)
    except ReferenceNotReady as e:
        print(f"review: {e}; no item reviewed, the next run tries again", file=sys.stderr)
        return 3
    now = time.time()
    deadline = None if a.max_minutes is None else time.monotonic() + 60 * a.max_minutes
    day = work_queue.DaySpend.load(a.state, a.max_usd_per_day)
    budget = Budget(a.max_calls, deadline=deadline, day=day, item_usd=a.max_usd_per_item)
    items = load_items(a.items)
    seen = work_queue.first_seen(a.state, items, now)
    overrides, override_notes = work_queue.load_overrides(a.state)
    outcomes = run(items, load_kinds(a.kinds), ref, store, investigate,
                   budget, now, save=lambda s: _write_json(store_path, s),
                   overrides=overrides, seen=seen, recheck=recheck)
    _write_json(store_path, store)
    by_id = {i["id"]: i for i in items}
    left = [(by_id[o.item_id], o.status) for o in outcomes
            if o.status in LEFT and o.item_id in by_id]

    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))
    out_dir = os.path.join(a.state, "runs", stamp)
    os.makedirs(out_dir, exist_ok=True)
    findings = [o.__dict__ for o in outcomes if o.status in LEADS]
    _write_json(os.path.join(out_dir, "findings.json"), findings)
    counts = {}
    for o in outcomes:
        counts[o.status] = counts.get(o.status, 0) + 1
    summary = {"commit": ref.commit, "items": len(outcomes), "calls": budget.used,
               "maxCalls": budget.max_calls, "counts": counts, "findings": len(findings),
               "costUsd": round(budget.spent_usd, 4), "stoppedBy": budget.stopped,
               **recheck_counts(outcomes),
               "backlog": work_queue.backlog(left, seen, now, day, over_budget=sum(
                   1 for i in items if store.get(i["id"], {}).get("status") == "over-budget"),
                   set_aside=sum(
                   1 for i in items if store.get(i["id"], {}).get("status") == "set-aside")),
               **({"overrideNotes": override_notes} if override_notes else {}),
               **({"storeRecovered": recovered} if recovered else {})}
    # The list stays in the private state: the printed summary goes to a log every agent can read.
    _write_json(os.path.join(out_dir, "summary.json"),
                {**summary, "notReviewed": not_reviewed(outcomes, store)})
    with open(os.path.join(a.state, "ledger.jsonl"), "a", encoding="utf-8") as f:
        for o in outcomes:
            f.write(json.dumps({"run": stamp, "commit": ref.commit, "item": o.item_id,
                                "status": o.status, "reason": o.reason,
                                "problems": o.problems, "costUsd": o.cost_usd,
                                **({"recheck": o.recheck} if o.recheck else {}),
                                **({"incomplete": o.incomplete} if o.incomplete else {})}) + "\n")
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
