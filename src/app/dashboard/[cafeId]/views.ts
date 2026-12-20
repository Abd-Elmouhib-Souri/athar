import { NextResponse } from "next/server";

import { ORDER_STATUS_LABELS, PACK_THEME_LABELS } from "@/lib/phone";
import { logServerError } from "@/lib/server-error";

// Server-rendered HTML for the owner dashboard: no client JS, so it stays
// fast on a café's phone or old tablet.

export type Cafe = {
  id: string;
  nom: string;
  logo_url: string | null;
  recompense_label: string;
  seuil_tampons: number;
  pin_du_jour: string | null;
  telephone: string | null;
  actif?: boolean;
  onboarding_status?: "pending" | "approved" | "rejected" | string;
};

export type ActiveDesign = {
  id: string;
  title: string;
  theme: string;
  format: string;
  mime_type: string;
  created_at: string;
};

export type CafeOrder = {
  id: string;
  pack_theme: string;
  pack_format: string;
  quantity: number;
  notes: string | null;
  snapshot_cafe_name: string;
  snapshot_reward: string;
  snapshot_threshold: number;
  design_id?: string | null;
  design_title_snapshot?: string | null;
  status: string;
  batch_id: string | null;
  created_at: string;
  updated_at: string;
};

export type Stats = {
  scans_aujourdhui: number;
  scans_par_jour: { jour: string; n: number }[];
  heures_pointe: { heure: number; n: number }[];
  clients_total: number;
  clients_fideles: number;
  recompenses_total: number;
  recompenses_30j: number;
};

export type DashboardViewOptions = {
  editSettings?: boolean;
  activeDesigns?: ActiveDesign[];
  publicBaseUrl?: string;
  secretError?: string;
};

// Every dynamic value is escaped before it goes into the markup.
export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Strict https:// validation via URL parser matching the DB CHECK constraint.
function safeHttpsUrl(raw: string | null): string | null {
  if (!raw || raw.length > 500 || /[\s"<>]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

// Pragmatic CSP tailored to the server-rendered owner dashboard.
const DASHBOARD_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' https: data:",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

/** HTML response; private pages are never cached or indexed. */
export function html(body: string, status = 200): NextResponse {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // No Referer to other sites, but the real Origin on our own form
      // POSTs ("no-referrer" would make browsers send Origin: null and the
      // login/settings CSRF check would refuse every submit).
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      // The dashboard must never be framed by another site (clickjacking).
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": DASHBOARD_CSP,
    },
  });
}

