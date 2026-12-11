import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@sumi/ink-core': path.resolve(
        __dirname,
        'src/wasm/ink-core/ink_core.js',
      ),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 15000,
    maxWorkers: 4,
  },
});
