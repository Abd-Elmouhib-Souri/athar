// Server-rendered mobile-first HTML for /rejoindre (zero client JS,
// matching Athar's dark visual identity #0E1620, #EFE8DA, #ED5C45).

import { escapeHtml } from "../s/[token]/views";

export type OnboardingFormValues = {
  name?: string;
  whatsapp_phone?: string;
  reward_label?: string;
  stamp_threshold?: string;
  logo_url?: string;
};

// Athar mark: cream ring and stem with coral dot (inline SVG, zero network requests).
const ATHAR_LOGO = `<svg class="mark" viewBox="0 0 88 104" width="28" height="33" aria-hidden="true"><circle cx="44" cy="56" r="25" fill="none" stroke="#EFE8DA" stroke-width="13"/><rect x="62" y="22" width="13" height="64" rx="6.5" fill="#EFE8DA"/><circle cx="44" cy="56" r="11" fill="#ED5C45"/></svg>`;

const STYLE = `
:root{--cream:#EFE8DA;--muted:#8B97A4;--coral:#ED5C45;--navy:#0E1620;--glass:rgba(255,255,255,.07);--line:rgba(255,255,255,.15);--err:#FF8E7A;color-scheme:dark}
*{box-sizing:border-box}
html{background:#0E1620}
body{margin:0;min-height:100vh;padding:20px 16px 44px;color:var(--cream);line-height:1.45;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,sans-serif;
background:radial-gradient(120% 80% at 50% 0%,#15263A 0%,#0E1620 70%) no-repeat,#0E1620}
main{max-width:440px;margin:0 auto}
header.top{display:flex;align-items:center;gap:8px;margin:0 0 18px;font-weight:700;letter-spacing:.04em;font-size:.98rem}
.card{padding:22px 20px;border-radius:22px;border:1px solid var(--line);background:rgba(26,40,58,.94);box-shadow:0 12px 36px rgba(0,0,0,.35)}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
.card{background:var(--glass);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}}
h1{font-size:1.3rem;margin:0 0 8px}
p.lead{margin:0 0 16px;color:var(--muted);font-size:.92rem}
.notice{padding:12px 14px;border-radius:14px;margin:0 0 16px;font-weight:600;border:1px solid rgba(255,142,122,.45);background:rgba(255,142,122,.1);color:var(--err)}
.field{margin-bottom:14px}
label{display:block;font-size:.88rem;font-weight:600;color:var(--cream);margin:0 0 6px}
.hint{display:block;font-size:.8rem;color:var(--muted);margin-top:4px}
input{display:block;width:100%;padding:13px 14px;font-size:1rem;color:var(--cream);background:rgba(14,22,32,.75);
border:1px solid var(--line);border-radius:14px;outline:none}
input::placeholder{color:#5f6b78}
input:focus{border-color:var(--coral);box-shadow:0 0 0 3px rgba(237,92,69,.28)}
button{display:block;width:100%;padding:15px 16px;font-size:1.05rem;font-weight:800;letter-spacing:.02em;
color:var(--navy);background:var(--coral);border:0;border-radius:16px;cursor:pointer;margin-top:18px;
box-shadow:0 8px 24px rgba(237,92,69,.32)}
button:focus-visible{outline:3px solid var(--cream);outline-offset:3px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.muted{color:var(--muted);font-size:.88rem}
a{color:var(--cream)}
`;

