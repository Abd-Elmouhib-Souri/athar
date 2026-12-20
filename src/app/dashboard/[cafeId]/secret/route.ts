import type { NextRequest } from "next/server";

import { isValidOwnerSecret } from "@/lib/owner-secret";
import { redirectSeeOther } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { isOwner, loadCafe, sameOrigin, UUID_RE } from "../data";
import { html, loginView, messageView, rejectedView, serverError, type Cafe } from "../views";

type UpdateSecretResult =
  | { status: "ok" }
  | { status: "wrong_secret"; remaining: number }
  | { status: "locked"; until: string }
  | { status: "not_set" | "not_found" | "cafe_rejected" }
  | { status: "invalid"; field?: string };

/**
 * POST /dashboard/<cafeId>/secret
 * Allows an authenticated café owner to switch between a 6-digit PIN and an
 * 8-64 character password (or rotate either) after verifying their current secret.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/dashboard/[cafeId]/secret">,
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

    const currentSecret = text("current_secret");
    const newSecret = text("new_secret");
    const confirmSecret = text("confirm_secret");

    const backErr = (code: string) =>
      redirectSeeOther(
        `/dashboard/${cafeId}?edit=settings&secret_error=${encodeURIComponent(code)}#settings`,
      );

    if (!currentSecret) return backErr("wrong");
    if (!isValidOwnerSecret(newSecret)) return backErr("format");
    if (newSecret !== confirmSecret) return backErr("mismatch");

    const { data, error } = await getSupabaseAdmin().rpc("update_owner_secret", {
      p_cafe_id: cafeId,
      p_current_secret: currentSecret,
      p_new_secret: newSecret,
    });
    if (error) throw error;

    const result = data as UpdateSecretResult;
    switch (result.status) {
      case "ok":
        return redirectSeeOther(`/dashboard/${cafeId}?secret=ok#settings`);
      case "wrong_secret":
        return backErr("wrong");
      case "locked":
        return backErr("locked");
      case "invalid":
        return backErr("format");
      case "cafe_rejected":
        return html(rejectedView(cafe), 403);
      case "not_found":
        return notFound();
      case "not_set":
        return backErr("wrong");
    }
  } catch (err) {
    return serverError("dashboard.secret", err, brand);
  }
}
