/**
 * Input validation rules (Zod).
 *
 * Zod lets us describe "what valid input looks like" once, then check any data
 * against it. Rule of thumb: validate everything that comes from outside
 * (forms, URLs, webhooks) before using it.
 */
import { z } from "zod";

/** Rules for creating an account. */
export const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  // trim + lowercase so "  Bob@Mail.com " and "bob@mail.com" are the same user.
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters"), // bcrypt ignores bytes past 72
});

/** Rules for logging in (looser: we only need something to compare). */
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

/** Rules for creating an organisation. */
export const createOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Organisation name must be at least 2 characters")
    .max(60, "Organisation name must be at most 60 characters"),
});

/** Rules for inviting someone. OWNER is deliberately not allowed here. */
export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  role: z.enum(["ADMIN", "MEMBER"], { message: "Pick a role" }),
});

/** Rules for creating a project. */
export const projectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(60),
});

/** Rules for adding a note. */
export const noteSchema = z.object({
  projectId: z.string().min(1),
  body: z.string().trim().min(1, "Note cannot be empty").max(2000),
});

// A TypeScript type generated from the schema, so code and rules never drift apart.
export type SignupInput = z.infer<typeof signupSchema>;
