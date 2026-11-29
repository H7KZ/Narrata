import react from "@vitejs/plugin-react";
import { defineProject } from "vitest/config";

export default defineProject({
  plugins: [react()],
  test: {
    name: "frontend",
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/setup.ts"],
    // above the 5 s findBy* timeout (tests/setup.ts), so a slow wait fails with its own message
    testTimeout: 15_000,
  },
});
