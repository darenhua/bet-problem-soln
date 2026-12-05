import { defineConfig } from 'vitest/config';

// plugin/tests run under `claude plugin test` (they import claude-code/testing), not vitest.
export default defineConfig({ test: { exclude: ['node_modules/**', 'dist/**', 'plugin/**'] } });
