import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  envDir: '../..',
  envPrefix: ['VITE_', 'CONVEX_'],
  resolve: {
    alias: {
      '@convex': path.resolve(__dirname, '../../convex'),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: ['../..'],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@phosphor-icons')) return 'vendor-icons';
          if (
            id.includes('react-markdown') ||
            id.includes('remark-') ||
            id.includes('rehype-') ||
            id.includes('micromark') ||
            id.includes('mdast-') ||
            id.includes('hast-') ||
            id.includes('unist-')
          ) {
            return 'vendor-markdown';
          }
          if (id.includes('@chakra-ui') || id.includes('@emotion') || id.includes('@ark-ui')) {
            return 'vendor-chakra';
          }
          if (id.includes('convex')) return 'vendor-convex';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('react-router')) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
});
