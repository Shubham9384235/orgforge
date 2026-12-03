import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * Security headers (Part 7). The browser reads these on every response and
 * switches on protections. Each one blocks a class of attack:
 *
 * - Content-Security-Policy (CSP): a whitelist of where scripts/styles/images
 *   may load from. If an attacker ever injects a <script src="evil.com">, the
 *   browser refuses to run it. 'unsafe-inline' is needed because Next.js
 *   inlines small scripts/styles; a stricter nonce-based policy is future work.
 *   'unsafe-eval' is only added in development (hot reload needs it).
 * - frame-ancestors 'none' / X-Frame-Options DENY: nobody can put our pages in
 *   an <iframe>, which stops "clickjacking" (tricking users into clicking
 *   hidden buttons).
 * - X-Content-Type-Options nosniff: the browser must trust our Content-Type
 *   and not guess (stops a text file being run as a script).
 * - Referrer-Policy: do not leak full URLs (which can contain tokens such as
 *   invite links) to other sites when a user clicks away.
 * - Permissions-Policy: switch off camera, microphone and location, which we
 *   never use.
 * - Strict-Transport-Security (HSTS): production only. Tells browsers "only
 *   ever use https for this site". On localhost it would cause confusion.
 *
 * We deliberately do NOT set `form-action`: after a server action the app may
 * redirect to the payment provider's hosted checkout page.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // 'self' = our own API. ws: lets the dev server hot-reload connect.
  `connect-src 'self'${isProd ? "" : " ws: wss:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  ...(isProd
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Hide the "X-Powered-By: Next.js" header (no need to advertise our stack).
  poweredByHeader: false,
  async headers() {
    // "/:path*" = every route.
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
