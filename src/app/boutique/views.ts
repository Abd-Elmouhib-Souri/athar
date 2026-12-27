// Server-rendered mobile-first HTML for the public Athar online shop
// (/boutique, /boutique/[productId], /boutique/pack-sur-mesure):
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
  buildCustomBundleDmInstagramMessage,
  buildShopDmInstagramMessage,
  buildShopInstagramUrl,
  BUNDLE_UNIVERSES,
  CUSTOM_BUNDLE_TIERS,
  DEFAULT_CUSTOM_PACK_SIZE,
  DEFAULT_SHIPPING_MILLIMES,
  detectShopEdition,
  formatMillimes,
  formatShippingLabel,
  FREE_SHIPPING_THRESHOLD_MILLIMES,
  getCustomBundleTierBySize,
  getCustomBundleTierLabel,
  PENCILS_BUMP_MILLIMES,
  SHOP_CATEGORY_LABELS,
  STOREFRONT_SHIPPING_BENEFIT_COPY,
  TUNISIA_GOVERNORATES,
} from "@/lib/shop";

export type ShopProductImage = {
  id: string;
  title?: string;
  universe?: string;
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

export type ShopSheet = {
  image_id: string;
  product_id: string;
  product_title: string;
  position: number;
  title: string;
  universe: string;
};

export type ConfirmedOrderSummary = {
  reference: string;
  tier_code?: string;
  item_count?: number;
  bundle_format?: string;
  subtotal_millimes: number;
  discount_millimes: number;
  include_pencils?: boolean;
  pencils_millimes?: number;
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
  include_pencils?: boolean;
};

export type CustomBundleFormValues = {
  bundle_format?: string;
  pack_size?: number;
  quantities?: Record<string, number>;
  customer_name?: string;
  customer_phone?: string;
  governorate?: string;
  address?: string;
  notes?: string;
  include_pencils?: boolean;
};

const SHOP_CSS = `
main.shop-main{max-width:1100px;margin:0 auto}
main.shop-main.detail{max-width:1020px}
.catalog-hero{
  text-align:center;
  margin:4px auto 20px;
  max-width:700px;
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
  .catalog-hero{margin:0 auto 14px}
  .catalog-hero h1{font-size:1.85rem;margin-bottom:5px}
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
  margin:0 0 12px;
  color:var(--athar-muted);
  font-size:0.96rem;
}
@media (max-width:640px){
  .catalog-sub{font-size:0.86rem;margin-bottom:10px}
}
.offers-pill{
  display:inline-block;
  max-width:100%;
  padding:7px 15px;
  border-radius:999px;
  font-size:0.82rem;
  font-weight:600;
  color:var(--athar-ink);
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
  white-space:nowrap;
}
@media (max-width:480px){
  .offers-pill{
    font-size:12.5px;
    padding:6px 12px;
    white-space:nowrap;
  }
}
.filters{
  display:flex;
  flex-wrap:wrap;
  justify-content:center;
  gap:8px;
  margin:0 0 22px;
}
@media (max-width:640px){
  .filters{gap:6px;margin:0 0 16px}
}
.pill,.univ-pill{
  display:inline-flex;
  align-items:center;
  padding:7px 15px;
  border-radius:999px;
  font-size:0.85rem;
  font-weight:600;
  text-decoration:none;
  cursor:pointer;
  font-family:var(--font-sans);
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border);
  transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;
}
.pill:hover,.univ-pill:hover{border-color:var(--athar-ink)}
.pill.active,.univ-pill.active{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.grid{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  gap:20px;
}
@media (max-width:880px){
  .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
}
@media (max-width:359px){
  .grid{grid-template-columns:1fr;gap:14px}
}
.prod-card{
  display:flex;
  flex-direction:column;
  padding:14px;
  gap:10px;
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
  border-radius:16px;
  box-shadow:var(--shadow-soft);
}
@media (max-width:640px){
  .prod-card{padding:10px;gap:8px;border-radius:14px}
}
.prod-badge-bar{
  min-height:24px;
  display:flex;
  align-items:center;
}
.prod-media{
  display:block;
  border-radius:11px;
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
  padding:8px;
}
@media (max-width:640px){
  .prod-img{padding:5px}
}
.promo-pill{
  display:inline-block;
  padding:3px 10px;
  border-radius:999px;
  font-size:0.72rem;
  font-weight:700;
  letter-spacing:0.02em;
  color:#FFFFFF;
  background:var(--athar-gold);
}
.prod-body{
  display:flex;
  flex-direction:column;
  gap:4px;
  flex:1;
}
.prod-title{
  margin:0;
  font-family:var(--font-serif);
  font-size:1.1rem;
  font-weight:700;
  color:var(--athar-ink);
  line-height:1.25;
}
@media (max-width:640px){
  .prod-title{
    font-size:0.94rem;
    display:-webkit-box;
    -webkit-line-clamp:2;
    -webkit-box-orient:vertical;
    overflow:hidden;
  }
}
.prod-spec{
  margin:0;
  font-size:0.82rem;
  color:var(--athar-muted);
}
@media (max-width:640px){
  .prod-spec{font-size:0.75rem}
}
.price-wrap{
  display:flex;
  align-items:baseline;
  gap:7px;
  margin-top:3px;
}
.price-strike{
  text-decoration:line-through;
  color:var(--athar-muted);
  font-size:0.86rem;
  font-weight:500;
}
.price{
  font-size:1.15rem;
  font-weight:800;
  color:var(--athar-terracotta);
}
@media (max-width:640px){
  .price{font-size:1.02rem}
  .price-strike{font-size:0.78rem}
}
.btn-details{
  display:block;
  width:100%;
  margin-top:2px;
  padding:9px 12px;
  border-radius:10px;
  text-align:center;
  font-size:0.85rem;
  font-weight:700;
  text-decoration:none;
  color:var(--athar-ink);
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border-strong);
  transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;
}
@media (max-width:640px){
  .btn-details{padding:8px 10px;font-size:0.8rem}
}
.btn-details:hover{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.bundle-banner{
  margin:24px 0 0;
  padding:18px 20px;
  border-radius:16px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface);
  box-shadow:var(--shadow-soft);
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:space-between;
  gap:14px;
}
.bundle-banner h2{
  margin:0 0 4px;
  font-family:var(--font-serif);
  font-size:1.18rem;
  color:var(--athar-ink);
}
.bundle-banner p{
  margin:0;
  font-size:0.88rem;
  color:var(--athar-muted);
}
.detail-layout{
  display:grid;
  grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);
  gap:24px;
  align-items:start;
}
@media (max-width:820px){
  .detail-layout{grid-template-columns:1fr;gap:18px}
}
.gallery-card{padding:16px}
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
  font-size:1.68rem;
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
  margin:0 0 16px;
  padding:13px 15px;
  border-radius:12px;
  border:1px solid var(--athar-border);
  background:#F6F3ED;
  display:grid;
  gap:6px;
  font-size:0.9rem;
}
.recap-row{display:flex;justify-content:space-between;gap:12px}
.recap-row[hidden],.is-hidden,[hidden]{display:none!important}
.recap-row .is-free{color:var(--athar-ok)}
.recap-row.total{
  padding-top:7px;
  margin-top:3px;
  border-top:1px solid var(--athar-border);
  font-size:1.02rem;
  font-weight:800;
  color:var(--athar-ink);
}
.recap-note{margin:4px 0 0;font-size:0.78rem;color:var(--athar-muted)}
.bump-card{
  display:flex;
  align-items:flex-start;
  gap:11px;
  margin:0 0 14px;
  padding:12px 13px;
  border-radius:12px;
  border:1.5px dashed var(--athar-gold);
  background:#FCF8EE;
  cursor:pointer;
}
.bump-checkbox{
  flex:none;
  width:20px;
  height:20px;
  margin:2px 0 0;
  accent-color:var(--athar-terracotta);
}
.bump-copy{display:block;min-width:0}
.bump-title{
  display:block;
  font-size:0.88rem;
  font-weight:700;
  color:var(--athar-ink);
  line-height:1.3;
}
.bump-sub{
  display:block;
  margin-top:2px;
  font-size:0.78rem;
  color:var(--athar-muted);
}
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
  margin-top:16px;
  padding-top:15px;
  border-top:1px solid var(--athar-border);
}
.dm-title{margin:0 0 10px;font-size:0.86rem;font-weight:600;color:var(--athar-ink)}
.dm-preview{
  margin:0 0 10px;
  border:1px solid var(--athar-border);
  border-radius:11px;
  background:#F6F3ED;
  overflow:hidden;
}
.dm-preview-toggle{
  list-style:none;
  padding:8px 12px;
  font-size:0.8rem;
  font-weight:600;
  color:var(--athar-muted);
  cursor:pointer;
  display:flex;
  align-items:center;
  justify-content:space-between;
}
.dm-preview-toggle::-webkit-details-marker{display:none}
.dm-preview-toggle::after{content:"▾";font-size:0.8rem}
.dm-preview[open] .dm-preview-toggle::after{content:"▴"}
.dm-preview-text{
  margin:0;
  padding:10px 12px;
  border-top:1px solid var(--athar-border);
  background:var(--athar-surface-pure);
  font-family:var(--font-sans);
  font-size:0.78rem;
  line-height:1.45;
  color:var(--athar-ink);
  white-space:pre-wrap;
  word-break:break-word;
}
.dm-actions{
  display:grid;
  gap:8px;
}
.dm-copy-btn{
  font-size:0.84rem;
  padding:9px 14px;
}
.dm-feedback{
  margin:9px 0 0;
  padding:8px 11px;
  border-radius:10px;
  font-size:0.8rem;
  font-weight:600;
  color:var(--athar-ok);
  background:var(--athar-ok-bg);
  border:1px solid var(--athar-ok-border);
}
.dm-toast{
  position:fixed;
  left:50%;
  bottom:22px;
  transform:translateX(-50%);
  z-index:60;
  width:min(460px,calc(100vw - 28px));
  padding:12px 15px;
  border-radius:13px;
  background:var(--athar-ink);
  color:#FAFAF9;
  border:1px solid var(--athar-gold);
  box-shadow:0 16px 36px rgba(18,22,26,0.28);
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  font-size:0.86rem;
  font-weight:600;
}
@media (max-width:940px){
  .dm-toast{bottom:78px}
}
.sr-copy-area{
  position:fixed;
  top:-9999px;
  left:-9999px;
  opacity:0;
  pointer-events:none;
}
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
.notice.warn{
  color:#8C5A08;
  border-color:#F0D399;
  background:#FFF9EB;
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

/* Custom Build-Your-Own-Pack 3-step Configurator */
.byop-hero{margin:0 0 18px}
.byop-hero h1{
  margin:0 0 6px;
  font-family:var(--font-serif);
  font-size:1.9rem;
  color:var(--athar-ink);
  line-height:1.18;
}
.byop-hero p{margin:0 0 10px;color:var(--athar-muted);font-size:0.94rem;max-width:680px}
@media (max-width:640px){
  .byop-hero h1{font-size:1.55rem}
  .byop-hero p{font-size:0.86rem}
}
.byop-layout{
  display:grid;
  grid-template-columns:minmax(0,1.52fr) minmax(310px,1fr);
  gap:24px;
  align-items:start;
}
@media (max-width:940px){
  .byop-layout{grid-template-columns:1fr;padding-bottom:84px;gap:16px}
}
.byop-main{display:grid;gap:18px}
.step-kicker{
  display:inline-block;
  margin:0 0 4px;
  font-size:0.74rem;
  font-weight:700;
  text-transform:uppercase;
  letter-spacing:0.08em;
  color:var(--athar-gold);
}
.step-heading{
  margin:0 0 5px;
  font-family:var(--font-serif);
  font-size:1.22rem;
  color:var(--athar-ink);
}
.step-sub{margin:0 0 13px;font-size:0.86rem;color:var(--athar-muted)}
.format-bar{
  display:flex;
  align-items:center;
  margin:0 0 14px;
}
.paper-chip{
  display:inline-flex;
  align-items:center;
  padding:8px 13px;
  border-radius:999px;
  font-size:0.82rem;
  font-weight:600;
  white-space:nowrap;
  color:var(--athar-ink);
  background:#F6F3ED;
  border:1px solid var(--athar-border);
}
@media (max-width:480px){
  .paper-chip{padding:7px 11px;font-size:0.78rem}
}
.tier-grid{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  gap:10px;
}
@media (max-width:560px){
  .tier-grid{gap:7px}
}
.tier-card{
  position:relative;
  display:flex;
  flex-direction:column;
  justify-content:space-between;
  gap:4px;
  padding:13px 12px;
  border-radius:14px;
  border:2px solid var(--athar-border);
  background:var(--athar-surface-pure);
  cursor:pointer;
  margin:0;
  text-align:center;
  transition:border-color 0.15s ease,box-shadow 0.15s ease,background 0.15s ease;
}
@media (max-width:560px){
  .tier-card{padding:10px 6px;border-radius:12px;gap:3px}
}
.tier-card:hover{border-color:var(--athar-gold)}
.tier-card.is-selected{
  border-color:var(--athar-ink);
  background:#FCFBF8;
  box-shadow:0 8px 20px rgba(18,22,26,0.09);
}
.tier-radio{
  position:absolute;
  opacity:0;
  width:1px;
  height:1px;
  pointer-events:none;
}
.tier-badge-slot{
  min-height:20px;
  display:flex;
  align-items:center;
  justify-content:center;
}
.tier-name{
  font-family:var(--font-serif);
  font-size:1rem;
  font-weight:700;
  color:var(--athar-ink);
  line-height:1.15;
}
.tier-name-mobile{display:none}
@media (max-width:560px){
  .tier-name-desktop{display:none}
  .tier-name-mobile{display:inline;font-size:0.92rem}
}
.tier-badge{
  display:inline-block;
  padding:2px 8px;
  border-radius:999px;
  font-size:0.68rem;
  font-weight:700;
  white-space:nowrap;
}
@media (max-width:560px){
  .tier-badge{padding:2px 6px;font-size:0.62rem}
}
.tier-badge.gold{color:#FFFFFF;background:var(--athar-gold)}
.tier-badge.free{color:#FFFFFF;background:var(--athar-ok)}
.tier-count{font-size:0.82rem;font-weight:600;color:var(--athar-muted)}
@media (max-width:560px){
  .tier-count{font-size:0.74rem}
}
.tier-price{
  margin-top:2px;
  font-size:1.3rem;
  font-weight:800;
  color:var(--athar-terracotta);
  line-height:1.15;
}
@media (max-width:560px){
  .tier-price{font-size:1.12rem}
}

.univ-bar{
  display:flex;
  flex-wrap:wrap;
  gap:7px;
  margin:0 0 14px;
}
.sheet-grid{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  gap:14px;
}
@media (max-width:680px){
  .sheet-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
}
.sheet-card{
  display:flex;
  flex-direction:column;
  gap:7px;
  padding:10px;
  border-radius:14px;
  border:1.5px solid var(--athar-border);
  background:var(--athar-surface-pure);
  transition:border-color 0.15s ease,box-shadow 0.15s ease;
}
.sheet-card.is-picked{
  border-color:var(--athar-gold);
  box-shadow:0 6px 18px rgba(198,146,44,0.14);
}
.sheet-media{
  position:relative;
  border-radius:10px;
  overflow:hidden;
  background:#FFFFFF;
  border:1px solid var(--athar-border);
}
.sheet-media img{
  display:block;
  width:100%;
  aspect-ratio:3/4;
  object-fit:contain;
  padding:5px;
}
.sheet-picked-badge{
  position:absolute;
  top:6px;
  right:6px;
  padding:2px 8px;
  border-radius:999px;
  font-size:0.74rem;
  font-weight:800;
  color:#FFFFFF;
  background:var(--athar-ink);
}
.sheet-title{
  margin:0;
  font-family:var(--font-serif);
  font-size:0.9rem;
  font-weight:700;
  color:var(--athar-ink);
  line-height:1.25;
  display:-webkit-box;
  -webkit-line-clamp:2;
  -webkit-box-orient:vertical;
  overflow:hidden;
  flex:1;
}
@media (max-width:640px){
  .sheet-title{font-size:13px;line-height:1.25}
}
.stepper{
  display:grid;
  grid-template-columns:38px 1fr 38px;
  align-items:center;
  gap:6px;
  margin-top:2px;
}
.step-btn{
  height:38px;
  border-radius:10px;
  border:1px solid var(--athar-border-strong);
  background:var(--athar-surface);
  color:var(--athar-ink);
  font-size:1.2rem;
  font-weight:700;
  line-height:1;
  cursor:pointer;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  transition:background 0.14s ease,border-color 0.14s ease,color 0.14s ease;
}
.step-btn:hover:not(:disabled){
  background:var(--athar-ink);
  border-color:var(--athar-ink);
  color:#FFFFFF;
}
.step-btn:disabled{
  opacity:0.38;
  cursor:not-allowed;
}
.step-btn.plus{
  background:var(--athar-ink);
  border-color:var(--athar-ink);
  color:#FFFFFF;
}
.step-btn.plus:hover{
  background:var(--athar-terracotta);
  border-color:var(--athar-terracotta);
}
.step-btn.plus.at-limit{
  background:#E7E2D9;
  border-color:#D6CFC5;
  color:var(--athar-muted);
}
.step-count{
  text-align:center;
  font-size:0.94rem;
  font-weight:800;
  color:var(--athar-ink);
}
.bundle-sticky{
  position:sticky;
  top:76px;
}
@media (max-width:940px){
  .bundle-sticky{position:static}
}
.progress-box{
  margin:0 0 14px;
  padding:12px 14px;
  border-radius:12px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface-pure);
}
.progress-label{
  margin:0 0 8px;
  font-size:0.86rem;
  font-weight:700;
  color:var(--athar-ink);
}
.pack-progress{
  display:block;
  width:100%;
  height:9px;
  border:0;
  border-radius:999px;
  overflow:hidden;
  background:#E6E1D8;
  appearance:none;
  -webkit-appearance:none;
}
.pack-progress::-webkit-progress-bar{background:#E6E1D8;border-radius:999px}
.pack-progress::-webkit-progress-value{background:var(--athar-terracotta);border-radius:999px}
.pack-progress::-moz-progress-bar{background:var(--athar-terracotta);border-radius:999px}
.pack-progress.is-complete::-webkit-progress-value{background:var(--athar-ok)}
.pack-progress.is-complete::-moz-progress-bar{background:var(--athar-ok)}
.pack-progress.is-over::-webkit-progress-value{background:var(--athar-err)}
.pack-progress.is-over::-moz-progress-bar{background:var(--athar-err)}

.selected-box{
  margin:0 0 14px;
  padding:12px 14px;
  border-radius:12px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface-pure);
}
.selected-head{
  margin:0 0 8px;
  font-size:0.82rem;
  font-weight:700;
  text-transform:uppercase;
  letter-spacing:0.06em;
  color:var(--athar-muted);
}
.selected-empty{margin:0;font-size:0.86rem;color:var(--athar-muted)}
.selected-list{
  list-style:none;
  margin:0;
  padding:0;
  display:grid;
  gap:6px;
  max-height:190px;
  overflow-y:auto;
}
.sel-row{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:8px;
  padding:6px 8px;
  border-radius:9px;
  background:#F6F3ED;
  font-size:0.86rem;
}
.sel-title{min-width:0;color:var(--athar-ink);word-break:break-word}
.sel-qty{color:var(--athar-terracotta)}
.sel-remove{
  flex:none;
  width:26px;
  height:26px;
  border-radius:999px;
  border:1px solid var(--athar-border-strong);
  background:var(--athar-surface-pure);
  color:var(--athar-muted);
  font-size:1rem;
  font-weight:700;
  line-height:1;
  cursor:pointer;
}
.sel-remove:hover{
  color:var(--athar-err);
  border-color:var(--athar-err);
}
.btn.primary:disabled{
  background:#CFC9BE;
  border-color:#CFC9BE;
  color:#5C6268;
  cursor:not-allowed;
  transform:none;
}

/* Mobile fixed bottom progress bar */
.mobile-sticky-bar{
  display:none;
}
@media (max-width:940px){
  .mobile-sticky-bar{
    position:fixed;
    left:0;
    right:0;
    bottom:0;
    z-index:40;
    display:flex;
    align-items:center;
    justify-content:space-between;
    gap:12px;
    padding:10px 14px;
    background:var(--athar-surface);
    border-top:1px solid var(--athar-border);
    box-shadow:0 -8px 24px rgba(18,22,26,0.1);
  }
  .mobile-bar-meta{flex:1;min-width:0}
  .mobile-bar-top{
    display:flex;
    justify-content:space-between;
    gap:8px;
    font-size:0.8rem;
    font-weight:700;
    margin-bottom:5px;
    color:var(--athar-ink);
  }
  .mobile-bar-btn{
    flex:none;
    padding:10px 15px;
    border-radius:10px;
    border:0;
    font-family:var(--font-sans);
    font-size:0.84rem;
    font-weight:700;
    cursor:pointer;
    color:#FFFFFF;
    background:var(--athar-terracotta);
    transition:background 0.15s ease,color 0.15s ease;
  }
  .mobile-bar-btn:disabled{
    background:#D7D2C8;
    color:#5C6268;
    cursor:not-allowed;
  }
}

/* Non-blocking smart upsell toast */
.upsell-toast{
  position:fixed;
  left:50%;
  bottom:22px;
  transform:translateX(-50%);
  z-index:50;
  width:min(540px,calc(100vw - 28px));
  padding:14px 16px;
  border-radius:14px;
  background:var(--athar-ink);
  color:#FAFAF9;
  border:1px solid var(--athar-gold);
  box-shadow:0 16px 36px rgba(18,22,26,0.28);
}
@media (max-width:940px){
  .upsell-toast{bottom:78px}
}
.upsell-toast-head{
  display:flex;
  align-items:flex-start;
  justify-content:space-between;
  gap:10px;
}
.upsell-toast-text{margin:0;font-size:0.88rem;line-height:1.45}
.upsell-close{
  flex:none;
  width:28px;
  height:28px;
  border-radius:999px;
  border:1px solid rgba(255,255,255,0.22);
  background:transparent;
  color:#E5E7EB;
  font-size:1.1rem;
  cursor:pointer;
}
.upsell-toast-actions{
  display:flex;
  flex-wrap:wrap;
  gap:8px;
  margin-top:10px;
}
.toast-upgrade-btn,.toast-wa-btn{
  display:inline-flex;
  align-items:center;
  padding:8px 14px;
  border-radius:10px;
  font-size:0.84rem;
  font-weight:700;
  cursor:pointer;
  text-decoration:none;
  border:0;
  font-family:var(--font-sans);
}
.toast-upgrade-btn{color:#FFFFFF;background:var(--athar-terracotta)}
.toast-upgrade-btn:hover{background:var(--athar-terracotta-hover)}
.toast-ig-btn{color:#FFFFFF;background:var(--athar-ig)}
.empty{text-align:center;padding:40px 24px}
.empty h1,.empty h2{
  margin:0 0 8px;
  font-family:var(--font-serif);
  color:var(--athar-ink);
}
.empty-actions{margin-top:16px}
.empty-filter{
  margin:10px 0 0;
  padding:20px;
  border-radius:12px;
  text-align:center;
  border:1px dashed var(--athar-border-strong);
  color:var(--athar-muted);
  font-size:0.9rem;
}
`;

function layout(
  title: string,
  body: string,
  opts: { detail?: boolean; activeNav?: PublicNavTab; scriptSrc?: string } = {},
): string {
  const nav = renderPublicNav({ active: opts.activeNav ?? "boutique" });
  const scriptTag = opts.scriptSrc
    ? `\n<script src="${escapeHtml(opts.scriptSrc)}" defer></script>`
    : "";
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
${renderPublicFooter()}${scriptTag}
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

  const promoBadgeBar = p.promo_label
    ? `<div class="prod-badge-bar"><span class="promo-pill" dir="auto">${escapeHtml(p.promo_label)}</span></div>`
    : "";

  const compareAtHtml =
    p.compare_at_price_millimes && p.compare_at_price_millimes > p.price_millimes
      ? `<span class="price-strike" dir="ltr">${escapeHtml(formatMillimes(p.compare_at_price_millimes))}</span>`
      : "";

  return `<article class="prod-card">
${promoBadgeBar}
<a class="prod-media" href="/boutique/${encodeURIComponent(p.id)}">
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
  const tierRow =
    summary.tier_code && summary.tier_code !== "legacy"
      ? `<div class="summary-row"><span>Palier</span><strong>${escapeHtml(getCustomBundleTierLabel(summary.tier_code))}</strong></div>`
      : "";
  const discountRow =
    summary.discount_millimes > 0
      ? `<div class="summary-row"><span>Remise</span><strong dir="ltr">-${escapeHtml(formatMillimes(summary.discount_millimes))}</strong></div>`
      : "";
  const pencilsRow =
    summary.include_pencils || (summary.pencils_millimes ?? 0) > 0
      ? `<div class="summary-row"><span>Boîte de 12 crayons</span><strong dir="ltr">+${escapeHtml(formatMillimes(summary.pencils_millimes ?? PENCILS_BUMP_MILLIMES))}</strong></div>`
      : "";
  return `<div class="summary-list">
${tierRow}
<div class="summary-row"><span>Sous-total</span><strong dir="ltr">${escapeHtml(formatMillimes(summary.subtotal_millimes))}</strong></div>
${discountRow}
${pencilsRow}
<div class="summary-row"><span>Livraison</span><strong dir="ltr">${escapeHtml(formatShippingLabel(summary.shipping_millimes))}</strong></div>
<div class="summary-row total"><span>Total à payer</span><span dir="ltr">${escapeHtml(formatMillimes(summary.total_millimes))}</span></div>
</div>`;
}

/** Public storefront catalog view (GET /boutique) with dynamic non-empty filters. */
export function shopCatalogView(
  products: ShopProduct[],
  activeCategory: string | null,
  availableCategories: readonly string[] = [],
): string {
  const filterPills = [
    `<a class="pill${!activeCategory ? " active" : ""}" href="/boutique">Tous</a>`,
    ...availableCategories.map((cat) => {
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
<div class="offers-pill">${escapeHtml(STOREFRONT_SHIPPING_BENEFIT_COPY)}</div>
</section>
<nav class="filters" aria-label="Filtrer par catégorie">${filterPills}</nav>
${content}
<section class="bundle-banner">
<div>
<h2>Composer mon pack sur mesure</h2>
<p>Pack 5 (24 DT), Pack 10 (36 DT) ou Pack 15 (49 DT · livraison gratuite).</p>
</div>
<a class="btn primary" href="/boutique/pack-sur-mesure">Composer mon pack sur mesure</a>
</section>`,
    { activeNav: "boutique" },
  );
}

