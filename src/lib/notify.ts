// Server-only: plain-text Telegram operator alerts for B2B pack orders,
// café owner onboarding requests, and public shop COD orders.
import "server-only";

import { PACK_THEME_LABELS } from "./phone";
import {
  formatMillimes,
  formatShippingLabel,
  getCustomBundleTierLabel,
  type CustomBundleItemSnapshot,
} from "./shop";

export type TelegramOrderPayload = {
  id: string;
  cafe_id: string;
  pack_theme: string;
  pack_format: string;
  quantity: number;
  notes: string | null;
  snapshot_cafe_name: string;
  snapshot_reward: string;
  snapshot_threshold: number;
  snapshot_telephone: string | null;
  design_id?: string | null;
  design_title_snapshot?: string | null;
};

export type TelegramOnboardingPayload = {
  cafeId: string;
  name: string;
  whatsappPhone: string;
  rewardLabel: string;
  stampThreshold: number;
};

export type TelegramShopOrderPayload = {
  id: string;
  reference: string;
  product_title_snapshot: string;
  product_format_snapshot: string;
  quantity: number;
  subtotal_millimes?: number;
  discount_millimes?: number;
  include_pencils?: boolean;
  pencils_millimes?: number;
  shipping_millimes?: number;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
  notes: string;
  image_count?: number;
};

export type TelegramCustomBundlePayload = {
  id: string;
  reference: string;
  bundle_format: string;
  tier_code?: string;
  item_count: number;
  items_snapshot: CustomBundleItemSnapshot[];
  subtotal_millimes: number;
  discount_millimes: number;
  include_pencils?: boolean;
  pencils_millimes?: number;
  shipping_millimes?: number;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
  notes: string;
};

export type NotifyResult = { ok: true } | { ok: false; error: string };

const TELEGRAM_TIMEOUT_MS = 3500;

function resolveAppBase(): string {
  return (
    process.env.PUBLIC_BASE_URL?.trim() ||
    process.env.APP_BASE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() ||
    ""
  ).replace(/\/+$/, "");
}

