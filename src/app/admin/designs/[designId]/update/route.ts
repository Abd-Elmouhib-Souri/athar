import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

const VALID_THEMES = new Set(["cafe_chill", "mandala", "enfants", "mixte"]);
const VALID_FORMATS = new Set(["A4", "A5", "A3"]);

type UpdateDesignResult =
  | { status: "ok" }
  | { status: "not_found" }
  | { status: "invalid"; field?: string };

/**
 * POST /admin/designs/[designId]/update
 * Renames or edits theme/format of a shared catalog design without mutating
 * historical design_title_snapshot values on existing pack orders.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/designs/[designId]/update">,
) {
  const { designId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(designId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de modèle invalide."), 404);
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

    if (title.length < 2 || title.length > 80) {
      return adminHtml(
        adminMessageView(
          "Requête invalide",
          "Le nom du modèle doit contenir entre 2 et 80 caractères.",
        ),
        400,
      );
    }
    if (!VALID_THEMES.has(theme)) {
      return adminHtml(adminMessageView("Requête invalide", "Thème de modèle invalide."), 400);
    }
    if (!VALID_FORMATS.has(format)) {
      return adminHtml(adminMessageView("Requête invalide", "Format de modèle invalide."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_update_design", {
      p_design_id: designId,
      p_title: title,
      p_theme: theme,
      p_format: format,
    });
    if (error) throw error;

    const result = data as UpdateDesignResult;
    if (!result || result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Modèle introuvable."), 404);
    }
    if (result.status !== "ok") {
      return adminHtml(adminMessageView("Requête invalide", "Données du modèle invalides."), 400);
    }

    return redirectSeeOther("/admin?notice=design_renamed");
  } catch (err) {
    return adminServerError("admin.designs.update", err);
  }
}
