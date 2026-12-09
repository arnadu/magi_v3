"""pieces.py — what changed, cut into reviewable pieces: each changed path classified (who reviews
it, or why nobody does), each code file's changed lines mapped to the units that hold them
(functions, methods; the rest of the file as its top level), removed units, and one piece for the
changes of a script, a configuration file or a test. Pure functions over text; the git and the
TypeScript extractor are produce_pieces.py's."""
import ast
import fnmatch
import re

# ── Classification ──────────────────────────────────────────────────────────

SKIP = [  # (pattern, reason): nobody reviews these
    ("package-lock.json", "lockfile"), ("*/package-lock.json", "lockfile"),
    ("*.lock", "lockfile"), ("docs/api/*.openapi.json", "generated (npm run docs:api)"),
    ("docs/env.md", "generated (npm run docs:env)"),
    ("docs/product/*", "generated from the baseline catalog"),
    ("docs/architecture/components.md", "generated from the baseline catalog"),
    ("analysis/*", "the trace's output"), ("*/dist/*", "build output"),
    ("*.png", "binary"), ("*.jpg", "binary"), ("*.jpeg", "binary"), ("*.gif", "binary"),
    ("*.ico", "binary"), ("*.pdf", "binary"), ("*.woff2", "binary"), ("*.svg", "image"),
    ("patches/*", "a patch to a dependency: reviewed when written, applied by patch-package"),
    ("scripts/*-bench/*", "a developer benchmark, run by hand: not part of the product"),
]
ROUTED = [  # (pattern, reviewer): reviewed by another agent
    (".github/*", "appsec"),
    ("*.md", "documenter"), ("*.txt", "documenter"), ("LICENSE", "documenter"),
]
TEST = ["tests/*", "*/tests/*", "*.test.ts", "*.test.mjs", "*_test.py", "test_*.py"]
CODE_TS = (".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx")
SHELL_NAMES = ("Dockerfile", "sudoers")
CONFIG = ("package.json", ".json", ".toml", ".yaml", ".yml", ".jsonc")


def _match(path, pattern):
    return fnmatch.fnmatch(path, pattern) or fnmatch.fnmatch(path.rsplit("/", 1)[-1], pattern)


def classify(path, head_text=None):
    """(category, detail): category is `ts`, `python`, `shell`, `config`, `test`, `routed`
    (detail: the reviewer), `skip` (detail: the reason) or `unclassified` (reviewed as
    configuration). A file with no extension is a script when it starts with a shell shebang."""
    for pattern, reason in SKIP:
        if _match(path, pattern):
            return "skip", reason
    for pattern, who in ROUTED:
        if _match(path, pattern):
            return "routed", who
    if any(_match(path, p) for p in TEST):
        return "test", ""
    name = path.rsplit("/", 1)[-1]
    if path.endswith(CODE_TS):
        return "ts", ""
    if path.endswith(".py"):
        return "python", ""
    if path.endswith(".sh") or name.startswith(SHELL_NAMES) or "sudoers" in path:
        return "shell", ""
    if path.endswith(CONFIG):
        return "config", ""
    if "." not in name and head_text is not None and re.match(r"#!.*\b(ba|da|z)?sh\b", head_text):
        return "shell", ""
    return "unclassified", ""


# ── Diffs ───────────────────────────────────────────────────────────────────

HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def changed_lines(diff_text):
    """(old lines removed or changed, new lines added or changed) of a `git diff -U0` of one file,
    as sets of 1-based line numbers. A pure deletion marks the new line it follows, so the unit
    that lost lines counts as changed."""
    old, new = set(), set()
    for line in diff_text.splitlines():
        m = HUNK.match(line)
        if not m:
            continue
        o_start, o_len = int(m.group(1)), int(m.group(2) or 1)
        n_start, n_len = int(m.group(3)), int(m.group(4) or 1)
        old.update(range(o_start, o_start + o_len))
        if n_len:
            new.update(range(n_start, n_start + n_len))
        else:
            new.add(max(n_start, 1))
    return old, new


