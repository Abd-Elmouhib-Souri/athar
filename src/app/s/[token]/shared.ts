import { NextResponse } from "next/server";

import { logServerError } from "@/lib/server-error";

import { errorView } from "./views";

// QR tokens are short URL-safe strings; anything else is rejected before
// touching the database.
export const TOKEN_RE = /^[A-Za-z0-9_-]{4,64}$/;

// Cookie that remembers the phone so returning customers never retype it.
// The server stays the source of truth: the value is re-validated and looked
// up in the DB on every scan.
export const PHONE_COOKIE = "athar_tel";

/** Phone cookie options; maxAge 0 deletes it (same name + path required). */
export function phoneCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/s",
    maxAge,
  };
}

// Café branding shown on every page: always read from the DB.
export type CafeInfo = { nom: string; logoUrl: string | null };

// Builds an HTML response with headers suited to a one-shot scan page.
export function html(body: string, status: number): NextResponse {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Personal result page: no shared or browser cache.
      "Cache-Control": "no-store",
      // The token is in the URL: never leak it to third parties (logo host).
      // "same-origin" sends no Referer to other sites, but unlike
      // "no-referrer" it keeps the real Origin on our own form POSTs
      // ("no-referrer" makes browsers send Origin: null, which the CSRF
      // check must refuse).
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Friendly 500 for unexpected server/DB failures: logs a sanitised entry,
 * then shows the café-branded error page (generic if the café is unknown).
 * Client errors (403/404/409/429) never go through here.
 */
export function serverError(scope: string, err: unknown, cafe: CafeInfo | null): NextResponse {
  const res = html(errorView(cafe, logServerError(scope, err)), 500);
  // Tell clients and proxies this is temporary.
  res.headers.set("Retry-After", "30");
  return res;
}
