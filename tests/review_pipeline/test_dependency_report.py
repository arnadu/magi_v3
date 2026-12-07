"""The dependency report: Dependabot alerts set against a lockfile by code. Offline."""
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "alert-triage" / "scripts"))
import dependency_report as dr  # noqa: E402

LOCK = {"packages": {
    "": {"name": "magi-v3", "devDependencies": {"vitest": "^3"}},
    "packages/worker": {"name": "@magi/worker", "dependencies": {"sdk": "^1", "uuid": "^11"}},
    "node_modules/@magi/worker": {"resolved": "packages/worker", "link": True},
    "node_modules/sdk": {"version": "1.0.0", "dependencies": {"hono": "^4", "uuid": "^8"}},
    "node_modules/hono": {"version": "4.13.13"},
    "node_modules/uuid": {"version": "8.3.2"},
    "packages/worker/node_modules/uuid": {"version": "11.1.1"},
    "node_modules/vitest": {"version": "3.2.7", "dev": True, "dependencies": {"tinypool": "^1"}},
    "node_modules/tinypool": {"version": "1.1.1", "dev": True},
    "node_modules/gone/node_modules/busboy": {"version": "2.1.1"},
    "node_modules/busboy": {"version": "3.2.3"},
}}


def alert(n, pkg, rng, patched="9.9.9", sev="medium"):
    return {"source": "dependabot", "number": n, "package": pkg, "vulnerableRange": rng,
            "patched": patched, "severity": sev, "advisory": f"GHSA-{n}", "summary": "s"}


def by_number(rep):
    return {r["number"]: r for r in rep["alerts"]}


def test_versions_and_github_ranges():
    assert dr.in_range("4.13.13", ">= 4.5.1, <= 4.13.15") is True
    assert dr.in_range("4.13.16", "< 4.13.16") is False
    assert dr.in_range("2.1.0-beta.6", ">= 2.1.0-beta.7, < 4.1.12") is False
    assert dr.in_range("2.1.0", ">= 2.1.0-beta.7, < 4.1.12") is True
    assert dr.in_range("x", "< 1") is None


def test_each_alert_is_classified_from_the_lockfile():
    rep = dr.report([
        alert(1, "hono", "< 4.13.16"),
        alert(2, "uuid", "< 11.1.1"),
        alert(3, "tinypool", "<= 2.1.0", sev="critical"),
        alert(4, "busboy", "< 3.2.1", sev="high"),
        alert(5, "uuid", "< 8.0.0"),
        alert(6, "left-pad", "< 2"),
        {"source": "code-scanning", "number": 7},
    ], LOCK)
    r = by_number(rep)
    assert set(r) == {1, 2, 3, 4, 5, 6}
    assert r[1]["status"] == "production"
    assert r[1]["copies"][0]["chains"] == [["@magi/worker", "sdk@1.0.0", "hono@4.13.13"]]
    assert "upgrade `sdk`" in r[1]["fix"] and "npm override" in r[1]["fix"]
    # Node resolves the workspace's own uuid 11.1.1 for the worker, and the hoisted 8.3.2 for sdk.
    uuid_copies = {c["path"]: c for c in r[2]["copies"]}
    assert uuid_copies["packages/worker/node_modules/uuid"]["vulnerable"] is False
    assert uuid_copies["node_modules/uuid"]["chains"] == [["@magi/worker", "sdk@1.0.0", "uuid@8.3.2"]]
    assert r[3]["status"] == "development-only"
    assert r[3]["copies"][0]["chains"] == [["magi-v3", "vitest@3.2.7", "tinypool@1.1.1"]]
    assert r[4]["status"] == "stale-entry" and "stale" in r[4]["fix"]
    assert r[5]["status"] == "no-vulnerable-copy" and r[5]["fix"] is None
    assert r[6]["status"] == "not-installed"
    assert rep["counts"] == {"open": 6, "production": 2, "productionBySeverity": {"medium": 2},
                             "productionWithoutFix": 0, "developmentOnly": 1, "staleEntry": 1,
                             "noVulnerableCopy": 2}
    assert rep["alerts"][0]["status"] == "production"


def test_a_direct_dependency_is_upgraded_where_it_is_declared():
    rep = dr.report([alert(1, "vitest", "< 4.1.11", patched="4.1.11")], LOCK)
    assert by_number(rep)[1]["fix"] == "upgrade `vitest` to 4.1.11 or later in magi-v3"


def test_the_report_states_its_limitation(tmp_path):
    rep = dr.report([alert(1, "hono", "< 4.13.16", patched=None)], LOCK)
    assert rep["counts"]["productionWithoutFix"] == 1
    dr.write(rep, str(tmp_path / "d.json"), "abcdef0123456789")
    md = (tmp_path / "d.md").read_text()
    assert "Reachability not assessed" in md and "`abcdef012345`" in md
    assert json.loads((tmp_path / "d.json").read_text())["limitation"] == dr.LIMITATION
