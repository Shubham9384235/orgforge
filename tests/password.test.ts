/** Tests for password hashing (lib/password.ts) and signup rules (lib/validation.ts). */
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/password";
import { signupSchema } from "@/lib/validation";

describe("password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const hash = await hashPassword("correct horse");
    // The hash must not contain the real password.
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
  it("salts: same password gives different hashes", async () => {
    expect(await hashPassword("same-pass-1")).not.toBe(
      await hashPassword("same-pass-1"),
    );
  });
});

describe("signupSchema", () => {
  it("normalises email and rejects short passwords", () => {
    // Email is trimmed and lowercased automatically.
    const ok = signupSchema.parse({
      name: " A ",
      email: " A@B.com ",
      password: "12345678",
    });
    expect(ok.email).toBe("a@b.com");
    // A 3-character password must fail.
    expect(
      signupSchema.safeParse({ name: "A", email: "a@b.com", password: "123" })
        .success,
    ).toBe(false);
  });
});
