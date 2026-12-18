import { NextResponse } from "next/server";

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
:root{--surface:#fff;--page:#f6f6f6;--ink:#1a1a1a;--ink-2:#5c5c5c;--grid:#e7e7e7;--bar:#257de0;--err:#b00020;--ok:#1b7f3b}
@media (prefers-color-scheme:dark){:root{--surface:#191919;--page:#111;--ink:#ededed;--ink-2:#a3a3a3;--grid:#303030;--bar:#338ced;--err:#ff6b7f;--ok:#5cc97a}}
body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:var(--page);color:var(--ink)}
main{max-width:760px;margin:0 auto}
header{display:flex;align-items:center;gap:12px}
header img{border-radius:50%;object-fit:cover}
h1{font-size:1.3rem;margin:0}
h2{font-size:1rem;margin:0 0 8px}
section{background:var(--surface);border-radius:12px;padding:16px;margin:12px 0}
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
input{font-size:1rem;padding:10px;width:100%;box-sizing:border-box;border:1px solid var(--grid);border-radius:8px;background:var(--surface);color:var(--ink)}
button{font-size:1rem;padding:10px 16px;border:0;border-radius:8px;background:var(--ink);color:var(--surface);margin-top:12px}
.err{color:var(--err)}.okmsg{color:var(--ok)}
form.inline{display:inline}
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

/** Owner PIN form. */
export function loginView(cafe: Pick<Cafe, "id" | "nom" | "logo_url">, error?: string): string {
  return layout(
    `${cafe.nom} — tableau de bord`,
    `<header>${logo(cafe, 48)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1></header>
<section>
<h2>Espace propriétaire</h2>
<p class="muted">Entrez votre code propriétaire (pas le PIN du jour).<br><span dir="auto">Ekteb el code mte3ek.</span></p>
${error ? `<p class="err">${escapeHtml(error)}</p>` : ""}
<form method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/login">
<input type="password" name="pin" dir="ltr" inputmode="numeric" autocomplete="current-password" required>
<button type="submit">Entrer</button>
</form>
</section>`,
  );
}

/** Generic message page (unknown café, refused request). */
export function messageView(title: string, text: string): string {
  return layout(title, `<section><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></section>`);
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

/** Full dashboard: stats, today's PIN, and the settings form. */
export function dashboardView(
  cafe: Cafe,
  stats: Stats,
  notice?: { kind: "ok" | "err"; text: string },
): string {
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

  const noticeHtml = notice
    ? `<p class="${notice.kind === "ok" ? "okmsg" : "err"}">${escapeHtml(notice.text)}</p>`
    : "";

  const busiestText =
    busiest && busiest.n > 0
      ? `Heure la plus chargée : ${escapeHtml(busiest.heure)}h–${escapeHtml(busiest.heure + 1)}h`
      : "Pas encore de scans.";

  return layout(
    `${cafe.nom} — tableau de bord`,
    `<header>${logo(cafe, 48)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1>
<form class="inline" method="post" action="/dashboard/${encodeURIComponent(cafe.id)}/logout" style="margin-left:auto"><button type="submit">Quitter</button></form></header>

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

<section>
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
<button type="submit">Enregistrer</button>
</form>
</section>`,
  );
}