// Chart colors: one sequential blue for a single series, recessive grid,
// text in text inks (never in the series color). Dark mode has its own steps.
const STYLE = `
:root{--surface:#fff;--page:#f6f6f6;--ink:#1a1a1a;--ink-2:#5c5c5c;--grid:#e7e7e7;--bar:#257de0;--err:#b00020;--ok:#1b7f3b;--accent:#ED5C45}
@media (prefers-color-scheme:dark){:root{--surface:#191919;--page:#111;--ink:#ededed;--ink-2:#a3a3a3;--grid:#303030;--bar:#338ced;--err:#ff6b7f;--ok:#5cc97a;--accent:#ED5C45}}
body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:var(--page);color:var(--ink)}
main{max-width:760px;margin:0 auto}
header{display:flex;align-items:center;gap:12px}
header img{border-radius:50%;object-fit:cover}
h1{font-size:1.3rem;margin:0}
h2{font-size:1rem;margin:0 0 8px}
section{background:var(--surface);border-radius:12px;padding:16px;margin:12px 0}
.sec-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.sec-head h2{margin:0}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:12px 0}
.tile{background:var(--surface);border-radius:12px;padding:14px}
.tile .v{font-size:1.8rem;font-weight:700}
.tile .l,.muted{color:var(--ink-2);font-size:.85rem}
.pin{font-size:2.2rem;font-weight:700;letter-spacing:.3em}
svg text{fill:var(--ink-2);font-size:11px}
svg .cap{fill:var(--ink);font-weight:600}
svg .bar{fill:var(--bar)}
svg .grid{stroke:var(--grid);stroke-width:1}
svg .hit{fill:transparent}
svg .hit:hover+.bar,svg .hit:focus+.bar{opacity:.75}
table{border-collapse:collapse;font-size:.85rem;margin-top:8px}
td,th{padding:2px 10px;text-align:right}
label{display:block;margin:10px 0 4px;font-size:.9rem}
input,select,textarea{font-size:1rem;padding:10px;width:100%;box-sizing:border-box;border:1px solid var(--grid);border-radius:8px;background:var(--surface);color:var(--ink);font-family:inherit}
button,.btn-link{display:inline-block;font-size:.95rem;padding:10px 16px;border:0;border-radius:8px;background:var(--ink);color:var(--surface);margin-top:12px;cursor:pointer;text-decoration:none;font-weight:600}
.btn-secondary{background:transparent;color:var(--ink);border:1px solid var(--grid)}
.btn-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.err{color:var(--err);font-weight:600}.okmsg{color:var(--ok);font-weight:600}
form.inline{display:inline}
dl.kv{display:grid;grid-template-columns:minmax(140px,190px) 1fr;gap:8px 14px;margin:10px 0 4px;font-size:.92rem}
dl.kv dt{color:var(--ink-2)}
dl.kv dd{margin:0;font-weight:600;word-break:break-word}
@media (max-width:520px){dl.kv{grid-template-columns:1fr}}
.recap{border:1px solid var(--grid);border-radius:10px;padding:12px;margin:10px 0 12px;font-size:.9rem}
.recap p{margin:4px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}
.design-picker{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:10px 0 14px}
.design-opt{position:relative}
.design-radio{position:absolute;opacity:0;width:1px;height:1px}
.design-card{display:flex;flex-direction:column;gap:6px;margin:0;padding:10px;border:2px solid var(--grid);border-radius:12px;cursor:pointer;background:var(--surface)}
.design-card img{width:100%;aspect-ratio:3/4;object-fit:contain;border-radius:8px;background:#fff;padding:4px;border:1px solid var(--grid)}
.design-radio:checked+.design-card{border-color:var(--accent);box-shadow:0 0 0 2px rgba(237,92,69,.25)}
.design-radio:focus-visible+.design-card{outline:2px solid var(--ink);outline-offset:2px}
.order-list{display:grid;gap:10px;margin-top:12px}
.order-item{border:1px solid var(--grid);border-radius:10px;padding:12px;font-size:.9rem}
.order-top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.78rem;font-weight:700;border:1px solid var(--grid)}
.badge.pending,.badge.in_progress{color:var(--bar);border-color:var(--bar)}
.badge.ready,.badge.delivered{color:var(--ok);border-color:var(--ok)}
.badge.cancelled{color:var(--err);border-color:var(--err)}
.pending-banner{border:2px solid var(--accent);background:rgba(237,92,69,.1);border-radius:12px;padding:16px;margin:12px 0}
.pending-banner h2{margin:0 0 6px;color:var(--accent)}
.pending-banner p{margin:6px 0}
.direct-link{display:inline-block;padding:6px 10px;border-radius:8px;border:1px solid var(--grid);background:var(--surface);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.86rem;word-break:break-all;color:var(--ink)}
.order-sent-box{border:1px solid var(--ok);background:rgba(27,127,59,.1);border-radius:10px;padding:14px;margin:10px 0 14px}
details.secret-box{margin-top:16px;padding:12px 14px;border:1px solid var(--grid);border-radius:10px}
details.secret-box summary{cursor:pointer;font-weight:700;font-size:.94rem}
`;

function layout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

// Only https logos are rendered (same rule as the DB constraint).
function logo(cafe: Pick<Cafe, "nom" | "logo_url">, size: number): string {
  const safeUrl = safeHttpsUrl(cafe.logo_url);
  if (!safeUrl) return "";
  return `<img src="${escapeHtml(safeUrl)}" alt="" width="${escapeHtml(size)}" height="${escapeHtml(size)}">`;
}

