import type { NextRequest } from "next/server";

import { isOwner, loadCafe, loadStats, UUID_RE } from "./data";
import { dashboardView, html, loginView, messageView, serverError, type Cafe } from "./views";

const notFound = () => html(messageView("Café introuvable", "Vérifiez le lien."), 404);

/**
 * GET /dashboard/<cafeId>
 * Without a valid owner session: the PIN form (401).
 * With one: stats, today's PIN and the settings form (200).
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

    const stats = await loadStats(cafeId);
    // Confirmation after a successful settings save (POST-redirect-GET).
    const saved = request.nextUrl.searchParams.get("saved") === "1";
    return html(
      dashboardView(cafe, stats, saved ? { kind: "ok", text: "Réglages enregistrés." } : undefined),
      200,
    );
  } catch (err) {
    return serverError("dashboard.get", err, brand);
  }
}
