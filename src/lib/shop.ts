// Shared constants, price formatting, governorates, and safe DM link builders
// for the public Athar online shop (/boutique) and /admin shop management.

export const SHOP_CATEGORIES = ["cafe_chill", "mandala", "tunisie", "pack", "autre"] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export const SHOP_CATEGORY_LABELS: Record<string, string> = {
  cafe_chill: "Café Chill",
  mandala: "Mandala",
  tunisie: "Tunisie",
  pack: "Pack",
  autre: "Autre",
};

export const SHOP_FORMATS = ["A4", "A3", "A5", "Pack"] as const;
export type ShopFormat = (typeof SHOP_FORMATS)[number];

export const BUNDLE_FORMATS = ["A4", "A3", "A5"] as const;
export type BundleFormat = (typeof BUNDLE_FORMATS)[number];

export type CustomBundleItemSnapshot = {
  product_id: string;
  title: string;
  format: string;
  quantity: number;
  unit_price_millimes: number;
};

export const SHOP_ORDER_STATUS_LABELS: Record<string, string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  shipped: "Expédiée",
  delivered: "Livrée",
  cancelled: "Annulée",
};

export const TUNISIA_GOVERNORATES = [
  "Ariana",
  "Béja",
  "Ben Arous",
  "Bizerte",
  "Gabès",
  "Gafsa",
  "Jendouba",
  "Kairouan",
  "Kasserine",
  "Kébili",
  "La Manouba",
  "Le Kef",
  "Mahdia",
  "Médenine",
  "Monastir",
  "Nabeul",
  "Sfax",
  "Sidi Bouzid",
  "Siliana",
  "Sousse",
  "Tataouine",
  "Tozeur",
  "Tunis",
  "Zaghouan",
] as const;

export const VALID_GOVERNORATES = new Set<string>(TUNISIA_GOVERNORATES);
export const VALID_SHOP_CATEGORIES = new Set<string>(SHOP_CATEGORIES);
export const VALID_SHOP_FORMATS = new Set<string>(SHOP_FORMATS);
export const VALID_BUNDLE_FORMATS = new Set<string>(BUNDLE_FORMATS);

export const MAX_PACK_IMAGES = 12;
export const MIN_BUNDLE_ITEMS = 2;
export const MAX_BUNDLE_ITEMS = 12;
export const MAX_BUNDLE_ITEM_QTY = 5;
export const MAX_PROMO_LABEL_LENGTH = 40;
export const DEFAULT_SHIPPING_MILLIMES = 8000;
export const FREE_SHIPPING_THRESHOLD_MILLIMES = 42000;

/** Formats COD shipping fee for display: 0 -> "GRATUITE", 8000 -> "8 DT". */
export function formatShippingLabel(shippingMillimes: number): string {
  return shippingMillimes <= 0 ? "GRATUITE" : formatMillimes(shippingMillimes);
}

const MAX_PRICE_MILLIMES = 10_000_000; // 10 000 DT

/**
 * Parses a Tunisian Dinar price string (e.g. "15", "15.5", "15,500") into exact
 * integer millimes without floating-point rounding drift. Returns null if invalid.
 */
export function parseDinarsToMillimes(raw: string | null | undefined): number | null {
  const cleaned = (raw ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(cleaned)) return null;

  const [wholeStr, fracStr = ""] = cleaned.split(".");
  const whole = Number(wholeStr);
  const frac = Number(fracStr.padEnd(3, "0"));
  const millimes = whole * 1000 + frac;
  if (!Number.isSafeInteger(millimes) || millimes <= 0 || millimes > MAX_PRICE_MILLIMES) {
    return null;
  }
  return millimes;
}

/** Formats millimes for display: 15000 -> "15 DT", 15500 -> "15,500 DT". */
export function formatMillimes(millimes: number): string {
  const safe = Math.max(0, Math.trunc(millimes));
  const whole = Math.trunc(safe / 1000);
  const rem = safe % 1000;
  if (rem === 0) return `${whole} DT`;
  return `${whole},${String(rem).padStart(3, "0")} DT`;
}

