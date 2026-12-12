"""actions.py: every open item of the register of work lands in exactly one group of recommended
actions; an item past its severity's deadline is shown as such, and nothing is offered for
discarding (no finding is ignored, the sponsor, 2026-12-07)."""
import datetime as dt
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "daily-brief" / "scripts"))
import actions  # noqa: E402

NOW = dt.datetime(2026, 12, 4, 22, 0, tzinfo=dt.timezone.utc)


def entry(iid, severity, status="verified", found="2026-12-01", route=None):
    return {"id": iid, "severity": severity, "status": status, "title": f"{iid} title",
            "found": found, "route": route}


def names(groups, name):
    return [e["id"] for e in groups[name]]


def test_open_items_are_grouped_and_ended_ones_left_out():
    entries = [
        entry("CR-020", "HIGH"),
        entry("MD-010", "MEDIUM", "placed"),
        entry("CR-021", "MEDIUM", route="appsec"),
        entry("CR-022", "MEDIUM", "in progress"),
        entry("MD-011", "LOW"),
        entry("CR-023", "LOW", "fixed", found="2026-12-03"),
        entry("CR-024", "HIGH", "done"),
        entry("CR-025", "LOW", "closed (mistake)"),
        entry("CR-026", "MEDIUM", "closed (accepted risk)"),
    ]
    groups = actions.group(entries, NOW)
    assert names(groups, "Act now") == ["CR-020", "CR-021", "MD-010"]
    assert names(groups, "Later") == ["CR-022", "MD-011", "CR-023"]
    assert names(groups, "Past its deadline") == []
    shown = {i for g in groups.values() for i in (e["id"] for e in g)}
    assert not shown & {"CR-024", "CR-025", "CR-026"}
    assert "Discard?" not in groups


def test_an_item_past_its_deadline_is_shown_first_with_its_due_date():
    """register-item.deadline: each severity's deadline, counted from the day it was verified."""
    old_low = entry("DC-040", "LOW", found="2026-05-01")  # due 2026-10-28
    old_high = entry("CR-030", "HIGH", found="2026-11-01")  # due 2026-12-01
    fresh_high = entry("CR-031", "HIGH", found="2026-11-20")  # due 2026-12-20
    groups = actions.group([old_low, old_high, fresh_high], NOW)
    assert names(groups, "Past its deadline") == ["CR-030", "DC-040"]
    assert names(groups, "Act now") == ["CR-031"]
    assert actions.due(old_high) == "2026-12-01"
    assert "due 2026-10-28" in actions.line(old_low, NOW)


def test_the_section_names_each_item_once_caps_long_groups_and_reports_refused_lines():
    many = [entry(f"DC-{100 + i}", "MEDIUM") for i in range(12)]
    lines = actions.section(many, NOW)
    assert "**Later** (12)" in lines
    assert sum(1 for ln in lines if ln.startswith("- DC-")) == actions.SHOWN_PER_GROUP
    assert "- and 2 more." in lines
    assert actions.section([entry("CR-024", "HIGH", "done")], NOW) == ["- Nothing open in the register."]
    refused = actions.section([], NOW, ["line 7: not JSON"])
    assert refused[0].startswith("**The register's log has 1 line(s) items.py refuses**")
    assert "line 7: not JSON" in refused[0]


def test_the_brief_copies_the_development_leads_header_only():
    text = ("# Next for the developer\n\n**Item:** Add EditObjective\n**Source:** issue\n"
            "**Recommended:** 2026-12-05 (new)\n**Why now:** the tree drifts on every edit\n"
            "**Done when:** a one-field edit changes one field\n\n## Weighed against\n"
            "**Item:** not the header\n")
    lines = actions.next_lines(text)
    assert lines[0] == "- **Item:** Add EditObjective"
    assert "- **Done when:** a one-field edit changes one field" in lines
    assert not any("not the header" in ln or "Source" in ln for ln in lines)
    assert actions.next_lines("")[0].startswith("- No recommendation")