function renderInstagramDmBox(igDmUrl: string | null | undefined, initialMessage: string): string {
  if (!igDmUrl) return "";
  return `<div class="dm-box" id="ig-dm-box">
<p class="dm-title">Vous préférez commander par message direct ?</p>
<details class="dm-preview">
<summary class="dm-preview-toggle">Aperçu du récapitulatif DM</summary>
<pre id="ig-dm-preview-text" class="dm-preview-text" dir="auto">${escapeHtml(initialMessage)}</pre>
</details>
<div class="dm-actions">
<button type="button" id="ig-dm-copy-btn" class="btn secondary full dm-copy-btn">Copier le récapitulatif</button>
<a id="ig-dm-link" class="btn ig full" href="${escapeHtml(igDmUrl)}" target="_blank" rel="noopener noreferrer">Commander sur Instagram</a>
</div>
<p id="ig-dm-feedback" class="dm-feedback is-hidden" role="status" aria-live="polite" hidden></p>
</div>`;
}

function renderDmCopyToast(igDmUrl: string | null | undefined): string {
  if (!igDmUrl) return "";
  return `<div id="dm-copy-toast" class="dm-toast is-hidden" role="status" aria-live="polite" hidden>
<span id="dm-copy-toast-text">Message copié — collez-le dans le DM Athar</span>
<button id="dm-copy-toast-close" type="button" class="upsell-close" aria-label="Fermer">×</button>
</div>`;
}

