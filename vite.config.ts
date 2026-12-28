import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// VITE_BASE : sous-dossier où le site est publié (ex. « /asso/ » sur GitHub Pages). Par défaut, la racine.
declare const process: { env: Record<string, string | undefined> };
const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      // Manifeste par défaut ; une fois l'association chargée, l'appli le remplace par un manifeste à son nom, ses couleurs et son logo (voir lib/manifeste.ts)
      manifest: {
        name: 'Asso', short_name: 'Asso', lang: 'fr', start_url: base, scope: base, display: 'standalone',
        background_color: '#f4f8ff', theme_color: '#2563c9',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Coque de l'appli (pages, scripts, styles, polices, icônes) gardée à l'installation : l'appli s'ouvre sans réseau.
        // Seules les polices latines sont gardées (le reste, cyrillique/vietnamien, n'est jamais utilisé en français).
        globPatterns: ['**/*.{js,css,html,svg,png,ico}', '**/*-latin-*.woff2'],
        globIgnores: ['**/*-cyrillic-*', '**/*-vietnamese-*', '**/*-extra-*'],
        navigateFallback: `${base}index.html`,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          // Logos des associations (images publiques) : on les garde pour les afficher hors connexion
          { urlPattern: ({ url }) => url.pathname.includes('/storage/v1/object/public/'), handler: 'StaleWhileRevalidate', options: { cacheName: 'logos', expiration: { maxEntries: 30 }, cacheableResponse: { statuses: [0, 200] } } },
        ],
      },
    }),
  ],
  server: { port: 5173 },
});
