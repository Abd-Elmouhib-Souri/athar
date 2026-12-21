// Shared Dark Ambient & Glassmorphism design tokens, sticky public navigation,
// back pill, editorial shop bridge, and Athar brand mark (pure HTML/CSS/SVG,
// zero client JavaScript).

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

// Stylized Athar "a" mark: cream ring and stem with coral core (inline SVG).
export const ATHAR_MARK_SVG = `<svg class="athar-mark" viewBox="0 0 88 104" width="24" height="28" aria-hidden="true"><circle cx="44" cy="56" r="25" fill="none" stroke="#EFE8DA" stroke-width="13"/><rect x="62" y="22" width="13" height="64" rx="6.5" fill="#EFE8DA"/><circle cx="44" cy="56" r="11" fill="#EF5B44"/></svg>`;

// Subtle oversized watermark mark for customer footers.
const ATHAR_WATERMARK_SVG = `<svg class="wm-glyph" viewBox="0 0 88 104" width="38" height="44" aria-hidden="true"><circle cx="44" cy="56" r="25" fill="none" stroke="currentColor" stroke-width="11"/><rect x="62" y="22" width="11" height="64" rx="5.5" fill="currentColor"/><circle cx="44" cy="56" r="10" fill="#EF5B44"/></svg>`;

// Inline 16x16 navigation icons (zero external requests).
const ICON_SHOP = `<svg class="nav-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>`;

const ICON_BUNDLE = `<svg class="nav-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`;

const ICON_CARDS = `<svg class="nav-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="3"/><circle cx="8.5" cy="12" r="2.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="12" r="2.2"/></svg>`;

