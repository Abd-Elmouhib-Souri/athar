// Plain server-rendered HTML for customer scan, home, and privacy pages:
// zero client JS, "Athar — Éditorial Épuré" light palette (#EFECE6 canvas,
// #FAFAF9 card, #12161A ink, #E2583E Terre Cuite SVG circular stamp ring).

import {
  escapeHtml,
  PUBLIC_THEME_CSS,
  renderAtharWatermark,
  renderBrandLockup,
  renderShopPromoAside,
} from "@/lib/public-ui";
import { renderStampRing, STAMP_UI_CSS } from "@/lib/stamp-ui";

export { escapeHtml };

type CafeInfo = { nom: string; logoUrl: string | null };

// Strict https:// validation via URL parser so a malformed DB value cannot
// inject a javascript:, data:, or http: URL into the page.
function safeHttpsUrl(raw: string | null): string | null {
  if (!raw || raw.length > 500 || /[\s"<>]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function logo(cafe: CafeInfo): string {
  const safeUrl = safeHttpsUrl(cafe.logoUrl);
  if (!safeUrl) return "";
  return `<img class="logo" src="${escapeHtml(safeUrl)}" alt="${escapeHtml(cafe.nom)}" width="68" height="68">`;
}

const SCAN_CSS = `
body{text-align:center}
main.scan-main{max-width:430px;margin:0 auto}
.scan-top{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  margin:0 0 18px;
}
.scan-brand{
  display:inline-flex;
  align-items:center;
  color:var(--athar-ink);
  text-decoration:none;
}
.scan-nav-pill{
  display:inline-flex;
  align-items:center;
  padding:6px 13px;
  border-radius:999px;
  font-size:0.8rem;
  font-weight:600;
  text-decoration:none;
  color:var(--athar-ink);
  background:var(--athar-surface);
  border:1px solid var(--athar-border);
  transition:border-color 0.15s ease,background 0.15s ease;
}
.scan-nav-pill:hover{
  background:var(--athar-surface-pure);
  border-color:var(--athar-ink);
}
.card+.card{margin-top:16px}
.links{margin-top:16px}
.links .small{margin-top:16px}
.reward{
  margin-top:16px;
  border-color:rgba(198,146,44,0.55);
  background:#FDFBF7;
}
.logo{
  display:block;
  margin:0 auto 10px;
  border-radius:50%;
  object-fit:cover;
  border:2px solid var(--athar-border);
}
h1{
  font-family:var(--font-serif);
  font-size:1.45rem;
  margin:0 0 6px;
  font-weight:700;
  color:var(--athar-ink);
}
.big{
  font-family:var(--font-serif);
  font-size:1.7rem;
  font-weight:700;
  margin:10px 0 4px;
  line-height:1.18;
  color:var(--athar-ink);
}
.badge{
  display:inline-block;
  padding:5px 13px;
  border-radius:999px;
  font-size:0.82rem;
  font-weight:600;
  color:var(--athar-ink);
  background:#F4F1EB;
  border:1px solid var(--athar-border);
  margin:6px 0 4px;
}
.count{font-size:1.15rem}
.derja{color:var(--athar-muted)}
.reward .big{font-size:1.25rem;margin-top:4px}
.prize{
  font-family:var(--font-serif);
  font-size:1.75rem;
  font-weight:700;
  margin:6px 0 10px;
  color:var(--athar-ink);
  line-height:1.18;
}
input[type=tel],input[type=password]{
  margin:16px 0 12px;
  padding:14px 16px;
  font-size:1.4rem;
  letter-spacing:0.08em;
  text-align:center;
  caret-color:var(--athar-terracotta);
  border-radius:14px;
}
label{
  display:flex;
  gap:10px;
  align-items:flex-start;
  text-align:left;
  font-size:0.9rem;
  margin:4px 0 16px;
  color:var(--athar-ink);
}
input[type=checkbox]{
  flex:none;
  width:22px;
  height:22px;
  margin:1px 0 0;
  accent-color:var(--athar-terracotta);
}
button{
  display:block;
  width:100%;
  padding:14px 18px;
  font-size:1.04rem;
  font-weight:700;
  letter-spacing:0.01em;
  color:#FFFFFF;
  background:var(--athar-terracotta);
  border:1px solid var(--athar-terracotta);
  border-radius:13px;
  cursor:pointer;
  font-family:var(--font-sans);
  transition:background 0.15s ease,transform 0.15s ease;
}
button:hover{
  background:var(--athar-terracotta-hover);
  border-color:var(--athar-terracotta-hover);
  transform:translateY(-1px);
}
.danger{
  color:var(--athar-err);
  background:var(--athar-err-bg);
  border:1.5px solid var(--athar-err-border);
}
.danger:hover{
  color:#FFFFFF;
  background:var(--athar-err);
  border-color:var(--athar-err);
}
.wallet-wrap{margin:16px 0 0}
.wallet-btn{
  display:block;
  width:100%;
  padding:13px 16px;
  font-size:0.95rem;
  font-weight:700;
  text-decoration:none;
  color:var(--athar-ink);
  background:var(--athar-surface);
  border:1px solid var(--athar-border-strong);
  border-radius:13px;
  transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;
}
.wallet-btn:hover{
  color:#FFFFFF;
  background:var(--athar-ink);
  border-color:var(--athar-ink);
}
.err{color:var(--athar-err);font-weight:600}
.small{font-size:0.8rem;margin:20px 0 0;color:var(--athar-muted)}
.small a{color:var(--athar-muted)}
.legal{text-align:left;line-height:1.58}
.legal h1{font-size:1.5rem;margin-bottom:6px}
.legal h2{
  font-family:var(--font-serif);
  font-size:1.05rem;
  margin:20px 0 6px;
  color:var(--athar-terracotta);
}
.legal p{margin:6px 0}
.lead{font-size:0.96rem;margin:8px 0 16px;color:var(--athar-muted)}
.steps{list-style:none;padding:0;margin:18px 0 12px;text-align:left;display:grid;gap:10px}
.step{
  display:flex;
  align-items:flex-start;
  gap:12px;
  padding:13px 14px;
  border-radius:14px;
  background:var(--athar-surface-pure);
  border:1px solid var(--athar-border);
}
.step-num{
  flex:none;
  width:28px;
  height:28px;
  border-radius:50%;
  display:grid;
  place-items:center;
  font-weight:700;
  font-size:0.88rem;
  color:#FFFFFF;
  background:var(--athar-terracotta);
}
.step-title{display:block;font-weight:700;color:var(--athar-ink);margin-bottom:2px}
.step-desc{display:block;font-size:0.88rem;color:var(--athar-muted)}
`;

type LayoutOptions = {
  cardClass?: string;
  belowCard?: string;
  title?: string;
  description?: string;
  indexable?: boolean;
};

// Shared customer shell. The café name and logo are always dynamic (cafe.nom,
// cafe.logo_url); the Athar monogram is the only fixed branding.
function layout(
  cafe: CafeInfo | null,
  body: string,
  options: string | LayoutOptions = "card",
): string {
  const opts: LayoutOptions =
    typeof options === "string" ? { cardClass: options } : options;
  const cardClass = opts.cardClass ?? "card";
  const belowCard = opts.belowCard ?? "";
  const title = opts.title
    ? escapeHtml(opts.title)
    : cafe
      ? escapeHtml(cafe.nom)
      : "Athar";
  const robotsMeta = opts.indexable ? "" : `\n<meta name="robots" content="noindex">`;
  const descMeta = opts.description
    ? `\n<meta name="description" content="${escapeHtml(opts.description)}">`
    : "";
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${robotsMeta}${descMeta}
<meta name="theme-color" content="#EFECE6">
<title>${title}</title>
<style>${PUBLIC_THEME_CSS}${STAMP_UI_CSS}${SCAN_CSS}</style>
</head>
<body>
<div class="page-shell">
<main class="scan-main">
<header class="scan-top">
<a class="scan-brand" href="/boutique" aria-label="Athar — Boutique">${renderBrandLockup("dark")}</a>
<a class="scan-nav-pill" href="/mes-cartes">Mes cartes</a>
</header>
<div class="${escapeHtml(cardClass)}">
${cafe ? `${logo(cafe)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1>` : ""}
${body}
</div>
${belowCard}
${renderAtharWatermark()}
</main>
</div>
</body>
</html>`;
}

/**
 * "Récompense prête" block with the PIN form. The staff member types the
 * café's daily PIN on the customer's phone; the form posts to the redeem
 * endpoint of the token that granted the stamp.
 */
function rewardBlock(
  token: string,
  recompenseLabel: string,
  error?: string,
): string {
  const err = error ? `<p class="err">${escapeHtml(error)}</p>` : "";
  // Reward text comes from the café (recompense_label), never hard-coded.
  return `<p class="big">🎁 Récompense prête</p>
<p class="count prize" dir="auto">${escapeHtml(recompenseLabel)}</p>
<p class="derja" dir="auto">Warri el écran lel caissier bech ycheddlek el cadeau.</p>
${err}
<form method="post" action="/s/${encodeURIComponent(token)}/redeem">
<input type="password" name="pin" dir="ltr" inputmode="numeric" autocomplete="off" placeholder="PIN du jour" required>
<button type="submit">Valider la récompense</button>
</form>`;
}

/** Bilingual Arabic + French progress summary displayed below the hero card. */
function statusBelowCard(
  count: number,
  seuil: number,
  recompenseLabel: string,
  pillText: string,
): string {
  const remaining = Math.max(seuil - count, 0);
  const arLine =
    remaining > 0
      ? `<p class="rem-ar" lang="ar" dir="rtl">مازال ${escapeHtml(remaining)} ${remaining > 1 ? "زيارات" : "زيارة"}</p>`
      : `<p class="rem-ar" lang="ar" dir="rtl">مبروك! هديتك حاضرة</p>`;
  const frLine =
    remaining > 0
      ? `<p class="rem-fr">Encore ${escapeHtml(remaining)} ${remaining > 1 ? "visites" : "visite"} pour <strong dir="auto">${escapeHtml(recompenseLabel)}</strong></p>`
      : `<p class="rem-fr">Récompense débloquée : <strong dir="auto">${escapeHtml(recompenseLabel)}</strong></p>`;

  return `<section class="status-below">
${arLine}
${frLine}
<p class="info-pill">${escapeHtml(pillText)}</p>
</section>`;
}

/** Stamp granted: SVG circular ring, "tampon+1" badge, and reward card if reached. */
export function successView(
  cafe: CafeInfo,
  token: string,
  count: number,
  seuil: number,
  recompenseLabel: string,
): string {
  const isReady = count >= seuil;
  const actionClass = isReady ? "stamp-action ready" : "stamp-action";
  const pillText =
    count <= 1 ? "1er tampon validé · carte démarrée" : "Tampon du jour enregistré";
  const rewardCard = isReady
    ? `<div class="card reward">${rewardBlock(token, recompenseLabel)}</div>`
    : "";

  return layout(
    cafe,
    `${renderStampRing(count, seuil)}
<p class="${actionClass}" dir="ltr">tampon+1</p>
${isReady ? `<p class="stamp-unlocked">🎁 Récompense prête !</p>` : ""}`,
    {
      belowCard: `${statusBelowCard(count, seuil, recompenseLabel, pillText)}
${rewardCard}
<div class="links">
${walletLink()}
${deleteLink(token)}
</div>`,
    },
  );
}

/**
 * Re-scan of an already-used QR by the SAME verified customer (HTTP 409).
 * No new stamp is added, but the customer sees their live progress and can
 * still show the reward PIN screen to the cashier if they reached the goal.
 */
export function alreadyUsedCardView(
  cafe: CafeInfo,
  token: string,
  count: number,
  seuil: number,
  recompenseLabel: string,
): string {
  const rewardCard =
    count >= seuil
      ? `<div class="card reward">${rewardBlock(token, recompenseLabel)}</div>`
      : "";

  return layout(
    cafe,
    `<p class="badge">QR code déjà utilisé</p>
${renderStampRing(count, seuil)}`,
    {
      belowCard: `${statusBelowCard(count, seuil, recompenseLabel, "QR déjà scanné · carte à jour")}
${rewardCard}
<div class="links">
${walletLink()}
${deleteLink(token)}
</div>`,
    },
  );
}

// Prominent link to the customer's multi-café loyalty wallet + compact editorial shop bridge.
function walletLink(): string {
  return `<p class="wallet-wrap"><a class="wallet-btn" href="/mes-cartes">Voir toutes mes cartes</a></p>
${renderShopPromoAside()}`;
}

// Discreet link to the deletion confirm step, shown to an identified customer.
function deleteLink(token: string): string {
  return `<p class="small"><a href="/s/${encodeURIComponent(token)}/supprimer">Supprimer mes données</a> · <a href="/confidentialite">Confidentialité</a></p>`;
}

/**
 * Deletion confirm step (GET, writes nothing). The masked phone shows the
 * customer which card is about to be erased without printing the full number.
 */
export function confirmDeleteView(cafe: CafeInfo, token: string, maskedPhone: string): string {
  return layout(
    cafe,
    `<p><strong>Supprimer mes données ?</strong></p>
<p>Votre numéro <span dir="ltr">${escapeHtml(maskedPhone)}</span>, vos tampons et vos récompenses chez <span dir="auto">${escapeHtml(cafe.nom)}</span> seront effacés définitivement.</p>
<p class="derja" dir="auto">Noumrou mte3ek, el tampons w el cadeaux lkol bech yetna77aw nehai.</p>
<form method="post" action="/s/${encodeURIComponent(token)}/supprimer">
<button type="submit" class="danger">Oui, tout supprimer</button>
</form>
<p class="small"><a href="/confidentialite">Confidentialité</a></p>`,
  );
}

/** Deletion done. */
export function deletedView(cafe: CafeInfo): string {
  return layout(
    cafe,
    `<p class="big">Données supprimées</p>
<p>Votre numéro et votre carte de fidélité chez <span dir="auto">${escapeHtml(cafe.nom)}</span> ont été effacés.</p>
<p class="derja" dir="auto">Fassa5na noumrou mte3ek w el carte mte3ek.</p>`,
  );
}

/**
 * Public showcase page (GET /): concise overview of Athar with zero client JS,
 * matching the editorial brand visual identity.
 */
export function homeView(): string {
  return layout(
    null,
    `<h1>Votre carte de fidélité, sans application</h1>
<p class="lead">Athar permet aux cafés d'offrir une carte de fidélité simple par QR code, directement sur votre téléphone.</p>
<ol class="steps">
<li class="step"><span class="step-num" dir="ltr">1</span><span><strong class="step-title">Scanner</strong><span class="step-desc">Scannez le QR code imprimé sur votre coloriage.</span></span></li>
<li class="step"><span class="step-num" dir="ltr">2</span><span><strong class="step-title">Cumuler</strong><span class="step-desc">Recevez un tampon par visite, sans compte ni téléchargement.</span></span></li>
<li class="step"><span class="step-num" dir="ltr">3</span><span><strong class="step-title">Profiter</strong><span class="step-desc">Montrez votre écran au caissier dès que votre carte est prête.</span></span></li>
</ol>
<p class="derja" dir="auto">Scanni, lamm tampons w 5oudh cadeauk — blech application.</p>
<p class="small"><a href="/confidentialite">Confidentialité — ce que nous gardons et comment le supprimer</a></p>`,
    {
      title: "Athar — Carte de fidélité pour cafés",
      description:
        "Carte de fidélité sans application pour cafés : scannez, cumulez vos tampons et profitez de votre récompense.",
      indexable: true,
    },
  );
}

/**
 * Privacy notice (FR + Tunisian derja). Generic: it applies to every café
 * using the service, so no café name is hard-coded here.
 */
export function privacyView(): string {
  return layout(
    null,
    `<div class="legal">
<h1>Confidentialité</h1>

<h2>Ce que nous gardons</h2>
<p>Uniquement votre <strong>numéro de téléphone</strong>, avec la date de votre accord, et la date de chaque tampon et de chaque récompense liés à ce numéro. Pas de nom, pas d'e-mail, pas de localisation.</p>
<p class="derja" dir="auto">Nched ken noumrou mte3ek, w wa9tech 5dhit kol tampon w kol cadeau. Ma nched la esmek, la email, la blassetek.</p>

<h2>Pourquoi</h2>
<p>Seulement pour votre carte de fidélité dans le café où vous avez scanné le QR code : compter vos tampons, une fois par jour au maximum, et vous offrir la récompense. Votre numéro n'est jamais vendu, jamais partagé, et jamais utilisé pour de la publicité ou des SMS.</p>
<p class="derja" dir="auto">Ken bech na3arfou 9addech 3andek men tampon fel café w na3tiwek el cadeau. Ma nbi3ouh l 7atta 7ad w ma nab3thoulek 7atta pub.</p>

<h2>Combien de temps</h2>
<p>Tant que vous utilisez la carte, ou jusqu'à ce que vous demandiez la suppression.</p>
<p class="derja" dir="auto">9add ma testa3mel el carte, wala 7atta tetlob na7iwh.</p>

<h2>Supprimer vos données</h2>
<p>Après un scan, sur la page de votre tampon, touchez <strong>« Supprimer mes données »</strong> puis confirmez : votre numéro, vos tampons et vos récompenses sont effacés immédiatement. Vous pouvez aussi le demander directement au café.</p>
<p class="derja" dir="auto">Ba3d ma tscanni, fel page mta3 el tampon, enzel 3la « Supprimer mes données » w akked : kol chay yetfassa5 fel wa9t. Tnajjem zeda ta7ki m3a el café w tetlob.</p>
<p>Un QR code déjà utilisé reste utilisé après la suppression.</p>
</div>`,
  );
}

/** PIN form again, after a wrong PIN (gold-bordered reward card). */
export function pinView(
  cafe: CafeInfo,
  token: string,
  recompenseLabel: string,
  error: string,
): string {
  return layout(cafe, rewardBlock(token, recompenseLabel, error), "card reward");
}

/** Reward redeemed: counter back to 0/seuil. */
export function redeemedView(cafe: CafeInfo, recompenseLabel: string, seuil: number): string {
  return layout(
    cafe,
    `<p class="big">Bon appétit !</p>
<p><span dir="auto">${escapeHtml(recompenseLabel)}</span> — récompense validée.</p>
${renderStampRing(0, seuil)}
<p class="derja" dir="auto">Sa77a ! El carte rja3et men jdid.</p>`,
    {
      belowCard: `<div class="links">${walletLink()}</div>`,
    },
  );
}

/** Phone form, shown when no valid cookie is present (or consent is missing). */
export function formView(
  cafe: CafeInfo,
  token: string,
  opts: { phone?: string; error?: string } = {},
): string {
  const error = opts.error ? `<p class="err">${escapeHtml(opts.error)}</p>` : "";
  // autofocus + inputmode="tel": the numeric keypad opens straight away.
  return layout(
    cafe,
    `<p>Entrez votre numéro pour recevoir votre tampon.<br><span class="derja" dir="auto">Ekteb noumrou mte3ek bech te5ou tampon.</span></p>
${error}
<form method="post" action="/s/${encodeURIComponent(token)}">
<input type="tel" name="telephone" dir="ltr" inputmode="tel" autocomplete="tel" placeholder="22 123 456" required autofocus value="${escapeHtml(opts.phone ?? "")}">
<label><input type="checkbox" name="consentement" value="1" required>
<span>J'accepte que <span dir="auto">${escapeHtml(cafe.nom)}</span> conserve mon numéro uniquement pour ma carte de fidélité.</span></label>
<button type="submit">Valider</button>
</form>
<p class="small"><a href="/confidentialite">Confidentialité — ce que nous gardons et comment le supprimer</a></p>`,
  );
}

/**
 * Unexpected server/DB failure (HTTP 500). Branded when the café was
 * already loaded, generic shell otherwise. Shows only a short reference,
 * never the error, the token or the phone. No retry link: it would have
 * to carry the token, and the customer can simply rescan the QR.
 */
export function errorView(cafe: CafeInfo | null, ref: string): string {
  return layout(
    cafe,
    `<p class="big">Oups, un souci technique</p>
<p>Rien n'a été perdu. Réessayez dans un instant en scannant à nouveau le QR code.</p>
<p class="derja" dir="auto">Famma mochkla sghira, 3awed scanni el QR ba3d chwaya.</p>
<p class="small" dir="ltr">Réf. ${escapeHtml(ref)}</p>`,
  );
}

/** Generic message page (409 already used, daily limit, unknown token...). */
export function messageView(
  cafe: CafeInfo | null,
  fr: string,
  derja: string,
  opts: { showWalletLink?: boolean } = {},
): string {
  const belowCard = opts.showWalletLink ? `<div class="links">${walletLink()}</div>` : "";
  return layout(
    cafe,
    `<p class="big">${escapeHtml(fr)}</p><p class="derja" dir="auto">${escapeHtml(derja)}</p>`,
    { belowCard },
  );
}
