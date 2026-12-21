// Plain server-rendered HTML for the customer pages: no client JS, no web
// fonts (system stack), all CSS inline, so the scan page stays well under
// 2s on 4G. Athar brand: deep navy background, glass cards, cream text,
// coral accent.

type CafeInfo = { nom: string; logoUrl: string | null };

// Escape every dynamic value before it goes into the markup.
export function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
  return `<img class="logo" src="${escapeHtml(safeUrl)}" alt="${escapeHtml(cafe.nom)}" width="72" height="72">`;
}

// Athar mark: cream ring and stem with the coral dot (inline, no request).
const ATHAR_LOGO = `<svg class="mark" viewBox="0 0 88 104" width="26" height="31" aria-hidden="true"><circle cx="44" cy="56" r="25" fill="none" stroke="#EFE8DA" stroke-width="13"/><rect x="62" y="22" width="13" height="64" rx="6.5" fill="#EFE8DA"/><circle cx="44" cy="56" r="11" fill="#ED5C45"/></svg>`;

// Brand tokens + components. Kept small: it ships inline with every page.
const STYLE = `
:root{--cream:#EFE8DA;--muted:#8B97A4;--coral:#ED5C45;--navy:#0E1620;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.15);color-scheme:dark}
*{box-sizing:border-box}
html{background:#0E1620}
body{margin:0;min-height:100vh;padding:20px 16px 40px;color:var(--cream);text-align:center;line-height:1.45;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
background:radial-gradient(120% 80% at 50% 0%,#15263A 0%,#0E1620 70%) no-repeat,#0E1620}
main{max-width:400px;margin:0 auto}
.top{display:flex;align-items:center;gap:8px;margin:0 0 18px;color:var(--cream);font-weight:700;letter-spacing:.04em;font-size:.95rem}
.card{position:relative;padding:24px 20px;border-radius:24px;border:1px solid var(--line);
background:rgba(26,40,58,.94);box-shadow:0 12px 40px rgba(0,0,0,.35)}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
.card{background:var(--glass);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}}
.card+.card{margin-top:14px}
.links .small{margin-top:16px}
.reward{border-color:rgba(237,92,69,.55);background:rgba(237,92,69,.16)}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){.reward{background:rgba(237,92,69,.14)}}
.logo{display:block;margin:0 auto 10px;border-radius:50%;object-fit:cover;border:2px solid var(--line)}
h1{font-size:1.25rem;margin:0 0 6px;font-weight:700}
.big{font-size:2rem;font-weight:800;margin:14px 0 4px;line-height:1.15}
.big .plus{color:var(--coral)}
.badge{display:inline-block;padding:5px 12px;border-radius:999px;font-size:.82rem;font-weight:700;
color:var(--cream);background:rgba(255,255,255,.1);border:1px solid var(--line);margin:8px 0 4px}
.count{font-size:1.15rem}
.derja{color:var(--muted)}
.reward .big{font-size:1.3rem;margin-top:4px}
.prize{font-size:2rem;font-weight:800;margin:6px 0 10px;color:var(--cream);line-height:1.15}
.ring{display:block;margin:10px auto 4px}
.ring .n{font-size:40px;font-weight:800;fill:var(--cream)}
.ring .of{font-size:16px;fill:var(--muted)}
.left{margin:6px 0 0;font-weight:600}
input[type=tel],input[type=password]{display:block;width:100%;margin:16px 0 12px;padding:16px 18px;font-size:1.5rem;
letter-spacing:.08em;text-align:center;color:var(--cream);caret-color:var(--coral);
background:rgba(14,22,32,.55);border:1px solid var(--line);border-radius:16px;outline:none}
input::placeholder{color:#5f6b78}
input[type=tel]:focus,input[type=password]:focus{border-color:var(--coral);box-shadow:0 0 0 3px rgba(237,92,69,.3)}
label{display:flex;gap:10px;align-items:flex-start;text-align:left;font-size:.9rem;margin:4px 0 16px;color:var(--cream)}
input[type=checkbox]{flex:none;width:22px;height:22px;margin:1px 0 0;accent-color:var(--coral)}
button{display:block;width:100%;padding:16px;font-size:1.15rem;font-weight:800;letter-spacing:.02em;
color:var(--navy);background:var(--coral);border:0;border-radius:16px;box-shadow:0 8px 24px rgba(237,92,69,.35)}
button:focus-visible{outline:3px solid var(--cream);outline-offset:3px}
.danger{color:var(--coral);background:transparent;border:1.5px solid var(--coral);box-shadow:none}
.wallet-wrap{margin:16px 0 0}
.wallet-btn{display:block;width:100%;padding:13px 16px;font-size:.98rem;font-weight:700;text-decoration:none;
color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line);border-radius:14px}
.wallet-btn:focus-visible{outline:3px solid var(--cream);outline-offset:3px}
.shop-promo{margin:14px 0 0;padding:12px 14px;border-radius:16px;border:1px solid rgba(237,92,69,.38);background:rgba(237,92,69,.09);text-align:left}
.shop-promo strong{display:block;font-size:.9rem;color:var(--cream);margin-bottom:2px}
.shop-promo p{margin:0 0 8px;font-size:.82rem;color:var(--muted)}
.shop-promo-links{display:flex;flex-wrap:wrap;gap:8px}
.shop-promo-btn{display:inline-block;padding:7px 12px;border-radius:10px;font-size:.82rem;font-weight:700;text-decoration:none;color:var(--navy);background:var(--coral)}
.shop-promo-btn.alt{color:var(--cream);background:rgba(255,255,255,.08);border:1px solid var(--line)}
.err{color:#FF8E7A;font-weight:600}
.small{font-size:.8rem;margin:22px 0 0;color:var(--muted)}
.small a{color:var(--muted)}
a{color:var(--cream)}
.legal{text-align:left;line-height:1.55}
.legal h1{font-size:1.4rem;margin-bottom:4px}
.legal h2{font-size:1rem;margin:20px 0 6px;color:var(--coral)}
.legal p{margin:6px 0}
.lead{font-size:1rem;margin:8px 0 16px;color:var(--cream)}
.steps{list-style:none;padding:0;margin:18px 0 10px;text-align:left;display:grid;gap:10px}
.step{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;border-radius:16px;background:rgba(14,22,32,.45);border:1px solid var(--line)}
.step-num{flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:.9rem;color:var(--navy);background:var(--coral)}
.step-title{display:block;font-weight:700;color:var(--cream);margin-bottom:2px}
.step-desc{display:block;font-size:.88rem;color:var(--muted)}
`;

