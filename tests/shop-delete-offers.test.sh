#!/usr/bin/env bash
# HTTP invariants for Tranche 12:
# 1. Pack creation with promo_label and compare_at_price (displayed on /boutique and /admin).
# 2. Server-side COD shipping & Trio pack offer:
#    - 1 pack (20 DT)  -> shipping 8 DT, total 28 DT
#    - 2 packs (40 DT) -> shipping GRATUITE (2+ packs rule), total 40 DT
#    - 3 packs (60 DT) -> -10% discount (-6 DT) + shipping GRATUITE, total 54 DT
# 3. Permanent admin deletion of product/pack:
#    - /boutique/[id] -> 404, /boutique/images/[id] -> 404
#    - Past COD orders remain intact in /admin with preserved product_title_snapshot.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_ADMIN_PASSWORD

printf '\n--- Suite: shop-delete-offers.test.sh ---\n'

TMP_PNG_1="$(mktemp).png"
TMP_PNG_2="$(mktemp).png"
_offers_cleanup() {
  rm -f "${TMP_PNG_1}" "${TMP_PNG_2}"
  _lib_cleanup
}
trap _offers_cleanup EXIT

printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG_1}"
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG_2}"

TMP_PNG_1_CURL="${TMP_PNG_1}"
TMP_PNG_2_CURL="${TMP_PNG_2}"
if command -v cygpath >/dev/null 2>&1; then
  TMP_PNG_1_CURL="$(cygpath -w "${TMP_PNG_1}")"
  TMP_PNG_2_CURL="$(cygpath -w "${TMP_PNG_2}")"
fi

DUMMY_UUID="00000000-0000-4000-8000-000000000012"

# 1. Auth & CSRF guards on POST /admin/shop/products/[id]/delete.
http_request POST "/admin/shop/products/${DUMMY_UUID}/delete" \
  -H "Origin: ${TEST_BASE_URL}"
assert_status "POST /admin/shop/products/[id]/delete without cookie returns 401" "401"

http_request POST "/admin/shop/products/${DUMMY_UUID}/delete" \
  -H "Origin: https://evil.example"
assert_status "POST /admin/shop/products/[id]/delete cross-site refused (CSRF)" "403"

# 2. Admin login + create Pack with promo_label & compare_at_price (20 DT vs 26 DT).
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for shop-delete-offers suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

# Invalid compare_at_price <= price rejected (400).
http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Pack Prix Barre Invalide" \
  -F "category=pack" \
  -F "format=Pack" \
  -F "price_dt=20" \
  -F "compare_at_price_dt=18" \
  -F "promo_label=Offre Duo" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png"
assert_status "Compare-at price <= sale price rejected (400)" "400"

http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Pack Offre Velours" \
  -F "category=pack" \
  -F "format=Pack" \
  -F "price_dt=20" \
  -F "compare_at_price_dt=26" \
  -F "promo_label=Offre Duo" \
  -F "description=Pack edition speciale" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png" \
  -F "files=@${TMP_PNG_2_CURL};type=image/png"
assert_status "Create Pack with promo_label and compare_at_price returns 303" "303"
assert_header_contains "Pack creation redirects with shop_product_added" "location" "/admin?notice=shop_product_added"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin lists Pack Offre Velours (200)" "200"
assert_body_contains "Admin shows promo label Offre Duo" "Offre Duo"
assert_body_contains "Admin shows struck-through price 26 DT" "26 DT"
assert_body_contains "Admin renders delete confirmation details" "Confirmer la suppression définitive"

OFFER_PACK_ID="$(
  awk '
    /Pack Offre Velours/ { found=1 }
    found && match($0, /\/boutique\/[0-9a-f-]{36}/) {
      s = substr($0, RSTART, RLENGTH)
      sub(/^\/boutique\//, "", s)
      print s
      exit
    }
  ' "${RESP_BODY_FILE}"
)"
if [[ -n "${OFFER_PACK_ID}" ]]; then
  pass "Extracted offer pack UUID (${OFFER_PACK_ID})"
