#!/usr/bin/env bash
# HTTP invariants for self-service café owner QR onboarding:
# /admin inline SVG invite QR -> /rejoindre (CSRF + honeypot + validation) ->
# auto-login on /dashboard/[cafeId] + 1st order (2nd blocked while pending) ->
# PDF generation refused (409) before approval -> admin approve -> PDF 200 ->
# reject flow (403 dashboard) -> invite QR rotation invalidates old code.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_ADMIN_PASSWORD

printf '\n--- Suite: onboarding.test.sh ---\n'

TMP_PNG="$(mktemp).png"
_onboarding_cleanup() {
  rm -f "${TMP_PNG}"
  _lib_cleanup
}
trap _onboarding_cleanup EXIT

printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG}"
TMP_PNG_CURL="${TMP_PNG}"
if command -v cygpath >/dev/null 2>&1; then
  TMP_PNG_CURL="$(cygpath -w "${TMP_PNG}")"
fi

DUMMY_UUID="00000000-0000-4000-8000-000000000001"

# 1. Auth & CSRF guards on new admin onboarding endpoints.
http_request POST "/admin/invite/rotate" \
  -H "Origin: ${TEST_BASE_URL}"
assert_status "POST /admin/invite/rotate without admin cookie returns 401" "401"

http_request POST "/admin/invite/rotate" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/invite/rotate cross-site refused (CSRF)" "403"

http_request POST "/admin/cafes/${DUMMY_UUID}/approve" \
  -H "Origin: ${TEST_BASE_URL}"
assert_status "POST /admin/cafes/[id]/approve without admin cookie returns 401" "401"

http_request POST "/admin/cafes/${DUMMY_UUID}/approve" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/cafes/[id]/approve cross-site refused (CSRF)" "403"

http_request POST "/admin/cafes/${DUMMY_UUID}/reject" \
  -H "Origin: ${TEST_BASE_URL}"
assert_status "POST /admin/cafes/[id]/reject without admin cookie returns 401" "401"

http_request POST "/admin/cafes/${DUMMY_UUID}/reject" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/cafes/[id]/reject cross-site refused (CSRF)" "403"

# 2. Admin login + verify inline SVG QR and /rejoindre?invite=... link.
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for onboarding suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

# Ensure at least one active design exists for the visual design picker.
http_request POST "/admin/designs" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Modele Onboarding Test" \
  -F "theme=cafe_chill" \
  -F "format=A4" \
  -F "file=@${TMP_PNG_CURL};type=image/png"
assert_status "Upload active design for onboarding flow returns 303" "303"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin renders invite QR card (200)" "200"
assert_body_contains "Admin renders field QR card heading" "QR d'inscription gérant (terrain)"
assert_body_contains "Admin renders inline SVG QR" "<svg"
assert_body_contains "Admin renders /rejoindre?invite= link" "/rejoindre?invite="
assert_body_contains "Admin renders Régénérer le QR details confirmation" "Régénérer le QR"

INVITE_CODE="$(grep -Eo '/rejoindre\?invite=[A-Za-z0-9_-]+' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's#^/rejoindre\?invite=##')"
if [[ -n "${INVITE_CODE}" && "${#INVITE_CODE}" -ge 16 ]]; then
  pass "Extracted active invite code (${#INVITE_CODE} chars)"
else
  fail "Extracted active invite code" "no valid /rejoindre?invite=<code> found in /admin HTML"
fi

DESIGN_ID="$(grep -Eo '/designs/[0-9a-fA-F-]{36}/image' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's#^/designs/([^/]+)/image$#\1#')"
if [[ -n "${DESIGN_ID}" ]]; then
  pass "Extracted active design UUID (${DESIGN_ID})"
else
  fail "Extracted active design UUID" "no /designs/<uuid>/image URL found in /admin HTML"
fi

