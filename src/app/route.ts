import { html } from "./s/[token]/shared";
import { homeView } from "./s/[token]/views";

/**
 * GET / — public Athar showcase page.
 * Served as plain HTML with zero client JS and the same strict security
 * headers as /confidentialite and /s/[token].
 */
export function GET() {
  return html(homeView(), 200);
}
