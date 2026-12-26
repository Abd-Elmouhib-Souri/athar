import { NextResponse, type NextRequest } from "next/server";

import {
  sendTelegramCustomBundleAlert,
  type TelegramCustomBundlePayload,
} from "@/lib/notify";
import { normalizeTunisianPhone } from "@/lib/phone";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import {
  DEFAULT_CUSTOM_PACK_SIZE,
  getCustomBundleTierBySize,
  getShopWhatsAppDigits,
  VALID_BUNDLE_FORMATS,
  VALID_GOVERNORATES,
} from "@/lib/shop";
import {
  createShopCsrfToken,
  SHOP_CSRF_COOKIE,
  SHOP_CSRF_TTL_S,
  shopCsrfCookieOptions,
  verifyShopCsrfToken,
} from "@/lib/shop-csrf";
import { checkShopOrderRateLimit } from "@/lib/shop-rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { html, serverError } from "../../s/[token]/shared";
import {
  shopCustomBundleView,
  shopMessageView,
  type ConfirmedOrderSummary,
  type CustomBundleFormValues,
  type ShopSheet,
} from "../views";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^ATH-[A-Z0-9]{6}$/;
const BUNDLE_CSRF_SCOPE = "custom-bundle";

// Strict CSP exclusively for the custom pack configurator: permits only
// same-origin external scripts (/shop/bundle-builder.js), zero inline JS.
const BUNDLE_BUILDER_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' https: data:",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

function bundleHtml(body: string, status: number): NextResponse {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": BUNDLE_BUILDER_CSP,
    },
  });
}

type BundleSummaryResult =
  | { status: "ok"; summary: ConfirmedOrderSummary }
  | { status: "not_found" };

type CreateBundleResult =
  | { status: "ok"; bundle: TelegramCustomBundlePayload }
  | { status: "product_unavailable"; image_id?: string; product_id?: string }
  | { status: "invalid"; field?: string };

async function loadActiveSheets(): Promise<ShopSheet[]> {
  const { data, error } = await getSupabaseAdmin().rpc("list_active_shop_sheets");
  if (error) throw error;
  return Array.isArray(data) ? (data as ShopSheet[]) : [];
}

/**
 * GET /boutique/pack-sur-mesure
 * Renders the 3-step "Build Your Own Pack" sheet-by-sheet configurator
 * (5 / 10 / 15 sheets) with strict script-src 'self', bound HMAC CSRF token,
 * honeypot, and PRG confirmation breakdown.
 */
export async function GET(request: NextRequest) {
  try {
    const sheets = await loadActiveSheets();
    const ordered = request.nextUrl.searchParams.get("ordered") === "1";
    const rawRef = request.nextUrl.searchParams.get("ref")?.trim() ?? "";
    const confirmedRef = ordered && REF_RE.test(rawRef) ? rawRef : undefined;

    let confirmedSummary: ConfirmedOrderSummary | undefined;
    if (confirmedRef) {
      const { data: sumData } = await getSupabaseAdmin().rpc("get_shop_custom_bundle_summary", {
        p_reference: confirmedRef,
      });
      const sumRes = sumData as BundleSummaryResult | null;
      if (sumRes?.status === "ok") {
        confirmedSummary = sumRes.summary;
      }
    }

    const csrfToken = createShopCsrfToken(BUNDLE_CSRF_SCOPE);
    const res = bundleHtml(
      shopCustomBundleView({
        sheets,
        csrfToken,
        confirmedRef,
        confirmedSummary,
        whatsappDigits: getShopWhatsAppDigits(),
      }),
      200,
    );
    res.cookies.set(SHOP_CSRF_COOKIE, csrfToken, shopCsrfCookieOptions(SHOP_CSRF_TTL_S));
    return res;
  } catch (err) {
    return serverError("boutique.bundle.get", err, null);
  }
}

