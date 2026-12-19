import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

type ToggleResult = { status: "ok" | "not_found" | "invalid" };

/** POST /admin/designs/[designId]/toggle — activates or hides a catalog design. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/designs/[designId]/toggle">,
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
    const rawActive = form.get("active");
    if (rawActive !== "1" && rawActive !== "0") {
      return adminHtml(adminMessageView("Requête invalide", "Valeur active invalide."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_toggle_design_active", {
      p_design_id: designId,
      p_active: rawActive === "1",
    });
    if (error) throw error;

    const result = data as ToggleResult;
    if (result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Modèle introuvable."), 404);
    }
    return redirectSeeOther("/admin?notice=design_updated");
  } catch (err) {
    return adminServerError("admin.designs.toggle", err);
  }
}
