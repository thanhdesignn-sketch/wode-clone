import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    proxy: {
      '/api': { target: 'https://wedo-website-nodejs.onrender.com', changeOrigin: true, secure: true },
    },
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 600, // three.js is a lazy chunk
    cssMinify: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/gsap') || id.includes('node_modules/lenis')) return 'motion';
        },
      },
    },
  },
});
