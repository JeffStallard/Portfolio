# Docusaurus portfolio

The independent Portfolio repository publishes this site at https://jeffstallard.github.io/Portfolio/. The featured projects publish separately. See the [repository README](../README.md) and [publishing pipeline](../Documentation/Pipeline.md).

## Edit

- `src/pages/about.md`: About page
- `src/resume/Jeffrey M Stallard Resume.pdf`: resume
- `src/pages/portfolio.md`: featured projects and writing samples
- `src/Portfolio/`: PDF writing samples and certificates
- `blog/`: blog posts
- `src/pages/index.jsx`: home
- `src/css/custom.css`: theme
- `docusaurus.config.js`: navigation and site settings

Run `npm install` and `npm start` for local development. Node.js 24 is used in CI. Run `npm run build` to validate Docusaurus. The production workflow assembles additional samples, generates thumbnails and site maps, and deploys GitHub Pages after approved changes reach `main`.
