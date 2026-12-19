/**
 * Normalises a Tunisian customer phone number to "+216XXXXXXXX" (used by /s/[token]).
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

export const PACK_THEME_LABELS: Record<string, string> = {
  cafe_chill: "Café Chill",
  mandala: "Mandala",
  enfants: "Enfants",
  mixte: "Mixte",
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: "En attente",
  in_progress: "En préparation",
  ready: "Prêt",
  delivered: "Livré",
  cancelled: "Annulé",
};

/**
 * Normalises an optional café WhatsApp number to "216XXXXXXXX" (matching the
 * cafes.telephone CHECK constraint and https://wa.me/<digits> format).
 * Returns null when blank; throws an Error on non-empty invalid input.
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00216")) digits = digits.slice(5);
  else if (digits.length === 11 && digits.startsWith("216")) digits = digits.slice(3);

  if (!/^[0-9]{8}$/.test(digits)) {
    throw new Error("Numéro WhatsApp invalide (attendu : 8 chiffres tunisiens, ex. 22 123 456).");
  }

  return `216${digits}`;
}

/**
 * Builds a safe https://wa.me/216XXXXXXXX?text=... link for notifying a café
 * owner about their pack order. Throws if `phone` is not strictly 216XXXXXXXX.
 */
export function buildWhatsAppOrderUrl(
  phone: string,
  order: { cafeName: string; quantity: number; theme: string; status: string },
): string {
  if (!/^216[0-9]{8}$/.test(phone)) {
    throw new Error("Invalid WhatsApp phone format.");
  }

  const themeLabel = PACK_THEME_LABELS[order.theme] ?? order.theme;
  let message: string;
  switch (order.status) {
    case "ready":
      message = `Bonjour, votre paquet de ${order.quantity} dessins Athar (${themeLabel}) pour ${order.cafeName} est prêt !`;
      break;
    case "in_progress":
      message = `Bonjour, votre commande de ${order.quantity} dessins Athar (${themeLabel}) pour ${order.cafeName} est en cours de préparation.`;
      break;
    case "delivered":
      message = `Bonjour, merci pour votre commande de ${order.quantity} dessins Athar (${themeLabel}) pour ${order.cafeName}.`;
      break;
    case "cancelled":
      message = `Bonjour, votre demande de ${order.quantity} dessins Athar (${themeLabel}) pour ${order.cafeName} a été annulée.`;
      break;
    default:
      message = `Bonjour, nous avons bien reçu votre demande de ${order.quantity} dessins Athar (${themeLabel}) pour ${order.cafeName}.`;
      break;
  }

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
