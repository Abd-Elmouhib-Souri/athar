import type { NextRequest } from "next/server";

import { isSameOrigin } from "@/lib/same-origin";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  html,
  PHONE_COOKIE,
  phoneCookieOptions,
  readSignedPhone,
  serverError,
  TOKEN_RE,
  type CafeInfo,
} from "../shared";
import { confirmDeleteView, deletedView, messageView } from "../views";

type DeleteResult =
  | { status: "ok"; rewards: number; stamps: number; tokens_kept_used: number }
  | { status: "not_found" };

const nothingToDelete = (cafe: CafeInfo | null) =>
  html(messageView(cafe, "Aucune donnée à supprimer", "Ma famma 7atta chay bech yetfassa5."), 404);

// Shown when the phone cookie does not match the customer of this QR.
const notYours = (cafe: CafeInfo | null) =>
  html(
    messageView(
      cafe,
      "Ouvrez ce lien sur le téléphone qui a scanné le QR",
      "7el el lien hedha fel téléphone elli scanna el QR.",
    ),
    403,
  );

/**
 * Identifies whose data may be deleted. Two proofs must agree:
 *  - the customer the server recorded on this token when it granted the
 *    stamp (tokens.used_by, server truth), and
 *  - the phone in the httpOnly cookie of this browser.
 * A forged cookie alone (someone else's number) is therefore not enough,
 * and neither is a token URL opened on another phone.
 */
async function resolve(
  request: NextRequest,
  token: string,
  // Filled as soon as the café is known, so the caller can brand a 500.
  seen: { cafe: CafeInfo | null },
) {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("tokens")
    .select("cafe_id, used_by, cafes(nom, logo_url)")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { kind: "none" as const, cafe: null };

  const row = (Array.isArray(data.cafes) ? data.cafes[0] : data.cafes) as
    | { nom: string; logo_url: string | null }
    | null;
  const cafe: CafeInfo | null = row ? { nom: row.nom, logoUrl: row.logo_url } : null;
  seen.cafe = cafe;
  // Token never granted a stamp, or its customer was already deleted.
  if (!data.used_by || !cafe) return { kind: "none" as const, cafe };

  const phone = readSignedPhone(request);
  if (!phone) return { kind: "forbidden" as const, cafe };

  const { data: customer, error: custErr } = await db
    .from("customers")
    .select("id, cafe_id, telephone")
    .eq("id", data.used_by)
    .maybeSingle();
  if (custErr) throw custErr;
  if (!customer) return { kind: "none" as const, cafe };
  if (customer.telephone !== phone || customer.cafe_id !== data.cafe_id) {
    return { kind: "forbidden" as const, cafe };
  }

  return { kind: "ok" as const, cafe, cafeId: data.cafe_id as string, phone };
}

/** Confirm step: shows what will be erased. Writes nothing. */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/s/[token]/supprimer">,
) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return nothingToDelete(null);

  const seen: { cafe: CafeInfo | null } = { cafe: null };
  try {
    const who = await resolve(request, token, seen);
    if (who.kind === "none") return nothingToDelete(who.cafe);
    if (who.kind === "forbidden") return notYours(who.cafe);
    // "+216 •• ••• 456": enough to recognise one's own number.
    const masked = `+216 •• ••• ${who.phone.slice(-3)}`;
    return html(confirmDeleteView(who.cafe, token, masked), 200);
  } catch (err) {
    return serverError("delete.confirm", err, seen.cafe);
  }
}

/** Deletion: erases the customer in one transaction, then drops the cookie. */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/s/[token]/supprimer">,
) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return nothingToDelete(null);

  // A destructive POST is refused when it comes from another site.
  if (!isSameOrigin(request)) {
    return html(messageView(null, "Requête refusée", "Famma mochkla."), 403);
  }

  const seen: { cafe: CafeInfo | null } = { cafe: null };
  try {
    const who = await resolve(request, token, seen);
    if (who.kind === "none") return nothingToDelete(who.cafe);
    if (who.kind === "forbidden") return notYours(who.cafe);

    const { data, error } = await getSupabaseAdmin().rpc("delete_customer", {
      p_cafe: who.cafeId,
      p_telephone: who.phone,
    });
    if (error) throw error;
    const result = data as DeleteResult;
    if (result.status === "not_found") return nothingToDelete(who.cafe);

    // Data erased: forget the phone on this device too (both "/" and legacy "/s").
    const res = html(deletedView(who.cafe), 200);
    res.cookies.set(PHONE_COOKIE, "", phoneCookieOptions(0));
    const secureAttr = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.headers.append(
      "Set-Cookie",
      `${PHONE_COOKIE}=; Path=/s; Max-Age=0; HttpOnly; SameSite=Lax${secureAttr}`,
    );
    return res;
  } catch (err) {
    return serverError("delete.post", err, seen.cafe);
  }
}