const ICON_ARROW_LEFT = `<svg class="back-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;

/**
 * Shared Dark Ambient & Glassmorphism stylesheet for all public pages
 * (/boutique, /boutique/[productId], /boutique/pack-sur-mesure, /mes-cartes,
 * /s/[token], /, /confidentialite).
 */
export const PUBLIC_THEME_CSS = `
:root{
  --bg-top:#080d14;
  --bg-bottom:#0d1520;
  --cream:#F3EDE2;
  --text:#EDE8DF;
  --muted:#95A2B3;
  --coral:#EF5B44;
  --coral-hi:#F26449;
  --coral-lo:#E04A32;
  --glass:rgba(255,255,255,0.045);
  --glass-solid:rgba(17,25,38,0.92);
  --line:rgba(255,255,255,0.11);
  --line-soft:rgba(255,255,255,0.08);
  --ok:#34D399;
  --err:#FF8E7A;
  --wa:#34D399;
  --ig:#FF7AA8;
  color-scheme:dark;
}
*{box-sizing:border-box}
html{background:#080d14}
body{
  margin:0;
  min-height:100vh;
  color:var(--text);
  line-height:1.5;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
  background-color:#080d14;
  background-image:
    radial-gradient(60% 45% at 15% 5%,rgba(239,91,68,0.22),transparent 70%),
    radial-gradient(55% 45% at 88% 88%,rgba(22,108,134,0.24),transparent 70%),
    linear-gradient(180deg,#080d14 0%,#0d1520 100%);
  background-attachment:fixed;
  background-repeat:no-repeat;
}
a{color:var(--cream)}
a:focus-visible,button:focus-visible{outline:2px solid var(--cream);outline-offset:2px}
.page-shell{padding:22px 16px 52px}
.card{
  position:relative;
  padding:22px 20px;
  border-radius:22px;
  border:1px solid var(--line);
  background:var(--glass-solid);
  box-shadow:0 18px 42px rgba(0,0,0,0.35);
}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
  .card{
    background:var(--glass);
    -webkit-backdrop-filter:blur(14px);
    backdrop-filter:blur(14px);
  }
}
.pub-nav{
  position:sticky;
  top:0;
  z-index:30;
  background:rgba(8,13,20,0.88);
  border-bottom:1px solid var(--line-soft);
}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
  .pub-nav{
    background:rgba(8,13,20,0.78);
    -webkit-backdrop-filter:blur(16px);
    backdrop-filter:blur(16px);
  }
}
.pub-nav-inner{
  max-width:940px;
  margin:0 auto;
  padding:11px 16px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  flex-wrap:wrap;
}
.pub-brand{
  display:inline-flex;
  align-items:center;
  gap:9px;
  font-weight:800;
  font-size:1rem;
  letter-spacing:0.03em;
  text-decoration:none;
  color:#ffffff;
}
.pub-links{
  display:flex;
  align-items:center;
  gap:6px;
  flex-wrap:wrap;
}
.pub-link{
  display:inline-flex;
  align-items:center;
  gap:6px;
  padding:7px 13px;
  border-radius:999px;
  font-size:0.84rem;
  font-weight:700;
  text-decoration:none;
  color:var(--muted);
  background:rgba(255,255,255,0.035);
  border:1px solid transparent;
  transition:background 0.16s ease,border-color 0.16s ease,color 0.16s ease;
}
.pub-link:hover{
  color:#ffffff;
  background:rgba(255,255,255,0.08);
  border-color:rgba(255,255,255,0.12);
}
.pub-link.active{
  color:#ffffff;
  background:rgba(239,91,68,0.18);
  border-color:rgba(239,91,68,0.45);
}
.nav-ico{flex:none;opacity:0.92}
@media (max-width:640px){
  .pub-nav-inner{justify-content:center;padding:10px 12px;gap:8px}
  .pub-links{justify-content:center;width:100%}
  .pub-link{padding:7px 11px;font-size:0.8rem;gap:5px}
}
.back-pill{
  display:inline-flex;
  align-items:center;
  gap:7px;
  margin:0 0 16px;
  padding:7px 14px;
  border-radius:999px;
  font-size:0.84rem;
  font-weight:700;
  text-decoration:none;
  color:var(--cream);
  background:rgba(255,255,255,0.05);
  border:1px solid rgba(255,255,255,0.12);
  transition:background 0.15s ease,border-color 0.15s ease,transform 0.15s ease;
}
.back-pill:hover{
  background:rgba(255,255,255,0.1);
  border-color:rgba(255,255,255,0.22);
  transform:translateY(-1px);
}
.back-ico{flex:none}
.btn{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:8px;
  text-align:center;
  padding:12px 17px;
  font-size:0.95rem;
  font-weight:800;
  border-radius:14px;
  text-decoration:none;
  cursor:pointer;
  border:0;
  transition:transform 0.15s ease,filter 0.15s ease,box-shadow 0.15s ease,background 0.15s ease,border-color 0.15s ease;
}
.btn.primary{
  color:#ffffff;
  background:linear-gradient(135deg,#f26449 0%,#e04a32 100%);
  box-shadow:0 8px 24px rgba(239,91,68,0.30);
}
.btn.primary:hover{
  transform:translateY(-1px);
  filter:brightness(1.06);
  box-shadow:0 10px 28px rgba(239,91,68,0.40);
}
.btn.secondary{
  color:var(--cream);
  background:rgba(255,255,255,0.06);
  border:1px solid var(--line);
}
.btn.secondary:hover{
  background:rgba(255,255,255,0.11);
  border-color:rgba(255,255,255,0.22);
  transform:translateY(-1px);
}
.btn.wa{
  color:#34d399;
  background:rgba(16,185,129,0.14);
  border:1px solid rgba(16,185,129,0.42);
}
.btn.wa:hover{
  background:rgba(16,185,129,0.22);
  border-color:rgba(52,211,153,0.65);
  transform:translateY(-1px);
}
.btn.ig{
  color:#FF7AA8;
  background:rgba(225,48,108,0.14);
  border:1px solid rgba(225,48,108,0.42);
}
.btn.ig:hover{
  background:rgba(225,48,108,0.22);
  transform:translateY(-1px);
}
.btn.full{display:flex;width:100%}
input,select,textarea{
  display:block;
  width:100%;
  padding:12px 13px;
  font-size:0.98rem;
  color:var(--cream);
  background:rgba(8,13,20,0.65);
  border:1px solid rgba(255,255,255,0.12);
  border-radius:13px;
  outline:none;
  font-family:inherit;
  transition:border-color 0.15s ease,box-shadow 0.15s ease;
}
input::placeholder,textarea::placeholder{color:#667587}
input:focus,select:focus,textarea:focus{
  border-color:#ef5b44;
  box-shadow:0 0 0 3px rgba(239,91,68,0.22);
}
.shop-promo{
  margin:16px 0 0;
  padding:15px 16px;
  border-radius:18px;
  border:1px solid rgba(239,91,68,0.32);
  background:linear-gradient(135deg,rgba(239,91,68,0.11),rgba(255,255,255,0.03));
  text-align:left;
}
.shop-promo strong{display:block;font-size:0.94rem;color:#ffffff;margin-bottom:3px}
.shop-promo p{margin:0 0 11px;font-size:0.84rem;color:var(--muted)}
.shop-promo-links{display:flex;flex-wrap:wrap;gap:8px}
.shop-promo-btn{
  display:inline-flex;
  align-items:center;
  padding:8px 14px;
  border-radius:11px;
  font-size:0.83rem;
  font-weight:700;
  text-decoration:none;
  color:#ffffff;
  background:linear-gradient(135deg,#f26449 0%,#e04a32 100%);
  box-shadow:0 6px 16px rgba(239,91,68,0.26);
  transition:transform 0.15s ease,filter 0.15s ease;
}
.shop-promo-btn:hover{transform:translateY(-1px);filter:brightness(1.06)}
.shop-promo-btn.alt{
  color:var(--cream);
  background:rgba(255,255,255,0.07);
  border:1px solid var(--line);
  box-shadow:none;
}
.shop-promo-btn.alt:hover{background:rgba(255,255,255,0.12)}
.athar-wm{
  margin:28px 0 0;
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:4px;
  color:rgba(255,255,255,0.34);
  font-size:0.78rem;
  letter-spacing:0.03em;
}
.athar-wm .wm-glyph{opacity:0.28}
.muted{color:var(--muted);font-size:0.88rem}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
`;

/**
 * Sticky glassmorphism navigation shared across /boutique, /boutique/[productId],
 * /boutique/pack-sur-mesure, and /mes-cartes.
 */
export function renderPublicNav(opts: { active: PublicNavTab }): string {
  const item = (tab: PublicNavTab, href: string, icon: string, label: string) => {
    const isActive = opts.active === tab;
    const cls = isActive ? "pub-link active" : "pub-link";
    const aria = isActive ? ' aria-current="page"' : "";
    return `<a class="${cls}" href="${href}"${aria}>${icon}<span>${escapeHtml(label)}</span></a>`;
  };

  return `<header class="pub-nav">
<div class="pub-nav-inner">
<a class="pub-brand" href="/boutique">${ATHAR_MARK_SVG}<span>Athar</span></a>
<nav class="pub-links" aria-label="Navigation principale">
${item("boutique", "/boutique", ICON_SHOP, "Boutique")}
${item("custom", "/boutique/pack-sur-mesure", ICON_BUNDLE, "Pack sur mesure")}
${item("cards", "/mes-cartes", ICON_CARDS, "Mes cartes")}
</nav>
</div>
</header>`;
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

/** Discreet footer watermark ("a" glyph + "propulsé par Athar"). */
export function renderAtharWatermark(): string {
  return `<footer class="athar-wm" aria-label="Propulsé par Athar">${ATHAR_WATERMARK_SVG}<span>propulsé par Athar</span></footer>`;
}
