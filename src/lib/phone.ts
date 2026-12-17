/**
 * Normalises a Tunisian mobile/landline number to "+216XXXXXXXX".
 * Accepts the usual ways people type it: "22 123 456", "+216 22123456",
 * "0021622123456". Returns null for anything else so it never reaches the DB.
 */
export function normalizeTunisianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;

  // Keep digits only (drops spaces, dots, dashes, the leading "+").
  let digits = raw.replace(/\D/g, "");

  // Strip the country code, written either as 216 or 00216.
  if (digits.startsWith("00216")) digits = digits.slice(5);
  else if (digits.length === 11 && digits.startsWith("216")) digits = digits.slice(3);

  // Tunisian numbers are exactly 8 digits and start with 2-9.
  if (!/^[2-9]\d{7}$/.test(digits)) return null;

  return `+216${digits}`;
}
