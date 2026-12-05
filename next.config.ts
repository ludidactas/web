import type { NextConfig } from 'next'

import createMDX from '@next/mdx'
import remarkFrontmatter from 'remark-frontmatter'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'
// @ts-ignore
import bracketedSpans from 'remark-bracketed-spans'

const nextConfig: NextConfig = {
  // Los e2e corren un Next aparte (ver playwright.config.ts) y necesitan su propio directorio de build.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Build solo para e2e: conserva `NODE_ENV=development` para que exista el login falso (ver src/app/auth.ts).
  experimental: { allowDevelopmentBuild: process.env.E2E_BUILD ? true : undefined },
  pageExtensions: ['js', 'jsx', 'md', 'mdx', 'ts', 'tsx'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
    ],
  },
  reactStrictMode: true,
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  async redirects() {
    return [
      { source: '/inicio', destination: '/', permanent: true },
      // Redirect del servidor (sin pasar por el shell de loading): entrar a la sala no deja flashes ni aborta fetches.
      { source: '/sala/:idSala', destination: '/sala/:idSala/go', permanent: false },
    ]
  },
  webpack(config) {
    config.module.rules.push({
      test: /\.svg$/,
      use: [
        {
          loader: '@svgr/webpack',
          options: {
            ref: true,
            svgoConfig: {
              plugins: [
                {
                  name: 'preset-default',
                  params: {
                    overrides: {
                      // disable a default plugin
                      cleanupIds: false,
                      collapseGroups: false,
                      // Ver comentario en svgo.config.js
                      convertTransform: { matrixToTransform: false },
                    },
                  },
                },
              ],
            },
          },
        },
      ],
    })

    return config
  },
}

const withMDX = createMDX({
  options: {
    remarkPlugins: [remarkFrontmatter, bracketedSpans, [remarkMdxFrontmatter, { name: 'meta' }]],
  },
})

export default withMDX(nextConfig)
