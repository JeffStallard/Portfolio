# Portfolio publishing pipeline

The Portfolio repository owns the public-facing portfolio website and blog, not the featured projects themselves. It follows the [shared documentation lifecycle and governance](https://github.com/JeffStallard/Documentation-Pipeline/blob/c68525694a14ed3f816f7d90d39385ee4cd829f6/Documentation/Lifecycle.md); the common QA workflow is pinned to the same immutable version used by Documentation Engineering and Perryville.

## Project updates and publication

1. Review Vale, Lychee, Markdownlint, and QA test email.
2. Open a pull request from `content` to `main`. Confirm the required project build succeeds and review the current QA report.
3. Merge using a standard merge commit.

## Portfolio website publication

1. Switch to the Portfolio repo `content` branch.
2. Commit changes to `content`, then review the consolidated advisory QA reports and the [permanent Portfolio QA review log (issue #1)](https://github.com/JeffStallard/Portfolio/issues/1).
3. Open a pull request from `content` to `main`. The **Build and publish portfolio** workflow builds Docusaurus, assembles the publication assets, and validates internal links against the assembled site. A failed internal-link check fails the required `build` check and blocks the merge.
4. Merge to `main` through a standard merge commit. GitHub Actions repeats the build and internal-link validation, then deploys to GitHub Pages only if they succeed.
5. Check the **post-deployment-links** job, which verifies the published Portfolio URLs after deployment. Investigate any failures and correct them through the normal pull request process.
6. Visually verify navigation, blog posts, project links, PDFs, thumbnails, and the site maps at [the published portfolio](https://jeffstallard.github.io/Portfolio/). Record issues and correct them on `content`.

## Link validation

| Stage | What is checked | Failure behavior |
| --- | --- | --- |
| Source QA | Lychee checks external HTTP and HTTPS links. Portfolio's own URLs are excluded because they may refer to new, unpublished content. | Advisory findings go into the permanent QA review log. |
| Pre-deployment | The required build checks generated HTML links, referenced images, PDFs, stylesheets, scripts, and the sitemap against the assembled site. | Missing internal targets fail the build, blocking the pull request merge or production deployment. |
| Post-deployment | The same list of Portfolio URLs is checked over HTTP after GitHub Pages deployment succeeds. Transient failures are retried. | Persistent failures fail the post-deployment job and appear in the workflow summary. The site has already been published; this does not roll it back. |

The link manifest is retained for 30 days as the `portfolio-link-manifest` workflow artifact. Post-deployment checks cover the published Portfolio paths and assets discovered in generated HTML and the sitemap, not the content of linked third-party websites. Lychee continues to check those external URLs in source QA. Docusaurus route checks and manual verification supplement automated validation; HTTP success does not establish content accuracy or validate dynamically generated links and in-page anchor destinations.

See [Build and publish portfolio](https://github.com/JeffStallard/Portfolio/actions/workflows/publish-portfolio.yml) for the build and post-deployment reports.

## Reporting dashboards

Doc-Engineering collects public cross-repository metrics and publishes daily JSON snapshots to its dedicated `reporting-data` branch. Portfolio owns the dashboard interface, which retrieves that JSON when opened. Changes to dashboard presentation follow the normal Portfolio pull request and Docusaurus build/deploy process; refreshing reporting data does not redeploy the Portfolio website. The [reporting implementation](https://github.com/JeffStallard/Doc-Engineering/tree/main/reporting) defines the metrics and repository coverage.

## Governance

* Each repository retains its own branches, history, configurations, advisory QA log and publishing workflow. Portfolio QA runs on `content` pushes, pull requests targeting `main`, and manual dispatch. QA artifacts are retained for 30 days; reports persist in the permanent review issue. Advisory findings require human review and do not replace the production build.

* Prior to migration, the existing portfolio source and QA history were part of Digital Asset Management, now Doc-Engineering. Its [historical QA log](https://github.com/JeffStallard/Doc-Engineering/issues/97) is preserved. Do not edit legacy compatibility copies in Documentation Engineering as website source.

* Never publish confidential or unapproved material. Both branches of a public repository are publicly readable. Keep `content` permanent and protect `main` with pull-request/build requirements as appropriate.
