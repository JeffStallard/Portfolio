import pathlib
import tempfile
import unittest
from prepare_portfolio_preview import prepare

class PreviewTests(unittest.TestCase):
    def test_isolation_and_rewriting(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);site=root/"site";site.mkdir()
            html='<html><head></head><body><a href="https://jeffstallard.github.io/Portfolio/samples/a.pdf">local</a><a href="https://jeffstallard.github.io/Perryville/">project</a></body></html>'
            (site/"index.html").write_text(html,encoding="utf-8")
            (site/"a.js").write_text('const qa="https://portfolio-qa-review.jmstallard.workers.dev";const page="https://jeffstallard.github.io/Portfolio/blog/";',encoding="utf-8")
            preview=root/"preview";base="https://pr-123.portfolio-preview.pages.dev/Portfolio/"
            prepare(site,preview,base,"a"*40)
            rendered=(preview/"Portfolio"/"index.html").read_text(encoding="utf-8")
            self.assertIn(base+"samples/a.pdf",rendered)
            self.assertIn("https://jeffstallard.github.io/Perryville/",rendered)
            self.assertIn('noindex',rendered)
            self.assertEqual((site/"index.html").read_text(encoding="utf-8"),html)
            self.assertIn("X-Robots-Tag: noindex",(preview/"_headers").read_text())
            self.assertIn(base+"blog/",(preview/"Portfolio"/"a.js").read_text())
    def test_reject_live_and_existing_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            site=pathlib.Path(tmp)/"site";site.mkdir();(site/"index.html").write_text("index")
            with self.assertRaises(ValueError):prepare(site,pathlib.Path(tmp)/"out","https://jeffstallard.github.io/Portfolio/","a"*40)
            with self.assertRaises(ValueError):prepare(site,site,"https://pr-1.preview.pages.dev/Portfolio/","a"*40)

if __name__ == "__main__":unittest.main()
