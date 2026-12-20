import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

type RejectResult = {
  status: "ok" | "not_found";
  cancelled_orders?: number;
};

/**
 * POST /admin/cafes/[cafeId]/reject
 * Rejects a pending self-registered café, keeps it inactive, and cancels any
 * linked pending pack orders in a single SQL transaction.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/cafes/[cafeId]/reject">,
) {
  const { cafeId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(cafeId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de café invalide."), 404);
  }

  try {
    const { data, error } = await getSupabaseAdmin().rpc("admin_reject_cafe", {
      p_cafe_id: cafeId,
    });
    if (error) throw error;

    const result = data as RejectResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Café introuvable."), 404);
    }

    return redirectSeeOther("/admin?notice=cafe_rejected");
  } catch (err) {
    return adminServerError("admin.cafes.reject", err);
  }
}
