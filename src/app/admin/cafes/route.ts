import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isValidOwnerSecret, OWNER_SECRET_ERROR } from "@/lib/owner-secret";
import { normalizeWhatsAppPhone } from "@/lib/phone";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, loadAdminOverview } from "../shared";
import {
  adminLoginView,
  adminMessageView,
  adminPanelView,
  adminUnavailableView,
} from "../views";

type CafeInput = {
  nom: string;
  recompense_label: string;
  seuil_tampons: number;
  pin_du_jour: string;
  owner_pin: string;
  logo_url: string | null;
  telephone: string | null;
};

type CreateCafeResult =
  | { status: "ok"; id: string }
  | { status: "invalid"; field?: string };

function parseCafeInput(form: FormData): CafeInput | string {
  const text = (key: string) => {
    const v = form.get(key);
    return typeof v === "string" ? v.trim() : "";
  };

  const nom = text("nom");
  if (nom.length < 1 || nom.length > 80) {
    return "Le nom du café doit faire entre 1 et 80 caractères.";
  }

  const recompense_label = text("recompense_label");
  if (recompense_label.length < 1 || recompense_label.length > 120) {
    return "Le libellé de récompense doit faire entre 1 et 120 caractères.";
  }

  const seuilRaw = text("seuil_tampons");
  const seuil_tampons = Number(seuilRaw);
  if (!/^\d+$/.test(seuilRaw) || seuil_tampons < 1 || seuil_tampons > 50) {
    return "Le seuil de tampons doit être compris entre 1 et 50.";
  }

  const pin_du_jour = text("pin_du_jour");
  if (!/^\d{6}$/.test(pin_du_jour)) {
    return "Le PIN du jour doit contenir exactement 6 chiffres.";
  }

  const owner_pin = text("owner_pin");
  if (!isValidOwnerSecret(owner_pin)) {
    return OWNER_SECRET_ERROR;
  }

  let telephone: string | null;
  try {
    telephone = normalizeWhatsAppPhone(text("telephone"));
  } catch (err) {
    return err instanceof Error ? err.message : "Numéro WhatsApp invalide.";
  }

  const logoRaw = text("logo_url");
  let logo_url: string | null = null;
  if (logoRaw) {
    if (logoRaw.length > 500 || !/^https:\/\/[^\s"<>]+$/i.test(logoRaw)) {
      return "L'URL du logo doit commencer par https:// (500 caractères max).";
    }
    try {
      const parsed = new URL(logoRaw);
      if (parsed.protocol !== "https:") {
        return "L'URL du logo doit utiliser le protocole https://.";
      }
      logo_url = parsed.href;
    } catch {
      return "L'URL du logo est invalide.";
    }
  }

  return { nom, recompense_label, seuil_tampons, pin_du_jour, owner_pin, logo_url, telephone };
}

/** POST /admin/cafes — creates a new pilot café with a hashed owner PIN. */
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
    const parsed = parseCafeInput(await request.formData());
    if (typeof parsed === "string") {
      const overview = await loadAdminOverview();
      return adminHtml(adminPanelView(overview, { kind: "err", text: parsed }), 400);
    }

    const { data, error } = await getSupabaseAdmin().rpc("admin_create_cafe", {
      p_nom: parsed.nom,
      p_recompense_label: parsed.recompense_label,
      p_seuil_tampons: parsed.seuil_tampons,
      p_pin_du_jour: parsed.pin_du_jour,
      p_owner_pin: parsed.owner_pin,
      p_logo_url: parsed.logo_url,
      p_telephone: parsed.telephone,
    });
    if (error) throw error;

    const result = data as CreateCafeResult;
    if (result.status !== "ok") {
      const overview = await loadAdminOverview();
      return adminHtml(
        adminPanelView(overview, { kind: "err", text: "Données du café invalides." }),
        400,
      );
    }

    return redirectSeeOther("/admin?notice=cafe_created");
  } catch (err) {
    return adminServerError("admin.cafes.create", err);
  }
}
