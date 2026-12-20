import { NextResponse, type NextRequest } from "next/server";

import { normalizeTunisianPhone } from "@/lib/phone";
import { isSameOrigin } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  html,
  readSignedPhone,
  serverError,
  TOKEN_RE,
  writeSignedPhone,
  type CafeInfo,
} from "./shared";
import { alreadyUsedCardView, formView, messageView, successView } from "./views";

// No segment config needed: with cacheComponents a handler that reads the
// request (params, cookies) always runs per request, never prerendered.

const ONE_YEAR_S = 60 * 60 * 24 * 365;

// Shape returned by the public.scan_token() SQL function.
type ScanResult =
  | {
      status: "ok";
      cafe_nom: string;
      cafe_logo_url: string | null;
      recompense_label: string;
      seuil_tampons: number;
      count: number;
    }
  | { status: "daily_limit"; cafe_nom: string; cafe_logo_url: string | null }
  | {
      status:
        | "not_found"
        | "already_used"
        | "cafe_inactive"
        | "consent_required"
        | "invalid_phone";
    };

// Shape returned by the public.token_rescan_state() SQL function.
type RescanResult =
  | {
      status: "same_customer";
      cafe_nom: string;
      cafe_logo_url: string | null;
      recompense_label: string;
      seuil_tampons: number;
      count: number;
    }
  | { status: "other" };

// Standard responses reused by GET and POST.
const notFound = () =>
  html(messageView(null, "QR code inconnu", "El QR hedha mouch mawjoud."), 404);
const alreadyUsed = (cafe: CafeInfo | null) =>
  html(messageView(cafe, "QR code déjà utilisé", "El QR hedha ste3meltou deja."), 409);
const cafeInactive = (cafe: CafeInfo | null) =>
  html(messageView(cafe, "Programme de fidélité indisponible", "El fidélité msakra tawa."), 410);

/**
 * Reads the token and its café without modifying anything. Used to answer
 * 404/409 immediately and to brand the phone form with the café name/logo.
 */
async function loadToken(token: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("tokens")
    .select("token, used_at, cafes(nom, logo_url, actif)")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  // Many-to-one embed: supabase-js types it loosely, normalise to one row.
  const cafeRow = (Array.isArray(data.cafes) ? data.cafes[0] : data.cafes) as
    | { nom: string; logo_url: string | null; actif: boolean }
    | null;
  if (!cafeRow) return null;

  return {
    usedAt: data.used_at as string | null,
    actif: cafeRow.actif,
    cafe: { nom: cafeRow.nom, logoUrl: cafeRow.logo_url } satisfies CafeInfo,
  };
}

/**
 * Grants the stamp. All checks and writes (token burn, customer upsert,
 * daily limit, stamp insert) happen inside the scan_token() SQL function,
 * i.e. in a single database transaction.
 */
async function grant(token: string, phone: string, consent: boolean): Promise<ScanResult> {
  const { data, error } = await getSupabaseAdmin().rpc("scan_token", {
    p_token: token,
    p_telephone: phone,
    p_consent: consent,
  });
  if (error) throw error;
  return data as ScanResult;
}

/**
 * Checks whether an already-used token belongs to the customer authenticated
 * by the signed phone cookie, and returns their current progress if so.
 */
async function loadRescanState(token: string, phone: string): Promise<RescanResult> {
  const { data, error } = await getSupabaseAdmin().rpc("token_rescan_state", {
    p_token: token,
    p_telephone: phone,
  });
  if (error) throw error;
  return data as RescanResult;
}

