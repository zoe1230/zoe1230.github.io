import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'

const searchEn = {
  provider: 'local' as const,
  options: {
    translations: {
      button: {
        buttonText: 'Search',
        buttonAriaLabel: 'Search docs',
      },
      modal: {
        noResultsText: 'No results found',
        resetButtonTitle: 'Clear search',
        footer: {
          selectText: 'to select',
          navigateText: 'to navigate',
          closeText: 'to close',
        },
      },
    },
  },
}

export default withMermaid(
  defineConfig({
    lang: 'en',
    title: 'Zhanhong Chen',
    description:
      'M.S., Tianjin University. 3D vision, real-time stereo matching, and geometric reconstruction.',

    base: '/',
    srcDir: '.',
    srcExclude: [
      'README.md',
      'node_modules/**',
      '.github/**',
      '.vitepress/dist/**',
      '.notes/**',
      '.local-assets/**',
      'scripts/**',
      'commit_msgs/**',
      '**/node_modules/**',
      '**/.vitepress/**',
    ],

    cleanUrls: true,
    lastUpdated: true,
    ignoreDeadLinks: true,

    markdown: {
      math: true,
      theme: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },

    vite: {
      optimizeDeps: {
        include: ['mermaid'],
      },
      server: {
        host: '127.0.0.1',
        port: 5173,
        strictPort: true,
      },
      plugins: [
        {
          name: 'fix-windows-atfs-urls',
          enforce: 'pre',
          configureServer(server) {
            server.middlewares.use((req, _res, next) => {
              if (req.url?.includes('/@fs/')) {
                req.url = req.url
                  .replace(/\\/g, '/')
                  .replace(/\/@fs\/([A-Za-z])%3A\//i, '/@fs/$1:/')
              }
              next()
            })
          },
          transformIndexHtml(html) {
            return html.replace(
              /src="([^"]*@fs\/[^"]+)"/g,
              (_match, src: string) => {
                const unix = src.replace(/\\/g, '/')
                let decoded = unix
                try {
                  decoded = decodeURI(unix)
                } catch {
                  decoded = unix
                }
                const vp = decoded.replace(/\\/g, '/').indexOf('/node_modules/vitepress/')
                if (vp !== -1) {
                  return `src="${decoded.replace(/\\/g, '/').slice(vp)}"`
                }
                return `src="${encodeURI(decoded.replace(/\\/g, '/'))}"`
              },
            )
          },
        },
      ],
    },

    themeConfig: {
      nav: [
        { text: 'Deep Stereo Matching', link: '/reconstruction/', target: '_self' },
        { text: 'Home', link: '/' },
        {
          text: 'Blog',
          items: [
            { text: 'Generative Modeling', link: '/generative-foundations/' },
            { text: 'Fine-Structure Depth', link: '/fine-detail-depth/' },
          ],
        },
      ],

      sidebar: {
        '/generative-foundations/': [
          {
            text: 'Generative Modeling Foundations',
            items: [
              { text: 'Overview', link: '/generative-foundations/' },
              { text: '01. Overview & Prerequisites', link: '/generative-foundations/01-prerequisites' },
              { text: '02. VAE', link: '/generative-foundations/02-vae' },
              { text: '03. VQ-VAE', link: '/generative-foundations/03-vq-vae' },
              { text: '04. DDPM', link: '/generative-foundations/04-ddpm' },
              {
                text: '05. DDIM, Scores & ODEs/SDEs',
                link: '/generative-foundations/05-ddim-score-ode',
              },
              {
                text: '06. Latent Diffusion',
                link: '/generative-foundations/06-latent-diffusion',
              },
              { text: '07. DiT', link: '/generative-foundations/07-dit' },
              { text: '08. Flow Matching', link: '/generative-foundations/08-flow-matching' },
              { text: '09. PixelDiT', link: '/generative-foundations/09-pixeldit' },
              {
                text: '10. Pixel-Perfect Depth',
                link: '/generative-foundations/10-pixel-perfect-depth',
              },
              { text: '11. PXDepth', link: '/generative-foundations/11-pxdepth' },
              {
                text: '12. Comparisons, Glossary & Resources',
                link: '/generative-foundations/12-comparison-glossary-resources',
              },
            ],
          },
        ],
        '/fine-detail-depth/': [
          {
            text: 'Fine-Structure Monocular Depth',
            items: [
              { text: 'Overview', link: '/fine-detail-depth/' },
              {
                text: '01. Problem & Foundations',
                link: '/fine-detail-depth/01-problem-and-foundations',
              },
              { text: '02. InfiniDepth', link: '/fine-detail-depth/02-infinidepth' },
              {
                text: '03. Pixel-Perfect Depth',
                link: '/fine-detail-depth/03-pixel-perfect-depth',
              },
              { text: '04. MDA', link: '/fine-detail-depth/04-mda' },
              { text: '05. PXDepth', link: '/fine-detail-depth/05-pxdepth' },
              { text: '06. MoGe-3', link: '/fine-detail-depth/06-moge3' },
              { text: '07. 2K Retrofit', link: '/fine-detail-depth/07-2k-retrofit' },
              {
                text: '08. Comparisons, Metrics & Selection',
                link: '/fine-detail-depth/08-comparison-metrics-and-selection',
              },
            ],
          },
        ],
      },

      outline: {
        level: [2, 3],
        label: 'On this page',
      },

      search: searchEn,

      lastUpdated: {
        text: 'Last updated',
        formatOptions: {
          dateStyle: 'medium',
          timeStyle: 'short',
        },
      },

      docFooter: {
        prev: 'Previous page',
        next: 'Next page',
      },

      returnToTopLabel: 'Back to top',
      sidebarMenuLabel: 'Menu',
      darkModeSwitchLabel: 'Appearance',
      lightModeSwitchTitle: 'Switch to light theme',
      darkModeSwitchTitle: 'Switch to dark theme',
    },

    mermaid: {
      theme: 'default',
      useMaxWidth: false,
      securityLevel: 'loose',
      themeVariables: {
        fontFamily:
          'ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        fontSize: '15px',
      },
      flowchart: {
        htmlLabels: true,
        useMaxWidth: false,
        padding: 14,
        nodeSpacing: 40,
        rankSpacing: 56,
        wrappingWidth: 168,
      },
    },
  }),
)
