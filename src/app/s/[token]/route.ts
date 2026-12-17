import { NextResponse, type NextRequest } from "next/server";

import { normalizeTunisianPhone } from "@/lib/phone";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { formView, messageView, successView } from "./views";

// No segment config needed: with cacheComponents a handler that reads the
// request (params, cookies) always runs per request, never prerendered.

// Cookie that remembers the phone so returning customers never retype it.
// The server stays the source of truth: the value is re-validated and looked
// up in the DB on every scan.
const PHONE_COOKIE = "athar_tel";
const ONE_YEAR_S = 60 * 60 * 24 * 365;

// QR tokens are short URL-safe strings; anything else is rejected before
// touching the database.
const TOKEN_RE = /^[A-Za-z0-9_-]{4,64}$/;

type CafeInfo = { nom: string; logoUrl: string | null };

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

// Builds an HTML response with headers suited to a one-shot scan page.
function html(body: string, status: number): NextResponse {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Personal result page: no shared or browser cache.
      "Cache-Control": "no-store",
      // The token is in the URL: never leak it to third parties (logo host).
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Standard responses reused by GET and POST.
const notFound = () =>
  html(messageView(null, "QR code inconnu", "El QR hedha mouch mawjoud."), 404);
const alreadyUsed = (cafe: CafeInfo | null) =>
  html(messageView(cafe, "QR code déjà utilisé", "El QR hedha ste3meltou deja."), 409);
const cafeInactive = (cafe: CafeInfo | null) =>
  html(messageView(cafe, "Programme de fidélité indisponible", "El fidélité msakra tawa."), 410);
const serverError = () =>
  html(messageView(null, "Erreur, réessayez", "Famma mochkla, 3awed jarreb."), 500);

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
        ),
        429,
      );
      rememberPhone(res, phone);
      return res;
    }
    case "consent_required":
      // Known phone (cookie) but first visit at this café: ask for consent.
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

// Stores the normalised phone in an httpOnly cookie (not readable by JS).
function rememberPhone(res: NextResponse, phone: string) {
  res.cookies.set(PHONE_COOKIE, phone, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/s",
    maxAge: ONE_YEAR_S,
  });
}

/**
 * QR scan. Used token -> 409. Known phone in cookie -> stamp right away.
 * Otherwise -> phone form (nothing is written until the form is submitted).
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/s/[token]">) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return notFound();

  try {
    const found = await loadToken(token);
    if (!found) return notFound();
    // Single-use: any re-scan of a granted token is refused with 409.
    if (found.usedAt !== null) return alreadyUsed(found.cafe);
    if (!found.actif) return cafeInactive(found.cafe);

    // Returning customer: the cookie holds the phone, re-validated here.
    const phone = normalizeTunisianPhone(request.cookies.get(PHONE_COOKIE)?.value);
    if (!phone) return html(formView(found.cafe, token), 200);

    // No consent flag on GET: an existing customer already gave it;
    // a new one is sent to the form by the "consent_required" status.
    return respond(await grant(token, phone, false), token, phone, found.cafe);
  } catch (err) {
    console.error("scan GET failed", err);
    return serverError();
  }
}

/** Phone form submission: phone + explicit consent checkbox. */
export async function POST(request: NextRequest, { params }: RouteContext<"/s/[token]">) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return notFound();

  try {
    const found = await loadToken(token);
    if (!found) return notFound();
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
    console.error("scan POST failed", err);
    return serverError();
  }
}
