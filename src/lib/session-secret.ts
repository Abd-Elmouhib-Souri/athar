// Server-only: derives purpose-bound HMAC keys from the dedicated SESSION_SECRET.
import "server-only";

import { createHmac } from "node:crypto";

const MIN_SECRET_LENGTH = 32;

/**
 * Derives a 32-byte HMAC key bound to a single purpose label so that owner
 * sessions and customer phone cookies never share the same raw signing key,
 * and neither ever touches SUPABASE_SERVICE_ROLE_KEY.
 */
export function deriveSigningKey(purpose: string): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be set and at least ${MIN_SECRET_LENGTH} characters long.`,
    );
  }
  if (
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    secret === process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    throw new Error("SESSION_SECRET must be distinct from SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createHmac("sha256", secret).update(purpose).digest();
}
