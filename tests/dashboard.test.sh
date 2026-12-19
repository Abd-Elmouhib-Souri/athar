#!/usr/bin/env bash
# HTTP invariants for /dashboard/[cafeId]: auth gate (401 + login screen),
# forged owner cookie rejection on /settings, CSRF on /login, /settings and
# /logout, strict CSP + X-Frame-Options, read-only/edit settings toggle, and
# visual design picker.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_CAFE_ID TEST_OWNER_PIN

printf '\n--- Suite: dashboard.test.sh ---\n'

# 1. GET /dashboard/[cafeId] without cookie -> 401 + login form + security headers.
http_request GET "/dashboard/${TEST_CAFE_ID}"
assert_status "GET /dashboard/[cafeId] without cookie returns 401" "401"
assert_body_contains "Unauthenticated dashboard renders PIN login form" 'name="pin"'
assert_header_contains "Dashboard sets Content-Security-Policy" "content-security-policy" "default-src 'none'"
assert_header_contains "Dashboard sets X-Frame-Options: DENY" "x-frame-options" "DENY"

# 2. POST /dashboard/[cafeId]/settings without cookie -> 401.
http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "nom=Test&recompense_label=Cafe&seuil_tampons=5"
assert_status "POST /dashboard/[cafeId]/settings without cookie returns 401" "401"

# 3. POST /dashboard/[cafeId]/settings with forged athar_owner cookie -> 401.
http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${TEST_CAFE_ID}.9999999999.forged_owner_sig" \
  -d "nom=Test&recompense_label=Cafe&seuil_tampons=5"
assert_status "POST /dashboard/[cafeId]/settings with forged cookie returns 401" "401"

# 4. Cross-site POSTs on /login, /settings, and /logout -> 403 CSRF.
http_request POST "/dashboard/${TEST_CAFE_ID}/login" \
  -H "Origin: https://evil.example" \
  -d "pin=${TEST_OWNER_PIN}"
assert_status "POST /dashboard/[cafeId]/login cross-site refused (CSRF)" "403"

http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: https://evil.example" \
  -d "nom=Evil&recompense_label=Evil&seuil_tampons=1"
assert_status "POST /dashboard/[cafeId]/settings cross-site refused (CSRF)" "403"

http_request POST "/dashboard/${TEST_CAFE_ID}/logout" \
  -H "Origin: https://evil.example"
assert_status "POST /dashboard/[cafeId]/logout cross-site refused (CSRF)" "403"

# 5. Valid owner login -> 303 + signed athar_owner cookie -> GET dashboard 200.
http_request POST "/dashboard/${TEST_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${TEST_OWNER_PIN}"
assert_status "POST /dashboard/[cafeId]/login valid owner PIN returns 303" "303"

OWNER_COOKIE="$(extract_cookie "athar_owner")"
if [[ -n "${OWNER_COOKIE}" ]]; then
  # 6. Default GET -> settings in read-only mode (Modifier link, no Enregistrer button).
  http_request GET "/dashboard/${TEST_CAFE_ID}" \
    -H "Cookie: athar_owner=${OWNER_COOKIE}"
  assert_status "GET /dashboard/[cafeId] with valid session cookie returns 200" "200"
  assert_body_contains "Authenticated dashboard renders PIN du jour" "PIN du jour"
  assert_body_contains "Settings card has id=settings" 'id="settings"'
  assert_body_contains "Default settings mode shows Modifier link" "?edit=settings#settings"
  assert_body_not_contains "Default settings mode hides Enregistrer button" ">Enregistrer<"
  assert_body_not_contains "Default settings mode hides recompense_label input" 'name="recompense_label"'
  assert_header_contains "Authenticated dashboard sets CSP" "content-security-policy" "frame-ancestors 'none'"
  assert_header_contains "Authenticated dashboard sets X-Frame-Options: DENY" "x-frame-options" "DENY"

  # 7. ?edit=settings -> displays editable form with Enregistrer and Annuler.
  http_request GET "/dashboard/${TEST_CAFE_ID}?edit=settings" \
    -H "Cookie: athar_owner=${OWNER_COOKIE}"
  assert_status "GET /dashboard/[cafeId]?edit=settings returns 200" "200"
  assert_body_contains "Edit mode renders recompense_label input" 'name="recompense_label"'
  assert_body_contains "Edit mode renders Enregistrer button" ">Enregistrer<"
  assert_body_contains "Edit mode renders Annuler link" "#settings\">Annuler</a>"

  # 8. POST /settings success -> 303 ?saved=1#settings -> returns to read-only mode.
  http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
    -H "Origin: ${TEST_BASE_URL}" \
    -H "Cookie: athar_owner=${OWNER_COOKIE}" \
    --data-urlencode "nom=Café Pilote" \
    --data-urlencode "recompense_label=1 Espresso offert" \
    -d "seuil_tampons=5"
  assert_status "POST /dashboard/[cafeId]/settings saves and redirects (303)" "303"
  assert_header_contains "Settings save redirects to ?saved=1#settings" "location" "?saved=1#settings"

  http_request GET "/dashboard/${TEST_CAFE_ID}?saved=1" \
    -H "Cookie: athar_owner=${OWNER_COOKIE}"
  assert_status "GET /dashboard/[cafeId]?saved=1 returns 200 in read-only mode" "200"
  assert_body_contains "Saved confirmation banner displayed" "Réglages enregistrés."
  assert_body_not_contains "After save settings returns to read-only (no Enregistrer)" ">Enregistrer<"
else
  fail "POST /dashboard/[cafeId]/login sets athar_owner cookie" "cookie missing from Set-Cookie"
fi

finish_suite "dashboard.test.sh"
