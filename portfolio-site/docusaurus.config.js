// @ts-check
const config = {
  title: 'Jeffrey M Stallard',
  tagline: 'Technical writing • Documentation strategy • Knowledge management',
  favicon: 'img/favicon.svg',
  url: 'https://jeffstallard.github.io',
  baseUrl: '/Portfolio/',
  organizationName: 'JeffStallard',
  projectName: 'Portfolio',
  trailingSlash: true,
  onBrokenLinks: 'throw',
  i18n: {defaultLocale: 'en', locales: ['en']},
  presets: [
    ['classic', {
      docs: false,
      blog: {
        path: 'blog',
        routeBasePath: 'blog',
        blogTitle: 'Blog',
        blogDescription: 'Writing, information architecture, and documentation operations.',
        blogSidebarTitle: 'Recent posts',
        showReadingTime: true,
        onInlineTags: 'ignore',
        onInlineAuthors: 'ignore',
        onUntruncatedBlogPosts: 'ignore',
      },
      theme: {customCss: './src/css/custom.css'},
    }],
  ],
  themeConfig: {
    navbar: {
      title: 'Jeffrey M Stallard',
      items: [
        {to: '/about/', label: 'About', position: 'left'},
        {href: 'https://jeffstallard.github.io/Portfolio/resume/Jeffrey%20M%20Stallard%20Resume.pdf', label: 'Resume', position: 'left'},
        {to: '/portfolio/', label: 'Portfolio', position: 'left'},
        {to: '/dashboards/', label: 'Repo Dashboards', position: 'left'},
        {to: '/blog/', label: 'Blog', position: 'left'},
        {type: 'dropdown', label: 'Repository Explorers', position: 'right', items: [
          {href: 'https://jeffstallard.github.io/Doc-Engineering/', label: 'Documentation Engineering'},
          {href: 'https://jeffstallard.github.io/Perryville/', label: 'Perryville'},
        ]},
      ],
    },
    colorMode: {defaultMode: 'light', respectPrefersColorScheme: true},
    footer: {
      style: 'dark',
      links: [
        {title: 'Explore', items: [
          {label: 'About', to: '/about/'}, {label: 'Resume', href: 'https://jeffstallard.github.io/Portfolio/resume/Jeffrey%20M%20Stallard%20Resume.pdf'},
          {label: 'Portfolio', to: '/portfolio/'}, {label: 'Blog', to: '/blog/'}, {label: 'Site Map', href: 'https://jeffstallard.github.io/Portfolio/site-map.html'},
        ]},
        {title: 'Project', items: [
          {label: 'Documentation Engineering Explorer', href: 'https://jeffstallard.github.io/Doc-Engineering/'},
          {label: 'Perryville Explorer', href: 'https://jeffstallard.github.io/Perryville/'},
          {label: 'Portfolio source on GitHub', href: 'https://github.com/JeffStallard/Portfolio'},
        ]},
      ],
      copyright: 'Jeffrey M Stallard',
    },
  },
};
module.exports = config;
