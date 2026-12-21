// Server-rendered mobile-first HTML for the public Athar online shop
// (/boutique, /boutique/[productId], /boutique/pack-sur-mesure): zero client JS,
// "Athar — Éditorial Épuré" light palette (#EFECE6, #FAFAF9, #12161A, #C6922C, #E2583E).

import {
  escapeHtml,
  PUBLIC_THEME_CSS,
  renderBackPill,
  renderPublicFooter,
  renderPublicNav,
  type PublicNavTab,
} from "@/lib/public-ui";
import {
  buildCustomBundleDmWhatsAppUrl,
  buildShopDmWhatsAppUrl,
  buildShopInstagramUrl,
  BUNDLE_FORMATS,
  DEFAULT_SHIPPING_MILLIMES,
  formatMillimes,
  formatShippingLabel,
  FREE_SHIPPING_THRESHOLD_MILLIMES,
  MAX_BUNDLE_ITEM_QTY,
  MAX_BUNDLE_ITEMS,
  MIN_BUNDLE_ITEMS,
  SHOP_CATEGORIES,
  SHOP_CATEGORY_LABELS,
  TUNISIA_GOVERNORATES,
} from "@/lib/shop";

export type ShopProductImage = {
  id: string;
  storage_path?: string;
  mime_type?: string;
  position: number;
  created_at?: string;
};

export type ShopProduct = {
  id: string;
  title: string;
  description: string;
  category: string;
  format: string;
  price_millimes: number;
  compare_at_price_millimes?: number | null;
  promo_label?: string;
  storage_path?: string;
  mime_type?: string;
  active?: boolean;
  image_count?: number;
  created_at: string;
};

export type ConfirmedOrderSummary = {
  reference: string;
  subtotal_millimes: number;
  discount_millimes: number;
  shipping_millimes: number;
  total_millimes: number;
};

export type CodOrderFormValues = {
  customer_name?: string;
  customer_phone?: string;
  governorate?: string;
  address?: string;
  quantity?: string;
  notes?: string;
};

export type CustomBundleFormValues = {
  bundle_format?: string;
  quantities?: Record<string, number>;
  customer_name?: string;
  customer_phone?: string;
  governorate?: string;
  address?: string;
  notes?: string;
};

