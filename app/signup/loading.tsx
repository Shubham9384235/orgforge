/**
 * Shown instantly while this page loads its data on the server.
 *
 * Why this file exists: Next.js 16 with "Cache Components" requires every page
 * that reads per-request data (the logged-in user, cookies, the URL query) to
 * have a loading boundary. Without it, `next build` stops with
 * "uncached or runtime data during prerendering". A loading.tsx file is that
 * boundary: the page shell appears at once and the real content streams in.
 */
export default function Loading() {
  return (
    <main className="mx-auto mt-16 max-w-2xl px-4">
      <p className="animate-pulse text-gray-500">Loading...</p>
    </main>
  );
}
