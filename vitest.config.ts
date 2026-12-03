/**
 * Test runner configuration (Vitest). `npm test` runs every *.test.ts file
 * inside the tests/ folder (including sub-folders).
 */
import "dotenv/config"; // load .env so integration tests can reach the database
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 20_000, // integration tests talk to a real database
  },
  // Lets tests write `@/lib/...` just like the app code does.
  resolve: { alias: { "@": path.resolve(__dirname) } },
});
