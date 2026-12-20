import { randomBytes } from "node:crypto";

import type { NextRequest } from "next/server";

import { isAdminConfigured } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { adminHtml, adminServerError, isAdmin } from "../../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../../views";

type RotateResult = {
  status: "ok" | "invalid" | "already_exists";
  code?: string;
};

/**
 * POST /admin/invite/rotate
 * Generates a fresh 24-char URL-safe CSPRNG invite code, invalidates all
 * previous codes atomically in PostgreSQL, and redirects back to /admin.
 */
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
    const db = getSupabaseAdmin();
    // 18 CSPRNG bytes -> 24 URL-safe base64url chars (144 bits of entropy).
    const newCode = randomBytes(18).toString("base64url");
    const { data, error } = await db.rpc("admin_rotate_invite", {
      p_new_code: newCode,
    });
    if (error) throw error;

    const result = data as RotateResult;
    if (!result || result.status !== "ok") {
      return adminHtml(
        adminMessageView("Rotation impossible", "Impossible de régénérer le QR d'invitation."),
        500,
      );
    }

    return redirectSeeOther("/admin?notice=invite_rotated");
  } catch (err) {
    return adminServerError("admin.invite.rotate", err);
  }
}
