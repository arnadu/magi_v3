#!/usr/bin/env python3
"""Brief one commit for an investigation of the documents, and check the answer's citations.

Usage:
  python3 commit-brief.py brief <clone> <sha> --out <briefing.md>
  python3 commit-brief.py check <answer.json> --at <commit> [--reference magi-v3]

brief: the commit, its changed files, the diffs of the documents it changed, the diff of its code
  (capped; the rest is named, to read with git show), and the lines of the documents that name
  what it changed (paths, file names, environment variables, defined names).
check: every citation of the answer's inconsistencies must exist in the reference copy at
  <commit>, the commit the answer was given at, by the review pipeline's own check (evidence.py):
  the file, the line, the quote within a few lines of it. A real quote cited at a drifted line is
  corrected in the answer file. Prints each problem; exits 1 when there is one.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import types

DOC_SKIP = ("node_modules/", "analysis/", "scratchpad/", "experimental/")
MAX_DOC_DIFF = 12_000
MAX_CODE_DIFF = 20_000
MAX_HITS = 60
MAX_HITS_PER_TERM = 8
# A defined name is searched only when it cannot be an ordinary word: an underscore or an inner capital.
DISTINCT = re.compile(r"_|[a-z][A-Z]")
ENV_VAR = re.compile(r"\b[A-Z][A-Z0-9]*_[A-Z0-9_]{2,}\b")
DEFINED = re.compile(
    r"^[+-]\s*(?:export\s+)?(?:async\s+)?(?:def|function|class|const|interface|type)\s+([A-Za-z_][A-Za-z0-9_]{4,})"
)


def git(clone, *args):
    return subprocess.run(
        ["git", "-C", clone, *args], capture_output=True, text=True, check=True
    ).stdout


def is_doc(path):
    return path.endswith(".md") and not path.startswith(DOC_SKIP)


def is_test(path):
    return "/tests/" in f"/{path}" or ".test." in path or os.path.basename(path).startswith("test_")


def changed_files(clone, sha):
    rows = []
    for line in git(clone, "show", "--numstat", "--format=", sha).splitlines():
        added, removed, path = line.split("\t", 2)
        rows.append((path, added, removed))
    return rows


def capped(text, limit):
    if len(text) <= limit:
        return text, False
    return text[:limit].rsplit("\n", 1)[0], True


def search_terms(files, diff):
    terms = set()
    for path, _, _ in files:
        if is_doc(path) or is_test(path):
            continue
        terms.add(path)
        stem = os.path.basename(path)
        if len(stem) >= 6:
            terms.add(stem)
    for line in diff.splitlines():
        if not line.startswith(("+", "-")) or line.startswith(("+++", "---")):
            continue
        terms.update(ENV_VAR.findall(line))
        m = DEFINED.match(line)
        if m and DISTINCT.search(m.group(1)):
            terms.add(m.group(1))
    return sorted(terms)


def doc_hits(clone, sha, terms):
    hits, seen = [], set()
    for term in terms:
        try:
            out = git(clone, "grep", "-n", "-w", "-F", "-e", term, sha, "--", "*.md")
        except subprocess.CalledProcessError:
            continue  # no match
        n = 0
        for row in out.splitlines():
            _, path, line, text = row.split(":", 3)
            if path.startswith(DOC_SKIP) or (path, line) in seen:
                continue
            seen.add((path, line))
            hits.append(f"- `{path}:{line}` ({term}): {text.strip()[:200]}")
            n += 1
            if n >= MAX_HITS_PER_TERM or len(hits) >= MAX_HITS:
                break
        if len(hits) >= MAX_HITS:
            hits.append(f"- … more lines name these terms; search with `git grep`")
            break
    return hits


def brief(clone, sha, out):
    head = git(clone, "show", "-s", "--format=%H%n%as%n%s%n%n%b", sha).strip()
    full, date, subject = head.split("\n")[:3]
    body = "\n".join(head.split("\n")[3:]).strip()
    files = changed_files(clone, sha)
    docs = [f for f in files if is_doc(f[0])]
    code = [f for f in files if not is_doc(f[0])]
    doc_diff = git(clone, "show", "--format=", sha, "--", *[f[0] for f in docs]) if docs else ""
    code_diff = git(clone, "show", "--format=", sha, "--", *[f[0] for f in code]) if code else ""
    doc_diff, doc_cut = capped(doc_diff, MAX_DOC_DIFF)
    code_diff, code_cut = capped(code_diff, MAX_CODE_DIFF)
    hits = doc_hits(clone, sha, search_terms(files, code_diff))

    def table(rows):
        return "\n".join(f"- `{p}` (+{a} −{r})" for p, a, r in rows) or "- none"

    parts = [
        f"## The commit\n\n`{full}` ({date}): {subject}",
        f"{body}" if body else "",
        f"## Documents it changed\n\n{table(docs)}",
        f"## Code it changed\n\n{table(code)}",
        f"## Where the documents name what it changed\n\nAt this commit; a starting point, not every place.\n\n"
        + ("\n".join(hits) or "- no document line names a changed file, variable or definition"),
    ]
    if doc_diff:
        note = "\n\n(Cut here: read the rest with `git show`.)" if doc_cut else ""
        parts.append(f"## The documents' diff\n\n```diff\n{doc_diff}\n```{note}")
    if code_diff:
        note = "\n\n(Cut here: read the rest with `git show`.)" if code_cut else ""
        parts.append(f"## The code's diff\n\n```diff\n{code_diff}\n```{note}")
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n\n".join(p for p in parts if p) + "\n")
    print(f"{out}: {len(docs)} documents, {len(code)} code files, {len(hits)} document lines")


def _evidence():
    """The review pipeline's citation check (platform skill review-pipeline): one home for it."""
    here = os.path.dirname(os.path.abspath(__file__))
    platform = os.path.join(here, "..", "..", "..", "_platform", "review-pipeline", "scripts")
    if os.path.isdir(platform):
        sys.path.insert(0, platform)
    import evidence  # noqa: E402

    return evidence


def check(answer_path, at, reference, reference_root):
    evidence = _evidence()
    with open(answer_path, encoding="utf-8") as f:
        result = json.load(f)
    answer = result.get("answer", result)  # the Investigate result, or the answer alone
    ref = evidence.Reference(reference, at, os.path.join(reference_root, reference))
    if not os.path.isdir(ref.tree):
        print(f"the reference copy {reference} no longer holds {at[:10]}: ask again")
        sys.exit(1)
    kind = types.SimpleNamespace(evidence_field="evidence", severity_field=None, reproduction_field=None)
    problems, relocated = [], False
    for i, item in enumerate(answer.get("inconsistencies") or [], 1):
        problems += [f"#{i}: {p}" for p in evidence.accept(ref, kind, item)]
        relocated |= any("relocated_from" in e for e in item.get("evidence") or [])
    if relocated and not problems:
        with open(answer_path, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=1)
            f.write("\n")
    for p in problems:
        print(p)
    if problems:
        sys.exit(1)
    print("every citation matches" + (" (lines corrected in the answer)" if relocated else ""))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("brief")
    b.add_argument("clone")
    b.add_argument("sha")
    b.add_argument("--out", required=True)
    c = sub.add_parser("check")
    c.add_argument("answer")
    c.add_argument("--at", required=True)
    c.add_argument("--reference", default="magi-v3")
    c.add_argument("--reference-root", default="/var/lib/magi/reference")
    a = ap.parse_args()
    if a.cmd == "brief":
        brief(a.clone, a.sha, a.out)
    else:
        check(a.answer, a.at, a.reference, a.reference_root)


if __name__ == "__main__":
    main()
