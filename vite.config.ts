import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

/**
 * En desarrollo, `/api/*` se atiende con el MISMO handler que usa la
 * función de Vercel (server/app.ts), cargado con ssrLoadModule. Así
 * `npm run dev` prueba frontend y API juntos sin `vercel dev`.
 */
function devApi(): Plugin {
  return {
    name: 'mis-finanzas-dev-api',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !(req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/api?'))) return next();
        try {
          const { handleApi } = (await server.ssrLoadModule('/server/app.ts')) as typeof import('./server/app.js');
          const { createNodeHandler } = (await server.ssrLoadModule('/server/http/node-adapter.ts')) as typeof import('./server/http/node-adapter.js');
          if (process.env.E2E_FAKE_AUTH === '1') {
            // SOLO pruebas E2E locales (scripts/dev-e2e.ts). La función de Vercel nunca ejecuta esto.
            const auth = (await server.ssrLoadModule('/server/auth.ts')) as typeof import('./server/auth.js');
            auth.setTokenVerifierForTests(async (token) => (token.startsWith('test-user-') ? token.slice(10) : null));
          }
          await createNodeHandler(handleApi)(req, res);
        } catch (err) {
          server.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Variables sin prefijo VITE_ solo se cargan en process.env del servidor de desarrollo
  // (no se incrustan en el bundle del cliente).
  const env = loadEnv(mode, process.cwd(), '');
  for (const name of ['CLERK_SECRET_KEY', 'CLERK_AUTHORIZED_PARTIES', 'MONGODB_URI', 'MONGODB_DB_NAME']) {
    if (env[name] && !process.env[name]) process.env[name] = env[name];
  }

  return {
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      devApi(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['icons/favicon.svg', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'Mis Finanzas',
          short_name: 'Finanzas',
          description: 'Finanzas personales: gastos, saldo disponible, deudas, pagos y ahorro.',
          lang: 'es-MX',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#030405',
          theme_color: '#0077b6',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Solo recursos públicos estáticos. NUNCA /api ni respuestas autenticadas.
          globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api(\/|$)/],
          runtimeCaching: [],
          cleanupOutdatedCaches: true,
          clientsClaim: false,
          skipWaiting: false,
        },
        devOptions: { enabled: false },
      }),
    ],
    // Evita que Vite descubra dependencias a mitad de una sesión y recargue la página.
    optimizeDeps: { include: ['idb-keyval', '@tanstack/query-persist-client-core'] },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
    },
  };
});
