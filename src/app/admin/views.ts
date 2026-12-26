// Server-rendered HTML for the internal /admin panel: zero client JS,
// matching the Athar visual identity (#0E1620, #EFE8DA, #ED5C45).

import { buildWhatsAppOrderUrl, ORDER_STATUS_LABELS, PACK_THEME_LABELS } from "@/lib/phone";
import {
  ADMIN_SHOP_FORMATS,
  buildAdminCustomBundleConfirmWhatsAppUrl,
  buildAdminShopConfirmWhatsAppUrl,
  formatMillimes,
  formatMillimesInput,
  formatShippingLabel,
  getCustomBundleTierLabel,
  SHOP_CATEGORIES,
  SHOP_CATEGORY_LABELS,
  SHOP_ORDER_STATUS_LABELS,
  type CustomBundleItemSnapshot,
} from "@/lib/shop";

import { escapeHtml } from "../s/[token]/views";

export type AdminCafeRow = {
  id: string;
  nom: string;
  logo_url: string | null;
  recompense_label: string;
  seuil_tampons: number;
  actif: boolean;
  onboarding_status?: string;
  telephone: string | null;
  stamps_count: number;
  rewards_count: number;
  unused_tokens_count: number;
  used_tokens_count: number;
};

export type AdminBatchRow = {
  batch_id: string;
  cafe_id: string;
  cafe_nom: string;
  total_tokens: number;
  used_tokens: number;
  unused_tokens: number;
  last_used_at: string | null;
};

export type AdminDesignRow = {
  id: string;
  title: string;
  theme: string;
  format: string;
  storage_path: string;
  mime_type: string;
  active: boolean;
  created_at: string;
};