const SHOP_CSS = `
main.shop-main{max-width:1080px;margin:0 auto}
main.shop-main.detail{max-width:1020px}
.catalog-hero{
  text-align:center;
  margin:6px auto 24px;
  max-width:680px;
}
.catalog-hero h1{
  margin:0 0 8px;
  font-family:var(--font-serif);
  font-size:2.1rem;
  font-weight:700;
  letter-spacing:-0.015em;
  color:var(--athar-ink);
  line-height:1.18;
}
.hero-title-mobile{display:none}
@media (max-width:640px){
  .catalog-hero{margin:2px auto 18px}
  .catalog-hero h1{font-size:2rem}
  .hero-title-desktop{display:none}
  .hero-title-mobile{
    display:inline;
    font-family:var(--font-serif);
    font-style:italic;
    font-weight:600;
    letter-spacing:0.01em;
  }
}
.catalog-sub{
  margin:0 0 14px;
  color:var(--athar-muted);
  font-size:0.98rem;
}
.offers-pill{
  display:inline-block;
  padding:7px 16px;
  border-radius:999px;
  font-size:0.82rem;
  font-weight:600;
  color:var(--athar-ink);
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
}
.filters{
  display:flex;
  flex-wrap:wrap;
  justify-content:center;
  gap:8px;
  margin:0 0 26px;
}
.pill{
  display:inline-flex;
  align-items:center;
  padding:8px 16px;
  border-radius:999px;
  font-size:0.86rem;
  font-weight:600;
  text-decoration:none;
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border);
  transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;
}
.pill:hover{border-color:var(--athar-ink)}
.pill.active{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.grid{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  gap:22px;
}
@media (max-width:880px){
  .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
}
@media (max-width:560px){
  .grid{grid-template-columns:1fr;gap:16px}
}
.prod-card{
  display:flex;
  flex-direction:column;
  padding:16px;
  gap:12px;
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
  border-radius:16px;
  box-shadow:var(--shadow-soft);
}
.prod-media{
  position:relative;
  display:block;
  border-radius:12px;
  overflow:hidden;
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border);
}
.prod-img{
  display:block;
  width:100%;
  aspect-ratio:3/4;
  object-fit:contain;
  background:var(--athar-surface-pure);
  padding:10px;
}
.promo-pill{
  display:inline-block;
  padding:4px 11px;
  border-radius:999px;
  font-size:0.74rem;
  font-weight:700;
  letter-spacing:0.02em;
  color:#FFFFFF;
  background:var(--athar-gold);
}
.promo-pill.overlay{
  position:absolute;
  top:10px;
  left:10px;
  z-index:2;
}
.prod-body{
  display:flex;
  flex-direction:column;
  gap:5px;
  flex:1;
}
.prod-title{
  margin:0;
  font-family:var(--font-serif);
  font-size:1.14rem;
  font-weight:700;
  color:var(--athar-ink);
  line-height:1.28;
}
.prod-spec{
  margin:0;
  font-size:0.84rem;
  color:var(--athar-muted);
}
.price-wrap{
  display:flex;
  align-items:baseline;
  gap:8px;
  margin-top:4px;
}
.price-strike{
  text-decoration:line-through;
  color:var(--athar-muted);
  font-size:0.9rem;
  font-weight:500;
}
.price{
  font-size:1.18rem;
  font-weight:800;
  color:var(--athar-terracotta);
}
.price.compact{font-size:1rem}
.btn-details{
  display:block;
  width:100%;
  margin-top:4px;
  padding:10px 14px;
  border-radius:11px;
  text-align:center;
  font-size:0.88rem;
  font-weight:700;
  text-decoration:none;
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border-strong);
  transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;
}
.btn-details:hover{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.bundle-banner{
  margin:28px 0 0;
  padding:20px 22px;
  border-radius:16px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface);
  box-shadow:var(--shadow-soft);
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:space-between;
  gap:16px;
}
.bundle-banner h2{
  margin:0 0 4px;
  font-family:var(--font-serif);
  font-size:1.22rem;
  color:var(--athar-ink);
}
.bundle-banner p{
  margin:0;
  font-size:0.9rem;
  color:var(--athar-muted);
}
.detail-layout{
  display:grid;
  grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);
  gap:26px;
  align-items:start;
}
@media (max-width:820px){
  .detail-layout{grid-template-columns:1fr;gap:20px}
}
.gallery-card{padding:18px}
.thumb-strip{
  display:grid;
  grid-template-columns:repeat(5,minmax(0,1fr));
  gap:8px;
  margin-top:12px;
}
@media (max-width:420px){
  .thumb-strip{grid-template-columns:repeat(4,minmax(0,1fr))}
}
.thumb-link{
  display:block;
  aspect-ratio:3/4;
  padding:4px;
  border-radius:10px;
  background:var(--athar-surface-pure);
  border:2px solid var(--athar-border);
  overflow:hidden;
  transition:border-color 0.15s ease,box-shadow 0.15s ease;
}
.thumb-link:hover{border-color:var(--athar-gold)}
.thumb-link.active{
  border-color:var(--athar-gold);
  box-shadow:0 0 0 2px rgba(198,146,44,0.28);
}
.thumb-link img{width:100%;height:100%;object-fit:contain;display:block}
.badge-row{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:7px;
  margin:0 0 10px;
}
.badge{
  display:inline-block;
  padding:4px 10px;
  border-radius:999px;
  font-size:0.76rem;
  font-weight:600;
  border:1px solid var(--athar-border);
  color:var(--athar-muted);
  background:var(--athar-surface-pure);
}
.badge.pack{
  color:#8C6115;
  border-color:rgba(198,146,44,0.45);
  background:#FCF7EC;
}
.detail-title{
  margin:0 0 8px;
  font-family:var(--font-serif);
  font-size:1.7rem;
  line-height:1.2;
  color:var(--athar-ink);
}
.detail-price-row{margin:0 0 12px}
.detail-price-row .price{font-size:1.45rem}
.detail-desc{margin:0 0 14px;color:var(--athar-muted);font-size:0.94rem}
.cod-note{
  margin:0 0 14px;
  padding:11px 14px;
  border-radius:12px;
  border:1px solid var(--athar-border);
  background:#F6F3ED;
  font-size:0.86rem;
  color:var(--athar-ink);
}
.pack-tiers{
  width:100%;
  border-collapse:collapse;
  margin:0 0 16px;
  font-size:0.86rem;
  border:1px solid var(--athar-border);
  border-radius:12px;
  overflow:hidden;
  background:var(--athar-surface-pure);
}
.pack-tiers td{
  padding:9px 12px;
  border-top:1px solid var(--athar-border);
}
.pack-tiers tr:first-child td{border-top:0}
.pack-tiers td:last-child{
  text-align:right;
  font-weight:700;
  color:var(--athar-ok);
}
.shipping-hint{margin:0 0 16px;font-size:0.86rem;color:var(--athar-muted)}
.recap-box{
  margin:0 0 18px;
  padding:13px 15px;
  border-radius:12px;
  border:1px solid var(--athar-border);
  background:#F6F3ED;
  display:grid;
  gap:6px;
  font-size:0.9rem;
}
.recap-row{display:flex;justify-content:space-between;gap:12px}
.recap-row.total{
  padding-top:7px;
  margin-top:3px;
  border-top:1px solid var(--athar-border);
  font-size:1.02rem;
  font-weight:800;
  color:var(--athar-ink);
}
.recap-note{margin:4px 0 0;font-size:0.78rem;color:var(--athar-muted)}
.form-heading{
  margin:0 0 12px;
  font-family:var(--font-serif);
  font-size:1.18rem;
  color:var(--athar-ink);
}
.form-grid{
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:12px;
}
@media (max-width:520px){
  .form-grid{grid-template-columns:1fr}
}
.field{margin-bottom:12px}
label{
  display:block;
  font-size:0.84rem;
  font-weight:600;
  color:var(--athar-ink);
  margin:0 0 5px;
}
.dm-box{
  margin-top:18px;
  padding-top:16px;
  border-top:1px solid var(--athar-border);
}
.dm-title{margin:0;font-size:0.85rem;color:var(--athar-muted)}
.dm-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.notice{
  padding:15px 18px;
  border-radius:14px;
  margin:0 0 20px;
  font-weight:600;
  border:1px solid var(--athar-border);
}
.notice.ok{
  color:var(--athar-ok);
  border-color:var(--athar-ok-border);
  background:var(--athar-ok-bg);
}
.notice.err{
  color:var(--athar-err);
  border-color:var(--athar-err-border);
  background:var(--athar-err-bg);
}
.summary-list{
  margin:10px 0 0;
  padding:11px 14px;
  border-radius:11px;
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-ok-border);
  display:grid;
  gap:5px;
  font-size:0.9rem;
  color:var(--athar-ink);
}
.summary-row{display:flex;justify-content:space-between;gap:12px}
.summary-row.total{
  padding-top:6px;
  margin-top:4px;
  border-top:1px solid var(--athar-border);
  font-size:1rem;
  font-weight:800;
  color:var(--athar-ok);
}
.bundle-hero{margin:0 0 16px}
.bundle-hero h1{
  margin:0 0 6px;
  font-family:var(--font-serif);
  font-size:1.85rem;
  color:var(--athar-ink);
}
.bundle-hero p{margin:0;color:var(--athar-muted);font-size:0.95rem}
.tier-bar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px}
.tier-pill{
  padding:6px 13px;
  border-radius:999px;
  font-size:0.82rem;
  font-weight:600;
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
  color:var(--athar-ink);
}
.bundle-layout{
  display:grid;
  grid-template-columns:minmax(0,1.45fr) minmax(290px,1fr);
  gap:22px;
  align-items:start;
}
@media (max-width:900px){
  .bundle-layout{grid-template-columns:1fr}
}
.bundle-sticky{
  position:sticky;
  top:78px;
}
@media (max-width:900px){
  .bundle-sticky{position:static}
}
.bundle-grid{
  display:grid;
  grid-template-columns:repeat(auto-fill,minmax(185px,1fr));
  gap:14px;
  margin:14px 0 0;
}
.bundle-item{
  padding:12px;
  border-radius:14px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface-pure);
  display:flex;
  flex-direction:column;
  gap:8px;
}
.bundle-item img{
  width:100%;
  aspect-ratio:3/4;
  object-fit:contain;
  border-radius:9px;
  background:#FFFFFF;
  border:1px solid var(--athar-border);
  padding:6px;
}
.bundle-item-meta{
  display:flex;
  align-items:baseline;
  justify-content:space-between;
  gap:6px;
}
.step-heading{
  margin:14px 0 4px;
  font-family:var(--font-serif);
  font-size:1.15rem;
  color:var(--athar-ink);
}
.step-sub{margin:0 0 10px;font-size:0.88rem;color:var(--athar-muted)}
.format-field{max-width:240px}
.empty{text-align:center;padding:40px 24px}
.empty h1,.empty h2{
  margin:0 0 8px;
  font-family:var(--font-serif);
  color:var(--athar-ink);
}
.empty-actions{margin-top:16px}
`;

