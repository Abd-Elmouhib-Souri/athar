import { NextResponse, type NextRequest } from "next/server";

/**
 * Host the browser actually sent the request to.
 *
 * Behind Vercel's reverse proxy, request.url carries the internal host, not
 * the public one the browser used. The proxy reports the public host in
 * x-forwarded-host (it overwrites any value sent by the client); without a
 * proxy, the Host header is the public host.
 */
function requestHost(request: NextRequest): string | null {
  // A chain of proxies may append values ("public.tn, internal"): the
  // first one is the host the client connected to.
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwarded || request.headers.get("host")?.trim();
  return host ? host.toLowerCase() : null;
}

/**
 * CSRF guard for state-changing POSTs.
 *
 * A browser always sends Origin on a cross-site POST and a page cannot
 * forge it, so a POST is accepted only when the Origin host equals the
 * host the request was sent to. Cross-site forms and fetches are refused.
 *
 * - Origin "null" (sandboxed iframe, data: URL) or unparsable: refused.
 * - No Origin at all: allowed, as before. Modern browsers send it on every
 *   POST; non-browser clients (curl) cannot ride a victim's cookies, and the
 *   session cookies are SameSite (Strict for the dashboard, Lax for the
 *   phone cookie), which browsers do not attach to cross-site POSTs anyway.
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;

  let originHost: string;
  try {
    // .host keeps a non-default port, so localhost:3000 != localhost:4000.
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false; // "null" or garbage
  }

  const host = requestHost(request);
  return host !== null && originHost === host;
}

/**
 * 303 redirect to a path on the SAME public host, using a relative Location
 * (allowed by RFC 9110). Building an absolute URL from request.url would
 * point the browser at the proxy's internal host behind Vercel, where the
 * session cookie is not sent.
 */
export function redirectSeeOther(path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}
