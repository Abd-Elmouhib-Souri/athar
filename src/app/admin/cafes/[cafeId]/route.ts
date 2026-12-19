import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../views";

type SetActiveResult = { status: "ok" | "not_found" | "invalid" };

/** POST /admin/cafes/[cafeId] — toggles a café's active state. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/cafes/[cafeId]">,
) {
  const { cafeId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(cafeId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de café invalide."), 404);
  }

  try {
    const form = await request.formData();
    const rawActif = form.get("actif");
    if (rawActif !== "1" && rawActif !== "0") {
      return adminHtml(adminMessageView("Requête invalide", "Valeur actif invalide."), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_set_cafe_active", {
      p_cafe_id: cafeId,
      p_actif: rawActif === "1",
    });
    if (error) throw error;

    const result = data as SetActiveResult;
    if (result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Café introuvable."), 404);
    }
    return redirectSeeOther("/admin?notice=cafe_updated");
  } catch (err) {
    return adminServerError("admin.cafes.toggle", err);
  }
}
