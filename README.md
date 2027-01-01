# Portfolio

Jeffrey M Stallard's professional portfolio website, blog, resume and featured project catalog.

- [Public portfolio](https://jeffstallard.github.io/Portfolio/)
- [Documentation Engineering Repository Explorer](https://jeffstallard.github.io/Doc-Engineering/)
- [Perryville Repository Explorer](https://jeffstallard.github.io/Perryville/)
- [Project publishing pipeline](Documentation/Pipeline.md)
- [Permanent QA review log](https://github.com/JeffStallard/Portfolio/issues/1)

The portfolio website aggregates descriptions, links and selected writing samples. Each featured project remains an independent Git repository and builds and publishes its own site; updating a project doesn't require rebuilding the portfolio unless its portfolio presentation changes.

The Docusaurus source was migrated from the repository now named Doc-Engineering (formerly Digital-Asset-Management) at commit `43b9100382f298038e8fb753f283de672f256972`. Original history and historical QA reports remain there. The current source is maintained in this repository.

## Local development

From the repository root:

```sh
cd portfolio-site
npm install
npm start
```

CI uses Node.js 24. Run `npm run build` and `npm run serve` to build and preview the Docusaurus site. The production workflow also assembles the writing samples, resume, PDF thumbnails and site maps.

Keep content changes on `content`, review QA and the required build, then merge through a pull request to `main`. The successful production build deploys the portfolio independently to GitHub Pages. Do not delete `content`.
