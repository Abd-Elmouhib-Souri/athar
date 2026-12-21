import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../../views";

type ImageActionResult =
  | { status: "ok"; action: "set_cover" | "delete"; deleted_storage_path?: string }
  | { status: "not_found" | "image_not_found" | "cannot_delete_last" | "invalid" };

/**
 * POST /admin/shop/products/[productId]/images/[imageId]
 * Performs gallery maintenance on a shop pack image: "set_cover" or "delete".
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/products/[productId]/images/[imageId]">,
) {
  const { productId, imageId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(productId) || !UUID_RE.test(imageId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant invalide."), 404);
  }

  try {
    const form = await request.formData();
    const rawAction = form.get("action");
    const action = typeof rawAction === "string" ? rawAction.trim() : "";
    if (action !== "set_cover" && action !== "delete") {
      return adminHtml(adminMessageView("Requête invalide", "Action d'image invalide."), 400);
    }

    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("admin_reorder_or_delete_shop_product_image", {
      p_product_id: productId,
      p_image_id: imageId,
      p_action: action,
    });
    if (error) throw error;

    const result = data as ImageActionResult;
    if (!result || result.status === "not_found" || result.status === "image_not_found") {
      return adminHtml(adminMessageView("Introuvable", "Image ou article introuvable."), 404);
    }
    if (result.status === "cannot_delete_last") {
      return adminHtml(
        adminMessageView(
          "Suppression impossible",
          "Un article doit conserver au moins une image.",
        ),
        409,
      );
    }
    if (result.status !== "ok") {
      return adminHtml(adminMessageView("Requête invalide", "Action refusée."), 400);
    }

    if (result.action === "delete" && result.deleted_storage_path) {
      await db.storage.from("shop_products").remove([result.deleted_storage_path]).catch(() => {});
    }

    return redirectSeeOther("/admin?notice=shop_image_updated");
  } catch (err) {
    return adminServerError("admin.shop.products.images.action", err);
  }
}
