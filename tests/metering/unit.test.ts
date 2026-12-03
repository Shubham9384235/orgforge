/**
 * Unit tests (no database): plan configuration, period maths and CSV safety.
 */
import { describe, expect, it } from "vitest";
import { PLANS, getPlan, hasFeature } from "@/config/plans";
import { csvCell, toCsv } from "@/lib/csv";
import { nextResetFor, periodStartFor } from "@/lib/metering/usage";

describe("plans", () => {
  it("higher plans never have lower limits than lower plans", () => {
    const { free, pro, team } = PLANS;
    expect(pro.limits.seats!).toBeGreaterThan(free.limits.seats!);
    expect(team.limits.seats!).toBeGreaterThan(pro.limits.seats!);
    expect(pro.limits.projects!).toBeGreaterThan(free.limits.projects!);
    expect(team.limits.projects).toBeNull(); // unlimited
    expect(team.limits.notesPerMonth!).toBeGreaterThan(
      pro.limits.notesPerMonth!,
    );
  });
  it("unknown plan text falls back to Free (safe default)", () => {
    expect(getPlan("nonsense").key).toBe("free");
  });
  it("feature flags", () => {
    expect(hasFeature("free", "exportCsv")).toBe(false);
    expect(hasFeature("pro", "exportCsv")).toBe(true);
    expect(hasFeature("team", "auditLog")).toBe(true);
  });
});

describe("usage periods", () => {
  const mid = new Date("2026-12-17T10:00:00Z");
  it("monthly counters key on the 1st of the month (UTC)", () => {
    expect(periodStartFor("notes", mid).toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
    expect(nextResetFor("notes", mid)?.toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });
  it("lifetime counters use one fixed row and never reset", () => {
    expect(periodStartFor("projects", mid).getTime()).toBe(0);
    expect(nextResetFor("projects", mid)).toBeNull();
  });
});

describe("csv", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("l1\nl2")).toBe('"l1\nl2"');
  });
  it("defuses spreadsheet formulas (CSV injection)", () => {
    for (const evil of ["=1+1", "+1", "-1", "@SUM(A1)"]) {
      expect(csvCell(evil).startsWith("'")).toBe(true);
    }
  });
  it("builds rows", () => {
    expect(
      toCsv([
        ["a", "b"],
        ["1", "2"],
      ]),
    ).toBe("a,b\r\n1,2\r\n");
  });
});
