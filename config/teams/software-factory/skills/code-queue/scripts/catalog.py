"""catalog.py — what MAGI expects of a file, from the catalog (docs/product/catalog.json) and the
trace's entry points (docs/security/entry-points.json) at the reviewed commit: the component the
file belongs to, the operations that component is the home of and their rules, the operations
the file's entry points serve, and the stores the component writes with their entity's
invariants. A file of a platform skill or of a mission's configuration is also given what must
hold in that scope (ADR-0045). It is what a piece is judged against for "does it do what is
intended".

The component rule mirrors `componentsOwning` in packages/agent-config/src/baseline/components.ts:
the component's root must prefix the path; then `**` owns everything under it, a pattern ending
in `/` a directory, and any other pattern is a glob whose `*` does not cross a `/`.
"""
import json
import os


def glob_matches(glob, text):
    first, *rest = glob.split("*")
    if not text.startswith(first):
        return False
    if not rest:
        return text == first
    pos = len(first)
    for k, part in enumerate(rest):
        last = k == len(rest) - 1
        at = len(text) - len(part) if last else text.find(part, pos)
        if at < pos or not text.endswith(part, 0, at + len(part)):
            return False
        if "/" in text[pos:at]:
            return False
        pos = at + len(part)
    return pos == len(text)


def pattern_owns(pattern, rel):
    if pattern == "**":
        return True
    if pattern.endswith("/"):
        return rel.startswith(pattern)
    return glob_matches(pattern, rel)


def component_of(catalog, path):
    """The id of the component owning `path` (from the repository root), or None."""
    for c in catalog.get("components", []):
        prefix = c["root"] + "/"
        if path.startswith(prefix) and any(pattern_owns(p, path[len(prefix):]) for p in c["paths"]):
            return c["id"]
    return None


def invariant_line(i, indent=""):
    return (f"{indent}- `{i['id']}`: {i['text']}"
            + ("" if i.get("enforced") else " (not yet enforced)"))


def scope_lines(catalog, path):
    """What must hold in the skill or the mission `path` belongs to, as briefing lines."""
    scope = next((s for s in catalog.get("scopes", []) if path.startswith(s["root"] + "/")), None)
    if scope is None:
        return []
    rules = [i for e in catalog.get("entities", []) if e.get("scope") == scope["id"]
             for i in e["invariants"]] + scope["invariants"]
    if not rules:
        return []
    return [f"\nWhat must hold in {scope['title']} (`{scope['id']}`), which this file is part of:",
            *(invariant_line(i) for i in rules)]


def load(tree):
    """(catalog, entry points) from the reviewed tree; empty when the commit predates them."""
    def read(*parts, default):
        try:
            with open(os.path.join(tree, *parts), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return default
    return (read("docs", "product", "catalog.json", default={}),
            read("docs", "security", "entry-points.json", default=[]))


def expectations(catalog, entries, path):
    """The catalog's expectations of one file, as briefing text; None when the catalog says
    nothing about it (no catalog at that commit, or a file in no component)."""
    comp = component_of(catalog, path)
    ops = {o["id"]: o for o in catalog.get("operations", [])}
    served = sorted({e.get("tag") for e in entries if e.get("file") == path} & set(ops))
    of_scope = scope_lines(catalog, path)
    if comp is None and not served and not of_scope:
        return None
    lines = ["## What MAGI expects of this code (the catalog)", ""]
    if comp:
        name = next((c["name"] for c in catalog["components"] if c["id"] == comp), comp)
        lines.append(f"The file belongs to component `{comp}` ({name}).")
    homed = [o for o in ops.values() if comp and o["home"] == comp]
    if homed:
        lines.append("\nOperations this component is the home of (their rules hold whoever asks):")
        for o in homed:
            lines.append(f"- `{o['id']}`{' (planned)' if o.get('planned') else ''}: {o['intent']}")
            lines += [f"  - {r}" for r in o["rules"]]
    others = [ops[t] for t in served if ops[t]["home"] != comp]
    if others:
        lines.append("\nOperations this file's entry points serve, whose home is elsewhere (an entry "
                     "point adds only who may ask and how the answer is shown; the checks and "
                     "effects belong to the home):")
        lines += [f"- `{o['id']}` (home `{o['home']}`): {o['intent']}" for o in others]
    stores = [s for s in catalog.get("stores", [])
              if comp and (s["owner"] == comp or comp in s.get("alsoWrittenBy", []))]
    entities = {e["id"]: e for e in catalog.get("entities", [])}
    if stores:
        lines.append("\nData this component writes, and what must stay true of it:")
        for s in stores:
            role = "owns" if s["owner"] == comp else f"also writes (owner `{s['owner']}`)"
            e = entities.get(s.get("entity") or "")
            lines.append(f"- `{s['collection']}`: {role}"
                         + (f"; entity `{e['id']}`, states {', '.join(e['states'])}" if e else ""))
            lines += [invariant_line(i, "  ") for i in (e or {}).get("invariants", [])]
    return "\n".join(lines + of_scope)
