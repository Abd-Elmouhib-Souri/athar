#!/usr/bin/env bash
# HTTP invariants for Tranche 9:
# 1. /mes-cartes multi-café customer wallet (empty state, forged cookie, 2 cafés scanned,
#    isolated progress, "Voir toutes mes cartes" link on /s/[token], CSP script-src 'none').
# 2. Flexible owner auth (6-digit PIN OR 8-64 char password with >= 1 letter),
#    rejection of invalid secrets, and PIN -> password rotation via /dashboard/[id]/secret.
# 3. Admin catalog design renaming/editing via POST /admin/designs/[id]/update.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_ADMIN_PASSWORD TEST_PHONE_WALLET TEST_TOKEN_WALLET_1 TEST_TOKEN_WALLET_2

printf '\n--- Suite: wallet-and-auth.test.sh ---\n'

TMP_PNG="$(mktemp).png"
_wallet_cleanup() {
  rm -f "${TMP_PNG}"
  _lib_cleanup
}
trap _wallet_cleanup EXIT

printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG}"
TMP_PNG_CURL="${TMP_PNG}"
if command -v cygpath >/dev/null 2>&1; then
  TMP_PNG_CURL="$(cygpath -w "${TMP_PNG}")"
fi

DUMMY_UUID="00000000-0000-4000-8000-000000000009"

# ===========================================================================
# 1. Customer Wallet (/mes-cartes)
# ===========================================================================

# 1a. GET /mes-cartes without cookie -> 200 clean empty state + strict security headers.
http_request GET "/mes-cartes"
assert_status "GET /mes-cartes without cookie returns 200 empty state" "200"
assert_body_contains "Empty wallet displays onboarding message" "Aucune carte de fidélité enregistrée"
assert_header_contains "GET /mes-cartes sets CSP script-src 'none'" "content-security-policy" "script-src 'none'"
assert_header_contains "GET /mes-cartes sets X-Frame-Options: DENY" "x-frame-options" "DENY"

# 1b. GET /mes-cartes with forged cookie -> 200 empty state (never trusts forged phone).
http_request GET "/mes-cartes" \
  -H "Cookie: athar_tel=${TEST_PHONE_WALLET}.forged_wallet_sig"
assert_status "GET /mes-cartes with forged cookie returns 200 empty state" "200"
assert_body_contains "Forged cookie falls back to empty state" "Aucune carte de fidélité enregistrée"

# 1c. Scan on Café 1 with explicit consent -> 200 + Path=/ cookie + "Voir toutes mes cartes" link.
http_request POST "/s/${TEST_TOKEN_WALLET_1}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "telephone=${TEST_PHONE_WALLET}&consentement=1"
assert_status "Scan on Café 1 grants stamp (200)" "200"
assert_body_contains "Scan confirmation shows Voir toutes mes cartes link" 'href="/mes-cartes"'
assert_header_contains "athar_tel cookie is scoped to Path=/" "set-cookie" "Path=/"

WALLET_COOKIE="$(extract_cookie "athar_tel")"
CAFE_1_NAME="$(grep -Eo '<h1[^>]*>[^<]+</h1>' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/<[^>]+>//g')"
if [[ -n "${WALLET_COOKIE}" && -n "${CAFE_1_NAME}" ]]; then
  pass "Captured signed wallet cookie and Café 1 name (${CAFE_1_NAME})"
else
  fail "Captured signed wallet cookie and Café 1 name" "cookie='${WALLET_COOKIE:-}' cafe1='${CAFE_1_NAME:-}'"
fi

# 1d. Scan on Café 2 using the same phone (first visit at Café 2 requires consent).
http_request POST "/s/${TEST_TOKEN_WALLET_2}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_tel=${WALLET_COOKIE}" \
  -d "telephone=${TEST_PHONE_WALLET}&consentement=1"
assert_status "Scan on Café 2 grants stamp (200)" "200"
CAFE_2_NAME="$(grep -Eo '<h1[^>]*>[^<]+</h1>' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/<[^>]+>//g')"
if [[ -n "${CAFE_2_NAME}" && "${CAFE_2_NAME}" != "${CAFE_1_NAME}" ]]; then
  pass "Captured distinct Café 2 name (${CAFE_2_NAME})"
else
  fail "Captured distinct Café 2 name" "cafe1='${CAFE_1_NAME:-}' cafe2='${CAFE_2_NAME:-}'"
fi

# 1e. GET /mes-cartes with valid cookie -> shows BOTH cafés and isolated 1/N progress.
http_request GET "/mes-cartes" \
  -H "Cookie: athar_tel=${WALLET_COOKIE}"
