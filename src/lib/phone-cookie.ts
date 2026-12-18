// Server-only: signs and verifies the customer phone cookie (athar_tel).
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { normalizeTunisianPhone } from "./phone";
import { deriveSigningKey } from "./session-secret";

const PURPOSE = "athar:phone-cookie:v1";

function sign(phone: string): string {
  return createHmac("sha256", deriveSigningKey(PURPOSE))
    .update(phone)
    .digest("base64url");
}

/**
 * Produces "<+216XXXXXXXX>.<signature>" so a browser cannot forge another
 * customer's phone number to enumerate accounts, claim stamps or delete data.
 */
export function signPhoneCookie(phone: string): string {
  const normalized = normalizeTunisianPhone(phone);
  if (!normalized) {
    throw new Error("Cannot sign an invalid Tunisian phone number.");
  }
  return `${normalized}.${sign(normalized)}`;
}

/**
 * Returns the normalised phone number only if the cookie carries a valid
 * server HMAC signature. Legacy unsigned cookies and tampered values return null.
 */
export function verifyPhoneCookie(value: string | undefined): string | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot <= 0 || value.indexOf(".", dot + 1) !== -1) return null;

  const phone = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (!signature) return null;

  const normalized = normalizeTunisianPhone(phone);
  if (!normalized || normalized !== phone) return null;

  const expected = Buffer.from(sign(normalized));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  return normalized;
}
