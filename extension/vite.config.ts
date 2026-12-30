import { defineConfig, loadEnv, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (path: string) => normalizePath(fileURLToPath(new URL(path, import.meta.url)));

/* The browser extension: a toolbar popup and a service worker. It reuses the
   app's quick-add parser and aisle dictionary, and talks to the same Supabase
   project with its own client (extension/src/supabase.ts), because the service
   worker has no localStorage. */
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, here('..'), 'VITE_'), ...process.env };
  for (const key of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) {
    if (!env[key]) throw new Error(`${key} is not set: the extension would have nothing to sign in to.`);
  }
  return {
    root: here('.'),
    envDir: here('..'),
    publicDir: here('./public'),
    plugins: [react()],
    // The root postcss.config.js loads Tailwind, which the popup doesn't use.
    css: { postcss: {} },
    build: {
      outDir: here('../dist-extension'),
      emptyOutDir: true,
      target: 'chrome116',
      modulePreload: false,
      rollupOptions: {
        input: { popup: here('./popup.html'), background: here('./src/background.ts') },
        output: {
          // The manifest names background.js, so entry files keep plain names.
          entryFileNames: '[name].js',
          chunkFileNames: 'assets/[name].js',
          assetFileNames: 'assets/[name][extname]',
        },
      },
    },
  };
});
