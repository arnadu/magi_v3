#!/usr/bin/env python3
"""dependency_report.py — the open Dependabot alerts set against the lockfile, by code, no model.

    python3 dependency_report.py --alerts alerts.json --lock package-lock.json --out deps.json

For each alert: every installed copy of the package (version, whether it is in the vulnerable
range, whether only development installs it), the chain of dependencies that pulls each
vulnerable copy in from one of our workspaces, and the fix (the first patched version, and
whether it is a direct upgrade or goes through a parent or an npm override). Writes <out> (the
rows and their counts) and the same as Markdown beside it (<out> with `.md`).

It does not say whether MAGI can reach the vulnerable code: that needs the libraries' own code
and their callers, which the triage does not analyse. A production alert is to be treated as
applicable; its answer is the upgrade.

`--alerts` holds the `security-alerts` tool's output ({"alerts": [...]}); other sources are
ignored.
"""
import argparse
import json
import os
import re
import sys

LIMITATION = ("Reachability not assessed: MAGI does not analyse third-party library code. "
              "Treat every production alert as applicable; its answer is the upgrade.")
SEVERITIES = ("critical", "high", "medium", "moderate", "low")
MAX_CHAINS = 2


# ── versions ──────────────────────────────────────────────────────────────


def parse_version(text):
    """`2.1.0-beta.7` → a sortable key; a release sorts after its pre-releases."""
    m = re.fullmatch(r"v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+\S*)?", text.strip())
    if not m:
        return None
    pre = m.group(4)
    pre_key = tuple((0, int(p), "") if p.isdigit() else (1, 0, p) for p in pre.split(".")) if pre else ()
    return (int(m.group(1)), int(m.group(2) or 0), int(m.group(3) or 0), 0 if pre else 1, pre_key)


def in_range(version, vulnerable_range):
    """GitHub's range form: comma-separated clauses such as `>= 4.5.1, <= 4.13.15`. None when
    either side cannot be read."""
    v = parse_version(version)
    if v is None or not vulnerable_range.strip():
        return None
    for clause in vulnerable_range.split(","):
        m = re.fullmatch(r"\s*(<=|>=|<|>|=)?\s*(\S+)\s*", clause)
        bound = parse_version(m.group(2)) if m else None
        if bound is None:
            return None
        op = m.group(1) or "="
        ok = {"<": v < bound, "<=": v <= bound, ">": v > bound, ">=": v >= bound, "=": v == bound}[op]
        if not ok:
            return False
    return True


# ── the lockfile ──────────────────────────────────────────────────────────


def parent_dir(key):
    """The folder whose node_modules a lockfile key was installed into."""
    i = key.rfind("/node_modules/")
    if i >= 0:
        return key[:i]
    return ""


def resolve(packages, from_key, name):
    """Node's lookup: the nearest node_modules/<name> from `from_key` up to the root."""
    d = from_key
    while True:
        cand = (d + "/" if d else "") + "node_modules/" + name
        if cand in packages:
            return cand
        if d == "":
            return None
        d = parent_dir(d)


def label(packages, key):
    entry = packages.get(key, {})
    if "node_modules/" not in key:
        return entry.get("name") or key or "(root)"
    return f"{key.rsplit('node_modules/', 1)[1]}@{entry.get('version', '?')}"


class Lock:
    def __init__(self, data):
        self.packages = {k: v for k, v in data.get("packages", {}).items() if not v.get("link")}
        self.required_by = {}
        for key, entry in self.packages.items():
            fields = ("dependencies", "optionalDependencies", "peerDependencies")
            if "node_modules/" not in key:
                fields += ("devDependencies",)  # a workspace's or the root's own
            for field in fields:
                for dep in entry.get(field, {}) or {}:
                    target = resolve(self.packages, key, dep)
                    if target:
                        self.required_by.setdefault(target, set()).add(key)

    def copies(self, name):
        return sorted(k for k in self.packages if k.endswith("node_modules/" + name)
                      and k.rsplit("node_modules/", 1)[1] == name)

    def chains(self, key):
        """Shortest chains from a workspace (or the root) down to `key`, at most MAX_CHAINS."""
        out, frontier, seen = [], [[key]], {key}
        while frontier and len(out) < MAX_CHAINS:
            nxt = []
            for path in frontier:
                for req in sorted(self.required_by.get(path[0], ())):
                    if req in seen:
                        continue
                    if "node_modules/" not in req:
                        out.append([req, *path])
                    else:
                        seen.add(req)
                        nxt.append([req, *path])
            frontier = nxt
        return out[:MAX_CHAINS]


# ── the report ────────────────────────────────────────────────────────────


