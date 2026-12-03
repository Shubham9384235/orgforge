/**
 * The page an invitation link opens: /invite/<token>.
 *
 * Cases handled:
 *  - link unknown / used / revoked / expired  -> explain, no action possible
 *  - valid but visitor not logged in          -> offer sign up / log in
 *                                                (and come back here afterwards)
 *  - valid but logged in as a DIFFERENT email -> explain, ask to switch account
 *  - valid and the right person               -> "Accept" button
 */
import Link from "next/link";
import { auth } from "@/auth";
import { getInvitationByToken } from "@/lib/invites/service";
import { acceptInviteAction } from "./actions";

// Text for each failure reason (also used for ?error=... after a failed accept).
const MESSAGES: Record<string, string> = {
  not_found: "This invitation link is not valid.",
  accepted: "This invitation has already been used.",
  revoked: "This invitation was cancelled by an administrator.",
  expired: "This invitation has expired. Ask for a new one.",
  wrong_email: "This invitation was sent to a different email address.",
  seat_limit:
    "This organisation has reached its plan's member limit. Ask the owner to upgrade.",
};

export default async function InvitePage({
  params,
  searchParams,
}: {
  // In recent Next.js versions both are Promises.
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const invitation = await getInvitationByToken(token);
  const session = await auth();

  const shell = "mx-auto mt-24 max-w-md space-y-4 px-4";

  if (!invitation) {
    return (
      <main className={shell}>
        <p>{MESSAGES.not_found}</p>
      </main>
    );
  }
  if (invitation.status !== "pending") {
    return (
      <main className={shell}>
        <p>{MESSAGES[invitation.status]}</p>
      </main>
    );
  }

  const next = encodeURIComponent(`/invite/${token}`);
  const sessionEmail = session?.user?.email?.toLowerCase();

  return (
    <main className={shell}>
      <h1 className="text-2xl font-semibold">
        Join {invitation.organization.name}
      </h1>
      <p className="text-gray-600">
        You were invited as <b>{invitation.role}</b> ({invitation.email}).
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {MESSAGES[error] ?? "Something went wrong."}
        </p>
      )}

      {!session?.user ? (
        <div className="flex gap-3">
          <Link
            className="rounded bg-black px-4 py-2 text-white"
            href={`/signup?next=${next}`}
          >
            Sign up to accept
          </Link>
          <Link
            className="rounded border px-4 py-2"
            href={`/login?next=${next}`}
          >
            Log in
          </Link>
        </div>
      ) : sessionEmail !== invitation.email ? (
        <p className="text-sm text-red-600">
          You are logged in as {session.user.email}, but this invitation is for{" "}
          {invitation.email}. Log out and sign in with the invited address.
        </p>
      ) : (
        <form action={acceptInviteAction}>
          <input type="hidden" name="token" value={token} />
          <button className="rounded bg-black px-4 py-2 text-white">
            Accept invitation
          </button>
        </form>
      )}
    </main>
  );
}
