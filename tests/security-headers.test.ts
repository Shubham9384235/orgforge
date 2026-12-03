/**
 * Checks the security headers configured in next.config.ts. We read the config
 * the same way Next.js does and assert the important protections are present
 * on every route, so nobody removes one by accident.
 */
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("security headers", async () => {
  const rules = (await nextConfig.headers?.()) ?? [];
  const all = rules.find((r) => r.source === "/:path*");
  const get = (name: string) =>
    all?.headers.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;

  it("applies to every route", () => {
    expect(all).toBeDefined();
  });

  it("forbids framing (clickjacking)", () => {
    expect(get("X-Frame-Options")).toBe("DENY");
    expect(get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });

  it("has a restrictive Content-Security-Policy", () => {
    const csp = get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
  });

  it("stops MIME sniffing and leaking referrers", () => {
    expect(get("X-Content-Type-Options")).toBe("nosniff");
    expect(get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("does not advertise the framework", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
