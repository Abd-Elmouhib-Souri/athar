import { randomUUID } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { detectImageMime, type AllowedDesignMime } from "@/lib/image-bytes";
import {
  buildOrderBatchPdf,
  generateUniqueTokens,
  slugifyFilename,
  type PageFormat,
  type PdfLayoutMode,
} from "@/lib/pdf-batch";
import { isSameOrigin } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

type OrderDetail = {
  id: string;
  cafe_id: string;
  cafe_actif: boolean;
  cafe_onboarding_status?: string;
  onboarding_status?: string;
  pack_theme: string;
  pack_format: string;
  quantity: number;
  snapshot_cafe_name: string;
  snapshot_reward: string;
  snapshot_threshold: number;
  design_id: string | null;
  design_title_snapshot: string | null;
  design_storage_path: string | null;
  design_mime_type: string | null;
  status: string;
  batch_id: string | null;
};

type GetOrderResult = { status: "ok"; order: OrderDetail } | { status: "not_found" };
type AttachResult = { status: "ok" | string };

const VALID_LAYOUTS = new Set<PdfLayoutMode>(["front_footer", "duplex"]);
const VALID_FORMATS = new Set<PageFormat>(["A5", "A4", "A3"]);

/**
 * POST /admin/orders/[orderId]/generate
 * Generates a vector QR PDF (front_footer or duplex) in pure Node.js, inserts
 * the unique tokens into public.tokens under a fresh batch_id, attaches it via
 * admin_attach_batch_to_order(), and streams the PDF directly as an attachment.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/orders/[orderId]/generate">,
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
    const form = await request.formData();
    const rawQty = form.get("quantity");
    const qtyStr = typeof rawQty === "string" ? rawQty.trim() : "";
    const quantity = Number(qtyStr);
    if (!/^\d+$/.test(qtyStr) || quantity < 1 || quantity > 500) {
      return adminHtml(
        adminMessageView("Requête invalide", "La quantité doit être comprise entre 1 et 500."),
        400,
      );
    }

    const rawLayout = form.get("layout");
    const layoutStr = typeof rawLayout === "string" ? rawLayout.trim() : "front_footer";
    if (!VALID_LAYOUTS.has(layoutStr as PdfLayoutMode)) {
      return adminHtml(adminMessageView("Requête invalide", "Mise en page invalide."), 400);
    }
    const layout = layoutStr as PdfLayoutMode;

    const db = getSupabaseAdmin();
    const { data: orderData, error: orderErr } = await db.rpc("admin_get_order", {
      p_order_id: orderId,
    });
    if (orderErr) throw orderErr;

    const found = orderData as GetOrderResult;
    if (!found || found.status !== "ok") {
      return adminHtml(adminMessageView("Introuvable", "Commande introuvable."), 404);
    }

    const order = found.order;
    if (order.batch_id !== null) {
      return adminHtml(
        adminMessageView(
          "Lot déjà généré",
          "Un lot QR est déjà rattaché à cette commande (génération idempotente refusée).",
        ),
        409,
      );
    }
    if (order.status !== "pending" && order.status !== "in_progress") {
      return adminHtml(
        adminMessageView(
          "Statut incompatible",
          `Impossible de générer un lot pour une commande au statut ${order.status}.`,
        ),
        409,
      );
    }
    const onboardingStatus =
      order.cafe_onboarding_status ?? order.onboarding_status ?? "approved";
    if (onboardingStatus !== "approved") {
      const msg =
        onboardingStatus === "pending"
          ? "Ce café est encore en attente de validation. Validez et activez d'abord le café dans « Demandes d'inscription en attente » avant de générer le PDF."
          : "La demande d'inscription de ce café a été refusée. Génération PDF impossible.";
      return adminHtml(adminMessageView("Café non validé", msg), 409);
    }
    if (!order.cafe_actif) {
      return adminHtml(
        adminMessageView("Café désactivé", "Ce café est actuellement désactivé."),
        409,
      );
    }

    // Download the linked design image from Storage once (or leave white canvas).
    let designImage: { bytes: Uint8Array; mimeType: AllowedDesignMime } | null = null;
    if (order.design_storage_path) {
      const { data: blob, error: dlErr } = await db.storage
        .from("designs")
        .download(order.design_storage_path);
      if (dlErr || !blob) {
        return adminHtml(
          adminMessageView("Modèle introuvable", "Impossible de télécharger l'image du modèle."),
          500,
        );
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mimeType = detectImageMime(bytes);
      if (!mimeType) {
        return adminHtml(
          adminMessageView("Modèle invalide", "Le fichier du modèle n'est pas un PNG/JPEG valide."),
          500,
        );
      }
      designImage = { bytes, mimeType };
    }

    const baseUrl = (
      process.env.PUBLIC_BASE_URL?.trim() ||
      process.env.APP_BASE_URL?.trim() ||
      process.env.APP_ORIGIN?.trim() ||
      "https://athar.tn"
    ).replace(/\/+$/, "");

    const format: PageFormat = VALID_FORMATS.has(order.pack_format as PageFormat)
      ? (order.pack_format as PageFormat)
      : "A4";

    // Build PDF BEFORE inserting tokens so rendering failures leave zero orphans.
    // On a rare primary-key collision (23505), regenerate tokens + PDF and retry.
    let pdfBytes: Uint8Array | null = null;
    let batchId = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      batchId = randomUUID();
      const tokens = generateUniqueTokens(quantity);
      const rendered = await buildOrderBatchPdf({
        tokens,
        baseUrl,
        format,
        layout,
        cafeName: order.snapshot_cafe_name,
        rewardLabel: order.snapshot_reward,
        threshold: order.snapshot_threshold,
        designImage,
      });

      const rows = tokens.map((token) => ({
        token,
        cafe_id: order.cafe_id,
        batch_id: batchId,
      }));
      const { error: insertErr } = await db.from("tokens").insert(rows);
      if (insertErr) {
        if (insertErr.code === "23505") continue;
        throw insertErr;
      }

      pdfBytes = rendered;
      break;
    }

    if (!pdfBytes) {
      return adminHtml(
        adminMessageView("Collision de tokens", "Impossible de générer un lot sans collision."),
        500,
      );
    }

    // Attach batch_id to the order (enforces cross-tenant & idempotence in SQL).
    const { data: attachData, error: attachErr } = await db.rpc("admin_attach_batch_to_order", {
      p_order_id: orderId,
      p_batch_id: batchId,
    });
    const attach = attachData as AttachResult | null;
    if (attachErr || !attach || attach.status !== "ok") {
      // Roll back freshly inserted unused tokens so zero orphans remain.
      try {
        await db.rpc("admin_revoke_batch", { p_batch_id: batchId });
      } catch {
        // Best-effort rollback on attach failure.
      }
      if (attachErr) throw attachErr;
      return adminHtml(
        adminMessageView(
          "Liaison refusée",
          `Le lot n'a pas pu être lié à la commande (${attach?.status ?? "error"}).`,
        ),
        409,
      );
    }

    const filename = `athar-${slugifyFilename(order.snapshot_cafe_name)}-${quantity}qr-${layout}.pdf`;
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return adminServerError("admin.orders.generate", err);
  }
}
