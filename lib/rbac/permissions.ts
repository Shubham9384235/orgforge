/**
 * RBAC = Role-Based Access Control. THE one place that decides who may do what.
 *
 * Rule for the whole project: never write `if (role === "ADMIN")` in a page or
 * API route. Always ask `can(role, "some:action")`. Then, when a rule changes
 * (e.g. "admins may now delete projects"), we change it HERE only, and tests
 * in tests/rbac.test.ts tell us if we broke something.
 */
import type { Role } from "@prisma/client";

// Every action the app can check. Format "area:verb".
// `as const` makes TypeScript treat this as an exact list, so typos like
// can(role, "biling:manage") become compile errors.
export const ACTIONS = [
  "org:view", // see the organisation and its member list
  "org:delete", // delete the whole organisation
  "billing:manage", // change plan, cancel subscription
  "member:invite", // invite people
  "member:remove", // remove people
  "member:change_role", // promote / demote
  "audit:view", // read the audit log
  "data:read", // read the org's projects/notes
  "data:write", // create/edit the org's projects/notes
] as const;

export type Action = (typeof ACTIONS)[number];

// What each role is allowed to do. Reading this table = understanding the rules.
const PERMISSIONS: Record<Role, readonly Action[]> = {
  // Owner can do everything.
  OWNER: ACTIONS,
  // Admin runs the team but cannot touch billing or delete the org.
  ADMIN: [
    "org:view",
    "member:invite",
    "member:remove",
    "member:change_role",
    "audit:view",
    "data:read",
    "data:write",
  ],
  // Member just uses the product.
  MEMBER: ["org:view", "data:read", "data:write"],
};

/**
 * Can someone with `role` perform `action`?
 * A missing role (null/undefined = "not a member of this org") can do nothing.
 * Denying by default is the safe choice.
 */
export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false;
  return PERMISSIONS[role].includes(action);
}
