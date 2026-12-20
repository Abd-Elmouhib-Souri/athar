import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import {
  parseDinarsToMillimes,
  VALID_SHOP_CATEGORIES,
  VALID_SHOP_FORMATS,
} from "@/lib/shop";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../views";

type UpdateShopProductResult =
  | { status: "ok" }
  | { status: "not_found" }
  | { status: "invalid"; field?: string };

/** POST /admin/shop/products/[productId]/update — edits a retail shop product. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/products/[productId]/update">,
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
    const text = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v.trim() : "";
    };

    const title = text("title");
    const description = text("description");
    const category = text("category");
    const format = text("format");
    const priceMillimes = parseDinarsToMillimes(text("price_dt"));

    if (title.length < 2 || title.length > 100) {
      return adminHtml(
        adminMessageView(
          "Requête invalide",
          "Le nom de l'article doit contenir entre 2 et 100 caractères.",
        ),
        400,
      );
    }
    if (description.length > 500) {
      return adminHtml(
        adminMessageView("Requête invalide", "La description ne doit pas dépasser 500 caractères."),
        400,
      );
    }
    if (!VALID_SHOP_CATEGORIES.has(category)) {
      return adminHtml(adminMessageView("Requête invalide", "Catégorie invalide."), 400);
    }
    if (!VALID_SHOP_FORMATS.has(format)) {
      return adminHtml(adminMessageView("Requête invalide", "Format invalide."), 400);
    }
    if (!priceMillimes) {
      return adminHtml(adminMessageView("Requête invalide", "Prix invalide en DT."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_update_shop_product", {
      p_id: productId,
      p_title: title,
      p_description: description,
      p_category: category,
      p_format: format,
      p_price_millimes: priceMillimes,
    });
    if (error) throw error;

    const result = data as UpdateShopProductResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Article introuvable."), 404);
    }
    if (result.status !== "ok") {
      return adminHtml(adminMessageView("Requête invalide", "Données d'article invalides."), 400);
    }

    return redirectSeeOther("/admin?notice=shop_product_updated");
  } catch (err) {
    return adminServerError("admin.shop.products.update", err);
  }
}
