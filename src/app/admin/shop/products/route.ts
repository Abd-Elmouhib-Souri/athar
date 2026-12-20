import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { detectImageMime, extensionForMime, MAX_DESIGN_BYTES } from "@/lib/image-bytes";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import {
  parseDinarsToMillimes,
  VALID_SHOP_CATEGORIES,
  VALID_SHOP_FORMATS,
} from "@/lib/shop";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, loadAdminOverview } from "../../shared";
import {
  adminLoginView,
  adminMessageView,
  adminPanelView,
  adminUnavailableView,
} from "../../views";

type CreateShopProductResult = { status: "ok" | "invalid"; field?: string };

/**
 * POST /admin/shop/products
 * Uploads a validated PNG/JPEG retail product photo (<= 3.5 MiB, magic-byte checked)
 * into private Storage bucket "shop_products" and inserts its public.shop_products row.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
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
    const priceRaw = text("price_dt");
    const file = form.get("file");

    const badRequest = async (message: string) => {
      const overview = await loadAdminOverview();
      return adminHtml(adminPanelView(overview, { kind: "err", text: message }), 400);
    };

    if (title.length < 2 || title.length > 100) {
      return badRequest("Le nom de l'article doit contenir entre 2 et 100 caractères.");
    }
    if (description.length > 500) {
      return badRequest("La description ne doit pas dépasser 500 caractères.");
    }
    if (!VALID_SHOP_CATEGORIES.has(category)) {
      return badRequest("Catégorie d'article invalide.");
    }
    if (!VALID_SHOP_FORMATS.has(format)) {
      return badRequest("Format d'article invalide (A4, A3, A5 ou Pack).");
    }

    const priceMillimes = parseDinarsToMillimes(priceRaw);
    if (!priceMillimes) {
      return badRequest("Prix invalide en DT (ex. 15 ou 15.5).");
    }

    if (!(file instanceof File) || file.size === 0) {
      return badRequest("Veuillez sélectionner une image PNG ou JPEG.");
    }
    if (file.size > MAX_DESIGN_BYTES) {
      return badRequest("Le fichier dépasse la limite autorisée de 3,5 Mo.");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = detectImageMime(bytes);
    if (!mime) {
      return badRequest("Format de fichier refusé : seuls les vrais PNG et JPEG sont acceptés.");
    }

    const productId = randomUUID();
    const storagePath = `${productId}.${extensionForMime(mime)}`;
    const db = getSupabaseAdmin();

    const { error: uploadErr } = await db.storage
      .from("shop_products")
      .upload(storagePath, bytes, { contentType: mime, upsert: false });
    if (uploadErr) throw uploadErr;

    const { data, error: rpcErr } = await db.rpc("admin_create_shop_product", {
      p_id: productId,
      p_title: title,
      p_description: description,
      p_category: category,
      p_format: format,
      p_price_millimes: priceMillimes,
      p_storage_path: storagePath,
      p_mime_type: mime,
    });

    if (rpcErr || (data as CreateShopProductResult | null)?.status !== "ok") {
      await db.storage.from("shop_products").remove([storagePath]).catch(() => {});
      if (rpcErr) throw rpcErr;
      return badRequest("Impossible d'enregistrer cet article (données invalides).");
    }

    return redirectSeeOther("/admin?notice=shop_product_added");
  } catch (err) {
    return adminServerError("admin.shop.products.create", err);
  }
}
