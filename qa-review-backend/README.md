# QA review acknowledgment service

Portfolio issue #12. Docusaurus remains a static GitHub Pages site. Its modal uses the public GitHub Issues API to read permanent QA review logs. This separate, optional Cloudflare Worker authorizes only the verified owner, JeffStallard (GitHub ID 121772336), to close the three known permanent QA logs. It cannot edit documentation, branches, pull requests, or arbitrary issues. No GitHub token or app client secret is published to the website.

## Provision and configure (owner)

1. Create a Cloudflare Worker (Free plan is sufficient for expected usage) and a D1 database. Initialize the database using schema.sql; bind it to the Worker as DB. Deploy worker.mjs as its module entry point. Record the HTTPS Worker origin without a trailing slash (e.g. https://portfolio-qa-review.example.workers.dev).
2. In GitHub developer settings, register a **private GitHub App** under your personal account. Use the Portfolio site as the homepage and the Worker origin plus /oauth/callback as its user authorization callback. Disable webhooks. Enable expiry of user access tokens. Set repository permission **Issues: Read and write** only (Metadata read is mandatory). Do not grant Contents, Actions, or Administration write access. Install the app into Portfolio, Doc-Engineering, and Perryville only.
3. In the Worker configure non-secret variables BACKEND_ORIGIN and GITHUB_CLIENT_ID. Put GITHUB_CLIENT_SECRET and SESSION_KEY in the Worker **Secrets**, not plain environment variables or GitHub files. SESSION_KEY is a randomly generated 32-byte base64/base64url key (generate locally using a cryptographically secure random generator, e.g. openssl rand -base64 32). No private key is required for this user authorization flow. Do not copy any secret into chat, screenshots, commits, or issue comments.
4. Verify the HTTPS /health endpoint. Update QA_BACKEND in portfolio-site/src/components/qaReviewConfig.js to the exact HTTPS Worker origin via the content-to-main pull request workflow. Rebuild and deploy Portfolio.
5. On the dashboard, open a pending log, sign in with GitHub, and return to the same modal. Verify a different GitHub user cannot obtain a session. Confirm the checkbox and acknowledge only a review you have actually completed; verify the modal, dashboard status, and issue state agree. New QA reports can reopen the issue as before.

## Security and lifecycle

The OAuth callback checks a short-lived one-time state and same-site secure HttpOnly cookie plus PKCE, and verifies GitHub user ID and login. The GitHub App user access token is encrypted in D1; a single-use, 60-second redemption code travels in the callback fragment, which is immediately removed from the address bar. Only an opaque 30-minute-or-shorter session is kept in dashboard memory. It is not stored in browser storage. Reloading or leaving the dashboard requires sign-in again; local sign-out discards the opaque session. No token is returned directly to JavaScript. The Worker accepts writes only from the Portfolio site's origin with a valid session, and checks the exact repository and issue number and live report snapshot before any close. It verifies the result and reopens the log if a concurrent comment is detected; GitHub has no atomic compare-and-close issue API, so review status must still be refreshed if another report arrives. Expired records are removed on the next sign-in; revoke the GitHub App authorization and rotate secrets if compromise is suspected. A future project must be added to the explicit Worker and dashboard allowlists and App installation.

## Test safely

Run node --test qa-review-backend/worker.test.mjs using Node 24 from the repo root. Tests use an in-memory SQLite database and a mock GitHub API. They never modify real issues. Public modal reads remain available independently of the hosted service.

## Production deployment

- Worker: `portfolio-qa-review` at https://portfolio-qa-review.jmstallard.workers.dev (health: `/health`).
- D1 database: `portfolio-qa-sessions`, bound as `DB`.
- Private GitHub App: Stallard Portfolio QA Review, installed only on Portfolio, Doc-Engineering and Perryville, with Issues read/write and Metadata read.
- OAuth and session-encryption secrets are encrypted Cloudflare production secrets, not committed to GitHub. Webhooks and Worker invocation logs/traces are disabled.
- Portfolio's Docusaurus deployment uses the public Worker URL in `qaReviewConfig.js`. Worker code and schema changes must be deployed separately in Cloudflare; merging a Portfolio PR does not deploy the Worker.