assert_status "GET /mes-cartes with valid cookie returns 200" "200"
assert_body_contains "Wallet lists Café 1 (${CAFE_1_NAME})" "${CAFE_1_NAME}"
assert_body_contains "Wallet lists Café 2 (${CAFE_2_NAME})" "${CAFE_2_NAME}"
assert_body_contains "Wallet shows 2 partner cafés summary" "2 cartes de fidélité"
assert_body_contains "Wallet renders CSS progress bar" 'role="progressbar"'
assert_body_contains "Wallet notes browser-linked cookie" "liées à ce navigateur"

# ===========================================================================
# 2. Flexible Owner Auth (6-digit PIN OR 8-64 char password) + Secret Rotation
# ===========================================================================

http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for wallet-and-auth suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin fetches active invite code (200)" "200"
INVITE_CODE="$(grep -Eo '/rejoindre\?invite=[A-Za-z0-9_-]+' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's#^/rejoindre\?invite=##')"

# Fetch onboarding form + CSRF token.
fetch_join_csrf() {
  http_request GET "/rejoindre?invite=${INVITE_CODE}"
  JOIN_CSRF_COOKIE="$(extract_cookie "athar_join_csrf")"
  JOIN_CSRF_TOKEN="$(grep -Eo 'name="csrf_token" value="[^"]+"' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/^name="csrf_token" value="([^"]+)"$/\1/')"
}

# 2a. Reject invalid secrets: 12345 (5 digits), 1234567 (7 digits, no letter), 12345678 (8 digits, no letter).
for bad_secret in "12345" "1234567" "12345678"; do
  fetch_join_csrf
  http_request POST "/rejoindre" \
    -H "Origin: ${TEST_BASE_URL}" \
    -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
    --data-urlencode "invite=${INVITE_CODE}" \
    --data-urlencode "csrf_token=${JOIN_CSRF_TOKEN}" \
    -d "website=" \
    --data-urlencode "name=Cafe Secret Invalide" \
    --data-urlencode "whatsapp_phone=22 100 200" \
    --data-urlencode "reward_label=1 Cafe offert" \
    -d "stamp_threshold=6" \
    --data-urlencode "owner_pin=${bad_secret}"
  assert_status "POST /rejoindre rejects invalid secret '${bad_secret}' (400)" "400"
  assert_body_contains "Invalid secret '${bad_secret}' shows clear rule" "au moins une lettre"
done

# 2b. Register via /rejoindre with a strong password ("Castello2026!") -> login OK.
fetch_join_csrf
http_request POST "/rejoindre" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
  --data-urlencode "invite=${INVITE_CODE}" \
  --data-urlencode "csrf_token=${JOIN_CSRF_TOKEN}" \
  -d "website=" \
  --data-urlencode "name=Cafe Password Test" \
  --data-urlencode "whatsapp_phone=22 500 600" \
  --data-urlencode "reward_label=1 Cappuccino offert" \
  -d "stamp_threshold=6" \
  --data-urlencode "owner_pin=Castello2026!"
assert_status "POST /rejoindre with password Castello2026! returns 303" "303"
PW_CAFE_ID="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^/dashboard/([0-9a-fA-F-]{36})\?welcome=1#orders$|\1|'
)"

http_request POST "/dashboard/${PW_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "pin=Castello2026!"
assert_status "Login on /dashboard/[id]/login with password Castello2026! succeeds (303)" "303"
PW_OWNER_COOKIE="$(extract_cookie "athar_owner")"

# 2c. Register via /rejoindre with a 6-digit PIN ("482910") -> login OK.
fetch_join_csrf
http_request POST "/rejoindre" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
  --data-urlencode "invite=${INVITE_CODE}" \
  --data-urlencode "csrf_token=${JOIN_CSRF_TOKEN}" \
  -d "website=" \
  --data-urlencode "name=Cafe Pin Test" \
  --data-urlencode "whatsapp_phone=22 500 601" \
  --data-urlencode "reward_label=1 Espresso offert" \
  -d "stamp_threshold=5" \
  -d "owner_pin=482910"
assert_status "POST /rejoindre with 6-digit PIN 482910 returns 303" "303"
PIN_CAFE_ID="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^/dashboard/([0-9a-fA-F-]{36})\?welcome=1#orders$|\1|'
)"

http_request POST "/dashboard/${PIN_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=482910"
assert_status "Login on /dashboard/[id]/login with 6-digit PIN 482910 succeeds (303)" "303"
PIN_OWNER_COOKIE="$(extract_cookie "athar_owner")"

