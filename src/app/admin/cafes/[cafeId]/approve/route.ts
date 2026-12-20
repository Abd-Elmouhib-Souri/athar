import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

type ApproveResult = {
  status: "ok" | "not_found";
};

/**
 * POST /admin/cafes/[cafeId]/approve
 * Approves a pending self-registered café and activates its loyalty program.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/cafes/[cafeId]/approve">,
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
    const { data, error } = await getSupabaseAdmin().rpc("admin_approve_cafe", {
      p_cafe_id: cafeId,
    });
    if (error) throw error;

    const result = data as ApproveResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Café introuvable."), 404);
    }

    return redirectSeeOther("/admin?notice=cafe_approved");
  } catch (err) {
    return adminServerError("admin.cafes.approve", err);
  }
}
