/** Tests for lib/slug.ts (turning names into URL-friendly text). */
import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/slug";

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("  Acme Corp!! ")).toBe("acme-corp");
  });
  it("strips leading/trailing separators", () => {
    expect(slugify("---Hi---")).toBe("hi");
  });
});
