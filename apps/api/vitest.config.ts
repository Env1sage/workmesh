import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite()],
  test: { include: ['test/**/*.test.ts'], globalSetup: ['./test/global-setup.ts'], setupFiles: ['./test/env.ts'], testTimeout: 20_000, hookTimeout: 60_000 },
});
