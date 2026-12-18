#!/usr/bin/env bash
# HTTP invariants for /s/[token]/supprimer: unsigned/missing/forged cookie
# rejection (403), CSRF check (403), verified erasure (200), and single-use
# preservation (re-scan after deletion stays 409).

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_PHONE_DELETE TEST_TOKEN_DELETE

printf '\n--- Suite: delete.test.sh ---\n'

# 1. Seed a stamped token for the dedicated delete test customer to obtain a
#    real server-signed athar_tel cookie.
http_request POST "/s/${TEST_TOKEN_DELETE}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "telephone=${TEST_PHONE_DELETE}&consentement=1"
assert_status "Seed POST /s/[token_delete] grants stamp" "200"

DELETE_COOKIE="$(extract_cookie "athar_tel")"
if [[ -n "${DELETE_COOKIE}" && "${DELETE_COOKIE}" == *.* ]]; then
  pass "Seeded delete customer received signed athar_tel cookie"
else
  fail "Seeded delete customer received signed athar_tel cookie" "got: '${DELETE_COOKIE:-<empty>}'"
fi

# 2. GET /s/[token]/supprimer without cookie -> 403.
http_request GET "/s/${TEST_TOKEN_DELETE}/supprimer"
assert_status "GET /s/[token]/supprimer without cookie returns 403" "403"

# 3. GET /s/[token]/supprimer with unsigned or forged cookie -> 403.
DELETE_PHONE_DIGITS="${TEST_PHONE_DELETE#+216}"
http_request GET "/s/${TEST_TOKEN_DELETE}/supprimer" \
  -H "Cookie: athar_tel=+216${DELETE_PHONE_DIGITS}"
assert_status "GET /s/[token]/supprimer with unsigned cookie returns 403" "403"

http_request GET "/s/${TEST_TOKEN_DELETE}/supprimer" \
  -H "Cookie: athar_tel=+216${DELETE_PHONE_DIGITS}.forged_sig"
assert_status "GET /s/[token]/supprimer with forged cookie returns 403" "403"

# 4. POST /s/[token]/supprimer cross-site -> 403 CSRF.
http_request POST "/s/${TEST_TOKEN_DELETE}/supprimer" \
  -H "Origin: https://evil.example" \
  -H "Cookie: athar_tel=${DELETE_COOKIE}"
assert_status "POST /s/[token]/supprimer cross-site refused (CSRF)" "403"

# 5. GET /s/[token]/supprimer with valid signed cookie -> 200 confirm screen.
http_request GET "/s/${TEST_TOKEN_DELETE}/supprimer" \
  -H "Cookie: athar_tel=${DELETE_COOKIE}"
assert_status "GET /s/[token]/supprimer with signed cookie returns 200" "200"
assert_body_contains "Delete confirmation view displayed" "Supprimer mes données ?"

# 6. POST /s/[token]/supprimer with valid signed cookie -> 200 + clears cookie.
http_request POST "/s/${TEST_TOKEN_DELETE}/supprimer" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_tel=${DELETE_COOKIE}"
assert_status "POST /s/[token]/supprimer with signed cookie erases data" "200"
assert_body_contains "Deletion confirmation displayed" "Données supprimées"
assert_header_contains "Deletion clears athar_tel cookie" "set-cookie" "Max-Age=0"

# 7. Re-scan of the token after customer deletion MUST still return 409.
http_request GET "/s/${TEST_TOKEN_DELETE}" \
  -H "Cookie: athar_tel=${DELETE_COOKIE}"
assert_status "GET /s/[token] after erasure remains single-use (409)" "409"
assert_body_not_contains "Deleted customer sees generic 409 (no card leaked)" "tampons sur"

finish_suite "delete.test.sh"
