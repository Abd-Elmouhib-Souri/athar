// Shared constants, price formatting, custom pack tiers (24 / 36 / 49 DT),
// 12-pencils order bump (+6 DT), governorates, and safe DM link builders.

export const SHOP_CATEGORIES = [
  "velours",
  "cafe_chill",
  "cozy",
  "educatif",
  "mandala",
  "tunisie",
  "pack",
  "autre",
] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export const SHOP_CATEGORY_LABELS: Record<string, string> = {
  velours: "Velours",
  cafe_chill: "Café & Chill",
  cozy: "Cozy",
  educatif: "Éducatif",
  mandala: "Mandala",
  tunisie: "Tunisie",
  pack: "Pack",
  autre: "Autre",
};

export const BUNDLE_UNIVERSES = [
  { key: "all", label: "Tous" },
  { key: "velours", label: "Velours" },
  { key: "cafe_chill", label: "Café & Chill" },
  { key: "cozy", label: "Cozy" },
  { key: "educatif", label: "Éducatif" },
] as const;

export const VALID_SHEET_UNIVERSES = new Set<string>([
  "velours",
  "cafe_chill",
  "cozy",
  "educatif",
]);

export const SHOP_FORMATS = ["A4", "A3", "A5", "Pack"] as const;
export type ShopFormat = (typeof SHOP_FORMATS)[number];

/** Shop product formats offered in /admin dropdowns (A5 retired for new packs). */
export const ADMIN_SHOP_FORMATS = ["Pack", "A4", "A3"] as const;

export const BUNDLE_FORMATS = ["A4"] as const;
export type BundleFormat = (typeof BUNDLE_FORMATS)[number];

export type CustomBundleTierCode = "decouverte" | "duo" | "atelier";

export type CustomBundleTier = {
  code: CustomBundleTierCode;
  size: 5 | 10 | 15;
  name: string;
  shortName: string;
  badge: string;
  priceMillimes: number;
  shippingMillimes: number;
  freeShipping: boolean;
};

export const CUSTOM_BUNDLE_TIERS: readonly CustomBundleTier[] = [
  {
    code: "decouverte",
    size: 5,
    name: "Pack Découverte",
    shortName: "Pack 5",
    badge: "",
    priceMillimes: 24000,
    shippingMillimes: 8000,
    freeShipping: false,
  },
  {
    code: "duo",
    size: 10,
    name: "Pack Duo",
    shortName: "Pack 10",
    badge: "Populaire",
    priceMillimes: 36000,
    shippingMillimes: 8000,
    freeShipping: false,
  },
  {
    code: "atelier",
    size: 15,
    name: "Pack Atelier",
    shortName: "Pack 15",
    badge: "Livraison gratuite",
    priceMillimes: 49000,
    shippingMillimes: 0,
    freeShipping: true,
  },
] as const;

export const DEFAULT_CUSTOM_PACK_SIZE = 10;

export const PENCILS_BUMP_MILLIMES = 6000;
export const PENCILS_BUMP_LABEL = "Boîte de 12 crayons de couleur (+6 DT)";

export function getCustomBundleTierBySize(size: number): CustomBundleTier | null {
  return CUSTOM_BUNDLE_TIERS.find((t) => t.size === size) ?? null;
}

export function getCustomBundleTierLabel(codeOrCount: string | number | undefined): string {
  if (codeOrCount === "decouverte" || codeOrCount === 5) return "Pack Découverte (5 feuilles)";
  if (codeOrCount === "duo" || codeOrCount === 10) return "Pack Duo (10 feuilles)";
  if (codeOrCount === "atelier" || codeOrCount === 15) return "Pack Atelier (15 feuilles)";
  return "Pack sur mesure";
}

