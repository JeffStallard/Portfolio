# Owner publishing controls

This service is independent of the QA review service. Its GitHub App must be private and installed **only** for Documentation-Pipeline, Doc-Engineering, Perryville and Portfolio. Grant repository Contents read/write (required by GitHub's PR merge API), Pull requests read/write, Actions read, Checks read and Metadata read; do not allow bypass actors or grant admin, secrets, issues, workflows or account permissions. The app uses a GitHub App user access token rather than a broad personal access token. The UI is presented only on Live and publishing mutations require an authenticated owner session, a server-side repository/branch allowlist and a fresh confirmation. The Worker validates owner ID and uses state, PKCE, encrypted D1 sessions and one-time exchange codes. The 30-minute session is memory-only on the website.

## Provision separately from QA

1. Create a Cloudflare Worker for publishing and a separate D1 database. Execute `schema.sql` and bind the database as `DB`.
2. Create the private publishing GitHub App; set its single callback to the Worker origin plus `/oauth/callback`, disable webhooks and wildcard callbacks, and install on the four listed repositories only. No private key is required for this user OAuth flow.
3. Set the Worker variables `BACKEND_ORIGIN`, `GITHUB_CLIENT_ID` and, when previews are enabled, `PREVIEW_PROJECT`. Create encrypted secrets `GITHUB_CLIENT_SECRET` and `SESSION_KEY` (32 random bytes base64url-encoded). Disable invocation logs/traces to avoid retaining OAuth codes. Deploy `worker.mjs` separately from the Docusaurus site.
4. After checking the Worker health endpoint and verifying OAuth, configure `portfolio-site/src/components/publishingConfig.js` with its public origin through a protected pull request. Never store secrets in the repo.

## Deployed configuration

The dedicated private GitHub App is **Stallard Portfolio Publishing**, installed on the four documentation repositories only. The Worker is `portfolio-publishing` at `https://portfolio-publishing.jmstallard.workers.dev`, with the D1 database `portfolio-publishing-sessions` bound as `DB`. The callback is registered at `/oauth/callback`. The app's OAuth client secret and session encryption key are encrypted Worker secrets; invocation logs and traces are disabled. The preview project is `stallard-portfolio-preview`. No app bypass or branch protection changes were made.

## Operator flow

- Create all PRs compares current content and main and opens missing content-to-main pull requests. No-change rows and existing PRs are skipped. A fresh plan is shown first.
- Merge eligible PRs only considers owner repository content-to-main PRs; it requires current-base QA/build success where workflows exist, a fresh explicit confirmation with exact head and base SHAs, and GitHub mergeability. GitHub branch-protection enforcement remains authoritative. The reusable Documentation-Pipeline repository has no independent PR QA workflow: review the changes manually.
- Shared pipeline changes block project merges; project merges block Portfolio until their current main-branch production workflows succeed. Re-run or update stale PRs as needed. A merge may trigger asynchronous deployments, so refresh before the next batch. Batches are not atomic across repositories; individual results are reported, and GitHub rejects unsafe merges. Reusable shared workflows are pinned to commit SHAs: merging Documentation-Pipeline does not by itself upgrade the callers' pins.
- **Review test site** opens the successful Portfolio PR preview. **Approve & Deploy to Live** selects only the eligible Portfolio PR, then requires a separate confirmation of its exact reviewed head and base. It does not directly deploy: merging triggers the normal protected GitHub Pages workflow.
- Status values and links are read live with the authenticated token. Advisory QA findings can remain even when a workflow passes. Do not authorize a merge until reviewing relevant findings and the preview.

## Portfolio PR preview

The normal Portfolio PR build tests and assembles the same site as production, but does not deploy GitHub Pages. The complete build is available as the `portfolio-pr-site` Actions artifact for 14 days. To activate the hosted preview job, create a separate Cloudflare Pages Direct Upload project (do not reuse the Live site), configure the repo variable `PORTFOLIO_PREVIEW_PROJECT` and `CLOUDFLARE_ACCOUNT_ID`, and the encrypted Actions secret `CLOUDFLARE_PAGES_API_TOKEN` (Cloudflare Pages Edit, restricted to the selected account). The job only handles same-repository `content` PRs targeting `main`; it uploads to a PR-specific preview branch, validates preview links, and verifies the displayed commit. With the same project name configured in the publishing Worker, it requires that preview success and exact PR-head marker before allowing Portfolio merges. Normal production deployment remains exclusively `main`.

The preview URL is `https://pr-N.PROJECT.pages.dev/Portfolio/`. The preview is no-index, not private unless separately protected by Cloudflare Access. All write controls are disabled outside the Live origin; the Worker rejects other origins. Public repository content is still public. Preview sites should not include private draft data. PR previews have separate URLs; the branch alias reflects the latest successful deployment. The Actions artifact may be downloaded even before Cloudflare is configured.

## Tests

Run `node --test publishing-backend/worker.test.mjs` using Node 24 and `python3 -m unittest discover -s scripts -p 'test_*portfolio*.py'`. The tests use in-memory SQLite and mocked GitHub calls; they never create or merge real PRs.
