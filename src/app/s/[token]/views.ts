// Plain server-rendered HTML for the scan page: no client JS, no fonts,
// a few hundred bytes of CSS, so it loads well under 2s on 4G.

type CafeInfo = { nom: string; logoUrl: string | null };

// Escape every dynamic value before it goes into the markup.
function esc(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Only https logos are rendered, so a bad DB value cannot inject a
// javascript: or http: URL into the page.
function logo(cafe: CafeInfo): string {
  if (!cafe.logoUrl || !/^https:\/\//i.test(cafe.logoUrl)) return "";
  return `<img class="logo" src="${esc(cafe.logoUrl)}" alt="${esc(cafe.nom)}" width="96" height="96">`;
}

// Shared page shell. The café name is always dynamic (cafe.nom).
function layout(cafe: CafeInfo | null, body: string): string {
  const title = cafe ? esc(cafe.nom) : "Athar";
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;padding:24px;text-align:center;color:#111;background:#fafafa}
main{max-width:360px;margin:0 auto}
.logo{border-radius:50%;object-fit:cover}
h1{font-size:1.4rem;margin:12px 0}
.big{font-size:2.6rem;font-weight:700;margin:16px 0 4px}
.count{font-size:1.3rem}
.derja{color:#555}
input[type=tel],input[type=password]{font-size:1.2rem;padding:12px;width:100%;box-sizing:border-box;margin:12px 0}
label{display:block;text-align:left;font-size:.9rem;margin:8px 0}
button{font-size:1.1rem;padding:12px;width:100%;border:0;border-radius:8px;background:#111;color:#fff}
.err{color:#b00020}
.small{font-size:.8rem;margin-top:32px}
.small a{color:#666}
.danger{background:#b00020}
.legal{text-align:left;line-height:1.5}
.legal h2{font-size:1.05rem;margin:20px 0 6px}
</style>
</head>
<body><main>
${cafe ? `${logo(cafe)}<h1>${esc(cafe.nom)}</h1>` : ""}
${body}
</main></body>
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
  const err = error ? `<p class="err">${esc(error)}</p>` : "";
  // Reward text comes from the café (recompense_label), never hard-coded.
  return `<p class="big">🎁 Récompense prête</p>
<p class="count">${esc(recompenseLabel)}</p>
<p class="derja">Warri el écran lel caissier bech ycheddlek el cadeau.</p>
${err}
<form method="post" action="/s/${encodeURIComponent(token)}/redeem">
<input type="password" name="pin" inputmode="numeric" autocomplete="off" placeholder="PIN du jour" required>
<button type="submit">Valider la récompense</button>
</form>`;
}

/** Stamp granted: "+1 tampon", the X/seuil counter, and the reward if reached. */
export function successView(
  cafe: CafeInfo,
  token: string,
  count: number,
  seuil: number,
  recompenseLabel: string,
): string {
  const reward = count >= seuil ? rewardBlock(token, recompenseLabel) : "";
  return layout(
    cafe,
    `<p class="big">+1 tampon</p>
<p class="count">${esc(count)}/${esc(seuil)}</p>
<p class="derja">Ya3tik essa7a !</p>
${reward}
${deleteLink(token)}`,
  );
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
<p>Votre numéro ${esc(maskedPhone)}, vos tampons et vos récompenses chez ${esc(cafe.nom)} seront effacés définitivement.</p>
<p class="derja">Noumrou mte3ek, el tampons w el cadeaux lkol bech yetna77aw nehai.</p>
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
<p>Votre numéro et votre carte de fidélité chez ${esc(cafe.nom)} ont été effacés.</p>
<p class="derja">Fassa5na noumrou mte3ek w el carte mte3ek.</p>`,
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
<p class="derja">Nched ken noumrou mte3ek, w wa9tech 5dhit kol tampon w kol cadeau. Ma nched la esmek, la email, la win ta9ra.</p>

<h2>Pourquoi</h2>
<p>Seulement pour votre carte de fidélité dans le café où vous avez scanné le QR code : compter vos tampons, une fois par jour au maximum, et vous offrir la récompense. Votre numéro n'est jamais vendu, jamais partagé, et jamais utilisé pour de la publicité ou des SMS.</p>
<p class="derja">Ken bech na3arfou 9addech 3andek men tampon fel café w na3tiwek el cadeau. Ma nbi3ouh l 7atta 7ad w ma nab3thoulek 7atta pub.</p>

<h2>Combien de temps</h2>
<p>Tant que vous utilisez la carte, ou jusqu'à ce que vous demandiez la suppression.</p>
<p class="derja">9add ma testa3mel el carte, wala 7atta tetlob na7iwh.</p>

<h2>Supprimer vos données</h2>
<p>Après un scan, sur la page de votre tampon, touchez <strong>« Supprimer mes données »</strong> puis confirmez : votre numéro, vos tampons et vos récompenses sont effacés immédiatement. Vous pouvez aussi le demander directement au café.</p>
<p class="derja">Ba3d ma tscanni, fel page mta3 el tampon, enzel 3la « Supprimer mes données » w akked : kol chay yetfassa5 fel wa9t. Tnajjem zeda to5rob lel café w tetlob.</p>
<p>Un QR code déjà utilisé reste utilisé après la suppression.</p>
</div>`,
  );
}

/** PIN form again, after a wrong PIN. */
export function pinView(
  cafe: CafeInfo,
  token: string,
  recompenseLabel: string,
  error: string,
): string {
  return layout(cafe, rewardBlock(token, recompenseLabel, error));
}

/** Reward redeemed: counter back to 0/seuil. */
export function redeemedView(cafe: CafeInfo, recompenseLabel: string, seuil: number): string {
  return layout(
    cafe,
    `<p class="big">Bon appétit !</p>
<p>${esc(recompenseLabel)} — récompense validée.</p>
<p class="count">0/${esc(seuil)}</p>
<p class="derja">Sa77a ! El carte rja3et men jdid.</p>`,
  );
}

/** Phone form, shown when no valid cookie is present (or consent is missing). */
export function formView(
  cafe: CafeInfo,
  token: string,
  opts: { phone?: string; error?: string } = {},
): string {
  const error = opts.error ? `<p class="err">${esc(opts.error)}</p>` : "";
  return layout(
    cafe,
    `<p>Entrez votre numéro pour recevoir votre tampon.<br><span class="derja">Ekteb noumrou mte3ek bech te5ou tampon.</span></p>
${error}
<form method="post" action="/s/${encodeURIComponent(token)}">
<input type="tel" name="telephone" inputmode="tel" autocomplete="tel" placeholder="22 123 456" required value="${esc(opts.phone ?? "")}">
<label><input type="checkbox" name="consentement" value="1" required>
J'accepte que ${esc(cafe.nom)} conserve mon numéro uniquement pour ma carte de fidélité.</label>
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
<p class="derja">Famma mochkla sghira, 3awed scanni el QR ba3d chwaya.</p>
<p class="small">Réf. ${esc(ref)}</p>`,
  );
}

/** Generic message page (409 already used, daily limit, unknown token...). */
export function messageView(cafe: CafeInfo | null, fr: string, derja: string): string {
  return layout(cafe, `<p class="big">${esc(fr)}</p><p class="derja">${esc(derja)}</p>`);
}
