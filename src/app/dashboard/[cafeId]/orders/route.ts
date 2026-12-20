import type { NextRequest } from "next/server";

import { sendTelegramOrderAlert, type TelegramOrderPayload } from "@/lib/notify";
import { redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  isOwner,
  loadActiveDesigns,
  loadCafe,
  loadCafeOrders,
  loadStats,
  sameOrigin,
  UUID_RE,
} from "../data";
import {
  dashboardView,
  html,
  loginView,
  messageView,
  rejectedView,
  serverError,
  type Cafe,
} from "../views";

const VALID_THEMES = new Set(["cafe_chill", "mandala", "enfants", "mixte"]);
const VALID_FORMATS = new Set(["A5", "A4", "A3"]);
const VALID_QUANTITIES = new Set([50, 100, 250, 500]);

type CreateOrderResult =
  | { status: "ok"; order: TelegramOrderPayload }
  | {
      status:
        | "too_many_pending"
        | "duplicate_recent"
        | "cafe_inactive"
        | "cafe_rejected"
        | "onboarding_order_limit"
        | "not_found";
    }
  | { status: "invalid"; field?: string };

/**
 * POST /dashboard/<cafeId>/orders
 * DB-first pack order creation: validates owner session + CSRF, persists the
 * immutable snapshot (and optional visual design_id) via create_pack_order(),
 * then sends a best-effort Telegram alert and records its delivery outcome.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/dashboard/[cafeId]/orders">,
) {
  const { cafeId } = await params;
  const notFound = () => html(messageView("Café introuvable", "Vérifiez le lien."), 404);
  if (!UUID_RE.test(cafeId)) return notFound();
  if (!sameOrigin(request)) return html(messageView("Refusé", "Origine invalide."), 403);

  let brand: Cafe | null = null;
  try {
    const cafe = await loadCafe(cafeId);
    if (!cafe) return notFound();
    brand = cafe;
    if (cafe.onboarding_status === "rejected") return html(rejectedView(cafe), 403);
    if (!isOwner(request, cafeId)) return html(loginView(cafe), 401);

    const form = await request.formData();
    const text = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v.trim() : "";
    };

    const designRaw = text("design_id");
    const designId = designRaw ? designRaw : null;
    const rawTheme = text("pack_theme");
    const theme = rawTheme || (designId ? "mixte" : "");
    const format = text("pack_format") || "A4";
    const qtyRaw = text("quantity");
    const quantity = Number(qtyRaw);
    const notes = text("notes");

    let validationErr: string | null = null;
    if (designId && !UUID_RE.test(designId)) {
      validationErr = "Modèle sélectionné invalide.";
    } else if (!designId && !VALID_THEMES.has(theme)) {
      validationErr = "Thème invalide.";
    } else if (!VALID_FORMATS.has(format)) {
      validationErr = "Format invalide.";
    } else if (!/^\d+$/.test(qtyRaw) || !VALID_QUANTITIES.has(quantity)) {
      validationErr = "Quantité invalide (50, 100, 250 ou 500).";
    } else if (notes.length > 300) {
      validationErr = "Les notes ne doivent pas dépasser 300 caractères.";
    }

    if (validationErr) {
      const [stats, orders, activeDesigns] = await Promise.all([
        loadStats(cafeId),
        loadCafeOrders(cafeId),
        loadActiveDesigns(),
      ]);
      return html(
        dashboardView(
          cafe,
          stats,
          undefined,
          orders,
          { kind: "err", text: validationErr },
          { activeDesigns },
        ),
        400,
      );
    }

    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("create_pack_order", {
      p_cafe_id: cafeId,
      p_theme: theme,
      p_format: format,
      p_quantity: quantity,
      p_notes: notes || null,
      p_design_id: designId,
    });
    if (error) throw error;

    const result = data as CreateOrderResult;
    switch (result.status) {
      case "too_many_pending":
        return redirectSeeOther(`/dashboard/${cafeId}?order=too_many_pending`);
      case "onboarding_order_limit":
        return redirectSeeOther(`/dashboard/${cafeId}?order=onboarding_limit#orders`);
      case "duplicate_recent":
        return redirectSeeOther(`/dashboard/${cafeId}?order=duplicate_recent`);
      case "cafe_inactive":
        return redirectSeeOther(`/dashboard/${cafeId}?order=cafe_inactive`);
      case "cafe_rejected":
        return html(rejectedView(cafe), 403);
      case "not_found":
        return notFound();
      case "invalid": {
        const [stats, orders, activeDesigns] = await Promise.all([
          loadStats(cafeId),
          loadCafeOrders(cafeId),
          loadActiveDesigns(),
        ]);
        return html(
          dashboardView(
            cafe,
            stats,
            undefined,
            orders,
            { kind: "err", text: "Paramètres de commande invalides." },
            { activeDesigns },
          ),
          400,
        );
      }
      case "ok": {
        // DB-first: the order is persisted; Telegram failure never rolls it back.
        const notify = await sendTelegramOrderAlert(result.order);
        try {
          await db.rpc("mark_order_notified", {
            p_order_id: result.order.id,
            p_success: notify.ok,
            p_error: notify.ok ? null : notify.error,
          });
        } catch {
          // Non-fatal: the order remains visible in /admin as unnotified.
        }
        return redirectSeeOther(`/dashboard/${cafeId}?order=ok`);
      }
    }
  } catch (err) {
    return serverError("dashboard.orders.create", err, brand);
  }
}
