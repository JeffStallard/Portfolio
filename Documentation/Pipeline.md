# Portfolio publishing pipeline

The Portfolio repository owns the public-facing portfolio website and blog, not the featured projects themselves. It follows the [shared documentation lifecycle and governance](https://github.com/JeffStallard/Documentation-Pipeline/blob/c68525694a14ed3f816f7d90d39385ee4cd829f6/Documentation/Lifecycle.md); the common QA workflow is pinned to the same immutable version used by Documentation Engineering and Perryville.

## Project updates and publication

1. In the relevant project repository, synchronize `content` with `main`, retaining all unpublished changes. Commit source changes to `content`.
2. Review advisory Vale, Lychee, Markdownlint and any project-specific QA results. Review or acknowledge the project's own permanent QA log.
3. Open a pull request from `content` to `main`. Confirm the required project build succeeds and review the current QA report.
4. Merge using a standard merge commit. Keep `content`, monitor the project's production deployment and verify its published site.
5. If the portfolio description, featured project links, or other portfolio content needs updating, follow the website publication process below. A project update alone does not require a portfolio deployment.

## Portfolio website publication

1. Switch to the Portfolio repository's `content` branch. Synchronize it with `main` first.
2. Edit website content or the featured project catalog. The project cards are maintained in `portfolio-site/src/pages/portfolio.md`; posts reside in `portfolio-site/blog/`. The portfolio links to independent published projects rather than building them.
3. Commit the changes to `content`; review the consolidated advisory QA reports and the [permanent Portfolio QA review log (issue #1)](https://github.com/JeffStallard/Portfolio/issues/1). Close the log when you've reviewed and acknowledged outstanding reports.
4. Open a pull request from `content` to `main`. The **Build and publish portfolio** workflow validates the Docusaurus site and its publication assets. Wait for the `build` check to succeed.
5. Merge to `main` through a standard merge commit and retain `content`. GitHub Actions builds Docusaurus, stages writing samples and resume, generates PDF thumbnails, creates HTML and XML site maps, and deploys to GitHub Pages.
6. Verify navigation, blog posts, project links, PDFs, thumbnails, and the site maps at [the published portfolio](https://jeffstallard.github.io/Portfolio/). Record issues and correct them on `content`.

## Governance

Each repository retains its own branches, history, configurations, advisory QA log and publishing workflow. Portfolio QA runs on `content` pushes, pull requests targeting `main`, and manual dispatch. QA artifacts are retained for 30 days; reports persist in the permanent review issue. Advisory findings require human review and do not replace the production build.

Prior to migration, the existing portfolio source and QA history were part of Digital Asset Management, now Doc-Engineering. Its [historical QA log](https://github.com/JeffStallard/Doc-Engineering/issues/97) is preserved. Do not edit legacy compatibility copies in Documentation Engineering as website source.

Never publish confidential or unapproved material. Both branches of a public repository are publicly readable. Keep `content` permanent and protect `main` with pull-request/build requirements as appropriate.
