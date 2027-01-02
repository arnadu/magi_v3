"""review.py (security assurance plan, step 6b): offline, against a real git mirror in a
temporary folder laid out like a platform task's reference copy. Investigate is scripted."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "packages" / "skills" / "review-pipeline" / "scripts"
sys.path.insert(0, str(SCRIPTS))
import review  # noqa: E402

SCHEMA = {
    "type": "object",
    "required": ["verdict", "evidence"],
    "properties": {"verdict": {"enum": ["real", "false-positive"]}, "evidence": {"type": "array"}},
}
SOURCE = "\n".join(f"line {i}" for i in range(1, 30)) + "\nconst p = req.query.path;\n"


def git(*args, cwd):
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True,
                   env={**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
                        "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"})


class World:
    """A reference copy named 'repo' with one source file, the kinds, and a scripted Investigate."""

    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.work = tmp / "work"
        self.refroot = tmp / "reference"
        self.ref = self.refroot / "repo"
        self.work.mkdir()
        git("init", "-q", "-b", "main", cwd=self.work)
        (self.work / "src").mkdir()
        self.write("src/a.ts", SOURCE)
        self.write("src/b.ts", "other\n")
        self.ref.mkdir(parents=True)
        self.publish()
        self.kinds = tmp / "kinds"
        self.kinds.mkdir()
        (tmp / "SKILL.md").write_text("Triage the alert.")
        (tmp / "RECHECK.md").write_text("Look for what the first investigation missed.")
        self.kind("alert")
        self.answers = []
        self.calls = []

    def write(self, path, text):
        (self.work / path).write_text(text)

    def publish(self):
        """Commit the work tree and lay it out as git-mirror does."""
        git("add", "-A", cwd=self.work)
        git("commit", "-q", "--allow-empty", "-m", "c", cwd=self.work)
        commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=self.work, check=True,
                                capture_output=True, text=True).stdout.strip()
        shutil.rmtree(self.ref / "mirror.git", ignore_errors=True)
        git("clone", "-q", "--bare", str(self.work), str(self.ref / "mirror.git"), cwd=self.tmp)
        snap = self.ref / "snapshots" / commit
        if not snap.exists():
            shutil.copytree(self.work, snap, ignore=shutil.ignore_patterns(".git"))
        (self.ref / "status.json").write_text(json.dumps({"commit": commit}))
        self.commit = commit

    def kind(self, name, **over):
        d = {"kind": name, "question": "Is alert {number} real?", "skill": str(self.tmp / "SKILL.md"),
             "schema": SCHEMA, "risk": "boundary",
             "positive": {"field": "verdict", "values": ["real"]},
             "unresolved": ["could-not-establish"],
             "recheck_skill": str(self.tmp / "RECHECK.md"), **over}
        (self.kinds / f"{name}.json").write_text(json.dumps(d))

    def investigate(self, **kw):
        self.calls.append(kw)
        nxt = self.answers.pop(0) if self.answers else {"verdict": "false-positive", "evidence": []}
        if isinstance(nxt, Exception):
            raise nxt
        out = {"answer": nxt, "reference": {"name": "repo", "commit": self.commit}, "turns": 1}
        if isinstance(nxt, dict) and "incomplete" in nxt:
            out["answer"] = {k: v for k, v in nxt.items() if k != "incomplete"}
            out["incomplete"] = nxt["incomplete"]
        return out

    def run(self, items, now=1_000_000.0, max_calls=40, store=None, recheck=None):
        store = {} if store is None else store
        ref = review.load_reference("repo", str(self.refroot))
        out = review.run(items, review.load_kinds(str(self.kinds)), ref, store, self.investigate,
                         review.Budget(max_calls), now,
                         recheck=recheck)
        return out, store


REAL = {"verdict": "real", "evidence": [{"file": "src/a.ts", "line": 30, "quote": "req.query.path"}]}
FP = {"verdict": "false-positive", "evidence": [{"file": "src/a.ts", "line": 30, "quote": "req.query.path"}]}
ITEM = {"id": "cs-1", "kind": "alert", "facts": {"number": 1}, "briefing": "semgrep at src/a.ts:30"}


@pytest.fixture
def w(tmp_path):
    return World(tmp_path)


def test_an_unchanged_item_is_skipped_without_a_call(w):
    """work-item.verdict-stands: an unchanged item keeps its verdict and costs nothing."""
    w.answers = [FP]
    out, store = w.run([ITEM])
    assert out[0].status == "negative" and len(w.calls) == 1
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped" and len(w.calls) == 1


def test_a_change_to_a_cited_file_brings_it_back(w):
    """work-item.verdict-stands: a verdict is reviewed again when a file it depends on changes."""
    w.answers = [FP]
    _, store = w.run([ITEM])
    w.write("src/b.ts", "changed\n")  # not cited: still skipped
    w.publish()
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped"
    w.write("src/a.ts", SOURCE + "// edit\n")
    w.publish()
    w.answers = [FP]
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "negative" and out[0].reason == "changed: file:src/a.ts"


def test_a_changed_skill_or_kind_keeps_the_verdicts(w):
    """work-item.verdict-stands: rewording the review does not review unchanged code again."""
    w.answers = [FP]
    _, store = w.run([ITEM])
    (w.tmp / "SKILL.md").write_text("Triage the alert, better.")
    w.kind("alert", question="Is alert {number} a real defect?", max_turns=12)
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped" and len(w.calls) == 1


def test_changed_facts_keep_the_verdicts(w):
    """work-item.verdict-stands: what the producer says about an item is not the code."""
    w.answers = [FP]
    _, store = w.run([ITEM])
    out, _ = w.run([{**ITEM, "facts": {"number": 1, "rule": "renamed"}}], store=store)
    assert out[0].status == "skipped" and len(w.calls) == 1


def test_a_file_the_item_now_depends_on_brings_it_back(w):
    """work-item.verdict-stands: a verdict covers only the files it was given."""
    w.answers = [FP]
    _, store = w.run([ITEM])
    w.answers = [FP]
    out, _ = w.run([{**ITEM, "deps": {"files": ["src/b.ts"]}}], store=store)
    assert out[0].status == "negative" and out[0].reason == "changed: file:src/b.ts"


def test_a_changed_recheck_instruction_keeps_the_verdicts(w):
    w.answers = [FP]
    _, store = w.run([ITEM])
    (w.tmp / "RECHECK.md").write_text("Check the earlier answer's reasons.")
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped"


def test_an_old_verdict_on_unchanged_code_is_never_reviewed_again(w):
    """work-item.verdict-stands: no rotation by age."""
    w.answers = [FP]
    _, store = w.run([ITEM], now=0)
    out, _ = w.run([ITEM], now=400 * 86400, store=store)
    assert out[0].status == "skipped" and len(w.calls) == 1


def test_three_failures_in_a_row_stop_the_run(w):
    """attempt.failures-stop-the-run: a provider out of credit or down fails every item alike: after three in a row the run
    starts no other investigation, and the rest wait."""
    down = RuntimeError("Investigate: the model call failed (error): 402: out of credits")
    w.answers = [down, down, down]
    items = [{**ITEM, "id": f"cs-{i}"} for i in range(6)]
    out, _ = w.run(items)
    assert [o.status for o in out] == ["failed"] * 3 + ["deferred"] * 3 and len(w.calls) == 3
    assert out[3].reason.startswith("budget: 3 investigations failed in a row")


def test_a_failure_between_answers_does_not_stop_the_run(w):
    down = RuntimeError("Investigate: the answer did not match the schema")
    w.answers = [down, down, FP, down, down, FP]
    items = [{**ITEM, "id": f"cs-{i}"} for i in range(6)]
    out, _ = w.run(items)
    assert [o.status for o in out] == ["failed", "failed", "negative", "failed", "failed", "negative"]


def test_a_spend_cap_refusal_stops_the_run_and_fails_nothing(w):
    """A refused investigation never started: the run starts no other, the items wait."""
    class Refused(ValueError):
        refused = True
    w.answers = [Refused("Tool API HTTP 503: refused: the mission's spend cap is reached")]
    items = [{**ITEM, "id": f"cs-{i}"} for i in range(3)]
    out, store = w.run(items)
    assert [o.status for o in out] == ["deferred"] * 3 and len(w.calls) == 1
    assert all(o.reason == "budget: spend cap" for o in out) and store == {}


def test_a_positive_that_passes_acceptance_is_a_lead_after_one_investigation(w):
    """work-item.citations-checked: a positive goes to the agent once code has accepted its
    citations; no confirmation runs, no refuter."""
    w.answers = [REAL]
    out, store = w.run([ITEM])
    assert out[0].status == "finding" and len(w.calls) == 1
    assert store["cs-1"]["status"] == "finding"


UNSURE = {"verdict": "could-not-establish", "evidence": []}
EVERY = review.Recheck(100)


def test_an_unresolved_answer_is_asked_once_more_then_set_aside(w):
    """work-item.not-a-verdict: could-not-establish settles nothing; it is retried once, then
    set aside, and never counted as a negative."""
    w.answers = [UNSURE]
    out, store = w.run([ITEM])
    assert out[0].status == "unresolved" and store["cs-1"]["answer"] is None
    w.answers = [UNSURE]
    out, store = w.run([ITEM], store=store)
    assert out[0].reason.startswith("unresolved 2 times in a row")
    assert out[0].status == "set-aside" and store["cs-1"]["status"] == "set-aside"
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped" and len(w.calls) == 2


def test_no_negative_is_rechecked_by_default(w):
    w.answers = [FP]
    out, _ = w.run([ITEM])
    assert out[0].status == "negative" and out[0].recheck == "" and len(w.calls) == 1


def test_a_rechecked_negative_that_holds_stays_negative(w):
    """work-item.negative-sampled: a selected negative gets a second investigation, told what
    the first answered."""
    w.answers = [FP, FP]
    out, store = w.run([ITEM], recheck=EVERY)
    assert out[0].status == "negative" and out[0].recheck == "done" and len(w.calls) == 2
    assert "Look for what the first investigation missed." in w.calls[1]["briefing"]
    assert '"false-positive"' in w.calls[1]["briefing"]
    assert store["cs-1"]["recheck"] == "done"


def test_a_recheck_that_finds_the_defect_makes_the_item_disputed(w):
    w.answers = [FP, REAL]
    out, store = w.run([ITEM], recheck=EVERY)
    assert out[0].status == "disputed" and out[0].first_answer == FP
    assert store["cs-1"]["status"] == "disputed" and store["cs-1"]["firstAnswer"] == FP
    out, _ = w.run([ITEM], store=store, recheck=EVERY)
    assert out[0].status == "skipped"


def test_a_recheck_positive_with_invented_citations_leaves_the_negative(w):
    w.answers = [FP, {"verdict": "real", "evidence": [{"file": "src/zz.ts", "line": 1, "quote": "x"}]}]
    out, _ = w.run([ITEM], recheck=EVERY)
    assert out[0].status == "negative" and out[0].recheck == "rejected" and out[0].problems


def test_a_recheck_the_budget_cannot_afford_leaves_the_negative(w):
    w.answers = [FP]
    out, _ = w.run([ITEM], max_calls=1, recheck=EVERY)
    assert out[0].status == "negative" and out[0].recheck == "deferred" and len(w.calls) == 1


def test_a_recheck_that_cannot_establish_is_not_counted_as_agreeing(w):
    w.answers = [FP, UNSURE]
    out, _ = w.run([ITEM], recheck=EVERY)
    assert out[0].status == "negative" and out[0].recheck == "unresolved"
    assert review.recheck_counts(out)["rechecked"] == 0


def test_a_recheck_that_runs_out_leaves_the_negative(w):
    w.answers = [FP, {**FP, "incomplete": {"reason": "turns", "note": "unfinished"}}]
    out, store = w.run([ITEM], recheck=EVERY)
    assert out[0].status == "negative" and out[0].recheck == "incomplete"
    assert store["cs-1"]["status"] == "negative"


def test_the_recheck_selects_by_band_and_by_share():
    """work-item.negative-sampled: every negative in a listed band; a share of the rest, chosen
    by a hash of the item and the commit, so the choice can be reproduced."""
    items = [{"id": f"cs-{i}", "band": "low"} for i in range(400)]
    assert not any(review.Recheck(0).selects(i, "c1") for i in items)
    assert all(review.Recheck(100).selects(i, "c1") for i in items)
    chosen = sum(review.Recheck(20).selects(i, "c1") for i in items)
    assert 50 <= chosen <= 110
    assert review.Recheck(0, frozenset({"high"})).selects({"id": "x", "band": "high"}, "c1")
    picks = [review.Recheck(20).selects(i, "c1") for i in items]
    assert picks == [review.Recheck(20).selects(i, "c1") for i in items]


def test_a_kind_with_an_unknown_field_is_refused(w):
    w.kind("old", mode="triage")
    with pytest.raises(ValueError, match="unknown fields"):
        review.load_kinds(str(w.kinds))


@pytest.mark.parametrize("evidence, problem", [
    ([], "no evidence"),
    ([{"file": "src/zz.ts", "line": 1, "quote": "x"}], "does not exist"),
    ([{"file": "src/a.ts", "line": 999, "quote": "x"}], "is not a line"),
    ([{"file": "src/a.ts", "line": 30, "quote": "req.body.path"}], "quote not found in src/a.ts"),
    ([{"file": "src/a.ts", "line": 30, "quote": "line 1"}], "occurs"),
    ([{"file": "../etc/passwd", "line": 1, "quote": "root"}], "bad path"),
])
def test_acceptance_rejects_invented_evidence(w, evidence, problem):
    w.kind("cell")
    w.answers = [{"verdict": "real", "evidence": evidence}]
    out, _ = w.run([{**ITEM, "id": "cell-1", "kind": "cell"}])
    assert out[0].status == "rejected"
    assert any(problem in p for p in out[0].problems), out[0].problems


def test_above_low_severity_needs_a_reproduction(w):
    w.kind("cell", severity_field="severity", reproduction_field="reproduction")
    w.answers = [{**REAL, "severity": "high", "reproduction": ""}]
    out, _ = w.run([{**ITEM, "id": "cell-1", "kind": "cell"}])
    assert out[0].status == "rejected" and "without a reproduction" in out[0].problems[0]


def test_the_budget_defers_what_it_cannot_reach(w):
    items = [{**ITEM, "id": f"cs-{i}"} for i in range(3)]
    out, store = w.run(items, max_calls=2)
    assert [o.status for o in out] == ["negative", "negative", "deferred"]
    assert "cs-2" not in store


def test_the_summary_says_what_stopped_the_run_and_names_what_was_not_reviewed(w, capsys):
    items = w.tmp / "items.jsonl"
    items.write_text("\n".join(json.dumps({**ITEM, "id": f"cs-{i}"}) for i in range(3)))
    state = w.tmp / "state"

    def go(calls):
        capsys.readouterr()
        assert review.main(["--items", str(items), "--kinds", str(w.kinds), "--state", str(state),
                            "--reference", "repo", "--max-calls", str(calls)],
                           investigate=w.investigate, reference_root=str(w.refroot)) == 0
        newest = sorted((state / "runs").iterdir())[-1]
        return json.loads((newest / "summary.json").read_text()), capsys.readouterr().out

    summary, printed = go(2)
    assert summary["stoppedBy"] == "calls"
    assert summary["notReviewed"] == [{"item": "cs-2", "status": "deferred"}]
    assert "cs-2" not in printed
    store = json.loads((state / "verdicts.json").read_text())
    store["cs-0"]["status"] = "set-aside"
    outcomes = [review.Outcome("cs-0", "skipped"), review.Outcome("cs-1", "skipped")]
    assert review.not_reviewed(outcomes, store) == [{"item": "cs-0", "status": "set-aside"}]


def test_past_the_deadline_nothing_starts_and_the_rest_is_deferred(w):
    ref = review.load_reference("repo", str(w.refroot))
    budget = review.Budget(40, deadline=review.time.monotonic() - 1)
    out = review.run([ITEM], review.load_kinds(str(w.kinds)), ref, {}, w.investigate, budget,
                     1_000_000.0)
    assert [o.status for o in out] == ["deferred"] and w.calls == []


def test_each_verdict_is_saved_as_it_is_reached(w):
    items = [{**ITEM, "id": f"cs-{i}"} for i in range(2)]
    saved = []
    ref = review.load_reference("repo", str(w.refroot))

    def investigate(**kw):
        if len(w.calls) == 1:
            assert "cs-0" in saved[-1], "the first verdict is saved before the second call"
        return w.investigate(**kw)

    review.run(items, review.load_kinds(str(w.kinds)), ref, {}, investigate, review.Budget(40),
               1_000_000.0, save=lambda s: saved.append(dict(s)))
    assert [sorted(s) for s in saved] == [["cs-0"], ["cs-0", "cs-1"]]


def test_an_incomplete_investigation_is_recorded_with_its_reason_and_not_stored(w):
    """work-item.not-a-verdict: a cut-short answer that cites nothing settles nothing."""
    w.answers = [{"verdict": "false-positive", "evidence": [],
                  "incomplete": {"reason": "time", "note": "could not read b.ts"}}]
    out, store = w.run([ITEM])
    assert out[0].status == "incomplete" and store["cs-1"]["answer"] is None
    assert store["cs-1"]["status"] == "incomplete" and store["cs-1"]["attempts"] == 1
    assert "investigation ran out of time: could not read b.ts" in out[0].reason


def test_a_cut_short_negative_with_checked_citations_is_kept(w):
    """work-item.not-a-verdict: told to answer from what it had, the investigator settled the
    question and showed where it looked: the answer is kept with what it did not finish."""
    w.answers = [{**FP, "incomplete": {"reason": "turns", "note": "did not read the tests"}}]
    out, store = w.run([ITEM])
    assert out[0].status == "negative" and out[0].answer == FP
    assert store["cs-1"]["status"] == "negative" and "did not read the tests" in store["cs-1"]["incomplete"]
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped"


def test_a_cut_short_unresolved_answer_settles_nothing(w):
    w.answers = [{"verdict": "could-not-establish", "evidence": FP["evidence"],
                  "incomplete": {"reason": "turns", "note": "unfinished"}}]
    out, store = w.run([ITEM])
    assert out[0].status == "incomplete" and store["cs-1"]["answer"] is None


def test_an_investigation_cut_short_that_cites_a_defect_is_a_lead(w):
    """work-item.citations-checked: an investigation that ran out of turns after finding a defect it
    cites is a lead once code accepts its citations, marked with what it did not finish."""
    w.answers = [{**REAL, "incomplete": {"reason": "turns", "note": "did not read the tests"}}]
    out, store = w.run([ITEM])
    assert out[0].status == "finding" and out[0].answer == REAL
    assert "ran out of turns: did not read the tests" in out[0].incomplete
    assert store["cs-1"]["status"] == "finding" and "did not read the tests" in store["cs-1"]["incomplete"]
    out, _ = w.run([ITEM], store=store)
    assert out[0].status == "skipped"


def test_an_investigation_cut_short_with_invented_citations_is_incomplete(w):
    """work-item.not-a-verdict: a cut-short positive whose citations code cannot find settles
    nothing; it is retried like any incomplete investigation."""
    bad = {"verdict": "real", "evidence": [{"file": "src/zz.ts", "line": 1, "quote": "x"}]}
    w.answers = [{**bad, "incomplete": {"reason": "turns", "note": "unfinished"}}]
    out, store = w.run([ITEM])
    assert out[0].status == "incomplete" and store["cs-1"]["answer"] is None


def test_a_recheck_cut_short_that_cites_a_defect_makes_the_item_disputed(w):
    w.answers = [FP, {**REAL, "incomplete": {"reason": "time", "note": "unfinished"}}]
    out, store = w.run([ITEM], recheck=EVERY)
    assert out[0].status == "disputed" and out[0].first_answer == FP and out[0].incomplete
    assert store["cs-1"]["status"] == "disputed"


def test_a_failed_investigation_is_recorded_and_not_stored(w):
    """work-item.not-a-verdict: a failed investigation is recorded, never stored as a verdict."""
    w.answers = [RuntimeError("the answer did not match the schema")]
    out, store = w.run([ITEM])
    assert out[0].status == "failed" and "cs-1" not in store


def test_main_writes_the_store_the_findings_the_summary_and_the_ledger(w, capsys):
    items = w.tmp / "items.jsonl"
    items.write_text(json.dumps(ITEM) + "\n")
    state = w.tmp / "state"
    second = {**ITEM, "id": "cs-2"}
    items.write_text(json.dumps(ITEM) + "\n" + json.dumps(second) + "\n")
    w.answers = [REAL, FP, REAL]
    rc = review.main(["--items", str(items), "--kinds", str(w.kinds), "--state", str(state),
                      "--reference", "repo", "--recheck-negatives", "100"],
                     investigate=w.investigate, reference_root=str(w.refroot))
    assert rc == 0
    summary = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert summary["findings"] == 2 and summary["calls"] == 3 and summary["commit"] == w.commit
    assert summary["rechecked"] == 1 and summary["disputed"] == 1
    assert summary["falseNegativeRate"] == 1.0
    assert "cs-1" in json.loads((state / "verdicts.json").read_text())
    ledger = (state / "ledger.jsonl").read_text().splitlines()
    assert json.loads(ledger[0])["status"] == "finding"


def test_a_second_run_on_the_same_state_stops_at_once(w, capsys):
    """One run at a time per state: two runs together once corrupted a store."""
    items = w.tmp / "items.jsonl"
    items.write_text(json.dumps(ITEM) + "\n")
    state = w.tmp / "state"
    state.mkdir()
    held = review.hold_state(str(state))
    assert held is not None
    w.answers = [REAL]
    rc = review.main(["--items", str(items), "--kinds", str(w.kinds), "--state", str(state),
                      "--reference", "repo"], investigate=w.investigate,
                     reference_root=str(w.refroot))
    assert rc == 0
    assert "another run is working" in capsys.readouterr().err
    assert not (state / "verdicts.json").exists() and w.answers == [REAL]  # nothing investigated
    held.close()


def test_a_corrupt_store_is_kept_aside_and_what_still_parses_is_recovered(w, capsys):
    state = w.tmp / "state"
    state.mkdir()
    good = {"cs-1": {"status": "negative", "deps": []}, "cs-3": {"status": "finding", "deps": []},
            "cs-4": {"status": "negative", "deps": []}}
    text = json.dumps(good, indent=1)
    # Two writers interleaved: the middle entry is cut and another's bytes run on.
    cut = text.index('"cs-3"') + 30
    broken = text[:cut] + '"deps": [{"dep' + text[cut:]
    (state / "verdicts.json").write_text(broken)
    with pytest.raises(ValueError):
        json.loads(broken)

    store, note = review.load_store(str(state / "verdicts.json"), 0)
    assert set(store) == {"cs-1", "cs-4"}
    assert "recovered 2 of about 3 verdicts" in note
    assert (state / "verdicts.json.corrupt-19700101T000000Z").read_text() == broken
    assert json.loads((state / "verdicts.json").read_text()) == store
    assert review.load_store(str(state / "verdicts.json"), 0) == (store, None)


def test_skill_paths_may_be_relative_to_the_descriptor(w):
    w.kind("rel", skill="../SKILL.md", recheck_skill="../RECHECK.md")
    k = review.load_kinds(str(w.kinds))["rel"]
    assert k.skill == str(w.tmp / "SKILL.md") and k.recheck_skill == str(w.tmp / "RECHECK.md")


def test_a_quote_cited_at_a_drifted_line_is_relocated(w):
    w.kind("cell")
    w.answers = [{"verdict": "real", "evidence": [{"file": "src/a.ts", "line": 3, "quote": "req.query.path"}]}]
    out, store = w.run([{**ITEM, "id": "cell-1", "kind": "cell"}])
    assert out[0].status == "finding", out[0].problems
    ev = store["cell-1"]["answer"]["evidence"][0]
    assert ev["line"] == 30 and ev["relocated_from"] == 3


def test_a_kind_sets_the_investigation_turn_budget(w):
    w.kind("alert", max_turns=30)
    w.answers = [FP]
    w.run([ITEM])
    assert w.calls[0]["max_turns"] == 30


def test_load_reference_waits_for_the_status_file_written_after_a_restart(tmp_path):
    """After a machine restart the reference copy has no status.json until the platform's first
    mirror pass writes it: load_reference waits for it rather than crashing (issue #117)."""
    w = World(tmp_path)
    status = w.ref / "status.json"
    saved = status.read_text()
    status.unlink()
    naps = []

    def sleep(seconds):
        naps.append(seconds)
        status.write_text(saved)  # the mirror pass finishes during the wait

    ref = review.load_reference("repo", str(w.refroot), wait_seconds=60, sleep=sleep)
    assert ref.commit == w.commit and len(naps) == 1


def test_a_reference_still_missing_after_the_wait_is_reported_not_a_crash(tmp_path, capsys):
    """The wait is bounded: a copy still missing ends the run with exit 3 and a message saying
    the next run tries again, before any item is read."""
    w = World(tmp_path)
    (w.ref / "status.json").unlink()
    items = w.tmp / "items.jsonl"
    items.write_text(json.dumps(ITEM) + "\n")
    rc = review.main(["--items", str(items), "--kinds", str(w.kinds), "--state", str(w.tmp / "state"),
                      "--reference", "repo", "--reference-wait-seconds", "0"],
                     investigate=w.investigate, reference_root=str(w.refroot))
    assert rc == 3 and w.calls == []
    assert "no status.json" in capsys.readouterr().err


def test_a_briefing_written_at_an_older_commit_says_how_to_read_the_code_it_shows(w):
    w.answers = [FP, FP]
    ref = review.load_reference("repo", str(w.refroot))
    w.run([{**ITEM, "commit": ref.commit}])
    assert w.calls[0]["briefing"] == ITEM["briefing"]
    w.run([{**ITEM, "id": "cs-2", "commit": "a" * 40}])
    assert w.calls[1]["briefing"].startswith("The repository is at a later commit than this briefing")
    assert "git show aaaaaaaaaaaa:<path>" in w.calls[1]["briefing"]


def test_each_investigation_of_an_item_has_its_own_call_id(w):
    """A restarted run asks the same investigation under the same name (ADR-0047): the first and
    the re-check must differ, and both pass the Tool API's call-id rule."""
    import re as _re
    w.kind("alert")
    out, _ = w.run([ITEM], recheck=EVERY)
    ids = [c["call_id"] for c in w.calls]
    assert len(ids) == 2 and ids[0] != ids[1]
    assert all(_re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", i) for i in ids)
    again, _ = w.run([ITEM], recheck=EVERY)
    assert [c["call_id"] for c in w.calls[2:]] == ids