function layout(
  title: string,
  body: string,
  opts: { detail?: boolean; activeNav?: PublicNavTab } = {},
): string {
  const nav = renderPublicNav({ active: opts.activeNav ?? "boutique" });
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#EFECE6">
<title>${escapeHtml(title)}</title>
<style>${PUBLIC_THEME_CSS}${SHOP_CSS}</style>
</head>
<body>
${nav}
<div class="page-shell">
<main class="shop-main${opts.detail ? " detail" : ""}">
${body}
</main>
</div>
${renderPublicFooter()}
</body>
</html>`;
}

function renderProductCard(p: ShopProduct): string {
  const catLabel = SHOP_CATEGORY_LABELS[p.category] ?? p.category;
  const specLine =
    p.image_count && p.image_count > 1
      ? `${p.image_count} planches · ${p.format === "Pack" ? "A4" : p.format}`
      : p.format === "Pack"
        ? "5 planches · A4"
        : `${p.format} · ${catLabel}`;

  const promoBadge = p.promo_label
    ? `<span class="promo-pill overlay" dir="auto">${escapeHtml(p.promo_label)}</span>`
    : "";

  const compareAtHtml =
    p.compare_at_price_millimes && p.compare_at_price_millimes > p.price_millimes
      ? `<span class="price-strike" dir="ltr">${escapeHtml(formatMillimes(p.compare_at_price_millimes))}</span>`
      : "";

  return `<article class="prod-card">
<a class="prod-media" href="/boutique/${encodeURIComponent(p.id)}">
${promoBadge}
<img class="prod-img" src="/boutique/images/${encodeURIComponent(p.id)}" alt="${escapeHtml(p.title)}" loading="lazy">
</a>
<div class="prod-body">
<h2 class="prod-title" dir="auto">${escapeHtml(p.title)}</h2>
<p class="prod-spec">${escapeHtml(specLine)}</p>
<div class="price-wrap">${compareAtHtml}<span class="price" dir="ltr">${escapeHtml(formatMillimes(p.price_millimes))}</span></div>
</div>
<a class="btn-details" href="/boutique/${encodeURIComponent(p.id)}">Voir Détails</a>
</article>`;
}

function renderConfirmedSummary(summary: ConfirmedOrderSummary | undefined): string {
  if (!summary) return "";
  const discountRow =
    summary.discount_millimes > 0
      ? `<div class="summary-row"><span>Remise</span><strong dir="ltr">-${escapeHtml(formatMillimes(summary.discount_millimes))}</strong></div>`
      : "";
  return `<div class="summary-list">
<div class="summary-row"><span>Sous-total</span><strong dir="ltr">${escapeHtml(formatMillimes(summary.subtotal_millimes))}</strong></div>
${discountRow}
<div class="summary-row"><span>Livraison</span><strong dir="ltr">${escapeHtml(formatShippingLabel(summary.shipping_millimes))}</strong></div>
<div class="summary-row total"><span>Total à payer</span><span dir="ltr">${escapeHtml(formatMillimes(summary.total_millimes))}</span></div>
</div>`;
}

/** Public storefront catalog view (GET /boutique). */
export function shopCatalogView(products: ShopProduct[], activeCategory: string | null): string {
  const filterPills = [
    `<a class="pill${!activeCategory ? " active" : ""}" href="/boutique">Tous</a>`,
    ...SHOP_CATEGORIES.map((cat) => {
      const label = SHOP_CATEGORY_LABELS[cat] ?? cat;
      const isCurrent = activeCategory === cat;
      return `<a class="pill${isCurrent ? " active" : ""}" href="/boutique?cat=${encodeURIComponent(cat)}">${escapeHtml(label)}</a>`;
    }),
  ].join("");

  const content =
    products.length > 0
      ? `<div class="grid">${products.map(renderProductCard).join("")}</div>`
      : `<section class="card empty">
<h2>Aucun article disponible dans cette catégorie</h2>
<p class="muted">De nouvelles créations Athar arrivent bientôt. Revenez jeter un œil ou consultez tous les articles.</p>
${activeCategory ? `<p class="empty-actions"><a class="btn secondary" href="/boutique">Voir tout le catalogue</a></p>` : ""}
</section>`;

  return layout(
    "Boutique Athar — Nos Packs de Coloriage",
    `<section class="catalog-hero">
<h1><span class="hero-title-desktop">Nos Packs de Coloriage</span><span class="hero-title-mobile" aria-hidden="true">Boutique</span></h1>
<p class="catalog-sub">5 planches A4 par pack sur papier épais 160g</p>
<div class="offers-pill">Livraison 8 DT partout en Tunisie · GRATUITE dès 2 packs ou dès 42 DT · -10 % dès 3 packs</div>
</section>
<nav class="filters" aria-label="Filtrer par catégorie">${filterPills}</nav>
${content}
<section class="bundle-banner">
<div>
<h2>Composer mon pack sur mesure</h2>
<p>Choisissez entre ${MIN_BUNDLE_ITEMS} et ${MAX_BUNDLE_ITEMS} planches : -10 % dès 3 planches, -15 % dès 5 planches.</p>
</div>
<a class="btn primary" href="/boutique/pack-sur-mesure">Composer mon pack sur mesure</a>
</section>`,
    { activeNav: "boutique" },
  );
}

/** Public 2-column product detail + zero-JS gallery + COD checkout + single DM block. */
export function shopProductView(params: {
  product: ShopProduct;
  images?: ShopProductImage[];
  activeImageId?: string;
  csrfToken: string;
  values?: CodOrderFormValues;
  error?: string;
  confirmedRef?: string;
  confirmedSummary?: ConfirmedOrderSummary;
}): string {
  const { product, csrfToken } = params;
  const images = params.images ?? [];
  const activeImg =
    (params.activeImageId ? images.find((i) => i.id === params.activeImageId) : undefined) ??
    images[0];
  const mainImgSrc = activeImg
    ? `/boutique/images/${encodeURIComponent(product.id)}?img=${encodeURIComponent(activeImg.id)}`
    : `/boutique/images/${encodeURIComponent(product.id)}`;

  const galleryStrip =
    images.length > 1
      ? `<div class="thumb-strip" aria-label="Planches du pack">${images
          .map((img, idx) => {
            const isActive = activeImg ? img.id === activeImg.id : idx === 0;
            const href = `/boutique/${encodeURIComponent(product.id)}?img=${encodeURIComponent(img.id)}`;
            const src = `/boutique/images/${encodeURIComponent(product.id)}?img=${encodeURIComponent(img.id)}`;
            return `<a class="thumb-link${isActive ? " active" : ""}" href="${href}" aria-label="Planche ${idx + 1}"><img src="${src}" alt="Planche ${idx + 1}" loading="lazy"></a>`;
          })
          .join("")}</div>`
      : "";

  const v = params.values ?? {};
  const catLabel = SHOP_CATEGORY_LABELS[product.category] ?? product.category;
  const priceLabel = formatMillimes(product.price_millimes);
  const qtyVal = v.quantity && /^\d+$/.test(v.quantity) ? v.quantity : "1";
  const qtyNum = Math.min(20, Math.max(1, Number(qtyVal) || 1));

  // Server-computed preview totals matching create_shop_order() pricing rules.
  const previewSubtotal = product.price_millimes * qtyNum;
  const previewDiscount =
    product.format === "Pack" && qtyNum >= 3 ? Math.trunc((previewSubtotal * 10) / 100) : 0;
  const previewNet = previewSubtotal - previewDiscount;
  const previewShipping =
    (product.format === "Pack" && qtyNum >= 2) || previewNet >= FREE_SHIPPING_THRESHOLD_MILLIMES
      ? 0
      : DEFAULT_SHIPPING_MILLIMES;
  const previewTotal = previewNet + previewShipping;

  const confirmedBanner = params.confirmedRef
    ? `<div class="notice ok">
Commande enregistrée ! Référence : <span class="mono" dir="ltr">${escapeHtml(params.confirmedRef)}</span>.<br>
Notre équipe vous contactera très vite par téléphone ou WhatsApp pour confirmer la livraison (paiement à la livraison).
${renderConfirmedSummary(params.confirmedSummary)}
</div>`
    : "";

  const errBanner = params.error
    ? `<div class="notice err">${escapeHtml(params.error)}</div>`
    : "";

  const govOptions = [
    `<option value=""${!v.governorate ? " selected" : ""}>Choisir votre gouvernorat…</option>`,
    ...TUNISIA_GOVERNORATES.map(
      (g) =>
        `<option value="${escapeHtml(g)}"${v.governorate === g ? " selected" : ""}>${escapeHtml(g)}</option>`,
    ),
  ].join("");

  const waDmUrl = buildShopDmWhatsAppUrl(product);
  const igDmUrl = buildShopInstagramUrl();
  const dmSection =
    waDmUrl || igDmUrl
      ? `<div class="dm-box">
<p class="dm-title">Vous préférez commander par message direct ?</p>
<div class="dm-row">
${waDmUrl ? `<a class="btn wa" href="${escapeHtml(waDmUrl)}" target="_blank" rel="noopener noreferrer">Commander sur WhatsApp</a>` : ""}
${igDmUrl ? `<a class="btn ig" href="${escapeHtml(igDmUrl)}" target="_blank" rel="noopener noreferrer">Commander par DM Instagram</a>` : ""}
</div>
</div>`
      : "";

  const packCountBadge =
    images.length > 1
      ? `<span class="badge pack">${escapeHtml(images.length)} planches</span>`
      : "";
  const promoBadge = product.promo_label
    ? `<span class="promo-pill" dir="auto">${escapeHtml(product.promo_label)}</span>`
    : "";
  const compareAtHtml =
    product.compare_at_price_millimes && product.compare_at_price_millimes > product.price_millimes
      ? `<span class="price-strike" dir="ltr">${escapeHtml(formatMillimes(product.compare_at_price_millimes))}</span>`
      : "";

  const packTiersHtml =
    product.format === "Pack"
      ? `<table class="pack-tiers" aria-label="Paliers et livraison">
<tbody>
<tr><td>1 pack</td><td>${product.price_millimes >= FREE_SHIPPING_THRESHOLD_MILLIMES ? "Livraison GRATUITE" : `+ ${formatMillimes(DEFAULT_SHIPPING_MILLIMES)} livraison`}</td></tr>
<tr><td>2 packs</td><td>Livraison GRATUITE</td></tr>
<tr><td>3+ packs</td><td>-10 % + Livraison GRATUITE</td></tr>
</tbody>
</table>`
      : `<p class="shipping-hint">Livraison : 8 DT partout en Tunisie (GRATUITE dès 42 DT).</p>`;

  const previewDiscountRow =
    previewDiscount > 0
      ? `<div class="recap-row"><span>Remise (-10 %)</span><strong dir="ltr">-${escapeHtml(formatMillimes(previewDiscount))}</strong></div>`
      : "";

  return layout(
    `${product.title} — Boutique Athar`,
    `${renderBackPill("/boutique", "Retour à la boutique")}
${confirmedBanner}
${errBanner}

<div class="detail-layout">
<section class="card gallery-card">
<img class="prod-img" src="${mainImgSrc}" alt="${escapeHtml(product.title)}">
${galleryStrip}
</section>

<section class="card" id="commander">
<div class="badge-row">
${promoBadge}
<span class="badge">${escapeHtml(product.format)}</span>
<span class="badge">${escapeHtml(catLabel)}</span>
${packCountBadge}
</div>
<h1 class="detail-title" dir="auto">${escapeHtml(product.title)}</h1>
<div class="price-wrap detail-price-row">${compareAtHtml}<span class="price" dir="ltr">${escapeHtml(priceLabel)}</span></div>
${product.description ? `<p class="detail-desc" dir="auto">${escapeHtml(product.description)}</p>` : ""}
<p class="cod-note"><strong>Paiement à la livraison (COD)</strong> — Confirmation par téléphone/WhatsApp avant expédition.</p>
${packTiersHtml}

<div class="recap-box">
<div class="recap-row"><span>Sous-total (${escapeHtml(qtyNum)} × ${escapeHtml(priceLabel)})</span><strong dir="ltr">${escapeHtml(formatMillimes(previewSubtotal))}</strong></div>
${previewDiscountRow}
<div class="recap-row"><span>Livraison</span><strong dir="ltr">${escapeHtml(formatShippingLabel(previewShipping))}</strong></div>
<div class="recap-row total"><span>Total</span><span dir="ltr">${escapeHtml(formatMillimes(previewTotal))}</span></div>
<p class="recap-note">Total recalculé automatiquement selon la quantité choisie ci-dessous.</p>
</div>

<h2 class="form-heading">Commander cet article</h2>
<form method="post" action="/boutique/${encodeURIComponent(product.id)}">
<input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}">
<div class="hp" aria-hidden="true">
<label for="website">Site web</label>
<input id="website" name="website" type="text" tabindex="-1" autocomplete="off" value="">
</div>

