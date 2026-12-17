import { NextResponse } from "next/server";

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
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
