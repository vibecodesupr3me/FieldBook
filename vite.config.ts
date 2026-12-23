import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  // GitHub Pages serves the site from https://<owner>.github.io/FieldBook/
  base: '/FieldBook/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // A plain script: a new version is used the next time the app opens.
      // It never reloads a page that is in use.
      injectRegister: 'script-defer',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Field Book',
        short_name: 'Field Book',
        description: 'A watercolor sketchbook',
        display: 'standalone',
        orientation: 'any',
        background_color: '#F1F3F4',
        theme_color: '#F1F3F4',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,woff2,png,webp}'],
        // Each page is its own file, so there is no single page to fall back to.
        navigateFallback: null,
      },
    }),
  ],
  build: {
    rolldownOptions: {
      input: { home: file('./index.html'), check: file('./check/index.html'), lab: file('./lab/index.html') },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    // Only to catch what never ends. The browser tests do graphics in software, and GitHub's
    // computers can be four times slower than others.
    testTimeout: 300_000,
    hookTimeout: 60_000,
  },
});