<div class="form-grid">
<div class="field">
<label for="customer_name">Nom complet</label>
<input id="customer_name" name="customer_name" type="text" dir="auto" required minlength="2" maxlength="100" placeholder="Ex. Amine Ben Ali" value="${escapeHtml(v.customer_name ?? "")}">
</div>
<div class="field">
<label for="customer_phone">Téléphone / WhatsApp</label>
<input id="customer_phone" name="customer_phone" type="tel" dir="ltr" inputmode="tel" required maxlength="20" placeholder="22 123 456" value="${escapeHtml(v.customer_phone ?? "")}">
</div>
<div class="field">
<label for="governorate">Gouvernorat</label>
<select id="governorate" name="governorate" required>${govOptions}</select>
</div>
<div class="field">
<label for="quantity">Quantité (1 à 20)</label>
<input id="quantity" name="quantity" type="number" dir="ltr" inputmode="numeric" min="1" max="20" required value="${escapeHtml(qtyVal)}">
</div>
</div>

<div class="field">
<label for="address">Adresse complète</label>
<input id="address" name="address" type="text" dir="auto" required minlength="5" maxlength="300" placeholder="Rue, numéro, quartier / ville" value="${escapeHtml(v.address ?? "")}">
</div>

<div class="field">
<label for="notes">Notes (optionnel)</label>
<textarea id="notes" name="notes" dir="auto" maxlength="300" rows="2" placeholder="Horaire souhaité ou précision de livraison…">${escapeHtml(v.notes ?? "")}</textarea>
</div>

