import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../views";

type DeleteShopProductResult =
  | { status: "ok"; product_id: string; storage_paths: string[] }
  | { status: "not_found" };

/**
 * POST /admin/shop/products/[productId]/delete
 * Permanently deletes a retail shop product/pack and cleans up every associated
 * Storage file in private bucket "shop_products", while preserving all historical
 * COD orders in public.shop_orders (ON DELETE SET NULL + product_title_snapshot).
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/products/[productId]/delete">,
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
    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("admin_delete_shop_product", {
      p_product_id: productId,
    });
    if (error) throw error;

    const result = data as DeleteShopProductResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Article introuvable."), 404);
    }

    const paths = Array.isArray(result.storage_paths)
      ? result.storage_paths.filter((p): p is string => typeof p === "string" && p.length > 0)
      : [];
    if (paths.length > 0) {
      await db.storage.from("shop_products").remove(paths).catch(() => {});
    }

    return redirectSeeOther("/admin?notice=shop_product_deleted");
  } catch (err) {
    return adminServerError("admin.shop.products.delete", err);
  }
}
