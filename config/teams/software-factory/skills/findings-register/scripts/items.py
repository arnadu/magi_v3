#!/usr/bin/env python3
"""items.py — the register of work (ADR-0043): one append-only event log, the only way to write it.

    items.py <register-dir> open CR-018 --title "..." --area code --severity MEDIUM [--owner ...]
             [--where path:line ...] [--found "..."] [--path "..."] [--verified "..."]
             [--fix-proposed "..."] [--alias F-026 ...] [--route appsec] [--note "..."]
    items.py <register-dir> note|update|reclassify|place|start|fix|confirm|reopen|close <id> [fields]
             --note "..." [--ref <commit or mail>] [--reason "accepted risk"] [--parent <id>]
    items.py <register-dir> place <id> (--top | --bottom | --before <id> | --after <id>) --note "why here"
    items.py <register-dir> open|update|place <id> [--deliverable <id> --how "what it does for this"]
             [--unlink <deliverable id> ...]   the deliverables that address the item, many to many
    items.py <register-dir> show <id>          the item and its history
    items.py <register-dir> list [--open] [--owner <agent>] [--parent <deliverable>] [--json]
                                               --open: the development lead's line, in order;
                                               --parent: the defects found on that work branch
    items.py <register-dir> check [--roadmap <roadmap.json>]
                                               every line valid, every move allowed when it was made;
                                               with --roadmap, every linked deliverable exists

The log is `<register-dir>/events.jsonl`, one JSON event per line; an item's state is the replay
of its events, each field an event carries overriding the earlier value. Each event is checked
against `register-event.schema.json` (generated from packages/agent-config's
RegisterEventSchema) and the moves of `register-policy.json` (who may make it, from which
state). The actor is the OS user running this script, which is the agent's id on a mission
machine; it is never an argument. Appends hold an exclusive lock on the log, so concurrent
writers never interleave. Every agent can write the shared folder, so a line added by hand is
not prevented: `check` reports any line that breaks the schema or the policy.
"""
import argparse
import datetime as dt
import fcntl
import json
import os
import pwd
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LOG = "events.jsonl"
OPEN_STATES = ("verified", "placed", "in progress", "fixed")
FIELDS = ("kind", "title", "owner", "area", "severity", "route", "where", "found", "foundOn",
          "path", "verified", "fixProposed", "aliases", "parent", "ref", "reason", "rank",
          "deliverables")
LINK_MOVES = ("open", "update", "place")


