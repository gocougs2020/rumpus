import { defineConfig } from 'vite';

// base './' keeps every asset path relative, so the build can be hosted from
// any folder (Vercel, GitHub Pages, a claude.ai artifact) without changes.
export default defineConfig({
  base: './',
  worker: { format: 'iife' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 0, rolldownOptions: { input: ['index.html', 'phone.html'] } },
});
