import { NextResponse, type NextRequest } from "next/server";

/**
 * Every host this request may legitimately have been addressed to.
 *
 * Behind a reverse proxy the hosts seen by the app can differ (deployment
 * host vs public alias), so all server-observed values are candidates:
 *  - x-forwarded-host (set by Vercel's proxy, overwriting any client value;
 *    a proxy chain may append values, so each one is taken),
 *  - the Host header,
 *  - request.nextUrl.host,
 *  - APP_ORIGIN, the canonical public origin, when configured.
 * None of these can be chosen by a third-party page: a cross-site form
 * cannot set headers, and a cross-site fetch with custom headers is
 * blocked by CORS.
 */
function candidateHosts(request: NextRequest): Set<string> {
  const hosts = new Set<string>();
  const add = (value: string | null | undefined) => {
    const v = value?.trim().toLowerCase();
    if (v) hosts.add(v);
  };

  request.headers.get("x-forwarded-host")?.split(",").forEach(add);
  add(request.headers.get("host"));
  add(request.nextUrl.host);

  const appOrigin = process.env.APP_ORIGIN;
  if (appOrigin) {
    try {
      add(new URL(appOrigin).host);
    } catch {
      // Misconfigured APP_ORIGIN is ignored; the other candidates still apply.
    }
  }
  return hosts;
}

/**
 * CSRF guard for state-changing POSTs.
 *
 * A browser always sends Origin on a cross-site POST and a page cannot
 * forge it, so a POST is accepted only when the Origin host equals one of
 * the hosts the request was addressed to. Cross-site forms and fetches are
 * refused.
 *
 * - Origin "null" (sandboxed iframe, data: URL) or unparsable: refused.
 *   Our own pages must therefore never make the browser send "null": a
 *   Referrer-Policy of "no-referrer" does exactly that on form POSTs, so
 *   pages with forms use "same-origin" instead.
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

  return candidateHosts(request).has(originHost);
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
