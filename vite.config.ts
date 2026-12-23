import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'pdf-file-icon-16.png',
          'pdf-file-icon-32.png',
          'pdf-file-icon-48.png',
          'pdf-file-icon-96.png',
          'pdf-file-icon-192.png',
          'pdf-file-icon-256.png',
          'pdf-file-icon-512.png',
        ],
        manifest: {
          id: '/',
          name: 'My PDF Toolkit',
          short_name: 'PDF Toolkit',
          description:
            'ชุดเครื่องมือจัดการ แก้ไข และแปลงไฟล์ PDF ครบวงจร ทำงานแบบ Offline บนเบราว์เซอร์ 100%',
          theme_color: '#ffffff',
          background_color: '#ffffff',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          file_handlers: [
            {
              action: '/',
              name: 'PDF Document',
              launch_type: 'single-client',
              accept: {
                'application/pdf': ['.pdf'],
              },
              icons: [
                {
                  src: '/pdf-file-icon-16.png',
                  sizes: '16x16',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: '/pdf-file-icon-32.png',
                  sizes: '32x32',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: '/pdf-file-icon-48.png',
                  sizes: '48x48',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: '/pdf-file-icon-96.png',
                  sizes: '96x96',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: '/pdf-file-icon-192.png',
                  sizes: '192x192',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: '/pdf-file-icon-256.png',
                  sizes: '256x256',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: '/pdf-file-icon-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'any',
                },
              ],
            },
          ] as unknown as Array<{ action: string; accept: Record<string, string[]> }>,
          launch_handler: {
            client_mode: ['focus-existing', 'auto'],
          },
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api\//],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,mjs,woff,woff2}'],
          globIgnores: ['pdfjs/**'],
          runtimeCaching: [
            {
              urlPattern: /^\/pdfjs\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'pdfjs-assets-cache',
                expiration: {
                  maxEntries: 300,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