export type CustomBundleItemSnapshot = {
  image_id?: string;
  product_id: string;
  title: string;
  universe?: string;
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
export const MAX_PROMO_LABEL_LENGTH = 40;
export const DEFAULT_SHIPPING_MILLIMES = 8000;
export const FREE_SHIPPING_THRESHOLD_MILLIMES = 44000;

/** Benefit-oriented storefront shipping banner copy (no "8 DT" friction). */
export const STOREFRONT_SHIPPING_BENEFIT_COPY =
  "Livraison gratuite dès 2 packs ou Pack 15";

/** Formats COD shipping fee for checkout & admin: 0 -> "GRATUITE", 8000 -> "8 DT". */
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

/** Returns sanitized WhatsApp digits when SHOP_WHATSAPP_PHONE is configured. */
export function getShopWhatsAppDigits(): string | null {
  const raw = process.env.SHOP_WHATSAPP_PHONE?.trim();
  if (!raw) return null;

  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `216${digits}`;
  if (!/^\d{8,15}$/.test(digits)) return null;
  return digits;
}

/** Builds a safe pre-filled WhatsApp DM URL when SHOP_WHATSAPP_PHONE is set. */
export function buildShopDmWhatsAppUrl(
  product: {
    title: string;
    format: string;
    price_millimes: number;
  },
  opts?: { quantity?: number; includePencils?: boolean },
): string | null {
  const digits = getShopWhatsAppDigits();
  if (!digits) return null;

  const qty = Math.min(20, Math.max(1, opts?.quantity ?? 1));
  const subtotal = product.price_millimes * qty;
  const discount =
    product.format === "Pack" && qty >= 3 ? Math.trunc((subtotal * 10) / 100) : 0;
  const net = subtotal - discount;
  const shipping =
    (product.format === "Pack" && qty >= 2) || net >= FREE_SHIPPING_THRESHOLD_MILLIMES
      ? 0
      : DEFAULT_SHIPPING_MILLIMES;
  const pencils = opts?.includePencils ? PENCILS_BUMP_MILLIMES : 0;
  const total = net + pencils + shipping;

  const lines = [
    `Bonjour Athar ! Je souhaite commander "${product.title}" (${product.format}) × ${qty} à ${formatMillimes(product.price_millimes)}.`,
  ];
  if (opts?.includePencils) {
    lines.push(`+ Option : ${PENCILS_BUMP_LABEL}`);
  }
  lines.push(`Livraison : ${shipping === 0 ? "Gratuite" : formatMillimes(shipping)}`);
  lines.push(`Total à la livraison : ${formatMillimes(total)}`);
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join("\n"))}`;
}

/** Default Instagram DM handle used when no override env var is configured. */
export const DEFAULT_SHOP_IG_HANDLE = "athar.studio.tn";

/**
 * Resolves the configured Instagram handle for storefront DM orders.
 * Precedence: SHOP_IG_HANDLE -> NEXT_PUBLIC_IG_HANDLE -> SHOP_INSTAGRAM_HANDLE -> default.
 * Returns null ONLY when an env var is explicitly set to empty (or invalid),
 * allowing operators to deliberately hide the DM block.
 */
export function getShopInstagramHandle(): string | null {
  const candidates = [
    process.env.SHOP_IG_HANDLE,
    process.env.NEXT_PUBLIC_IG_HANDLE,
    process.env.SHOP_INSTAGRAM_HANDLE,
  ];
  for (const raw of candidates) {
    if (raw !== undefined) {
      const cleaned = raw.trim().replace(/^@/, "");
      if (!cleaned) return null;
      return /^[A-Za-z0-9._]{1,30}$/.test(cleaned) ? cleaned : null;
    }
  }
  return DEFAULT_SHOP_IG_HANDLE;
}

/**
 * Builds the storefront Instagram DM URL (`https://ig.me/m/<handle>`).
 * Returns null only when SHOP_INSTAGRAM_URL or the configured handle env var
 * is explicitly set to an empty value.
 */
export function buildShopInstagramUrl(): string | null {
  if (process.env.SHOP_INSTAGRAM_URL !== undefined) {
    const rawUrl = process.env.SHOP_INSTAGRAM_URL.trim();
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:") return parsed.href;
    } catch {
      return null;
    }
    return null;
  }
  const handle = getShopInstagramHandle();
  return handle ? `https://ig.me/m/${handle}` : null;
}

