import type { NextRequest } from "next/server";

import { isOwner, loadCafe, loadCafeOrders, loadStats, UUID_RE } from "./data";
import { dashboardView, html, loginView, messageView, serverError, type Cafe } from "./views";

const notFound = () => html(messageView("Café introuvable", "Vérifiez le lien."), 404);

function parseOrderNotice(code: string | null): { kind: "ok" | "err"; text: string } | undefined {
  switch (code) {
    case "ok":
      return { kind: "ok", text: "Demande envoyée ! Notre équipe prépare votre paquet." };
    case "too_many_pending":
      return {
        kind: "err",
        text: "Vous avez déjà 2 commandes en attente. Attendez leur prise en charge avant d'en créer une nouvelle.",
      };
    case "duplicate_recent":
      return {
        kind: "err",
        text: "Une commande identique vient déjà d'être envoyée. Patientez une minute.",
      };
    case "cafe_inactive":
      return { kind: "err", text: "Votre programme de fidélité est actuellement désactivé." };
    default:
      return undefined;
  }
}

/**
 * GET /dashboard/<cafeId>
 * Without a valid owner session: the PIN form (401).
 * With one: stats, today's PIN, settings, and pack order history (200).
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/dashboard/[cafeId]">) {
  const { cafeId } = await params;
  if (!UUID_RE.test(cafeId)) return notFound();

  // Kept outside the try so a later failure can still show café branding.
  let brand: Cafe | null = null;
  try {
    const cafe = await loadCafe(cafeId);
    if (!cafe) return notFound();
    brand = cafe;

    // Nothing but the café's public branding is shown before login.
    if (!isOwner(request, cafeId)) return html(loginView(cafe), 401);

    const [stats, orders] = await Promise.all([loadStats(cafeId), loadCafeOrders(cafeId)]);
    // Confirmation after a successful settings save or order submit (PRG).
    const saved = request.nextUrl.searchParams.get("saved") === "1";
    const orderNotice = parseOrderNotice(request.nextUrl.searchParams.get("order"));
    return html(
      dashboardView(
        cafe,
        stats,
        saved ? { kind: "ok", text: "Réglages enregistrés." } : undefined,
        orders,
        orderNotice,
      ),
      200,
    );
  } catch (err) {
    return serverError("dashboard.get", err, brand);
  }
}