def load_json(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        return json.load(f)


SCHEMA = load_json("register-event.schema.json")
POLICY = load_json("register-policy.json")


# ── the schema (the subset the generated schema uses) ────────────────────────

def schema_problems(value, schema, where="event"):
    """What in `value` breaks `schema`: type, enum, pattern, length, items, required, and
    additionalProperties false; the keywords zod's generated schema uses for this shape."""
    t = schema.get("type")
    if t == "object":
        if not isinstance(value, dict):
            return [f"{where}: not an object"]
        out = [f"{where}: missing {k}" for k in schema.get("required", []) if k not in value]
        props = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            out += [f"{where}: unknown field {k}" for k in value if k not in props]
        for k, v in value.items():
            if k in props:
                out += schema_problems(v, props[k], f"{where}.{k}")
        return out
    if t == "array":
        if not isinstance(value, list):
            return [f"{where}: not a list"]
        out = []
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            out.append(f"{where}: more than {schema['maxItems']} items")
        for i, v in enumerate(value):
            out += schema_problems(v, schema.get("items", {}), f"{where}[{i}]")
        return out
    if t == "number":
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return [f"{where}: not a number"]
        return []
    if t == "string":
        if not isinstance(value, str):
            return [f"{where}: not a string"]
        out = []
        if "enum" in schema and value not in schema["enum"]:
            out.append(f"{where}: {value!r} is not one of {', '.join(schema['enum'])}")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            out.append(f"{where}: {value!r} does not match {schema['pattern']}")
        if len(value) < schema.get("minLength", 0):
            out.append(f"{where}: empty")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            out.append(f"{where}: longer than {schema['maxLength']} characters")
        return out
    return []


# ── replay ───────────────────────────────────────────────────────────────────

def read_lines(register_dir):
    """[(line number, event or None, problem or None)] for every line of the log."""
    path = os.path.join(register_dir, LOG)
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            if not line.strip():
                continue
            try:
                out.append((n, json.loads(line), None))
            except ValueError as e:
                out.append((n, None, f"line {n}: not JSON ({e})"))
    return out


def roles(actor, item, ev):
    """The policy roles `actor` holds for this event."""
    owner = (item or {}).get("owner") or ev.get("owner")
    got = {"any"}
    if actor == owner:
        got.add("owner")
    if actor == "dev-lead":
        got.add("lead")
    if actor == "mission-copilot":
        got.add("copilot")
    return got


def move_problems(ev, item):
    """Why `ev` may not be made on `item` (None when it does not exist yet), by the policy."""
    rule = POLICY["moves"][ev["move"]]
    state = item["state"] if item else None
    out = []
    if rule["from"] == []:
        if item:
            out.append(f"{ev['id']} already exists")
    elif rule["from"] != "*" and state not in rule["from"]:
        out.append(f"{ev['move']} {ev['id']}: not from state {state or 'none (no such item)'}")
    elif rule["from"] == "*" and not item:
        out.append(f"{ev['id']}: no such item")
    if not roles(ev["by"], item, ev) & set(rule["who"]):
        out.append(f"{ev['move']} {ev['id']}: {ev['by']} may not (needs {' or '.join(rule['who'])})")
    out += [f"{ev['move']} {ev['id']}: needs --{f}" for f in rule["needs"] if ev.get(f) in (None, "", [])]
    if ev["move"] == "open":
        prefix = ev["id"].split("-")[0]
        expected = POLICY["owners"].get(prefix)
        if expected and ev.get("owner") != expected:
            out.append(f"{ev['id']}: an {prefix}- item is owned by {expected}")
    if ev["move"] == "close" and ev.get("reason") in POLICY["closeNeedsRef"] and not ev.get("ref"):
        out.append(f"close {ev['id']}: {ev['reason']} needs --ref (the decision, or the other item)")
    return out


def replay(register_dir):
    """({id: item}, [problems]): each item with its fields, state and history; a line that breaks
    the schema or the policy is reported and left out."""
    items, problems = {}, []
    for n, ev, bad in read_lines(register_dir):
        if bad:
            problems.append(bad)
            continue
        found = schema_problems(ev, SCHEMA)
        if not found:
            found = move_problems(ev, items.get(ev["id"]))
        if found:
            problems += [f"line {n}: {p}" for p in found]
            continue
        item = items.setdefault(ev["id"], {"id": ev["id"], "state": None, "history": []})
        for f in FIELDS:
            if f in ev:
                item[f] = ev[f]
        to = POLICY["moves"][ev["move"]]["to"]
        if to:
            item["state"] = to
        item["history"].append({k: ev[k] for k in ("at", "by", "move", "note", "ref", "reason", "rank")
                                if k in ev})
    return items, problems


# ── the line ─────────────────────────────────────────────────────────────────

def in_line(items):
    """The development lead's line of open items, in order: those in progress, then those placed,
    by rank (the earlier placement first on a tie), then those verified and not placed yet, the
    oldest first. Fixed items wait for their owner's confirmation and are out of the line."""
    def placed_at(i):
        return next((h["at"] for h in reversed(i["history"]) if h["move"] == "place"), "")
    working = [i for i in items.values() if i["state"] == "in progress"]
    placed = [i for i in items.values() if i["state"] == "placed"]
    waiting = [i for i in items.values() if i["state"] == "verified"]
    by_rank = lambda i: (i.get("rank", 0), placed_at(i), i["id"])  # noqa: E731
    return (sorted(working, key=by_rank) + sorted(placed, key=by_rank)
            + sorted(waiting, key=lambda i: (i.get("foundOn") or "", i["id"])))


def place_reason(item):
    """Why the lead put it where it is: the note of its last placement."""
    return next((h.get("note", "") for h in reversed(item["history"]) if h["move"] == "place"), "")


def rank_for(items, iid, where, ref=None):
    """The rank that puts `iid` at `where` (top, bottom, before or after `ref`) among the items
    placed or in progress; raises ValueError when `ref` is not in the line."""
    ranked = sorted((i["rank"], k) for k, i in items.items()
                    if k != iid and i["state"] in ("placed", "in progress") and "rank" in i)
    ranks = [r for r, _ in ranked]
    if where == "top":
        return ranks[0] - 1 if ranks else 1.0
    if where == "bottom":
        return ranks[-1] + 1 if ranks else 1.0
    pos = next((n for n, (_, k) in enumerate(ranked) if k == ref), None)
    if pos is None:
        raise ValueError(f"{ref} is not placed: place it first, or name another item")
    if where == "after":
        return (ranks[pos] + ranks[pos + 1]) / 2 if pos + 1 < len(ranks) else ranks[pos] + 1
    return (ranks[pos - 1] + ranks[pos]) / 2 if pos > 0 else ranks[pos] - 1


# ── writing ──────────────────────────────────────────────────────────────────

def actor():
    """The agent running this script: its OS user, never an argument."""
    return pwd.getpwuid(os.getuid()).pw_name


def now():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def append(register_dir, ev):
    """Check `ev` against the schema and the policy at the log's current state, then append it,
    all under an exclusive lock. Returns the problems; nothing is written when there are any."""
    os.makedirs(register_dir, exist_ok=True)
    path = os.path.join(register_dir, LOG)
    with open(path, "a+", encoding="utf-8") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            found = schema_problems(ev, SCHEMA)
            if not found:
                items, _ = replay(register_dir)
                found = move_problems(ev, items.get(ev["id"]))
            if found:
                return found
            f.write(json.dumps(ev, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())
            return []
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def event_from(a, by):
    ev = {"at": now(), "by": by, "id": a.id, "move": a.cmd}
    pairs = {"kind": a.kind, "title": a.title, "owner": a.owner, "area": a.area,
             "severity": a.severity, "route": a.route, "found": a.found, "path": a.path,
             "verified": a.verified, "fixProposed": a.fix_proposed, "parent": a.parent,
             "ref": a.ref, "reason": a.reason, "note": a.note}
    ev.update({k: v for k, v in pairs.items() if v})
    if a.where:
        ev["where"] = a.where
    if a.alias:
        ev["aliases"] = a.alias
    if a.cmd == "open":
        ev.setdefault("kind", "finding")
        ev.setdefault("owner", POLICY["owners"].get(a.id.split("-")[0], by))
        ev["foundOn"] = ev["at"][:10]
    return ev


def linked(current, add=None, how=None, unlink=()):
    """The item's whole list of deliverables after linking `add` (with `how`; an existing link to
    it gets the new `how`) and removing `unlink`. An event carries the whole list, since the
    replay keeps the later value of a field. Raises ValueError on a link it cannot make."""
    if add and not how:
        raise ValueError(f"--deliverable {add} needs --how: what it does for this item")
    if how and not add:
        raise ValueError("--how goes with --deliverable")
    links = [dict(d) for d in current or []]
    missing = [u for u in unlink if u not in {d["id"] for d in links}]
    if missing:
        raise ValueError(f"not linked: {', '.join(missing)}")
    links = [d for d in links if d["id"] not in unlink]
    if add:
        old = next((d for d in links if d["id"] == add), None)
        if old:
            old["how"] = how
        else:
            links.append({"id": add, "how": how})
    return links


def unknown_deliverables(items, roadmap_path):
    """Links to a deliverable the roadmap does not have."""
    with open(roadmap_path, encoding="utf-8") as f:
        known = {d["id"] for d in json.load(f).get("deliverables", [])}
    return [f"{i['id']}: linked to {d['id']}, which is not a deliverable of {roadmap_path}"
            for i in sorted(items.values(), key=lambda i: i["id"])
            for d in i.get("deliverables", []) if d["id"] not in known]


# ── reading ──────────────────────────────────────────────────────────────────

def show(item, notes=True):
    """The item as text. Without notes, only what its owner wrote and can still correct: no
    "addressed by" lines (the lead's) and no history (append-only), as the report gate checks it."""
    lines = [f"{item['id']} · {item.get('severity', '-')} · {item['state']} — {item.get('title', '')}"]
    for f in ("kind", "owner", "area", "route", "parent", "where", "aliases", "found", "foundOn",
              "path", "verified", "fixProposed", "reason", "ref"):
        if item.get(f):
            v = item[f]
            lines.append(f"  {f}: {', '.join(v) if isinstance(v, list) else v}")
    if not notes:
        return "\n".join(lines)
    for d in item.get("deliverables", []):
        lines.append(f"  addressed by {d['id']}: {d['how']}")
    lines.append("  history:")
    for h in item["history"]:
        extra = "".join(f" [{k} {h[k]}]" for k in ("reason", "ref") if h.get(k))
        lines.append(f"    {h['at']} {h['by']} {h['move']}{extra}: {h.get('note', '')}".rstrip(": "))
    return "\n".join(lines)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("register")
    ap.add_argument("cmd", choices=list(POLICY["moves"]) + ["show", "list", "check"])
    ap.add_argument("id", nargs="?")
    for flag in ("kind", "title", "owner", "area", "severity", "route", "found", "path", "verified",
                 "fix-proposed", "parent", "ref", "reason", "note"):
        ap.add_argument(f"--{flag}")
    ap.add_argument("--where", action="append")
    ap.add_argument("--alias", action="append")
    ap.add_argument("--deliverable")
    ap.add_argument("--how")
    ap.add_argument("--unlink", action="append", default=[])
    ap.add_argument("--roadmap")
    ap.add_argument("--open", action="store_true")
    where = ap.add_mutually_exclusive_group()
    where.add_argument("--top", action="store_true")
    where.add_argument("--bottom", action="store_true")
    where.add_argument("--before")
    where.add_argument("--after")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)

    if a.cmd in ("list", "check"):
        items, problems = replay(a.register)
        if a.cmd == "check":
            if a.roadmap:
                problems += unknown_deliverables(items, a.roadmap)
            print("\n".join(problems) if problems else f"sound: {len(items)} items")
            return 1 if problems else 0
        chosen = [i for i in items.values()
                  if (not a.open or i["state"] in OPEN_STATES) and (not a.owner or i.get("owner") == a.owner)
                  and (not a.parent or i.get("parent") == a.parent)]
        if a.open:
            line = in_line(items)
            fixed = sorted((i for i in chosen if i["state"] == "fixed"), key=lambda i: i["id"])
            chosen = [i for i in line if i in chosen] + fixed
        else:
            chosen.sort(key=lambda i: i["id"])
        if a.json:
            print(json.dumps(chosen, ensure_ascii=False, indent=1))
            return 0
        n = 0
        for i in chosen:
            head = f"{i['id']} · {i.get('severity', '-')} · {i['state']} — {i.get('title', '')}"
            if a.open and i["state"] in ("placed", "in progress"):
                n += 1
                print(f"{n:>3}. {head}")
            elif a.open and i["state"] == "verified":
                print(f"  to place: {head} (verified {i.get('foundOn', '?')})")
            else:
                print(f"  {head}" if a.open else head)
        return 0
    if not a.id:
        ap.error(f"{a.cmd} needs an item id")
    if a.cmd == "show":
        items, _ = replay(a.register)
        if a.id not in items:
            print(f"no item {a.id}", file=sys.stderr)
            return 1
        print(show(items[a.id]))
        return 0
    ev = event_from(a, actor())
    items, _ = replay(a.register)
    if a.deliverable or a.how or a.unlink:
        if a.cmd not in LINK_MOVES:
            print(f"{a.cmd} {a.id}: deliverables are linked with {', '.join(LINK_MOVES)}", file=sys.stderr)
            return 1
        try:
            ev["deliverables"] = linked(items.get(a.id, {}).get("deliverables"), a.deliverable, a.how,
                                        a.unlink)
        except ValueError as e:
            print(f"{a.cmd} {a.id}: {e}", file=sys.stderr)
            return 1
    if a.cmd == "place":
        spot = ("top" if a.top else "bottom" if a.bottom else "before" if a.before
                else "after" if a.after else None)
        if spot:
            try:
                ev["rank"] = rank_for(items, a.id, spot, a.before or a.after)
            except ValueError as e:
                print(f"place {a.id}: {e}", file=sys.stderr)
                return 1
        elif "rank" in items.get(a.id, {}):
            ev["rank"] = items[a.id]["rank"]  # a new reason, the same place
        else:
            print(f"place {a.id}: say where: --top, --bottom, --before <id> or --after <id>",
                  file=sys.stderr)
            return 1
    problems = append(a.register, ev)
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    print(f"{a.cmd} {a.id}: recorded")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
