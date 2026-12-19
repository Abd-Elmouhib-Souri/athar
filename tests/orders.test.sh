#!/usr/bin/env bash
# HTTP invariants for pack orders, design catalog upload/proxy, visual design
# selection, Telegram alerts/retries, and 1-click vector PDF generation
# (front_footer + duplex + idempotent 409 refusal).

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_CAFE_ID TEST_OWNER_PIN TEST_ADMIN_PASSWORD TEST_ORDER_ID_UNNOTIFIED TEST_ORDER_ID_LIFECYCLE

printf '\n--- Suite: orders.test.sh ---\n'

# Temporary PNG and invalid file for upload tests (cleaned up on exit).
TMP_PNG="$(mktemp).png"
TMP_BAD="$(mktemp).txt"
_orders_cleanup() {
  rm -f "${TMP_PNG}" "${TMP_BAD}"
  _lib_cleanup
}
trap _orders_cleanup EXIT

# Minimal valid 1x1 white PNG (base64 avoids bash printf NUL quirks and keeps valid CRCs).
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG}"
printf 'not a png file' > "${TMP_BAD}"

# Windows curl.exe expects native paths when invoked from Git Bash.
TMP_PNG_CURL="${TMP_PNG}"
TMP_BAD_CURL="${TMP_BAD}"
if command -v cygpath >/dev/null 2>&1; then
  TMP_PNG_CURL="$(cygpath -w "${TMP_PNG}")"
  TMP_BAD_CURL="$(cygpath -w "${TMP_BAD}")"
fi

# 1. Auth & CSRF guards on owner and admin order/design endpoints.
http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pack_theme=cafe_chill&pack_format=A4&quantity=100"
assert_status "POST /dashboard/[cafeId]/orders without owner cookie returns 401" "401"

http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: https://evil.example" \
  -d "pack_theme=cafe_chill&pack_format=A4&quantity=100"
assert_status "POST /dashboard/[cafeId]/orders cross-site refused (CSRF)" "403"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "status=in_progress"
assert_status "POST /admin/orders/[id]/status without admin cookie returns 401" "401"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/status" \
  -H "Origin: https://evil.example" \
  -d "status=in_progress"
assert_status "POST /admin/orders/[id]/status cross-site refused (CSRF)" "403"

http_request POST "/admin/orders/${TEST_ORDER_ID_UNNOTIFIED}/notify" \
  -H "Origin: ${TEST_BASE_URL}"
assert_status "POST /admin/orders/[id]/notify without admin cookie returns 401" "401"

http_request POST "/admin/orders/${TEST_ORDER_ID_UNNOTIFIED}/notify" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/orders/[id]/notify cross-site refused (CSRF)" "403"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/generate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "quantity=2&layout=front_footer"
assert_status "POST /admin/orders/[id]/generate without admin cookie returns 401" "401"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/generate" \
  -H "Origin: https://evil.example" \
  -d "quantity=2&layout=front_footer"
assert_status "POST /admin/orders/[id]/generate cross-site refused (CSRF)" "403"

# 2. Admin login + Design catalog upload (magic bytes validation) + image proxy.
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for orders & designs suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

http_request POST "/admin/designs" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Fake PNG" \
  -F "theme=mandala" \
  -F "format=A4" \
  -F "file=@${TMP_BAD_CURL};type=image/png"
assert_status "POST /admin/designs rejects forged PNG magic bytes (400)" "400"

http_request POST "/admin/designs" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Mandala Sidi Bou" \
  -F "theme=mandala" \
  -F "format=A4" \
  -F "file=@${TMP_PNG_CURL};type=image/png"
assert_status "POST /admin/designs uploads valid PNG (303)" "303"
assert_header_contains "Design upload redirects with notice=design_added" "location" "/admin?notice=design_added"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin displays newly uploaded design (200)" "200"
assert_body_contains "Admin catalog shows Mandala Sidi Bou" "Mandala Sidi Bou"