def hunks(diff_text):
    """The diff's hunks, header included, as text: what a piece's briefing shows."""
    out, cur = [], []
    for line in diff_text.splitlines():
        if line.startswith("@@"):
            if cur:
                out.append("\n".join(cur))
            cur = [line]
        elif cur:
            cur.append(line)
    if cur:
        out.append("\n".join(cur))
    return out


def hunk_span(hunk):
    m = HUNK.match(hunk)
    n_start, n_len = int(m.group(3)), int(m.group(4) or 1)
    return n_start, max(n_start, n_start + n_len - 1)


# ── Units ───────────────────────────────────────────────────────────────────


def _branches(node):
    n = 0
    for x in ast.walk(node):
        if isinstance(x, (ast.If, ast.For, ast.AsyncFor, ast.While, ast.IfExp, ast.ExceptHandler,
                          ast.match_case, ast.comprehension)):
            n += 1
        elif isinstance(x, ast.BoolOp):
            n += len(x.values) - 1
    return n


def python_units(text):
    """Each top-level function, and each method of a top-level class, like review-units.mjs's.
    A file that does not parse has none (its changes become one top-level piece)."""
    try:
        tree = ast.parse(text)
    except (SyntaxError, ValueError):
        return []
    out = []

    def add(name, kind, node):
        start = min([node.lineno] + [d.lineno for d in getattr(node, "decorator_list", [])])
        out.append({"name": name, "kind": kind, "start": start, "end": node.end_lineno,
                    "branches": _branches(node)})

    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            add(node.name, "function", node)
        elif isinstance(node, ast.ClassDef):
            for m in node.body:
                if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    add(f"{node.name}.{m.name}", "method", m)
    return out


def _hits(unit, lines):
    return any(unit["start"] <= n <= unit["end"] for n in lines)


def code_pieces(path, old_units, new_units, old_changed, new_changed, deleted=False):
    """The pieces of one code file: each new unit holding a changed line; each old unit gone from
    the new file whose lines changed (or the file deleted); the changed lines outside every unit
    as the file's top level. Each piece: symbol, kind, start, end (new file; old for a removal),
    the unit at the base when there was one, and the changed lines it holds."""
    by_name = {u["name"]: u for u in old_units}
    new_names = {u["name"] for u in new_units}
    pieces = []
    covered = set()
    for u in new_units:
        if deleted or not _hits(u, new_changed):
            continue
        lines = sorted(n for n in new_changed if u["start"] <= n <= u["end"])
        covered.update(lines)
        pieces.append({"symbol": u["name"], "kind": "changed", "start": u["start"], "end": u["end"],
                       "unit": u, "base": by_name.get(u["name"]), "lines": lines})
    for u in old_units:
        if u["name"] in new_names and not deleted:
            continue
        if deleted or _hits(u, old_changed):
            pieces.append({"symbol": u["name"], "kind": "removed", "start": u["start"],
                           "end": u["end"], "unit": None, "base": u, "lines": []})
    if not deleted:
        rest = sorted(set(new_changed) - covered)
        if rest:
            pieces.append({"symbol": "(top level)", "kind": "changed", "start": rest[0],
                           "end": rest[-1], "unit": None, "base": None, "lines": rest})
    return pieces


# Lines whose change alone is not worth an investigation: imports, re-exports, blank lines and
# the brackets that close an import list.
WIRING = re.compile(r"^\s*($|import\b|from\s+\S+\s+import\b|export\s+(\*|\{[^}]*\})\s+from\b|"
                    r"[\w$,\s{}*]*\}?\s*from\s+['\"][^'\"]+['\"];?\s*$|[\w$]+,?\s*$|\}\s*;?\s*$)")


def only_wiring(text, lines):
    """Whether every changed line of a top-level piece is an import, a re-export or blank."""
    src = text.splitlines()
    return all(WIRING.match(src[n - 1]) if 0 < n <= len(src) else True for n in lines)


def file_piece(path, new_changed, deleted=False):
    """One piece for all the changes of a script, a configuration file or a test."""
    lines = sorted(new_changed)
    return {"symbol": "(changes)", "kind": "removed" if deleted else "changed",
            "start": lines[0] if lines else 1, "end": lines[-1] if lines else 1,
            "unit": None, "base": None, "lines": lines}
