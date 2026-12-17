// Server-only: the signing key is derived from the service-role key.
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

// Owner session cookie, scoped to the dashboard pages only.
export const SESSION_COOKIE = "athar_owner";
export const SESSION_TTL_S = 60 * 60 * 12; // 12 h: one working day.

/**
 * Signing key for owner sessions. Derived from the service-role secret with
 * a fixed label, so no extra secret has to be provisioned; rotating the
 * service-role key also invalidates every owner session.
 */
function signingKey(): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set.");
  return createHmac("sha256", secret).update("athar:owner-session:v1").digest();
}

function sign(payload: string): string {
  return createHmac("sha256", signingKey()).update(payload).digest("base64url");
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