else
  fail "Extracted offer pack UUID" "Pack Offre Velours UUID not found in /admin"
fi

# 3. Public /boutique benefit banner, dynamic category filters, promo badge & compare-at price.
http_request GET "/boutique"
assert_status "GET /boutique returns 200" "200"
assert_body_contains "/boutique displays benefit shipping banner" "Livraison gratuite dès 2 packs ou Pack 15"
assert_body_not_contains "/boutique uses gratuite instead of offerte" "Livraison offerte"
assert_body_not_contains "/boutique promo card uses gratuite instead of offerte" "livraison offerte"
assert_body_not_contains "/boutique hides 8 DT friction copy from marketing banner" "Livraison 8 DT"
assert_body_not_contains "/boutique hides empty category filter autre" 'href="/boutique?cat=autre"'
assert_body_contains "/boutique displays Offre Duo badge" "Offre Duo"
assert_body_contains "/boutique displays compare-at price 26 DT" "26 DT"

fetch_pack_csrf() {
  http_request GET "/boutique/${OFFER_PACK_ID}"
  PACK_CSRF_COOKIE="$(extract_cookie "athar_shop_csrf")"
  PACK_CSRF_TOKEN="$(grep -Eo 'name="csrf_token" value="[^"]+"' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/^name="csrf_token" value="([^"]+)"$/\1/')"
}

fetch_pack_csrf
assert_status "GET /boutique/[offerPack] returns 200" "200"
assert_body_contains "Product detail shows Pack tier table" "3+ packs"
assert_body_contains "Product detail shows Livraison gratuite in pack tier table" "Livraison gratuite"
assert_body_contains "Product detail hides pencils row by default when unchecked" 'id="prod-pencils-row" class="recap-row is-hidden" hidden'
assert_body_contains "Product detail uses non-breaking space in (+6 DT) label" "(+6&nbsp;DT)"
assert_body_contains "Product detail shows Instagram DM button" "Commander sur Instagram"
EXPECTED_IG_HANDLE="${SHOP_IG_HANDLE:-${NEXT_PUBLIC_IG_HANDLE:-${SHOP_INSTAGRAM_HANDLE:-athar.studio.tn}}}"
EXPECTED_IG_HANDLE="${EXPECTED_IG_HANDLE#@}"
assert_body_contains "Product detail links to ig.me/m/${EXPECTED_IG_HANDLE}" "href=\"https://ig.me/m/${EXPECTED_IG_HANDLE}\""
assert_body_contains "Product detail DM preview identifies Velours edition" "Édition : Velours"
assert_body_not_contains "Product detail removes WhatsApp storefront DM button" "Commander sur WhatsApp"
assert_body_contains "Product detail shows Offre Duo badge" "Offre Duo"
assert_body_contains "Product detail shows compare-at price 26 DT" "26 DT"

extract_ref() {
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^.*\?ordered=1&ref=(ATH-[A-Z0-9]{6})$|\1|'
}

# 4a. Order 1 pack (20 DT) + 12-pencils bump (+6 DT) -> shipping STILL 8 DT (pencils never unlock free shipping), total 34 DT.
http_request POST "/boutique/${OFFER_PACK_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${PACK_CSRF_COOKIE}" \
  --data-urlencode "csrf_token=${PACK_CSRF_TOKEN}" \
  -d "website=&quantity=1&include_pencils=1" \
  --data-urlencode "customer_name=Client Un Pack" \
  --data-urlencode "customer_phone=22 111 001" \
  --data-urlencode "governorate=Tunis" \
  --data-urlencode "address=10 Rue de la Liberte"
assert_status "Order 1 pack + pencils returns 303" "303"
REF_1="$(extract_ref)"

http_request GET "/boutique/${OFFER_PACK_ID}?ordered=1&ref=${REF_1}"
assert_status "Confirmation page for 1 pack + pencils returns 200" "200"
assert_body_contains "1-pack confirmation shows Sous-total 20 DT" "20 DT"
assert_body_contains "1-pack confirmation shows +6 DT pencils bump" "+6 DT"
assert_body_contains "1-pack confirmation shows shipping 8 DT" "8 DT"
assert_body_contains "1-pack confirmation shows total 34 DT" "34 DT"