function layout(title: string, body: string): string {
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
<header class="top">${ATHAR_LOGO}<span>Athar · Partenaires</span></header>
${body}
</main></body>
</html>`;
}

/** Mobile-first café owner registration form (HTTP 200 or 400 on validation error). */
export function onboardingFormView(params: {
  inviteCode: string;
  csrfToken: string;
  values?: OnboardingFormValues;
  error?: string;
}): string {
  const v = params.values ?? {};
  const errHtml = params.error ? `<p class="notice">${escapeHtml(params.error)}</p>` : "";
  const threshold = v.stamp_threshold && /^\d+$/.test(v.stamp_threshold) ? v.stamp_threshold : "6";

  return layout(
    "Rejoindre Athar — Créer mon espace café",
    `<section class="card">
<h1>Créer votre espace café</h1>
<p class="lead">Configurez votre programme de fidélité en 1 minute, puis choisissez votre premier modèle de dessin à imprimer.</p>
${errHtml}
<form method="post" action="/rejoindre">
<input type="hidden" name="invite" value="${escapeHtml(params.inviteCode)}">
<input type="hidden" name="csrf_token" value="${escapeHtml(params.csrfToken)}">
<div class="hp" aria-hidden="true">
<label for="website">Site web</label>
<input id="website" name="website" type="text" tabindex="-1" autocomplete="off" value="">
</div>

<div class="field">
<label for="name">Nom du café</label>
<input id="name" name="name" type="text" dir="auto" required maxlength="80" placeholder="Ex. Café El Medina" value="${escapeHtml(v.name ?? "")}">
</div>

<div class="field">
<label for="whatsapp_phone">Téléphone WhatsApp</label>
<input id="whatsapp_phone" name="whatsapp_phone" type="tel" dir="ltr" inputmode="tel" required maxlength="20" placeholder="22 123 456" value="${escapeHtml(v.whatsapp_phone ?? "")}">
<span class="hint">Numéro tunisien à 8 chiffres (utilisé par Athar pour vous livrer vos paquets).</span>
</div>

<div class="field">
<label for="reward_label">Récompense</label>
<input id="reward_label" name="reward_label" type="text" dir="auto" required maxlength="120" placeholder="1 café offert" value="${escapeHtml(v.reward_label ?? "")}">
<span class="hint">Ce texte sera imprimé directement sur vos feuilles de coloriage.</span>
</div>

<div class="field">
<label for="stamp_threshold">Tampons nécessaires (1 à 50)</label>
<input id="stamp_threshold" name="stamp_threshold" type="number" dir="ltr" inputmode="numeric" min="1" max="50" required value="${escapeHtml(threshold)}">
</div>

<div class="field">
<label for="owner_pin">PIN propriétaire (6 chiffres)</label>
<input id="owner_pin" name="owner_pin" type="password" dir="ltr" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required placeholder="••••••">
<span class="hint">Gardez-le précieusement pour vous reconnecter à votre espace café.</span>
</div>

<div class="field">
<label for="logo_url">URL du logo (optionnelle)</label>
<input id="logo_url" name="logo_url" type="url" dir="ltr" maxlength="500" placeholder="https://…" value="${escapeHtml(v.logo_url ?? "")}">
</div>

<button type="submit">Créer mon espace café</button>
</form>
</section>`,
  );
}

/** Clean error view when the invite code is missing, malformed, or rotated. */
export function onboardingInvalidInviteView(): string {
  return layout(
    "Athar — Lien d'invitation invalide",
    `<section class="card">
<h1>Lien d'invitation invalide ou expiré</h1>
<p class="muted">Ce QR code d'inscription n'est plus actif ou le lien est incomplet. Demandez un nouveau QR code à votre contact Athar.</p>
</section>`,
  );
}

/** Generic dark-theme message page (403 CSRF/honeypot, 429 rate limit). */
export function onboardingMessageView(title: string, text: string): string {
  return layout(
    `Athar — ${title}`,
    `<section class="card">
<h1>${escapeHtml(title)}</h1>
<p class="muted">${escapeHtml(text)}</p>
</section>`,
  );
}

/** Sanitised 500 error page showing only a short correlation reference. */
export function onboardingErrorView(ref: string): string {
  return layout(
    "Athar — Erreur",
    `<section class="card">
<h1>Oups, un souci technique</h1>
<p class="muted">L'inscription n'a pas pu aboutir pour le moment. Réessayez dans quelques instants.</p>
<p class="muted" dir="ltr">Réf. ${escapeHtml(ref)}</p>
</section>`,
  );
}