type LayoutOptions = {
  cardClass?: string;
  title?: string;
  description?: string;
  indexable?: boolean;
};

// Shared page shell. The café name and logo are always dynamic (cafe.nom,
// cafe.logo_url); the Athar mark is the only fixed branding.
function layout(
  cafe: CafeInfo | null,
  body: string,
  options: string | LayoutOptions = "card",
): string {
  const opts: LayoutOptions =
    typeof options === "string" ? { cardClass: options } : options;
  const cardClass = opts.cardClass ?? "card";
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
<meta name="theme-color" content="#0E1620">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body><main>
<div class="top">${ATHAR_LOGO}<span>Athar</span></div>
<div class="${escapeHtml(cardClass)}">
${cafe ? `${logo(cafe)}<h1 dir="auto">${escapeHtml(cafe.nom)}</h1>` : ""}
${body}
</div>
</main></body>
</html>`;
}

/**
 * Circular progress ring: coral arc on a faint track, rounded cap, with
 * "X/seuil" in the centre. Pure SVG, rendered on the server.
 */
function progressRing(count: number, seuil: number): string {
  const r = 64;
  const circumference = 2 * Math.PI * r;
  const ratio = seuil > 0 ? Math.min(count / seuil, 1) : 0;
  const filled = (circumference * ratio).toFixed(2);
  const arc =
    ratio > 0
      ? `<circle cx="80" cy="80" r="${r}" fill="none" stroke="#ED5C45" stroke-width="12" stroke-linecap="round" stroke-dasharray="${escapeHtml(filled)} ${escapeHtml(circumference.toFixed(2))}" transform="rotate(-90 80 80)"/>`
      : "";
  return `<svg class="ring" dir="ltr" viewBox="0 0 160 160" width="168" height="168" role="img" aria-label="${escapeHtml(count)} tampons sur ${escapeHtml(seuil)}">
<circle cx="80" cy="80" r="${r}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="12"/>
${arc}
<text x="80" y="86" text-anchor="middle"><tspan class="n">${escapeHtml(count)}</tspan><tspan class="of" dx="2">/${escapeHtml(seuil)}</tspan></text>
</svg>`;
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

/** Remaining visits copy shown below the progress ring before the threshold. */
function remainingBlock(count: number, seuil: number): string {
  const remaining = Math.max(seuil - count, 0);
  if (remaining <= 0) return "";
  const frUnit = remaining > 1 ? "visites" : "visite";
  const derjaUnit = remaining > 1 ? "zyarat" : "zyara";
  return `<p class="left">Encore ${escapeHtml(remaining)} ${frUnit}</p>
<p class="derja" dir="auto">Mazel ${escapeHtml(remaining)} ${derjaUnit}</p>`;
}

/** Stamp granted: "+1 tampon", the X/seuil ring, and the reward if reached. */
export function successView(
  cafe: CafeInfo,
  token: string,
  count: number,
  seuil: number,
  recompenseLabel: string,
): string {
  const left = remainingBlock(count, seuil);
  // Threshold reached: the reward gets its own coral-tinted card, and the
  // footer links move below it (outside any card).
  const reward =
    count >= seuil
      ? `</div><div class="card reward">${rewardBlock(token, recompenseLabel)}</div><div class="links">`
      : "";
  return layout(
    cafe,
    `<p class="big"><span class="plus">+1</span> tampon</p>
${progressRing(count, seuil)}
${left}
<p class="derja" dir="auto">Ya3tik essa7a !</p>
${reward}
${walletLink()}
${deleteLink(token)}`,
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
  const left = remainingBlock(count, seuil);
  const reward =
    count >= seuil
      ? `</div><div class="card reward">${rewardBlock(token, recompenseLabel)}</div><div class="links">`
      : "";
  return layout(
    cafe,
    `<p class="badge">QR code déjà utilisé</p>
<p class="derja" dir="auto">El QR hedha ste3meltou deja — voici votre carte actuelle.</p>
${progressRing(count, seuil)}
${left}
${reward}
${walletLink()}
${deleteLink(token)}`,
  );
}

// Prominent link to the customer's multi-café loyalty wallet + compact editorial shop bridge.
function walletLink(): string {
  return `<p class="wallet-wrap"><a class="wallet-btn" href="/mes-cartes">Voir toutes mes cartes</a></p>
<aside class="shop-promo">
<strong>Emporter ces planches chez soi</strong>
<p>Packs ou pack sur mesure en livraison COD</p>
<div class="shop-promo-links">
<a class="shop-promo-btn" href="/boutique">Voir la boutique</a>
<a class="shop-promo-btn alt" href="/boutique/pack-sur-mesure">Pack sur mesure</a>
</div>
</aside>`;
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
${progressRing(0, seuil)}
<p class="derja" dir="auto">Sa77a ! El carte rja3et men jdid.</p>
${walletLink()}`,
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
  const wallet = opts.showWalletLink ? walletLink() : "";
  return layout(
    cafe,
    `<p class="big">${escapeHtml(fr)}</p><p class="derja" dir="auto">${escapeHtml(derja)}</p>${wallet}`,
  );
}
