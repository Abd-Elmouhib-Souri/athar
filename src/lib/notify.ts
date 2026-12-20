// Server-only: plain-text Telegram operator alerts for incoming pack orders.
import "server-only";

import { PACK_THEME_LABELS } from "./phone";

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

export type NotifyResult = { ok: true } | { ok: false; error: string };

const TELEGRAM_TIMEOUT_MS = 3500;

/**
 * Sends a plain-text Telegram message (no parse_mode so café names or notes
 * with special characters can never trigger a Telegram 400 parse error).
 * Fail-closed and non-throwing: DB-first order creation never fails if
 * Telegram is unconfigured, slow, or unreachable.
 */
export async function sendTelegramOrderAlert(
  order: TelegramOrderPayload,
): Promise<NotifyResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    return { ok: false, error: "not_configured" };
  }

  const baseApi = (process.env.TELEGRAM_API_BASE_URL?.trim() || "https://api.telegram.org").replace(
    /\/+$/,
    "",
  );
  const appBase = (
    process.env.APP_BASE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() ||
    ""
  ).replace(/\/+$/, "");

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

export type TelegramOnboardingPayload = {
  cafeId: string;
  name: string;
  whatsappPhone: string;
  rewardLabel: string;
  stampThreshold: number;
};

/**
 * Sends a plain-text Telegram operator alert when a café owner self-registers
 * via the field invite QR code. Non-throwing and fail-closed.
 */
export async function sendTelegramOnboardingAlert(
  payload: TelegramOnboardingPayload,
): Promise<NotifyResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    return { ok: false, error: "not_configured" };
  }

  const baseApi = (process.env.TELEGRAM_API_BASE_URL?.trim() || "https://api.telegram.org").replace(
    /\/+$/,
    "",
  );
  const appBase = (
    process.env.PUBLIC_BASE_URL?.trim() ||
    process.env.APP_BASE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() ||
    ""
  ).replace(/\/+$/, "");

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
