import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**', 'dist/**']
  },
  server: {
    port: 5173,
    open: true
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // Tách riêng three/addons (postprocessing, controls) khỏi three core để giảm kích thước chunk chính
        manualChunks(id) {
          if (id.includes('node_modules/three/examples/jsm/')) {
            return 'three-addons';
          }
          if (id.includes('node_modules/three/')) {
            return 'three-core';
          }
          return undefined;
        }
      }
    }
  }
});