<button type="submit" class="btn primary full">Confirmer ma commande (Paiement à la livraison)</button>
</form>
${dmSection}
</section>
</div>`,
    { detail: true, activeNav: "boutique" },
  );
}

/** Zero-JS custom bundle composer with sticky checkout summary on desktop. */
export function shopCustomBundleView(params: {
  products: ShopProduct[];
  csrfToken: string;
  values?: CustomBundleFormValues;
  error?: string;
  confirmedRef?: string;
  confirmedSummary?: ConfirmedOrderSummary;
}): string {
  const { products, csrfToken } = params;
  const v = params.values ?? {};
  const quantities = v.quantities ?? {};
  const selectedFormat = v.bundle_format || "A4";

  const confirmedBanner = params.confirmedRef
    ? `<div class="notice ok">
Pack sur mesure enregistré ! Référence : <span class="mono" dir="ltr">${escapeHtml(params.confirmedRef)}</span>.<br>
Notre équipe vous contactera rapidement par téléphone ou WhatsApp pour confirmer votre sélection et l'adresse de livraison.
${renderConfirmedSummary(params.confirmedSummary)}
</div>`
    : "";

  const errBanner = params.error
    ? `<div class="notice err">${escapeHtml(params.error)}</div>`
    : "";

  const formatOptions = BUNDLE_FORMATS.map(
    (f) => `<option value="${f}"${selectedFormat === f ? " selected" : ""}>${f}</option>`,
  ).join("");

  const govOptions = [
    `<option value=""${!v.governorate ? " selected" : ""}>Choisir votre gouvernorat…</option>`,
    ...TUNISIA_GOVERNORATES.map(
      (g) =>
        `<option value="${escapeHtml(g)}"${v.governorate === g ? " selected" : ""}>${escapeHtml(g)}</option>`,
    ),
  ].join("");

  const waDmUrl = buildCustomBundleDmWhatsAppUrl();
  const dmSection = waDmUrl
    ? `<div class="dm-box">
