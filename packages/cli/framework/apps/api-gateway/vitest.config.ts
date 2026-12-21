import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      LOG_TO_FILE: "false",
    },
    restoreMocks: true,
    clearMocks: true,
    testTimeout: 10_000,
  },
});
