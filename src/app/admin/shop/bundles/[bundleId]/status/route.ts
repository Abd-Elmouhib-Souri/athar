import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../views";

const VALID_STATUSES = new Set(["pending", "confirmed", "shipped", "delivered", "cancelled"]);

type UpdateBundleStatusResult =
  | { status: "ok"; bundle_status: string }
  | { status: "not_found" | "invalid" }
  | { status: "invalid_transition"; from: string; to: string };

/** POST /admin/shop/bundles/[bundleId]/status — advances or cancels a COD custom bundle. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/bundles/[bundleId]/status">,
) {
  const { bundleId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(bundleId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de pack invalide."), 404);
  }

  try {
    const form = await request.formData();
    const rawStatus = form.get("status");
    const status = typeof rawStatus === "string" ? rawStatus.trim() : "";
    if (!VALID_STATUSES.has(status)) {
      return adminHtml(adminMessageView("Requête invalide", "Statut invalide."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc(
      "admin_update_shop_custom_bundle_status",
      {
        p_bundle_id: bundleId,
        p_status: status,
      },
    );
    if (error) throw error;

    const result = data as UpdateBundleStatusResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Pack sur mesure introuvable."), 404);
    }
    if (result.status === "invalid_transition") {
      return adminHtml(
        adminMessageView(
          "Transition refusée",
          `Impossible de passer ce pack de ${result.from} à ${result.to}.`,
        ),
        409,
      );
    }
    if (result.status !== "ok") {
      return adminHtml(adminMessageView("Requête invalide", "Statut refusé."), 400);
    }

    return redirectSeeOther("/admin?notice=shop_bundle_updated");
  } catch (err) {
    return adminServerError("admin.shop.bundles.status", err);
  }
}
