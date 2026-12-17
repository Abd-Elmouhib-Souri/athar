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
input[type=tel]{font-size:1.2rem;padding:12px;width:100%;box-sizing:border-box;margin:12px 0}
label{display:block;text-align:left;font-size:.9rem;margin:8px 0}
button{font-size:1.1rem;padding:12px;width:100%;border:0;border-radius:8px;background:#111;color:#fff}
.err{color:#b00020}
</style>
</head>
<body><main>
${cafe ? `${logo(cafe)}<h1>${esc(cafe.nom)}</h1>` : ""}
${body}
</main></body>
</html>`;
}

/** Stamp granted: "+1 tampon" and the X/seuil counter. */
export function successView(
  cafe: CafeInfo,
  count: number,
  seuil: number,
  recompenseLabel: string,
): string {
  // Reward text comes from the café (recompense_label), never hard-coded.
  const reward =
    count >= seuil
      ? `<p>🎁 ${esc(recompenseLabel)} — montrez cet écran au comptoir.<br><span class="derja">Warri el écran lel caissier.</span></p>`
      : "";
  return layout(
    cafe,
    `<p class="big">+1 tampon</p>
<p class="count">${esc(count)}/${esc(seuil)}</p>
<p class="derja">Ya3tik essa7a !</p>
${reward}`,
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
</form>`,
  );
}

/** Generic message page (409 already used, daily limit, unknown token...). */
export function messageView(cafe: CafeInfo | null, fr: string, derja: string): string {
  return layout(cafe, `<p class="big">${esc(fr)}</p><p class="derja">${esc(derja)}</p>`);
}
