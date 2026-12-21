import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";

import { adminHtml, adminServerError, isAdmin, loadAdminOverview } from "./shared";
import {
  adminLoginView,
  adminPanelView,
  adminUnavailableView,
  type AdminNotice,
} from "./views";

function parseNotice(request: NextRequest): AdminNotice | undefined {
  const code = request.nextUrl.searchParams.get("notice");
  if (!code) return undefined;
  switch (code) {
    case "cafe_created":
      return { kind: "ok", text: "Café pilote créé avec succès." };
    case "cafe_updated":
      return { kind: "ok", text: "Statut du café mis à jour." };
    case "cafe_approved":
      return { kind: "ok", text: "Café validé et activé avec succès." };
    case "cafe_rejected":
      return { kind: "ok", text: "Demande d'inscription refusée et commandes en attente annulées." };
    case "invite_rotated":
      return { kind: "ok", text: "Nouveau QR d'invitation généré. L'ancien lien est invalidé." };
    case "order_updated":
      return { kind: "ok", text: "Statut de la commande mis à jour." };
    case "order_notified":
      return { kind: "ok", text: "Alerte Telegram renvoyée avec succès." };
    case "order_notify_failed":
      return { kind: "err", text: "Échec de l'envoi de l'alerte Telegram." };
    case "design_added":
      return { kind: "ok", text: "Modèle ajouté au catalogue." };
    case "design_updated":
      return { kind: "ok", text: "Statut du modèle mis à jour." };
    case "design_renamed":
      return { kind: "ok", text: "Modèle renommé et mis à jour." };
    case "shop_product_added":
      return { kind: "ok", text: "Article ajouté à la boutique." };
    case "shop_product_updated":
      return { kind: "ok", text: "Article boutique mis à jour." };
    case "shop_product_toggled":
      return { kind: "ok", text: "Visibilité de l'article boutique mise à jour." };
    case "shop_product_deleted":
      return {
        kind: "ok",
        text: "Article supprimé définitivement (les commandes passées sont conservées).",
      };
    case "shop_order_updated":
      return { kind: "ok", text: "Statut de la commande boutique mis à jour." };
    case "shop_images_added":
      return { kind: "ok", text: "Images ajoutées à la galerie du pack." };
    case "shop_image_updated":
      return { kind: "ok", text: "Galerie de l'article mise à jour." };
    case "shop_bundle_updated":
      return { kind: "ok", text: "Statut du pack sur mesure mis à jour." };
    case "batch_revoked": {
      const raw = request.nextUrl.searchParams.get("deleted") ?? "0";
      const deleted = /^\d+$/.test(raw) ? raw : "0";
      return {
        kind: "ok",
        text: `Lot révoqué : ${deleted} QR non utilisé(s) supprimé(s).`,
      };
    }
    default:
      return undefined;
  }
}

/**
 * GET /admin
 * - Missing/short ADMIN_PASSWORD -> 503 (fail-closed)
 * - Missing/invalid athar_admin cookie -> 401 + login form
 * - Valid cookie -> 200 + pack orders, cafés overview, pilot café form, and QR batches
 */
export async function GET(request: NextRequest) {
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }

  try {
    const overview = await loadAdminOverview();
    return adminHtml(adminPanelView(overview, parseNotice(request)), 200);
  } catch (err) {
    return adminServerError("admin.get", err);
  }
}
