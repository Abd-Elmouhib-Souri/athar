import { NextResponse, type NextRequest } from "next/server";

import { signPhoneCookie, verifyPhoneCookie } from "@/lib/phone-cookie";
import { logServerError } from "@/lib/server-error";

import { errorView } from "./views";

// QR tokens are short URL-safe strings; anything else is rejected before
// touching the database.
export const TOKEN_RE = /^[A-Za-z0-9_-]{4,64}$/;

// Signed cookie that remembers the phone so returning customers never retype it.
// The server stays the source of truth: the HMAC signature is verified and the
// phone is looked up in the DB on every scan.
export const PHONE_COOKIE = "athar_tel";

// Pragmatic CSP tailored to the server-rendered customer pages: no JS needed,
// inline CSS + optional Google Fonts (Poppins/Cairo), https/data logos only,
// same-origin form posts, and framing forbidden.
const CUSTOMER_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' https: data:",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

/** Phone cookie options; maxAge 0 deletes it (same name + path required). */
export function phoneCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    // Scoped to "/" so the same signed customer cookie works on /s/* and /mes-cartes.
    path: "/",
    maxAge,
  };
}

/** Reads and verifies the HMAC-signed phone cookie (returns null if invalid). */
export function readSignedPhone(request: NextRequest): string | null {
  return verifyPhoneCookie(request.cookies.get(PHONE_COOKIE)?.value);
}

/** Stores the normalised phone in an httpOnly HMAC-signed cookie. */
export function writeSignedPhone(res: NextResponse, phone: string, maxAge: number): void {
  res.cookies.set(PHONE_COOKIE, signPhoneCookie(phone), phoneCookieOptions(maxAge));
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
      // "same-origin" sends no Referer to other sites while keeping the real
      // Origin on our own form POSTs so the CSRF guard accepts them.
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": CUSTOMER_CSP,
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
