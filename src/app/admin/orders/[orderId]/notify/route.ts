import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { sendTelegramOrderAlert, type TelegramOrderPayload } from "@/lib/notify";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

type GetOrderResult =
  | { status: "ok"; order: TelegramOrderPayload }
  | { status: "not_found" };

/** POST /admin/orders/[orderId]/notify — retries Telegram alert delivery for an order. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/orders/[orderId]/notify">,
) {
  const { orderId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(orderId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de commande invalide."), 404);
  }

  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("admin_get_order", { p_order_id: orderId });
    if (error) throw error;

    const found = data as GetOrderResult;
    if (found.status !== "ok") {
      return adminHtml(adminMessageView("Introuvable", "Commande introuvable."), 404);
    }

    const notify = await sendTelegramOrderAlert(found.order);
    await db.rpc("mark_order_notified", {
      p_order_id: orderId,
      p_success: notify.ok,
      p_error: notify.ok ? null : notify.error,
    });

    return redirectSeeOther(
      notify.ok ? "/admin?notice=order_notified" : "/admin?notice=order_notify_failed",
    );
  } catch (err) {
    return adminServerError("admin.orders.notify", err);
  }
}
