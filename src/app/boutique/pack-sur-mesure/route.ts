import type { NextRequest } from "next/server";

import {
  sendTelegramCustomBundleAlert,
  type TelegramCustomBundlePayload,
} from "@/lib/notify";
import { normalizeTunisianPhone } from "@/lib/phone";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import {
  MAX_BUNDLE_ITEM_QTY,
  MAX_BUNDLE_ITEMS,
  MIN_BUNDLE_ITEMS,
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
  type ShopProduct,
} from "../views";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^ATH-[A-Z0-9]{6}$/;
const BUNDLE_CSRF_SCOPE = "custom-bundle";

type BundleSummaryResult =
  | { status: "ok"; summary: ConfirmedOrderSummary }
  | { status: "not_found" };

type CreateBundleResult =
  | { status: "ok"; bundle: TelegramCustomBundlePayload }
  | { status: "product_unavailable"; product_id?: string }
  | { status: "invalid"; field?: string };

async function loadActiveProducts(): Promise<ShopProduct[]> {
  const { data, error } = await getSupabaseAdmin().rpc("list_active_shop_products", {
    p_category: null,
  });
  if (error) throw error;
  return Array.isArray(data) ? (data as ShopProduct[]) : [];
}

/**
 * GET /boutique/pack-sur-mesure
 * Renders the zero-JS custom bundle composer with active shop items,
 * tiered discount rules, bound HMAC CSRF token, and honeypot.
 */
export async function GET(request: NextRequest) {
  try {
    const products = await loadActiveProducts();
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
    const res = html(
      shopCustomBundleView({
        products,
        csrfToken,
        confirmedRef,
        confirmedSummary,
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
  products: ShopProduct[],
  values: CustomBundleFormValues,
  error: string,
) {
  const freshCsrf = createShopCsrfToken(BUNDLE_CSRF_SCOPE);
  const res = html(
    shopCustomBundleView({ products, csrfToken: freshCsrf, values, error }),
    400,
  );
  res.cookies.set(SHOP_CSRF_COOKIE, freshCsrf, shopCsrfCookieOptions(SHOP_CSRF_TTL_S));
  return res;
}

/**
 * POST /boutique/pack-sur-mesure
 * Validates origin, honeypot, rate-limit, double-submit CSRF, item selection
 * (2..12 total sheets, 0..5 per item), computes tiered discount server-side via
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

    const products = await loadActiveProducts();

    const bundleFormat = text("bundle_format") || "A4";
    const customerName = text("customer_name");
    const rawPhone = text("customer_phone");
    const governorate = text("governorate");
    const address = text("address");
    const notes = text("notes");

    const quantities: Record<string, number> = {};
    const selectedItems: { product_id: string; quantity: number }[] = [];
    let totalCount = 0;
    let badQty = false;

    for (const [key, val] of form.entries()) {
      if (!key.startsWith("qty_") || typeof val !== "string") continue;
      const productId = key.slice(4);
      if (!UUID_RE.test(productId)) continue;
      const trimmed = val.trim();
      if (!trimmed || trimmed === "0") continue;
      if (!/^\d+$/.test(trimmed)) {
        badQty = true;
        break;
      }
      const qty = Number(trimmed);
      if (qty < 1 || qty > MAX_BUNDLE_ITEM_QTY) {
        badQty = true;
        break;
      }
      quantities[productId] = qty;
      selectedItems.push({ product_id: productId, quantity: qty });
      totalCount += qty;
    }

    const preserved: CustomBundleFormValues = {
      bundle_format: bundleFormat,
      quantities,
      customer_name: customerName,
      customer_phone: rawPhone,
      governorate,
      address,
      notes,
    };

    if (!VALID_BUNDLE_FORMATS.has(bundleFormat)) {
      return renderBundleError(products, preserved, "Format de pack invalide (A4, A3 ou A5).");
    }
    if (badQty) {
      return renderBundleError(
        products,
        preserved,
        `Chaque article peut être sélectionné entre 0 et ${MAX_BUNDLE_ITEM_QTY} exemplaires.`,
      );
    }
    if (totalCount < MIN_BUNDLE_ITEMS || totalCount > MAX_BUNDLE_ITEMS) {
      return renderBundleError(
        products,
        preserved,
        `Sélectionnez entre ${MIN_BUNDLE_ITEMS} et ${MAX_BUNDLE_ITEMS} planches au total (actuellement : ${totalCount}).`,
      );
    }
    if (customerName.length < 2 || customerName.length > 100) {
      return renderBundleError(
        products,
        preserved,
        "Le nom complet doit contenir entre 2 et 100 caractères.",
      );
    }
    const normalizedPhone = normalizeTunisianPhone(rawPhone);
    if (!normalizedPhone) {
      return renderBundleError(
        products,
        preserved,
        "Numéro de téléphone tunisien invalide (attendu : 8 chiffres, ex. 22 123 456).",
      );
    }
    if (!VALID_GOVERNORATES.has(governorate)) {
      return renderBundleError(
        products,
        preserved,
        "Veuillez sélectionner un gouvernorat tunisien valide.",
      );
    }
    if (address.length < 5 || address.length > 300) {
      return renderBundleError(
        products,
        preserved,
        "L'adresse complète doit contenir entre 5 et 300 caractères.",
      );
    }
    if (notes.length > 300) {
      return renderBundleError(
        products,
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
    });
    if (error) throw error;

    const result = data as CreateBundleResult;
    if (!result || result.status === "product_unavailable") {
      return renderBundleError(
        products,
        preserved,
        "Un des articles sélectionnés n'est plus disponible. Vérifiez votre sélection.",
      );
    }
    if (result.status !== "ok") {
      return renderBundleError(
        products,
        preserved,
        "Certaines informations du pack sont invalides. Vérifiez le formulaire.",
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
