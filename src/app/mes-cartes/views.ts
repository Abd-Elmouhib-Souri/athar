// Server-rendered mobile-first HTML for the multi-café customer wallet
// (/mes-cartes): zero client JS, Athar dark theme (#0E1620, #EFE8DA, #ED5C45).

import { escapeHtml } from "../s/[token]/views";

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

function formatScanDate(iso: string | null): string {
  if (!iso) return "—";
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

const STYLE = `
:root{--cream:#EFE8DA;--muted:#8B97A4;--coral:#ED5C45;--navy:#0E1620;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.15);--ok:#6CE08A;color-scheme:dark}
*{box-sizing:border-box}
html{background:#0E1620}
body{margin:0;min-height:100vh;padding:20px 16px 44px;color:var(--cream);line-height:1.45;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
background:radial-gradient(120% 80% at 50% 0%,#15263A 0%,#0E1620 70%) no-repeat,#0E1620}
main{max-width:460px;margin:0 auto}
header.top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 18px}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.04em;font-size:.98rem}
.phone-pill{font-size:.8rem;color:var(--muted);padding:4px 10px;border-radius:999px;border:1px solid var(--line);background:rgba(14,22,32,.6)}
h1{font-size:1.35rem;margin:0 0 6px}
.lead{margin:0 0 18px;color:var(--muted);font-size:.92rem}
.list{display:grid;gap:14px}
.card{padding:20px 18px;border-radius:22px;border:1px solid var(--line);background:rgba(26,40,58,.94);box-shadow:0 12px 36px rgba(0,0,0,.35)}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
.card{background:var(--glass);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}}
.card.ready{border-color:rgba(108,224,138,.55);background:rgba(108,224,138,.1)}
.cafe-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.cafe-head{display:flex;align-items:center;gap:10px;min-width:0}
.cafe-head img{flex:none;border-radius:50%;object-fit:cover;border:1px solid var(--line)}
.cafe-name{font-size:1.1rem;font-weight:700;margin:0;word-break:break-word}
.badge-ready{flex:none;display:inline-block;padding:4px 10px;border-radius:999px;font-size:.76rem;font-weight:800;color:#0E1620;background:var(--ok)}
.reward-label{margin:0 0 12px;font-size:.95rem;color:var(--cream)}
.reward-label span{color:var(--muted)}
.prog-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:.88rem}
.prog-count{font-weight:800;font-size:1rem}
.prog-track{width:100%;height:12px;border-radius:999px;background:rgba(255,255,255,.12);overflow:hidden}
.prog-fill{height:100%;border-radius:999px;background:var(--coral)}
.card.ready .prog-fill{background:var(--ok)}
.meta{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:.82rem;color:var(--muted)}
.meta strong{color:var(--cream)}
.card-foot{margin:10px 0 0;font-size:.78rem;text-align:right}
.card-foot a{color:var(--muted)}
.note-box{margin-top:20px;padding:14px 16px;border-radius:16px;border:1px solid var(--line);background:rgba(14,22,32,.45);font-size:.84rem;color:var(--muted)}
.note-box p{margin:0 0 8px}
.note-box p:last-child{margin-bottom:0}
a{color:var(--cream)}
.empty{text-align:center;padding:28px 20px}
.empty h1{margin-bottom:10px}
.empty p{margin:8px 0;color:var(--muted);font-size:.95rem}
.derja{color:var(--muted);font-size:.88rem}
.small{font-size:.8rem;margin:18px 0 0;color:var(--muted);text-align:center}
.small a{color:var(--muted)}
.shop-promo{margin:16px 0 0;padding:14px 16px;border-radius:18px;border:1px solid rgba(237,92,69,.38);background:rgba(237,92,69,.09);text-align:left}
.shop-promo strong{display:block;font-size:.94rem;color:var(--cream);margin-bottom:2px}
.shop-promo p{margin:0 0 10px;font-size:.84rem;color:var(--muted)}
.shop-promo-links{display:flex;flex-wrap:wrap;gap:8px}
.shop-promo-btn{display:inline-block;padding:8px 13px;border-radius:12px;font-size:.84rem;font-weight:700;text-decoration:none;color:var(--navy);background:var(--coral)}
.shop-promo-btn.alt{color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line)}
`;

function layout(title: string, body: string, phonePill?: string): string {
  const pillHtml = phonePill
    ? `<span class="phone-pill" dir="ltr">${escapeHtml(phonePill)}</span>`
    : "";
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
<body><main>
<header class="top"><div class="brand">${ATHAR_LOGO}<span>Athar</span></div>${pillHtml}</header>
${body}
</main></body>
</html>`;
}

function renderCard(c: CustomerCard): string {
  const safeLogo = safeHttpsUrl(c.logo_url);
  const logoHtml = safeLogo
    ? `<img src="${escapeHtml(safeLogo)}" alt="${escapeHtml(c.cafe_name)}" width="42" height="42">`
    : "";
  const badgeHtml = c.reward_ready
    ? `<span class="badge-ready">Récompense prête !</span>`
    : "";
  const pct = Math.min(
    100,
    Math.max(0, Math.round((c.current_stamps / Math.max(1, c.stamp_threshold)) * 100)),
  );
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
${badgeHtml}
</div>
<p class="reward-label"><span>Récompense :</span> <strong dir="auto">${escapeHtml(c.reward_label)}</strong></p>
<div class="prog-head">
<span class="prog-count" dir="ltr">${escapeHtml(c.current_stamps)} / ${escapeHtml(c.stamp_threshold)} tampons</span>
<span class="muted">${escapeHtml(statusHint)}</span>
</div>
<div class="prog-track" role="progressbar" aria-valuenow="${escapeHtml(c.current_stamps)}" aria-valuemin="0" aria-valuemax="${escapeHtml(c.stamp_threshold)}">
<div class="prog-fill" style="width:${escapeHtml(pct)}%"></div>
</div>
<div class="meta" dir="ltr">
<span><strong>${escapeHtml(rewardsText)}</strong> · ${escapeHtml(c.total_stamps)} au total</span>
<span>Dernier scan : <strong>${escapeHtml(formatScanDate(c.last_scan_at))}</strong></span>
</div>
${deleteLinkHtml}
</article>`;
}

const SHOP_PROMO_CARD = `<aside class="shop-promo">
<strong>Emporter ces planches chez soi</strong>
<p>Packs ou pack sur mesure en livraison COD</p>
<div class="shop-promo-links">
<a class="shop-promo-btn" href="/boutique">Voir la boutique</a>
<a class="shop-promo-btn alt" href="/boutique/pack-sur-mesure">Pack sur mesure</a>
</div>
</aside>`;

/** Multi-café wallet view for an identified customer with >= 1 active card. */
export function walletCardsView(maskedPhone: string, cards: CustomerCard[]): string {
  const subtitle =
    cards.length > 1
      ? `Vous suivez ${cards.length} cartes de fidélité dans nos cafés partenaires.`
      : "Vous suivez 1 carte de fidélité dans un café partenaire.";

  return layout(
    "Mes cartes de fidélité — Athar",
    `<h1>Mes cartes de fidélité</h1>
<p class="lead">${escapeHtml(subtitle)}</p>
<div class="list">
${cards.map(renderCard).join("")}
</div>
${SHOP_PROMO_CARD}
<aside class="note-box">
<p>Vos cartes sont liées à ce navigateur grâce à un cookie sécurisé, sans compte ni application à installer.</p>
<p class="derja" dir="auto">El cartes mte3ek marboutin bel téléphone hedha — blech application.</p>
<p><a href="/confidentialite">Confidentialité et suppression des données</a></p>
</aside>`,
    maskedPhone,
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
${SHOP_PROMO_CARD}
<p class="small"><a href="/confidentialite">Confidentialité — ce que nous gardons et comment le supprimer</a></p>`,
  );
}
