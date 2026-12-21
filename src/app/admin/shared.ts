import type { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";

import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin-auth";
import { logServerError } from "@/lib/server-error";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html } from "../s/[token]/shared";
import { adminErrorView, type AdminOverview } from "./views";

// UUIDs for café, batch, and order path parameters; rejected before any DB call.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ActiveInviteResult = {
  status: string;
  code?: string;
};

/** Resolves the public origin used for QR links and operator URLs. */
export function getPublicBaseUrl(): string {
  return (
    process.env.PUBLIC_BASE_URL?.trim() ||
    process.env.APP_BASE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() ||
    "https://athar.tn"
  ).replace(/\/+$/, "");
}

/** Reuse the strict no-store, CSP script-src 'none', X-Frame-Options: DENY helper. */
export function adminHtml(body: string, status: number): NextResponse {
  return html(body, status);
}

/** True only when ADMIN_PASSWORD is valid and the athar_admin HMAC cookie verifies. */
export function isAdmin(request: NextRequest): boolean {
  return verifyAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
}

/** Loads aggregated café, batch, order, design, and field invite QR summaries via SQL RPC. */
export async function loadAdminOverview(): Promise<AdminOverview> {
  const db = getSupabaseAdmin();
  const { data, error } = await db.rpc("admin_overview");
  if (error) throw error;
  const parsed = (data ?? {}) as Partial<AdminOverview>;

  let inviteCode = typeof parsed.invite_code === "string" ? parsed.invite_code.trim() : "";
  if (!inviteCode) {
    const { data: inviteData, error: inviteErr } = await db.rpc("admin_get_active_invite");
    if (inviteErr) throw inviteErr;
    const inviteRes = (inviteData ?? {}) as ActiveInviteResult;
    inviteCode = typeof inviteRes.code === "string" ? inviteRes.code.trim() : "";
  }

  const inviteUrl = inviteCode
    ? `${getPublicBaseUrl()}/rejoindre?invite=${encodeURIComponent(inviteCode)}`
    : "";

  // Server-side inline SVG QR (100% compatible with script-src 'none').
  const inviteQrSvg = inviteUrl
    ? await QRCode.toString(inviteUrl, {
        type: "svg",
        margin: 2,
        width: 200,
        color: { dark: "#0E1620", light: "#FFFFFF" },
      })
    : "";

  return {
    cafes: Array.isArray(parsed.cafes) ? parsed.cafes : [],
    batches: Array.isArray(parsed.batches) ? parsed.batches : [],
    orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    designs: Array.isArray(parsed.designs) ? parsed.designs : [],
    shop_products: Array.isArray(parsed.shop_products) ? parsed.shop_products : [],
    shop_orders: Array.isArray(parsed.shop_orders) ? parsed.shop_orders : [],
    shop_custom_bundles: Array.isArray(parsed.shop_custom_bundles)
      ? parsed.shop_custom_bundles
      : [],
    invite_code: inviteCode,
    invite_url: inviteUrl,
    invite_qr_svg: inviteQrSvg,
  };
}

/** Sanitised HTTP 500 for unexpected admin/DB errors (never leaks secrets or SQL details). */
export function adminServerError(scope: string, err: unknown): NextResponse {
  const res = adminHtml(adminErrorView(logServerError(scope, err)), 500);
  res.headers.set("Retry-After", "30");
  return res;
}