/** Formats millimes for decimal form input prefill: 15000 -> "15", 15500 -> "15.5". */
export function formatMillimesInput(millimes: number): string {
  const safe = Math.max(0, Math.trunc(millimes));
  const whole = Math.trunc(safe / 1000);
  const rem = safe % 1000;
  if (rem === 0) return String(whole);
  const frac = String(rem).padStart(3, "0").replace(/0+$/, "");
  return `${whole}.${frac}`;
}

/** Builds a safe pre-filled WhatsApp DM URL when SHOP_WHATSAPP_PHONE is set. */
export function buildShopDmWhatsAppUrl(product: {
  title: string;
  format: string;
  price_millimes: number;
}): string | null {
  const raw = process.env.SHOP_WHATSAPP_PHONE?.trim();
  if (!raw) return null;

  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `216${digits}`;
  if (!/^\d{8,15}$/.test(digits)) return null;

  const msg = `Bonjour Athar ! Je souhaite commander l'article "${product.title}" (${product.format}) à ${formatMillimes(product.price_millimes)}.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/** Builds a safe Instagram DM URL when SHOP_INSTAGRAM_URL or SHOP_INSTAGRAM_HANDLE is set. */
export function buildShopInstagramUrl(): string | null {
  const rawUrl = process.env.SHOP_INSTAGRAM_URL?.trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:") return parsed.href;
    } catch {
      return null;
    }
  }
  const handle = process.env.SHOP_INSTAGRAM_HANDLE?.trim().replace(/^@/, "");
  if (handle && /^[A-Za-z0-9._]{1,30}$/.test(handle)) {
    return `https://instagram.com/${handle}`;
  }
  return null;
}

/**
 * Builds an operator WhatsApp confirmation link for a COD shop order, asking
 * the customer to confirm their delivery address before shipping.
 */
export function buildAdminShopConfirmWhatsAppUrl(order: {
  reference: string;
  product_title_snapshot: string;
  quantity: number;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
}): string | null {
  const digits = order.customer_phone.replace(/\D/g, "");
  if (!/^216[0-9]{8}$/.test(digits)) return null;

  const msg =
    `Bonjour ${order.customer_name}, merci pour votre commande Athar ${order.reference} ` +
    `(${order.product_title_snapshot} × ${order.quantity}, total ${formatMillimes(order.total_millimes)}). ` +
    `Pouvez-vous nous confirmer l'adresse de livraison : ${order.address}, ${order.governorate} ?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/** Builds a pre-filled WhatsApp DM URL for composing a custom bundle directly by DM. */
export function buildCustomBundleDmWhatsAppUrl(): string | null {
  const raw = process.env.SHOP_WHATSAPP_PHONE?.trim();
  if (!raw) return null;

  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `216${digits}`;
  if (!/^\d{8,15}$/.test(digits)) return null;

  const msg =
    "Bonjour Athar ! Je souhaite composer un pack sur mesure de planches de coloriage. Pouvez-vous m'aider à finaliser ma sélection ?";
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/** Builds an operator WhatsApp confirmation link for a COD custom bundle order. */
export function buildAdminCustomBundleConfirmWhatsAppUrl(bundle: {
  reference: string;
  bundle_format: string;
  item_count: number;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
}): string | null {
  const digits = bundle.customer_phone.replace(/\D/g, "");
  if (!/^216[0-9]{8}$/.test(digits)) return null;

  const msg =
    `Bonjour ${bundle.customer_name}, merci pour votre pack sur mesure Athar ${bundle.reference} ` +
    `(${bundle.item_count} planches · format ${bundle.bundle_format}, total ${formatMillimes(bundle.total_millimes)}). ` +
    `Pouvez-vous nous confirmer l'adresse de livraison : ${bundle.address}, ${bundle.governorate} ?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}