/** Public 2-column product detail + gallery + COD checkout + Instagram DM recap copy. */
export function shopProductView(params: {
  product: ShopProduct;
  images?: ShopProductImage[];
  activeImageId?: string;
  csrfToken: string;
  values?: CodOrderFormValues;
  error?: string;
  confirmedRef?: string;
  confirmedSummary?: ConfirmedOrderSummary;
  igDmUrl?: string | null;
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
  const includePencils = Boolean(v.include_pencils);

  // Server-computed preview totals matching create_shop_order() pricing rules.
  const previewSubtotal = product.price_millimes * qtyNum;
  const previewDiscount =
    product.format === "Pack" && qtyNum >= 3 ? Math.trunc((previewSubtotal * 10) / 100) : 0;
  const previewNet = previewSubtotal - previewDiscount;
  const previewShipping =
    (product.format === "Pack" && qtyNum >= 2) || previewNet >= FREE_SHIPPING_THRESHOLD_MILLIMES
      ? 0
      : DEFAULT_SHIPPING_MILLIMES;
  const previewPencils = includePencils ? PENCILS_BUMP_MILLIMES : 0;
  const previewTotal = previewNet + previewPencils + previewShipping;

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

  const igDmUrl =
    params.igDmUrl !== undefined ? params.igDmUrl : buildShopInstagramUrl();
  const edition = detectShopEdition(product);
  const initialIgMessage = buildShopDmInstagramMessage(product, {
    quantity: qtyNum,
    includePencils,
  });
  const dmSection = renderInstagramDmBox(igDmUrl, initialIgMessage);
  const dmToast = renderDmCopyToast(igDmUrl);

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
      ? `<table class="pack-tiers" aria-label="Offres multi-packs">
<tbody>
<tr><td>2 packs</td><td>Livraison gratuite</td></tr>
<tr><td>3+ packs</td><td>-10 % + Livraison gratuite</td></tr>
</tbody>
</table>`
      : `<p class="shipping-hint">${escapeHtml(STOREFRONT_SHIPPING_BENEFIT_COPY)}.</p>`;

  const previewDiscountRow = `<div id="prod-discount-row" class="recap-row${previewDiscount > 0 ? "" : " is-hidden"}"${previewDiscount > 0 ? "" : " hidden"}><span>Remise (-10 %)</span><strong id="prod-discount-val" dir="ltr">-${escapeHtml(formatMillimes(previewDiscount))}</strong></div>`;
  const previewPencilsRow = `<div id="prod-pencils-row" class="recap-row${includePencils ? "" : " is-hidden"}"${includePencils ? "" : " hidden"}><span>Boîte de 12 crayons</span><strong dir="ltr">+6&nbsp;DT</strong></div>`;

  return layout(
    `${product.title} — Boutique Athar`,
    `${renderBackPill("/boutique", "Retour à la boutique")}
${confirmedBanner}
${errBanner}

<div id="product-checkout-root" class="detail-layout" data-product-title="${escapeHtml(product.title)}" data-product-format="${escapeHtml(product.format)}" data-product-edition="${escapeHtml(edition)}" data-unit-price="${escapeHtml(product.price_millimes)}">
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

<label class="bump-card" for="include_pencils">
<input class="bump-checkbox" id="include_pencils" name="include_pencils" type="checkbox" value="1"${includePencils ? " checked" : ""}>
<span class="bump-copy">
<span class="bump-title">Ajouter une boîte de 12 crayons de couleur (+6&nbsp;DT)</span>
<span class="bump-sub">Prêt à colorier dès réception</span>
</span>
</label>

<div class="recap-box">
<div class="recap-row"><span id="prod-subtotal-label">Sous-total (${escapeHtml(qtyNum)} × ${escapeHtml(priceLabel)})</span><strong id="prod-subtotal-val" dir="ltr">${escapeHtml(formatMillimes(previewSubtotal))}</strong></div>
${previewDiscountRow}
${previewPencilsRow}
<div class="recap-row"><span>Livraison</span><strong id="prod-shipping-val" class="${previewShipping === 0 ? "is-free" : ""}" dir="ltr">${escapeHtml(previewShipping === 0 ? "Gratuite" : formatMillimes(previewShipping))}</strong></div>
<div class="recap-row total"><span>Total à la livraison</span><span id="prod-total-val" dir="ltr">${escapeHtml(formatMillimes(previewTotal))}</span></div>
<p class="recap-note">Recalculé automatiquement selon la quantité et l'option crayons choisie.</p>
</div>

<button type="submit" class="btn primary full">Confirmer ma commande (Paiement à la livraison)</button>
</form>
${dmSection}
</section>
</div>
${dmToast}`,
    { detail: true, activeNav: "boutique", scriptSrc: "/shop/product-dm.js" },
  );
}

/**
 * 3-step "Build Your Own Pack" configurator (GET/POST /boutique/pack-sur-mesure).
 * Uses progressive enhancement via /shop/bundle-builder.js (CSP script-src 'self').
 */
export function shopCustomBundleView(params: {
  sheets: ShopSheet[];
  csrfToken: string;
  values?: CustomBundleFormValues;
  error?: string;
  confirmedRef?: string;
  confirmedSummary?: ConfirmedOrderSummary;
  igDmUrl?: string | null;
}): string {
  const { sheets, csrfToken } = params;
  const v = params.values ?? {};
  const quantities = v.quantities ?? {};
  const includePencils = Boolean(v.include_pencils);
  const selectedPackSize =
    getCustomBundleTierBySize(v.pack_size ?? DEFAULT_CUSTOM_PACK_SIZE)?.size ??
    DEFAULT_CUSTOM_PACK_SIZE;
  const activeTier =
    getCustomBundleTierBySize(selectedPackSize) ?? CUSTOM_BUNDLE_TIERS[1];

  const initialSelected = sheets
    .filter((s) => (quantities[s.image_id] ?? 0) > 0)
    .map((s) => ({ title: s.title, quantity: quantities[s.image_id] ?? 0, universe: s.universe }));
  const initialCount = initialSelected.reduce((acc, it) => acc + it.quantity, 0);
  const initialRemaining = activeTier.size - initialCount;
  const initialPencils = includePencils ? PENCILS_BUMP_MILLIMES : 0;
  const initialTotal = activeTier.priceMillimes + initialPencils + activeTier.shippingMillimes;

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

  const govOptions = [
    `<option value=""${!v.governorate ? " selected" : ""}>Choisir votre gouvernorat…</option>`,
    ...TUNISIA_GOVERNORATES.map(
      (g) =>
        `<option value="${escapeHtml(g)}"${v.governorate === g ? " selected" : ""}>${escapeHtml(g)}</option>`,
    ),
  ].join("");

  const igDmUrl =
    params.igDmUrl !== undefined ? params.igDmUrl : buildShopInstagramUrl();
  const initialIgMessage = buildCustomBundleDmInstagramMessage({
    tier: activeTier,
    items: initialSelected,
    includePencils,
  });
  const dmSection = renderInstagramDmBox(igDmUrl, initialIgMessage);
  const dmToast = renderDmCopyToast(igDmUrl);

  const tierCardsHtml = CUSTOM_BUNDLE_TIERS.map((tier) => {
    const isSelected = tier.size === activeTier.size;
    const badgeHtml = tier.badge
      ? `<span class="tier-badge ${tier.freeShipping ? "free" : "gold"}">${escapeHtml(tier.badge)}</span>`
      : "";
    return `<label class="tier-card${isSelected ? " is-selected" : ""}" data-tier-size="${tier.size}">
<input class="tier-radio" type="radio" name="pack_size" value="${tier.size}"${isSelected ? " checked" : ""}>
<span class="tier-badge-slot">${badgeHtml}</span>
<span class="tier-name"><span class="tier-name-desktop">${escapeHtml(tier.name)}</span><span class="tier-name-mobile">${escapeHtml(tier.shortName)}</span></span>
<span class="tier-count">${escapeHtml(tier.size)} feuilles</span>
<span class="tier-price" dir="ltr">${escapeHtml(formatMillimes(tier.priceMillimes))}</span>
</label>`;
  }).join("");

  // Show only "Tous" + universes that actually have >= 1 active sheet.
  const presentUniverses = new Set(sheets.map((s) => s.universe));
  const activeUniverses = BUNDLE_UNIVERSES.filter(
    (u) => u.key === "all" || presentUniverses.has(u.key),
  );
  const universeFiltersHtml = activeUniverses
    .map((u, idx) => {
      const isAll = idx === 0;
      return `<button type="button" class="univ-pill${isAll ? " active" : ""}" data-universe="${escapeHtml(u.key)}" aria-pressed="${isAll ? "true" : "false"}">${escapeHtml(u.label)}</button>`;
    })
    .join("");

  const initialProgressText =
    initialRemaining > 0
      ? `${initialCount} / ${activeTier.size} feuilles choisies — encore ${initialRemaining} ${initialRemaining > 1 ? "feuilles" : "feuille"} pour valider`
      : initialRemaining === 0
        ? `${activeTier.size} / ${activeTier.size} feuilles choisies — Pack complet, prêt à commander`
        : `${initialCount} / ${activeTier.size} feuilles choisies — retirez ${Math.abs(initialRemaining)} ${Math.abs(initialRemaining) > 1 ? "feuilles" : "feuille"} en trop`;

  const mobileBtnDisabled = initialRemaining !== 0;
  const mobileBtnLabel =
    initialRemaining > 0
      ? `Encore ${initialRemaining}`
      : initialRemaining < 0
        ? `Retirer ${Math.abs(initialRemaining)}`
        : "Valider";

  const body =
    sheets.length === 0
      ? `<section class="card empty">
<h2>Aucune illustration disponible pour le moment</h2>
<p class="muted">Revenez très bientôt dès l'ajout de nouvelles planches dans la boutique.</p>
</section>`
      : `<div id="bundle-builder-root" data-ig-dm-url="${escapeHtml(igDmUrl ?? "")}">
<form method="post" action="/boutique/pack-sur-mesure">
<input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}">
<div class="hp" aria-hidden="true">
<label for="website">Site web</label>
<input id="website" name="website" type="text" tabindex="-1" autocomplete="off" value="">
</div>

<div class="byop-layout">
<div class="byop-main">
<section class="card">
<span class="step-kicker">Étape 1</span>
<h2 class="step-heading">Taille du pack</h2>
<input type="hidden" name="format" value="A4">

<div class="format-bar">
<span class="paper-chip">Format A4 · Papier épais 160g</span>
</div>

<div class="tier-grid" role="radiogroup" aria-label="Taille du pack">
${tierCardsHtml}
</div>

<div id="tier-overflow-alert" class="notice warn"${initialRemaining >= 0 ? " hidden" : ""}>
<span id="tier-overflow-text"></span>
</div>
</section>

<section class="card">
<span class="step-kicker">Étape 2</span>
<h2 class="step-heading">Choisissez vos illustrations feuille par feuille</h2>
<p class="step-sub">Plusieurs exemplaires d'une même planche autorisés (ex. ×2 pour colorier à deux).</p>

<div class="univ-bar" role="group" aria-label="Filtrer par univers">
${universeFiltersHtml}
</div>

<div class="sheet-grid">
${sheets
  .map((s) => {
    const qty = quantities[s.image_id] ?? 0;
    const imgUrl = `/boutique/images/${encodeURIComponent(s.product_id)}?img=${encodeURIComponent(s.image_id)}`;
    return `<article class="sheet-card${qty > 0 ? " is-picked" : ""}" data-sheet-id="${escapeHtml(s.image_id)}" data-sheet-title="${escapeHtml(s.title)}" data-sheet-universe="${escapeHtml(s.universe)}">
<div class="sheet-media">
<img src="${imgUrl}" alt="${escapeHtml(s.title)}" loading="lazy">
<span class="sheet-picked-badge" data-role="sheet-badge"${qty > 0 ? "" : " hidden"}>×${escapeHtml(qty)}</span>
</div>
<h3 class="sheet-title" dir="auto">${escapeHtml(s.title)}</h3>
<input type="hidden" name="sheet_${escapeHtml(s.image_id)}" value="${escapeHtml(qty)}" data-role="sheet-qty">
<div class="stepper">
<button type="button" class="step-btn" data-action="minus" aria-label="Retirer un exemplaire de ${escapeHtml(s.title)}"${qty <= 0 ? " disabled" : ""}>−</button>
<span class="step-count" data-role="sheet-count" dir="ltr">${escapeHtml(qty)}</span>
<button type="button" class="step-btn plus" data-action="plus" aria-label="Ajouter un exemplaire de ${escapeHtml(s.title)}">+</button>
</div>
</article>`;
  })
  .join("")}
</div>
<p id="empty-filter-msg" class="empty-filter" hidden>Aucune illustration dans cet univers pour le moment. Sélectionnez « Tous » pour voir toute la galerie.</p>
</section>
</div>

<aside class="card bundle-sticky" id="bundle-summary">
<span class="step-kicker">Étape 3</span>
<h2 class="form-heading">Votre pack &amp; livraison (COD)</h2>

<div class="progress-box">
<p id="bundle-progress-label" class="progress-label">${escapeHtml(initialProgressText)}</p>
<progress id="bundle-progress" class="pack-progress" value="${escapeHtml(Math.min(initialCount, activeTier.size))}" max="${escapeHtml(activeTier.size)}"></progress>
</div>

<div class="selected-box">
<p class="selected-head">Illustrations choisies</p>
<p id="selected-items-empty" class="selected-empty"${initialSelected.length > 0 ? " hidden" : ""}>Aucune illustration sélectionnée pour le moment.</p>
<ul id="selected-items-list" class="selected-list"${initialSelected.length === 0 ? " hidden" : ""}>
${initialSelected
  .map(
    (it) =>
      `<li class="sel-row"><span class="sel-title" dir="auto"><strong class="sel-qty">${escapeHtml(it.quantity)}× </strong>${escapeHtml(it.title)}</span></li>`,
  )
  .join("")}
</ul>
</div>

<label class="bump-card" for="include_pencils">
<input class="bump-checkbox" id="include_pencils" name="include_pencils" type="checkbox" value="1"${includePencils ? " checked" : ""}>
<span class="bump-copy">
<span class="bump-title">Ajouter une boîte de 12 crayons de couleur (+6&nbsp;DT)</span>
<span class="bump-sub">Prêt à colorier dès réception</span>
</span>
</label>

<div class="recap-box">
<div class="recap-row"><span id="summary-tier-label">${escapeHtml(activeTier.name)} (${escapeHtml(activeTier.size)} feuilles)</span><strong id="summary-subtotal" dir="ltr">${escapeHtml(formatMillimes(activeTier.priceMillimes))}</strong></div>
<div id="summary-pencils-row" class="recap-row${includePencils ? "" : " is-hidden"}"${includePencils ? "" : " hidden"}><span>Boîte de 12 crayons</span><strong dir="ltr">+6&nbsp;DT</strong></div>
<div class="recap-row"><span>Livraison</span><strong id="summary-shipping" class="${activeTier.shippingMillimes === 0 ? "is-free" : ""}" dir="ltr">${escapeHtml(activeTier.shippingMillimes === 0 ? "Gratuite (0 DT)" : formatMillimes(activeTier.shippingMillimes))}</strong></div>
<div class="recap-row total"><span>Total à la livraison</span><span id="summary-total" dir="ltr">${escapeHtml(formatMillimes(initialTotal))}</span></div>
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

<button id="bundle-submit-btn" type="submit" class="btn primary full"${initialRemaining !== 0 ? " disabled" : ""}>${initialRemaining > 0 ? `Ajoutez encore ${initialRemaining} ${initialRemaining > 1 ? "feuilles" : "feuille"}` : initialRemaining < 0 ? `Retirez ${Math.abs(initialRemaining)} ${Math.abs(initialRemaining) > 1 ? "feuilles" : "feuille"} en trop` : "Commander mon pack sur mesure (Paiement à la livraison)"}</button>
${dmSection}
</aside>
</div>
</form>

<div id="mobile-sticky-bar" class="mobile-sticky-bar" aria-label="Progression du pack">
<div class="mobile-bar-meta">
<div class="mobile-bar-top">
<span id="mobile-progress-label">${escapeHtml(initialCount)} / ${escapeHtml(activeTier.size)} feuilles</span>
<span id="mobile-total-label" dir="ltr">${escapeHtml(formatMillimes(initialTotal))}</span>
</div>
<progress id="mobile-bundle-progress" class="pack-progress" value="${escapeHtml(Math.min(initialCount, activeTier.size))}" max="${escapeHtml(activeTier.size)}"></progress>
</div>
<button id="mobile-bar-btn" type="button" class="mobile-bar-btn"${mobileBtnDisabled ? " disabled" : ""}>${escapeHtml(mobileBtnLabel)}</button>
</div>

<div id="upsell-toast" class="upsell-toast" role="status" aria-live="polite" hidden>
<div class="upsell-toast-head">
<p id="upsell-toast-text" class="upsell-toast-text"></p>
<button id="upsell-toast-close" type="button" class="upsell-close" aria-label="Fermer">×</button>
</div>
<div id="upsell-toast-actions" class="upsell-toast-actions"></div>
</div>
${dmToast}
</div>`;

  return layout(
    "Composer mon pack sur mesure — Boutique Athar",
    `${renderBackPill("/boutique", "Retour à la boutique")}
<section class="byop-hero">
<h1>Composer mon pack sur mesure</h1>
<p>Composez votre propre pack feuille par feuille parmi nos illustrations sur papier épais 160g.</p>
<div class="offers-pill">${escapeHtml(STOREFRONT_SHIPPING_BENEFIT_COPY)}</div>
</section>
${confirmedBanner}
${errBanner}
${body}`,
    { detail: false, activeNav: "custom", scriptSrc: "/shop/bundle-builder.js" },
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