UPLOADED_DESIGN_ID="$(grep -Eo '/designs/[0-9a-fA-F-]{36}/image' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's#^/designs/([^/]+)/image$#\1#')"
if [[ -n "${UPLOADED_DESIGN_ID}" ]]; then
  pass "Extracted uploaded design UUID (${UPLOADED_DESIGN_ID})"
else
  fail "Extracted uploaded design UUID" "no /designs/<uuid>/image URL found in /admin HTML"
fi

http_request GET "/designs/${UPLOADED_DESIGN_ID}/image"
assert_status "GET /designs/[id]/image proxies uploaded PNG (200)" "200"
assert_header_contains "Image proxy returns image/png Content-Type" "content-type" "image/png"
assert_header_contains "Image proxy sets public 1h cache header" "cache-control" "max-age=3600"

# 3. Owner login, settings PRG validation, visual design picker, and order creation.
http_request POST "/dashboard/${TEST_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${TEST_OWNER_PIN}"
assert_status "Owner login for orders suite returns 303" "303"
OWNER_COOKIE="$(extract_cookie "athar_owner")"

http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "nom=Cafe+Pilote&recompense_label=1+Espresso+offert&seuil_tampons=5&telephone=12345"
assert_status "Invalid WhatsApp phone in settings redirects to edit mode (303)" "303"
assert_header_contains "Invalid phone redirects to ?edit=settings&error=telephone#settings" "location" "?edit=settings&error=telephone#settings"

http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  --data-urlencode "nom=Café Pilote" \
  --data-urlencode "recompense_label=1 Espresso offert" \
  -d "seuil_tampons=5" \
  --data-urlencode "telephone=+216 22 444 555"
assert_status "Valid Tunisian WhatsApp phone saved via settings (303)" "303"
assert_header_contains "Valid settings redirects to ?saved=1#settings" "location" "?saved=1#settings"

# Owner dashboard shows visual design picker cards when active designs exist.
http_request GET "/dashboard/${TEST_CAFE_ID}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}"
assert_status "Owner dashboard renders visual design picker (200)" "200"
assert_body_contains "Visual design picker renders radio input" 'name="design_id"'
assert_body_contains "Visual design picker shows Mandala Sidi Bou" "Mandala Sidi Bou"
assert_body_contains "Visual design picker loads image via same-origin proxy" "/designs/${UPLOADED_DESIGN_ID}/image"

# Order #1 with uploaded design_id.
http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "design_id=${UPLOADED_DESIGN_ID}&pack_format=A4&quantity=100" \
  --data-urlencode "notes=Impression_urgent *cafe* [test]"
assert_status "Create pack order #1 with design_id returns 303" "303"
assert_header_contains "Order #1 redirects with order=ok" "location" "?order=ok"

# Duplicate identical order within 60s -> duplicate_recent.
http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "design_id=${UPLOADED_DESIGN_ID}&pack_format=A4&quantity=100"
assert_status "Duplicate order within 60s redirects with duplicate_recent" "303"
assert_header_contains "Anti-duplicate triggers duplicate_recent" "location" "?order=duplicate_recent"

# Order #2 (different format/qty -> allowed, counts as 2nd pending).
http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "design_id=${UPLOADED_DESIGN_ID}&pack_format=A5&quantity=50"
assert_status "Create pack order #2 (distinct format/qty) returns 303" "303"
assert_header_contains "Order #2 redirects with order=ok" "location" "?order=ok"

# Order #3 (3rd pending order -> blocked by cap).
http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "design_id=${UPLOADED_DESIGN_ID}&pack_format=A3&quantity=250"
assert_status "Third pending order blocked by anti-spam cap (303)" "303"
assert_header_contains "Anti-spam triggers too_many_pending" "location" "?order=too_many_pending"

# Owner dashboard history displays the chosen design title snapshot.
http_request GET "/dashboard/${TEST_CAFE_ID}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}"
assert_status "Owner dashboard renders updated order history (200)" "200"
assert_body_contains "Owner history displays chosen design snapshot" "Mandala Sidi Bou"

