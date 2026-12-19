import type { NextRequest } from "next/server";

import { ADMIN_COOKIE, adminCookieOptions } from "@/lib/admin-auth";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";

import { adminHtml } from "../shared";
import { adminMessageView } from "../views";

/** POST /admin/logout — clears athar_admin cookie and redirects to /admin. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return adminHtml(adminMessageView("Refusé", "Origine invalide."), 403);
  }

  const res = redirectSeeOther("/admin");
  res.cookies.set(ADMIN_COOKIE, "", adminCookieOptions(0));
  return res;
}
