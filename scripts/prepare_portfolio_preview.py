"""Stage an isolated Cloudflare Pages PR preview from the validated site."""
import argparse
import json
import pathlib
import re
import shutil
import urllib.parse

LIVE = "https://jeffstallard.github.io/Portfolio/"
TEXT_SUFFIXES = {".html", ".js", ".css", ".json", ".xml", ".txt", ".webmanifest", ".map"}

def prepare(site, output, base, commit):
    site, output = pathlib.Path(site).resolve(), pathlib.Path(output).resolve()
    parts = urllib.parse.urlsplit(base)
    if (parts.scheme != "https" or not re.fullmatch(r"pr-[1-9][0-9]*\.[a-z0-9-]+\.pages\.dev", parts.netloc)
            or parts.path != "/Portfolio/" or parts.query or parts.fragment):
        raise ValueError("Expected a PR-specific Pages preview URL")
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Expected a full reviewed commit SHA")
    if not (site / "index.html").is_file() or output.exists() or output.is_relative_to(site) or site.is_relative_to(output):
        raise ValueError("Use a validated site and a new, separate preview output directory")
    root = output / "Portfolio"
    shutil.copytree(site, root)
    for file in root.rglob("*"):
        if file.is_file() and file.suffix.lower() in TEXT_SUFFIXES:
            value = file.read_text(encoding="utf-8")
            value = value.replace(LIVE, base).replace(LIVE.rstrip("/"), base.rstrip("/"))
            if file.suffix.lower() == ".html":
                value = re.sub(r"(?i)<head(?:\s[^>]*)?>", lambda m: m.group(0) + '<meta name="robots" content="noindex, nofollow">', value, count=1)
            file.write_text(value, encoding="utf-8")
    (output / "_headers").write_text("/*\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: no-referrer\n", encoding="utf-8")
    (output / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    (root / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    (output / "index.html").write_text('<!doctype html><html><head><meta name="robots" content="noindex, nofollow"><title>Portfolio PR preview</title></head><body><a href="/Portfolio/">Open the Portfolio PR preview</a></body></html>',encoding="utf-8")
    (root / "preview-build.json").write_text(json.dumps({"commit":commit,"base":base})+"\n",encoding="utf-8")

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("site");p.add_argument("output");p.add_argument("base");p.add_argument("commit")
    a=p.parse_args()
    prepare(a.site,a.output,a.base,a.commit)
