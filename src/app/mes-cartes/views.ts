// Server-rendered mobile-first HTML for the multi-café customer wallet
// (/mes-cartes): zero client JS, "Athar — Éditorial Épuré" light palette
// (#EFECE6 canvas, #FAFAF9 cards, #E2583E Terre Cuite 3D stamp dots).

import {
  escapeHtml,
  PUBLIC_THEME_CSS,
  renderPublicFooter,
  renderPublicNav,
  renderShopPromoAside,
} from "@/lib/public-ui";
import { renderTactileStampDots, STAMP_UI_CSS } from "@/lib/stamp-ui";

export type CustomerCard = {
  cafe_id: string;
  cafe_name: string;
  logo_url: string | null;
  reward_label: string;
  stamp_threshold: number;
  current_stamps: number;
  total_stamps: number;
  rewards_earned: number;
  reward_ready: boolean;
  last_scan_at: string | null;
  last_token?: string | null;
};

function safeHttpsUrl(raw: string | null): string | null {
  if (!raw || raw.length > 500 || /[\s"<>]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function formatScanDate(iso: string | null): string {
  if (!iso) return "—";
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

const WALLET_CSS = `
main.wallet-main{max-width:520px;margin:0 auto}
.wallet-head{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  margin:0 0 6px;
}
.wallet-head h1{
  font-family:var(--font-serif);
  font-size:1.6rem;
  margin:0;
  color:var(--athar-ink);
}
.phone-pill{
  font-size:0.8rem;
  font-weight:700;
  color:var(--athar-ink);
  padding:5px 12px;
  border-radius:999px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface);
}
.lead{margin:0 0 20px;color:var(--athar-muted);font-size:0.94rem}
.list{display:grid;gap:16px}
.card.ready{
  border-color:var(--athar-ok-border);
  background:var(--athar-surface);
}
.cafe-row{
  display:flex;
  align-items:flex-start;
  justify-content:space-between;
  gap:10px;
  margin-bottom:10px;
}
.cafe-head{display:flex;align-items:center;gap:10px;min-width:0}
.cafe-head img{
  flex:none;
  border-radius:50%;
  object-fit:cover;
  border:1px solid var(--athar-border);
}
.cafe-name{
  font-family:var(--font-serif);
  font-size:1.18rem;
  font-weight:700;
  margin:0;
  color:var(--athar-ink);
  text-transform:capitalize;
  word-break:break-word;
}
.cafe-badges{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:flex-end;
  gap:6px;
  flex:none;
}
.badge-ready{
  flex:none;
  display:inline-block;
  padding:4px 10px;
  border-radius:999px;
  font-size:0.74rem;
  font-weight:700;
  color:#FFFFFF;
  background:var(--athar-ok);
}
.reward-label{margin:0 0 4px;font-size:0.93rem;color:var(--athar-ink)}
.reward-label span{color:var(--athar-muted)}
.prog-caption{
  display:flex;
  align-items:baseline;
  justify-content:space-between;
  gap:8px;
  margin-top:9px;
  font-size:0.84rem;
}
.prog-count{font-weight:800;color:var(--athar-ink)}
.meta{
  display:flex;
  flex-wrap:wrap;
  justify-content:space-between;
  gap:8px;
  margin-top:13px;
  padding-top:11px;
  border-top:1px solid var(--athar-border);
  font-size:0.82rem;
  color:var(--athar-muted);
}
.meta strong{color:var(--athar-ink)}
.card-foot{margin:10px 0 0;font-size:0.78rem;text-align:right}
.card-foot a{color:var(--athar-muted)}
.note-box{
  margin-top:20px;
  padding:15px 17px;
  border-radius:16px;
  border:1px solid var(--athar-border);
  background:var(--athar-surface);
  font-size:0.84rem;
  color:var(--athar-muted);
}
.note-box p{margin:0 0 8px}
.note-box p:last-child{margin-bottom:0}
.empty{text-align:center;padding:32px 22px}
.empty h1{
  margin:0 0 10px;
  font-family:var(--font-serif);
  font-size:1.55rem;
  color:var(--athar-ink);
}
.empty p{margin:8px 0;color:var(--athar-muted);font-size:0.95rem}
.derja{color:var(--athar-muted);font-size:0.88rem}
.small{font-size:0.82rem;margin:18px 0 0;color:var(--athar-muted);text-align:center}
.small a{color:var(--athar-muted)}
`;

function layout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#EFECE6">
<title>${escapeHtml(title)}</title>
<style>${PUBLIC_THEME_CSS}${STAMP_UI_CSS}${WALLET_CSS}</style>
</head>
<body>
${renderPublicNav({ active: "cards" })}
<div class="page-shell">
<main class="wallet-main">
${body}
</main>
</div>
${renderPublicFooter()}
</body>
</html>`;
}

function renderCard(c: CustomerCard): string {
  const safeLogo = safeHttpsUrl(c.logo_url);
  const logoHtml = safeLogo
    ? `<img src="${escapeHtml(safeLogo)}" alt="${escapeHtml(c.cafe_name)}" width="42" height="42">`
    : "";
  const readyBadgeHtml = c.reward_ready
    ? `<span class="badge-ready">Récompense prête !</span>`
    : "";
  const countPillClass = c.reward_ready ? "stamp-count-pill ready" : "stamp-count-pill";
  const countPillHtml = `<span class="${countPillClass}" dir="ltr">${escapeHtml(c.current_stamps)}/${escapeHtml(c.stamp_threshold)}</span>`;

  const remaining = Math.max(0, c.stamp_threshold - c.current_stamps);
  const statusHint = c.reward_ready
    ? "Présentez votre prochain scan au caissier"
    : `Encore ${remaining} ${remaining > 1 ? "tampons" : "tampon"}`;

  const rewardsText =
    c.rewards_earned > 1
      ? `${c.rewards_earned} récompenses obtenues`
      : `${c.rewards_earned} récompense obtenue`;

  const deleteLinkHtml = c.last_token
    ? `<p class="card-foot"><a href="/s/${encodeURIComponent(c.last_token)}/supprimer">Supprimer mes données chez ce café</a></p>`
    : "";

  return `<article class="card${c.reward_ready ? " ready" : ""}">
<div class="cafe-row">
<div class="cafe-head">${logoHtml}<h2 class="cafe-name" dir="auto">${escapeHtml(c.cafe_name)}</h2></div>
<div class="cafe-badges">${readyBadgeHtml}${countPillHtml}</div>
</div>
<p class="reward-label"><span>Récompense :</span> <strong dir="auto">${escapeHtml(c.reward_label)}</strong></p>
${renderTactileStampDots(c.current_stamps, c.stamp_threshold)}
<div class="prog-caption">
<span class="prog-count" dir="ltr">${escapeHtml(c.current_stamps)} / ${escapeHtml(c.stamp_threshold)} tampons</span>
<span class="muted">${escapeHtml(statusHint)}</span>
</div>
<div class="meta" dir="ltr">
<span><strong>${escapeHtml(rewardsText)}</strong> · ${escapeHtml(c.total_stamps)} au total</span>
<span>Dernier scan : <strong>${escapeHtml(formatScanDate(c.last_scan_at))}</strong></span>
</div>
${deleteLinkHtml}
</article>`;
}

/** Multi-café wallet view for an identified customer with >= 1 active card. */
export function walletCardsView(maskedPhone: string, cards: CustomerCard[]): string {
  const subtitle =
    cards.length > 1
      ? `Vous suivez ${cards.length} cartes de fidélité dans nos cafés partenaires.`
      : "Vous suivez 1 carte de fidélité dans un café partenaire.";

  return layout(
    "Mes cartes de fidélité — Athar",
    `<div class="wallet-head">
<h1>Mes cartes de fidélité</h1>
<span class="phone-pill" dir="ltr">${escapeHtml(maskedPhone)}</span>
</div>
<p class="lead">${escapeHtml(subtitle)}</p>
<div class="list">
${cards.map(renderCard).join("")}
</div>
${renderShopPromoAside()}
<aside class="note-box">
<p>Vos cartes sont liées à ce navigateur grâce à un cookie sécurisé, sans compte ni application à installer.</p>
<p class="derja" dir="auto">El cartes mte3ek marboutin bel téléphone hedha — blech application.</p>
<p><a href="/confidentialite">Confidentialité et suppression des données</a></p>
</aside>`,
  );
}

/** Clean empty-state welcome view when no signed phone cookie or no cards exist. */
export function walletEmptyView(): string {
  return layout(
    "Mes cartes de fidélité — Athar",
    `<section class="card empty">
<h1>Mes cartes de fidélité</h1>
<p>Aucune carte de fidélité enregistrée sur ce téléphone pour le moment. Scannez le QR code d'un dessin Athar dans un café partenaire pour démarrer votre carte automatiquement.</p>
<p class="derja" dir="auto">Ma 3andekch carte l tawa. Scanni el QR mta3 rasma Athar fi café bech tebda.</p>
</section>
${renderShopPromoAside()}
<p class="small"><a href="/confidentialite">Confidentialité — ce que nous gardons et comment le supprimer</a></p>`,
  );
}
