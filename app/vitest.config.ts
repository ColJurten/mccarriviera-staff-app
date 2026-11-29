import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: {
    extensions: ['.web.ts', '.web.tsx', '.ts', '.tsx', '.js', '.json'],
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
