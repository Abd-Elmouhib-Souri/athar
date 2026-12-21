// Server-rendered mobile-first HTML for the public Athar online shop
// (/boutique, /boutique/[productId], /boutique/pack-sur-mesure): zero client JS.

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

import { escapeHtml } from "../s/[token]/views";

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

// Athar mark: cream ring and stem with coral dot (inline SVG, zero network requests).
const ATHAR_LOGO = `<svg class="mark" viewBox="0 0 88 104" width="26" height="31" aria-hidden="true"><circle cx="44" cy="56" r="25" fill="none" stroke="#EFE8DA" stroke-width="13"/><rect x="62" y="22" width="13" height="64" rx="6.5" fill="#EFE8DA"/><circle cx="44" cy="56" r="11" fill="#ED5C45"/></svg>`;

const STYLE = `
:root{--cream:#EFE8DA;--muted:#8B97A4;--coral:#ED5C45;--navy:#0E1620;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.15);--ok:#6CE08A;--err:#FF8E7A;--wa:#25D366;--ig:#E1306C;color-scheme:dark}
*{box-sizing:border-box}
html{background:#0E1620}
body{margin:0;min-height:100vh;padding:20px 16px 48px;color:var(--cream);line-height:1.45;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
background:radial-gradient(120% 80% at 50% 0%,#15263A 0%,#0E1620 70%) no-repeat,#0E1620}
main{max-width:900px;margin:0 auto}
main.detail{max-width:740px}
header.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin:0 0 20px}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.04em;font-size:.98rem;text-decoration:none;color:var(--cream)}
.nav-link{display:inline-block;padding:8px 13px;border-radius:12px;font-size:.86rem;font-weight:700;text-decoration:none;color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line)}
.hero{margin:0 0 18px}
.hero h1{font-size:1.5rem;margin:0 0 6px}
.hero p{margin:0;color:var(--muted);font-size:.95rem}
.bundle-cta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin:0 0 18px;
padding:16px 18px;border-radius:18px;border:1px solid rgba(237,92,69,.45);background:rgba(237,92,69,.12)}
.bundle-cta h2{margin:0 0 4px;font-size:1.06rem}
.bundle-cta p{margin:0;color:var(--cream);font-size:.88rem;opacity:.9}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px}
.pill{display:inline-block;padding:7px 14px;border-radius:999px;font-size:.85rem;font-weight:700;text-decoration:none;color:var(--cream);background:rgba(255,255,255,.06);border:1px solid var(--line)}
.pill.active{color:var(--navy);background:var(--coral);border-color:var(--coral)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}
.bundle-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin:12px 0 18px}
.card{padding:18px;border-radius:20px;border:1px solid var(--line);background:rgba(26,40,58,.94);box-shadow:0 12px 36px rgba(0,0,0,.35)}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
.card{background:var(--glass);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}}
.prod-card{display:flex;flex-direction:column;gap:10px}
.prod-img{width:100%;aspect-ratio:3/4;object-fit:contain;border-radius:14px;background:#fff;padding:8px;border:1px solid var(--line)}
.thumb-strip{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.thumb-link{display:block;width:58px;height:74px;padding:3px;border-radius:10px;background:#fff;border:2px solid transparent;overflow:hidden}
.thumb-link.active{border-color:var(--coral);box-shadow:0 0 0 2px rgba(237,92,69,.35)}
.thumb-link img{width:100%;height:100%;object-fit:contain;display:block}
.bundle-item{padding:12px;border-radius:16px;border:1px solid var(--line);background:rgba(14,22,32,.55);display:flex;flex-direction:column;gap:8px}
.bundle-item img{width:100%;aspect-ratio:3/4;object-fit:contain;border-radius:10px;background:#fff;padding:4px}
.prod-meta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.76rem;font-weight:700;border:1px solid var(--line);color:var(--cream);background:rgba(14,22,32,.55)}
.badge.pack{color:#FFD08A;border-color:rgba(255,208,138,.45);background:rgba(255,208,138,.08)}
.badge.promo{color:var(--navy);background:var(--coral);border-color:var(--coral)}
.price-wrap{display:flex;align-items:baseline;gap:6px}
.price-strike{text-decoration:line-through;color:var(--muted);font-size:.9rem;font-weight:600}
.offers-strip{margin:0 0 16px;padding:11px 14px;border-radius:14px;border:1px solid rgba(108,224,138,.32);background:rgba(108,224,138,.08);color:var(--cream);font-size:.86rem;font-weight:600;text-align:center}
.pack-tiers{width:100%;border-collapse:collapse;margin-top:12px;font-size:.85rem}
.pack-tiers td{padding:7px 10px;border-top:1px solid var(--line)}
.pack-tiers tr:first-child td{border-top:0}
.pack-tiers td:last-child{text-align:right;font-weight:700;color:var(--ok)}
.summary-list{margin:10px 0 0;padding:10px 12px;border-radius:12px;background:rgba(14,22,32,.55);border:1px solid rgba(108,224,138,.3);display:grid;gap:4px;font-size:.9rem;color:var(--cream)}
.summary-row{display:flex;justify-content:space-between;gap:12px}
.summary-row.total{padding-top:6px;margin-top:4px;border-top:1px solid var(--line);font-size:1rem;font-weight:800;color:var(--ok)}
.price{font-size:1.18rem;font-weight:800;color:var(--coral)}
.prod-title{margin:0;font-size:1.08rem;font-weight:700}
.prod-desc{margin:0;color:var(--muted);font-size:.88rem;flex:1}
.btn{display:inline-block;text-align:center;padding:12px 16px;font-size:.95rem;font-weight:800;border-radius:14px;text-decoration:none;cursor:pointer;border:0}
.btn.primary{color:var(--navy);background:var(--coral);box-shadow:0 8px 22px rgba(237,92,69,.3)}
.btn.secondary{color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line)}
.btn.wa{color:var(--wa);background:rgba(37,211,102,.1);border:1px solid rgba(37,211,102,.45)}
.btn.ig{color:#FF7AA8;background:rgba(225,48,108,.12);border:1px solid rgba(225,48,108,.45)}
.btn.full{display:block;width:100%}
.detail-grid{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:20px;align-items:start}
@media (max-width:640px){.detail-grid{grid-template-columns:1fr}}
.cod-note{margin:12px 0 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(239,232,218,.25);background:rgba(14,22,32,.55);font-size:.86rem;color:var(--cream)}
.recap-line{margin:0 0 14px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:rgba(14,22,32,.48);font-size:.9rem}
.tier-bar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.tier-pill{padding:6px 12px;border-radius:999px;font-size:.82rem;font-weight:700;background:rgba(108,224,138,.1);border:1px solid rgba(108,224,138,.35);color:var(--ok)}
.notice{padding:14px 16px;border-radius:16px;margin:0 0 18px;font-weight:600;border:1px solid var(--line)}
.notice.ok{color:var(--ok);border-color:rgba(108,224,138,.45);background:rgba(108,224,138,.1)}
.notice.err{color:var(--err);border-color:rgba(255,142,122,.45);background:rgba(255,142,122,.1)}
.form-card{margin-top:18px}
.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
.field{margin-bottom:12px}
label{display:block;font-size:.86rem;font-weight:600;color:var(--cream);margin:0 0 5px}
input,select,textarea{display:block;width:100%;padding:12px 13px;font-size:.98rem;color:var(--cream);background:rgba(14,22,32,.75);
border:1px solid var(--line);border-radius:13px;outline:none;font-family:inherit}
input:focus,select:focus,textarea:focus{border-color:var(--coral);box-shadow:0 0 0 3px rgba(237,92,69,.28)}
.dm-box{margin-top:18px;padding-top:16px;border-top:1px solid var(--line)}
.dm-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.muted{color:var(--muted);font-size:.88rem}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.back{display:inline-block;margin:0 0 14px;font-size:.88rem;color:var(--muted);text-decoration:none}
.back:hover{color:var(--cream)}
.empty{text-align:center;padding:34px 20px}
a:focus-visible,button:focus-visible{outline:2px solid var(--cream);outline-offset:2px}
footer.foot{margin-top:26px;text-align:center;font-size:.82rem;color:var(--muted)}
footer.foot a{color:var(--muted)}
`;