# 4b. Order 2 packs (40 DT < 42 DT, yet 2+ packs -> shipping GRATUITE, total 40 DT).
fetch_pack_csrf
http_request POST "/boutique/${OFFER_PACK_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${PACK_CSRF_COOKIE}" \
  --data-urlencode "csrf_token=${PACK_CSRF_TOKEN}" \
  -d "website=&quantity=2" \
  --data-urlencode "customer_name=Client Deux Packs" \
  --data-urlencode "customer_phone=22 111 002" \
  --data-urlencode "governorate=Ariana" \
  --data-urlencode "address=20 Avenue Carthage"
assert_status "Order 2 packs returns 303" "303"
REF_2="$(extract_ref)"

http_request GET "/boutique/${OFFER_PACK_ID}?ordered=1&ref=${REF_2}"
assert_status "Confirmation page for 2 packs returns 200" "200"
assert_body_contains "2-pack confirmation shows free shipping GRATUITE" "GRATUITE"
assert_body_contains "2-pack confirmation shows total 40 DT" "40 DT"

# 4c. Order 3 packs (60 DT -> -10% = -6 DT + shipping GRATUITE -> total 54 DT).
fetch_pack_csrf
http_request POST "/boutique/${OFFER_PACK_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${PACK_CSRF_COOKIE}" \
  --data-urlencode "csrf_token=${PACK_CSRF_TOKEN}" \
  -d "website=&quantity=3" \
  --data-urlencode "customer_name=Client Trois Packs" \
  --data-urlencode "customer_phone=22 111 003" \
  --data-urlencode "governorate=Sfax" \
  --data-urlencode "address=30 Route Gremda"
assert_status "Order 3 packs returns 303" "303"
REF_3="$(extract_ref)"

http_request GET "/boutique/${OFFER_PACK_ID}?ordered=1&ref=${REF_3}"
assert_status "Confirmation page for 3 packs returns 200" "200"
assert_body_contains "3-pack confirmation shows subtotal 60 DT" "60 DT"
assert_body_contains "3-pack confirmation shows -10% discount -6 DT" "-6 DT"
assert_body_contains "3-pack confirmation shows free shipping GRATUITE" "GRATUITE"
assert_body_contains "3-pack confirmation shows total 54 DT" "54 DT"

# 5. Permanent admin deletion of the pack -> 404 publicly, past orders preserved in /admin.
http_request POST "/admin/shop/products/${OFFER_PACK_ID}/delete" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/shop/products/[id]/delete returns 303" "303"
assert_header_contains "Delete redirects with notice=shop_product_deleted" "location" "/admin?notice=shop_product_deleted"

http_request GET "/boutique/${OFFER_PACK_ID}"
assert_status "Deleted pack product page returns 404" "404"

http_request GET "/boutique/images/${OFFER_PACK_ID}"
assert_status "Deleted pack image proxy returns 404" "404"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin after pack deletion returns 200" "200"
assert_body_contains "Historical 1-pack order preserved in /admin" "${REF_1}"
assert_body_contains "Historical 2-pack order preserved in /admin" "${REF_2}"
assert_body_contains "Historical 3-pack order preserved in /admin" "${REF_3}"
assert_body_contains "Historical order snapshot title preserved in /admin" "Pack Offre Velours"
assert_body_contains "Admin displays 34 DT total for 1-pack + pencils order" "Total COD : 34 DT"
assert_body_contains "Admin displays 12-pencils badge on standard shop order" "Boîte de 12 crayons (+6 DT)"
assert_body_contains "Admin displays 40 DT total for 2-pack order" "Total COD : 40 DT"
assert_body_contains "Admin displays 54 DT total for 3-pack order" "Total COD : 54 DT"

finish_suite "shop-delete-offers.test.sh"
