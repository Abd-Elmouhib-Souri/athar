// Server-only: signs owner dashboard sessions using the dedicated SESSION_SECRET.
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { deriveSigningKey } from "./session-secret";

// Owner session cookie, scoped to the dashboard pages only.
export const SESSION_COOKIE = "athar_owner";
export const SESSION_TTL_S = 60 * 60 * 12; // 12 h: one working day.

const PURPOSE = "athar:owner-session:v1";

function sign(payload: string): string {
  return createHmac("sha256", deriveSigningKey(PURPOSE))
    .update(payload)
    .digest("base64url");
}

/** Cookie value "<cafeId>.<expiresAtEpochS>.<signature>". */
export function createSession(cafeId: string): string {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_S;
  const payload = `${cafeId}.${expires}`;
  return `${payload}.${sign(payload)}`;
}

/**
 * True only if the cookie was issued by this server, for THIS café, and
 * has not expired. A session for café A never opens café B's dashboard.
 */
export function verifySession(value: string | undefined, cafeId: string): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [id, expires, signature] = parts;

  if (id !== cafeId) return false;
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now() / 1000) return false;

  // Constant-time comparison so the signature cannot be guessed byte by byte.
  const expected = Buffer.from(sign(`${id}.${expires}`));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
