import type { NextRequest } from "next/server";

import { createSession, SESSION_COOKIE, SESSION_TTL_S } from "@/lib/dashboard-session";
import { isLoginCandidateSecret } from "@/lib/owner-secret";
import { redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { cookieOptions, loadCafe, sameOrigin, UUID_RE } from "../data";
import { html, loginView, messageView, rejectedView, serverError, type Cafe } from "../views";

type VerifyResult =
  | { status: "ok" }
  | { status: "wrong_pin"; remaining: number }
  | { status: "locked"; until: string }
  | { status: "not_set" | "not_found" };

/**
 * POST /dashboard/<cafeId>/login — owner PIN check.
 * The PIN is compared in SQL against a bcrypt hash, with a lockout after
 * 5 wrong attempts (verify_owner_pin). Success sets a signed session cookie.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/dashboard/[cafeId]/login">,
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
    if (cafe.onboarding_status === "rejected") return html(rejectedView(cafe), 403);

    const form = await request.formData();
    const raw = form.get("pin");
    const pin = typeof raw === "string" ? raw.trim() : "";
    // Malformed input is refused without spending an attempt.
    if (!isLoginCandidateSecret(pin)) {
      return html(loginView(cafe, "Code ou mot de passe incorrect."), 403);
    }

    const { data, error } = await getSupabaseAdmin().rpc("verify_owner_pin", {
      p_cafe: cafeId,
      p_pin: pin,
    });
    if (error) throw error;
    const result = data as VerifyResult;

    switch (result.status) {
      case "ok": {
        // POST-redirect-GET to the dashboard with the session cookie.
        const res = redirectSeeOther(`/dashboard/${cafeId}`);
        res.cookies.set(SESSION_COOKIE, createSession(cafeId), cookieOptions(cafeId, SESSION_TTL_S));
        return res;
      }
      case "wrong_pin":
        return html(
          loginView(
            cafe,
            `Code ou mot de passe incorrect (${result.remaining} essai(s) restant(s)).`,
          ),
          403,
        );
      case "locked":
        return html(loginView(cafe, "Trop d'essais. Réessayez dans 15 minutes."), 429);
      case "not_set":
        // No owner PIN yet: the operator must set one (set_owner_pin).
        return html(loginView(cafe, "Code propriétaire non configuré."), 403);
      case "not_found":
        return notFound();
    }
  } catch (err) {
    return serverError("dashboard.login", err, brand);
  }
}
