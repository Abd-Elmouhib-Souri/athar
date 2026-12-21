#!/usr/bin/env bash
# HTTP invariants for /s/[token]: consent, HMAC cookie signing, single-use 409,
# same-customer rescan UX vs third-party 409, daily limit 429, and CSRF 403.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_PHONE TEST_TOKEN_SCAN_1 TEST_TOKEN_SCAN_2

printf '\n--- Suite: scan.test.sh ---\n'

# 1. Cross-site POST must be refused by CSRF guard before touching the token.
http_request POST "/s/${TEST_TOKEN_SCAN_1}" \
  -H "Origin: https://evil.example" \
  -d "telephone=${TEST_PHONE}&consentement=1"
assert_status "POST /s/[token] cross-site refused (CSRF)" "403"
assert_header_contains "POST /s/[token] includes CSP header" "content-security-policy" "default-src 'none'"
assert_header_contains "POST /s/[token] includes X-Frame-Options: DENY" "x-frame-options" "DENY"

# 2. Fresh token + missing consent checkbox (new customer) -> 400.
http_request POST "/s/${TEST_TOKEN_SCAN_1}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "telephone=${TEST_PHONE}"
assert_status "POST /s/[token] without consent refused" "400"
assert_body_contains "Missing consent message shown" "Cochez la case"

# 3. Fresh token + explicit consent -> 200 + HMAC-signed athar_tel cookie.
http_request POST "/s/${TEST_TOKEN_SCAN_1}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "telephone=${TEST_PHONE}&consentement=1"
assert_status "POST /s/[token] with consent grants stamp" "200"
assert_body_contains "Stamp confirmation displayed" "tampon+1"
assert_body_not_contains "No residual Arabic stamp label" "طامبون"
assert_header_contains "Scan response sets HttpOnly cookie" "set-cookie" "HttpOnly"

SIGNED_PHONE_COOKIE="$(extract_cookie "athar_tel")"
if [[ -n "${SIGNED_PHONE_COOKIE}" && "${SIGNED_PHONE_COOKIE}" == *.* ]]; then
  pass "athar_tel cookie is HMAC-signed (<phone>.<sig>)"
else
  fail "athar_tel cookie is HMAC-signed (<phone>.<sig>)" "got: '${SIGNED_PHONE_COOKIE:-<empty>}'"
fi

# 4. Unsigned / forged athar_tel cookie on a fresh token must NOT grant a stamp.
SCAN_PHONE_DIGITS="${TEST_PHONE#+216}"
http_request GET "/s/${TEST_TOKEN_SCAN_2}" \
  -H "Cookie: athar_tel=+216${SCAN_PHONE_DIGITS}"
assert_status "GET /s/[token2] with unsigned cookie shows form" "200"
assert_body_contains "Unsigned cookie rejected (phone input rendered)" 'name="telephone"'
assert_body_not_contains "Unsigned cookie does not grant a stamp" "tampon+1"

http_request GET "/s/${TEST_TOKEN_SCAN_2}" \
  -H "Cookie: athar_tel=+216${SCAN_PHONE_DIGITS}.forged_hmac_signature"
assert_status "GET /s/[token2] with forged signature shows form" "200"
assert_body_contains "Forged signature rejected (phone input rendered)" 'name="telephone"'
assert_body_not_contains "Forged signature does not grant a stamp" "tampon+1"

# 5. Re-scan of used token by SAME verified customer -> 409 + live progress ring.
http_request GET "/s/${TEST_TOKEN_SCAN_1}" \
  -H "Cookie: athar_tel=${SIGNED_PHONE_COOKIE}"
assert_status "GET /s/[token1] rescan by same customer returns 409" "409"
assert_body_contains "Same-customer 409 notes already used" "QR code déjà utilisé"
assert_body_contains "Same-customer 409 shows progress ring" "tampons sur"

# 6. Re-scan of used token by a third party (no cookie) -> 409 generic, no leak.
http_request GET "/s/${TEST_TOKEN_SCAN_1}"
assert_status "GET /s/[token1] rescan by third party returns 409" "409"
assert_body_contains "Third-party 409 notes already used" "QR code déjà utilisé"
assert_body_not_contains "Third-party 409 does not leak stamp progress" "tampons sur"

# 7. Same customer, same local day, second fresh token -> 429 daily_limit.
http_request GET "/s/${TEST_TOKEN_SCAN_2}" \
  -H "Cookie: athar_tel=${SIGNED_PHONE_COOKIE}"
assert_status "GET /s/[token2] same customer same day hits daily limit" "429"
assert_body_contains "Daily limit message displayed" "Déjà un tampon"

finish_suite "scan.test.sh"