<p class="dm-title">Vous préférez composer votre pack directement par message ?</p>
<div class="dm-row">
<a class="btn wa full" href="${escapeHtml(waDmUrl)}" target="_blank" rel="noopener noreferrer">Composer ce pack sur WhatsApp</a>
</div>
</div>`
    : "";

  const body =
    products.length === 0
      ? `<section class="card empty">
<h2>Aucun article disponible pour composer un pack</h2>
<p class="muted">Revenez très bientôt dès l'ajout de nouvelles planches dans la boutique.</p>
</section>`
      : `<form method="post" action="/boutique/pack-sur-mesure">
<input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}">
<div class="hp" aria-hidden="true">
<label for="website">Site web</label>
<input id="website" name="website" type="text" tabindex="-1" autocomplete="off" value="">
</div>

<div class="bundle-layout">
<section class="card">
<div class="field format-field">
<label for="bundle_format">Format des planches</label>
<select id="bundle_format" name="bundle_format" required>${formatOptions}</select>
</div>

<h2 class="step-heading">1. Choisissez vos planches (${MIN_BUNDLE_ITEMS} à ${MAX_BUNDLE_ITEMS} au total)</h2>
<p class="step-sub">Indiquez la quantité souhaitée (0 à ${MAX_BUNDLE_ITEM_QTY}) pour chaque article.</p>