/** Detects whether a shop product belongs to the Velours or Classique edition. */
export function detectShopEdition(product: {
  category?: string;
  title?: string;
  promo_label?: string;
}): "Velours" | "Classique" {
  if (
    product.category === "velours" ||
    /velours/i.test(product.title ?? "") ||
    /velours/i.test(product.promo_label ?? "")
  ) {
    return "Velours";
  }
  return "Classique";
}

/** Builds the structured Instagram DM recap message for a single shop product/pack. */
export function buildShopDmInstagramMessage(
  product: {
    title: string;
    category?: string;
    promo_label?: string;
    format: string;
    price_millimes: number;
  },
  opts?: { quantity?: number; includePencils?: boolean },
): string {
  const qty = Math.min(20, Math.max(1, opts?.quantity ?? 1));
  const subtotal = product.price_millimes * qty;
  const discount =
    product.format === "Pack" && qty >= 3 ? Math.trunc((subtotal * 10) / 100) : 0;
  const net = subtotal - discount;
  const shipping =
    (product.format === "Pack" && qty >= 2) || net >= FREE_SHIPPING_THRESHOLD_MILLIMES
      ? 0
      : DEFAULT_SHIPPING_MILLIMES;
  const pencils = opts?.includePencils ? PENCILS_BUMP_MILLIMES : 0;
  const total = net + pencils + shipping;
  const edition = detectShopEdition(product);

  const lines = [
    "Bonjour Athar ! Je souhaite commander :",
    "• Marque : Athar (A4 · 160g)",
    `• Pack : ${product.title} (${formatMillimes(product.price_millimes)}) × ${qty}`,
    `• Édition : ${edition}`,
  ];
  if (discount > 0) {
    lines.push(`• Remise (-10 %) : -${formatMillimes(discount)}`);
  }
  if (opts?.includePencils) {
    lines.push("• Option crayons : +12 crayons de couleur (+6 DT)");
  }
  lines.push(
    shipping === 0
      ? "• Livraison : Gratuite (dès 2 packs ou Pack 15)"
      : `• Livraison : ${formatMillimes(shipping)} (frais standards — gratuite dès 2 packs ou Pack 15)`,
  );
  lines.push(`• Total estimé : ${formatMillimes(total)} — Paiement à la livraison (Tunisie)`);
  return lines.join("\n");
}

/** Builds the structured Instagram DM recap message for a custom pack selection. */
export function buildCustomBundleDmInstagramMessage(opts: {
  tier: CustomBundleTier;
  items?: { title: string; quantity: number; universe?: string }[];
  includePencils?: boolean;
}): string {
  const items = opts.items ?? [];
  const totalSelected = items.reduce((acc, it) => acc + it.quantity, 0);
  const hasVelours = items.some((it) => it.universe === "velours");
  const allVelours = items.length > 0 && items.every((it) => it.universe === "velours");
  const edition = allVelours
    ? "Velours"
    : hasVelours
      ? "Mixte (Velours & Classique)"
      : "Classique";

  const pencils = opts.includePencils ? PENCILS_BUMP_MILLIMES : 0;
  const total = opts.tier.priceMillimes + pencils + opts.tier.shippingMillimes;

  const lines = [
    "Bonjour Athar ! Je souhaite commander un pack sur mesure :",
    "• Marque : Athar (A4 · 160g)",
    `• Pack : ${opts.tier.name} Sur-Mesure (${opts.tier.size} planches — ${formatMillimes(opts.tier.priceMillimes)})`,
    `• Édition : ${edition}`,
  ];
  if (items.length > 0) {
    lines.push(`• Planches sélectionnées (${totalSelected}/${opts.tier.size}) :`);
    for (const item of items) {
      lines.push(`  - ${item.quantity}× ${item.title}`);
    }
  } else {
    lines.push(`• Planches sélectionnées : 0/${opts.tier.size} (sélection à finaliser en DM)`);
  }
  if (opts.includePencils) {
    lines.push("• Option crayons : +12 crayons de couleur (+6 DT)");
  }
  lines.push(
    opts.tier.shippingMillimes === 0
      ? "• Livraison : Gratuite (dès 2 packs ou Pack 15)"
      : `• Livraison : ${formatMillimes(opts.tier.shippingMillimes)} (frais standards — gratuite dès 2 packs ou Pack 15)`,
  );
  lines.push(`• Total estimé : ${formatMillimes(total)} — Paiement à la livraison (Tunisie)`);
  return lines.join("\n");
}

