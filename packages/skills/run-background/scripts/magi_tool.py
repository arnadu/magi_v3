"""
magi_tool.py — Python SDK for the MAGI Tool API server.

Stdlib only (urllib.request) — no pip install required.
Works in any Python 3.8+ environment including the shared venv.

Usage in a background script (after copying this file next to it — see SKILL.md):
    import sys, os
    sys.path.insert(0, os.path.dirname(__file__))
    import magi_tool

    result = magi_tool.fetch_url("https://example.com")
    result = magi_tool.research("What is NVDA's current P/E ratio?")
    magi_tool.post_message("lead-analyst", "Done", "Refresh complete.")

Environment (injected by daemon when running as a background job):
    MAGI_TOOL_URL    — Tool API base URL (default: http://localhost:4001)
    MAGI_TOOL_TOKEN  — Bearer token (required)
"""

import json
import os
import re
import urllib.error
import urllib.request

_url = os.environ.get("MAGI_TOOL_URL", "http://localhost:4001")
_token = os.environ.get("MAGI_TOOL_TOKEN", "")


class Refused(ValueError):
    """The Tool API refused the call before running it: the agent or the mission is over its
    spend cap. Nothing was spent; the same call is refused until the cap is raised."""

    refused = True


class ToolError(Exception):
    """Raised when the tool API returns an error field."""


_CALL_ID_RE = re.compile(r"[A-Za-z0-9._:-]{1,128}")


def call_tool(name: str, **params) -> dict:
    """POST /tools/<name> with JSON params; waits up to 135 s. See call_tool_timeout."""
    return call_tool_timeout(name, 135, params)


def call_tool_timeout(name: str, timeout_s: float, params: dict, call_id: str | None = None) -> dict:
    """
    POST /tools/<name> with JSON params and return the parsed response, waiting up to
    timeout_s (a sub-agent such as investigate or research runs for minutes).

    call_id names a sub-agent call within this job (letters, digits and . _ : -, at most 128):
    when the job is restarted and makes the same call again, the sub-agent continues from its
    stored steps, or returns its stored answer at no cost, instead of starting over.

    Raises:
        ToolError: if the server returns {"error": "..."}.
        urllib.error.URLError: on network failures.
        ValueError: on non-200 HTTP status.
    """
    if not _token:
        raise RuntimeError("MAGI_TOOL_TOKEN is not set — run this script via the daemon")

    body = json.dumps(params).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Content-Length": str(len(body)),
        "Authorization": f"Bearer {_token}",
    }
    if call_id is not None:
        if not _CALL_ID_RE.fullmatch(call_id):
            raise ValueError(f"call_id {call_id!r}: letters, digits and . _ : - only, at most 128")
        headers["X-Magi-Call-Id"] = call_id
    req = urllib.request.Request(f"{_url}/tools/{name}", data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:  # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected -- URL is the loopback tool API server; no user input reaches scheme or host
            data = json.loads(resp.read())
    except urllib.error.HTTPError as e:
        body_text = e.read().decode("utf-8", errors="replace")
        if e.code == 503:
            raise Refused(f"Tool API HTTP {e.code}: {body_text}") from e
        raise ValueError(f"Tool API HTTP {e.code}: {body_text}") from e

    if "error" in data:
        raise ToolError(data["error"])
    return data


# ---------------------------------------------------------------------------
# Convenience wrappers
# ---------------------------------------------------------------------------

def fetch_url(url: str, max_images: int = 3) -> dict:
    """Fetch a URL, extract text (Readability/mupdf), optionally caption images."""
    return call_tool("fetch-url", url=url, max_images=max_images)


def research(
    question: str,
    max_age_hours: int = 12,
    context_files: list[str] | None = None,
    output_path: str | None = None,
    call_id: str | None = None,
) -> dict:
    """
    Delegate a research question to the Research agentic sub-loop.

    Args:
        question:       The specific research question to answer.
        max_age_hours:  Cache freshness threshold (0 = always fresh).
        context_files:  Paths to files injected as context (SearchWeb disabled).
        output_path:    Write the finding text to this file as well.
        call_id:        Names this call within the job, so a restarted job continues it
                        (see call_tool_timeout).
    """
    kwargs: dict = {"question": question, "max_age_hours": max_age_hours}
    if context_files:
        kwargs["context_files"] = context_files
        kwargs["max_age_hours"] = 0  # always fresh when context provided
    if output_path:
        kwargs["output_path"] = output_path
    # Research may run 10 minutes (its maxRuntimeMs, which the Tool API honours).
    return call_tool_timeout("research", 11 * 60, kwargs, call_id)


def investigate(
    question: str,
    answer_schema: dict,
    skill_file: str | None = None,
    briefing: str | None = None,
    reference: str | None = None,
    max_turns: int | None = None,
    max_usd: float | None = None,
    call_id: str | None = None,
) -> dict:
    """
    One question to a clean-context sub-agent (the Investigate tool); returns
    {"answer": <JSON matching answer_schema>, "reference": {"name", "commit"} | None, "turns",
    "cost_usd"}, plus "incomplete": {"reason": "time" | "turns" | "cost", "note"} when it ran out
    before finishing: its answer is then what it had, and the note says what it did not finish.
    Raises ToolError when the answer does not match the schema after its repair turn; the error
    ends with "(cost_usd <n>)", what the failed investigation cost.
    call_id names this call within the job, so a restarted job continues it (see
    call_tool_timeout).
    """
    params: dict = {"question": question, "answer_schema": answer_schema}
    for key, value in (("skill_file", skill_file), ("briefing", briefing),
                       ("reference", reference), ("max_turns", max_turns),
                       ("max_usd", max_usd)):
        if value is not None:
            params[key] = value
    # Investigate answers within 5 minutes; its maxRuntimeMs backstop is 10, honoured by the Tool API.
    data = call_tool_timeout("investigate", 11 * 60, params, call_id)
    return json.loads(data["result"]["content"][0]["text"])


def search_web(query: str) -> dict:
    """Search the web via Brave Search API."""
    return call_tool("search-web", query=query)


def inspect_image(path: str, question: str = "Describe this image in detail.") -> dict:
    """Run the vision LLM on a local image file."""
    return call_tool("inspect-image", path=path, question=question)


def post_message(to: str, subject: str, body: str) -> dict:
    """Send a mailbox message to another agent."""
    return call_tool("post-message", to=to, subject=subject, body=body)


def get_text(result: dict) -> str:
    """Extract the concatenated text from a tool result dict."""
    content = result.get("result", {}).get("content", [])
    return "".join(
        block.get("text", "") for block in content if block.get("type") == "text"
    )
