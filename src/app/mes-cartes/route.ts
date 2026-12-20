import type { NextRequest } from "next/server";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html, readSignedPhone, serverError } from "../s/[token]/shared";
import { walletCardsView, walletEmptyView, type CustomerCard } from "./views";

/**
 * GET /mes-cartes
 * Multi-café customer wallet (zero client JS). Authenticates exclusively via
 * the existing HMAC-signed athar_tel cookie set during /s/[token] scans.
 */
export async function GET(request: NextRequest) {
  const phone = readSignedPhone(request);
  if (!phone) {
    return html(walletEmptyView(), 200);
  }

  try {
    const { data, error } = await getSupabaseAdmin().rpc("get_customer_cards", {
      p_telephone: phone,
    });
    if (error) throw error;

    const cards = Array.isArray(data) ? (data as CustomerCard[]) : [];
    if (cards.length === 0) {
      return html(walletEmptyView(), 200);
    }

    // "+216 •• ••• 456": recognisable without echoing the full number.
    const maskedPhone = `+216 •• ••• ${phone.slice(-3)}`;
    return html(walletCardsView(maskedPhone, cards), 200);
  } catch (err) {
    return serverError("mes-cartes.get", err, null);
  }
}
