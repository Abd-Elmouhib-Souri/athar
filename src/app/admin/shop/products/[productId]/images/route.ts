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
import { MAX_PACK_IMAGES } from "@/lib/shop";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../../views";

type AddImagesResult =
  | { status: "ok"; added: number; total: number }
  | { status: "not_found" }
  | { status: "too_many_images"; max?: number; existing?: number }
  | { status: "invalid"; field?: string };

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
 * POST /admin/shop/products/[productId]/images
 * Appends 1..12 validated PNG/JPEG images to an existing shop pack (capped at 12 total).
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/shop/products/[productId]/images">,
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
    const rawFiles = collectUploadedFiles(form);
    if (rawFiles.length < 1) {
      return adminHtml(
        adminMessageView("Requête invalide", "Sélectionnez au moins une image PNG ou JPEG."),
        400,
      );
    }
    if (rawFiles.length > MAX_PACK_IMAGES) {
      return adminHtml(
        adminMessageView("Limite dépassée", `Maximum ${MAX_PACK_IMAGES} images par article.`),
        400,
      );
    }

    const validated: {
      id: string;
      bytes: Uint8Array;
      mime: AllowedDesignMime;
      storagePath: string;
    }[] = [];

    for (const f of rawFiles) {
      if (f.size > MAX_DESIGN_BYTES) {
        return adminHtml(
          adminMessageView("Fichier trop volumineux", "Chaque image doit faire 3,5 Mo maximum."),
          400,
        );
      }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const mime = detectImageMime(bytes);
      if (!mime) {
        return adminHtml(
          adminMessageView(
            "Format refusé",
            "Seuls les vrais fichiers PNG et JPEG sont acceptés.",
          ),
          400,
        );
      }
      const imgId = randomUUID();
      validated.push({
        id: imgId,
        bytes,
        mime,
        storagePath: `${productId}/${imgId}.${extensionForMime(mime)}`,
      });
    }

    const db = getSupabaseAdmin();
    const uploadedPaths: string[] = [];

    try {
      for (const item of validated) {
        const { error: upErr } = await db.storage
          .from("shop_products")
          .upload(item.storagePath, item.bytes, { contentType: item.mime, upsert: false });
        if (upErr) throw upErr;
        uploadedPaths.push(item.storagePath);
      }

      const { data, error: rpcErr } = await db.rpc("admin_add_shop_product_images", {
        p_product_id: productId,
        p_images: validated.map((u) => ({
          id: u.id,
          storage_path: u.storagePath,
          mime_type: u.mime,
        })),
      });
      if (rpcErr) throw rpcErr;

      const result = data as AddImagesResult;
      if (!result || result.status !== "ok") {
        await db.storage.from("shop_products").remove(uploadedPaths).catch(() => {});
        if (result?.status === "not_found") {
          return adminHtml(adminMessageView("Introuvable", "Article introuvable."), 404);
        }
        if (result?.status === "too_many_images") {
          return adminHtml(
            adminMessageView(
              "Limite d'images atteinte",
              `Cet article dépasse la limite de ${MAX_PACK_IMAGES} images.`,
            ),
            400,
          );
        }
        return adminHtml(
          adminMessageView("Requête invalide", "Impossible d'ajouter ces images."),
          400,
        );
      }
    } catch (err) {
      if (uploadedPaths.length > 0) {
        await db.storage.from("shop_products").remove(uploadedPaths).catch(() => {});
      }
      throw err;
    }

    return redirectSeeOther("/admin?notice=shop_images_added");
  } catch (err) {
    return adminServerError("admin.shop.products.images.add", err);
  }
}
