import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../views";

const VALID_STATUSES = new Set(["pending", "confirmed", "shipped", "delivered", "cancelled"]);

type UpdateShopOrderStatusResult =
  | { status: "ok"; order_status: string }
  | { status: "not_found" | "invalid" }
  | { status: "invalid_transition"; from: string; to: string };

/** POST /admin/shop/orders/[orderId]/status — advances or cancels a COD shop order. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/orders/[orderId]/status">,
) {
  const { orderId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(orderId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de commande invalide."), 404);
  }

  try {
    const form = await request.formData();
    const rawStatus = form.get("status");
    const status = typeof rawStatus === "string" ? rawStatus.trim() : "";
    if (!VALID_STATUSES.has(status)) {
      return adminHtml(adminMessageView("Requête invalide", "Statut de commande invalide."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_update_shop_order_status", {
      p_order_id: orderId,
      p_status: status,
    });
    if (error) throw error;

    const result = data as UpdateShopOrderStatusResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Commande boutique introuvable."), 404);
    }
    if (result.status === "invalid_transition") {
      return adminHtml(
        adminMessageView(
          "Transition refusée",
          `Impossible de passer cette commande de ${result.from} à ${result.to}.`,
        ),
        409,
      );
    }
    if (result.status !== "ok") {
      return adminHtml(adminMessageView("Requête invalide", "Statut refusé."), 400);
    }

    return redirectSeeOther("/admin?notice=shop_order_updated");
  } catch (err) {
    return adminServerError("admin.shop.orders.status", err);
  }
}
