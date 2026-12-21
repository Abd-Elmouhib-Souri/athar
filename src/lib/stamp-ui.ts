// Pure SVG & HTML stamp progression components (zero client JavaScript):
// 1. renderStampRing: circular SVG hero ring (viewBox 0 0 220 220) for /s/[token].
// 2. renderTactileStampDots: 3D coral dots + debossed slots for /mes-cartes.

import { escapeHtml } from "./public-ui";

/**
 * Stylesheet for both the circular SVG stamp ring and the 3D tactile stamp grid.
 */
export const STAMP_UI_CSS = `
.stamp-ring{
  display:block;
  margin:12px auto 8px;
  width:210px;
  height:210px;
  max-width:100%;
  filter:drop-shadow(0 12px 28px rgba(0,0,0,0.32));
}
.stamp-ring .ring-num{
  font-size:52px;
  font-weight:800;
  fill:#ffffff;
}
.stamp-ring .ring-total{
  font-size:24px;
  font-weight:600;
  fill:#95A2B3;
}
.stamp-ring .ring-sub{
  font-size:15px;
  font-weight:600;
  letter-spacing:0.06em;
  fill:#95A2B3;
}
.stamp-action{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:8px;
  direction:ltr;
  unicode-bidi:isolate;
  margin:10px auto 2px;
  padding:8px 18px;
  border-radius:999px;
  font-size:1.18rem;
  font-weight:800;
  color:#ffffff;
  background:rgba(239,91,68,0.16);
  border:1px solid rgba(239,91,68,0.42);
}
.stamp-action .plus{color:#FF7B63}
.stamp-action.ready{
  background:rgba(52,211,153,0.15);
  border-color:rgba(52,211,153,0.45);
}
.stamp-unlocked{
  margin:10px 0 0;
  font-size:1rem;
  font-weight:800;
  color:#34D399;
}
.status-below{
  margin:18px 0 6px;
  text-align:center;
}
.rem-ar{
  margin:0 0 4px;
  font-size:1.3rem;
  font-weight:800;
  color:#ffffff;
  line-height:1.35;
}
.rem-fr{
  margin:0 0 12px;
  font-size:0.95rem;
  color:var(--muted);
}
.rem-fr strong{color:var(--cream)}
.info-pill{
  display:inline-block;
  margin:0 auto 4px;
  padding:6px 14px;
  border-radius:999px;
  font-size:0.8rem;
  font-weight:600;
  color:var(--muted);
  background:rgba(255,255,255,0.05);
  border:1px solid rgba(255,255,255,0.1);
}
.stamp-dots-wrap{
  margin:14px 0 6px;
  padding:14px 12px;
  border-radius:16px;
  background:rgba(8,13,20,0.48);
  border:1px solid rgba(255,255,255,0.08);
}
.stamp-dots{
  display:grid;
  gap:12px 10px;
  justify-items:center;
  align-items:center;
}
.stamp-dots.cols-4{grid-template-columns:repeat(4,minmax(0,1fr))}
.stamp-dots.cols-5{grid-template-columns:repeat(5,minmax(0,1fr))}
.stamp-dot{
  width:40px;
  height:40px;
  border-radius:50%;
  display:flex;
  align-items:center;
  justify-content:center;
}
@media (max-width:380px){
  .stamp-dot{width:36px;height:36px}
}
.stamp-dot.filled{
  background:radial-gradient(circle at 32% 28%,#ff856d,#ef5b44 55%,#c93b24 100%);
  box-shadow:0 6px 14px rgba(239,91,68,0.35),inset 0 2px 3px rgba(255,255,255,0.35);
  color:#ffffff;
}
.stamp-dot.empty{
  background:rgba(255,255,255,0.04);
  box-shadow:inset 0 3px 8px rgba(0,0,0,0.55),inset 0 -1px 2px rgba(255,255,255,0.08);
}
.stamp-dot-check{width:17px;height:17px;opacity:0.95}
.stamp-overflow{
  margin:10px 0 0;
  text-align:center;
  font-size:0.78rem;
  color:var(--muted);
}
.stamp-count-pill{
  flex:none;
  display:inline-flex;
  align-items:center;
  gap:4px;
  padding:4px 10px;
  border-radius:999px;
  font-size:0.78rem;
  font-weight:800;
  color:#ffffff;
  background:rgba(239,91,68,0.18);
  border:1px solid rgba(239,91,68,0.45);
}
.stamp-count-pill.ready{
  color:#081611;
  background:#34D399;
  border-color:#34D399;
}
`;

const CHECK_SVG = `<svg class="stamp-dot-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 7"/></svg>`;

/**
 * Circular SVG stamp progress ring (viewBox="0 0 220 220") rendered on the server.
 * Track uses slate grey stroke (rgba(255,255,255,0.12)), progress arc uses coral
 * (#ef5b44) rotated -90deg with server-computed stroke-dasharray/stroke-dashoffset.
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
      ? `<circle cx="110" cy="110" r="${r}" fill="none" stroke="#ef5b44" stroke-width="18" stroke-linecap="round" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 110 110)"/>`
      : "";

  return `<svg class="stamp-ring" dir="ltr" viewBox="0 0 220 220" width="210" height="210" role="img" aria-label="${escapeHtml(safeStamps)} tampons sur ${escapeHtml(safeTarget)}">
<circle cx="110" cy="110" r="${r}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="18"/>
${progressArc}
<text x="110" y="112" text-anchor="middle"><tspan class="ring-num">${escapeHtml(safeStamps)}</tspan><tspan class="ring-total" dx="3">/${escapeHtml(safeTarget)}</tspan></text>
<text x="110" y="144" text-anchor="middle" class="ring-sub">tampons</text>
</svg>`;
}

/**
 * 3D tactile stamp dots grid for /mes-cartes café cards.
 * Filled stamps appear as raised 3D coral spheres; remaining stamps appear as
 * recessed dark cavities. Carries role="progressbar" for semantic accessibility.
 */
export function renderTactileStampDots(current: number, target: number): string {
  const safeTarget = Math.max(1, target);
  const safeCurrent = Math.max(0, current);
  const maxVisualDots = 20;
  const visibleSlots = Math.min(safeTarget, maxVisualDots);
  const filledSlots = Math.min(safeCurrent, visibleSlots);
  const colsClass = visibleSlots % 5 === 0 || visibleSlots > 8 ? "cols-5" : "cols-4";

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
