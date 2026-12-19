// Server-only: fail-closed authentication and HMAC session cookies for /admin.
import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { deriveSigningKey } from "./session-secret";

export const ADMIN_COOKIE = "athar_admin";
export const ADMIN_SESSION_TTL_S = 60 * 60 * 12; // 12 h
const MIN_PASSWORD_LENGTH = 16;
const SIGNING_PURPOSE = "athar:admin-session:v1";
const PAYLOAD_PREFIX = "admin:";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Fail-closed gate: /admin refuses all access unless ADMIN_PASSWORD is set
 * and at least 16 characters long. Never falls back to a default password.
 */
export function isAdminConfigured(): boolean {
  const password = process.env.ADMIN_PASSWORD;
  return typeof password === "string" && password.length >= MIN_PASSWORD_LENGTH;
}

/**
 * Constant-time password check over SHA-256 digests (always 32 bytes) so
 * neither value nor length can be inferred from timing.
 */
export function verifyAdminPassword(candidate: string): boolean {
  if (!isAdminConfigured() || !candidate) return false;
  const expected = sha256(process.env.ADMIN_PASSWORD!);
  const given = sha256(candidate);
  return timingSafeEqual(expected, given);
}

/**
 * Binds the admin signing key to both SESSION_SECRET and SHA-256(ADMIN_PASSWORD)
 * so rotating ADMIN_PASSWORD immediately invalidates all active admin sessions.
 */
function adminSigningKey(): Buffer {
  if (!isAdminConfigured()) {
    throw new Error("ADMIN_PASSWORD is not configured.");
  }
  const baseKey = deriveSigningKey(SIGNING_PURPOSE);
  return createHmac("sha256", baseKey)
    .update(sha256(process.env.ADMIN_PASSWORD!))
    .digest();
}

function signPayload(payload: string): string {
  return createHmac("sha256", adminSigningKey()).update(payload).digest("base64url");
}

/** Cookie value "admin:<expiresAtEpochS>.<hmac_signature>". */
export function createAdminSession(): string {
  const expires = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_S;
  const payload = `${PAYLOAD_PREFIX}${expires}`;
  return `${payload}.${signPayload(payload)}`;
}

/**
 * Verifies an athar_admin cookie: requires ADMIN_PASSWORD to be configured,
 * checks the dedicated "admin:" domain prefix, expiry, and constant-time HMAC.
 */
export function verifyAdminSession(value: string | undefined): boolean {
  if (!isAdminConfigured() || !value) return false;
  const dot = value.indexOf(".");
  if (dot <= 0 || value.indexOf(".", dot + 1) !== -1) return false;

  const payload = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (!payload.startsWith(PAYLOAD_PREFIX) || !signature) return false;

  const expiresRaw = payload.slice(PAYLOAD_PREFIX.length);
  if (!/^\d+$/.test(expiresRaw) || Number(expiresRaw) < Date.now() / 1000) {
    return false;
  }

  let expectedSig: string;
  try {
    expectedSig = signPayload(payload);
  } catch {
    return false;
  }

  const expected = Buffer.from(expectedSig);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Cookie attributes scoped strictly to /admin paths. */
export function adminCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/admin",
    maxAge,
  };
}
