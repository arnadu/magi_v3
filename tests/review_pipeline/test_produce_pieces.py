"""The code reviewer's producer, offline: a git repository in a temporary folder stands in for the
reference copy, and a stand-in extractor (a few lines of Python) for review-units.mjs, which has
its own test in packages/agent-runtime-worker/tests/review-units.unit.test.ts."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "code-queue" / "scripts"))
import pieces  # noqa: E402
import produce_pieces  # noqa: E402

# The stand-in extractor: `function NAME` opens a unit that ends at the next line starting `}`.
STUB = '''import json, re, sys
out = {}
for f in sys.argv[1:]:
    lines, units, cur = open(f).read().splitlines(), [], None
    for n, l in enumerate(lines, 1):
        m = re.match(r"(export )?function (\\w+)", l)
        if m:
            cur = {"name": m.group(2), "kind": "function", "start": n, "branches": l.count("if")}
        elif cur and l.startswith("}"):
            cur["end"] = n; units.append(cur); cur = None
    out[f] = units
print(json.dumps(out))
'''


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def write(root, path, text):
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)


PY_BASE = "def f(x):\n    return x + 1\n\n\ndef g():\n    return 2\n"
PY_HEAD = "import os\n\n\ndef f(x):\n    if x:\n        return x + 2\n    return 0\n\n\ndef h():\n    return 3\n"
TS_BASE = "import { a } from './a';\n\nexport function keep() {\n  return 1;\n}\n\nfunction other() {\n  return 2;\n}\n"
TS_HEAD = "import { a } from './a';\nimport { b } from './b';\n\nexport function keep() {\n  if (a) return b;\n  return 1;\n}\n\nfunction other() {\n  return 2;\n}\n"


@pytest.fixture
def world(tmp_path):
    work = tmp_path / "work"
    work.mkdir()
    git(work, "init", "-q", "-b", "main")
    git(work, "config", "user.email", "t@t")
    git(work, "config", "user.name", "t")
    write(work, "scripts/security/watched-guards.json", '{"guards": []}')
    write(work, "pkg/src/calc.py", PY_BASE)
    write(work, "pkg/src/mod.ts", TS_BASE)
    write(work, "pkg/src/old_name.py", "def same():\n    return 1\n")
    write(work, "deploy.sh", "#!/bin/sh\necho one\n")
    write(work, "README.md", "# r\n")
    write(work, "package-lock.json", "{}\n")
    write(work, "tests/test_calc.py", "def test_f():\n    assert True\n")
    git(work, "add", "-A")
    git(work, "commit", "-qm", "base")
    base = git(work, "rev-parse", "HEAD").strip()
    write(work, "pkg/src/calc.py", PY_HEAD)
    write(work, "pkg/src/mod.ts", TS_HEAD)
    git(work, "mv", "pkg/src/old_name.py", "pkg/src/new_name.py")
    write(work, "deploy.sh", "#!/bin/sh\necho two\n")
    write(work, "README.md", "# r\nmore\n")
    write(work, "package-lock.json", '{"x": 1}\n')
    git(work, "add", "-A")
    git(work, "commit", "-qm", "fix: f handles zero")
    head = git(work, "rev-parse", "HEAD").strip()
    ref = tmp_path / "ref" / "magi-v3"
    ref.mkdir(parents=True)
    git(tmp_path, "clone", "-q", "--bare", str(work), str(ref / "mirror.git"))
    (ref / "current").symlink_to(work)
    (ref / "status.json").write_text(json.dumps({"commit": head}))
    stub = tmp_path / "units.py"
    stub.write_text(STUB)
    return {"tmp": tmp_path, "work": work, "ref": ref, "base": base, "head": head,
            "units": f"{sys.executable} {stub}"}


def run(w, *extra, now=1_000_000.0):
    state, out = w["tmp"] / "state", w["tmp"] / "out" / "items.jsonl"
    args = ["--reference", "magi-v3", "--state", str(state), "--out", str(out),
            "--units-cmd", w["units"], "--wait-seconds", "0", *extra]
    assert produce_pieces.main(args, reference_root=str(w["ref"].parent), now=now) == 0
    items = {i["id"]: i for i in map(json.loads, out.read_text().splitlines())}
    return items, json.loads((state / "last-run.json").read_text())


def test_every_changed_path_is_cut_into_pieces_routed_or_skipped_with_a_reason(world):
    items, report = run(world, "--since", world["base"])
    assert sorted(items) == [
        "piece:deploy.sh#(changes)",
        "piece:pkg/src/calc.py#f",
        "piece:pkg/src/calc.py#g",
        "piece:pkg/src/calc.py#h",
        "piece:pkg/src/mod.ts#keep",
    ]
    assert items["piece:pkg/src/calc.py#g"]["facts"]["change"] == "removed"
    assert {s["why"] for s in report["skipped"]} >= {
        "lockfile", "pure rename of pkg/src/old_name.py", "top level: imports only"}
    assert report["routed"] == [{"path": "README.md", "to": "documenter"}]
    assert report["base"] == world["base"] and report["head"] == world["head"]


def test_the_briefing_carries_the_code_the_diff_and_the_facts_computed_by_code(world):
    items, _ = run(world, "--since", world["base"])
    f = items["piece:pkg/src/calc.py#f"]
    assert f["facts"] == {"path": "pkg/src/calc.py", "symbol": "f", "change": "changed",
                          "hash": f["facts"]["hash"]}
    b = f["briefing"]
    assert "    4  def f(x):" in b and "+        return x + 2" in b
    assert "fix: f handles zero" in b
    assert "- length now: 4" in b and "- length at the base: 2" in b
    assert "branches" not in b
    assert items["piece:pkg/src/calc.py#f"]["commit"] == world["head"]
    assert "- usual test: tests/test_calc.py" in b
    assert "- usual test changed in the range: no" in b
    keep = items["piece:pkg/src/mod.ts#keep"]["briefing"]
    shown = keep.split("```")[1]  # the piece's code, before its diff
    assert "export function keep()" in shown and "import { b }" not in shown


def test_a_second_run_keeps_the_queue_and_changes_no_fact(world):
    first, _ = run(world, "--since", world["base"])
    again, report = run(world, now=1_000_100.0)
    assert report["pieces"] == 0 and report["base"] == report["head"] == world["head"]
    assert {k: v["facts"] for k, v in again.items()} == {k: v["facts"] for k, v in first.items()}


def test_a_piece_leaves_the_queue_after_keep_days_without_a_change(world):
    run(world, "--since", world["base"])
    items, report = run(world, "--keep-days", "14", now=1_000_000.0 + 15 * 86400)
    assert items == {} and len(report["leftQueue"]) == 5


def test_the_first_run_without_since_starts_at_the_head(world):
    items, report = run(world)
    assert items == {} and report["base"] == world["head"]


def test_an_extractor_that_fails_leaves_the_typescript_file_as_one_top_level_piece(world):
    world["units"] = f"{sys.executable} -c 'raise SystemExit(3)'"
    items, report = run(world, "--since", world["base"])
    assert "piece:pkg/src/mod.ts#(top level)" in items
    assert report["errors"] and "TypeScript extractor failed" in report["errors"][0]


def test_since_must_name_a_commit(world, capsys):
    state, out = world["tmp"] / "s", world["tmp"] / "o.jsonl"
    rc = produce_pieces.main(["--reference", "magi-v3", "--state", str(state), "--out", str(out),
                              "--since", "nope", "--wait-seconds", "0"],
                             reference_root=str(world["ref"].parent))
    assert rc == 2 and "not a commit" in capsys.readouterr().err


@pytest.mark.parametrize("path,want", [
    ("package-lock.json", ("skip", "lockfile")),
    ("docs/api/control.openapi.json", ("skip", "generated (npm run docs:api)")),
    (".github/workflows/quality.yml", ("routed", "appsec")),
    ("docs/plans/x.md", ("routed", "documenter")),
    ("packages/a/tests/x.unit.test.ts", ("test", "")),
    ("tests/review_pipeline/test_x.py", ("test", "")),
    ("packages/a/src/x.ts", ("ts", "")),
    ("scripts/x.mjs", ("ts", "")),
    ("config/teams/software-factory/skills/q/scripts/x.py", ("python", "")),
    ("packages/control-plane/Dockerfile", ("shell", "")),
    ("scripts/x.sh", ("shell", "")),
    ("fly.control-dev.toml", ("config", "")),
    ("config/teams/software-factory.yaml", ("config", "")),
    ("Makefile", ("unclassified", "")),
    ("scripts/factory-bench/bench-code.mjs", ("skip", "a developer benchmark, run by hand: not part of the product")),
])
def test_classification(path, want):
    assert pieces.classify(path, "") == want


def test_a_file_without_extension_is_a_script_by_its_shebang():
    assert pieces.classify("packages/w/scripts/magi-task", "#!/bin/sh\nset -eu\n") == ("shell", "")
    assert pieces.classify("packages/w/scripts/magi-task", "plain") == ("unclassified", "")


def test_changed_lines_of_a_zero_context_diff():
    diff = "@@ -3,2 +3,3 @@\n-a\n-b\n+a\n+b\n+c\n@@ -10 +11,0 @@\n-gone\n"
    assert pieces.changed_lines(diff) == ({3, 4, 10}, {3, 4, 5, 11})


def test_imports_alone_are_wiring():
    text = "import { a,\n  b,\n} from './x';\nexport * from './y';\n\nconst z = 1;\n"
    assert pieces.only_wiring(text, [1, 2, 3, 4, 5])
    assert not pieces.only_wiring(text, [6])


def test_the_kind_loads_and_its_question_fills_from_every_produced_item(world):
    sys.path.insert(0, str(REPO / "packages" / "skills" / "review-pipeline" / "scripts"))
    import review  # noqa: E402

    kinds = review.load_kinds(str(REPO / "config" / "teams" / "software-factory" / "skills" / "code-queue"
                                  / "kinds"))
    kind = kinds["changed-piece"]
    assert Path(kind.skill).is_file() and Path(kind.recheck_skill).is_file()
    assert kind.positive_field in kind.schema["properties"]
    assert set(kind.positive_values) <= set(kind.schema["properties"][kind.positive_field]["enum"])
    assert kind.evidence_field in kind.schema["properties"]
    items, _ = run(world, "--since", world["base"])
    for item in items.values():
        assert item["kind"] == "changed-piece"
        assert "{" not in kind.question.format(**item["facts"])


def test_the_notifier_names_the_job_and_its_skill():
    sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "alert-triage" / "scripts"))
    import notify_triage  # noqa: E402

    subject, body, _ = notify_triage.decide("20261201T010000Z", {"findings": 2, "commit": "a" * 40},
                                            "2026-12-01", "", "Code review", "code-queue")
    assert subject == "Code review: 2 lead(s) to verify"
    assert "Follow skill code-queue, 'After a run'." in body


def test_the_debt_question_is_asked_only_of_a_piece_that_grew():
    unit = {"start": 1, "end": 40, "branches": 2}
    assert produce_pieces.grew({"unit": unit, "base": {"start": 1, "end": 20, "branches": 2}})
    assert produce_pieces.grew({"unit": unit, "base": {"start": 1, "end": 39, "branches": -1}})
    assert not produce_pieces.grew({"unit": unit, "base": {"start": 1, "end": 35, "branches": 1}})
    assert not produce_pieces.grew({"unit": unit, "base": None})


def test_a_piece_that_grew_carries_the_debt_question_in_its_briefing(world):
    items, _ = run(world, "--since", world["base"])
    assert "This piece grew" not in items["piece:pkg/src/calc.py#f"]["briefing"]


def test_the_growth_section_says_how_much_the_piece_grew():
    p = {"unit": {"start": 1, "end": 40, "branches": 7}, "base": {"start": 1, "end": 20, "branches": 2}}
    assert "from 20 to 40 lines and from 2 to 7 decision points" in produce_pieces.growth_section(p)


CATALOG = {
    "components": [{"id": "pkg-calc", "name": "Calculator", "layer": 1, "root": "pkg/src",
                    "paths": ["calc.py"]}],
    "operations": [{"id": "calc.add", "intent": "Add one", "actors": ["AG"], "home": "pkg-calc",
                    "rules": ["Zero stays zero"]}],
    "stores": [{"collection": "sums", "owner": "pkg-calc", "alsoWrittenBy": [], "entity": "sum"}],
    "entities": [{"id": "sum", "name": "Sum", "states": ["open"],
                  "invariants": [{"id": "sum.positive", "text": "A sum is never negative", "enforced": False}]}],
}


def test_a_piece_is_briefed_with_what_the_catalog_expects_and_the_alerts_on_its_lines(world):
    write(world["work"], "docs/product/catalog.json", json.dumps(CATALOG))
    write(world["work"], "docs/security/entry-points.json", "[]")
    alerts = world["tmp"] / "alerts.json"
    alerts.write_text(json.dumps({"alerts": [
        {"source": "code-scanning", "number": 5, "tool": "CodeQL", "rule": "py/x", "severity": "high",
         "path": "pkg/src/calc.py", "line": 5, "message": "inside f"},
        {"source": "code-scanning", "number": 11, "tool": "CodeQL", "rule": "py/y", "severity": "low",
         "path": "pkg/src/calc.py", "line": 11, "message": "inside h"},
        {"source": "dependabot", "number": 3, "package": "x"},
    ]}))
    items, _ = run(world, "--since", world["base"], "--alerts", str(alerts))
    f = items["piece:pkg/src/calc.py#f"]["briefing"]
    assert "component `pkg-calc`" in f and "`calc.add`" in f and "Zero stays zero" in f
    assert "`sum.positive`: A sum is never negative (not yet enforced)" in f
    assert "alert 5 (CodeQL `py/x`, high) at line 5" in f and "alert 11" not in f
    assert "alert 11 (CodeQL `py/y`, low) at line 11" in items["piece:pkg/src/calc.py#h"]["briefing"]
    assert "What MAGI expects" not in items["piece:deploy.sh#(changes)"]["briefing"]


def test_the_component_rule_matches_the_catalogs_own():
    sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "code-queue" / "scripts"))
    import catalog  # noqa: E402

    cat, _ = catalog.load(str(REPO))
    assert catalog.component_of(cat, "packages/control-plane/src/scheduler.ts") == "cp-scheduler"
    assert catalog.component_of(cat, "packages/agent-runtime-worker/src/job-runner.ts") == "mm-jobs"
    assert catalog.component_of(cat, "packages/agent-runtime-worker/src/safe-drop-dir.ts") == "mm-isolation"
    assert catalog.component_of(cat, "tests/review_pipeline/test_review.py") is None
    assert catalog.component_of(cat, "config/teams/software-factory/team/bootstrap.md") == "team-software-factory"
    assert catalog.glob_matches("job-*", "job-runner.ts")
    assert not catalog.glob_matches("job-*", "jobs/runner.ts")


def test_a_file_of_a_skill_or_a_mission_is_briefed_with_what_must_hold_there():
    sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "code-queue" / "scripts"))
    import catalog  # noqa: E402

    cat, entries = catalog.load(str(REPO))
    skill = catalog.expectations(cat, entries, "packages/skills/review-pipeline/scripts/review.py")
    assert "`work-item.citations-checked`" in skill and "register-item" not in skill
    mission = catalog.expectations(
        cat, entries, "config/teams/software-factory/skills/findings-register/scripts/items.py")
    assert "`register-item.moves-by-policy`" in mission and "`factory.every-defect-blocks`" in mission
    other = catalog.expectations(cat, entries, "packages/skills/data-factory/scripts/catalog.py")
    assert "work-item" not in other


def callers_repo(tmp_path, files):
    work = tmp_path / "callers"
    work.mkdir()
    git(work, "init", "-q", "-b", "main")
    git(work, "config", "user.email", "t@t")
    git(work, "config", "user.name", "t")
    for path, text in files.items():
        write(work, path, text)
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "x")
    return produce_pieces.Git(str(work / ".git")), git(work, "rev-parse", "HEAD").strip()


def test_callers_are_calls_in_the_pieces_own_language_its_own_file_included(tmp_path):
    g, head = callers_repo(tmp_path, {
        "a/run.mjs": "async function startAll() {}\nstartAll();\n",
        "b/use.ts": "import { startAll } from './x';\nawait startAll();\n// startAll is documented\n",
        "c/other.ts": "export function startAll() {}\n",
        "d/script.py": "def startAll():\n    pass\nstartAll()\n",
    })
    got = produce_pieces.callers(g, head, "startAll", "a/run.mjs", (1, 1))
    assert got == ["a/run.mjs:2:startAll();", "b/use.ts:2:await startAll();"]


def test_a_name_too_common_for_a_word_match_gives_no_list(tmp_path):
    files = {f"m{i}/x.ts": "handleAll();\n" for i in range(produce_pieces.MAX_CALLERS + 1)}
    g, head = callers_repo(tmp_path, {"a/h.ts": "function handleAll() {}\n", **files})
    assert produce_pieces.callers(g, head, "handleAll", "a/h.ts") is None
