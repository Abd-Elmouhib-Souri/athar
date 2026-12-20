import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../views";

type ToggleResult = { status: "ok" | "not_found" | "invalid" };

/** POST /admin/shop/products/[productId]/toggle — shows or hides a retail shop product. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/products/[productId]/toggle">,
) {
  const { productId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(productId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant d'article invalide."), 404);
  }

  try {
    const form = await request.formData();
    const rawActive = form.get("active");
    if (rawActive !== "1" && rawActive !== "0") {
      return adminHtml(adminMessageView("Requête invalide", "Valeur active invalide."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_toggle_shop_product_active", {
      p_id: productId,
      p_active: rawActive === "1",
    });
    if (error) throw error;

    const result = data as ToggleResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Article introuvable."), 404);
    }
    return redirectSeeOther("/admin?notice=shop_product_toggled");
  } catch (err) {
    return adminServerError("admin.shop.products.toggle", err);
  }
}
