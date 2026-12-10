import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      MOCK_MODE: 'true',
      GITHUB_OAUTH_CLIENT_ID: '',
      GITHUB_OAUTH_CLIENT_SECRET: '',
    },
    include: ['tests/**/*.test.ts'],
    testTimeout: 20000,
  },
});
