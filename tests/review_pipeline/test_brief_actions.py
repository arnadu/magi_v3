"""actions.py: every open register entry lands in exactly one group of recommended actions."""
import datetime as dt
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "daily-brief" / "scripts"))
import actions  # noqa: E402

NOW = dt.datetime(2026, 12, 4, 22, 0, tzinfo=dt.timezone.utc)


def entry(line, found="2026-12-01", route=None):
    e = actions.parse_heading(line)
    return {**e, "found": found, "route": route}


def names(groups, name):
    return [e["id"] for e in groups[name]]


def test_a_well_formed_title_line_reads_its_severity_and_status():
    e = actions.parse_heading("### CR-010 · HIGH · fixed, verified — the daemon hangs")
    assert (e["id"], e["severity"], e["status"], e["malformed"]) == ("CR-010", "HIGH", "fixed, verified", False)
    assert e["title"] == "the daemon hangs"
    assert actions.parse_heading("## not an entry") is None


def test_a_drifted_title_line_or_status_is_listed_to_correct_not_trusted():
    drifted = actions.parse_heading("### CR-004 · issue · MEDIUM · non-blocking — clobbers state")
    assert drifted["severity"] == "MEDIUM" and drifted["malformed"]
    odd = actions.parse_heading("### MD-005 · MEDIUM · qa-lead J-04 — stale-tab guard")
    assert odd["malformed"]
    groups = actions.group([{**drifted, "found": None}, {**odd, "found": None}], NOW)
    assert sorted(names(groups, "Register to correct")) == ["CR-004", "MD-005"]
    assert not groups["Act now"] and not groups["Later"]


def test_open_entries_are_grouped_and_ended_ones_left_out():
    entries = [
        entry("### CR-020 · HIGH · new — high code defect"),
        entry("### MD-010 · MEDIUM · imported — security, medium"),
        entry("### CR-021 · MEDIUM · new — routed to appsec", route="appsec"),
        entry("### CR-022 · MEDIUM · new — code, medium"),
        entry("### MD-011 · LOW · new — security, low"),
        entry("### DC-040 · LOW · fix proposed — old low doc", found="2026-10-20"),
        entry("### CR-023 · LOW · new — recent low", found="2026-12-03"),
        entry("### CR-024 · HIGH · fixed, verified — done"),
        entry("### CR-025 · LOW · false positive — not a defect"),
        entry("### CR-026 · MEDIUM · accepted risk — kept on purpose"),
    ]
    groups = actions.group(entries, NOW)
    assert names(groups, "Act now") == ["CR-020", "CR-021", "MD-010"]
    assert names(groups, "Later") == ["CR-022", "MD-011", "CR-023"]
    assert names(groups, "Discard?") == ["DC-040"]
    shown = {i for g in groups.values() for i in (e["id"] for e in g)}
    assert not shown & {"CR-024", "CR-025", "CR-026"}


def test_the_section_names_each_entry_once_and_caps_long_groups():
    many = [entry(f"### DC-{100 + i} · MEDIUM · new — doc {i}") for i in range(12)]
    lines = actions.section(many, NOW)
    assert "**Later** (12)" in lines
    assert sum(1 for ln in lines if ln.startswith("- DC-")) == actions.SHOWN_PER_GROUP
    assert "- and 2 more." in lines
    assert actions.section([entry("### CR-024 · HIGH · fixed, verified — done")], NOW) == [
        "- Nothing open in the register."]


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
