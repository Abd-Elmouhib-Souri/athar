import type { NextRequest } from "next/server";

import { sendTelegramShopOrderAlert, type TelegramShopOrderPayload } from "@/lib/notify";
import { normalizeTunisianPhone } from "@/lib/phone";
import { isSameOrigin, redirectSeeOther } from "@/lib/same-origin";
import { VALID_GOVERNORATES } from "@/lib/shop";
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
  type ShopProduct,
} from "../views";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^ATH-[A-Z0-9]{6}$/;

type GetProductResult = { status: "ok"; product: ShopProduct } | { status: "not_found" };
type CreateShopOrderResult =
  | { status: "ok"; order: TelegramShopOrderPayload }
  | { status: "product_unavailable" }
  | { status: "invalid"; field?: string };

async function loadActiveProduct(productId: string): Promise<ShopProduct | null> {
  const { data, error } = await getSupabaseAdmin().rpc("get_shop_product", { p_id: productId });
  if (error) throw error;
  const result = data as GetProductResult;
  if (!result || result.status !== "ok" || !result.product.active) {
    return null;
  }
  return result.product;
}

/**
 * GET /boutique/[productId]
 * Renders the product detail page, COD checkout form (with bound HMAC CSRF
 * token + honeypot), optional DM ordering buttons, and PRG confirmation banner.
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
    const product = await loadActiveProduct(productId);
    if (!product) {
      return html(
        shopMessageView("Article indisponible", "Cet article n'est plus disponible à la vente."),
        404,
      );
    }

    const ordered = request.nextUrl.searchParams.get("ordered") === "1";
    const rawRef = request.nextUrl.searchParams.get("ref")?.trim() ?? "";
    const confirmedRef = ordered && REF_RE.test(rawRef) ? rawRef : undefined;

    const csrfToken = createShopCsrfToken(productId);
    const res = html(
      shopProductView({
        product,
        csrfToken,
        confirmedRef,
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
  values: CodOrderFormValues,
  error: string,
) {
  const freshCsrf = createShopCsrfToken(product.id);
  const res = html(
    shopProductView({ product, csrfToken: freshCsrf, values, error }),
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

    // Silent honeypot check: bots filling the hidden "website" field are rejected.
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

    const product = await loadActiveProduct(productId);
    if (!product) {
      return html(
        shopMessageView("Article indisponible", "Cet article n'est plus disponible à la vente."),
        404,
      );
    }

    const customerName = text("customer_name");
    const rawPhone = text("customer_phone");
    const governorate = text("governorate");
    const address = text("address");
    const qtyRaw = text("quantity") || "1";
    const notes = text("notes");

    const preserved: CodOrderFormValues = {
      customer_name: customerName,
      customer_phone: rawPhone,
      governorate,
      address,
      quantity: qtyRaw,
      notes,
    };

    if (customerName.length < 2 || customerName.length > 100) {
      return renderValidationError(
        product,
        preserved,
        "Le nom complet doit contenir entre 2 et 100 caractères.",
      );
    }

    const normalizedPhone = normalizeTunisianPhone(rawPhone);
    if (!normalizedPhone) {
      return renderValidationError(
        product,
        preserved,
        "Numéro de téléphone tunisien invalide (attendu : 8 chiffres, ex. 22 123 456).",
      );
    }

    if (!VALID_GOVERNORATES.has(governorate)) {
      return renderValidationError(
        product,
        preserved,
        "Veuillez sélectionner un gouvernorat tunisien valide.",
      );
    }

    if (address.length < 5 || address.length > 300) {
      return renderValidationError(
        product,
        preserved,
        "L'adresse complète doit contenir entre 5 et 300 caractères.",
      );
    }

    const quantity = Number(qtyRaw);
    if (!/^\d+$/.test(qtyRaw) || quantity < 1 || quantity > 20) {
      return renderValidationError(
        product,
        preserved,
        "La quantité doit être comprise entre 1 et 20.",
      );
    }

    if (notes.length > 300) {
      return renderValidationError(
        product,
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
        preserved,
        "Certaines informations de commande sont invalides. Vérifiez le formulaire.",
      );
    }

    // DB-first: send Telegram alert best-effort and mark alert_sent on success.
    try {
      const notify = await sendTelegramShopOrderAlert(result.order);
      if (notify.ok) {
        await db.rpc("mark_shop_order_alert_sent", { p_order_id: result.order.id });
      }
    } catch {
      // Non-fatal: order is already saved and visible in /admin.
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