function layout(title: string, body: string, opts: { detail?: boolean } = {}): string {
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0E1620">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main${opts.detail ? ' class="detail"' : ""}>
<header class="top">
<a class="brand" href="/boutique">${ATHAR_LOGO}<span>Athar · Boutique</span></a>
<a class="nav-link" href="/mes-cartes">Mes cartes fidélité</a>
</header>
${body}
<footer class="foot"><a href="/confidentialite">Confidentialité</a></footer>
</main></body>
</html>`;
}

function renderProductCard(p: ShopProduct): string {
  const catLabel = SHOP_CATEGORY_LABELS[p.category] ?? p.category;
  const shortDesc =
    p.description.length > 120 ? `${p.description.slice(0, 117)}…` : p.description;
  const imgCountBadge =
    p.image_count && p.image_count > 1
      ? ` <span class="badge pack">${escapeHtml(p.image_count)} planches</span>`
      : "";
  const promoBadge = p.promo_label
    ? ` <span class="badge promo" dir="auto">${escapeHtml(p.promo_label)}</span>`
    : "";
  const compareAtHtml =
    p.compare_at_price_millimes && p.compare_at_price_millimes > p.price_millimes
      ? `<span class="price-strike" dir="ltr">${escapeHtml(formatMillimes(p.compare_at_price_millimes))}</span>`
      : "";

  return `<article class="card prod-card">
<a href="/boutique/${encodeURIComponent(p.id)}">
<img class="prod-img" src="/boutique/images/${encodeURIComponent(p.id)}" alt="${escapeHtml(p.title)}" loading="lazy">
</a>
<div class="prod-meta">
<div><span class="badge">${escapeHtml(p.format)}</span> <span class="badge">${escapeHtml(catLabel)}</span>${imgCountBadge}${promoBadge}</div>
<span class="price-wrap">${compareAtHtml}<span class="price" dir="ltr">${escapeHtml(formatMillimes(p.price_millimes))}</span></span>
</div>
<h2 class="prod-title" dir="auto">${escapeHtml(p.title)}</h2>
${shortDesc ? `<p class="prod-desc" dir="auto">${escapeHtml(shortDesc)}</p>` : `<p class="prod-desc"></p>`}
<a class="btn primary full" href="/boutique/${encodeURIComponent(p.id)}">Voir &amp; Commander</a>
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
${activeCategory ? `<p style="margin-top:14px"><a class="btn secondary" href="/boutique">Voir tout le catalogue</a></p>` : ""}
</section>`;

  return layout(
    "Boutique Athar — Dessins & Coloriages",
    `<div class="offers-strip">Livraison 8 DT partout en Tunisie · GRATUITE dès 2 packs ou dès 42 DT · -10 % dès 3 packs</div>
<section class="hero">
<h1>Boutique Athar</h1>
<p>Dessins et packs de coloriage originaux livrés partout en Tunisie. Paiement à la livraison ou commande directe par DM.</p>
</section>
<section class="bundle-cta">
<div>
<h2>Composer mon pack sur mesure</h2>
<p>Choisissez entre ${MIN_BUNDLE_ITEMS} et ${MAX_BUNDLE_ITEMS} planches : -10 % dès 3 planches, -15 % dès 5 planches.</p>
</div>
<a class="btn primary" href="/boutique/pack-sur-mesure">Composer mon pack sur mesure</a>
</section>
<nav class="filters" aria-label="Filtrer par catégorie">${filterPills}</nav>
${content}`,
  );
}

/** Public product detail + zero-JS gallery + COD checkout + single DM block. */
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
<p class="muted" style="margin:0">Vous préférez commander par message direct ?</p>
<div class="dm-row">
${waDmUrl ? `<a class="btn wa" href="${escapeHtml(waDmUrl)}" target="_blank" rel="noopener noreferrer">Commander sur WhatsApp</a>` : ""}
${igDmUrl ? `<a class="btn ig" href="${escapeHtml(igDmUrl)}" target="_blank" rel="noopener noreferrer">Commander par DM Instagram</a>` : ""}
</div>
</div>`
      : "";

  const packCountBadge =
    images.length > 1
      ? ` <span class="badge pack">${escapeHtml(images.length)} planches</span>`
      : "";
  const promoBadge = product.promo_label
    ? ` <span class="badge promo" dir="auto">${escapeHtml(product.promo_label)}</span>`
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
      : `<p class="muted" style="margin:8px 0 0">Livraison : 8 DT partout en Tunisie (GRATUITE dès 42 DT).</p>`;

  return layout(
    `${product.title} — Boutique Athar`,
    `<a class="back" href="/boutique">← Retour à la boutique</a>
${confirmedBanner}
${errBanner}

<section class="card">
<div class="detail-grid">
<div>
<img class="prod-img" src="${mainImgSrc}" alt="${escapeHtml(product.title)}">
${galleryStrip}
</div>
<div>
<div class="prod-meta" style="margin-bottom:8px">
<div><span class="badge">${escapeHtml(product.format)}</span> <span class="badge">${escapeHtml(catLabel)}</span>${packCountBadge}${promoBadge}</div>
<span class="price-wrap">${compareAtHtml}<span class="price" dir="ltr">${escapeHtml(priceLabel)}</span></span>
</div>
<h1 style="margin:0 0 10px;font-size:1.4rem" dir="auto">${escapeHtml(product.title)}</h1>
${product.description ? `<p class="muted" style="margin:0 0 12px" dir="auto">${escapeHtml(product.description)}</p>` : ""}
<p class="cod-note"><strong>Paiement à la livraison (COD)</strong> — Confirmation par téléphone/WhatsApp avant expédition.</p>
${packTiersHtml}
</div>
</div>
</section>

<section class="card form-card" id="commander">
<h2 style="margin:0 0 10px;font-size:1.12rem">Commander cet article (Paiement à la livraison)</h2>
<p class="recap-line" dir="ltr">Tarif : <strong>${escapeHtml(qtyNum)} × ${escapeHtml(priceLabel)}</strong> = <strong>${escapeHtml(formatMillimes(product.price_millimes * qtyNum))}</strong> <span class="muted">(calculé selon la quantité choisie ci-dessous)</span></p>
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
</section>`,
    { detail: true },
  );
}

