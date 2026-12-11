import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * GitHub Pages project page: https://<owner>.github.io/PXM_Unknown/
 * Production assets must be prefixed with this path, so `base` is set for the
 * build and for `vite preview` (which serves the built app from `dist/`).
 * `npm run dev` keeps `/` so local URLs stay short and the dev server answers
 * at http://localhost:5173/.
 */
const GITHUB_PAGES_BASE = '/PXM_Unknown/';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? GITHUB_PAGES_BASE : '/',
  plugins: [react()],
  build: {
    target: 'es2022',
  },
  server: {
    port: 5173,
  },
}));
