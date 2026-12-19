import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { detectImageMime, extensionForMime, MAX_DESIGN_BYTES } from "@/lib/image-bytes";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, loadAdminOverview } from "../shared";
import {
  adminLoginView,
  adminMessageView,
  adminPanelView,
  adminUnavailableView,
} from "../views";

const VALID_FORMATS = new Set(["A4", "A5", "A3"]);

type CreateDesignResult = { status: "ok" | "invalid"; field?: string };

/**
 * POST /admin/designs
 * Uploads a validated PNG/JPEG coloring sheet (<= 3.5 MiB, magic-byte checked)
 * into the private Supabase Storage bucket "designs" and inserts its catalog row.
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
    const theme = text("theme");
    const format = text("format");
    const file = form.get("file");

    const badRequest = async (message: string) => {
      const overview = await loadAdminOverview();
      return adminHtml(adminPanelView(overview, { kind: "err", text: message }), 400);
    };

    if (title.length < 1 || title.length > 80) {
      return badRequest("Le nom du modèle doit faire entre 1 et 80 caractères.");
    }
    if (theme.length < 1 || theme.length > 60) {
      return badRequest("Le thème du modèle est requis (60 caractères max).");
    }
    if (!VALID_FORMATS.has(format)) {
      return badRequest("Le format doit être A4, A5 ou A3.");
    }
    if (!(file instanceof File) || file.size === 0) {
      return badRequest("Veuillez sélectionner un fichier image PNG ou JPEG.");
    }
    if (file.size > MAX_DESIGN_BYTES) {
      return badRequest("Le fichier dépasse la limite autorisée de 3,5 Mo.");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = detectImageMime(bytes);
    if (!mime) {
      return badRequest("Format de fichier refusé : seuls les vrais PNG et JPEG sont acceptés.");
    }

    const designId = randomUUID();
    const storagePath = `${designId}.${extensionForMime(mime)}`;
    const db = getSupabaseAdmin();

    const { error: uploadErr } = await db.storage
      .from("designs")
      .upload(storagePath, bytes, { contentType: mime, upsert: false });
    if (uploadErr) throw uploadErr;

    const { data, error: rpcErr } = await db.rpc("admin_create_design", {
      p_id: designId,
      p_title: title,
      p_theme: theme,
      p_format: format,
      p_storage_path: storagePath,
      p_mime_type: mime,
    });

    if (rpcErr || (data as CreateDesignResult | null)?.status !== "ok") {
      // Clean up the uploaded blob so a DB rejection leaves no orphan file.
      await db.storage.from("designs").remove([storagePath]).catch(() => {});
      if (rpcErr) throw rpcErr;
      return badRequest("Impossible d'enregistrer ce modèle (données invalides).");
    }

    return redirectSeeOther("/admin?notice=design_added");
  } catch (err) {
    return adminServerError("admin.designs.create", err);
  }
}
