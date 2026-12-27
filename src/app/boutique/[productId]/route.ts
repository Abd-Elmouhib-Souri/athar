import { NextResponse, type NextRequest } from "next/server";

import { sendTelegramShopOrderAlert, type TelegramShopOrderPayload } from "@/lib/notify";
import { normalizeTunisianPhone } from "@/lib/phone";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { buildShopInstagramUrl, VALID_GOVERNORATES } from "@/lib/shop";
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
  shopMessageView,
  shopProductView,
  type CodOrderFormValues,
  type ConfirmedOrderSummary,
  type ShopProduct,
  type ShopProductImage,
} from "../views";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^ATH-[A-Z0-9]{6}$/;

// Strict CSP permitting only same-origin external scripts (/shop/product-dm.js),
// zero inline JS, for live price preview and Instagram DM clipboard copy.
const PRODUCT_PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' https: data:",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

function productHtml(body: string, status: number): NextResponse {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": PRODUCT_PAGE_CSP,
    },
  });
}

type GalleryResult =
  | { status: "ok"; product: ShopProduct; images: ShopProductImage[] }
  | { status: "not_found" };

type OrderSummaryResult =
  | { status: "ok"; summary: ConfirmedOrderSummary }
  | { status: "not_found" };

type CreateShopOrderResult =
  | { status: "ok"; order: TelegramShopOrderPayload }
  | { status: "product_unavailable" }
  | { status: "invalid"; field?: string };

async function loadActiveProductGallery(
  productId: string,
): Promise<{ product: ShopProduct; images: ShopProductImage[] } | null> {
  const { data, error } = await getSupabaseAdmin().rpc("get_shop_product_gallery", {
    p_product_id: productId,
  });
  if (error) throw error;
  const result = data as GalleryResult;
  if (!result || result.status !== "ok" || !result.product.active) {
    return null;
  }
  return {
    product: result.product,
    images: Array.isArray(result.images) ? result.images : [],
  };
}

