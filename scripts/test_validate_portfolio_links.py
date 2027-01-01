import pathlib
import tempfile
import unittest

from validate_portfolio_links import BASE, clean_url, local_target, own_url, public_url, scan


class LinkValidationTests(unittest.TestCase):
    def test_scope(self):
        self.assertTrue(own_url(BASE + "samples/file.pdf"))
        self.assertTrue(own_url(BASE.rstrip("/")))
        self.assertFalse(own_url("https://jeffstallard.github.io/Perryville/"))
        self.assertFalse(own_url("https://other.example/Portfolio/"))

    def test_pages_and_encoded_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "samples").mkdir()
            (root / "about").mkdir()
            (root / "samples" / "My file.pdf").write_bytes(b"pdf")
            (root / "samples" / "cover.png").write_bytes(b"png")
            (root / "about" / "index.html").write_text(
                '<a href="../samples/My%20file.pdf">Sample</a>', encoding="utf-8")
            (root / "index.html").write_text(
                '<a href="/Portfolio/about/">About</a>'
                '<img src="/Portfolio/samples/cover.png">'
                '<a href="' + BASE + 'samples/My%20file.pdf#page=1">PDF</a>'
                '<a href="https://jeffstallard.github.io/Perryville/">Project</a>'
                '<a href="#top">Anchor</a>', encoding="utf-8")
            (root / "sitemap.xml").write_text("<urlset/>", encoding="utf-8")
            urls, missing = scan(root)
            self.assertEqual(missing, [])
            self.assertIn(BASE + "about/", urls)
            self.assertIn(BASE + "samples/My%20file.pdf", urls)
            self.assertIn(BASE + "samples/cover.png", urls)
            self.assertNotIn("https://jeffstallard.github.io/Perryville/", urls)
            self.assertIsNone(local_target(root, BASE + "%2e%2e/secret"))
            self.assertEqual(public_url(pathlib.Path("about/index.html")), BASE + "about/")
            self.assertEqual(clean_url(BASE, "samples/My file.pdf?download=1#page=2"),
                             BASE + "samples/My%20file.pdf?download=1")
            (root / "index.html").write_text('<img src="/Portfolio/samples/missing.png">', encoding="utf-8")
            _, missing = scan(root)
            self.assertTrue(any("missing.png" in entry for entry in missing))
            (root / "sitemap.xml").write_text("<urlset><url><loc>" + BASE + "missing/</loc></url></urlset>", encoding="utf-8")
            _, missing = scan(root)
            self.assertTrue(any("sitemap.xml" in entry for entry in missing))

    def test_only_error_page_metadata_is_exempt(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "index.html").write_text("<h1>Home</h1>", encoding="utf-8")
            (root / "sitemap.xml").write_text("<urlset/>", encoding="utf-8")
            (root / "404.html").write_text(
                '<link rel="canonical" href="' + BASE + '404.html/">'
                '<link rel="alternate" href="' + BASE + '404.html/">'
                '<a href="/Portfolio/">Home</a>', encoding="utf-8")
            urls, missing = scan(root)
            self.assertEqual(missing, [])
            self.assertNotIn(BASE + "404.html/", urls)
            self.assertIsNone(local_target(root, BASE + "404.html/"))
            (root / "index.html").write_text('<a href="/Portfolio/404.html/">Broken link</a>', encoding="utf-8")
            _, missing = scan(root)
            self.assertTrue(any("404.html/" in entry for entry in missing))

    def test_missing_directory_index(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "empty").mkdir()
            self.assertIsNone(local_target(root, BASE + "empty/"))


if __name__ == "__main__":
    unittest.main()
