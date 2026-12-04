import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globals: true,
    globalSetup: ["tests/electron-binario.setup.ts"],
  },
})