async function postTelegramText(lines: string[]): Promise<NotifyResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    return { ok: false, error: "not_configured" };
  }

  const baseApi = (process.env.TELEGRAM_API_BASE_URL?.trim() || "https://api.telegram.org").replace(
    /\/+$/,
    "",
  );

  try {
    const res = await fetch(`${baseApi}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n"),
      }),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });

    if (!res.ok) {
      return { ok: false, error: `telegram_http_${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    const name = err instanceof Error ? err.name : "network_error";
    return { ok: false, error: `telegram_${name}` };
  }
}

/**
 * Sends a plain-text Telegram message (no parse_mode so café names or notes
 * with special characters can never trigger a Telegram 400 parse error).
 * Fail-closed and non-throwing: DB-first order creation never fails if
 * Telegram is unconfigured, slow, or unreachable.
 */
export async function sendTelegramOrderAlert(
  order: TelegramOrderPayload,
): Promise<NotifyResult> {
  const appBase = resolveAppBase();
  const themeLabel = PACK_THEME_LABELS[order.pack_theme] ?? order.pack_theme;
  const lines = [
    `Nouvelle commande Athar`,
    `Café : ${order.snapshot_cafe_name}`,
    `Pack : ${order.quantity} dessins · ${themeLabel} · ${order.pack_format}`,
    `Impression : ${order.snapshot_reward} (${order.snapshot_threshold} tampons)`,
  ];
  if (order.design_title_snapshot) {
    lines.push(`Modèle : ${order.design_title_snapshot}`);
  }
  if (order.snapshot_telephone) {
    lines.push(`WhatsApp : +${order.snapshot_telephone}`);
  }
  if (order.notes) {
    lines.push(`Notes : ${order.notes}`);
  }
  lines.push(`Commande : ${order.id}`);
  lines.push(`CLI : python qr/generate_batch.py --order-id ${order.id}`);
  if (appBase) {
    lines.push(`Admin : ${appBase}/admin`);
  }

  return postTelegramText(lines);
}

/**
 * Sends a plain-text Telegram operator alert when a café owner self-registers
 * via the field invite QR code. Non-throwing and fail-closed.
 */
export async function sendTelegramOnboardingAlert(
  payload: TelegramOnboardingPayload,
): Promise<NotifyResult> {
  const appBase = resolveAppBase();
  const lines = [
    "Nouvelle inscription café en attente (Athar)",
    `Café : ${payload.name}`,
    `WhatsApp : +${payload.whatsappPhone}`,
    `Récompense : ${payload.rewardLabel} (${payload.stampThreshold} tampons)`,
    `ID : ${payload.cafeId}`,
  ];
  if (appBase) {
    lines.push(`Admin : ${appBase}/admin`);
  }

  return postTelegramText(lines);
}

/**
 * Sends a plain-text Telegram alert for a new Cash-on-Delivery (COD) shop order
 * containing all customer details needed for phone/WhatsApp confirmation.
 */
export async function sendTelegramShopOrderAlert(
  order: TelegramShopOrderPayload,
): Promise<NotifyResult> {
  const appBase = resolveAppBase();
  const packHint =
    order.image_count && order.image_count > 1 ? ` · ${order.image_count} planches` : "";
  const subtotal = order.subtotal_millimes ?? order.total_millimes;
  const discount = order.discount_millimes ?? 0;
  const shipping = order.shipping_millimes ?? 0;

  const lines = [
    `Nouvelle commande Boutique Athar (COD)`,
    `Référence : ${order.reference}`,
    `Article : ${order.product_title_snapshot} (${order.product_format_snapshot}${packHint})`,
    `Quantité : ${order.quantity}`,
    `Sous-total : ${formatMillimes(subtotal)}`,
  ];
  if (discount > 0) {
    lines.push(`Remise : -${formatMillimes(discount)}`);
  }
  if (order.include_pencils) {
    lines.push(`Option : Boîte de 12 crayons (+${formatMillimes(order.pencils_millimes ?? 6000)})`);
  }
  lines.push(`Livraison : ${formatShippingLabel(shipping)}`);
  lines.push(`Total COD : ${formatMillimes(order.total_millimes)}`);
  lines.push(`Client : ${order.customer_name}`);
  lines.push(`Téléphone / WhatsApp : ${order.customer_phone}`);
  lines.push(`Livraison adresse : ${order.address}, ${order.governorate}`);
  if (order.notes) {
    lines.push(`Notes : ${order.notes}`);
  }
  if (appBase) {
    lines.push(`Admin : ${appBase}/admin`);
  }

  return postTelegramText(lines);
}

/**
 * Sends a plain-text Telegram alert for a new Cash-on-Delivery (COD) custom
 * bundle order including the exact list of selected sheets, discount, shipping, and total.
 */
export async function sendTelegramCustomBundleAlert(
  bundle: TelegramCustomBundlePayload,
): Promise<NotifyResult> {
  const appBase = resolveAppBase();
  const shipping = bundle.shipping_millimes ?? 0;
  const tierLabel = getCustomBundleTierLabel(bundle.tier_code || bundle.item_count);
  const itemLines = (bundle.items_snapshot ?? []).map((it) =>
    it.unit_price_millimes > 0
      ? `- ${it.quantity}× ${it.title} (${formatMillimes(it.unit_price_millimes)})`
      : `- ${it.quantity}× ${it.title}`,
  );
  const lines = [
    `Nouveau Pack sur mesure Athar (COD)`,
    `Référence : ${bundle.reference}`,
    `Palier : ${tierLabel} · Format ${bundle.bundle_format} (160g)`,
    ...itemLines,
    `Sous-total : ${formatMillimes(bundle.subtotal_millimes)}`,
  ];
  if (bundle.discount_millimes > 0) {
    lines.push(`Remise pack : -${formatMillimes(bundle.discount_millimes)}`);
  }
  if (bundle.include_pencils) {
    lines.push(`Option : Boîte de 12 crayons (+${formatMillimes(bundle.pencils_millimes ?? 6000)})`);
  }
  lines.push(`Livraison : ${formatShippingLabel(shipping)}`);
  lines.push(`Total COD : ${formatMillimes(bundle.total_millimes)}`);
  lines.push(`Client : ${bundle.customer_name}`);
  lines.push(`Téléphone / WhatsApp : ${bundle.customer_phone}`);
  lines.push(`Livraison adresse : ${bundle.address}, ${bundle.governorate}`);
  if (bundle.notes) {
    lines.push(`Notes : ${bundle.notes}`);
  }
  if (appBase) {
    lines.push(`Admin : ${appBase}/admin`);
  }

  return postTelegramText(lines);
}
