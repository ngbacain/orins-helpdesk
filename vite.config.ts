import { defineConfig } from 'vite';

export default defineConfig({
  root: 'apps/web',
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    // Serve fonts from this origin so they satisfy the font policy.
    assetsInlineLimit: filePath => filePath.endsWith('.woff2') ? false : undefined,
  },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
