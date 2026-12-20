import type { NextRequest } from "next/server";

import { VALID_SHOP_CATEGORIES } from "@/lib/shop";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html, serverError } from "../s/[token]/shared";
import { shopCatalogView, type ShopProduct } from "./views";

/**
 * GET /boutique
 * Public zero-JS retail catalog with pure-HTML category filtering (?cat=...).
 */
export async function GET(request: NextRequest) {
  const rawCat = request.nextUrl.searchParams.get("cat")?.trim() ?? "";
  const category = rawCat && VALID_SHOP_CATEGORIES.has(rawCat) ? rawCat : null;

  try {
    const { data, error } = await getSupabaseAdmin().rpc("list_active_shop_products", {
      p_category: category,
    });
    if (error) throw error;

    const products = Array.isArray(data) ? (data as ShopProduct[]) : [];
    return html(shopCatalogView(products, category), 200);
  } catch (err) {
    return serverError("boutique.list", err, null);
  }
}
