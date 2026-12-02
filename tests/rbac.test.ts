/**
 * Tests for the permission rules in lib/rbac/permissions.ts.
 * These are "table-driven": a list of (role, action, expected answer).
 * If anyone changes a rule by accident, one of these lines fails.
 */
import { describe, expect, it } from "vitest";
import { ACTIONS, can } from "@/lib/rbac/permissions";

describe("can()", () => {
  it("owner can do everything", () => {
    for (const action of ACTIONS) expect(can("OWNER", action)).toBe(true);
  });

  it("admin can manage people but not billing or delete the org", () => {
    expect(can("ADMIN", "member:invite")).toBe(true);
    expect(can("ADMIN", "audit:view")).toBe(true);
    expect(can("ADMIN", "billing:manage")).toBe(false);
    expect(can("ADMIN", "org:delete")).toBe(false);
  });

  it("member can only use the product", () => {
    expect(can("MEMBER", "data:write")).toBe(true);
    expect(can("MEMBER", "member:invite")).toBe(false);
    expect(can("MEMBER", "member:remove")).toBe(false);
    expect(can("MEMBER", "audit:view")).toBe(false);
    expect(can("MEMBER", "billing:manage")).toBe(false);
  });

  it("no role (not a member) can do nothing", () => {
    for (const action of ACTIONS) {
      expect(can(null, action)).toBe(false);
      expect(can(undefined, action)).toBe(false);
    }
  });
});
