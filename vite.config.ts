import { defineConfig } from 'vite';

const localGlass = new URL('http://127.0.0.1:3101');
const localApi = 'http://127.0.0.1:3100';

export default defineConfig(({ mode }) => ({
  root: 'apps/web',
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    // Serve fonts from this origin so they satisfy the font policy.
    assetsInlineLimit: filePath => filePath.endsWith('.woff2') ? false : undefined,
  },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  preview: mode === 'local-glass' ? {
    host: localGlass.hostname,
    port: Number(localGlass.port),
    strictPort: true,
    cors: false,
    headers: {
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
    proxy: {
      '/api/v1': {
        target: localApi,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, incoming) => {
            // Translate the preview's own origin for the existing local API.
            if (incoming.headers.host === localGlass.host && incoming.headers.origin === localGlass.origin &&
                incoming.headers['sec-fetch-site'] !== 'cross-site') {
              outgoing.setHeader('origin', localApi);
            }
          });
        },
      },
    },
  } : undefined,
}));
