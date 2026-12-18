import { type NextRequest } from "next/server";

import { isSameOrigin } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html, serverError, TOKEN_RE, type CafeInfo } from "../shared";
import { messageView, pinView, redeemedView } from "../views";

// Shape returned by the public.redeem_reward() SQL function.
type RedeemResult =
  | {
      status: "ok";
      cafe_nom: string;
      cafe_logo_url: string | null;
      recompense_label: string;
      seuil_tampons: number;
      count: number;
    }
  | { status: "wrong_pin"; remaining: number }
  | { status: "not_eligible"; count: number; seuil_tampons: number }
  | { status: "pin_not_set" | "locked" | "not_found" | "cafe_inactive" };

// PINs are short numeric codes; reject anything else before the DB call.
const PIN_RE = /^\d{4,8}$/;

/**
 * Reads the café behind the token, for branding the error pages and
 * re-displaying the café's own reward label on the PIN form.
 */
async function loadCafe(token: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("tokens")
    .select("cafes(nom, logo_url, recompense_label)")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  const row = (Array.isArray(data?.cafes) ? data.cafes[0] : data?.cafes) as
    | { nom: string; logo_url: string | null; recompense_label: string }
    | null
    | undefined;
  if (!row) return null;
  return {
    cafe: { nom: row.nom, logoUrl: row.logo_url } satisfies CafeInfo,
    recompenseLabel: row.recompense_label,
  };
}

/**
 * Reward redemption. The staff member types the café's daily PIN on the
 * customer's phone. All checks (PIN, attempt limit, threshold, single
 * redemption) and the reward insert run in redeem_reward(), one transaction.
 * POST only: a link preview or prefetch can never redeem anything.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/s/[token]/redeem">,
) {
  const { token } = await params;
  const unknown = () =>
    html(messageView(null, "QR code inconnu", "El QR hedha mouch mawjoud."), 404);
  if (!TOKEN_RE.test(token)) return unknown();
  if (!isSameOrigin(request)) {
    return html(messageView(null, "Requête refusée", "Famma mochkla."), 403);
  }

  // Kept outside the try so a later failure can still show café branding.
  let brand: CafeInfo | null = null;
  try {
    const found = await loadCafe(token);
    if (!found) return unknown();
    const { cafe, recompenseLabel } = found;
    brand = cafe;

    // Malformed PIN: refused like a wrong one, without spending an attempt.
    const form = await request.formData();
    const rawPin = form.get("pin");
    const pin = typeof rawPin === "string" ? rawPin.trim() : "";
    if (!PIN_RE.test(pin)) {
      return html(pinView(cafe, token, recompenseLabel, "PIN incorrect."), 403);
    }

    const { data, error } = await getSupabaseAdmin().rpc("redeem_reward", {
      p_token: token,
      p_pin: pin,
    });
    if (error) throw error;
    const result = data as RedeemResult;

    switch (result.status) {
      case "ok":
        // Reward recorded; the counter restarts at 0.
        return html(
          redeemedView(
            { nom: result.cafe_nom, logoUrl: result.cafe_logo_url },
            result.recompense_label,
            result.seuil_tampons,
          ),
          200,
        );
      case "wrong_pin":
        return html(
          pinView(
            cafe,
            token,
            recompenseLabel,
            `PIN incorrect (${result.remaining} essai(s) restant(s)).`,
          ),
          403,
        );
      case "pin_not_set":
        // The café has not set today's PIN: nobody can redeem.
        return html(
          messageView(cafe, "PIN du jour non défini", "Es2el el caissier."),
          403,
        );
      case "locked":
        // Too many wrong PINs today for this customer.
        return html(
          messageView(cafe, "Trop d'essais, réessayez demain", "Barcha mo7awlet, 3awed ghodwa."),
          429,
        );
      case "not_eligible":
        // Below threshold, or this reward was already redeemed (replay).
        return html(
          messageView(
            cafe,
            `Pas de récompense disponible (${result.count}/${result.seuil_tampons})`,
            "Mazelt ma wsaltech lel cadeau.",
          ),
          409,
        );
      case "cafe_inactive":
        return html(
          messageView(cafe, "Programme de fidélité indisponible", "El fidélité msakra tawa."),
          410,
        );
      case "not_found":
        return unknown();
    }
  } catch (err) {
    return serverError("redeem.post", err, brand);
  }
}
