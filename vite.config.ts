import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(__dirname),
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist/renderer',
    emptyOutDir: false,
    target: 'chrome140',
    sourcemap: false,
    assetsDir: 'assets',
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
