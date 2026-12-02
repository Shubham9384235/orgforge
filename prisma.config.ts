/**
 * Prisma CLI configuration (used by commands like `prisma migrate dev`).
 * Prisma 7 moved the database URL out of schema.prisma into this file.
 * `dotenv/config` loads the values from our .env file.
 */
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma", // where our table definitions live
  datasource: { url: process.env.DATABASE_URL },
});
