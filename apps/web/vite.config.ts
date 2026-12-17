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
});
