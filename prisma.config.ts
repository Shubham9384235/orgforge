/**
 * Prisma CLI configuration (used by commands like `prisma migrate dev`).
 * Prisma 7 moved the database URL out of schema.prisma into this file.
 * `dotenv/config` loads the values from our .env file.
 */
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma", // where our table definitions live
  // Migrations need rights to create tables/policies, so they use the ADMIN url.
  // (The app itself uses DATABASE_URL, a restricted role: see lib/db.ts.)
  // Fallback to DATABASE_URL so `prisma generate` still works where only that is set (CI).
  datasource: {
    url: process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL,
  },
});
