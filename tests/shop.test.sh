#!/usr/bin/env bash
# HTTP invariants for Tranche 10: Public online shop (/boutique), image proxy,
# admin product upload/edit/toggle, COD checkout (CSRF + honeypot + Telegram alert),
# WhatsApp confirmation link, and admin order status lifecycle.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_ADMIN_PASSWORD

printf '\n--- Suite: shop.test.sh ---\n'

TMP_PNG="$(mktemp).png"
TMP_BAD="$(mktemp).txt"
_shop_cleanup() {
  rm -f "${TMP_PNG}" "${TMP_BAD}"
  _lib_cleanup
}
trap _shop_cleanup EXIT

printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG}"
printf 'not a valid png' > "${TMP_BAD}"

TMP_PNG_CURL="${TMP_PNG}"
TMP_BAD_CURL="${TMP_BAD}"
if command -v cygpath >/dev/null 2>&1; then
  TMP_PNG_CURL="$(cygpath -w "${TMP_PNG}")"
  TMP_BAD_CURL="$(cygpath -w "${TMP_BAD}")"
fi

DUMMY_UUID="00000000-0000-4000-8000-000000000010"

# 1. Auth & CSRF guards on admin shop endpoints.
http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -F "title=NoAuth" -F "category=autre" -F "format=A4" -F "price_dt=15" -F "file=@${TMP_PNG_CURL};type=image/png"
assert_status "POST /admin/shop/products without admin cookie returns 401" "401"

http_request POST "/admin/shop/products" \
  -H "Origin: https://evil.example" \
  -F "title=Csrf" -F "category=autre" -F "format=A4" -F "price_dt=15" -F "file=@${TMP_PNG_CURL};type=image/png"
assert_status "POST /admin/shop/products cross-site refused (CSRF)" "403"

http_request POST "/admin/shop/products/${DUMMY_UUID}/update" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "title=Test&category=autre&format=A4&price_dt=15"
assert_status "POST /admin/shop/products/[id]/update without cookie returns 401" "401"

http_request POST "/admin/shop/products/${DUMMY_UUID}/toggle" \
  -H "Origin: https://evil.example" \
  -d "active=0"
assert_status "POST /admin/shop/products/[id]/toggle cross-site refused (CSRF)" "403"

http_request POST "/admin/shop/orders/${DUMMY_UUID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "status=confirmed"
assert_status "POST /admin/shop/orders/[id]/status without cookie returns 401" "401"

http_request POST "/admin/shop/orders/${DUMMY_UUID}/status" \
  -H "Origin: https://evil.example" \
  -d "status=confirmed"
assert_status "POST /admin/shop/orders/[id]/status cross-site refused (CSRF)" "403"

# 2. Admin login + product upload (fake PNG rejected 400, valid PNG accepted 303).
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for shop suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Faux Produit" \
  -F "category=tunisie" \
  -F "format=A4" \
  -F "price_dt=15" \
  -F "description=Test faux PNG" \
  -F "file=@${TMP_BAD_CURL};type=image/png"
assert_status "POST /admin/shop/products rejects forged PNG magic bytes (400)" "400"

http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Pack Medina Tunis" \
  -F "category=tunisie" \
  -F "format=A4" \
  -F "price_dt=15.5" \
  -F "description=Lot de 6 dessins originaux" \
  -F "file=@${TMP_PNG_CURL};type=image/png"
assert_status "POST /admin/shop/products uploads valid PNG (303)" "303"
assert_header_contains "Product upload redirects with notice=shop_product_added" "location" "/admin?notice=shop_product_added"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin lists newly added shop product (200)" "200"
assert_body_contains "Admin displays Pack Medina Tunis" "Pack Medina Tunis"
assert_body_contains "Admin displays formatted price 15,500 DT" "15,500 DT"

PRODUCT_ID="$(grep -Eo '/boutique/images/[0-9a-fA-F-]{36}' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's#^/boutique/images/##')"
if [[ -n "${PRODUCT_ID}" ]]; then
  pass "Extracted shop product UUID (${PRODUCT_ID})"
else
  fail "Extracted shop product UUID" "no /boutique/images/<uuid> found in /admin HTML"
fi

# 3. Image proxy GET /boutique/images/[id] -> 200 image/png + Cache-Control + nosniff.
http_request GET "/boutique/images/${PRODUCT_ID}"
assert_status "GET /boutique/images/[id] returns 200" "200"
assert_header_contains "Shop image proxy returns image/png" "content-type" "image/png"
assert_header_contains "Shop image proxy sets public max-age=300" "cache-control" "max-age=300"
assert_header_contains "Shop image proxy sets nosniff" "x-content-type-options" "nosniff"

