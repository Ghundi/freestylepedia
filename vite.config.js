import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa';

import { viteStaticCopy } from 'vite-plugin-static-copy';
import path from 'path';
import fs from 'fs';

import { resolve, dirname } from "node:path";
import { execSync } from 'node:child_process';
import VueI18nPlugin from "@intlify/unplugin-vue-i18n/vite";
import { prerender } from './scripts/prerender.mjs';

// The commit this build is made from, shown in the footer, so a page that was cached for a long time shows
// which version it is. Render names the commit in RENDER_GIT_COMMIT; elsewhere git is asked.
function buildCommit() {
  if (process.env.RENDER_GIT_COMMIT) return process.env.RENDER_GIT_COMMIT.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}


export default defineConfig({
  define: {
    'import.meta.env.APP_COMMIT': JSON.stringify(buildCommit()),
    // the day of the build (UTC), as 2026-12-05
    'import.meta.env.APP_BUILD_DATE': JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  build: {
    // Small images stay separate files instead of base64 inside the JavaScript, where they barely
    // compress and load before anything shows (the footer's supporter logos were 27 KB of it).
    assetsInlineLimit: 0,
  },
  plugins: [
    vue(),
    viteStaticCopy({
      targets: [
        {
          src: 'src/data',
          dest: 'en',
        },
      ],
    }),
    VueI18nPlugin({
      include: resolve(dirname(fileURLToPath(import.meta.url)), './src/locales/**'),
      strictMessage: false,
      // every message is compiled here at build time, so the browser never needs the compiler (about 16 KB)
      dropMessageCompiler: true
    }),
    VitePWA({
      devOptions: {
        enabled: false,
      },
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webp}'],
        // the 480px thumbnails (about 1.7 MB) come with the install so the list has pictures offline;
        // the 960px ones are cached as they are seen
        // the prerendered pages (en/trick/Brush/index.html…) are for crawlers: the installed app uses its own shell.
        // They are written after the service worker anyway (scripts/prerender.mjs runs last); this keeps it that way.
        globIgnores: ['thumbs/*-960.webp', '*/**/*.html'],
        // files that are not app pages keep their own response instead of the app shell
        // (at the root, or under the one folder the site may be served from)
        navigateFallbackDenylist: [/^\/(?:[^/]+\/)?(thumbs|icons|assets)\//, /^\/(?:[^/]+\/)?[^/]+\.[a-z0-9]+$/i],
        runtimeCaching: [{
          urlPattern: /\/thumbs\/.+\.webp$/,
          // a reselected thumbnail keeps its file name: show the cached one, fetch the new one for next time
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'thumbs', expiration: { maxEntries: 300 } },
        }, {
          // YouTube frames for videos without an extracted thumbnail
          urlPattern: /^https:\/\/i\.ytimg\.com\/vi\//,
          handler: 'CacheFirst',
          options: { cacheName: 'yt-thumbs', expiration: { maxEntries: 100 }, cacheableResponse: { statuses: [0, 200] } },
        }],
      },
      injectRegister: 'auto',
      manifest: {
        name: 'Freestylepedia',
        short_name: 'Freestylepedia',
        description: "A place to lookup tricks and watch your progress",
        // relative to the manifest, so the app also installs from a sub-folder
        start_url: './',
        display: 'standalone',
        orientation: "any",
        id: "https://freestylepedia.org",
        categories: ["education", "lifestyle", "entertainment", "sports"],
        dir: "ltr",
        background_color: '#111214',
        theme_color: '#111214',
        icons: [
          {
            src: 'icons/Blackbirdlogoneuweiss-144x144.png',
            sizes: '144x144',
            type: 'image/png'
          },
          {
            src: 'icons/Blackbirdlogoneuweiss-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'icons/Blackbirdlogo-maskable-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: "maskable"
          },
          {
            src: 'icons/Blackbirdlogo-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: "maskable"
          },
          {
            src: 'icons/Blackbirdlogoneuweiss-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ],
        screenshots: [
          {
              "src": "icons/ScreenshotWide.png",
              "type": "image/png",
              "sizes": "1916x929",
              "form_factor": "wide",
          },
          {
              "src": "icons/ScreenshotNarrow.png",
              "type": "image/png",
              "sizes": "389x840",
              "form_factor": "narrow",
          },
        ],
        "shortcuts": [
          {
            "name": "My Progress",
            "url": "MyProgress",
            "short_name": "Progress",
            "description": "On this page you can track your progress and see what tricks to learn next.",
            "icons": [
              {
                "src": "icons/Blackbirdlogoneuweiss-192x192.png",
                "sizes": "192x192",
                "type": "image/png"
              }
            ]
          },
        ]
      }
    }),
    // a static page per route and language, and sitemap.xml, so search engines and link previews see the content
    prerender(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    // By default Vite disallows serving arbitrary files outside publicDir.
    // `fs.allow` tells Vite it's okay to read from src/DB.
    fs: {
      // allow serving files from the project root and src/DB
      allow: ['..', path.resolve(__dirname, 'src/data')],
    },

    // Hook into the dev server to add a custom route
    middlewareMode: false,
    // `configureServer` runs after the dev server is created
    // (requires Vite >= 2.9)
    // It adds a simple static-file handler for `/en/DB/*`
    // – the same code works for Vite 5.x as well.
    // If you use an older version, use `configurePreviewServer`.
    configureServer(server) {
      const express = server.middlewares; // Vite uses connect under the hood

      // Serve static files from src/DB under the URL prefix `/en/DB`
      express.use('/en/DB', (req, res, next) => {
        // Resolve the path inside src/DB
        const filePath = path.resolve(__dirname, 'src', 'data', req.path);
        // Use native fs to check existence and stream the file
        fs.stat(filePath, (err, stats) => {
          if (err || !stats.isFile()) {
            // Not found – let Vite continue to its 404 handler
            return next();
          }
          // Set a sensible content‑type for YAML (optional)
          res.setHeader('Content-Type', 'application/x-yaml');
          // Stream the file
          const stream = fs.createReadStream(filePath);
          stream.pipe(res);
        });
      });
    },
  },
});