export type AdminOrderRow = {
  id: string;
  cafe_id: string;
  cafe_actif?: boolean;
  cafe_onboarding_status?: string;
  pack_theme: string;
  pack_format: string;
  quantity: number;
  notes: string | null;
  snapshot_cafe_name: string;
  snapshot_reward: string;
  snapshot_threshold: number;
  snapshot_telephone: string | null;
  design_id: string | null;
  design_title_snapshot: string | null;
  design_storage_path: string | null;
  design_mime_type: string | null;
  status: string;
  batch_id: string | null;
  notified_at: string | null;
  notify_error: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminShopProductImageRef = {
  id: string;
  title?: string;
  universe?: string;
  position: number;
};

export type AdminShopProductRow = {
  id: string;
  title: string;
  description: string;
  category: string;
  format: string;
  price_millimes: number;
  compare_at_price_millimes?: number | null;
  promo_label?: string;
  storage_path: string;
  mime_type: string;
  active: boolean;
  image_count?: number;
  images?: AdminShopProductImageRef[];
  created_at: string;
};

export type AdminShopCustomBundleRow = {
  id: string;
  reference: string;
  bundle_format: string;
  tier_code?: string;
  item_count: number;
  items_snapshot: CustomBundleItemSnapshot[];
  subtotal_millimes: number;
  discount_millimes: number;
  include_pencils?: boolean;
  pencils_millimes?: number;
  shipping_millimes?: number;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
  notes: string;
  status: string;
  alert_sent: boolean;
  created_at: string;
};

export type AdminShopOrderRow = {
  id: string;
  reference: string;
  product_id: string | null;
  product_title_snapshot: string;
  product_format_snapshot: string;
  unit_price_millimes: number;
  quantity: number;
  subtotal_millimes?: number;
  discount_millimes?: number;
  include_pencils?: boolean;
  pencils_millimes?: number;
  shipping_millimes?: number;
  total_millimes: number;
  customer_name: string;
  customer_phone: string;
  governorate: string;
  address: string;
  notes: string;
  status: string;
  alert_sent: boolean;
  created_at: string;
};

export type AdminOverview = {
  cafes: AdminCafeRow[];
  batches: AdminBatchRow[];
  orders: AdminOrderRow[];
  designs: AdminDesignRow[];
  shop_products: AdminShopProductRow[];
  shop_orders: AdminShopOrderRow[];
  shop_custom_bundles: AdminShopCustomBundleRow[];
  invite_code: string;
  invite_url: string;
  invite_qr_svg: string;
};

export type AdminNotice = {
  kind: "ok" | "err";
  text: string;
};

// Athar mark: cream ring and stem with coral dot (inline SVG, zero network requests).
const ATHAR_LOGO = `<svg class="mark" viewBox="0 0 88 104" width="26" height="31" aria-hidden="true"><circle cx="44" cy="56" r="25" fill="none" stroke="#EFE8DA" stroke-width="13"/><rect x="62" y="22" width="13" height="64" rx="6.5" fill="#EFE8DA"/><circle cx="44" cy="56" r="11" fill="#ED5C45"/></svg>`;

function safeHttpsUrl(raw: string | null): string | null {
  if (!raw || raw.length > 500 || /[\s"<>]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

const STYLE = `
:root{--cream:#EFE8DA;--muted:#8B97A4;--coral:#ED5C45;--navy:#0E1620;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.15);--ok:#6CE08A;--err:#FF8E7A;--wa:#25D366;color-scheme:dark}
*{box-sizing:border-box}
html{background:#0E1620}
body{margin:0;min-height:100vh;padding:20px 16px 48px;color:var(--cream);line-height:1.45;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
background:radial-gradient(120% 80% at 50% 0%,#15263A 0%,#0E1620 70%) no-repeat,#0E1620}
main{max-width:860px;margin:0 auto}
.narrow{max-width:420px;margin:0 auto}
header.top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 18px}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.04em;font-size:.98rem}
.card{padding:20px;border-radius:20px;border:1px solid var(--line);background:rgba(26,40,58,.94);box-shadow:0 12px 36px rgba(0,0,0,.35);margin-bottom:16px}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
.card{background:var(--glass);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}}
h1{font-size:1.3rem;margin:0 0 8px}
h2{font-size:1.05rem;margin:0 0 12px;color:var(--cream)}
.muted{color:var(--muted);font-size:.88rem}
.notice{padding:12px 14px;border-radius:14px;margin:0 0 16px;font-weight:600;border:1px solid var(--line)}
.notice.ok{color:var(--ok);border-color:rgba(108,224,138,.4);background:rgba(108,224,138,.08)}
.notice.err{color:var(--err);border-color:rgba(255,142,122,.45);background:rgba(255,142,122,.1)}
.list{display:grid;gap:12px}
.item{padding:14px;border-radius:16px;border:1px solid var(--line);background:rgba(14,22,32,.48)}
.row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.cafe-head{display:flex;align-items:center;gap:10px}
.cafe-head img{border-radius:50%;object-fit:cover;border:1px solid var(--line)}
.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:.76rem;font-weight:700;border:1px solid var(--line)}
.badge.on,.badge.ready,.badge.delivered,.badge.confirmed,.badge.shipped{color:var(--ok);border-color:rgba(108,224,138,.45)}
.badge.off,.badge.cancelled,.badge.alert-err{color:var(--err);border-color:rgba(255,142,122,.45)}
.badge.pending,.badge.in_progress{color:var(--cream);border-color:rgba(239,232,218,.4)}
.stats{display:flex;flex-wrap:wrap;gap:12px;margin:10px 0 0;font-size:.86rem;color:var(--muted)}
.stats strong{color:var(--cream)}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.design-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;margin-top:14px}
.design-tile{padding:12px;border-radius:16px;border:1px solid var(--line);background:rgba(14,22,32,.55);display:flex;flex-direction:column;gap:8px}
.design-thumb{width:100%;aspect-ratio:3/4;object-fit:contain;border-radius:10px;background:#fff;padding:4px;border:1px solid var(--line)}
.order-design{display:flex;align-items:center;gap:10px;margin-top:10px;padding:8px 10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)}
.order-design img{width:42px;height:56px;object-fit:contain;border-radius:6px;background:#fff;padding:2px}
.gen-box{margin-top:12px;padding:12px;border-radius:14px;background:rgba(237,92,69,.08);border:1px solid rgba(237,92,69,.35)}
.gen-grid{display:grid;grid-template-columns:minmax(110px,140px) 1fr auto;gap:10px;align-items:end}
@media (max-width:640px){.gen-grid{grid-template-columns:1fr}}
label{display:block;font-size:.85rem;color:var(--muted);margin:0 0 5px}
input,select,textarea{display:block;width:100%;padding:11px 12px;font-size:.96rem;color:var(--cream);background:rgba(14,22,32,.75);
border:1px solid var(--line);border-radius:12px;outline:none;font-family:inherit}
input:focus,select:focus,textarea:focus{border-color:var(--coral);box-shadow:0 0 0 3px rgba(237,92,69,.28)}
button,.btn{display:inline-block;padding:10px 16px;font-size:.92rem;font-weight:700;border-radius:12px;text-decoration:none;cursor:pointer;border:0}
button.primary{color:var(--navy);background:var(--coral)}
button.secondary,.btn{color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line)}
.btn.wa{color:var(--wa);border-color:rgba(37,211,102,.45);background:rgba(37,211,102,.08)}
button.danger{color:var(--err);background:transparent;border:1.5px solid var(--err)}
button.full{width:100%;padding:14px;font-size:1.05rem;margin-top:12px}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--cream);outline-offset:2px}
a{color:var(--cream)}
details.confirm{margin-top:10px}
details.confirm summary{display:inline-block;padding:8px 12px;border-radius:10px;font-size:.86rem;font-weight:700;
color:var(--err);border:1px solid rgba(255,142,122,.45);cursor:pointer;list-style:none}
details.confirm summary::-webkit-details-marker{display:none}
details.confirm[open]{padding:12px;border-radius:12px;border:1px solid rgba(255,142,122,.4);background:rgba(237,92,69,.08)}
details.cli-opt{margin-top:8px}
details.cli-opt summary{font-size:.82rem;color:var(--muted);cursor:pointer}
details.edit-design{margin-top:4px}
details.edit-design summary{display:block;text-align:center;padding:8px 10px;border-radius:10px;font-size:.84rem;font-weight:700;
color:var(--cream);background:rgba(255,255,255,.06);border:1px solid var(--line);cursor:pointer;list-style:none}
details.edit-design summary::-webkit-details-marker{display:none}
details.edit-design[open]{padding:10px;border-radius:12px;border:1px solid var(--line);background:rgba(14,22,32,.65)}
details.edit-design .edit-fields{display:grid;gap:8px;margin-top:8px}
details.edit-design input,details.edit-design select{padding:8px 10px;font-size:.86rem}
.gal-list{display:grid;gap:8px;margin:8px 0}
.gal-row{display:flex;align-items:center;gap:8px;padding:6px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.04)}
.gal-row img{width:40px;height:52px;object-fit:contain;border-radius:6px;background:#fff;padding:2px;flex:none}
.gal-actions{display:flex;flex-wrap:wrap;gap:6px;margin-left:auto}
.gal-actions button{padding:6px 8px;font-size:.76rem;border-radius:8px}
.bundle-items-ul{margin:8px 0 0;padding-left:18px;font-size:.86rem;color:var(--cream)}
.bundle-items-ul li{margin:2px 0}
.strike{text-decoration:line-through;color:var(--muted);font-size:.84rem;margin-right:4px}
.badge.promo{color:#0E1620;background:var(--coral);border-color:var(--coral)}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.84rem;word-break:break-all}
.cmd{display:block;margin-top:6px;padding:8px 10px;border-radius:10px;background:rgba(14,22,32,.75);border:1px solid var(--line);color:var(--cream)}
.qr-wrap{display:flex;flex-wrap:wrap;gap:18px;align-items:center}
.qr-box{flex:none;width:200px;height:200px;padding:10px;border-radius:16px;background:#fff;display:grid;place-items:center;border:1px solid var(--line)}
.qr-box svg{width:100%;height:100%;display:block}
.qr-meta{flex:1;min-width:220px}
.badge.waiting{color:#FFD08A;border-color:rgba(255,208,138,.5);background:rgba(255,208,138,.08)}
.warn-box{margin-top:12px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,208,138,.45);background:rgba(255,208,138,.08);color:#FFD08A;font-size:.88rem;font-weight:600}
form.inline{display:inline;margin:0}
`;

function layout(title: string, body: string, narrow = false): string {
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0E1620">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main${narrow ? ' class="narrow"' : ""}>${body}</main></body>
</html>`;
}

/** Unauthenticated /admin login view (HTTP 401/403). */
export function adminLoginView(error?: string): string {
  const errHtml = error ? `<p class="notice err">${escapeHtml(error)}</p>` : "";
  return layout(
    "Athar — Administration",
    `<header class="top"><div class="brand">${ATHAR_LOGO}<span>Athar · Admin</span></div></header>
<section class="card">
<h1>Connexion administration</h1>
<p class="muted">Accès réservé à l'opérateur.</p>
${errHtml}
<form method="post" action="/admin/login">
<label for="password">Mot de passe administrateur</label>
<input id="password" name="password" type="password" dir="ltr" autocomplete="current-password" required autofocus>
<button type="submit" class="primary full">Se connecter</button>
</form>
</section>`,
    true,
  );
}

/** Fail-closed 503 view when ADMIN_PASSWORD is missing or shorter than 16 chars. */
export function adminUnavailableView(): string {
  return layout(
    "Athar — Administration indisponible",
    `<header class="top"><div class="brand">${ATHAR_LOGO}<span>Athar · Admin</span></div></header>
<section class="card">
<h1>Administration non configurée</h1>
<p class="muted">L'accès administrateur est désactivé tant que la configuration serveur requise n'est pas en place.</p>
</section>`,
    true,
  );
}

/** Generic message page (403 CSRF, 404 unknown resource, 409 invalid transition). */
export function adminMessageView(title: string, text: string): string {
  return layout(
    `Athar — ${title}`,
    `<header class="top"><div class="brand">${ATHAR_LOGO}<span>Athar · Admin</span></div></header>
<section class="card">
<h1>${escapeHtml(title)}</h1>
<p class="muted">${escapeHtml(text)}</p>
<p><a href="/admin">Retour à l'administration</a></p>
</section>`,
    true,
  );
}

/** Sanitised 500 error page showing only a short correlation reference. */
export function adminErrorView(ref: string): string {
  return layout(
    "Athar — Erreur",
    `<header class="top"><div class="brand">${ATHAR_LOGO}<span>Athar · Admin</span></div></header>
<section class="card">
<h1>Oups, un souci technique</h1>
<p class="muted">L'opération n'a pas pu aboutir. Réessayez dans un instant.</p>
<p class="muted" dir="ltr">Réf. ${escapeHtml(ref)}</p>
</section>`,
    true,
  );
}

function renderOrderCard(o: AdminOrderRow): string {
  const themeLabel = PACK_THEME_LABELS[o.pack_theme] ?? o.pack_theme;
  const statusLabel = ORDER_STATUS_LABELS[o.status] ?? o.status;
  const statusClass = /^[a-z_]+$/.test(o.status) ? o.status : "pending";

  const notifyBadge = o.notified_at
    ? `<span class="badge on">Alerte envoyée</span>`
    : `<span class="badge alert-err">Alerte non envoyée${o.notify_error ? ` (${escapeHtml(o.notify_error)})` : ""}</span>`;

  const retryNotifyForm = !o.notified_at
    ? `<form class="inline" method="post" action="/admin/orders/${encodeURIComponent(o.id)}/notify">
<button type="submit" class="secondary">Renvoyer l'alerte</button>
</form>`
    : "";

  const designPreview =
    o.design_id || o.design_title_snapshot
      ? `<div class="order-design">
${o.design_id ? `<img src="/designs/${encodeURIComponent(o.design_id)}/image" alt="${escapeHtml(o.design_title_snapshot ?? "Modèle")}">` : ""}
<div><span class="muted">Modèle choisi :</span><br><strong dir="auto">${escapeHtml(o.design_title_snapshot ?? "Modèle catalogue")}</strong></div>
</div>`
      : "";

  const cafeNotApproved =
    (o.cafe_onboarding_status && o.cafe_onboarding_status !== "approved") ||
    o.cafe_actif === false;

  const generateBlock =
    !o.batch_id && (o.status === "pending" || o.status === "in_progress")
      ? cafeNotApproved
        ? `<div class="warn-box">${
            o.cafe_onboarding_status === "pending"
              ? "Café en attente de validation : validez et activez d'abord ce café ci-dessus avant de générer le PDF."
              : "Café inactif ou refusé : la génération PDF est bloquée."
          }</div>`
        : `<div class="gen-box">
<form method="post" action="/admin/orders/${encodeURIComponent(o.id)}/generate">
<div class="gen-grid">
<div>
<label for="qty-${escapeHtml(o.id)}">Nombre de QR</label>
<input id="qty-${escapeHtml(o.id)}" type="number" name="quantity" dir="ltr" min="1" max="500" value="${escapeHtml(o.quantity)}" required>
</div>
<div>
<label for="layout-${escapeHtml(o.id)}">Mise en page</label>
<select id="layout-${escapeHtml(o.id)}" name="layout">
<option value="front_footer" selected>Recto avec bandeau (recommandé)</option>
<option value="duplex">Recto-Verso (dessin face / QR dos)</option>
</select>
</div>
<div>
<button type="submit" class="primary">Générer et télécharger le PDF</button>
</div>
</div>
</form>
<details class="cli-opt">
<summary>Option CLI locale</summary>
<code class="cmd mono" dir="ltr">python qr/generate_batch.py --order-id ${escapeHtml(o.id)}</code>
</details>
</div>`
      : o.batch_id
        ? `<p class="muted">Lot lié : <span class="mono" dir="ltr">${escapeHtml(o.batch_id)}</span></p>`
        : "";

  let waButton = "";
  if (o.snapshot_telephone && /^216[0-9]{8}$/.test(o.snapshot_telephone)) {
    const waUrl = buildWhatsAppOrderUrl(o.snapshot_telephone, {
      cafeName: o.snapshot_cafe_name,
      quantity: o.quantity,
      theme: o.pack_theme,
      status: o.status,
    });
    waButton = `<a class="btn wa" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">Prévenir sur WhatsApp</a>`;
  }

  let nextActionForm = "";
  if (o.status === "pending") {
    nextActionForm = `<form class="inline" method="post" action="/admin/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="in_progress">
<button type="submit" class="secondary">Passer en préparation</button>
</form>`;
  } else if (o.status === "in_progress") {
    nextActionForm = `<form class="inline" method="post" action="/admin/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="ready">
<button type="submit" class="secondary">Marquer prêt</button>
</form>`;
  } else if (o.status === "ready") {
    nextActionForm = `<form class="inline" method="post" action="/admin/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="delivered">
<button type="submit" class="primary">Marquer livré</button>
</form>`;
  }

  const cancelControl =
    o.status === "pending" || o.status === "in_progress" || o.status === "ready"
      ? `<details class="confirm">
<summary>Annuler la commande</summary>
<p class="muted">Cette commande passera définitivement au statut « Annulé ».</p>
<form method="post" action="/admin/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="cancelled">
<button type="submit" class="danger">Confirmer l'annulation</button>
</form>
</details>`
      : "";

  const notesHtml = o.notes
    ? `<p class="muted" dir="auto">Notes : ${escapeHtml(o.notes)}</p>`
    : "";

  return `<article class="item">
<div class="row">
<div><strong dir="auto">${escapeHtml(o.snapshot_cafe_name)}</strong> <span class="badge ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span> ${notifyBadge}</div>
<span class="mono" dir="ltr">${escapeHtml(o.id)}</span>
</div>
<div class="stats" dir="ltr">
<span>Pack : <strong>${escapeHtml(o.quantity)} dessins · ${escapeHtml(themeLabel)} · ${escapeHtml(o.pack_format)}</strong></span>
<span>Snapshot : <strong dir="auto">${escapeHtml(o.snapshot_reward)}</strong> (<strong>${escapeHtml(o.snapshot_threshold)}</strong> tampons)</span>
</div>
${designPreview}
${notesHtml}
${generateBlock}
<div class="actions">
${nextActionForm}
${waButton}
${retryNotifyForm}
</div>
${cancelControl}
</article>`;
}

function renderShopProductTile(p: AdminShopProductRow): string {
  const catLabel = SHOP_CATEGORY_LABELS[p.category] ?? p.category;
  const badge = p.active
    ? `<span class="badge on">Actif</span>`
    : `<span class="badge off">Masqué</span>`;
  const nextActive = p.active ? "0" : "1";
  const btnLabel = p.active ? "Masquer" : "Activer";
  const btnClass = p.active ? "danger" : "secondary";

  const catOptions = SHOP_CATEGORIES.map(
    (c) =>
      `<option value="${c}"${p.category === c ? " selected" : ""}>${escapeHtml(SHOP_CATEGORY_LABELS[c] ?? c)}</option>`,
  ).join("");
  const editFormats: string[] = [...ADMIN_SHOP_FORMATS];
  if (p.format && !editFormats.includes(p.format)) {
    editFormats.push(p.format);
  }
  const fmtOptions = editFormats
    .map(
      (f) => `<option value="${escapeHtml(f)}"${p.format === f ? " selected" : ""}>${escapeHtml(f)}</option>`,
    )
    .join("");

  const images = Array.isArray(p.images) ? p.images : [];
  const imageCount = p.image_count ?? Math.max(images.length, 1);

  const galleryItemsHtml = images
    .map((img, idx) => {
      const isCover = idx === 0 || img.position === 0;
      const thumbUrl = `/boutique/images/${encodeURIComponent(p.id)}?img=${encodeURIComponent(img.id)}`;
      const coverControl = isCover
        ? `<span class="badge on">Couverture</span>`
        : `<form class="inline" method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/images/${encodeURIComponent(img.id)}">
<input type="hidden" name="action" value="set_cover">
<button type="submit" class="secondary">Couverture</button>
</form>`;
      const deleteControl =
        images.length > 1
          ? `<form class="inline" method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/images/${encodeURIComponent(img.id)}">
<input type="hidden" name="action" value="delete">
<button type="submit" class="danger">Suppr.</button>
</form>`
          : "";
      const univOpts = [
        `<option value=""${!img.universe ? " selected" : ""}>Univers auto</option>`,
        `<option value="velours"${img.universe === "velours" ? " selected" : ""}>Velours</option>`,
        `<option value="cafe_chill"${img.universe === "cafe_chill" ? " selected" : ""}>Café &amp; Chill</option>`,
        `<option value="cozy"${img.universe === "cozy" ? " selected" : ""}>Cozy</option>`,
        `<option value="educatif"${img.universe === "educatif" ? " selected" : ""}>Éducatif</option>`,
      ].join("");
      return `<div class="gal-row">
<img src="${thumbUrl}" alt="Planche ${idx + 1}" loading="lazy">
<span class="muted">#${idx + 1}</span>
<div class="gal-actions">${coverControl}${deleteControl}</div>
</div>
<form method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/images/${encodeURIComponent(img.id)}" class="edit-fields" style="margin-bottom:8px">
<input type="hidden" name="action" value="update_meta">
<input type="text" name="title" dir="auto" maxlength="100" placeholder="Titre feuille (ex. Porte Sidi Bou)" value="${escapeHtml(img.title ?? "")}">
<select name="universe">${univOpts}</select>
<button type="submit" class="secondary">Enregistrer feuille #${idx + 1}</button>
</form>`;
    })
    .join("");

  const promoBadgeHtml = p.promo_label
    ? ` <span class="badge promo" dir="auto">${escapeHtml(p.promo_label)}</span>`
    : "";
  const compareAtHtml =
    p.compare_at_price_millimes && p.compare_at_price_millimes > p.price_millimes
      ? `<span class="strike" dir="ltr">${escapeHtml(formatMillimes(p.compare_at_price_millimes))}</span>`
      : "";
  const compareAtInputVal =
    p.compare_at_price_millimes && p.compare_at_price_millimes > p.price_millimes
      ? formatMillimesInput(p.compare_at_price_millimes)
      : "";

  return `<article class="design-tile">
<img class="design-thumb" src="/boutique/images/${encodeURIComponent(p.id)}" alt="${escapeHtml(p.title)}" loading="lazy">
<div><strong dir="auto">${escapeHtml(p.title)}</strong>${promoBadgeHtml}</div>
<div class="row"><span class="muted">${escapeHtml(catLabel)} · ${escapeHtml(p.format)} · ${escapeHtml(imageCount)} img</span><span>${compareAtHtml}<strong>${escapeHtml(formatMillimes(p.price_millimes))}</strong></span></div>
<div class="row">${badge}<a class="muted" href="/boutique/${encodeURIComponent(p.id)}" target="_blank" rel="noopener noreferrer">Fiche publique</a></div>
<details class="edit-design">
<summary>Galerie (${escapeHtml(imageCount)})</summary>
<div class="gal-list">${galleryItemsHtml}</div>
<form method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/images" enctype="multipart/form-data">
<div class="edit-fields">
<div>
<label for="sp-addimg-${escapeHtml(p.id)}">Ajouter des images (PNG/JPEG)</label>
<input id="sp-addimg-${escapeHtml(p.id)}" type="file" name="files" accept="image/png,image/jpeg" multiple required>
</div>
<button type="submit" class="secondary" style="width:100%">Ajouter au pack</button>
</div>
</form>
</details>
<details class="edit-design">
<summary>Modifier</summary>
<form method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/update">
<div class="edit-fields">
<div>
<label for="sp-title-${escapeHtml(p.id)}">Nom de l'article</label>
<input id="sp-title-${escapeHtml(p.id)}" name="title" dir="auto" required minlength="2" maxlength="100" value="${escapeHtml(p.title)}">
</div>
<div>
<label for="sp-cat-${escapeHtml(p.id)}">Catégorie</label>
<select id="sp-cat-${escapeHtml(p.id)}" name="category" required>${catOptions}</select>
</div>
<div>
<label for="sp-fmt-${escapeHtml(p.id)}">Format</label>
<select id="sp-fmt-${escapeHtml(p.id)}" name="format" required>${fmtOptions}</select>
</div>
<div>
<label for="sp-price-${escapeHtml(p.id)}">Prix (DT)</label>
<input id="sp-price-${escapeHtml(p.id)}" name="price_dt" type="text" dir="ltr" inputmode="decimal" required value="${escapeHtml(formatMillimesInput(p.price_millimes))}">
</div>
<div>
<label for="sp-compare-${escapeHtml(p.id)}">Prix barré (DT, optionnel)</label>
<input id="sp-compare-${escapeHtml(p.id)}" name="compare_at_price_dt" type="text" dir="ltr" inputmode="decimal" placeholder="ex. 28" value="${escapeHtml(compareAtInputVal)}">
</div>
<div>
<label for="sp-promo-${escapeHtml(p.id)}">Badge promo (optionnel)</label>
<input id="sp-promo-${escapeHtml(p.id)}" name="promo_label" dir="auto" maxlength="40" placeholder="ex. Offre Duo" value="${escapeHtml(p.promo_label ?? "")}">
</div>
<div>
<label for="sp-desc-${escapeHtml(p.id)}">Description</label>
<textarea id="sp-desc-${escapeHtml(p.id)}" name="description" dir="auto" maxlength="500" rows="2">${escapeHtml(p.description)}</textarea>
</div>
<button type="submit" class="primary" style="width:100%">Enregistrer</button>
</div>
</form>
</details>
<form class="inline" method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/toggle">
<input type="hidden" name="active" value="${nextActive}">
<button type="submit" class="${btnClass}" style="width:100%">${btnLabel}</button>
</form>
<details class="confirm">
<summary style="width:100%;text-align:center">Supprimer</summary>
<p class="muted" style="margin:6px 0 8px">Supprime définitivement cet article et ses images. Les commandes COD passées restent conservées.</p>
<form method="post" action="/admin/shop/products/${encodeURIComponent(p.id)}/delete">
<button type="submit" class="danger" style="width:100%">Confirmer la suppression définitive</button>
</form>
</details>
</article>`;
}

function renderCustomBundleCard(b: AdminShopCustomBundleRow): string {
  const statusLabel = SHOP_ORDER_STATUS_LABELS[b.status] ?? b.status;
  const statusClass = /^[a-z_]+$/.test(b.status) ? b.status : "pending";
  const alertBadge = b.alert_sent
    ? `<span class="badge on">Alerte envoyée</span>`
    : `<span class="badge alert-err">Alerte non envoyée</span>`;

  const waUrl = buildAdminCustomBundleConfirmWhatsAppUrl(b);
  const waButton = waUrl
    ? `<a class="btn wa" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">Confirmer sur WhatsApp</a>`
    : "";

  let nextAction = "";
  if (b.status === "pending") {
    nextAction = `<form class="inline" method="post" action="/admin/shop/bundles/${encodeURIComponent(b.id)}/status">
<input type="hidden" name="status" value="confirmed">
<button type="submit" class="primary">Confirmer</button>
</form>`;
  } else if (b.status === "confirmed") {
    nextAction = `<form class="inline" method="post" action="/admin/shop/bundles/${encodeURIComponent(b.id)}/status">
<input type="hidden" name="status" value="shipped">
<button type="submit" class="secondary">Expédier</button>
</form>`;
  } else if (b.status === "shipped") {
    nextAction = `<form class="inline" method="post" action="/admin/shop/bundles/${encodeURIComponent(b.id)}/status">
<input type="hidden" name="status" value="delivered">
<button type="submit" class="primary">Marquer livrée</button>
</form>`;
  }

  const cancelControl =
    b.status === "pending" || b.status === "confirmed" || b.status === "shipped"
      ? `<details class="confirm">
<summary>Annuler</summary>
<p class="muted">Ce pack sur mesure passera au statut « Annulée ».</p>
<form method="post" action="/admin/shop/bundles/${encodeURIComponent(b.id)}/status">
<input type="hidden" name="status" value="cancelled">
<button type="submit" class="danger">Confirmer l'annulation</button>
</form>
</details>`
      : "";

  const itemsList = (Array.isArray(b.items_snapshot) ? b.items_snapshot : [])
    .map((it) =>
      it.unit_price_millimes > 0
        ? `<li><strong dir="ltr">${escapeHtml(it.quantity)}×</strong> <span dir="auto">${escapeHtml(it.title)}</span> <span class="muted" dir="ltr">(${escapeHtml(formatMillimes(it.unit_price_millimes))})</span></li>`
        : `<li><strong dir="ltr">${escapeHtml(it.quantity)}×</strong> <span dir="auto">${escapeHtml(it.title)}</span></li>`,
    )
    .join("");

  const tierLabel = getCustomBundleTierLabel(b.tier_code || b.item_count);
  const discountSpan =
    b.discount_millimes > 0
      ? `<span>Remise : <strong>-${escapeHtml(formatMillimes(b.discount_millimes))}</strong></span>`
      : "";
  const pencilsSpan =
    b.include_pencils || (b.pencils_millimes ?? 0) > 0
      ? `<span class="badge promo">Boîte de 12 crayons (+${escapeHtml(formatMillimes(b.pencils_millimes ?? 6000))})</span>`
      : "";
  const shippingLabel = formatShippingLabel(b.shipping_millimes ?? 0);

  const notesHtml = b.notes
    ? `<p class="muted" style="margin:6px 0 0" dir="auto">Notes : ${escapeHtml(b.notes)}</p>`
    : "";

  return `<article class="item">
<div class="row">
<div><strong class="mono" dir="ltr">${escapeHtml(b.reference)}</strong> <span class="badge ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span> ${alertBadge} ${pencilsSpan}</div>
<strong dir="ltr">Total COD : ${escapeHtml(formatMillimes(b.total_millimes))}</strong>
</div>
<div class="stats" dir="ltr">
<span>Palier : <strong>${escapeHtml(tierLabel)}</strong> · Format <strong>${escapeHtml(b.bundle_format)}</strong></span>
<span>Sous-total : <strong>${escapeHtml(formatMillimes(b.subtotal_millimes))}</strong></span>
${discountSpan}
<span>Livraison : <strong>${escapeHtml(shippingLabel)}</strong></span>
<span>Client : <strong dir="auto">${escapeHtml(b.customer_name)}</strong> (${escapeHtml(b.customer_phone)})</span>
</div>
${itemsList ? `<ul class="bundle-items-ul">${itemsList}</ul>` : ""}
<p class="muted" style="margin:6px 0 0" dir="auto">Livraison : <strong>${escapeHtml(b.governorate)}</strong> — ${escapeHtml(b.address)}</p>
${notesHtml}
<div class="actions">
${nextAction}
${waButton}
</div>
${cancelControl}
</article>`;
}

function renderShopOrderCard(o: AdminShopOrderRow): string {
  const statusLabel = SHOP_ORDER_STATUS_LABELS[o.status] ?? o.status;
  const statusClass = /^[a-z_]+$/.test(o.status) ? o.status : "pending";
  const alertBadge = o.alert_sent
    ? `<span class="badge on">Alerte envoyée</span>`
    : `<span class="badge alert-err">Alerte non envoyée</span>`;

  const waUrl = buildAdminShopConfirmWhatsAppUrl(o);
  const waButton = waUrl
    ? `<a class="btn wa" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer">Confirmer sur WhatsApp</a>`
    : "";

  let nextAction = "";
  if (o.status === "pending") {
    nextAction = `<form class="inline" method="post" action="/admin/shop/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="confirmed">
<button type="submit" class="primary">Confirmer</button>
</form>`;
  } else if (o.status === "confirmed") {
    nextAction = `<form class="inline" method="post" action="/admin/shop/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="shipped">
<button type="submit" class="secondary">Expédier</button>
</form>`;
  } else if (o.status === "shipped") {
    nextAction = `<form class="inline" method="post" action="/admin/shop/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="delivered">
<button type="submit" class="primary">Marquer livrée</button>
</form>`;
  }

  const cancelControl =
    o.status === "pending" || o.status === "confirmed" || o.status === "shipped"
      ? `<details class="confirm">
<summary>Annuler</summary>
<p class="muted">Cette commande boutique passera au statut « Annulée ».</p>
<form method="post" action="/admin/shop/orders/${encodeURIComponent(o.id)}/status">
<input type="hidden" name="status" value="cancelled">
<button type="submit" class="danger">Confirmer l'annulation</button>
</form>
</details>`
      : "";

  const subtotal = o.subtotal_millimes ?? o.unit_price_millimes * o.quantity;
  const discount = o.discount_millimes ?? 0;
  const shipping = o.shipping_millimes ?? 0;
  const discountSpan =
    discount > 0 ? `<span>Remise : <strong>-${escapeHtml(formatMillimes(discount))}</strong></span>` : "";
  const pencilsSpan =
    o.include_pencils || (o.pencils_millimes ?? 0) > 0
      ? `<span class="badge promo">Boîte de 12 crayons (+${escapeHtml(formatMillimes(o.pencils_millimes ?? 6000))})</span>`
      : "";

  const notesHtml = o.notes
    ? `<p class="muted" style="margin:6px 0 0" dir="auto">Notes : ${escapeHtml(o.notes)}</p>`
    : "";

  return `<article class="item">
<div class="row">
<div><strong class="mono" dir="ltr">${escapeHtml(o.reference)}</strong> <span class="badge ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span> ${alertBadge} ${pencilsSpan}</div>
<strong dir="ltr">Total COD : ${escapeHtml(formatMillimes(o.total_millimes))}</strong>
</div>
<div class="stats" dir="ltr">
<span>Article : <strong dir="auto">${escapeHtml(o.product_title_snapshot)}</strong> (${escapeHtml(o.product_format_snapshot)}) × <strong>${escapeHtml(o.quantity)}</strong></span>
<span>Sous-total : <strong>${escapeHtml(formatMillimes(subtotal))}</strong></span>
${discountSpan}
<span>Livraison : <strong>${escapeHtml(formatShippingLabel(shipping))}</strong></span>
<span>Client : <strong dir="auto">${escapeHtml(o.customer_name)}</strong> (${escapeHtml(o.customer_phone)})</span>
</div>
<p class="muted" style="margin:6px 0 0" dir="auto">Livraison : <strong>${escapeHtml(o.governorate)}</strong> — ${escapeHtml(o.address)}</p>
${notesHtml}
<div class="actions">
${nextAction}
${waButton}
</div>
${cancelControl}
</article>`;
}

function renderDesignTile(d: AdminDesignRow): string {
  const themeLabel = PACK_THEME_LABELS[d.theme] ?? d.theme;
  const badge = d.active
    ? `<span class="badge on">Actif</span>`
    : `<span class="badge off">Masqué</span>`;
  const nextActive = d.active ? "0" : "1";
  const btnLabel = d.active ? "Masquer" : "Activer";
  const btnClass = d.active ? "danger" : "secondary";

  const themeOptions = ["cafe_chill", "mandala", "enfants", "mixte"]
    .map(
      (t) =>
        `<option value="${t}"${d.theme === t ? " selected" : ""}>${escapeHtml(PACK_THEME_LABELS[t] ?? t)}</option>`,
    )
    .join("");
  const formatOptions = ["A4", "A5", "A3"]
    .map((f) => `<option value="${f}"${d.format === f ? " selected" : ""}>${f}</option>`)
    .join("");

  return `<article class="design-tile">
<img class="design-thumb" src="/designs/${encodeURIComponent(d.id)}/image" alt="${escapeHtml(d.title)}" loading="lazy">
<div><strong dir="auto">${escapeHtml(d.title)}</strong></div>
<div class="row"><span class="muted">${escapeHtml(themeLabel)} · ${escapeHtml(d.format)}</span>${badge}</div>
<details class="edit-design">
<summary>Renommer / Modifier</summary>
<form method="post" action="/admin/designs/${encodeURIComponent(d.id)}/update">
<div class="edit-fields">
<div>
<label for="edit-title-${escapeHtml(d.id)}">Nom de l'œuvre</label>
<input id="edit-title-${escapeHtml(d.id)}" name="title" dir="auto" required minlength="2" maxlength="80" value="${escapeHtml(d.title)}">
</div>
<div>
<label for="edit-theme-${escapeHtml(d.id)}">Thème</label>
<select id="edit-theme-${escapeHtml(d.id)}" name="theme" required>${themeOptions}</select>
</div>
<div>
<label for="edit-format-${escapeHtml(d.id)}">Format</label>
<select id="edit-format-${escapeHtml(d.id)}" name="format" required>${formatOptions}</select>
</div>
<button type="submit" class="primary" style="width:100%">Enregistrer</button>
</div>
</form>
</details>
<form class="inline" method="post" action="/admin/designs/${encodeURIComponent(d.id)}/toggle">
<input type="hidden" name="active" value="${nextActive}">
<button type="submit" class="${btnClass}" style="width:100%">${btnLabel}</button>
</form>
</article>`;
}

function renderPendingCafeCard(c: AdminCafeRow, orders: AdminOrderRow[]): string {
  const safeLogo = safeHttpsUrl(c.logo_url);
  const logoImg = safeLogo
    ? `<img src="${escapeHtml(safeLogo)}" alt="" width="36" height="36">`
    : "";

  let waHtml = `<span class="muted">WhatsApp : non renseigné</span>`;
  if (c.telephone && /^216[0-9]{8}$/.test(c.telephone)) {
    const waHref = `https://wa.me/${c.telephone}`;
    waHtml = `<a class="btn wa" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp +${escapeHtml(c.telephone)}</a>`;
  }

  const initialOrder = orders.find((o) => o.cafe_id === c.id && o.status !== "cancelled");
  const initialOrderHtml = initialOrder
    ? `<div class="stats" dir="ltr">
<span>1re commande : <strong>${escapeHtml(initialOrder.quantity)} dessins · ${escapeHtml(PACK_THEME_LABELS[initialOrder.pack_theme] ?? initialOrder.pack_theme)} · ${escapeHtml(initialOrder.pack_format)}</strong>${initialOrder.design_title_snapshot ? ` · Modèle : <strong dir="auto">${escapeHtml(initialOrder.design_title_snapshot)}</strong>` : ""}</span>
<span class="mono">${escapeHtml(initialOrder.id)}</span>
</div>`
    : `<p class="muted" style="margin:8px 0 0">Aucune commande initiale envoyée pour l'instant.</p>`;

  return `<article class="item">
<div class="row">
<div class="cafe-head">${logoImg}<div><strong dir="auto">${escapeHtml(c.nom)}</strong> <span class="badge waiting">En attente</span></div></div>
<span class="muted">Seuil : <strong dir="ltr">${escapeHtml(c.seuil_tampons)}</strong> · <span dir="auto">${escapeHtml(c.recompense_label)}</span></span>
</div>
${initialOrderHtml}
<div class="actions">
<form class="inline" method="post" action="/admin/cafes/${encodeURIComponent(c.id)}/approve">
<button type="submit" class="primary">Valider et activer</button>
</form>
${waHtml}
<a class="btn" href="/dashboard/${encodeURIComponent(c.id)}">Voir le dashboard</a>
</div>
<details class="confirm">
<summary>Refuser</summary>
<p class="muted">Le café passera au statut « Refusé », restera inactif et ses commandes en attente seront annulées.</p>
<form method="post" action="/admin/cafes/${encodeURIComponent(c.id)}/reject">
<button type="submit" class="danger">Confirmer le refus</button>
</form>
</details>
</article>`;
}

function renderCafeCard(c: AdminCafeRow): string {
  const safeLogo = safeHttpsUrl(c.logo_url);
  const logoImg = safeLogo
    ? `<img src="${escapeHtml(safeLogo)}" alt="" width="36" height="36">`
    : "";
  const isRejected = c.onboarding_status === "rejected";
  const statusBadge = isRejected
    ? `<span class="badge off">Refusé</span>`
    : c.actif
      ? `<span class="badge on">Actif</span>`
      : `<span class="badge off">Désactivé</span>`;
  const nextActif = c.actif ? "0" : "1";
  const toggleLabel = c.actif ? "Désactiver" : "Activer";
  const toggleClass = c.actif ? "danger" : "secondary";
  const phoneSpan = c.telephone
    ? `<span>WhatsApp : <strong>+${escapeHtml(c.telephone)}</strong></span>`
    : "";
  const actionForm = isRejected
    ? `<form class="inline" method="post" action="/admin/cafes/${encodeURIComponent(c.id)}/approve">
<button type="submit" class="secondary">Valider et activer</button>
</form>`
    : `<form class="inline" method="post" action="/admin/cafes/${encodeURIComponent(c.id)}">
<input type="hidden" name="actif" value="${nextActif}">
<button type="submit" class="${toggleClass}">${toggleLabel}</button>
</form>`;

  return `<article class="item">
<div class="row">
<div class="cafe-head">${logoImg}<div><strong dir="auto">${escapeHtml(c.nom)}</strong> ${statusBadge}</div></div>
<span class="muted">Seuil : <strong dir="ltr">${escapeHtml(c.seuil_tampons)}</strong> · <span dir="auto">${escapeHtml(c.recompense_label)}</span></span>
</div>
<div class="stats" dir="ltr">
<span>Tampons : <strong>${escapeHtml(c.stamps_count)}</strong></span>
<span>Récompenses : <strong>${escapeHtml(c.rewards_count)}</strong></span>
<span>QR non utilisés : <strong>${escapeHtml(c.unused_tokens_count)}</strong></span>
<span>QR utilisés : <strong>${escapeHtml(c.used_tokens_count)}</strong></span>
${phoneSpan}
</div>
<div class="actions">
<a class="btn" href="/dashboard/${encodeURIComponent(c.id)}">Ouvrir le dashboard</a>
${actionForm}
</div>
</article>`;
}

function renderBatchCard(b: AdminBatchRow): string {
  // Anti-accidental tap without JS: native <details><summary> requires two taps on mobile.
  const revokeControl =
    b.unused_tokens > 0
      ? `<details class="confirm">
<summary>Révoquer les ${escapeHtml(b.unused_tokens)} QR non utilisés</summary>
<p class="muted">Seuls les ${escapeHtml(b.unused_tokens)} QR non scannés seront supprimés. Les ${escapeHtml(b.used_tokens)} QR déjà utilisés resteront intacts.</p>
<form method="post" action="/admin/batches/${encodeURIComponent(b.batch_id)}/revoke">
<button type="submit" class="danger">Confirmer la révocation du lot</button>
</form>
</details>`
      : `<p class="muted">Aucun QR non utilisé restant dans ce lot.</p>`;

  return `<article class="item">
<div class="row">
<strong dir="auto">${escapeHtml(b.cafe_nom)}</strong>
<span class="mono" dir="ltr">${escapeHtml(b.batch_id)}</span>
</div>
<div class="stats" dir="ltr">
<span>Total : <strong>${escapeHtml(b.total_tokens)}</strong></span>
<span>Utilisés : <strong>${escapeHtml(b.used_tokens)}</strong></span>
<span>Restants : <strong>${escapeHtml(b.unused_tokens)}</strong></span>
</div>
${revokeControl}
</article>`;
}

/** Authenticated /admin control panel (HTTP 200). */
export function adminPanelView(overview: AdminOverview, notice?: AdminNotice): string {
  const noticeHtml = notice
    ? `<p class="notice ${notice.kind === "ok" ? "ok" : "err"}">${escapeHtml(notice.text)}</p>`
    : "";

  const pendingCafes = overview.cafes.filter((c) => c.onboarding_status === "pending");
  const managedCafes = overview.cafes.filter((c) => c.onboarding_status !== "pending");

  const pendingList =
    pendingCafes.length > 0
      ? `<div class="list">${pendingCafes.map((c) => renderPendingCafeCard(c, overview.orders)).join("")}</div>`
      : `<p class="muted">Aucune demande d'inscription en attente.</p>`;

  const inviteCard = `<section class="card">
<h2>QR d'inscription gérant (terrain)</h2>
<p class="muted">Faites scanner ce QR code au gérant sur place pour qu'il crée son espace café et choisisse son premier modèle.</p>
<div class="qr-wrap">
<div class="qr-box" aria-label="QR code d'inscription gérant">${overview.invite_qr_svg}</div>
<div class="qr-meta">
<p class="muted" style="margin:0 0 6px">Lien d'invitation actif :</p>
<code class="cmd mono" dir="ltr">${escapeHtml(overview.invite_url)}</code>
<details class="confirm">
<summary>Régénérer le QR</summary>
<p class="muted">L'ancien QR code et l'ancien lien d'invitation seront immédiatement invalidés. Les cafés déjà inscrits restent intacts.</p>
<form method="post" action="/admin/invite/rotate">
<button type="submit" class="danger">Confirmer la régénération</button>
</form>
</details>
</div>
</div>
</section>`;

  const shopBundlesList =
    overview.shop_custom_bundles.length > 0
      ? `<div class="list">${overview.shop_custom_bundles.map(renderCustomBundleCard).join("")}</div>`
      : `<p class="muted">Aucun pack sur mesure commandé pour le moment.</p>`;

  const shopOrdersList =
    overview.shop_orders.length > 0
      ? `<div class="list">${overview.shop_orders.map(renderShopOrderCard).join("")}</div>`
      : `<p class="muted">Aucune commande boutique COD pour le moment.</p>`;

  const shopProductsList =
    overview.shop_products.length > 0
      ? `<div class="design-grid">${overview.shop_products.map(renderShopProductTile).join("")}</div>`
      : `<p class="muted">Aucun article en vente dans la boutique pour le moment.</p>`;

  const shopCategoryOptions = SHOP_CATEGORIES.map(
    (c) => `<option value="${c}">${escapeHtml(SHOP_CATEGORY_LABELS[c] ?? c)}</option>`,
  ).join("");
  const shopFormatOptions = ADMIN_SHOP_FORMATS.map(
    (f) => `<option value="${f}"${f === "A4" ? " selected" : ""}>${escapeHtml(f)}</option>`,
  ).join("");

  const ordersList =
    overview.orders.length > 0
      ? `<div class="list">${overview.orders.map(renderOrderCard).join("")}</div>`
      : `<p class="muted">Aucune commande de paquet pour le moment.</p>`;

  const designsList =
    overview.designs.length > 0
      ? `<div class="design-grid">${overview.designs.map(renderDesignTile).join("")}</div>`
      : `<p class="muted">Aucun modèle enregistré dans le catalogue.</p>`;

  const cafesList =
    managedCafes.length > 0
      ? `<div class="list">${managedCafes.map(renderCafeCard).join("")}</div>`
      : `<p class="muted">Aucun café enregistré pour le moment.</p>`;

  const batchesList =
    overview.batches.length > 0
      ? `<div class="list">${overview.batches.map(renderBatchCard).join("")}</div>`
      : `<p class="muted">Aucun lot QR avec batch_id trouvé.</p>`;

  return layout(
    "Athar — Administration",
    `<header class="top">
<div class="brand">${ATHAR_LOGO}<span>Athar · Administration</span></div>
<form class="inline" method="post" action="/admin/logout">
<button type="submit" class="secondary">Déconnexion</button>
</form>
</header>
${noticeHtml}

${inviteCard}

<section class="card">
<h2>Demandes d'inscription en attente (${escapeHtml(pendingCafes.length)})</h2>
${pendingList}
</section>

<section class="card">
<h2>Commandes Boutique (COD) (${escapeHtml(overview.shop_orders.length)})</h2>
${shopOrdersList}
</section>

<section class="card">
<h2>Packs sur mesure (COD) (${escapeHtml(overview.shop_custom_bundles.length)})</h2>
${shopBundlesList}
</section>

<section class="card">
<div class="row" style="margin-bottom:8px">
<h2 style="margin:0">Boutique — Articles en vente (${escapeHtml(overview.shop_products.length)})</h2>
<a class="btn" href="/boutique" target="_blank" rel="noopener noreferrer">Voir /boutique</a>
</div>
<p class="muted" style="margin:0 0 12px">Catalogue grand public vendu en paiement à la livraison (COD) ou par DM — distinct du catalogue B2B des cafés.</p>
<form method="post" action="/admin/shop/products" enctype="multipart/form-data">
<div class="grid">
<div>
<label for="shop_title">Nom de l'article</label>
<input id="shop_title" name="title" dir="auto" required minlength="2" maxlength="100" placeholder="Pack Médina de Tunis">
</div>
<div>
<label for="shop_category">Catégorie</label>
<select id="shop_category" name="category" required>${shopCategoryOptions}</select>
</div>
<div>
<label for="shop_format">Format</label>
<select id="shop_format" name="format" required>${shopFormatOptions}</select>
</div>
<div>
<label for="shop_price_dt">Prix (DT)</label>
<input id="shop_price_dt" name="price_dt" type="text" dir="ltr" inputmode="decimal" required placeholder="15 ou 15.5">
</div>
<div>
<label for="shop_compare_at_dt">Prix barré (DT, optionnel)</label>
<input id="shop_compare_at_dt" name="compare_at_price_dt" type="text" dir="ltr" inputmode="decimal" placeholder="ex. 25">
</div>
<div>
<label for="shop_promo_label">Badge promo (optionnel)</label>
<input id="shop_promo_label" name="promo_label" dir="auto" maxlength="40" placeholder="Offre Duo, Best-seller…">
</div>
<div>
<label for="shop_file">Images PNG/JPEG (1 à 12 fichiers, 3,5 Mo max chacun)</label>
<input id="shop_file" type="file" name="files" accept="image/png,image/jpeg" multiple required>
</div>
</div>
<div style="margin-top:10px">
<label for="shop_description">Description courte (optionnelle, 500 car. max)</label>
<textarea id="shop_description" name="description" dir="auto" maxlength="500" rows="2" placeholder="Papier 160g imprimé en Tunisie, idéal pour feutres et crayons…"></textarea>
</div>
<button type="submit" class="primary full">Ajouter à la boutique</button>
</form>
${shopProductsList}
</section>

<section class="card">
<h2>Commandes de paquets (${escapeHtml(overview.orders.length)})</h2>
${ordersList}
</section>

<section class="card">
<h2>Catalogue de dessins (${escapeHtml(overview.designs.length)})</h2>
<p class="muted" style="margin:-4px 0 12px">Ces dessins sont des œuvres du catalogue Athar réutilisables par tous les cafés. Donnez-leur un nom d'œuvre indépendant d'un nom de café (ex. <em>Terrasse d'été</em>, <em>Mandala Sidi Bou</em>).</p>
<form method="post" action="/admin/designs" enctype="multipart/form-data">
<div class="grid">
<div>
<label for="design_title">Nom du modèle</label>
<input id="design_title" name="title" dir="auto" required minlength="2" maxlength="80" placeholder="Terrasse d'été">
</div>
<div>
<label for="design_theme">Thème</label>
<select id="design_theme" name="theme" required>
<option value="cafe_chill">Café Chill</option>
<option value="mandala">Mandala</option>
<option value="enfants">Enfants</option>
<option value="mixte">Mixte</option>
</select>
</div>
<div>
<label for="design_format">Format</label>
<select id="design_format" name="format" required>
<option value="A4" selected>A4</option>
<option value="A5">A5</option>
<option value="A3">A3</option>
</select>
</div>
<div>
<label for="design_file">Fichier dessin (PNG/JPEG, 3,5 Mo max)</label>
<input id="design_file" type="file" name="file" accept="image/png,image/jpeg" required>
</div>
</div>
<button type="submit" class="primary full">Ajouter au catalogue</button>
</form>
${designsList}
</section>

<section class="card">
<h2>Cafés (${escapeHtml(managedCafes.length)})</h2>
${cafesList}
</section>

<section class="card">
<h2>Créer un café pilote</h2>
<form method="post" action="/admin/cafes">
<div class="grid">
<div>
<label for="nom">Nom du café</label>
<input id="nom" name="nom" dir="auto" required maxlength="80" placeholder="Café El Medina">
</div>
<div>
<label for="recompense_label">Libellé récompense</label>
<input id="recompense_label" name="recompense_label" dir="auto" required maxlength="120" placeholder="1 Espresso offert">
</div>
<div>
<label for="seuil_tampons">Seuil de tampons (1–50)</label>
<input id="seuil_tampons" name="seuil_tampons" type="number" dir="ltr" min="1" max="50" required value="5">
</div>
<div>
<label for="pin_du_jour">PIN du jour (6 chiffres)</label>
<input id="pin_du_jour" name="pin_du_jour" type="text" dir="ltr" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="123456">
</div>
<div>
<label for="owner_pin">Code PIN (6 chiffres) ou mot de passe</label>
<input id="owner_pin" name="owner_pin" type="password" dir="ltr" maxlength="64" autocomplete="new-password" required placeholder="6 chiffres ou 8+ car. avec lettre">
</div>
<div>
<label for="telephone">Téléphone WhatsApp (optionnel, ex: 22 123 456)</label>
<input id="telephone" name="telephone" type="tel" dir="ltr" maxlength="20" placeholder="22 123 456">
</div>
<div>
<label for="logo_url">URL du logo (https://…, optionnelle)</label>
<input id="logo_url" name="logo_url" type="url" dir="ltr" maxlength="500" placeholder="https://…">
</div>
</div>
<button type="submit" class="primary full">Créer le café</button>
</form>
</section>

<section class="card">
<h2>Lots QR récents (${escapeHtml(overview.batches.length)})</h2>
${batchesList}
</section>`,
  );
}
