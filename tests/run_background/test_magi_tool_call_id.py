"""magi_tool's call_id: sent as the X-Magi-Call-Id header, refused locally when malformed (ADR-0047)."""
import importlib
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "packages" / "skills" / "run-background" / "scripts"))


@pytest.fixture
def tool(monkeypatch):
    monkeypatch.setenv("MAGI_TOOL_TOKEN", "t")
    import magi_tool
    mod = importlib.reload(magi_tool)
    sent = []

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return json.dumps({"result": {"content": [{"text": json.dumps({"answer": {}})}]}}).encode()

    def urlopen(req, timeout):
        sent.append(req)
        return Resp()

    monkeypatch.setattr(mod.urllib.request, "urlopen", urlopen)
    return mod, sent


def test_call_id_is_sent_as_a_header(tool):
    mod, sent = tool
    mod.investigate("q", {"type": "object"}, call_id="CR-9:abc:investigation")
    assert sent[0].get_header("X-magi-call-id") == "CR-9:abc:investigation"


def test_no_call_id_sends_no_header(tool):
    mod, sent = tool
    mod.investigate("q", {"type": "object"})
    assert sent[0].get_header("X-magi-call-id") is None


def test_a_malformed_call_id_is_refused_before_sending(tool):
    mod, sent = tool
    with pytest.raises(ValueError):
        mod.research("q", call_id="a b/../c")
    assert sent == []