# 3. GET /rejoindre without code or with invalid code -> rejected (403).
http_request GET "/rejoindre"
assert_status "GET /rejoindre without invite code rejected (403)" "403"
assert_body_contains "Missing invite renders invalid/expired message" "invalide ou expiré"
assert_header_contains "GET /rejoindre sets CSP script-src 'none'" "content-security-policy" "script-src 'none'"
assert_header_contains "GET /rejoindre sets X-Frame-Options: DENY" "x-frame-options" "DENY"

http_request GET "/rejoindre?invite=invalid_code_0123456789"
assert_status "GET /rejoindre with unknown invite code rejected (403)" "403"
assert_body_contains "Unknown invite renders invalid/expired message" "invalide ou expiré"

# 4. GET /rejoindre with valid invite code -> 200 + CSRF token + honeypot.
http_request GET "/rejoindre?invite=${INVITE_CODE}"
assert_status "GET /rejoindre with valid invite returns 200" "200"
assert_header_contains "Valid /rejoindre sets CSP script-src 'none'" "content-security-policy" "script-src 'none'"
assert_header_contains "Valid /rejoindre sets X-Frame-Options: DENY" "x-frame-options" "DENY"
assert_body_contains "Onboarding form renders CSRF input" 'name="csrf_token"'
assert_body_contains "Onboarding form renders honeypot website input" 'name="website"'
assert_body_contains "Onboarding form renders submit button" "Créer mon espace café"

JOIN_CSRF_COOKIE="$(extract_cookie "athar_join_csrf")"
JOIN_CSRF_TOKEN="$(grep -Eo 'name="csrf_token" value="[^"]+"' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/^name="csrf_token" value="([^"]+)"$/\1/')"
if [[ -n "${JOIN_CSRF_COOKIE}" && -n "${JOIN_CSRF_TOKEN}" ]]; then
  pass "Issued onboarding CSRF cookie and form token"
else
  fail "Issued onboarding CSRF cookie and form token" "cookie or hidden csrf_token missing"
fi

# 5. POST /rejoindre security guards: cross-origin (403), missing CSRF (403), honeypot (403).
http_request POST "/rejoindre" \
  -H "Origin: https://evil.example" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
  -d "invite=${INVITE_CODE}&csrf_token=${JOIN_CSRF_TOKEN}&website=&name=Evil&whatsapp_phone=22111222&reward_label=Cafe&stamp_threshold=6&owner_pin=123456"
assert_status "POST /rejoindre cross-site refused (CSRF)" "403"

http_request POST "/rejoindre" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
  -d "invite=${INVITE_CODE}&csrf_token=forged.9999999999.bad&website=&name=BadCsrf&whatsapp_phone=22111222&reward_label=Cafe&stamp_threshold=6&owner_pin=123456"
assert_status "POST /rejoindre forged CSRF token refused (403)" "403"

http_request POST "/rejoindre" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
  -d "invite=${INVITE_CODE}&csrf_token=${JOIN_CSRF_TOKEN}&website=https://spam.example&name=BotCafe&whatsapp_phone=22111222&reward_label=Cafe&stamp_threshold=6&owner_pin=123456"
assert_status "POST /rejoindre non-empty honeypot refused (403)" "403"

# 6. Valid POST /rejoindre -> creates pending café, sets athar_owner cookie, 303 /dashboard/[id]?welcome=1#orders.
http_request POST "/rejoindre" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE}" \
  --data-urlencode "invite=${INVITE_CODE}" \
  --data-urlencode "csrf_token=${JOIN_CSRF_TOKEN}" \
  -d "website=" \
  --data-urlencode "name=Cafe Terrain Test" \
  --data-urlencode "whatsapp_phone=22 777 888" \
  --data-urlencode "reward_label=1 Cafe offert" \
  -d "stamp_threshold=6" \
  -d "owner_pin=654321"
assert_status "Valid POST /rejoindre returns 303" "303"
assert_header_contains "POST /rejoindre redirects to /dashboard/<id>?welcome=1#orders" "location" "?welcome=1#orders"
assert_header_contains "POST /rejoindre sets HttpOnly athar_owner cookie" "set-cookie" "athar_owner="

