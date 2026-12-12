"""roadmap.py: the roadmap is sound, every document it cites exists, and its Markdown view is fresh."""
import copy
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "product-roadmap" / "scripts"))
import roadmap  # noqa: E402

DOC = json.loads((REPO / "docs" / "roadmap.json").read_text())


def test_the_committed_roadmap_is_sound_and_its_view_is_fresh():
    """roadmap.sound: the committed file passes every check of roadmap.py."""
    assert roadmap.problems(DOC, root=str(REPO)) == []
    assert (REPO / "MAGI_V3_ROADMAP.md").read_text() == roadmap.render(DOC), (
        "MAGI_V3_ROADMAP.md is stale: run roadmap.py render docs/roadmap.json > MAGI_V3_ROADMAP.md")


def test_the_catalog_describes_the_statuses_the_roadmap_uses():
    entities = {e["id"]: e for e in json.loads((REPO / "docs" / "product" / "catalog.json").read_text())["entities"]}
    assert set(entities["deliverable"]["states"]) == set(roadmap.STATUSES)
    assert {s["status"] for s in DOC["sprints"]} <= set(entities["sprint"]["states"])


def test_a_catalog_gap_names_the_deliverable_that_closes_it():
    """catalog.gaps-tracked"""
    doc = copy.deepcopy(DOC)
    doc["catalogGaps"][0]["deliverable"] = "no-such-deliverable"
    assert len(roadmap.problems(doc)) == len(roadmap.problems(DOC)) + 1


def by_id(doc, did):
    return next(d for d in doc["deliverables"] if d["id"] == did)


def issue(doc, number):
    return next(r for r in doc["issues"] if r["number"] == number)


def test_every_issue_has_one_valid_row():
    """issue.placed-once"""
    doc = copy.deepcopy(DOC)
    doc["issues"].append(dict(issue(doc, 54)))
    issue(doc, 87)["placement"] = "no-such-deliverable"
    issue(doc, 91).pop("kind")
    doc["issues"].remove(issue(doc, 31))
    found = roadmap.problems(doc, open_issues={r["number"] for r in DOC["issues"]} | {999})
    assert "#54 has two rows" in found
    assert "#87: placement 'no-such-deliverable' is not a deliverable, 'lead' or 'close'" in found
    assert "#91: left to the lead as one of bug, security, quality" in found
    assert "#31 is open but has no row" in found
    assert "#999 is open but has no row" in found
    assert "#119 has a row but is no longer open: drop it" in roadmap.problems(
        DOC, open_issues={r["number"] for r in DOC["issues"]} - {119})


def test_journeys_and_deliverables_stay_tied():
    doc = copy.deepcopy(DOC)
    by_id(doc, "data-encrypted-at-rest")["fixes"] = []
    by_id(doc, "schedule-form").pop("otherwiseFor")
    by_id(doc, "email-alerts")["fixes"] = [{"mission": "gold-digest", "step": 99}]
    found = roadmap.problems(doc)
    assert "mission household-economist step 6: is missing and no deliverable fixes it" in found
    assert "data-encrypted-at-rest: names the journey steps it fixes, or otherwiseFor" in found
    assert "schedule-form: names the journey steps it fixes, or otherwiseFor" in found
    assert "email-alerts: fixes unknown step gold-digest 99" in found


def test_tags_rationale_order_and_citations_are_checked():
    """deliverable.justified"""
    doc = copy.deepcopy(DOC)
    by_id(doc, "model-call-gate").pop("harmSoFar")
    by_id(doc, "developer-address").pop("temporaryUntil")
    by_id(doc, "email-alerts").pop("whyHere")
    by_id(doc, "missions-archived").pop("parkedReason")
    by_id(doc, "machine-fits-team")["nature"] = "wish"
    by_id(doc, "product-manager")["dependsOn"] = ["development-lead", "nothing"]
    by_id(doc, "editable-templates")["docs"] = ["docs/no-such-file.md"]
    by_id(doc, "review-before-merge")["sprint"] = "31"
    found = roadmap.problems(doc, root=str(REPO))
    assert "model-call-gate: a bug fix states harmSoFar" in found
    assert "developer-address: a tactical deliverable states temporaryUntil" in found
    assert "email-alerts: a deliverable in a sprint needs whyHere" in found
    assert "missions-archived: a parked deliverable needs parkedReason" in found
    assert any(p.startswith("machine-fits-team: nature 'wish' is not one of") for p in found)
    assert "product-manager: is ordered before development-lead, which it depends on" in found
    assert "product-manager: depends on unknown nothing" in found
    assert "editable-templates: cites docs/no-such-file.md, which does not exist" in found
    assert any(p.startswith("deliverables: list each sprint's deliverables together") for p in found)


def test_next_lists_the_first_open_deliverables_in_order():
    lines = roadmap.next_lines(DOC, 2)
    assert len(lines) == 2 and lines[0].startswith("1. ")
    first_open = next(d for d in DOC["deliverables"] if d["status"] in roadmap.OPEN)
    assert first_open["id"] in lines[0]


def test_needs_are_time_ranges_and_late_sprints_are_reported():
    doc = copy.deepcopy(DOC)
    by_id(doc, "schedule-form")["neededWithin"] = "soon"
    by_id(doc, "machine-fits-team").pop("judged")
    doc["sprints"][1]["targetEnd"] = "2026-01-01"
    found = roadmap.problems(doc)
    assert any(p.startswith("schedule-form: neededWithin 'soon' is not one of") for p in found)
    assert "machine-fits-team: a time range needs the date it was judged (judged: YYYY-MM-DD)" in found
    assert "sprints: target end dates go forward in the sprints' order" in found
    late = {"id": "x", "status": "planned", "sprint": "28h", "neededWithin": "1 month", "judged": "2026-12-07"}
    assert roadmap.needed_by(late).isoformat() == "2027-01-07"
    doc = copy.deepcopy(DOC)
    doc["deliverables"].insert(0, late)
    conflicts = roadmap.date_conflicts(doc)
    assert any(c.startswith("x: needed by 2027-01-07 (1 month from 2026-12-07), but sprint 28h ends") for c in conflicts)
    assert roadmap.needed_by({"neededWithin": "1 month", "judged": "2027-01-31"}).isoformat() == "2027-02-28"
