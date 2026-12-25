// Pure SVG & HTML stamp progression components harmonized with the light
// "Athar — Éditorial Épuré" palette (#EFECE6 canvas, #FAFAF9 card, #E2583E
// Terre Cuite accent, #12161A Noir Encre typography): zero client JS.

import { escapeHtml } from "./public-ui";

/**
 * Stylesheet for the circular SVG stamp ring (/s/[token]) and the 3D tactile
 * stamp dot grid (/mes-cartes) on light editorial surfaces.
 */
export const STAMP_UI_CSS = `
.stamp-ring{
  display:block;
  margin:10px auto 8px;
  width:210px;
  height:210px;
  max-width:100%;
}
.stamp-ring .ring-num{
  font-family:var(--font-serif);
  font-size:52px;
  font-weight:700;
  fill:var(--athar-ink);
}
.stamp-ring .ring-total{
  font-size:23px;
  font-weight:600;
  fill:var(--athar-muted);
}
.stamp-ring .ring-sub{
  font-size:14px;
  font-weight:600;
  letter-spacing:0.06em;
  fill:var(--athar-muted);
}
.stamp-action{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:8px;
  direction:ltr;
  unicode-bidi:isolate;
  margin:8px auto 2px;
  padding:7px 18px;
  border-radius:999px;
  font-size:1.1rem;
  font-weight:800;
  color:var(--athar-terracotta);
  background:rgba(226,88,62,0.1);
  border:1px solid rgba(226,88,62,0.34);
}
.stamp-action.ready{
  color:var(--athar-ok);
  background:var(--athar-ok-bg);
  border-color:var(--athar-ok-border);
}
.stamp-unlocked{
  margin:10px 0 0;
  font-size:0.98rem;
  font-weight:700;
  color:var(--athar-ok);
}
.status-below{
  margin:18px 0 6px;
  text-align:center;
}
.rem-ar{
  margin:0 0 4px;
  font-size:1.28rem;
  font-weight:800;
  color:var(--athar-ink);
  line-height:1.35;
}
.rem-fr{
  margin:0 0 12px;
  font-size:0.95rem;
  color:var(--athar-muted);
}
.rem-fr strong{color:var(--athar-ink)}
.info-pill{
  display:inline-block;
  margin:0 auto 4px;
  padding:6px 14px;
  border-radius:999px;
  font-size:0.8rem;
  font-weight:600;
  color:var(--athar-muted);
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
}
.stamp-dots-wrap{
  margin:14px 0 6px;
  padding:15px 12px;
  border-radius:14px;
  background:#F4F1EB;
  border:1px solid var(--athar-border);
}
.stamp-dots{
  display:grid;
  gap:14px 16px;
  justify-content:center;
  justify-items:center;
  align-items:center;
}
.stamp-dots.cols-1{grid-template-columns:42px}
.stamp-dots.cols-2{grid-template-columns:repeat(2,42px)}
.stamp-dots.cols-3{grid-template-columns:repeat(3,42px)}
.stamp-dots.cols-4{grid-template-columns:repeat(4,42px)}
.stamp-dots.cols-5{grid-template-columns:repeat(5,42px)}
.stamp-dot{
  width:42px;
  height:42px;
  aspect-ratio:1/1;
  border-radius:9999px;
  align-self:center;
  justify-self:center;
  flex:none;
  display:flex;
  align-items:center;
  justify-content:center;
}
@media (max-width:380px){
  .stamp-dots{gap:11px 11px}
  .stamp-dots.cols-1{grid-template-columns:36px}
  .stamp-dots.cols-2{grid-template-columns:repeat(2,36px)}
  .stamp-dots.cols-3{grid-template-columns:repeat(3,36px)}
  .stamp-dots.cols-4{grid-template-columns:repeat(4,36px)}
  .stamp-dots.cols-5{grid-template-columns:repeat(5,36px)}
  .stamp-dot{width:36px;height:36px}
}
.stamp-dot.filled{
  background:radial-gradient(circle at 32% 28%,#f17c65,#E2583E 58%,#be3c24 100%);
  box-shadow:0 5px 12px rgba(226,88,62,0.32),inset 0 2px 3px rgba(255,255,255,0.38);
  color:#FFFFFF;
}
.stamp-dot.empty{
  background:#E6E1D8;
  box-shadow:inset 0 2px 6px rgba(18,22,26,0.14),inset 0 -1px 1px rgba(255,255,255,0.75);
}
.stamp-dot-check{width:17px;height:17px;opacity:0.96}
.stamp-overflow{
  margin:10px 0 0;
  text-align:center;
  font-size:0.78rem;
  color:var(--athar-muted);
}
.stamp-count-pill{
  flex:none;
  display:inline-flex;
  align-items:center;
  gap:4px;
  padding:4px 10px;
  border-radius:999px;
  font-size:0.78rem;
  font-weight:700;
  color:var(--athar-terracotta);
  background:rgba(226,88,62,0.1);
  border:1px solid rgba(226,88,62,0.28);
}
.stamp-count-pill.ready{
  color:#FFFFFF;
  background:var(--athar-ok);
  border-color:var(--athar-ok);
}
`;

