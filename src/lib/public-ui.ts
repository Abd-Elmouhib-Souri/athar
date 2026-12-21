// Shared "Athar — Éditorial Épuré" design tokens, calligraphic inline SVG
// logotype, minimalist sticky navigation, Noir Encre footer, back pill, and
// loyalty-to-shop bridge (100% CSS + inline SVG, zero client JavaScript).

import { buildCustomBundleDmWhatsAppUrl, buildShopInstagramUrl } from "./shop";

export type PublicNavTab = "boutique" | "custom" | "cards";

/** Escapes dynamic values before interpolating them into HTML markup. */
export function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Calligraphic lowercase "a" monogram in Noir Encre (#12161A) crossed by a fine
// Or Sable (#C6922C) golden curve (inline SVG, zero external requests).
export const ATHAR_MARK_SVG = `<svg class="athar-monogram" viewBox="0 0 44 44" width="30" height="30" aria-hidden="true"><path d="M13 15.5c2.2-3.4 6.1-5.2 10.6-5.2 6.4 0 10.2 3.4 10.2 9.4v12.8c0 2.1.7 3 2 3.2v1.6c-1.1.3-2.3.5-3.4.5-2.6 0-4.3-1.4-4.7-4.1-2.3 2.7-5.6 4.2-9.4 4.2-4.8 0-8.4-3-8.4-7.6 0-5.4 4.5-8.4 12.1-9.3l5.7-.7v-1.2c0-3.7-2.2-5.8-5.9-5.8-3.2 0-5.4 1.3-6.4 3.7l-2.4-1.5zm14.7 7.6-4.9.6c-4.7.6-6.9 2.3-6.9 5.5 0 2.7 2 4.5 4.8 4.5 3.8 0 7-2.8 7-6.8v-3.8z" fill="#12161A"/><path d="M5.5 31.5C13.8 25.2 25.4 18.6 39 14.2" fill="none" stroke="#C6922C" stroke-width="2.2" stroke-linecap="round"/></svg>`;

// Light variant of the monogram for the Noir Encre (#12161A) footer.
const ATHAR_MARK_LIGHT_SVG = `<svg class="athar-monogram" viewBox="0 0 44 44" width="28" height="28" aria-hidden="true"><path d="M13 15.5c2.2-3.4 6.1-5.2 10.6-5.2 6.4 0 10.2 3.4 10.2 9.4v12.8c0 2.1.7 3 2 3.2v1.6c-1.1.3-2.3.5-3.4.5-2.6 0-4.3-1.4-4.7-4.1-2.3 2.7-5.6 4.2-9.4 4.2-4.8 0-8.4-3-8.4-7.6 0-5.4 4.5-8.4 12.1-9.3l5.7-.7v-1.2c0-3.7-2.2-5.8-5.9-5.8-3.2 0-5.4 1.3-6.4 3.7l-2.4-1.5zm14.7 7.6-4.9.6c-4.7.6-6.9 2.3-6.9 5.5 0 2.7 2 4.5 4.8 4.5 3.8 0 7-2.8 7-6.8v-3.8z" fill="#FAFAF9"/><path d="M5.5 31.5C13.8 25.2 25.4 18.6 39 14.2" fill="none" stroke="#C6922C" stroke-width="2.2" stroke-linecap="round"/></svg>`;

// Subtle monogram watermark for customer loyalty footers.
const ATHAR_WATERMARK_SVG = `<svg class="wm-glyph" viewBox="0 0 44 44" width="34" height="34" aria-hidden="true"><path d="M13 15.5c2.2-3.4 6.1-5.2 10.6-5.2 6.4 0 10.2 3.4 10.2 9.4v12.8c0 2.1.7 3 2 3.2v1.6c-1.1.3-2.3.5-3.4.5-2.6 0-4.3-1.4-4.7-4.1-2.3 2.7-5.6 4.2-9.4 4.2-4.8 0-8.4-3-8.4-7.6 0-5.4 4.5-8.4 12.1-9.3l5.7-.7v-1.2c0-3.7-2.2-5.8-5.9-5.8-3.2 0-5.4 1.3-6.4 3.7l-2.4-1.5zm14.7 7.6-4.9.6c-4.7.6-6.9 2.3-6.9 5.5 0 2.7 2 4.5 4.8 4.5 3.8 0 7-2.8 7-6.8v-3.8z" fill="currentColor"/><path d="M5.5 31.5C13.8 25.2 25.4 18.6 39 14.2" fill="none" stroke="#C6922C" stroke-width="2.2" stroke-linecap="round"/></svg>`;

const ICON_ARROW_LEFT = `<svg class="back-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;

/** Renders the inline SVG monogram + calligraphic serif wordmark "a Athar". */
export function renderBrandLockup(variant: "dark" | "light" = "dark"): string {
  const mark = variant === "light" ? ATHAR_MARK_LIGHT_SVG : ATHAR_MARK_SVG;
  return `<span class="brand-lockup">${mark}<span class="brand-wordmark">Athar</span></span>`;
}

/**
 * Official "Athar — Éditorial Épuré" stylesheet shared across all public pages
 * (/boutique, /boutique/[productId], /boutique/pack-sur-mesure, /mes-cartes,
 * /s/[token], /, /confidentialite).
 */
export const PUBLIC_THEME_CSS = `
:root{
  --athar-canvas:#EFECE6;
  --athar-surface:#FAFAF9;
  --athar-surface-pure:#FFFFFF;
  --athar-border:#E5E0D8;
  --athar-border-strong:#D6CFC5;
  --athar-ink:#12161A;
  --athar-muted:#5C6268;
  --athar-gold:#C6922C;
  --athar-terracotta:#E2583E;
  --athar-terracotta-hover:#C9472F;
  --athar-ok:#157A4E;
  --athar-ok-bg:#ECF8F2;
  --athar-ok-border:#B7E4CE;
  --athar-err:#B42318;
  --athar-err-bg:#FEF3F2;
  --athar-err-border:#FECDCA;
  --athar-wa:#128C7E;
  --athar-wa-bg:#EEF9F5;
  --athar-wa-border:#B7E4D4;
  --athar-ig:#B91C66;
  --athar-ig-bg:#FDF2F8;
  --athar-ig-border:#FBCFE8;
  --font-serif:Georgia,"Iowan Old Style","Times New Roman",serif;
  --font-sans:system-ui,-apple-system,"Segoe UI",sans-serif;
  --shadow-soft:0 6px 20px rgba(18,22,26,0.05);
  color-scheme:light;
}
*{box-sizing:border-box}
html{background:var(--athar-canvas)}
body{
  margin:0;
  min-height:100vh;
  display:flex;
  flex-direction:column;
  background:var(--athar-canvas);
  color:var(--athar-ink);
  font-family:var(--font-sans);
  line-height:1.52;
  -webkit-font-smoothing:antialiased;
}
a{color:var(--athar-ink)}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{
  outline:2px solid var(--athar-gold);
  outline-offset:2px;
}
.page-shell{
  flex:1;
  padding:28px 18px 56px;
}
.card{
  position:relative;
  padding:24px 22px;
  border-radius:16px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface);
  box-shadow:var(--shadow-soft);
}
.brand-lockup{
  display:inline-flex;
  align-items:center;
  gap:8px;
}
.athar-monogram{flex:none;display:block}
.brand-wordmark{
  font-family:var(--font-serif);
  font-style:italic;
  font-weight:600;
  font-size:1.38rem;
  letter-spacing:0.01em;
  line-height:1;
}
.pub-nav{
  position:sticky;
  top:0;
  z-index:30;
  background:var(--athar-surface);
  border-bottom:1px solid var(--athar-border);
}
.pub-nav-inner{
  max-width:1080px;
  margin:0 auto;
  padding:13px 20px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:16px;
  flex-wrap:wrap;
}
.pub-brand{
  display:inline-flex;
  align-items:center;
  text-decoration:none;
  color:var(--athar-ink);
}
.pub-links{
  display:flex;
  align-items:center;
  gap:24px;
  flex-wrap:wrap;
}
.pub-link{
  display:inline-flex;
  align-items:center;
  padding:5px 2px 6px;
  font-size:0.92rem;
  font-weight:500;
  text-decoration:none;
  color:var(--athar-muted);
  border-bottom:2px solid transparent;
  transition:color 0.15s ease,border-color 0.15s ease;
}
.pub-link:hover{color:var(--athar-ink)}
.pub-link.active{
  color:var(--athar-ink);
  font-weight:700;
  border-bottom:2px solid var(--athar-gold);
}
@media (max-width:640px){
  .pub-nav-inner{
    padding:11px 14px;
    gap:10px;
    justify-content:center;
  }
  .pub-links{
    width:100%;
    justify-content:center;
    gap:18px;
  }
  .pub-link{font-size:0.86rem;padding:4px 2px 5px}
}
.back-pill{
  display:inline-flex;
  align-items:center;
  gap:7px;
  margin:0 0 18px;
  padding:8px 15px;
  border-radius:999px;
  font-size:0.86rem;
  font-weight:600;
  text-decoration:none;
  color:var(--athar-ink);
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
  transition:background 0.15s ease,border-color 0.15s ease;
}
.back-pill:hover{
  background:var(--athar-surface-pure);
  border-color:var(--athar-border-strong);
}
.back-ico{flex:none}
.btn{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:8px;
  text-align:center;
  padding:12px 18px;
  font-size:0.95rem;
  font-weight:700;
  border-radius:12px;
  text-decoration:none;
  cursor:pointer;
  border:1px solid transparent;
  font-family:var(--font-sans);
  transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease,transform 0.15s ease;
}
.btn.primary{
  color:#FFFFFF;
  background:var(--athar-terracotta);
  border-color:var(--athar-terracotta);
}
.btn.primary:hover{
  background:var(--athar-terracotta-hover);
  border-color:var(--athar-terracotta-hover);
  transform:translateY(-1px);
}
.btn.secondary{
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border-color:var(--athar-border-strong);
}
.btn.secondary:hover{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.btn.wa{
  color:var(--athar-wa);
  background:var(--athar-wa-bg);
  border-color:var(--athar-wa-border);
}
.btn.wa:hover{
  background:#DFF3EC;
  border-color:var(--athar-wa);
}
.btn.ig{
  color:var(--athar-ig);
  background:var(--athar-ig-bg);
  border-color:var(--athar-ig-border);
}
.btn.ig:hover{
  background:#FCE7F3;
  border-color:var(--athar-ig);
}
.btn.full{display:flex;width:100%}
input,select,textarea{
  display:block;
  width:100%;
  padding:11px 13px;
  font-size:0.96rem;
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border);
  border-radius:11px;
  outline:none;
  font-family:var(--font-sans);
  transition:border-color 0.15s ease,box-shadow 0.15s ease;
}
input::placeholder,textarea::placeholder{color:#8C9298}
input:focus,select:focus,textarea:focus{
  border-color:var(--athar-gold);
  box-shadow:0 0 0 3px rgba(198,146,44,0.18);
}
.shop-promo{
  margin:18px 0 0;
  padding:16px 18px;
  border-radius:16px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface);
  box-shadow:var(--shadow-soft);
  text-align:left;
}
.shop-promo strong{
  display:block;
  font-family:var(--font-serif);
  font-size:1.02rem;
  color:var(--athar-ink);
  margin-bottom:3px;
}
.shop-promo p{margin:0 0 12px;font-size:0.86rem;color:var(--athar-muted)}
.shop-promo-links{display:flex;flex-wrap:wrap;gap:8px}
.shop-promo-btn{
  display:inline-flex;
  align-items:center;
  padding:8px 14px;
  border-radius:10px;
  font-size:0.84rem;
  font-weight:700;
  text-decoration:none;
  color:#FFFFFF;
  background:var(--athar-terracotta);
  transition:background 0.15s ease;
}
.shop-promo-btn:hover{background:var(--athar-terracotta-hover)}
.shop-promo-btn.alt{
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border-strong);
}
.shop-promo-btn.alt:hover{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.athar-wm{
  margin:28px 0 0;
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:4px;
  color:var(--athar-muted);
  font-size:0.78rem;
  letter-spacing:0.03em;
}
.athar-wm .wm-glyph{opacity:0.45}
.pub-footer{
  margin-top:auto;
  background:var(--athar-ink);
  color:#E5E7EB;
  border-top:2px solid var(--athar-gold);
}
.pub-footer-inner{
  max-width:1080px;
  margin:0 auto;
  padding:34px 20px 28px;
  display:grid;
  grid-template-columns:1.3fr 1fr 1.2fr 1fr;
  gap:24px;
}
@media (max-width:860px){
  .pub-footer-inner{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:520px){
  .pub-footer-inner{grid-template-columns:1fr;gap:20px;padding:28px 16px 24px}
}
.foot-brand-link{
  display:inline-flex;
  align-items:center;
  color:#FAFAF9;
  text-decoration:none;
  margin-bottom:8px;
}
.foot-slogan{
  margin:0;
  font-size:0.86rem;
  color:#B8C0C8;
  line-height:1.5;
}
.foot-col h2{
  margin:0 0 10px;
  font-size:0.76rem;
  font-weight:700;
  text-transform:uppercase;
  letter-spacing:0.08em;
  color:var(--athar-gold);
}
.foot-list{
  list-style:none;
  margin:0;
  padding:0;
  display:grid;
  gap:7px;
  font-size:0.86rem;
  color:#D1D5DB;
}
.foot-list a{
  color:#E5E7EB;
  text-decoration:none;
}
.foot-list a:hover{
  color:#FFFFFF;
  text-decoration:underline;
}
.muted{color:var(--athar-muted);font-size:0.88rem}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
`;

/**
 * Minimalist Blanc Coton sticky navigation shared across /boutique,
 * /boutique/[productId], /boutique/pack-sur-mesure, and /mes-cartes.
 */
export function renderPublicNav(opts: { active: PublicNavTab }): string {
  const item = (tab: PublicNavTab, href: string, label: string) => {
    const isActive = opts.active === tab;
    const cls = isActive ? "pub-link active" : "pub-link";
    const aria = isActive ? ' aria-current="page"' : "";
    return `<a class="${cls}" href="${href}"${aria}>${escapeHtml(label)}</a>`;
  };

  return `<header class="pub-nav">
<div class="pub-nav-inner">
<a class="pub-brand" href="/boutique" aria-label="Athar — Boutique">${renderBrandLockup("dark")}</a>
<nav class="pub-links" aria-label="Navigation principale">
${item("boutique", "/boutique", "Boutique")}
${item("custom", "/boutique/pack-sur-mesure", "Pack sur mesure")}
${item("cards", "/mes-cartes", "Mes cartes")}
</nav>
</div>
</header>`;
}

/**
 * Noir Encre 4-column editorial footer topped with an Or Sable 2px accent rule.
 * Contact links are included only when configured via environment variables.
 */
export function renderPublicFooter(): string {
  const waUrl = buildCustomBundleDmWhatsAppUrl();
  const igUrl = buildShopInstagramUrl();
  const contactItems = [
    waUrl
      ? `<li><a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp</a></li>`
      : "",
    igUrl
      ? `<li><a href="${escapeHtml(igUrl)}" target="_blank" rel="noopener noreferrer">Instagram</a></li>`
      : "",
    `<li>Livraison partout en Tunisie</li>`,
    `<li><a href="/confidentialite">Confidentialité</a></li>`,
  ]
    .filter(Boolean)
    .join("");

  return `<footer class="pub-footer">
<div class="pub-footer-inner">
<div class="foot-col">
<a class="foot-brand-link" href="/boutique" aria-label="Athar">${renderBrandLockup("light")}</a>
<p class="foot-slogan">Emporter l'art chez soi, trait par trait</p>
</div>
<div class="foot-col">
<h2>Navigation</h2>
<ul class="foot-list">
<li><a href="/boutique">Boutique</a></li>
<li><a href="/boutique/pack-sur-mesure">Pack sur mesure</a></li>
<li><a href="/mes-cartes">Mes cartes</a></li>
</ul>
</div>
<div class="foot-col">
<h2>Service Client</h2>
<ul class="foot-list">
<li>Paiement à la livraison (COD)</li>
<li>Livraison 8 DT · Gratuite dès 2 packs</li>
<li>-10 % dès 3 packs</li>
</ul>
</div>
<div class="foot-col">
<h2>Contact</h2>
<ul class="foot-list">
${contactItems}
</ul>
</div>
</div>
</footer>`;
}

/** Discreet pill back button with inline arrow SVG. */
export function renderBackPill(href: string, label: string): string {
  return `<a class="back-pill" href="${escapeHtml(href)}">${ICON_ARROW_LEFT}<span>${escapeHtml(label)}</span></a>`;
}

/** Compact editorial bridge linking loyalty screens to the public online shop. */
export function renderShopPromoAside(): string {
  return `<aside class="shop-promo">
<strong>Emporter ces planches chez soi</strong>
<p>Packs ou pack sur mesure en livraison COD</p>
<div class="shop-promo-links">
<a class="shop-promo-btn" href="/boutique">Voir la boutique</a>
<a class="shop-promo-btn alt" href="/boutique/pack-sur-mesure">Pack sur mesure</a>
</div>
</aside>`;
}

/** Discreet footer watermark ("a" monogram + "propulsé par Athar"). */
export function renderAtharWatermark(): string {
  return `<footer class="athar-wm" aria-label="Propulsé par Athar">${ATHAR_WATERMARK_SVG}<span>propulsé par Athar</span></footer>`;
}
