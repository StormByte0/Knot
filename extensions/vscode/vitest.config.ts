import { defineConfig } from 'vitest/config';

// R2-7A (round 2): vitest on the pure-logic layers. The default include
// patterns (`**/*.{test,spec}.?(c|m)[jt]s?(x)`) would also collect the
// COMPILED tests under `out/` (emitted by `npm run compile`), which then
// fail because CommonJS output cannot `require('vitest')`. Excluding
// build output keeps the runner on the TypeScript sources.
export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/.{idea,git,cache,output,temp}/**',
    ],
  },
});