function renderBundleError(
  sheets: ShopSheet[],
  values: CustomBundleFormValues,
  error: string,
) {
  const freshCsrf = createShopCsrfToken(BUNDLE_CSRF_SCOPE);
  const res = bundleHtml(
    shopCustomBundleView({
      sheets,
      csrfToken: freshCsrf,
      values,
      error,
      whatsappDigits: getShopWhatsAppDigits(),
    }),
    400,
  );
  res.cookies.set(SHOP_CSRF_COOKIE, freshCsrf, shopCsrfCookieOptions(SHOP_CSRF_TTL_S));
  return res;
}

/**
 * POST /boutique/pack-sur-mesure
 * Validates origin, honeypot, rate-limit, double-submit CSRF, pack tier
 * (5 / 10 / 15 sheets exact), computes tier pricing & shipping server-side via
 * create_shop_custom_bundle_order(), sends Telegram alert, and redirects 303.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return html(shopMessageView("Requête refusée", "Origine invalide."), 403);
  }

  try {
    const form = await request.formData();
    const text = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v.trim() : "";
    };

    if (text("website").length > 0) {
      return html(
        shopMessageView("Requête refusée", "Votre commande n'a pas pu être validée."),
        403,
      );
    }

    const rate = checkShopOrderRateLimit(request);
    if (!rate.allowed) {
      const res = html(
        shopMessageView(
          "Trop de tentatives",
          "Veuillez patienter quelques minutes avant de passer une nouvelle commande.",
        ),
        429,
      );
      res.headers.set("Retry-After", String(rate.retryAfterSec));
      return res;
    }

    const formCsrf = text("csrf_token");
    const cookieCsrf = request.cookies.get(SHOP_CSRF_COOKIE)?.value;
    if (!verifyShopCsrfToken(formCsrf, cookieCsrf, BUNDLE_CSRF_SCOPE)) {
      return html(
        shopMessageView(
          "Session expirée",
          "La page a expiré ou n'est pas valide. Rechargez le compositeur de pack et réessayez.",
        ),
        403,
      );
    }

    const sheets = await loadActiveSheets();

    const bundleFormat = text("format") || text("bundle_format") || "A4";
    const packSizeRaw = text("pack_size") || String(DEFAULT_CUSTOM_PACK_SIZE);
    const packSize = /^\d+$/.test(packSizeRaw) ? Number(packSizeRaw) : -1;
    const tier = getCustomBundleTierBySize(packSize);

    const customerName = text("customer_name");
    const rawPhone = text("customer_phone");
    const governorate = text("governorate");
    const address = text("address");
    const notes = text("notes");
    const includePencils = form.get("include_pencils") === "1";

    const quantities: Record<string, number> = {};
    const selectedItems: { image_id?: string; product_id?: string; quantity: number }[] = [];
    let totalCount = 0;
    let badQty = false;

    for (const [key, val] of form.entries()) {
      if (typeof val !== "string") continue;
      let isSheetField = false;
      let id = "";
      if (key.startsWith("sheet_")) {
        isSheetField = true;
        id = key.slice(6);
      } else if (key.startsWith("qty_")) {
        id = key.slice(4);
      } else {
        continue;
      }

      if (!UUID_RE.test(id)) continue;
      const trimmed = val.trim();
      if (!trimmed || trimmed === "0") continue;
      if (!/^\d+$/.test(trimmed)) {
        badQty = true;
        break;
      }
      const qty = Number(trimmed);
      if (qty < 1 || qty > 15) {
        badQty = true;
        break;
      }

      if (isSheetField) {
        quantities[id] = qty;
        selectedItems.push({ image_id: id, quantity: qty });
      } else {
        quantities[id] = qty;
        selectedItems.push({ product_id: id, quantity: qty });
      }
      totalCount += qty;
    }

    const preserved: CustomBundleFormValues = {
      bundle_format: bundleFormat,
      pack_size: tier ? tier.size : DEFAULT_CUSTOM_PACK_SIZE,
      quantities,
      customer_name: customerName,
      customer_phone: rawPhone,
      governorate,
      address,
      notes,
      include_pencils: includePencils,
    };

    if (!VALID_BUNDLE_FORMATS.has(bundleFormat)) {
      return renderBundleError(sheets, preserved, "Format de papier non disponible : seul le format A4 est proposé.");
    }
    if (!tier) {
      return renderBundleError(
        sheets,
        preserved,
        "Veuillez choisir un palier valide : Pack 5, Pack 10 ou Pack 15 feuilles.",
      );
    }
    if (badQty) {
      return renderBundleError(
        sheets,
        preserved,
        "Les quantités choisies pour les illustrations sont invalides.",
      );
    }
    if (totalCount !== tier.size) {
      const diff = tier.size - totalCount;
      const hint =
        diff > 0
          ? `Ajoutez encore ${diff} ${diff > 1 ? "feuilles" : "feuille"} pour compléter votre ${tier.name} (${tier.size} feuilles).`
          : `Retirez ${Math.abs(diff)} ${Math.abs(diff) > 1 ? "feuilles" : "feuille"} en trop pour correspondre au ${tier.name} (${tier.size} feuilles).`;
      return renderBundleError(sheets, preserved, hint);
    }
    if (customerName.length < 2 || customerName.length > 100) {
      return renderBundleError(
        sheets,
        preserved,
        "Le nom complet doit contenir entre 2 et 100 caractères.",
      );
    }
    const normalizedPhone = normalizeTunisianPhone(rawPhone);
    if (!normalizedPhone) {
      return renderBundleError(
        sheets,
        preserved,
        "Numéro de téléphone tunisien invalide (attendu : 8 chiffres, ex. 22 123 456).",
      );
    }
    if (!VALID_GOVERNORATES.has(governorate)) {
      return renderBundleError(
        sheets,
        preserved,
        "Veuillez sélectionner un gouvernorat tunisien valide.",
      );
    }
    if (address.length < 5 || address.length > 300) {
      return renderBundleError(
        sheets,
        preserved,
        "L'adresse complète doit contenir entre 5 et 300 caractères.",
      );
    }
    if (notes.length > 300) {
      return renderBundleError(
        sheets,
        preserved,
        "Les notes ne doivent pas dépasser 300 caractères.",
      );
    }

    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("create_shop_custom_bundle_order", {
      p_items: selectedItems,
      p_bundle_format: bundleFormat,
      p_customer_name: customerName,
      p_customer_phone: normalizedPhone,
      p_governorate: governorate,
      p_address: address,
      p_notes: notes,
      p_pack_size: tier.size,
      p_include_pencils: includePencils,
    });
    if (error) throw error;

    const result = data as CreateBundleResult;
    if (!result || result.status === "product_unavailable") {
      return renderBundleError(
        sheets,
        preserved,
        "Une des illustrations sélectionnées n'est plus disponible. Vérifiez votre sélection.",
      );
    }
    if (result.status !== "ok") {
      return renderBundleError(
        sheets,
        preserved,
        "Certaines informations du pack sont invalides. Vérifiez votre sélection et le formulaire.",
      );
    }

    try {
      const notify = await sendTelegramCustomBundleAlert(result.bundle);
      if (notify.ok) {
        await db.rpc("mark_shop_custom_bundle_alert_sent", { p_bundle_id: result.bundle.id });
      }
    } catch {
      // Non-fatal: custom bundle is persisted and visible in /admin.
    }

    const res = redirectSeeOther(
      `/boutique/pack-sur-mesure?ordered=1&ref=${encodeURIComponent(result.bundle.reference)}`,
    );
    res.cookies.set(SHOP_CSRF_COOKIE, "", shopCsrfCookieOptions(0));
    return res;
  } catch (err) {
    return serverError("boutique.bundle.post", err, null);
  }
}
