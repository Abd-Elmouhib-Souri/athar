import type { NextRequest } from "next/server";

import { OWNER_SECRET_ERROR } from "@/lib/owner-secret";

import {
  isOwner,
  loadActiveDesigns,
  loadCafe,
  loadCafeOrders,
  loadStats,
  UUID_RE,
} from "./data";
import {
  dashboardView,
  html,
  loginView,
  messageView,
  rejectedView,
  serverError,
  type Cafe,
} from "./views";

const notFound = () => html(messageView("Café introuvable", "Vérifiez le lien."), 404);

function parseSettingsError(code: string | null): string | undefined {
  switch (code) {
    case "nom":
      return "Le nom doit faire 1 à 80 caractères.";
    case "logo":
      return "Le lien du logo doit commencer par https://";
    case "recompense":
      return "La récompense doit faire 1 à 120 caractères.";
    case "seuil":
      return "Le nombre de tampons doit être entre 1 et 50.";
    case "telephone":
      return "Numéro WhatsApp invalide (attendu : 8 chiffres tunisiens, ex. 22 123 456).";
    case "invalid":
      return "Réglages invalides.";
    default:
      return undefined;
  }
}

function parseSecretError(code: string | null): string | undefined {
  switch (code) {
    case "format":
      return OWNER_SECRET_ERROR;
    case "mismatch":
      return "La confirmation ne correspond pas au nouveau code ou mot de passe.";
    case "wrong":
      return "Le code PIN ou mot de passe actuel est incorrect.";
    case "locked":
      return "Trop d'essais incorrects. Réessayez dans 15 minutes.";
    default:
      return undefined;
  }
}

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
    case "onboarding_limit":
      return {
        kind: "err",
        text: "Votre première demande de paquet est déjà transmise et attend la validation d'Athar.",
      };
    default:
      return undefined;
  }
}

/**
 * GET /dashboard/<cafeId>
 * Without a valid owner session: the PIN form (401).
 * With one: stats, today's PIN, settings (read-only by default, editable on
 * ?edit=settings), visual design picker, and pack order history (200).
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

    if (cafe.onboarding_status === "rejected") {
      return html(rejectedView(cafe), 403);
    }

    // Nothing but the café's public branding is shown before login.
    if (!isOwner(request, cafeId)) return html(loginView(cafe), 401);

    const [stats, orders, activeDesigns] = await Promise.all([
      loadStats(cafeId),
      loadCafeOrders(cafeId),
      loadActiveDesigns(),
    ]);

    const paramsQ = request.nextUrl.searchParams;
    const saved = paramsQ.get("saved") === "1";
    const secretSaved = paramsQ.get("secret") === "ok";
    const settingsErr = parseSettingsError(paramsQ.get("error"));
    const secretErr = parseSecretError(paramsQ.get("secret_error"));
    const editSettings =
      paramsQ.get("edit") === "settings" || Boolean(settingsErr) || Boolean(secretErr);

    const settingsNotice = settingsErr
      ? ({ kind: "err", text: settingsErr } as const)
      : saved
        ? ({ kind: "ok", text: "Réglages enregistrés." } as const)
        : secretSaved
          ? ({ kind: "ok", text: "Code PIN / mot de passe mis à jour." } as const)
          : undefined;

    const orderNotice = parseOrderNotice(paramsQ.get("order"));
    const publicBaseUrl =
      process.env.PUBLIC_BASE_URL?.trim() ||
      process.env.APP_BASE_URL?.trim() ||
      process.env.APP_ORIGIN?.trim() ||
      undefined;

    return html(
      dashboardView(cafe, stats, settingsNotice, orders, orderNotice, {
        editSettings,
        activeDesigns,
        publicBaseUrl,
        secretError: secretErr,
      }),
      200,
    );
  } catch (err) {
    return serverError("dashboard.get", err, brand);
  }
}
