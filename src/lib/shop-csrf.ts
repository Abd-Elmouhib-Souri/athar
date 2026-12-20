// Server-only: stateless HMAC double-submit CSRF tokens for COD shop orders.
import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { deriveSigningKey } from "./session-secret";

export const SHOP_CSRF_COOKIE = "athar_shop_csrf";
export const SHOP_CSRF_TTL_S = 60 * 60 * 2; // 2 hours

const PURPOSE = "athar:shop-csrf:v1";

function signToken(productId: string, payload: string): string {
  return createHmac("sha256", deriveSigningKey(PURPOSE))
    .update(`${productId}:${payload}`)
    .digest("base64url");
}

/** Issues a time-limited HMAC CSRF token bound to a specific productId. */
export function createShopCsrfToken(productId: string): string {
  const nonce = randomBytes(12).toString("base64url");
  const expires = Math.floor(Date.now() / 1000) + SHOP_CSRF_TTL_S;
  const payload = `${nonce}.${expires}`;
  return `${payload}.${signToken(productId, payload)}`;
}

/** Verifies double-submit cookie + hidden form field + expiry + bound HMAC. */
export function verifyShopCsrfToken(
  formToken: string | undefined,
  cookieToken: string | undefined,
  productId: string,
): boolean {
  if (!formToken || !cookieToken || !productId) return false;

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

  const expected = Buffer.from(signToken(productId, `${nonce}.${expiresRaw}`));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Cookie options scoped strictly to /boutique. */
export function shopCsrfCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/boutique",
    maxAge,
  };
}
