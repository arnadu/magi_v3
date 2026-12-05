"""roadmap.py: the roadmap is sound, every document it cites exists, and its Markdown view is fresh."""
import copy
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "magi-dev" / "skills" / "product-roadmap" / "scripts"))
import roadmap  # noqa: E402

DOC = json.loads((REPO / "docs" / "roadmap.json").read_text())


def test_the_committed_roadmap_is_sound_and_its_view_is_fresh():
    assert roadmap.problems(DOC, root=str(REPO)) == []
    assert (REPO / "MAGI_V3_ROADMAP.md").read_text() == roadmap.render(DOC), (
        "MAGI_V3_ROADMAP.md is stale: run roadmap.py render docs/roadmap.json > MAGI_V3_ROADMAP.md")


def by_id(doc, did):
    return next(d for d in doc["deliverables"] if d["id"] == did)


def test_issues_placed_twice_or_unplaced_are_reported():
    doc = copy.deepcopy(DOC)
    by_id(doc, "OPS-1")["includes"]["issues"].append(54)
    doc["issueTriage"]["leftToTheLead"]["bugs"].remove(91)
    found = roadmap.problems(doc, open_issues=set(roadmap.placements(DOC)) | {999})
    assert any(p.startswith("#54 is placed 2 times") for p in found)
    assert "#91 is open but placed nowhere" in found
    assert "#999 is open but placed nowhere" in found


def test_structure_priorities_and_citations_are_checked():
    doc = copy.deepcopy(DOC)
    by_id(doc, "GOV-1.2")["parent"] = "RUN-1"
    by_id(doc, "OPS-2")["dependsOn"] = ["OPS-99"]
    by_id(doc, "SPEND-3").pop("parkedReason")
    by_id(doc, "AGENT-1")["includes"]["docs"] = ["docs/no-such-file.md"]
    doc["priorities"].append({"deliverable": "SPEND-3", "reason": "x", "by": "sponsor", "date": "2026-12-05"})
    doc["priorities"].append({"deliverable": "DEV-1", "reason": "", "by": "maybe", "date": ""})
    found = roadmap.problems(doc, root=str(REPO))
    assert "GOV-1.2: a part's id starts with its parent's (RUN-1.)" in found
    assert "OPS-2: depends on unknown OPS-99" in found
    assert "SPEND-3: a parked deliverable needs parkedReason" in found
    assert "AGENT-1: cites docs/no-such-file.md, which does not exist" in found
    assert "priorities: SPEND-3 is parked, not planned or in progress" in found
    assert "priorities: DEV-1 is ranked twice" in found