/** Owner login form (6-digit PIN or 8-64 char password). */
export function loginView(cafe: Pick<Cafe, "id" | "nom" | "logo_url">, error?: string): string {
  return layout(
    `${cafe.nom} — tableau de bord`,
    `<header>${logo(cafe, 48)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1></header>
<section>
<h2>Espace propriétaire</h2>
<p class="muted">Entrez votre code PIN (6 chiffres) ou votre mot de passe propriétaire (pas le PIN du jour).<br><span dir="auto">Ekteb el code wala el mot de passe mte3ek.</span></p>
${error ? `<p class="err">${escapeHtml(error)}</p>` : ""}
<form method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/login">
<label for="pin">Code PIN ou mot de passe propriétaire</label>
<input id="pin" type="password" name="pin" dir="ltr" maxlength="64" autocomplete="current-password" required>
<button type="submit">Entrer</button>
</form>
</section>`,
  );
}

/** Generic message page (unknown café, refused request). */
export function messageView(title: string, text: string): string {
  return layout(title, `<section><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></section>`);
}

/** Refusal page shown when a café's onboarding request has been rejected. */
export function rejectedView(cafe: Pick<Cafe, "nom" | "logo_url">): string {
  return layout(
    `${cafe.nom} — accès refusé`,
    `<header>${logo(cafe, 48)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1></header>
<section>
<h2>Inscription non retenue</h2>
<p>La demande d'inscription de ce café a été refusée par Athar. L'accès au tableau de bord est désactivé.</p>
<p class="muted">Si vous pensez qu'il s'agit d'une erreur, contactez directement l'équipe Athar.</p>
</section>`,
  );
}

/**
 * Unexpected server/DB failure. Branded when the café was already loaded,
 * generic otherwise. Only a short reference is shown, never the error.
 */
export function errorView(cafe: Pick<Cafe, "nom" | "logo_url"> | null, ref: string): string {
  const head = cafe
    ? `<header>${logo(cafe, 48)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1></header>`
    : "";
  return layout(
    cafe ? `${cafe.nom} — erreur` : "Erreur",
    `${head}
<section>
<h2>Oups, un souci technique</h2>
<p>Le tableau de bord n'a pas pu se charger. Aucune donnée n'a été perdue : réessayez dans un instant.</p>
<p class="muted" dir="auto">Famma mochkla sghira, 3awed jarreb ba3d chwaya.</p>
<p class="muted" dir="ltr">Réf. ${escapeHtml(ref)}</p>
</section>`,
  );
}

/** Friendly 500: sanitised log entry + branded error page. */
export function serverError(
  scope: string,
  err: unknown,
  cafe: Pick<Cafe, "nom" | "logo_url"> | null,
): NextResponse {
  const res = html(errorView(cafe, logServerError(scope, err)), 500);
  res.headers.set("Retry-After", "30");
  return res;
}

// ---------------------------------------------------------------------------
// Column chart (one series): <= 24px columns, 4px rounded top, square at the
// baseline, native hover tooltip per column, value only on the tallest one.
// ---------------------------------------------------------------------------
type Point = { label: string; tooltip: string; n: number; tick: boolean };

