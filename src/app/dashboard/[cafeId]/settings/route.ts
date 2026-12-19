import type { NextRequest } from "next/server";

import { normalizeWhatsAppPhone } from "@/lib/phone";
import { redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { isOwner, loadCafe, loadCafeOrders, loadStats, sameOrigin, UUID_RE } from "../data";
import { dashboardView, html, loginView, messageView, serverError, type Cafe } from "../views";

type Settings = {
  nom: string;
  logo_url: string | null;
  recompense_label: string;
  seuil_tampons: number;
  telephone: string | null;
};

type UpdateSettingsResult = { status: "ok" | "not_found" | "invalid"; field?: string };

/**
 * Validates the settings form. Only these five fields can ever be written
 * from the dashboard (whitelist): never the PINs or the active flag.
 * The same limits are enforced again by the SQL RPC and CHECK constraints.
 */
function parseSettings(form: FormData): Settings | string {
  const text = (key: string) => {
    const v = form.get(key);
    return typeof v === "string" ? v.trim() : "";
  };

  const nom = text("nom");
  if (nom.length < 1 || nom.length > 80) return "Le nom doit faire 1 à 80 caractères.";

  // Empty logo field = no logo. Otherwise https only (shown to customers).
  const logo = text("logo_url");
  if (logo && (logo.length > 500 || !/^https:\/\/[^\s"<>]+$/i.test(logo))) {
    return "Le lien du logo doit commencer par https://";
  }

  const recompense = text("recompense_label");
  if (recompense.length < 1 || recompense.length > 120) {
    return "La récompense doit faire 1 à 120 caractères.";
  }

  const seuilRaw = text("seuil_tampons");
  const seuil = Number(seuilRaw);
  if (!/^\d+$/.test(seuilRaw) || seuil < 1 || seuil > 50) {
    return "Le nombre de tampons doit être entre 1 et 50.";
  }

  let telephone: string | null;
  try {
    telephone = normalizeWhatsAppPhone(text("telephone"));
  } catch (err) {
    return err instanceof Error ? err.message : "Numéro WhatsApp invalide.";
  }

  return {
    nom,
    logo_url: logo || null,
    recompense_label: recompense,
    seuil_tampons: seuil,
    telephone,
  };
}

/** POST /dashboard/<cafeId>/settings — owner-only update of the café profile. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/dashboard/[cafeId]/settings">,
) {
  const { cafeId } = await params;
  const notFound = () => html(messageView("Café introuvable", "Vérifiez le lien."), 404);
  if (!UUID_RE.test(cafeId)) return notFound();
  if (!sameOrigin(request)) return html(messageView("Refusé", "Origine invalide."), 403);

  // Kept outside the try so a later failure can still show café branding.
  let brand: Cafe | null = null;
  try {
    const cafe = await loadCafe(cafeId);
    if (!cafe) return notFound();
    brand = cafe;
    // No valid owner session for this café: nothing is written.
    if (!isOwner(request, cafeId)) return html(loginView(cafe), 401);

    const parsed = parseSettings(await request.formData());
    if (typeof parsed === "string") {
      const [stats, orders] = await Promise.all([loadStats(cafeId), loadCafeOrders(cafeId)]);
      return html(dashboardView(cafe, stats, { kind: "err", text: parsed }, orders), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("update_cafe_settings", {
      p_cafe_id: cafeId,
      p_nom: parsed.nom,
      p_logo_url: parsed.logo_url,
      p_recompense_label: parsed.recompense_label,
      p_seuil_tampons: parsed.seuil_tampons,
      p_telephone: parsed.telephone,
    });
    if (error) throw error;

    const result = data as UpdateSettingsResult;
    if (result.status === "not_found") return notFound();
    if (result.status !== "ok") {
      const [stats, orders] = await Promise.all([loadStats(cafeId), loadCafeOrders(cafeId)]);
      return html(
        dashboardView(cafe, stats, { kind: "err", text: "Réglages invalides." }, orders),
        400,
      );
    }

    // POST-redirect-GET: a refresh never re-submits the form.
    return redirectSeeOther(`/dashboard/${cafeId}?saved=1`);
  } catch (err) {
    return serverError("dashboard.settings", err, brand);
  }
}