# 2d. Auth & CSRF guards on POST /dashboard/[id]/secret.
http_request POST "/dashboard/${PIN_CAFE_ID}/secret" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "current_secret=482910&new_secret=RotatePass2026!&confirm_secret=RotatePass2026!"
assert_status "POST /dashboard/[id]/secret without cookie returns 401" "401"

http_request POST "/dashboard/${PIN_CAFE_ID}/secret" \
  -H "Origin: https://evil.example" \
  -H "Cookie: athar_owner=${PIN_OWNER_COOKIE}" \
  -d "current_secret=482910&new_secret=RotatePass2026!&confirm_secret=RotatePass2026!"
assert_status "POST /dashboard/[id]/secret cross-site refused (CSRF)" "403"

# 2e. Rotate PIN -> password from /dashboard/[id]/secret; old PIN rejected, new password accepted.
http_request POST "/dashboard/${PIN_CAFE_ID}/secret" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${PIN_OWNER_COOKIE}" \
  --data-urlencode "current_secret=482910" \
  --data-urlencode "new_secret=RotatePass2026!" \
  --data-urlencode "confirm_secret=RotatePass2026!"
assert_status "Rotate PIN -> password via /dashboard/[id]/secret returns 303" "303"
assert_header_contains "Secret rotation redirects to ?secret=ok#settings" "location" "?secret=ok#settings"

http_request POST "/dashboard/${PIN_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=482910"
assert_status "Old PIN 482910 rejected after rotation (403)" "403"

http_request POST "/dashboard/${PIN_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "pin=RotatePass2026!"
assert_status "New password RotatePass2026! accepted after rotation (303)" "303"

# ===========================================================================
# 3. Admin Catalog Design Renaming & Editing
# ===========================================================================

# 3a. Auth & CSRF guards on POST /admin/designs/[id]/update.
http_request POST "/admin/designs/${DUMMY_UUID}/update" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "title=Nouveau+Titre&theme=mandala&format=A4"
assert_status "POST /admin/designs/[id]/update without admin cookie returns 401" "401"

http_request POST "/admin/designs/${DUMMY_UUID}/update" \
  -H "Origin: https://evil.example" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "title=Nouveau+Titre&theme=mandala&format=A4"
assert_status "POST /admin/designs/[id]/update cross-site refused (CSRF)" "403"

# 3b. Upload design with temporary name, then rename it and verify both /admin and /dashboard.
http_request POST "/admin/designs" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=AncienNomCafeXYZ" \
  -F "theme=mixte" \
  -F "format=A5" \
  -F "file=@${TMP_PNG_CURL};type=image/png"
assert_status "Upload design to be renamed returns 303" "303"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin lists newly uploaded design (200)" "200"
assert_body_contains "Admin catalog displays rename toggle" "Renommer / Modifier"

RENAME_DESIGN_ID="$(
  awk '
    /AncienNomCafeXYZ/ { found=1 }
    found && match($0, /\/admin\/designs\/[0-9a-f-]{36}\/update/) {
      s = substr($0, RSTART, RLENGTH)
      gsub(/^\/admin\/designs\//, "", s)
      gsub(/\/update$/, "", s)
      print s
      exit
    }
  ' "${RESP_BODY_FILE}"
)"
if [[ -n "${RENAME_DESIGN_ID}" ]]; then
  pass "Extracted design UUID for rename (${RENAME_DESIGN_ID})"
else
  fail "Extracted design UUID for rename" "update form URL for AncienNomCafeXYZ not found in /admin"
fi

http_request POST "/admin/designs/${RENAME_DESIGN_ID}/update" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  --data-urlencode "title=Terrasse Ete Sidi Bou" \
  -d "theme=cafe_chill&format=A3"
assert_status "POST /admin/designs/[id]/update renames design (303)" "303"
assert_header_contains "Design update redirects with notice=design_renamed" "location" "/admin?notice=design_renamed"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin after rename returns 200" "200"
assert_body_contains "Admin displays updated artwork title" "Terrasse Ete Sidi Bou"
assert_body_not_contains "Admin no longer displays old title" "AncienNomCafeXYZ"

http_request GET "/dashboard/${PW_CAFE_ID}" \
  -H "Cookie: athar_owner=${PW_OWNER_COOKIE}"
assert_status "GET /dashboard/[id] reflects updated design title (200)" "200"
assert_body_contains "Dashboard design picker shows updated title" "Terrasse Ete Sidi Bou"
assert_body_not_contains "Dashboard design picker no longer shows old title" "AncienNomCafeXYZ"

finish_suite "wallet-and-auth.test.sh"