<div class="bundle-grid">
${products
  .map((p) => {
    const qty = quantities[p.id] ?? 0;
    const catLabel = SHOP_CATEGORY_LABELS[p.category] ?? p.category;
    return `<article class="bundle-item">
<img src="/boutique/images/${encodeURIComponent(p.id)}" alt="${escapeHtml(p.title)}" loading="lazy">
<div><strong dir="auto">${escapeHtml(p.title)}</strong></div>
<div class="bundle-item-meta"><span class="muted">${escapeHtml(catLabel)}</span><strong class="price compact" dir="ltr">${escapeHtml(formatMillimes(p.price_millimes))}</strong></div>
<div>
<label for="qty_${escapeHtml(p.id)}">Quantité (0–${MAX_BUNDLE_ITEM_QTY})</label>
<input id="qty_${escapeHtml(p.id)}" name="qty_${escapeHtml(p.id)}" type="number" dir="ltr" inputmode="numeric" min="0" max="${MAX_BUNDLE_ITEM_QTY}" value="${escapeHtml(qty)}">
</div>
</article>`;
  })
  .join("")}
</div>
</section>

<aside class="card bundle-sticky">
<h2 class="form-heading">2. Récapitulatif &amp; Livraison (COD)</h2>
<div class="recap-box">
<div class="recap-row"><span>2 planches</span><strong>Tarif normal</strong></div>
<div class="recap-row"><span>3–4 planches</span><strong>-10 %</strong></div>
<div class="recap-row"><span>5–12 planches</span><strong>-15 %</strong></div>
<div class="recap-row total"><span>Livraison</span><span>8 DT · Gratuite dès 42 DT</span></div>
</div>

