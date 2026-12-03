/**
 * Unit tests (no database) for the small pure pieces of Part 4:
 * token generation/hashing, invitation status, safe redirects and the
 * email sender (with the network faked).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateInviteToken, hashToken } from "@/lib/invites/tokens";
import { inviteStatus } from "@/lib/invites/service";
import { safeNext } from "@/lib/safe-redirect";
import { escapeHtml, sendEmail } from "@/lib/email/send";
import { inviteEmail } from "@/lib/email/templates";

describe("invite tokens", () => {
  it("are long, unique and URL-safe", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43); // 32 bytes in base64url
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it("hash is deterministic and does not reveal the token", () => {
    const t = generateInviteToken();
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).toHaveLength(64); // sha256 hex
  });
});

describe("inviteStatus", () => {
  const future = new Date(Date.now() + 3600_000);
  const past = new Date(Date.now() - 3600_000);
  it("covers every state", () => {
    expect(
      inviteStatus({ acceptedAt: null, revokedAt: null, expiresAt: future }),
    ).toBe("pending");
    expect(
      inviteStatus({ acceptedAt: null, revokedAt: null, expiresAt: past }),
    ).toBe("expired");
    expect(
      inviteStatus({
        acceptedAt: null,
        revokedAt: new Date(),
        expiresAt: future,
      }),
    ).toBe("revoked");
    expect(
      inviteStatus({
        acceptedAt: new Date(),
        revokedAt: null,
        expiresAt: future,
      }),
    ).toBe("accepted");
  });
});

describe("safeNext (open-redirect guard)", () => {
  it("allows paths on our own site", () => {
    expect(safeNext("/invite/abc")).toBe("/invite/abc");
  });
  it("rejects anything that could leave the site", () => {
    expect(safeNext("https://evil.com")).toBe("/dashboard");
    expect(safeNext("//evil.com")).toBe("/dashboard");
    expect(safeNext("/\\evil.com")).toBe("/dashboard");
    expect(safeNext(undefined)).toBe("/dashboard");
  });
});

describe("email", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("escapes HTML from user-controlled names", () => {
    expect(escapeHtml(`<script>"x"</script>`)).not.toContain("<script>");
    const mail = inviteEmail({
      orgName: "<b>Evil</b>",
      inviterName: "A&B",
      role: "MEMBER",
      link: "http://x/invite/t",
      hours: 72,
    });
    expect(mail.html).not.toContain("<b>Evil</b>");
    expect(mail.html).toContain("&lt;b&gt;Evil&lt;/b&gt;");
  });

  it("does not crash without an API key", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await sendEmail({ to: "a@b.com", subject: "s", html: "h" });
    expect(r).toEqual({ sent: false, error: "no_api_key" });
  });

  it("sends the right request to Resend", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const r = await sendEmail({
      to: "a@b.com",
      subject: "Hi",
      html: "<p>x</p>",
    });
    expect(r.sent).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(init.body).to).toEqual(["a@b.com"]);
  });

  it("reports (not throws) when Resend rejects or the network fails", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 403 }),
    );
    expect(await sendEmail({ to: "a@b.com", subject: "s", html: "h" })).toEqual(
      {
        sent: false,
        error: "resend_403",
      },
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(
      (await sendEmail({ to: "a@b.com", subject: "s", html: "h" })).sent,
    ).toBe(false);
  });
});