# 4. Admin panel orders view, WhatsApp link, 1-click PDF generation (front_footer & duplex).
http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin renders pack orders panel (200)" "200"
assert_body_contains "Admin renders Commandes de paquets heading" "Commandes de paquets"
assert_body_contains "Admin renders safe https://wa.me/21622444555 link" 'href="https://wa.me/21622444555?text='
assert_body_contains "Admin renders 1-click PDF generate button" "Générer et télécharger le PDF"
assert_body_contains "Admin keeps CLI option folded in details" "Option CLI locale"
assert_body_contains "Admin displays Telegram delivered badge" "Alerte envoyée"
assert_body_contains "Admin displays Telegram failed badge for unnotified order" "Alerte non envoyée"
assert_body_contains "Admin displays retry Telegram alert button" "Renvoyer l'alerte"

# Extract the two newly created pending order IDs for PDF generation tests.
CREATED_ORDER_IDS="$(grep -Eo '/admin/orders/[0-9a-fA-F-]{36}/generate' "${RESP_BODY_FILE}" | sed -E 's#^/admin/orders/([^/]+)/generate$#\1#' | grep -Ev "^(${TEST_ORDER_ID_UNNOTIFIED}|${TEST_ORDER_ID_LIFECYCLE})$")"
ORDER_PDF_1="$(printf '%s\n' "${CREATED_ORDER_IDS}" | sed -n '1p')"
ORDER_PDF_2="$(printf '%s\n' "${CREATED_ORDER_IDS}" | sed -n '2p')"

# 4a. Generate PDF in front_footer mode with overridden quantity=3 -> 200 application/pdf (%PDF-).
http_request POST "/admin/orders/${ORDER_PDF_1}/generate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "quantity=3&layout=front_footer"
assert_status "Generate PDF (front_footer, qty=3) returns 200" "200"
assert_header_contains "PDF response has application/pdf Content-Type" "content-type" "application/pdf"
assert_header_contains "PDF Content-Disposition includes 3qr-front_footer.pdf" "content-disposition" "3qr-front_footer.pdf"
assert_body_contains "PDF payload starts with %PDF- signature" "%PDF-"

# 4b. Second call on same order MUST be refused idempotently with 409.
http_request POST "/admin/orders/${ORDER_PDF_1}/generate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "quantity=3&layout=front_footer"
assert_status "Duplicate PDF generation on same order refused (409)" "409"

# 4c. Generate PDF in duplex mode with overridden quantity=2 -> 200 application/pdf (%PDF-).
http_request POST "/admin/orders/${ORDER_PDF_2}/generate" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "quantity=2&layout=duplex"
assert_status "Generate PDF (duplex, qty=2) returns 200" "200"
assert_header_contains "Duplex PDF response has application/pdf Content-Type" "content-type" "application/pdf"
assert_header_contains "Duplex Content-Disposition includes 2qr-duplex.pdf" "content-disposition" "2qr-duplex.pdf"
assert_body_contains "Duplex PDF payload starts with %PDF- signature" "%PDF-"

# 5. Retry Telegram alert on previously failed order.
http_request POST "/admin/orders/${TEST_ORDER_ID_UNNOTIFIED}/notify" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/orders/[id]/notify retries Telegram alert (303)" "303"
assert_header_contains "Retry Telegram alert succeeds" "location" "/admin?notice=order_notified"

# 6. Lifecycle transitions: pending -> in_progress -> ready -> delivered -> 409 on terminal.
http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=in_progress"
assert_status "Transition pending -> in_progress returns 303" "303"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=ready"
assert_status "Transition in_progress -> ready returns 303" "303"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=delivered"
assert_status "Transition ready -> delivered returns 303" "303"

http_request POST "/admin/orders/${TEST_ORDER_ID_LIFECYCLE}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=in_progress"
assert_status "Transition from terminal delivered state rejected (409)" "409"

finish_suite "orders.test.sh"