def fix_for(alert, chains, packages):
    patched = alert.get("patched")
    pkg = alert.get("package")
    if not patched:
        return "no patched version released yet"
    direct = {packages[c[0]].get("name") or c[0] for c in chains if len(c) == 2}
    parents = sorted({label(packages, c[1]).rsplit("@", 1)[0] for c in chains if len(c) > 2})
    parts = []
    if direct:
        parts.append(f"upgrade `{pkg}` to {patched} or later in {', '.join(sorted(direct))}")
    if parents:
        parts.append(f"upgrade {', '.join(f'`{p}`' for p in parents)} to a version that takes "
                     f"`{pkg}` {patched} or later, or add an npm override")
    return "; ".join(parts) or f"`{pkg}` {patched} or later"


def row(alert, lock):
    copies = []
    for key in lock.copies(alert.get("package", "")):
        entry = lock.packages[key]
        vulnerable = in_range(entry.get("version", ""), alert.get("vulnerableRange", ""))
        chains = lock.chains(key) if vulnerable is not False else []
        copies.append({
            "path": key,
            "version": entry.get("version"),
            "vulnerable": vulnerable,
            "developmentOnly": bool(entry.get("dev")),
            # A vulnerable copy no workspace reaches is a lockfile entry nothing installs.
            "installed": bool(chains) if vulnerable is not False else None,
            "chains": [[label(lock.packages, k) for k in c] for c in chains],
            "_keys": chains,
        })
    vulnerable_copies = [c for c in copies if c["vulnerable"] is not False]
    exposed = [c for c in vulnerable_copies if c["installed"]]
    if not copies:
        status = "not-installed"
    elif not vulnerable_copies:
        status = "no-vulnerable-copy"
    elif not exposed:
        status = "stale-entry"
    elif all(c["developmentOnly"] for c in exposed):
        status = "development-only"
    else:
        status = "production"
    chain_keys = [k for c in exposed for k in c["_keys"]]
    for c in copies:
        del c["_keys"]
    if status in ("production", "development-only"):
        fix = fix_for(alert, chain_keys, lock.packages)
    elif status == "stale-entry":
        fix = ("no dependency installs the vulnerable copy: a stale `package-lock.json` entry; "
               "regenerating the lockfile (`npm install`) removes it")
    else:
        fix = None
    return {
        "number": alert.get("number"),
        "package": alert.get("package"),
        "severity": str(alert.get("severity") or "unknown").lower(),
        "advisory": alert.get("advisory"),
        "summary": alert.get("summary", ""),
        "vulnerableRange": alert.get("vulnerableRange"),
        "patched": alert.get("patched"),
        "status": status,
        "copies": copies,
        "fix": fix,
    }


def counts(rows):
    prod = [r for r in rows if r["status"] == "production"]
    by_sev = {}
    for r in prod:
        by_sev[r["severity"]] = by_sev.get(r["severity"], 0) + 1
    return {
        "open": len(rows),
        "production": len(prod),
        "productionBySeverity": {s: by_sev[s] for s in SEVERITIES if s in by_sev}
        | {s: n for s, n in by_sev.items() if s not in SEVERITIES},
        "productionWithoutFix": sum(1 for r in prod if not r["patched"]),
        "developmentOnly": sum(1 for r in rows if r["status"] == "development-only"),
        "staleEntry": sum(1 for r in rows if r["status"] == "stale-entry"),
        "noVulnerableCopy": sum(1 for r in rows if r["status"] in ("no-vulnerable-copy", "not-installed")),
    }


# ── Image packages ────────────────────────────────────────────────────────
# An image scan (trivy) reports packages the image adds: npm's own bundle, OS packages, the
# platform's Python venv. Their files are not in the repository, so no investigation of the
# repository can say anything about them; what can be said is where the package comes from and
# which version fixes it.

ORIGINS = [  # (path prefix in the image, where the package comes from, what fixes it)
    ("usr/local/lib/node_modules/npm/", "npm, bundled with Node and pinned in the Dockerfile",
     "a newer npm (the Dockerfile's `npm install -g npm@...`) or a newer Node base image"),
    ("usr/local/lib/node_modules/", "a global npm package installed in the Dockerfile",
     "a newer version in the Dockerfile"),
    ("opt/magi/venv/", "the platform's Python venv (pip installs in the Dockerfile)",
     "a newer pin in the Dockerfile's pip install"),
    ("opt/ms-playwright/", "Playwright's browser", "a newer Playwright"),
    ("usr/", "an OS package of the base image",
     "a newer base image digest, or an `apt-get upgrade` of the package in the Dockerfile"),
    ("var/lib/dpkg/", "an OS package of the base image",
     "a newer base image digest, or an `apt-get upgrade` of the package in the Dockerfile"),
]


def scanner_fields(message):
    """trivy's message: `Package: tar`, `Installed Version: 7.5.22`, `Fixed Version: 8.0.0`..."""
    out = {}
    for line in str(message or "").splitlines():
        key, sep, value = line.partition(":")
        if sep:
            out[key.strip().lower()] = value.strip()
    return out