/** Zero-JS custom bundle composer (GET/POST /boutique/pack-sur-mesure). */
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
<p class="muted" style="margin:0">Vous préférez composer votre pack directement par message ?</p>
<div class="dm-row">
<a class="btn wa" href="${escapeHtml(waDmUrl)}" target="_blank" rel="noopener noreferrer">Composer ce pack sur WhatsApp</a>
</div>
</div>`
    : "";

  const body =
    products.length === 0
      ? `<section class="card empty">
<h2>Aucun article disponible pour composer un pack</h2>
<p class="muted">Revenez très bientôt dès l'ajout de nouvelles planches dans la boutique.</p>
</section>`
      : `<section class="card">
<form method="post" action="/boutique/pack-sur-mesure">
<input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}">
<div class="hp" aria-hidden="true">
<label for="website">Site web</label>
<input id="website" name="website" type="text" tabindex="-1" autocomplete="off" value="">
</div>

<div class="field" style="max-width:240px">
<label for="bundle_format">Format des planches</label>
<select id="bundle_format" name="bundle_format" required>${formatOptions}</select>
</div>

<h2 style="margin:12px 0 6px;font-size:1.05rem">1. Choisissez vos planches (${MIN_BUNDLE_ITEMS} à ${MAX_BUNDLE_ITEMS} au total)</h2>
<p class="muted" style="margin:0 0 10px">Indiquez la quantité souhaitée (0 à ${MAX_BUNDLE_ITEM_QTY}) pour chaque article.</p>