# 4. Edit product via POST /admin/shop/products/[id]/update.
http_request POST "/admin/shop/products/${PRODUCT_ID}/update" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  --data-urlencode "title=Pack Sidi Bou Said" \
  -d "category=mandala&format=Pack&price_dt=22" \
  --data-urlencode "description=Edition speciale coloriage"
assert_status "POST /admin/shop/products/[id]/update returns 303" "303"
assert_header_contains "Product update redirects with notice=shop_product_updated" "location" "/admin?notice=shop_product_updated"

# 5. Public storefront GET /boutique & category filter & GET /boutique/[id].
http_request GET "/boutique"
assert_status "GET /boutique returns 200" "200"
assert_header_contains "GET /boutique sets CSP script-src 'none'" "content-security-policy" "script-src 'none'"
assert_header_contains "GET /boutique sets X-Frame-Options: DENY" "x-frame-options" "DENY"
assert_body_contains "Storefront links to Mes cartes fidélité" 'href="/mes-cartes"'
assert_body_contains "Storefront displays updated product title" "Pack Sidi Bou Said"
assert_body_contains "Storefront displays formatted price 22 DT" "22 DT"

http_request GET "/boutique?cat=mandala"
assert_status "GET /boutique?cat=mandala returns 200" "200"
assert_body_contains "Category filter mandala shows Pack Sidi Bou Said" "Pack Sidi Bou Said"

http_request GET "/boutique?cat=autre"
assert_status "GET /boutique?cat=autre returns 200" "200"
assert_body_not_contains "Category filter autre hides mandala product" "Pack Sidi Bou Said"

http_request GET "/boutique/${PRODUCT_ID}"
assert_status "GET /boutique/[id] returns 200" "200"
assert_header_contains "GET /boutique/[id] sets strict CSP script-src 'self'" "content-security-policy" "script-src 'self'"
assert_body_contains "Product page loads external product-dm.js" 'src="/shop/product-dm.js"'
assert_body_contains "Product page displays COD notice" "Paiement à la livraison"
assert_body_contains "Product page displays Instagram DM button" "Commander sur Instagram"
EXPECTED_IG_HANDLE="${SHOP_IG_HANDLE:-${NEXT_PUBLIC_IG_HANDLE:-${SHOP_INSTAGRAM_HANDLE:-athar.studio.tn}}}"
EXPECTED_IG_HANDLE="${EXPECTED_IG_HANDLE#@}"
assert_body_contains "Product page links to ig.me/m/${EXPECTED_IG_HANDLE}" "href=\"https://ig.me/m/${EXPECTED_IG_HANDLE}\""
assert_body_contains "Product page displays copy recap button" "Copier le récapitulatif"
assert_body_contains "Product page pre-renders Athar (A4 · 160g) DM recap" "Athar (A4 · 160g)"
assert_body_not_contains "Product page removes WhatsApp storefront DM button" "Commander sur WhatsApp"
assert_body_contains "Product page renders CSRF hidden input" 'name="csrf_token"'
assert_body_contains "Product page renders honeypot website input" 'name="website"'

SHOP_CSRF_COOKIE="$(extract_cookie "athar_shop_csrf")"
SHOP_CSRF_TOKEN="$(grep -Eo 'name="csrf_token" value="[^"]+"' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/^name="csrf_token" value="([^"]+)"$/\1/')"
if [[ -n "${SHOP_CSRF_COOKIE}" && -n "${SHOP_CSRF_TOKEN}" ]]; then
  pass "Issued shop CSRF cookie and form token"
else
  fail "Issued shop CSRF cookie and form token" "cookie or csrf_token missing"
fi

# 6. COD order security guards: cross-origin (403), missing CSRF (403), honeypot (403).
http_request POST "/boutique/${PRODUCT_ID}" \
  -H "Origin: https://evil.example" \
  -H "Cookie: athar_shop_csrf=${SHOP_CSRF_COOKIE}" \
  -d "csrf_token=${SHOP_CSRF_TOKEN}&website=&customer_name=Evil&customer_phone=22888999&governorate=Tunis&address=10+Rue+Test&quantity=1"
assert_status "POST /boutique/[id] cross-site refused (CSRF)" "403"

http_request POST "/boutique/${PRODUCT_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${SHOP_CSRF_COOKIE}" \
  -d "csrf_token=&website=&customer_name=NoCsrf&customer_phone=22888999&governorate=Tunis&address=10+Rue+Test&quantity=1"
assert_status "POST /boutique/[id] missing CSRF token refused (403)" "403"

http_request POST "/boutique/${PRODUCT_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${SHOP_CSRF_COOKIE}" \
  -d "csrf_token=${SHOP_CSRF_TOKEN}&website=https://spam.example&customer_name=BotUser&customer_phone=22888999&governorate=Tunis&address=10+Rue+Test&quantity=1"