<div class="field">
<label for="customer_name">Nom complet</label>
<input id="customer_name" name="customer_name" type="text" dir="auto" required minlength="2" maxlength="100" placeholder="Ex. Amine Ben Ali" value="${escapeHtml(v.customer_name ?? "")}">
</div>
<div class="field">
<label for="customer_phone">Téléphone / WhatsApp</label>
<input id="customer_phone" name="customer_phone" type="tel" dir="ltr" inputmode="tel" required maxlength="20" placeholder="22 123 456" value="${escapeHtml(v.customer_phone ?? "")}">
</div>
<div class="field">
<label for="governorate">Gouvernorat</label>
<select id="governorate" name="governorate" required>${govOptions}</select>
</div>
<div class="field">
<label for="address">Adresse complète</label>
<input id="address" name="address" type="text" dir="auto" required minlength="5" maxlength="300" placeholder="Rue, numéro, quartier / ville" value="${escapeHtml(v.address ?? "")}">
</div>
<div class="field">
<label for="notes">Notes (optionnel)</label>
<textarea id="notes" name="notes" dir="auto" maxlength="300" rows="2" placeholder="Précisions pour la préparation ou la livraison…">${escapeHtml(v.notes ?? "")}</textarea>
</div>

<button type="submit" class="btn primary full">Commander mon pack sur mesure (Paiement à la livraison)</button>
${dmSection}
</aside>
</div>
</form>`;

  return layout(
    "Composer mon pack sur mesure — Boutique Athar",
    `${renderBackPill("/boutique", "Retour à la boutique")}
<section class="bundle-hero">
<h1>Composer mon pack sur mesure</h1>
<p>Sélectionnez entre ${MIN_BUNDLE_ITEMS} et ${MAX_BUNDLE_ITEMS} planches parmi nos créations. La remise et la livraison sont calculées automatiquement à la validation.</p>
</section>
<div class="tier-bar">
<span class="tier-pill">2 planches : tarif normal</span>
<span class="tier-pill">3–4 planches : -10 %</span>
<span class="tier-pill">5 à 12 planches : -15 %</span>
<span class="tier-pill">Livraison 8 DT · GRATUITE dès 42 DT</span>
</div>
${confirmedBanner}
${errBanner}
${body}`,
    { detail: false, activeNav: "custom" },
  );
}

/** Generic light editorial message page for /boutique (403, 404, 429). */
export function shopMessageView(title: string, text: string): string {
  return layout(
    `${title} — Boutique Athar`,
    `<section class="card empty">
<h1>${escapeHtml(title)}</h1>
<p class="muted">${escapeHtml(text)}</p>
<p class="empty-actions"><a class="btn secondary" href="/boutique">Retour à la boutique</a></p>
</section>`,
    { detail: true, activeNav: "boutique" },
  );
}