NEW_OWNER_COOKIE="$(extract_cookie "athar_owner")"
NEW_CAFE_ID="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^/dashboard/([0-9a-fA-F-]{36})\?welcome=1#orders$|\1|'
)"
if [[ -n "${NEW_CAFE_ID}" && "${NEW_CAFE_ID}" =~ ^[0-9a-fA-F-]{36}$ && -n "${NEW_OWNER_COOKIE}" ]]; then
  pass "Extracted new pending cafeId (${NEW_CAFE_ID}) and auto-login cookie"
else
  fail "Extracted new pending cafeId and auto-login cookie" "cafeId='${NEW_CAFE_ID:-}' cookie='${NEW_OWNER_COOKIE:-}'"
fi

# 7. Auto-logged-in owner opens /dashboard/[cafeId]?welcome=1 -> 200 + pending banner + #orders.
http_request GET "/dashboard/${NEW_CAFE_ID}?welcome=1" \
  -H "Cookie: athar_owner=${NEW_OWNER_COOKIE}"
assert_status "Auto-logged-in owner loads /dashboard/[cafeId] (200)" "200"
assert_body_contains "Pending dashboard shows validation banner" "en attente de validation par Athar"
assert_body_contains "Pending dashboard shows direct dashboard link" "/dashboard/${NEW_CAFE_ID}"
assert_body_contains "Orders section carries id=orders anchor" 'id="orders"'

# 8. Pending owner submits 1st order with design -> 303 ?order=ok; 2nd order while pending -> blocked.
http_request POST "/dashboard/${NEW_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${NEW_OWNER_COOKIE}" \
  -d "design_id=${DESIGN_ID}&pack_format=A4&quantity=100" \
  --data-urlencode "notes=Premiere commande terrain"
assert_status "Pending café 1st order with design returns 303" "303"
assert_header_contains "1st order redirects with ?order=ok" "location" "?order=ok"

http_request POST "/dashboard/${NEW_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${NEW_OWNER_COOKIE}" \
  -d "design_id=${DESIGN_ID}&pack_format=A5&quantity=50"
assert_status "Pending café 2nd order blocked (303)" "303"
assert_header_contains "2nd order while pending redirects with order=onboarding_limit" "location" "order=onboarding_limit"

http_request GET "/dashboard/${NEW_CAFE_ID}" \
  -H "Cookie: athar_owner=${NEW_OWNER_COOKIE}"
assert_status "Pending dashboard after 1st order returns 200" "200"
assert_body_contains "Pending dashboard confirms 1st order transmitted" "Première commande transmise"

# 9. Admin sees pending café + initial order; PDF generation BEFORE approval -> 409.
http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin lists pending café request (200)" "200"
assert_body_contains "Admin shows Demandes d'inscription en attente" "Demandes d'inscription en attente"
assert_body_contains "Admin lists Cafe Terrain Test" "Cafe Terrain Test"
assert_body_contains "Admin renders clickable WhatsApp for pending café" "https://wa.me/21622777888"
assert_body_contains "Admin renders Valider et activer button" "/admin/cafes/${NEW_CAFE_ID}/approve"

PENDING_ORDER_ID="$(
  awk -v cafe="Cafe Terrain Test" '
    index($0, cafe) > 0 { found=1 }
    found && match($0, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/) {
      id = substr($0, RSTART, RLENGTH)
      if (id != cafe_id) { print id; exit }
    }
  ' cafe_id="${NEW_CAFE_ID}" "${RESP_BODY_FILE}"
)"
if [[ -n "${PENDING_ORDER_ID}" ]]; then
  pass "Extracted pending café initial order UUID (${PENDING_ORDER_ID})"
else
  fail "Extracted pending café initial order UUID" "order UUID not found for Cafe Terrain Test in /admin"
fi

http_request POST "/admin/orders/${PENDING_ORDER_ID}/generate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "quantity=2&layout=front_footer"
assert_status "PDF generation BEFORE café approval refused (409)" "409"
assert_body_contains "409 message asks admin to validate café first" "en attente de validation"

