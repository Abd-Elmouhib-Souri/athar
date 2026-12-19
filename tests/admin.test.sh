#!/usr/bin/env bash
# HTTP invariants for /admin: auth gate (401 + CSP + X-Frame-Options + noindex),
# forged cookie rejection, CSRF protection on all POST endpoints, constant-time
# login (403 wrong / 303 + HttpOnly right), pilot café creation (303), and
# batch revocation deleting ONLY unused tokens (leaving scanned tokens intact).

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_ADMIN_PASSWORD TEST_BATCH_ID TEST_TOKEN_BATCH_UNUSED TEST_TOKEN_BATCH_USED

printf '\n--- Suite: admin.test.sh ---\n'

# 1. GET /admin without cookie -> 401 + login form + CSP + XFO + noindex.
http_request GET "/admin"
assert_status "GET /admin without cookie returns 401" "401"
assert_body_contains "Unauthenticated /admin renders password form" 'name="password"'
assert_body_contains "Unauthenticated /admin sets noindex meta" 'name="robots" content="noindex"'
assert_header_contains "GET /admin sets Content-Security-Policy (script-src none)" "content-security-policy" "script-src 'none'"
assert_header_contains "GET /admin sets X-Frame-Options: DENY" "x-frame-options" "DENY"

# 2. POST /admin/cafes without cookie and with forged athar_admin cookie -> 401.
http_request POST "/admin/cafes" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "nom=Cafe+Unauth&recompense_label=Espresso&seuil_tampons=5&pin_du_jour=111222&owner_pin=333444"
assert_status "POST /admin/cafes without cookie returns 401" "401"

http_request POST "/admin/cafes" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=admin:9999999999.forged_admin_sig" \
  -d "nom=Cafe+Forged&recompense_label=Espresso&seuil_tampons=5&pin_du_jour=111222&owner_pin=333444"
assert_status "POST /admin/cafes with forged cookie returns 401" "401"

# 3. Cross-site POSTs on /admin/login, /admin/cafes, /admin/batches/[id]/revoke,
#    and /admin/logout -> 403 CSRF.
http_request POST "/admin/login" \
  -H "Origin: https://evil.example" \
  -d "password=${TEST_ADMIN_PASSWORD}"
assert_status "POST /admin/login cross-site refused (CSRF)" "403"

http_request POST "/admin/cafes" \
  -H "Origin: https://evil.example" \
  -d "nom=Evil&recompense_label=Evil&seuil_tampons=5&pin_du_jour=111222&owner_pin=333444"
assert_status "POST /admin/cafes cross-site refused (CSRF)" "403"

http_request POST "/admin/batches/${TEST_BATCH_ID}/revoke" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/batches/[id]/revoke cross-site refused (CSRF)" "403"

http_request POST "/admin/logout" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/logout cross-site refused (CSRF)" "403"

# 4. POST /admin/login with wrong password -> 403.
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "password=wrong-admin-password-value"
assert_status "POST /admin/login with wrong password returns 403" "403"

# 5. POST /admin/login with valid password -> 303 + signed HttpOnly athar_admin cookie.
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "POST /admin/login with valid password returns 303" "303"
assert_header_contains "Admin login sets HttpOnly cookie" "set-cookie" "HttpOnly"
assert_header_contains "Admin cookie scoped to Path=/admin" "set-cookie" "Path=/admin"

ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"
if [[ -n "${ADMIN_COOKIE_VAL}" && ( "${ADMIN_COOKIE_VAL}" == admin:*.* || "${ADMIN_COOKIE_VAL}" == admin%3A*.* ) ]]; then
  pass "athar_admin cookie carries dedicated admin: domain prefix and signature"
else
  fail "athar_admin cookie carries dedicated admin: domain prefix and signature" "got: '${ADMIN_COOKIE_VAL:-<empty>}'"
fi

# 6. GET /admin authenticated -> 200 + panel content + no password leak.
http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin authenticated returns 200" "200"
assert_body_contains "Authenticated /admin shows cafés overview" "Créer un café pilote"
assert_body_contains "Authenticated /admin shows native details confirmation for batch revoke" '<details class="confirm">'
assert_body_not_contains "Authenticated /admin never echoes ADMIN_PASSWORD" "${TEST_ADMIN_PASSWORD}"
assert_header_contains "Authenticated /admin sets CSP" "content-security-policy" "script-src 'none'"
assert_header_contains "Authenticated /admin sets X-Frame-Options: DENY" "x-frame-options" "DENY"

# 7. POST /admin/cafes authenticated -> 303 + redirect notice.
http_request POST "/admin/cafes" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "nom=Cafe+Pilote+Test&recompense_label=1+The+offert&seuil_tampons=5&pin_du_jour=246810&owner_pin=135790&logo_url=https://example.com/pilot.png"
assert_status "POST /admin/cafes creates pilot café (303)" "303"
assert_header_contains "POST /admin/cafes redirects to /admin?notice=cafe_created" "location" "/admin?notice=cafe_created"

# 8. POST /admin/batches/[batchId]/revoke -> 303 and ONLY unused tokens removed.
http_request POST "/admin/batches/${TEST_BATCH_ID}/revoke" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/batches/[id]/revoke returns 303" "303"
assert_header_contains "Revoke redirects with deleted count" "location" "/admin?notice=batch_revoked&deleted="

http_request GET "/s/${TEST_TOKEN_BATCH_UNUSED}"
assert_status "Unused token in revoked batch is deleted (404)" "404"

http_request GET "/s/${TEST_TOKEN_BATCH_USED}"
assert_status "Already-used token in revoked batch remains intact (409)" "409"

# 9. POST /admin/logout -> 303 + clears athar_admin cookie.
http_request POST "/admin/logout" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/logout returns 303" "303"
assert_header_contains "POST /admin/logout clears athar_admin cookie" "set-cookie" "Max-Age=0"

finish_suite "admin.test.sh"
