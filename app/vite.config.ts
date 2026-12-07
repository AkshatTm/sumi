import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**', '**/crates/**'],
    },
  },
  resolve: {
    alias: {
      '@sumi/ink-core': path.resolve(
        __dirname,
        'src/wasm/ink-core/ink_core.js',
      ),
    },
  },
  optimizeDeps: {
    exclude: ['@sumi/ink-core'],
  },
  build: {
    target: 'es2022',
  },
});