<div class="bundle-grid">
${products
  .map((p) => {
    const qty = quantities[p.id] ?? 0;
    const catLabel = SHOP_CATEGORY_LABELS[p.category] ?? p.category;
    return `<article class="bundle-item">
<img src="/boutique/images/${encodeURIComponent(p.id)}" alt="${escapeHtml(p.title)}" loading="lazy">
<div><strong dir="auto">${escapeHtml(p.title)}</strong></div>
<div class="prod-meta"><span class="muted">${escapeHtml(catLabel)}</span><strong class="price" style="font-size:.98rem" dir="ltr">${escapeHtml(formatMillimes(p.price_millimes))}</strong></div>
<div>
<label for="qty_${escapeHtml(p.id)}">Quantité (0–${MAX_BUNDLE_ITEM_QTY})</label>
<input id="qty_${escapeHtml(p.id)}" name="qty_${escapeHtml(p.id)}" type="number" dir="ltr" inputmode="numeric" min="0" max="${MAX_BUNDLE_ITEM_QTY}" value="${escapeHtml(qty)}">
</div>
</article>`;
  })
  .join("")}
</div>

<h2 style="margin:18px 0 12px;font-size:1.05rem">2. Vos coordonnées de livraison (Paiement à la livraison)</h2>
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
</form>
${dmSection}
</section>`;

  return layout(
    "Composer mon pack sur mesure — Boutique Athar",
    `<a class="back" href="/boutique">← Retour à la boutique</a>
<section class="hero">
<h1>Composer mon pack sur mesure</h1>
<p>Sélectionnez entre ${MIN_BUNDLE_ITEMS} et ${MAX_BUNDLE_ITEMS} planches parmi nos créations. La remise est calculée automatiquement à la validation.</p>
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
    { detail: false },
  );
}

/** Generic dark-theme message page for /boutique (403, 404, 429). */
export function shopMessageView(title: string, text: string): string {
  return layout(
    `${title} — Boutique Athar`,
    `<section class="card empty">
<h1>${escapeHtml(title)}</h1>
<p class="muted">${escapeHtml(text)}</p>
<p style="margin-top:16px"><a class="btn secondary" href="/boutique">Retour à la boutique</a></p>
</section>`,
    { detail: true },
  );
}
