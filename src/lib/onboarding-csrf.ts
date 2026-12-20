// Server-only: stateless HMAC double-submit CSRF tokens for /rejoindre.
import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { deriveSigningKey } from "./session-secret";

export const ONBOARDING_CSRF_COOKIE = "athar_join_csrf";
export const ONBOARDING_CSRF_TTL_S = 60 * 60 * 2; // 2 hours

const PURPOSE = "athar:onboarding-csrf:v1";

function signToken(inviteCode: string, payload: string): string {
  return createHmac("sha256", deriveSigningKey(PURPOSE))
    .update(`${inviteCode}:${payload}`)
    .digest("base64url");
}

/** Issues a time-limited HMAC CSRF token bound to a specific invite code. */
export function createOnboardingCsrfToken(inviteCode: string): string {
  const nonce = randomBytes(12).toString("base64url");
  const expires = Math.floor(Date.now() / 1000) + ONBOARDING_CSRF_TTL_S;
  const payload = `${nonce}.${expires}`;
  return `${payload}.${signToken(inviteCode, payload)}`;
}

/**
 * Verifies the double-submit cookie + form field match, expiry, and
 * constant-time HMAC bound to `inviteCode`.
 */
export function verifyOnboardingCsrfToken(
  formToken: string | undefined,
  cookieToken: string | undefined,
  inviteCode: string,
): boolean {
  if (!formToken || !cookieToken || !inviteCode) return false;

  const formBuf = Buffer.from(formToken);
  const cookieBuf = Buffer.from(cookieToken);
  if (formBuf.length !== cookieBuf.length || !timingSafeEqual(formBuf, cookieBuf)) {
    return false;
  }

  const parts = formToken.split(".");
  if (parts.length !== 3) return false;
  const [nonce, expiresRaw, signature] = parts;
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(nonce)) return false;
  if (!/^\d+$/.test(expiresRaw) || Number(expiresRaw) < Date.now() / 1000) return false;
  if (!signature) return false;

  const expected = Buffer.from(signToken(inviteCode, `${nonce}.${expiresRaw}`));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Cookie options scoped strictly to /rejoindre. */
export function onboardingCsrfCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/rejoindre",
    maxAge,
  };
}
