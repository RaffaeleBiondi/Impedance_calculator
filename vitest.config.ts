import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const validation = process.env.VALIDATION === '1';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    exclude: validation ? ['node_modules/**'] : ['node_modules/**', '**/*.validation.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // Solver tests take up to ~3 s locally and several times that on a shared CI runner;
    // the 5 s default timed them out there. Slower tests keep their own explicit limits.
    testTimeout: 20_000,
  },
});
