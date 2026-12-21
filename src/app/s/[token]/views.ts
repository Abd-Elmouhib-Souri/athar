// Plain server-rendered HTML for customer scan, home, and privacy pages:
// zero client JS, Dark Ambient Glassmorphism theme, and SVG circular stamp ring.

import {
  ATHAR_MARK_SVG,
  escapeHtml,
  PUBLIC_THEME_CSS,
  renderAtharWatermark,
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
main.scan-main{max-width:420px;margin:0 auto}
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
  gap:8px;
  color:#ffffff;
  font-weight:800;
  letter-spacing:0.03em;
  font-size:0.96rem;
  text-decoration:none;
}
.scan-nav-pill{
  display:inline-flex;
  align-items:center;
  padding:6px 12px;
  border-radius:999px;
  font-size:0.78rem;
  font-weight:700;
  text-decoration:none;
  color:var(--cream);
  background:rgba(255,255,255,0.06);
  border:1px solid var(--line);
}
.scan-nav-pill:hover{background:rgba(255,255,255,0.12)}
.card+.card{margin-top:16px}
.links{margin-top:16px}
.links .small{margin-top:16px}
.reward{
  margin-top:16px;
  border-color:rgba(239,91,68,0.52);
  background:linear-gradient(155deg,rgba(239,91,68,0.18),rgba(255,255,255,0.04));
}
.logo{
  display:block;
  margin:0 auto 10px;
  border-radius:50%;
  object-fit:cover;
  border:2px solid var(--line);
}
h1{font-size:1.3rem;margin:0 0 6px;font-weight:800;color:#ffffff}
.big{font-size:1.8rem;font-weight:800;margin:12px 0 4px;line-height:1.15;color:#ffffff}
.big .plus{color:#FF7B63}
.badge{
  display:inline-block;
  padding:5px 13px;
  border-radius:999px;
  font-size:0.82rem;
  font-weight:700;
  color:var(--cream);
  background:rgba(255,255,255,0.08);
  border:1px solid var(--line);
  margin:6px 0 4px;
}
.count{font-size:1.15rem}
.derja{color:var(--muted)}
.reward .big{font-size:1.28rem;margin-top:4px}
.prize{font-size:1.85rem;font-weight:800;margin:6px 0 10px;color:#ffffff;line-height:1.15}
input[type=tel],input[type=password]{
  margin:16px 0 12px;
  padding:15px 16px;
  font-size:1.45rem;
  letter-spacing:0.08em;
  text-align:center;
  caret-color:#ef5b44;
  border-radius:16px;
}
label{
  display:flex;
  gap:10px;
  align-items:flex-start;
  text-align:left;
  font-size:0.9rem;
  margin:4px 0 16px;
  color:var(--cream);
}
input[type=checkbox]{flex:none;width:22px;height:22px;margin:1px 0 0;accent-color:#ef5b44}
button{
  display:block;
  width:100%;
  padding:15px 18px;
  font-size:1.08rem;
  font-weight:800;
  letter-spacing:0.02em;
  color:#ffffff;
  background:linear-gradient(135deg,#f26449 0%,#e04a32 100%);
  border:0;
  border-radius:16px;
  cursor:pointer;
  box-shadow:0 8px 24px rgba(239,91,68,0.30);
  transition:transform 0.15s ease,filter 0.15s ease,box-shadow 0.15s ease;
}
button:hover{transform:translateY(-1px);filter:brightness(1.06);box-shadow:0 10px 28px rgba(239,91,68,0.40)}
.danger{
  color:#FF8E7A;
  background:rgba(239,91,68,0.1);
  border:1.5px solid rgba(239,91,68,0.65);
  box-shadow:none;
}
.danger:hover{background:rgba(239,91,68,0.18);box-shadow:none}
.wallet-wrap{margin:16px 0 0}
.wallet-btn{
  display:block;
  width:100%;
  padding:13px 16px;
  font-size:0.96rem;
  font-weight:700;
  text-decoration:none;
  color:#ffffff;
  background:rgba(255,255,255,0.06);
  border:1px solid var(--line);
  border-radius:14px;
  transition:background 0.15s ease,border-color 0.15s ease,transform 0.15s ease;
}
.wallet-btn:hover{background:rgba(255,255,255,0.11);border-color:rgba(255,255,255,0.22);transform:translateY(-1px)}
.err{color:var(--err);font-weight:600}
.small{font-size:0.8rem;margin:20px 0 0;color:var(--muted)}
.small a{color:var(--muted)}
.legal{text-align:left;line-height:1.58}
.legal h1{font-size:1.45rem;margin-bottom:4px}
.legal h2{font-size:1rem;margin:20px 0 6px;color:#FF7B63}
.legal p{margin:6px 0}
.lead{font-size:0.98rem;margin:8px 0 16px;color:var(--cream)}
.steps{list-style:none;padding:0;margin:18px 0 12px;text-align:left;display:grid;gap:10px}
.step{
  display:flex;
  align-items:flex-start;
  gap:12px;
  padding:13px 14px;
  border-radius:16px;
  background:rgba(8,13,20,0.52);
  border:1px solid var(--line);
}
.step-num{
  flex:none;
  width:28px;
  height:28px;
  border-radius:50%;
  display:grid;
  place-items:center;
  font-weight:800;
  font-size:0.88rem;
  color:#ffffff;
  background:linear-gradient(135deg,#f26449,#e04a32);
}
.step-title{display:block;font-weight:700;color:#ffffff;margin-bottom:2px}
.step-desc{display:block;font-size:0.88rem;color:var(--muted)}
`;

type LayoutOptions = {
  cardClass?: string;
  belowCard?: string;
  title?: string;
  description?: string;
  indexable?: boolean;
};

// Shared customer shell. The café name and logo are always dynamic (cafe.nom,
// cafe.logo_url); the Athar mark is the only fixed branding.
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
<meta name="theme-color" content="#080d14">
<title>${title}</title>
<style>${PUBLIC_THEME_CSS}${STAMP_UI_CSS}${SCAN_CSS}</style>
</head>
<body>
<div class="page-shell">
<main class="scan-main">
<header class="scan-top">
<a class="scan-brand" href="/boutique">${ATHAR_MARK_SVG}<span>Athar</span></a>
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

/** Stamp granted: SVG circular ring, "+1 tampon · +1 طامبون", and reward card if reached. */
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
<p class="${actionClass}"><span class="plus">+1</span> tampon · <span lang="ar" dir="rtl">+1 طامبون</span></p>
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
 * matching the customer scan & privacy visual identity.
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

/** PIN form again, after a wrong PIN (coral-tinted reward card). */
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
