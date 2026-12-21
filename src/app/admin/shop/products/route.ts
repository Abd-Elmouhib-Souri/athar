import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import {
  detectImageMime,
  extensionForMime,
  MAX_DESIGN_BYTES,
  type AllowedDesignMime,
} from "@/lib/image-bytes";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import {
  MAX_PACK_IMAGES,
  MAX_PROMO_LABEL_LENGTH,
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
type AddImagesResult = { status: "ok" | "invalid" | "too_many_images" | "not_found" };

type ValidatedUpload = {
  id: string;
  bytes: Uint8Array;
  mime: AllowedDesignMime;
  storagePath: string;
};

function collectUploadedFiles(form: FormData): File[] {
  const seen = new Set<File>();
  const out: File[] = [];
  for (const key of ["files", "files[]", "file", "image"]) {
    for (const entry of form.getAll(key)) {
      if (entry instanceof File && entry.size > 0 && !seen.has(entry)) {
        seen.add(entry);
        out.push(entry);
      }
    }
  }
  return out;
}

/**
 * POST /admin/shop/products
 * Uploads 1 to 12 validated PNG/JPEG photos (<= 3.5 MiB each, magic-byte checked)
 * into private Storage bucket "shop_products", creates the shop product (cover at
 * position 0), and appends any additional pack images atomically.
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
    const compareAtRaw = text("compare_at_price_dt");
    const promoLabel = text("promo_label");
    const rawFiles = collectUploadedFiles(form);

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

    let compareAtMillimes: number | null = null;
    if (compareAtRaw) {
      compareAtMillimes = parseDinarsToMillimes(compareAtRaw);
      if (!compareAtMillimes || compareAtMillimes <= priceMillimes) {
        return badRequest("Le prix barré doit être strictement supérieur au prix de vente.");
      }
    }
    if (promoLabel.length > MAX_PROMO_LABEL_LENGTH) {
      return badRequest(
        `Le badge promo ne doit pas dépasser ${MAX_PROMO_LABEL_LENGTH} caractères.`,
      );
    }

    if (rawFiles.length < 1) {
      return badRequest("Veuillez sélectionner au moins une image PNG ou JPEG.");
    }
    if (rawFiles.length > MAX_PACK_IMAGES) {
      return badRequest(`Un article ne peut pas dépasser ${MAX_PACK_IMAGES} images.`);
    }

    // Validate EVERY file's size and magic bytes BEFORE uploading anything to Storage.
    const productId = randomUUID();
    const validated: ValidatedUpload[] = [];
    for (let idx = 0; idx < rawFiles.length; idx++) {
      const f = rawFiles[idx];
      if (f.size > MAX_DESIGN_BYTES) {
        return badRequest("Chaque fichier doit faire 3,5 Mo maximum.");
      }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const mime = detectImageMime(bytes);
      if (!mime) {
        return badRequest(
          "Format de fichier refusé : seuls les vrais PNG et JPEG sont acceptés.",
        );
      }
      const imgId = idx === 0 ? productId : randomUUID();
      const storagePath =
        idx === 0
          ? `${productId}.${extensionForMime(mime)}`
          : `${productId}/${imgId}.${extensionForMime(mime)}`;
      validated.push({ id: imgId, bytes, mime, storagePath });
    }

    const db = getSupabaseAdmin();
    const uploadedPaths: string[] = [];

    try {
      for (const item of validated) {
        const { error: uploadErr } = await db.storage
          .from("shop_products")
          .upload(item.storagePath, item.bytes, { contentType: item.mime, upsert: false });
        if (uploadErr) throw uploadErr;
        uploadedPaths.push(item.storagePath);
      }

      const cover = validated[0];
      const { data, error: rpcErr } = await db.rpc("admin_create_shop_product", {
        p_id: productId,
        p_title: title,
        p_description: description,
        p_category: category,
        p_format: format,
        p_price_millimes: priceMillimes,
        p_storage_path: cover.storagePath,
        p_mime_type: cover.mime,
        p_compare_at_price_millimes: compareAtMillimes,
        p_promo_label: promoLabel,
      });

      if (rpcErr || (data as CreateShopProductResult | null)?.status !== "ok") {
        await db.storage.from("shop_products").remove(uploadedPaths).catch(() => {});
        if (rpcErr) throw rpcErr;
        return badRequest("Impossible d'enregistrer cet article (données invalides).");
      }

      if (validated.length > 1) {
        const extra = validated.slice(1).map((u) => ({
          id: u.id,
          storage_path: u.storagePath,
          mime_type: u.mime,
        }));
        const { data: addData, error: addErr } = await db.rpc("admin_add_shop_product_images", {
          p_product_id: productId,
          p_images: extra,
        });
        if (addErr || (addData as AddImagesResult | null)?.status !== "ok") {
          const extraPaths = validated.slice(1).map((u) => u.storagePath);
          await db.storage.from("shop_products").remove(extraPaths).catch(() => {});
          if (addErr) throw addErr;
          return badRequest("Article créé mais l'ajout des images secondaires a échoué.");
        }
      }
    } catch (err) {
      if (uploadedPaths.length > 0) {
        await db.storage.from("shop_products").remove(uploadedPaths).catch(() => {});
      }
      throw err;
    }

    return redirectSeeOther("/admin?notice=shop_product_added");
  } catch (err) {
    return adminServerError("admin.shop.products.create", err);
  }
}