function columnChart(points: Point[], ariaLabel: string): string {
  const W = 700;
  const H = 170;
  const top = 18; // room for the cap label
  const base = H - 20; // room for x labels
  const slot = W / points.length;
  const barW = Math.min(24, slot * 0.6);
  const max = Math.max(1, ...points.map((p) => p.n));
  const peak = points.reduce((best, p) => (p.n > best.n ? p : best), points[0]);

  const cols = points
    .map((p, i) => {
      const x = i * slot + (slot - barW) / 2;
      const h = ((base - top) * p.n) / max;
      const y = base - h;
      const r = Math.min(4, h, barW / 2);
      // Rounded data-end on top, square corners on the baseline.
      const bar =
        p.n > 0
          ? `<path class="bar" d="M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + barW - r}Q${x + barW},${y} ${x + barW},${y + r}V${base}Z"/>`
          : "";
      // Hit target spans the whole slot (bigger than the mark), carries the tooltip.
      const hit = `<rect class="hit" x="${i * slot}" y="${top}" width="${slot}" height="${base - top}" tabindex="0"><title>${escapeHtml(p.tooltip)}</title></rect>`;
      const cap =
        p === peak && p.n > 0
          ? `<text class="cap" x="${x + barW / 2}" y="${y - 5}" text-anchor="middle">${escapeHtml(p.n)}</text>`
          : "";
      const tick = p.tick
        ? `<text x="${i * slot + slot / 2}" y="${H - 5}" text-anchor="middle">${escapeHtml(p.label)}</text>`
        : "";
      return hit + bar + cap + tick;
    })
    .join("");

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escapeHtml(ariaLabel)}">
<line class="grid" x1="0" x2="${W}" y1="${base}" y2="${base}"/>
${cols}
</svg>`;
}

// Same data as a table, for screen readers and exact values.
function dataTable(head: [string, string], rows: [string, number][]): string {
  return `<details><summary class="muted">Voir le tableau</summary><table>
<tr><th>${escapeHtml(head[0])}</th><th>${escapeHtml(head[1])}</th></tr>
${rows.map(([a, b]) => `<tr><td>${escapeHtml(a)}</td><td>${escapeHtml(b)}</td></tr>`).join("")}
</table></details>`;
}

// "2026-12-17" -> "17/12" (day labels in the café's own calendar).
function dayLabel(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

function formatOrderDate(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

function renderSettingsSection(
  cafe: Cafe,
  notice: { kind: "ok" | "err"; text: string } | undefined,
  editMode: boolean,
  secretError?: string,
): string {
  const noticeHtml = notice
    ? `<p class="${notice.kind === "ok" ? "okmsg" : "err"}">${escapeHtml(notice.text)}</p>`
    : "";

  if (!editMode) {
    const safeLogo = safeHttpsUrl(cafe.logo_url);
    const logoDisplay = safeLogo ? escapeHtml(safeLogo) : "Aucun";
    const phoneDisplay = cafe.telephone ? `+${escapeHtml(cafe.telephone)}` : "Non renseigné";
    return `<section id="settings">
<div class="sec-head">
<h2>Réglages du café</h2>
<a class="btn-link btn-secondary" style="margin-top:0" href="/dashboard/${encodeURIComponent(cafe.id)}?edit=settings#settings">Modifier</a>
</div>
${noticeHtml}
<dl class="kv">
<dt>Nom</dt><dd dir="auto">${escapeHtml(cafe.nom)}</dd>
<dt>Logo</dt><dd dir="ltr">${logoDisplay}</dd>
<dt>Récompense</dt><dd dir="auto">${escapeHtml(cafe.recompense_label)}</dd>
<dt>Tampons nécessaires</dt><dd dir="ltr">${escapeHtml(cafe.seuil_tampons)}</dd>
<dt>Téléphone WhatsApp</dt><dd dir="ltr">${phoneDisplay}</dd>
</dl>
</section>`;
  }

  const secretErrHtml = secretError ? `<p class="err">${escapeHtml(secretError)}</p>` : "";
  const secretDetailsOpen = secretError ? " open" : "";

  return `<section id="settings">
