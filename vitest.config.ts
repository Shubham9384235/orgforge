/**
 * Test runner configuration (Vitest). `npm test` runs every *.test.ts file
 * inside the tests/ folder.
 */
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"] },
  // Lets tests write `@/lib/...` just like the app code does.
  resolve: { alias: { "@": path.resolve(__dirname) } },
});