assert_status "POST /boutique/[id] non-empty honeypot refused (403)" "403"

# 7. Valid COD order -> 303 ?ordered=1&ref=ATH-XXXXXX + confirmation banner.
http_request POST "/boutique/${PRODUCT_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${SHOP_CSRF_COOKIE}" \
  --data-urlencode "csrf_token=${SHOP_CSRF_TOKEN}" \
  -d "website=" \
  --data-urlencode "customer_name=Amine Ben Ali" \
  --data-urlencode "customer_phone=22 888 999" \
  --data-urlencode "governorate=Tunis" \
  --data-urlencode "address=14 Avenue Habib Bourguiba" \
  -d "quantity=2" \
  --data-urlencode "notes=Appeler avant livraison"
assert_status "Valid COD order POST /boutique/[id] returns 303" "303"
assert_header_contains "COD order redirects to ?ordered=1&ref=ATH-" "location" "?ordered=1&ref=ATH-"

ORDER_REF="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^.*\?ordered=1&ref=(ATH-[A-Z0-9]{6})$|\1|'
)"
if [[ "${ORDER_REF}" =~ ^ATH-[A-Z0-9]{6}$ ]]; then
  pass "Extracted valid COD order reference (${ORDER_REF})"
else
  fail "Extracted valid COD order reference" "got '${ORDER_REF:-}'"
fi

http_request GET "/boutique/${PRODUCT_ID}?ordered=1&ref=${ORDER_REF}"
assert_status "GET confirmation page after COD order returns 200" "200"
assert_body_contains "Confirmation banner displays order reference" "${ORDER_REF}"

# 8. Admin displays COD order, Telegram badge, WhatsApp confirmation link, and transitions status.
http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin lists COD shop order (200)" "200"
assert_body_contains "Admin shows COD order reference" "${ORDER_REF}"
assert_body_contains "Admin shows Amine Ben Ali" "Amine Ben Ali"
assert_body_contains "Admin shows 44 DT total (2 x 22 DT)" "44 DT"
assert_body_contains "Admin shows WhatsApp confirmation link" "https://wa.me/21622888999?text="

SHOP_ORDER_ID="$(
  awk -v ref="${ORDER_REF}" '
    index($0, ref) > 0 { found=1 }
    found && match($0, /\/admin\/shop\/orders\/[0-9a-f-]{36}\/status/) {
      s = substr($0, RSTART, RLENGTH)
      gsub(/^\/admin\/shop\/orders\//, "", s)
      gsub(/\/status$/, "", s)
      print s
      exit
    }
  ' "${RESP_BODY_FILE}"
)"
if [[ -n "${SHOP_ORDER_ID}" ]]; then
  pass "Extracted COD shop order UUID (${SHOP_ORDER_ID})"
else
  fail "Extracted COD shop order UUID" "no /admin/shop/orders/<uuid>/status found for ${ORDER_REF}"
fi

http_request POST "/admin/shop/orders/${SHOP_ORDER_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=confirmed"
assert_status "Shop order pending -> confirmed returns 303" "303"

http_request POST "/admin/shop/orders/${SHOP_ORDER_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=shipped"
assert_status "Shop order confirmed -> shipped returns 303" "303"

http_request POST "/admin/shop/orders/${SHOP_ORDER_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=delivered"
assert_status "Shop order shipped -> delivered returns 303" "303"

http_request POST "/admin/shop/orders/${SHOP_ORDER_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=confirmed"
assert_status "Shop order transition from terminal delivered rejected (409)" "409"

# 9. Toggle product visibility (hide -> 404 on /boutique/[id], re-activate -> 200).
http_request POST "/admin/shop/products/${PRODUCT_ID}/toggle" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "active=0"
assert_status "Hide shop product returns 303" "303"
assert_header_contains "Toggle redirects with notice=shop_product_toggled" "location" "/admin?notice=shop_product_toggled"

http_request GET "/boutique/${PRODUCT_ID}"
assert_status "Hidden shop product returns 404 publicly" "404"

http_request POST "/admin/shop/products/${PRODUCT_ID}/toggle" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "active=1"
assert_status "Re-activate shop product returns 303" "303"

http_request GET "/boutique/${PRODUCT_ID}"
assert_status "Re-activated shop product returns 200 publicly" "200"

# 10. Loyalty bridge from /mes-cartes to /boutique.
http_request GET "/mes-cartes"
assert_status "GET /mes-cartes returns 200" "200"
assert_body_contains "/mes-cartes displays discreet link to /boutique" 'href="/boutique"'

finish_suite "shop.test.sh"