<h2>Réglages du café</h2>
${noticeHtml}
<form method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/settings">
<label for="nom">Nom du café</label>
<input id="nom" name="nom" dir="auto" required maxlength="80" value="${escapeHtml(cafe.nom)}">
<label for="logo_url">Lien du logo (https://…)</label>
<input id="logo_url" name="logo_url" dir="ltr" type="url" maxlength="500" placeholder="https://…" value="${escapeHtml(cafe.logo_url)}">
<label for="recompense_label">Récompense</label>
<input id="recompense_label" name="recompense_label" dir="auto" required maxlength="120" value="${escapeHtml(cafe.recompense_label)}">
<label for="seuil_tampons">Tampons nécessaires</label>
<input id="seuil_tampons" name="seuil_tampons" dir="ltr" type="number" min="1" max="50" required value="${escapeHtml(cafe.seuil_tampons)}">
<label for="telephone">Téléphone WhatsApp (ex: 22 123 456)</label>
<input id="telephone" name="telephone" dir="ltr" type="tel" maxlength="20" placeholder="22 123 456" value="${escapeHtml(cafe.telephone)}">
<div class="btn-row">
<button type="submit">Enregistrer</button>
<a class="btn-link btn-secondary" href="/dashboard/${encodeURIComponent(cafe.id)}#settings">Annuler</a>
</div>
</form>

<details class="secret-box"${secretDetailsOpen}>
<summary>Changer mon PIN / mot de passe</summary>
<p class="muted" style="margin:8px 0 4px">Choisissez soit un code PIN à 6 chiffres, soit un mot de passe de 8 à 64 caractères contenant au moins une lettre.</p>
${secretErrHtml}
<form method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/secret">
<label for="current_secret">Code PIN ou mot de passe actuel</label>
<input id="current_secret" name="current_secret" type="password" dir="ltr" maxlength="64" autocomplete="current-password" required>
<label for="new_secret">Nouveau code PIN (6 chiffres) ou mot de passe</label>
<input id="new_secret" name="new_secret" type="password" dir="ltr" maxlength="64" autocomplete="new-password" required>
<label for="confirm_secret">Confirmer le nouveau code PIN ou mot de passe</label>
<input id="confirm_secret" name="confirm_secret" type="password" dir="ltr" maxlength="64" autocomplete="new-password" required>
<button type="submit">Mettre à jour l'accès</button>
</form>
</details>
</section>`;
}

function renderDesignSelector(activeDesigns: ActiveDesign[]): string {
  if (activeDesigns.length === 0) {
    return `<div>
<label for="pack_theme">Thème</label>
<select id="pack_theme" name="pack_theme" required>
<option value="cafe_chill">Café Chill</option>
<option value="mandala">Mandala</option>
<option value="enfants">Enfants</option>
<option value="mixte">Mixte</option>
</select>
</div>`;
  }

  const cards = activeDesigns
    .map((d, idx) => {
      const themeLabel = PACK_THEME_LABELS[d.theme] ?? d.theme;
      const inputId = `design-${escapeHtml(d.id)}`;
      const checked = idx === 0 ? " checked" : "";
      return `<div class="design-opt">
<input class="design-radio" type="radio" id="${inputId}" name="design_id" value="${escapeHtml(d.id)}"${checked} required>
<label class="design-card" for="${inputId}">
<img src="/designs/${encodeURIComponent(d.id)}/image" alt="${escapeHtml(d.title)}" loading="lazy">
<strong dir="auto">${escapeHtml(d.title)}</strong>
<span class="muted">${escapeHtml(d.format)} · ${escapeHtml(themeLabel)}</span>
</label>
</div>`;
    })
    .join("");

  return `<p class="muted" style="margin:8px 0 4px">Choisissez votre modèle de coloriage :</p>
<div class="design-picker">${cards}</div>`;
}

function renderOrderHistory(orders: CafeOrder[]): string {
  if (orders.length === 0) {
    return `<p class="muted">Aucune commande de paquet envoyée pour le moment.</p>`;
  }
  return `<div class="order-list">${orders
    .map((o) => {
      const themeLabel = PACK_THEME_LABELS[o.pack_theme] ?? o.pack_theme;
      const statusLabel = ORDER_STATUS_LABELS[o.status] ?? o.status;
      const statusClass = /^[a-z_]+$/.test(o.status) ? o.status : "pending";
      const modelPart = o.design_title_snapshot
        ? ` · Modèle : <strong dir="auto">${escapeHtml(o.design_title_snapshot)}</strong>`
        : "";
      const notesHtml = o.notes
        ? `<p class="muted" dir="auto">Notes : ${escapeHtml(o.notes)}</p>`
        : "";
      return `<article class="order-item">
<div class="order-top">
<strong dir="ltr">${escapeHtml(o.quantity)} dessins · ${escapeHtml(themeLabel)} · ${escapeHtml(o.pack_format)}</strong>
<span class="badge ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span>
</div>
<p class="muted">Impression : <span dir="auto">${escapeHtml(o.snapshot_cafe_name)}</span> · <span dir="auto">${escapeHtml(o.snapshot_reward)}</span> (<span dir="ltr">${escapeHtml(o.snapshot_threshold)}</span> tampons)${modelPart} · <span dir="ltr">${escapeHtml(formatOrderDate(o.created_at))}</span></p>
${notesHtml}
</article>`;
    })
    .join("")}</div>`;
}

/** Full dashboard: stats, today's PIN, read/edit settings, and pack order workflow. */
export function dashboardView(
  cafe: Cafe,
  stats: Stats,
  notice?: { kind: "ok" | "err"; text: string },
  orders: CafeOrder[] = [],
  orderNotice?: { kind: "ok" | "err"; text: string },
  options: DashboardViewOptions = {},
): string {
  const editSettings = Boolean(options.editSettings);
  const activeDesigns = options.activeDesigns ?? [];

  const days: Point[] = stats.scans_par_jour.map((d, i, all) => ({
    label: dayLabel(d.jour),
    tooltip: `${dayLabel(d.jour)} : ${d.n} scan(s)`,
    n: d.n,
    // Label every other day, always including today (last column).
    tick: (all.length - 1 - i) % 2 === 0,
  }));
  const hours: Point[] = stats.heures_pointe.map((h) => ({
    label: `${h.heure}h`,
    tooltip: `${h.heure}h–${h.heure + 1}h : ${h.n} scan(s)`,
    n: h.n,
    tick: h.heure % 3 === 0,
  }));
  const busiest = stats.heures_pointe.reduce(
    (best, h) => (h.n > best.n ? h : best),
    stats.heures_pointe[0],
  );

  const tile = (value: number | string, label: string) =>
    `<div class="tile"><div class="v" dir="ltr">${escapeHtml(value)}</div><div class="l">${escapeHtml(label)}</div></div>`;

  const orderNoticeHtml = orderNotice
    ? `<p class="${orderNotice.kind === "ok" ? "okmsg" : "err"}">${escapeHtml(orderNotice.text)}</p>`
    : "";

  const busiestText =
    busiest && busiest.n > 0
      ? `Heure la plus chargée : ${escapeHtml(busiest.heure)}h–${escapeHtml(busiest.heure + 1)}h`
      : "Pas encore de scans.";

  const hasDesigns = activeDesigns.length > 0;
  const designSelectorHtml = renderDesignSelector(activeDesigns);
  const isPending = cafe.onboarding_status === "pending";
  const hasInitialOrder = orders.some((o) => o.status !== "cancelled");
  const directPath = `/dashboard/${cafe.id}`;
  const fullDirectUrl = options.publicBaseUrl
    ? `${options.publicBaseUrl.replace(/\/+$/, "")}${directPath}`
    : directPath;

  // Avoid showing a duplicate generic success line when the pending initial-order
  // confirmation box is already visible.
  const showOrderNotice =
    orderNotice && !(isPending && hasInitialOrder && orderNotice.kind === "ok");
  const effectiveOrderNoticeHtml = showOrderNotice ? orderNoticeHtml : "";

  const pendingBannerHtml = isPending
    ? `<section class="pending-banner" aria-label="Compte en attente de validation">
<h2>Compte en attente de validation</h2>
<p>Compte créé — en attente de validation par Athar. Choisissez dès maintenant votre premier modèle de dessin ci-dessous pour envoyer votre demande de paquet.</p>
<p class="muted">Conservez le lien direct vers votre espace café pour vous reconnecter avec votre PIN ou mot de passe propriétaire :</p>
<p><a class="direct-link" href="${escapeHtml(directPath)}" dir="ltr">${escapeHtml(fullDirectUrl)}</a></p>
</section>`
    : "";

  const orderFormHtml =
    isPending && hasInitialOrder
      ? `<div class="order-sent-box">
<p class="okmsg" style="margin:0 0 4px">Première commande transmise</p>
<p style="margin:0">Votre demande initiale de paquet a bien été envoyée et attend la validation d'Athar. Vous pourrez commander d'autres paquets dès que votre compte sera activé.</p>
</div>`
      : `<div class="recap">
<p class="muted">Réglages actuels qui seront figés et imprimés sur ce paquet :</p>
<p><strong>Nom :</strong> <span dir="auto">${escapeHtml(cafe.nom)}</span></p>
<p><strong>Récompense :</strong> <span dir="auto">${escapeHtml(cafe.recompense_label)}</span></p>
<p><strong>Seuil :</strong> <span dir="ltr">${escapeHtml(cafe.seuil_tampons)}</span> tampons</p>
</div>
<form method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/orders">
${hasDesigns ? designSelectorHtml : ""}
<div class="grid">
${hasDesigns ? "" : designSelectorHtml}
<div>
<label for="pack_format">Format</label>
<select id="pack_format" name="pack_format" required>
<option value="A5">A5</option>
<option value="A4" selected>A4</option>
<option value="A3">A3</option>
</select>
</div>
<div>
<label for="quantity">Quantité</label>
<select id="quantity" name="quantity" required>
<option value="50">50</option>
<option value="100" selected>100</option>
<option value="250">250</option>
<option value="500">500</option>
</select>
</div>
</div>
<label for="notes">Notes (optionnel, 300 caractères max)</label>
<textarea id="notes" name="notes" dir="auto" maxlength="300" rows="2" placeholder="Précisions éventuelles pour l'impression…"></textarea>
<button type="submit">Envoyer la demande</button>
</form>`;

  return layout(
    `${cafe.nom} — tableau de bord`,
    `<header>${logo(cafe, 48)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1>
<form class="inline" method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/logout" style="margin-left:auto"><button type="submit">Quitter</button></form></header>

${pendingBannerHtml}

<section>
<h2>PIN du jour</h2>
<div class="pin" dir="ltr">${cafe.pin_du_jour ? escapeHtml(cafe.pin_du_jour) : "—"}</div>
<p class="muted">À taper par le serveur sur le téléphone du client pour valider une récompense.</p>
</section>

<div class="tiles">
${tile(stats.scans_aujourdhui, "scans aujourd'hui")}
${tile(stats.clients_total, "clients inscrits")}
${tile(stats.clients_fideles, "clients revenus (2 jours ou +)")}
${tile(stats.recompenses_total, `récompenses données (${stats.recompenses_30j} sur 30 j)`)}
</div>

<section>
<h2>Scans par jour — 14 derniers jours</h2>
${columnChart(days, "Scans par jour sur les 14 derniers jours")}
${dataTable(["Jour", "Scans"], stats.scans_par_jour.map((d) => [dayLabel(d.jour), d.n]))}
</section>

<section>
<h2>Heures de pointe — 30 derniers jours</h2>
<p class="muted">${busiestText}</p>
${columnChart(hours, "Scans par heure sur les 30 derniers jours")}
${dataTable(["Heure", "Scans"], stats.heures_pointe.map((h) => [`${h.heure}h`, h.n]))}
</section>

${renderSettingsSection(cafe, notice, editSettings, options.secretError)}

<section id="orders">
<h2>Commander un paquet de dessins</h2>
${effectiveOrderNoticeHtml}
${orderFormHtml}
<h2 style="margin-top:20px">Historique des commandes</h2>
${renderOrderHistory(orders)}
</section>`,
  );
}
