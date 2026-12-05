"""priorities.py: the product priorities file is sound, and its Markdown view is fresh."""
import copy
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "magi-dev" / "skills" / "product-backlog" / "scripts"))
import priorities  # noqa: E402

TEAM = REPO / "config" / "teams" / "magi-dev" / "team"
DOC = json.loads((TEAM / "product-priorities.json").read_text())


def test_the_committed_file_is_sound_and_its_view_is_fresh():
    assert priorities.problems(DOC) == []
    assert (TEAM / "product-priorities.md").read_text() == priorities.render(DOC), (
        "product-priorities.md is stale: run priorities.py render")


def test_an_issue_placed_twice_or_open_and_unplaced_is_reported():
    doc = copy.deepcopy(DOC)
    doc["items"][0]["includes"]["issues"].append(54)
    doc["leftToTheLead"]["bugs"].remove(91)
    found = priorities.problems(doc, open_issues=set(priorities.placements(DOC)) | {999})
    assert any(p.startswith("#54 is placed 2 times") for p in found)
    assert "#91 is open but placed nowhere" in found
    assert "#999 is open but placed nowhere" in found


def test_ranks_reasons_and_dependencies_are_checked():
    doc = copy.deepcopy(DOC)
    ranked = [i for i in doc["items"] if i["state"] == "ranked"]
    ranked[1]["rank"] = ranked[0]["rank"]
    ranked[2].pop("rankReason")
    ranked[3]["dependsOn"] = ["P-99"]
    unranked = next(i for i in doc["items"] if i["state"] == "unranked")
    unranked["rank"] = 9
    found = priorities.problems(doc)
    assert any(p.startswith("ranks must run 1..") for p in found)
    assert any(ranked[2]["id"] in p and "rankReason" in p for p in found)
    assert f"{ranked[3]['id']}: depends on unknown P-99" in found
    assert f"{unranked['id']}: only a ranked item has a rank" in found