/**
 * Builds an operator WhatsApp confirmation link for a COD shop order, asking
 * the customer to confirm their delivery address before shipping.
 */
export function buildAdminShopConfirmWhatsAppUrl(order: {
  reference: string;
  product_title_snapshot: string;
  quantity: number;
  include_pencils?: boolean;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
}): string | null {
  const digits = order.customer_phone.replace(/\D/g, "");
  if (!/^216[0-9]{8}$/.test(digits)) return null;

  const pencilsNote = order.include_pencils ? " + Boîte 12 crayons" : "";
  const msg =
    `Bonjour ${order.customer_name}, merci pour votre commande Athar ${order.reference} ` +
    `(${order.product_title_snapshot} × ${order.quantity}${pencilsNote}, total ${formatMillimes(order.total_millimes)}). ` +
    `Pouvez-vous nous confirmer l'adresse de livraison : ${order.address}, ${order.governorate} ?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/** Builds a pre-filled WhatsApp DM URL for composing a custom pack by DM. */
export function buildCustomBundleDmWhatsAppUrl(opts?: {
  format?: string;
  tier?: CustomBundleTier;
  items?: { title: string; quantity: number }[];
  includePencils?: boolean;
}): string | null {
  const digits = getShopWhatsAppDigits();
  if (!digits) return null;

  if (!opts?.tier) {
    const msg =
      "Bonjour Athar ! Je souhaite composer un pack sur mesure de feuilles de coloriage (5, 10 ou 15 feuilles). Pouvez-vous m'aider à finaliser ma sélection ?";
    return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
  }

  const fmt = "A4";
  const pencils = opts.includePencils ? PENCILS_BUMP_MILLIMES : 0;
  const total = opts.tier.priceMillimes + pencils + opts.tier.shippingMillimes;
  const lines = [
    "Bonjour Athar ! Je souhaite commander un pack sur mesure :",
    `- Palier : ${opts.tier.name} (${opts.tier.size} feuilles — ${formatMillimes(opts.tier.priceMillimes)})`,
    `- Format : ${fmt} (papier 160g)`,
  ];
  if (opts.items && opts.items.length > 0) {
    lines.push("- Illustrations choisies :");
    for (const item of opts.items) {
      lines.push(`  • ${item.quantity}× ${item.title}`);
    }
  }
  if (opts.includePencils) {
    lines.push(`- Option : ${PENCILS_BUMP_LABEL}`);
  }
  lines.push(`- Livraison : ${opts.tier.shippingMillimes === 0 ? "Gratuite" : formatMillimes(opts.tier.shippingMillimes)}`);
  lines.push(`- Total à la livraison : ${formatMillimes(total)}`);
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join("\n"))}`;
}

/** Builds an operator WhatsApp confirmation link for a COD custom bundle order. */
export function buildAdminCustomBundleConfirmWhatsAppUrl(bundle: {
  reference: string;
  bundle_format: string;
  tier_code?: string;
  item_count: number;
  include_pencils?: boolean;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
}): string | null {
  const digits = bundle.customer_phone.replace(/\D/g, "");
  if (!/^216[0-9]{8}$/.test(digits)) return null;

  const tierLabel = getCustomBundleTierLabel(bundle.tier_code || bundle.item_count);
  const pencilsNote = bundle.include_pencils ? " + Boîte 12 crayons" : "";
  const msg =
    `Bonjour ${bundle.customer_name}, merci pour votre ${tierLabel} Athar ${bundle.reference} ` +
    `(format ${bundle.bundle_format}${pencilsNote}, total ${formatMillimes(bundle.total_millimes)}). ` +
    `Pouvez-vous nous confirmer l'adresse de livraison : ${bundle.address}, ${bundle.governorate} ?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}