# 10. Admin approves café -> 303, then PDF generation succeeds (200 application/pdf).
http_request POST "/admin/cafes/${NEW_CAFE_ID}/approve" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/cafes/[id]/approve returns 303" "303"
assert_header_contains "Approve redirects with notice=cafe_approved" "location" "/admin?notice=cafe_approved"

http_request POST "/admin/orders/${PENDING_ORDER_ID}/generate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "quantity=2&layout=front_footer"
assert_status "PDF generation AFTER café approval returns 200" "200"
assert_header_contains "Generated PDF has application/pdf Content-Type" "content-type" "application/pdf"
assert_body_contains "Generated PDF starts with %PDF- signature" "%PDF-"

# Verify the self-registered owner can also log in later using their 6-digit PIN.
http_request POST "/dashboard/${NEW_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=654321"
assert_status "Owner can re-login with chosen 6-digit PIN (303)" "303"

# 11. Reject flow: register a 2nd café, reject it, verify dashboard access refused (403).
http_request GET "/rejoindre?invite=${INVITE_CODE}"
assert_status "GET /rejoindre for 2nd café returns 200" "200"
JOIN_CSRF_COOKIE_2="$(extract_cookie "athar_join_csrf")"
JOIN_CSRF_TOKEN_2="$(grep -Eo 'name="csrf_token" value="[^"]+"' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/^name="csrf_token" value="([^"]+)"$/\1/')"

http_request POST "/rejoindre" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_join_csrf=${JOIN_CSRF_COOKIE_2}" \
  --data-urlencode "invite=${INVITE_CODE}" \
  --data-urlencode "csrf_token=${JOIN_CSRF_TOKEN_2}" \
  -d "website=" \
  --data-urlencode "name=Cafe Refuse Test" \
  --data-urlencode "whatsapp_phone=22 999 000" \
  --data-urlencode "reward_label=1 The offert" \
  -d "stamp_threshold=5" \
  -d "owner_pin=112233"
assert_status "Register 2nd pending café returns 303" "303"
REJECT_OWNER_COOKIE="$(extract_cookie "athar_owner")"
REJECT_CAFE_ID="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^/dashboard/([0-9a-fA-F-]{36})\?welcome=1#orders$|\1|'
)"

http_request POST "/admin/cafes/${REJECT_CAFE_ID}/reject" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/cafes/[id]/reject returns 303" "303"
assert_header_contains "Reject redirects with notice=cafe_rejected" "location" "/admin?notice=cafe_rejected"

http_request GET "/dashboard/${REJECT_CAFE_ID}" \
  -H "Cookie: athar_owner=${REJECT_OWNER_COOKIE}"
assert_status "Rejected café dashboard access refused (403)" "403"
assert_body_contains "Rejected dashboard shows clear refusal message" "refusée"

# 12. POST /admin/invite/rotate -> invalidates old invite code and activates a new one.
http_request POST "/admin/invite/rotate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/invite/rotate returns 303" "303"
assert_header_contains "Rotate redirects with notice=invite_rotated" "location" "/admin?notice=invite_rotated"

http_request GET "/rejoindre?invite=${INVITE_CODE}"
assert_status "Old invite code rejected after rotation (403)" "403"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin after rotation returns 200" "200"
NEW_INVITE_CODE="$(grep -Eo '/rejoindre\?invite=[A-Za-z0-9_-]+' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's#^/rejoindre\?invite=##')"
if [[ -n "${NEW_INVITE_CODE}" && "${NEW_INVITE_CODE}" != "${INVITE_CODE}" ]]; then
  pass "Rotated invite code is distinct from previous code"
else
  fail "Rotated invite code is distinct from previous code" "old='${INVITE_CODE}' new='${NEW_INVITE_CODE:-}'"
fi

http_request GET "/rejoindre?invite=${NEW_INVITE_CODE}"
assert_status "New invite code accepted after rotation (200)" "200"

finish_suite "onboarding.test.sh"
