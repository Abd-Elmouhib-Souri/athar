import type { NextRequest } from "next/server";

import {
  ADMIN_COOKIE,
  ADMIN_SESSION_TTL_S,
  adminCookieOptions,
  createAdminSession,
  isAdminConfigured,
  verifyAdminPassword,
} from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";

import { adminHtml, adminServerError } from "../shared";
import { adminLoginView, adminMessageView, adminUnavailableView } from "../views";

/**
 * POST /admin/login
 * Verifies Origin (CSRF), enforces fail-closed 503 when ADMIN_PASSWORD is
 * missing or < 16 chars, checks password in constant time, and sets a signed
 * HttpOnly athar_admin cookie on success (303 -> /admin).
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }
  if (!isAdminConfigured()) {
    return adminHtml(adminUnavailableView(), 503);
  }

  try {
    const form = await request.formData();
    const raw = form.get("password");
    const password = typeof raw === "string" ? raw : "";

    if (!verifyAdminPassword(password)) {
      return adminHtml(adminLoginView("Mot de passe incorrect."), 403);
    }

    const res = redirectSeeOther("/admin");
    res.cookies.set(
      ADMIN_COOKIE,
      createAdminSession(),
      adminCookieOptions(ADMIN_SESSION_TTL_S),
    );
    return res;
  } catch (err) {
    return adminServerError("admin.login", err);
  }
}
