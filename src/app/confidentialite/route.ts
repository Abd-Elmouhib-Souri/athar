import { html } from "../s/[token]/shared";
import { privacyView } from "../s/[token]/views";

/**
 * GET /confidentialite — privacy notice (FR + derja).
 * Same lightweight HTML shell as the scan page; linked from the phone form
 * and from the result page.
 */
export function GET() {
  return html(privacyView(), 200);
}