/**
 * GET /boutique/[productId]
 * Renders the product gallery (zero-JS via ?img=...), COD checkout form (with
 * bound HMAC CSRF token + honeypot), single DM block, and PRG confirmation banner.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/boutique/[productId]">,
) {
  const { productId } = await params;
  if (!UUID_RE.test(productId)) {
    return html(shopMessageView("Article introuvable", "Cet article n'existe pas."), 404);
  }

  try {
    const loaded = await loadActiveProductGallery(productId);
    if (!loaded) {
      return html(
        shopMessageView("Article indisponible", "Cet article n'est plus disponible à la vente."),
        404,
      );
    }

    const ordered = request.nextUrl.searchParams.get("ordered") === "1";
    const rawRef = request.nextUrl.searchParams.get("ref")?.trim() ?? "";
    const confirmedRef = ordered && REF_RE.test(rawRef) ? rawRef : undefined;

    let confirmedSummary: ConfirmedOrderSummary | undefined;
    if (confirmedRef) {
      const { data: sumData } = await getSupabaseAdmin().rpc("get_shop_order_summary", {
        p_reference: confirmedRef,
        p_product_id: productId,
      });
      const sumRes = sumData as OrderSummaryResult | null;
      if (sumRes?.status === "ok") {
        confirmedSummary = sumRes.summary;
      }
    }

    const rawImg = request.nextUrl.searchParams.get("img")?.trim() ?? "";
    const activeImageId = rawImg && UUID_RE.test(rawImg) ? rawImg : undefined;

    const csrfToken = createShopCsrfToken(productId);
    const res = productHtml(
      shopProductView({
        product: loaded.product,
        images: loaded.images,
        activeImageId,
        csrfToken,
        confirmedRef,
        confirmedSummary,
        igDmUrl: buildShopInstagramUrl(),
      }),
      200,
    );
    res.cookies.set(SHOP_CSRF_COOKIE, csrfToken, shopCsrfCookieOptions(SHOP_CSRF_TTL_S));
    return res;
  } catch (err) {
    return serverError("boutique.product.get", err, null);
  }
}

function renderValidationError(
  product: ShopProduct,
  images: ShopProductImage[],
  values: CodOrderFormValues,
  error: string,
) {
  const freshCsrf = createShopCsrfToken(product.id);
  const res = productHtml(
    shopProductView({
      product,
      images,
      csrfToken: freshCsrf,
      values,
      error,
      igDmUrl: buildShopInstagramUrl(),
    }),
    400,
  );
  res.cookies.set(SHOP_CSRF_COOKIE, freshCsrf, shopCsrfCookieOptions(SHOP_CSRF_TTL_S));
  return res;
}

/**
 * POST /boutique/[productId]
 * Submits a Cash-on-Delivery (COD) shop order: enforces same-origin, honeypot,
 * IP rate-limit, double-submit HMAC CSRF, persists via create_shop_order(),
 * sends a best-effort Telegram alert, and redirects 303 ?ordered=1&ref=ATH-...
 */
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/boutique/[productId]">,
) {
  const { productId } = await params;
  if (!isSameOrigin(request)) {
    return html(shopMessageView("Requête refusée", "Origine invalide."), 403);
  }
  if (!UUID_RE.test(productId)) {
    return html(shopMessageView("Article introuvable", "Cet article n'existe pas."), 404);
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
    if (!verifyShopCsrfToken(formCsrf, cookieCsrf, productId)) {
      return html(
        shopMessageView(
          "Session expirée",
          "La page a expiré ou n'est pas valide. Rechargez la fiche produit et réessayez.",
        ),
        403,
      );
    }

    const loaded = await loadActiveProductGallery(productId);
    if (!loaded) {
      return html(
        shopMessageView("Article indisponible", "Cet article n'est plus disponible à la vente."),
        404,
      );
    }
    const { product, images } = loaded;

    const customerName = text("customer_name");
    const rawPhone = text("customer_phone");
    const governorate = text("governorate");
    const address = text("address");
    const qtyRaw = text("quantity") || "1";
    const notes = text("notes");
    const includePencils = form.get("include_pencils") === "1";

    const preserved: CodOrderFormValues = {
      customer_name: customerName,
      customer_phone: rawPhone,
      governorate,
      address,
      quantity: qtyRaw,
      notes,
      include_pencils: includePencils,
    };

    if (customerName.length < 2 || customerName.length > 100) {
      return renderValidationError(
        product,
        images,
        preserved,
        "Le nom complet doit contenir entre 2 et 100 caractères.",
      );
    }

    const normalizedPhone = normalizeTunisianPhone(rawPhone);
    if (!normalizedPhone) {
      return renderValidationError(
        product,
        images,
        preserved,
        "Numéro de téléphone tunisien invalide (attendu : 8 chiffres, ex. 22 123 456).",
      );
    }

    if (!VALID_GOVERNORATES.has(governorate)) {
      return renderValidationError(
        product,
        images,
        preserved,
        "Veuillez sélectionner un gouvernorat tunisien valide.",
      );
    }

    if (address.length < 5 || address.length > 300) {
      return renderValidationError(
        product,
        images,
        preserved,
        "L'adresse complète doit contenir entre 5 et 300 caractères.",
      );
    }

    const quantity = Number(qtyRaw);
    if (!/^\d+$/.test(qtyRaw) || quantity < 1 || quantity > 20) {
      return renderValidationError(
        product,
        images,
        preserved,
        "La quantité doit être comprise entre 1 et 20.",
      );
    }

    if (notes.length > 300) {
      return renderValidationError(
        product,
        images,
        preserved,
        "Les notes ne doivent pas dépasser 300 caractères.",
      );
    }

    const db = getSupabaseAdmin();
    const { data, error } = await db.rpc("create_shop_order", {
      p_product_id: productId,
      p_quantity: quantity,
      p_customer_name: customerName,
      p_customer_phone: normalizedPhone,
      p_governorate: governorate,
      p_address: address,
      p_notes: notes,
      p_include_pencils: includePencils,
    });
    if (error) throw error;

    const result = data as CreateShopOrderResult;
    if (!result || result.status === "product_unavailable") {
      return html(
        shopMessageView("Article indisponible", "Cet article n'est plus disponible à la vente."),
        404,
      );
    }
    if (result.status !== "ok") {
      return renderValidationError(
        product,
        images,
        preserved,
        "Certaines informations de commande sont invalides. Vérifiez le formulaire.",
      );
    }

    try {
      const notify = await sendTelegramShopOrderAlert({
        ...result.order,
        image_count: images.length > 1 ? images.length : undefined,
      });
      if (notify.ok) {
        await db.rpc("mark_shop_order_alert_sent", { p_order_id: result.order.id });
      }
    } catch {
      // Non-fatal: order is persisted and visible in /admin.
    }

    const res = redirectSeeOther(
      `/boutique/${encodeURIComponent(productId)}?ordered=1&ref=${encodeURIComponent(result.order.reference)}`,
    );
    res.cookies.set(SHOP_CSRF_COOKIE, "", shopCsrfCookieOptions(0));
    return res;
  } catch (err) {
    return serverError("boutique.product.post", err, null);
  }
}
