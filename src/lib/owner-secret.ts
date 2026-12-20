// Shared validation for café owner authentication secrets:
// either a 6-digit PIN or an 8-64 character password containing at least one letter.

export const OWNER_SECRET_ERROR =
  "Saisissez soit un code PIN à 6 chiffres, soit un mot de passe de 8 à 64 caractères contenant au moins une lettre.";

const PIN6_RE = /^\d{6}$/;
const LEGACY_PIN_RE = /^\d{6,12}$/;
const HAS_LETTER_RE = /[A-Za-z]/;
const BCRYPT_MAX_BYTES = 72;

/**
 * True when `raw` (trimmed) is either an exact 6-digit PIN or an 8-64 character
 * password containing at least one ASCII letter and fitting bcrypt's 72-byte cap.
 */
export function isValidOwnerSecret(raw: string): boolean {
  const val = raw.trim();
  if (!val) return false;
  if (Buffer.byteLength(val, "utf8") > BCRYPT_MAX_BYTES) return false;
  if (PIN6_RE.test(val)) return true;
  return val.length >= 8 && val.length <= 64 && HAS_LETTER_RE.test(val);
}

/**
 * Backwards-compatible login pre-check: accepts any valid new secret OR any
 * legacy 6-12 digit owner PIN without spending a lockout attempt on junk input.
 */
export function isLoginCandidateSecret(raw: string): boolean {
  const val = raw.trim();
  return isValidOwnerSecret(val) || LEGACY_PIN_RE.test(val);
}
