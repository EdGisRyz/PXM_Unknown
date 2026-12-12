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

/**
 * Short identifier of this build, `AAAA-MM-DD HH:MM:SS` in local time. It is
 * computed once when the config is evaluated (one dev-server start, one
 * production build) and injected as a constant, so two screenshots of the same
 * running page always show the same stamp. The footer prints it: the owner and
 * the reviewers can tell at a glance whether a page is running the code on
 * disk or an older bundle.
 */
function buildStamp(): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  );
}

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? GITHUB_PAGES_BASE : '/',
  plugins: [react()],
  define: {
    __PXM_BUILD_STAMP__: JSON.stringify(buildStamp()),
  },
  build: {
    target: 'es2022',
  },
  server: {
    port: 5173,
  },
}));
