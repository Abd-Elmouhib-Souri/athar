import type { NextRequest } from "next/server";

import { SHOP_CATEGORIES, VALID_SHOP_CATEGORIES } from "@/lib/shop";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html, serverError } from "../s/[token]/shared";
import { shopCatalogView, type ShopProduct } from "./views";

/**
 * GET /boutique
 * Public zero-JS retail catalog with dynamic category filtering (?cat=...):
 * only categories that have at least one active product are displayed.
 */
export async function GET(request: NextRequest) {
  const rawCat = request.nextUrl.searchParams.get("cat")?.trim() ?? "";
  const category = rawCat && VALID_SHOP_CATEGORIES.has(rawCat) ? rawCat : null;

  try {
    const { data, error } = await getSupabaseAdmin().rpc("list_active_shop_products", {
      p_category: null,
    });
    if (error) throw error;

    const allActive = Array.isArray(data) ? (data as ShopProduct[]) : [];
    const presentSet = new Set(allActive.map((p) => p.category));
    const availableCategories = SHOP_CATEGORIES.filter((c) => presentSet.has(c));
    const products = category
      ? allActive.filter((p) => p.category === category)
      : allActive;

    return html(shopCatalogView(products, category, availableCategories), 200);
  } catch (err) {
    return serverError("boutique.list", err, null);
  }
}
