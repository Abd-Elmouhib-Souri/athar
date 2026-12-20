import type { NextRequest } from "next/server";

import { SESSION_COOKIE, verifySession } from "@/lib/dashboard-session";
import { isSameOrigin } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { ActiveDesign, Cafe, CafeOrder, Stats } from "./views";

// Café ids are uuids; anything else is rejected before any query.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Café row with the fields the dashboard shows (never the PIN hash). */
export async function loadCafe(cafeId: string): Promise<Cafe | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("cafes")
    .select(
      "id, nom, logo_url, recompense_label, seuil_tampons, pin_du_jour, telephone, actif, onboarding_status",
    )
    .eq("id", cafeId)
    .maybeSingle();
  if (error) throw error;
  return data as Cafe | null;
}

/** Read-only analytics computed in SQL (cafe_stats). */
export async function loadStats(cafeId: string): Promise<Stats> {
  const { data, error } = await getSupabaseAdmin().rpc("cafe_stats", { p_cafe: cafeId });
  if (error) throw error;
  return data as Stats;
}

/** Last 10 pack orders for this café via server-only SQL RPC. */
export async function loadCafeOrders(cafeId: string): Promise<CafeOrder[]> {
  const { data, error } = await getSupabaseAdmin().rpc("list_cafe_orders", {
    p_cafe_id: cafeId,
  });
  if (error) throw error;
  return Array.isArray(data) ? (data as CafeOrder[]) : [];
}

/** Active coloring sheet designs available for ordering. */
export async function loadActiveDesigns(): Promise<ActiveDesign[]> {
  const { data, error } = await getSupabaseAdmin().rpc("list_active_designs");
  if (error) throw error;
  return Array.isArray(data) ? (data as ActiveDesign[]) : [];
}

/** True if the request carries a valid owner session for THIS café. */
export function isOwner(request: NextRequest, cafeId: string): boolean {
  return verifySession(request.cookies.get(SESSION_COOKIE)?.value, cafeId);
}

/**
 * Defence in depth against cross-site form posts (on top of the SameSite=Strict
 * cookie): a browser POST from another origin is refused. Proxy-aware: the
 * public host comes from x-forwarded-host, not from request.url.
 */
export function sameOrigin(request: NextRequest): boolean {
  return isSameOrigin(request);
}

/** Owner cookie options: dashboard paths of this café only. */
export function cookieOptions(cafeId: string, maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: `/dashboard/${cafeId}`,
    maxAge,
  };
}
