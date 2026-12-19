// Server-rendered HTML for the internal /admin panel: zero client JS,
// matching the Athar visual identity (#0E1620, #EFE8DA, #ED5C45).

import { escapeHtml } from "../s/[token]/views";

export type AdminCafeRow = {
  id: string;
  nom: string;
  logo_url: string | null;
  recompense_label: string;
  seuil_tampons: number;
  actif: boolean;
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

export type AdminOverview = {
  cafes: AdminCafeRow[];
  batches: AdminBatchRow[];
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
:root{--cream:#EFE8DA;--muted:#8B97A4;--coral:#ED5C45;--navy:#0E1620;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.15);--ok:#6CE08A;--err:#FF8E7A;color-scheme:dark}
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
.badge.on{color:var(--ok);border-color:rgba(108,224,138,.45)}
.badge.off{color:var(--err);border-color:rgba(255,142,122,.45)}
.stats{display:flex;flex-wrap:wrap;gap:12px;margin:10px 0 0;font-size:.86rem;color:var(--muted)}
.stats strong{color:var(--cream)}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
label{display:block;font-size:.85rem;color:var(--muted);margin:0 0 5px}
input{display:block;width:100%;padding:12px 14px;font-size:1rem;color:var(--cream);background:rgba(14,22,32,.6);
border:1px solid var(--line);border-radius:12px;outline:none}
input:focus{border-color:var(--coral);box-shadow:0 0 0 3px rgba(237,92,69,.28)}
button,.btn{display:inline-block;padding:10px 16px;font-size:.92rem;font-weight:700;border-radius:12px;text-decoration:none;cursor:pointer;border:0}
button.primary{color:var(--navy);background:var(--coral)}
button.secondary,.btn{color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line)}
button.danger{color:var(--err);background:transparent;border:1.5px solid var(--err)}
button.full{width:100%;padding:14px;font-size:1.05rem;margin-top:12px}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--cream);outline-offset:2px}
a{color:var(--cream)}
details.confirm{margin-top:10px}
details.confirm summary{display:inline-block;padding:8px 12px;border-radius:10px;font-size:.86rem;font-weight:700;
color:var(--err);border:1px solid rgba(255,142,122,.45);cursor:pointer;list-style:none}
details.confirm summary::-webkit-details-marker{display:none}
details.confirm[open]{padding:12px;border-radius:12px;border:1px solid rgba(255,142,122,.4);background:rgba(237,92,69,.08)}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.84rem;word-break:break-all}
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

/** Generic message page (403 CSRF, 404 unknown resource). */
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

function renderCafeCard(c: AdminCafeRow): string {
  const safeLogo = safeHttpsUrl(c.logo_url);
  const logoImg = safeLogo
    ? `<img src="${escapeHtml(safeLogo)}" alt="" width="36" height="36">`
    : "";
  const statusBadge = c.actif
    ? `<span class="badge on">Actif</span>`
    : `<span class="badge off">Désactivé</span>`;
  const nextActif = c.actif ? "0" : "1";
  const toggleLabel = c.actif ? "Désactiver" : "Activer";
  const toggleClass = c.actif ? "danger" : "secondary";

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
</div>
<div class="actions">
<a class="btn" href="/dashboard/${encodeURIComponent(c.id)}">Ouvrir le dashboard</a>
<form class="inline" method="post" action="/admin/cafes/${encodeURIComponent(c.id)}">
<input type="hidden" name="actif" value="${nextActif}">
<button type="submit" class="${toggleClass}">${toggleLabel}</button>
</form>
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

  const cafesList =
    overview.cafes.length > 0
      ? `<div class="list">${overview.cafes.map(renderCafeCard).join("")}</div>`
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

<section class="card">
<h2>Cafés (${escapeHtml(overview.cafes.length)})</h2>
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
<label for="owner_pin">PIN propriétaire (6 chiffres)</label>
<input id="owner_pin" name="owner_pin" type="password" dir="ltr" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required>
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