def image_row(alert):
    path = alert.get("path", "")
    f = scanner_fields(alert.get("message"))
    origin, fix = next(((o, x) for p, o, x in ORIGINS if path.startswith(p)),
                       ("a file the image adds", "a rebuilt image with the fixed version"))
    return {
        "number": alert.get("number"),
        "tool": alert.get("tool"),
        "rule": alert.get("rule"),
        "severity": str(alert.get("severity") or f.get("severity") or "unknown").lower(),
        "package": f.get("package"),
        "installed": f.get("installed version"),
        "fixed": f.get("fixed version") or None,
        "path": path,
        "origin": origin,
        "fix": fix if f.get("fixed version") else "no fixed version published yet",
    }


def image_report(alerts, in_repo):
    """Code-scanning alerts whose file is not in the repository (`in_repo(path)` false)."""
    rows = sorted((image_row(a) for a in alerts
                   if a.get("source") == "code-scanning" and not in_repo(a.get("path", ""))),
                  key=lambda r: (SEVERITIES.index(r["severity"]) if r["severity"] in SEVERITIES else 9,
                                 r["package"] or ""))
    return {"counts": {"open": len(rows), "withFix": sum(1 for r in rows if r["fixed"])},
            "alerts": rows}


def report(alerts, lock_data, in_repo=None):
    lock = Lock(lock_data)
    rows = sorted((row(a, lock) for a in alerts if a.get("source") == "dependabot"),
                  key=lambda r: (r["status"] != "production", SEVERITIES.index(r["severity"])
                                 if r["severity"] in SEVERITIES else 9, r["package"] or ""))
    rep = {"limitation": LIMITATION, "counts": counts(rows), "alerts": rows}
    if in_repo is not None:
        rep["image"] = image_report(alerts, in_repo)
    return rep


STATUS_TEXT = {
    "production": "production",
    "development-only": "development only",
    "no-vulnerable-copy": "no installed copy in the vulnerable range",
    "stale-entry": "only in a stale lockfile entry",
    "not-installed": "not in the lockfile",
}


def markdown(rep, commit=None):
    c = rep["counts"]
    lines = ["# Dependency alerts", "",
             f"Built by code from the open Dependabot alerts and `package-lock.json`"
             + (f" at `{commit[:12]}`" if commit else "") + ".", "",
             f"**{rep['limitation']}**", "",
             f"{c['open']} open: {c['production']} in production, {c['developmentOnly']} development only, "
             f"{c['staleEntry']} only in a stale lockfile entry, "
             f"{c['noVulnerableCopy']} with no installed copy in the vulnerable range.", ""]
    for r in rep["alerts"]:
        lines.append(f"## #{r['number']} `{r['package']}` · {r['severity']} · {STATUS_TEXT[r['status']]}")
        lines.append(f"{r['summary']} ({r['advisory']}; vulnerable {r['vulnerableRange']}; "
                     f"patched {r['patched'] or 'none yet'})")
        for cp in r["copies"]:
            state = {True: "vulnerable", False: "not vulnerable", None: "range not readable"}[cp["vulnerable"]]
            if cp["installed"] is False:
                state += ", installed by no dependency"
            lines.append(f"- {cp['version']} at `{cp['path']}`: {state}"
                         + (", development only" if cp["developmentOnly"] else ""))
            for ch in cp["chains"]:
                lines.append(f"  - {' → '.join(ch)}")
        if r["fix"]:
            lines.append(f"- **Fix:** {r['fix']}")
        lines.append("")
    img = rep.get("image")
    if img:
        lines += ["# Image packages", "",
                  "Image-scan alerts on files the image adds, not in the repository: not "
                  "investigated, since no reading of the repository can settle them.", "",
                  f"{img['counts']['open']} open, {img['counts']['withFix']} with a fixed version.", ""]
        for r in img["alerts"]:
            lines.append(f"## #{r['number']} `{r['package'] or '?'}` {r['installed'] or ''} · "
                         f"{r['severity']} · {r['rule']}")
            lines.append(f"- At `{r['path']}`: {r['origin']}.")
            lines.append(f"- **Fix:** {r['fixed'] or ''} {r['fix']}".replace("  ", " "))
            lines.append("")
    return "\n".join(lines)


def write(rep, out, commit=None):
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    for path, text in ((out, json.dumps(rep, indent=1) + "\n"),
                       (os.path.splitext(out)[0] + ".md", markdown(rep, commit) + "\n")):
        tmp = f"{path}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--alerts", required=True)
    ap.add_argument("--lock", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    with open(a.alerts, encoding="utf-8") as f:
        alerts = json.load(f).get("alerts", [])
    with open(a.lock, encoding="utf-8") as f:
        rep = report(alerts, json.load(f))
    write(rep, a.out)
    print(json.dumps(rep["counts"]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
