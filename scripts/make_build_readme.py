#!/usr/bin/env python3
"""Write the per-folder release readme that the nightly uploads next to the binaries.

Says what changed since the last successful build of the products in that folder:

    Release 2026-12-15 03:00 (UTC+8)

    Git:
    - Branch  : main
    - Commit  : 4a1bc6f
    - Title   : [emotion-display] fix(gif): ...

    Changes:
    - 2026-12-14 18:09  78614791  Merge remote-tracking branch 'origin/main' ...
    - 2026-12-14 18:02  e8f0ea10  fix(ci): Render the readme Git block ...

    Products this run (3):
    - ed-pengu
    - ...

Newest first, every commit with its own time. No SHA256: the nightly writes this
before the builds run, so it has no binaries to hash — the uploaded names already
carry the stamp and the repo tag. Run it in a full checkout (fetch-depth: 0) so
`git log <since>..HEAD` has the history.
"""

import argparse
import datetime
import os
import pathlib
import subprocess
import sys

TZ = datetime.timezone(datetime.timedelta(hours=8), "UTC+8")
# `format-local` needs the process timezone; runners are UTC.
GIT_ENV = dict(os.environ, TZ="Asia/Hong_Kong")
LOG_FORMAT = "--format=%h%x00%ad%x00%s"
LOG_DATE = "--date=format-local:%Y-%m-%d %H:%M"


def git(*args: str, env=None) -> str:
    out = subprocess.run(["git", *args], capture_output=True, text=True, check=True, env=env)
    return out.stdout.strip()


def entries(since: str):
    """`<time>  <sha>  <subject>` per commit, newest first."""
    span = f"{since}..HEAD" if since else "-1"
    raw = git("log", LOG_DATE, LOG_FORMAT, span, env=GIT_ENV)
    lines = []
    for row in raw.splitlines():
        parts = row.split("\x00")
        if len(parts) == 3:
            sha, when, subject = parts
            lines.append(f"{when}  {sha}  {subject}")
    return lines


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--products", required=True, help="comma separated product ids")
    ap.add_argument("--since", default="", help="last successful build sha; blank = first build")
    ap.add_argument("--since-when", default="", help="unused, kept for older callers")
    ap.add_argument("--release", default="", help="UTC+8 'YYYY-MM-DD HH:MM'; default now")
    args = ap.parse_args()

    # GITHUB_REF_NAME is the branch the nightly was started for; a detached checkout
    # (workflow_dispatch on a branch) would otherwise print HEAD.
    branch = os.environ.get("GITHUB_REF_NAME") or git("rev-parse", "--abbrev-ref", "HEAD")
    commit = git("rev-parse", "--short", "HEAD")
    title = git("log", "-1", "--format=%s")
    products = [p.strip() for p in args.products.split(",") if p.strip()]
    lines = entries(args.since)

    release = args.release or datetime.datetime.now(TZ).strftime("%Y-%m-%d %H:%M")
    body = [
        f"Release {release} (UTC+8)",
        "",
        # Feishu's markdown preview collapses unindented lines into one paragraph,
        # so every field is a real list item.
        "Git:",
        f"- Branch  : {branch}",
        f"- Commit  : {commit}",
        f"- Title   : {title}",
        "",
        "Changes:",
    ]
    body += [f"- {line}" for line in lines] or ["- (no commits)"]
    body += ["", f"Products this run ({len(products)}):"]
    body += [f"- {p}" for p in products]
    body.append("")
    pathlib.Path(args.out).write_text("\n".join(body), encoding="utf-8")
    print(
        f"[readme] {args.out}: {len(lines)} commit(s), {len(products)} product(s), "
        f"since={args.since[:7] or 'first build'}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
