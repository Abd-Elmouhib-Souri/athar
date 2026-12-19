import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin, UUID_RE } from "../../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../../views";

type RevokeResult =
  | { status: "ok"; deleted: number; kept_used: number }
  | { status: "not_found" };

/**
 * POST /admin/batches/[batchId]/revoke
 * Deletes ONLY unused tokens (used_at IS NULL) for this batch_id via SQL RPC;
 * already-scanned tokens are never touched.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/admin/batches/[batchId]/revoke">,
) {
  const { batchId } = await params;
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }
  if (!isAdmin(request)) {
    return adminHtml(adminLoginView(), 401);
  }
  if (!UUID_RE.test(batchId)) {
    return adminHtml(adminMessageView("Introuvable", "Identifiant de lot invalide."), 404);
  }

  try {
    const { data, error } = await getSupabaseAdmin().rpc("admin_revoke_batch", {
      p_batch_id: batchId,
    });
    if (error) throw error;

    const result = data as RevokeResult;
    if (result.status === "not_found") {
      return adminHtml(adminMessageView("Introuvable", "Lot QR introuvable."), 404);
    }
    return redirectSeeOther(`/admin?notice=batch_revoked&deleted=${result.deleted}`);
  } catch (err) {
    return adminServerError("admin.batches.revoke", err);
  }
}
