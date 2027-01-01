#!/usr/bin/env python3
"""Check the assembled Portfolio site, then verify the same URLs after deployment."""

import argparse
import concurrent.futures
import html.parser
import json
import os
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

BASE = os.environ.get("PORTFOLIO_LINK_BASE", "https://jeffstallard.github.io/Portfolio/")
BASE_PARTS = urllib.parse.urlsplit(BASE)
PREFIX = BASE_PARTS.path


class Links(html.parser.HTMLParser):
    """Extract navigational links and publicly served assets from generated HTML."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.references = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for attribute in ("href", "src", "poster"):
            value = attrs.get(attribute)
            if value and tag != "base":
                metadata = tag == "link" and attribute == "href" and attrs.get("rel", "").lower() in ("canonical", "alternate")
                self.references.append((value, self.getpos()[0], metadata))
        srcset = attrs.get("srcset")
        if srcset and not srcset.lstrip().startswith("data:"):
            for entry in srcset.split(","):
                fields = entry.strip().split()
                if fields:
                    self.references.append((fields[0], self.getpos()[0], False))

    handle_startendtag = handle_starttag


def own_url(url):
    parts = urllib.parse.urlsplit(url)
    return (
        parts.scheme in ("http", "https")
        and parts.netloc.lower() == BASE_PARTS.netloc
        and (parts.path == PREFIX.rstrip("/") or parts.path.startswith(PREFIX))
    )


def public_url(relative):
    """Return the published URL for a path in the assembled site."""
    if relative.name == "index.html":
        parent = relative.parent.as_posix()
        return BASE if parent == "." else BASE + urllib.parse.quote(parent) + "/"
    return BASE + urllib.parse.quote(relative.as_posix())


def local_target(root, url):
    """Resolve a project URL to a file in the generated site; never escape the root."""
    path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
    if path == PREFIX.rstrip("/"):
        relative = ""
    elif path.startswith(PREFIX):
        relative = path[len(PREFIX):]
    else:
        return None
    target = (root / relative).resolve()
    if not target.is_relative_to(root.resolve()):
        return None
    if path.endswith("/") and not target.is_dir():
        return None
    if target.is_dir():
        target = target / "index.html"
    return target if target.is_file() else None


def clean_url(page, value):
    value = value.strip()
    if not value or value.startswith("#"):
        return None
    parsed = urllib.parse.urlsplit(urllib.parse.urljoin(page, value))
    # HTTP requests never include fragments; Docusaurus checks its own routes.
    # Percent-encode literal spaces and non-ASCII characters in authored paths.
    return urllib.parse.urlunsplit((
        parsed.scheme, parsed.netloc,
        urllib.parse.quote(parsed.path, safe="/%:@!$&'()*+,;=-._~"),
        parsed.query, ""
    ))


def scan(root):
    root = root.resolve()
    if not (root / "index.html").is_file():
        raise ValueError("Missing assembled site index.html")
    urls = {BASE, BASE + "sitemap.xml"}
    missing = []
    pages = sorted(root.rglob("*.html"))
    for page in pages:
        relative = page.relative_to(root)
        page_url = public_url(relative)
        if relative.as_posix() != "404.html":
            urls.add(page_url)
        parser = Links()
        parser.feed(page.read_text(encoding="utf-8"))
        for value, line, metadata in parser.references:
            url = clean_url(page_url, value)
            if not url or not own_url(url):
                continue
            # Docusaurus gives its intentional 404 fallback canonical/alternate
            # self-references with a trailing slash. These are not navigation links.
            if (relative.as_posix() == "404.html" and metadata
                    and urllib.parse.urlsplit(url).path in (PREFIX + "404.html", PREFIX + "404.html/")):
                continue
            urls.add(url)
            if local_target(root, url) is None:
                missing.append(f"{relative}:{line}: {value} -> {url}")
    sitemap = local_target(root, BASE + "sitemap.xml")
    if sitemap is None:
        missing.append("Missing generated sitemap.xml")
    else:
        for loc in ET.parse(sitemap).iter():
            if loc.tag.rsplit("}", 1)[-1] != "loc" or not loc.text:
                continue
            url = clean_url(BASE, loc.text)
            if url and own_url(url):
                urls.add(url)
                if local_target(root, url) is None:
                    missing.append(f"sitemap.xml: {loc.text} -> {url}")
    return sorted(urls), missing


def test_http(url, method="HEAD"):
    request = urllib.request.Request(
        url, method=method, headers={"User-Agent": "Portfolio-link-validation/1.0"}
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        if not 200 <= response.status < 300:
            raise ValueError(f"Unexpected HTTP {response.status}")
        if not own_url(response.geturl()):
            raise ValueError(f"Redirect outside Portfolio: {response.geturl()}")
        return response.status


def check_live(url):
    error = ""
    for delay in (0, 5, 15):
        if delay:
            time.sleep(delay)
        try:
            try:
                status = test_http(url)
            except urllib.error.HTTPError as exc:
                if exc.code not in (405, 501):
                    raise
                status = test_http(url, method="GET")
            return url, str(status), True
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            error = str(exc)
    return url, error, False


def summary(title, totals, errors):
    lines = [f"## {title}", "", totals, ""]
    if errors:
        lines += ["### Failures", "", "~~~text", *errors, "~~~", ""]
    for line in lines:
        print(line)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            output.write("\n".join(lines) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    pre = modes.add_parser("pre")
    pre.add_argument("--site", type=pathlib.Path, required=True)
    pre.add_argument("--manifest", type=pathlib.Path, required=True)
    post = modes.add_parser("post")
    post.add_argument("--manifest", type=pathlib.Path, required=True)
    args = parser.parse_args()
    if args.mode == "pre":
        urls, missing = scan(args.site)
        summary("Pre-deployment internal link validation",
                f"Checked {len(urls)} distinct Portfolio URLs against the assembled site.",
                missing)
        if missing:
            return 1
        args.manifest.write_text(json.dumps({"base": BASE, "urls": urls}, indent=2) + "\n", encoding="utf-8")
        return 0

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    urls = manifest["urls"]
    if manifest["base"] != BASE or not urls or not all(own_url(url) for url in urls):
        raise ValueError("Missing or invalid Portfolio link manifest")
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(check_live, urls))
    errors = [f"{url}: {status}" for url, status, success in results if not success]
    for url, status, success in results:
        print(("PASS" if success else "FAIL") + f" {status} {url}")
    summary("Post-deployment live link validation",
            f"{len(results) - len(errors)} of {len(results)} Portfolio URLs responded successfully.",
            errors)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
