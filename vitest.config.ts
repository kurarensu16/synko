import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'shared',
          include: ['packages/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'convex',
          include: ['convex/**/*.test.ts', 'tests/**/*.test.ts'],
          environment: 'edge-runtime',
          testTimeout: 15000,
          server: {
            deps: {
              inline: ['convex-test', '@convex-dev/rate-limiter', '@convex-dev/batch-worker'],
            },
          },
        },
      },
    ],
  },
});
