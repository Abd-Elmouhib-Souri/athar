import type { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE, verifyAdminSession } from "@/lib/admin-auth";
import { logServerError } from "@/lib/server-error";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html } from "../s/[token]/shared";
import { adminErrorView, type AdminOverview } from "./views";

// UUIDs for café, batch, and order path parameters; rejected before any DB call.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reuse the strict no-store, CSP script-src 'none', X-Frame-Options: DENY helper. */
export function adminHtml(body: string, status: number): NextResponse {
  return html(body, status);
}

/** True only when ADMIN_PASSWORD is valid and the athar_admin HMAC cookie verifies. */
export function isAdmin(request: NextRequest): boolean {
  return verifyAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
}

/** Loads aggregated café, batch, and order summaries via the server-only SQL RPC. */
export async function loadAdminOverview(): Promise<AdminOverview> {
  const { data, error } = await getSupabaseAdmin().rpc("admin_overview");
  if (error) throw error;
  const parsed = (data ?? {}) as Partial<AdminOverview>;
  return {
    cafes: Array.isArray(parsed.cafes) ? parsed.cafes : [],
    batches: Array.isArray(parsed.batches) ? parsed.batches : [],
    orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    designs: Array.isArray(parsed.designs) ? parsed.designs : [],
  };
}

/** Sanitised HTTP 500 for unexpected admin/DB errors (never leaks secrets or SQL details). */
export function adminServerError(scope: string, err: unknown): NextResponse {
  const res = adminHtml(adminErrorView(logServerError(scope, err)), 500);
  res.headers.set("Retry-After", "30");
  return res;
}