/** Turns a scan_token() result into the HTTP response. */
function respond(
  result: ScanResult,
  token: string,
  phone: string,
  cafe: CafeInfo,
): NextResponse {
  switch (result.status) {
    case "ok": {
      const res = html(
        successView(
          { nom: result.cafe_nom, logoUrl: result.cafe_logo_url },
          token,
          result.count,
          result.seuil_tampons,
          result.recompense_label,
        ),
        200,
      );
      rememberPhone(res, phone);
      return res;
    }
    case "daily_limit": {
      // One stamp per customer, per café, per day. The token is left unused.
      const res = html(
        messageView(
          { nom: result.cafe_nom, logoUrl: result.cafe_logo_url },
          "Déjà un tampon aujourd'hui",
          "5dhit tampon lyoum, nestannewk ghodwa !",
          { showWalletLink: true },
        ),
        429,
      );
      rememberPhone(res, phone);
      return res;
    }
    case "consent_required":
      // Known phone (signed cookie) but first visit at this café: ask for consent.
      return html(formView(cafe, token, { phone }), 200);
    case "invalid_phone":
      return html(formView(cafe, token, { error: "Numéro invalide." }), 400);
    case "already_used":
      // Lost a race against a concurrent scan of the same QR.
      return alreadyUsed(cafe);
    case "cafe_inactive":
      return cafeInactive(cafe);
    case "not_found":
      return notFound();
  }
}

// Stores the normalised phone in an httpOnly HMAC-signed cookie.
function rememberPhone(res: NextResponse, phone: string) {
  writeSignedPhone(res, phone, ONE_YEAR_S);
}

/**
 * QR scan. Used token -> 409 (with current card/reward shown if re-scanned by
 * the same verified customer). Valid signed cookie -> stamp right away.
 * Otherwise -> phone form (nothing is written until the form is submitted).
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/s/[token]">) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return notFound();

  // Kept outside the try so a later failure can still show café branding.
  let cafe: CafeInfo | null = null;
  try {
    const found = await loadToken(token);
    if (!found) return notFound();
    cafe = found.cafe;

    // Returning customer: the cookie must carry a valid server HMAC signature.
    const phone = readSignedPhone(request);

    // Single-use invariant: any re-scan of a granted token returns HTTP 409
    // and never grants a stamp. If the same verified customer re-scans their
    // own QR, show their live card (and reward PIN form if eligible).
    if (found.usedAt !== null) {
      if (found.actif && phone) {
        const rescan = await loadRescanState(token, phone);
        if (rescan.status === "same_customer") {
          return html(
            alreadyUsedCardView(
              { nom: rescan.cafe_nom, logoUrl: rescan.cafe_logo_url },
              token,
              rescan.count,
              rescan.seuil_tampons,
              rescan.recompense_label,
            ),
            409,
          );
        }
      }
      return alreadyUsed(found.cafe);
    }

    if (!found.actif) return cafeInactive(found.cafe);
    if (!phone) return html(formView(found.cafe, token), 200);

    // No consent flag on GET: an existing customer already gave it;
    // a new one is sent to the form by the "consent_required" status.
    return respond(await grant(token, phone, false), token, phone, found.cafe);
  } catch (err) {
    return serverError("scan.get", err, cafe);
  }
}

/** Phone form submission: phone + explicit consent checkbox. */
export async function POST(request: NextRequest, { params }: RouteContext<"/s/[token]">) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return notFound();

  if (!isSameOrigin(request)) {
    return html(messageView(null, "Requête refusée", "Famma mochkla."), 403);
  }

  let cafe: CafeInfo | null = null;
  try {
    const found = await loadToken(token);
    if (!found) return notFound();
    cafe = found.cafe;
    if (found.usedAt !== null) return alreadyUsed(found.cafe);
    if (!found.actif) return cafeInactive(found.cafe);

    const form = await request.formData();
    const rawPhone = form.get("telephone");
    const phone = normalizeTunisianPhone(typeof rawPhone === "string" ? rawPhone : null);
    if (!phone) {
      return html(formView(found.cafe, token, { error: "Numéro invalide." }), 400);
    }

    // The checkbox must be ticked explicitly; the DB refuses new customers
    // without it.
    const consent = form.get("consentement") === "1";
    const result = await grant(token, phone, consent);
    if (result.status === "consent_required") {
      return html(
        formView(found.cafe, token, {
          phone,
          error: "Cochez la case pour continuer.",
        }),
        400,
      );
    }
    return respond(result, token, phone, found.cafe);
  } catch (err) {
    return serverError("scan.post", err, cafe);
  }
}
