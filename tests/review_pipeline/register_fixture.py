"""A register of work for tests: entries written in the Markdown the reviewers used to write,
converted by the real converter (convert_register.py), so each test also exercises the
conversion and the fixtures stay readable."""
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "config" / "teams" / "software-factory" / "skills" / "findings-register" / "scripts"))
import convert_register  # noqa: E402


def write_register(folder, text):
    """`text` holds `### ID · SEVERITY · status — title` entries, each with its `- **Field:**`
    lines; each becomes events in `folder/events.jsonl`. An entry without an Owner line gets its
    prefix's owner."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for block in text.split("### ")[1:]:
        (folder / f"{block[:6]}.md").write_text("### " + block)
    log = folder / "events.jsonl"
    if log.exists():
        log.unlink()
    assert convert_register.main([str(folder), "--write"]) == 0