const CHECK_SVG = `<svg class="stamp-dot-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 7"/></svg>`;

/**
 * Circular SVG stamp progress ring (viewBox="0 0 220 220") rendered on the server.
 * Track uses warm greige (#E6E1D8), progress arc uses Terre Cuite (#E2583E)
 * rotated -90deg with server-computed stroke-dasharray and stroke-dashoffset.
 */
export function renderStampRing(stamps: number, target: number): string {
  const safeTarget = Math.max(1, target);
  const safeStamps = Math.max(0, stamps);
  const ratio = Math.min(safeStamps, safeTarget) / safeTarget;
  const r = 86;
  const circumference = 2 * Math.PI * r;
  const dashArray = circumference.toFixed(2);
  const dashOffset = (circumference * (1 - ratio)).toFixed(2);

  const progressArc =
    ratio > 0
      ? `<circle cx="110" cy="110" r="${r}" fill="none" stroke="#E2583E" stroke-width="18" stroke-linecap="round" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 110 110)"/>`
      : "";

  return `<svg class="stamp-ring" dir="ltr" viewBox="0 0 220 220" width="210" height="210" role="img" aria-label="${escapeHtml(safeStamps)} tampons sur ${escapeHtml(safeTarget)}">
<circle cx="110" cy="110" r="${r}" fill="none" stroke="#E6E1D8" stroke-width="18"/>
${progressArc}
<text x="110" y="112" text-anchor="middle"><tspan class="ring-num">${escapeHtml(safeStamps)}</tspan><tspan class="ring-total" dx="3">/${escapeHtml(safeTarget)}</tspan></text>
<text x="110" y="144" text-anchor="middle" class="ring-sub">tampons</text>
</svg>`;
}

/**
 * 3D tactile stamp dots grid for /mes-cartes café cards on light surfaces.
 * Filled stamps appear as raised Terre Cuite spheres; remaining stamps appear
 * as softly debossed greige cavities. Carries role="progressbar".
 */
export function renderTactileStampDots(current: number, target: number): string {
  const safeTarget = Math.max(1, target);
  const safeCurrent = Math.max(0, current);
  const maxVisualDots = 20;
  const visibleSlots = Math.min(safeTarget, maxVisualDots);
  const filledSlots = Math.min(safeCurrent, visibleSlots);
  let cols = 4;
  if (visibleSlots <= 3) cols = visibleSlots;
  else if (visibleSlots === 4) cols = 4;
  else if (visibleSlots === 5) cols = 5;
  else if (visibleSlots === 6 || visibleSlots === 9) cols = 3;
  else if (visibleSlots <= 8) cols = 4;
  else cols = 5;
  const colsClass = `cols-${cols}`;

  const dots: string[] = [];
  for (let i = 0; i < visibleSlots; i += 1) {
    if (i < filledSlots) {
      dots.push(`<span class="stamp-dot filled" aria-hidden="true">${CHECK_SVG}</span>`);
    } else {
      dots.push(`<span class="stamp-dot empty" aria-hidden="true"></span>`);
    }
  }

  const overflowNote =
    safeTarget > maxVisualDots
      ? `<p class="stamp-overflow" dir="ltr">+ ${escapeHtml(safeTarget - maxVisualDots)} emplacements supplémentaires (${escapeHtml(safeCurrent)}/${escapeHtml(safeTarget)})</p>`
      : "";

  return `<div class="stamp-dots-wrap" role="progressbar" aria-valuenow="${escapeHtml(safeCurrent)}" aria-valuemin="0" aria-valuemax="${escapeHtml(safeTarget)}" aria-label="${escapeHtml(safeCurrent)} tampons sur ${escapeHtml(safeTarget)}">
<div class="stamp-dots ${colsClass}">
${dots.join("")}
</div>${overflowNote}
</div>`;
}
