#!/usr/bin/env bash
# HTTP invariants for multi-image shop packs & Build-Your-Own-Pack configurator:
# 1. Multi-image shop packs (upload 2 PNGs, reject 1 bad file, ?img= proxy serves
#    exact image, set_cover updates cover, delete removes image, cannot delete last,
#    update_meta names an individual sheet & universe).
# 2. 3-step custom pack configurator (/boutique/pack-sur-mesure):
#    - strict CSP script-src 'self' (no unsafe-inline), external /shop/bundle-builder.js
#    - 3 tiers (Pack Découverte 5 / 18 DT, Pack Duo 10 / 29 DT, Pack Atelier 15 / 45 DT)
#    - universe filters (Velours, Café & Chill, Cozy, Éducatif) & zero unit prices on cards
#    - CSRF + honeypot guards, mismatch/overflow count rejection (400)
#    - valid Pack 5 (18 DT + 8 DT = 26 DT) and Pack 15 (45 DT + GRATUITE = 45 DT)
#    - admin bundle display + status lifecycle (pending -> confirmed -> shipped -> delivered -> 409).
# 3. Loyalty-to-shop compact editorial bridge on /mes-cartes.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_ADMIN_PASSWORD

printf '\n--- Suite: shop-packs.test.sh ---\n'

TMP_PNG_1="$(mktemp).png"
TMP_PNG_2="$(mktemp).png"
TMP_BAD="$(mktemp).txt"
TMP_IMG_1="$(mktemp).bin"
TMP_IMG_2="$(mktemp).bin"
TMP_COVER="$(mktemp).bin"

_packs_cleanup() {
  rm -f "${TMP_PNG_1}" "${TMP_PNG_2}" "${TMP_BAD}" "${TMP_IMG_1}" "${TMP_IMG_2}" "${TMP_COVER}"
  _lib_cleanup
}
trap _packs_cleanup EXIT

# Two distinct valid 1x1 PNGs (white vs red) so proxy bytes can be compared directly.
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG_1}"
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "${TMP_PNG_2}"
printf 'forged image bytes' > "${TMP_BAD}"

TMP_PNG_1_CURL="${TMP_PNG_1}"
TMP_PNG_2_CURL="${TMP_PNG_2}"
TMP_BAD_CURL="${TMP_BAD}"
if command -v cygpath >/dev/null 2>&1; then
  TMP_PNG_1_CURL="$(cygpath -w "${TMP_PNG_1}")"
  TMP_PNG_2_CURL="$(cygpath -w "${TMP_PNG_2}")"
  TMP_BAD_CURL="$(cygpath -w "${TMP_BAD}")"
fi

DUMMY_UUID="00000000-0000-4000-8000-000000000011"
DUMMY_IMG_UUID="00000000-0000-4000-8000-000000000012"

# 1. Auth & CSRF guards on admin pack/bundle routes.
http_request POST "/admin/shop/products/${DUMMY_UUID}/images" \
  -H "Origin: ${TEST_BASE_URL}" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png"
assert_status "POST /admin/shop/products/[id]/images without cookie returns 401" "401"

http_request POST "/admin/shop/products/${DUMMY_UUID}/images" \
  -H "Origin: https://evil.example" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png"
assert_status "POST /admin/shop/products/[id]/images cross-site refused (CSRF)" "403"

http_request POST "/admin/shop/products/${DUMMY_UUID}/images/${DUMMY_IMG_UUID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "action=set_cover"
assert_status "POST /admin/shop/products/[id]/images/[imgId] without cookie returns 401" "401"

http_request POST "/admin/shop/products/${DUMMY_UUID}/images/${DUMMY_IMG_UUID}" \
  -H "Origin: https://evil.example" \
  -d "action=delete"
assert_status "POST /admin/shop/products/[id]/images/[imgId] cross-site refused (CSRF)" "403"

http_request POST "/admin/shop/bundles/${DUMMY_UUID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "status=confirmed"
assert_status "POST /admin/shop/bundles/[id]/status without cookie returns 401" "401"

http_request POST "/admin/shop/bundles/${DUMMY_UUID}/status" \
  -H "Origin: https://evil.example" \
  -d "status=confirmed"
assert_status "POST /admin/shop/bundles/[id]/status cross-site refused (CSRF)" "403"

# 2. Admin login + multi-image pack upload (reject mixed bad PNG, accept 2 valid PNGs).
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for shop-packs suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Pack Faux Mix" \
  -F "category=pack" \
  -F "format=Pack" \
  -F "price_dt=25" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png" \
  -F "files=@${TMP_BAD_CURL};type=image/png"
assert_status "Multi-image upload rejected when 1 file is forged PNG (400)" "400"

http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Pack Multi Planches" \
  -F "category=velours" \
  -F "format=Pack" \
  -F "price_dt=20" \
  -F "description=Pack de 2 planches originales" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png" \
  -F "files=@${TMP_PNG_2_CURL};type=image/png"
assert_status "Multi-image pack upload with 2 valid PNGs returns 303" "303"
assert_header_contains "Multi-image upload redirects with shop_product_added" "location" "/admin?notice=shop_product_added"

# Upload a second active product for multi-sheet custom bundle testing.
http_request POST "/admin/shop/products" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "title=Chat Barista" \
  -F "category=cafe_chill" \
  -F "format=A4" \
  -F "price_dt=10" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png"
assert_status "Second active shop product upload returns 303" "303"

# Extract PACK_ID, IMG_1_ID, and IMG_2_ID from /admin.
http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin lists multi-image pack (200)" "200"
assert_body_contains "Admin displays Pack Multi Planches" "Pack Multi Planches"
assert_body_contains "Admin displays 2 img count on pack" "2 img"

PACK_ID="$(
  awk '
    /Pack Multi Planches/ { found=1 }
    found && match($0, /\/boutique\/[0-9a-f-]{36}/) {
      s = substr($0, RSTART, RLENGTH)
      sub(/^\/boutique\//, "", s)
      print s
      exit
    }
  ' "${RESP_BODY_FILE}"
)"
if [[ -n "${PACK_ID}" ]]; then
  pass "Extracted pack UUID (${PACK_ID})"
else
  fail "Extracted pack UUID" "pack UUID not found in /admin"
fi

PACK_IMGS="$(grep -Eo "/boutique/images/${PACK_ID}\?img=[0-9a-fA-F-]{36}" "${RESP_BODY_FILE}" | sed -E 's/^.*\?img=//' | awk '!seen[$0]++')"
IMG_1_ID="$(printf '%s\n' "${PACK_IMGS}" | sed -n '1p')"
IMG_2_ID="$(printf '%s\n' "${PACK_IMGS}" | sed -n '2p')"
if [[ -n "${IMG_1_ID}" && -n "${IMG_2_ID}" && "${IMG_1_ID}" != "${IMG_2_ID}" ]]; then
  pass "Extracted 2 distinct gallery image UUIDs"
else
  fail "Extracted 2 distinct gallery image UUIDs" "img1='${IMG_1_ID:-}' img2='${IMG_2_ID:-}'"
fi

# 3. Proxy ?img=... serves exact distinct PNG bytes; gallery view renders both thumbnails.
http_request GET "/boutique/images/${PACK_ID}?img=${IMG_1_ID}"
assert_status "GET /boutique/images/[pack]?img=[img1] returns 200" "200"
assert_header_contains "Proxy img1 returns image/png" "content-type" "image/png"
cp "${RESP_BODY_FILE}" "${TMP_IMG_1}"

http_request GET "/boutique/images/${PACK_ID}?img=${IMG_2_ID}"
assert_status "GET /boutique/images/[pack]?img=[img2] returns 200" "200"
assert_header_contains "Proxy img2 returns image/png" "content-type" "image/png"
cp "${RESP_BODY_FILE}" "${TMP_IMG_2}"

if cmp -s "${TMP_PNG_1}" "${TMP_IMG_1}" && cmp -s "${TMP_PNG_2}" "${TMP_IMG_2}" && ! cmp -s "${TMP_IMG_1}" "${TMP_IMG_2}"; then
  pass "Proxy ?img=... returns exact distinct PNG bytes per gallery image"
else
  fail "Proxy ?img=... returns exact distinct PNG bytes per gallery image" "byte comparison mismatch"
fi

http_request GET "/boutique/${PACK_ID}?img=${IMG_2_ID}"
assert_status "GET /boutique/[pack]?img=[img2] returns 200" "200"
assert_body_contains "Product gallery renders thumbnail 1 link" "?img=${IMG_1_ID}"
assert_body_contains "Product gallery renders thumbnail 2 link" "?img=${IMG_2_ID}"

# 4. set_cover promotes img2, update_meta names img2, delete removes img1, cannot delete last.
http_request POST "/admin/shop/products/${PACK_ID}/images/${IMG_2_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "action=set_cover"
assert_status "POST set_cover on img2 returns 303" "303"
assert_header_contains "set_cover redirects with shop_image_updated" "location" "/admin?notice=shop_image_updated"

http_request POST "/admin/shop/products/${PACK_ID}/images/${IMG_2_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  --data-urlencode "action=update_meta" \
  --data-urlencode "title=Porte Sidi Bou" \
  -d "universe=velours"
assert_status "POST update_meta names individual sheet Porte Sidi Bou (303)" "303"

http_request GET "/boutique/images/${PACK_ID}"
assert_status "Default cover proxy returns 200 after set_cover" "200"
cp "${RESP_BODY_FILE}" "${TMP_COVER}"
if cmp -s "${TMP_PNG_2}" "${TMP_COVER}"; then
  pass "Default cover image now serves promoted img2 bytes"
else
  fail "Default cover image now serves promoted img2 bytes" "cover bytes did not match img2"
fi

http_request POST "/admin/shop/products/${PACK_ID}/images/${IMG_1_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "action=delete"
assert_status "POST delete on img1 returns 303" "303"

http_request GET "/boutique/images/${PACK_ID}?img=${IMG_1_ID}"
assert_status "Deleted gallery image returns 404" "404"

http_request POST "/admin/shop/products/${PACK_ID}/images/${IMG_2_ID}" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "action=delete"
assert_status "Deleting last remaining product image refused (409)" "409"

http_request POST "/admin/shop/products/${PACK_ID}/images" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -F "files=@${TMP_PNG_1_CURL};type=image/png"
assert_status "Adding extra image to existing pack returns 303" "303"
assert_header_contains "Add images redirects with shop_images_added" "location" "/admin?notice=shop_images_added"

# 5. Build-Your-Own-Pack configurator GET/POST /boutique/pack-sur-mesure.
fetch_bundle_csrf() {
  http_request GET "/boutique/pack-sur-mesure"
  BUNDLE_CSRF_COOKIE="$(extract_cookie "athar_shop_csrf")"
  BUNDLE_CSRF_TOKEN="$(grep -Eo 'name="csrf_token" value="[^"]+"' "${RESP_BODY_FILE}" | head -n 1 | sed -E 's/^name="csrf_token" value="([^"]+)"$/\1/')"
}

fetch_bundle_csrf
assert_status "GET /boutique/pack-sur-mesure returns 200" "200"
assert_header_contains "Custom bundle page sets strict CSP script-src 'self'" "content-security-policy" "script-src 'self'"
assert_header_contains "Custom bundle page sets X-Frame-Options: DENY" "x-frame-options" "DENY"
assert_body_contains "Custom bundle page loads external bundle-builder.js" 'src="/shop/bundle-builder.js"'
assert_body_contains "Custom bundle renders Pack Découverte (5 feuilles — 24 DT)" "24 DT"
assert_body_contains "Custom bundle renders Pack Duo (10 feuilles — 36 DT)" "36 DT"
assert_body_contains "Custom bundle renders Pack Atelier (15 feuilles — 49 DT)" "49 DT"
assert_body_contains "Custom bundle displays short single-line shipping banner" "Livraison gratuite dès 2 packs ou Pack 15"
assert_body_contains "Custom bundle renders static A4 160g chip" "Format A4 · Papier épais 160g"
assert_body_contains "Custom bundle renders hidden format=A4 input" '<input type="hidden" name="format" value="A4">'
assert_body_not_contains "Custom bundle omits A5 format option" '<option value="A5">'
assert_body_not_contains "Custom bundle omits format select dropdown" 'id="bundle_format"'
assert_body_contains "Custom bundle renders mobile sticky bar with id" 'id="mobile-sticky-bar"'
assert_body_contains "Custom bundle displays Instagram DM button" "Commander sur Instagram"
EXPECTED_IG_HANDLE="${SHOP_IG_HANDLE:-${NEXT_PUBLIC_IG_HANDLE:-${SHOP_INSTAGRAM_HANDLE:-athar.studio.tn}}}"
EXPECTED_IG_HANDLE="${EXPECTED_IG_HANDLE#@}"
assert_body_contains "Custom bundle links to ig.me/m/${EXPECTED_IG_HANDLE}" "href=\"https://ig.me/m/${EXPECTED_IG_HANDLE}\""
assert_body_contains "Custom bundle renders copy recap button" "Copier le récapitulatif"
assert_body_contains "Custom bundle pre-renders structured Instagram DM preview" 'id="ig-dm-preview-text"'
assert_body_contains "Custom bundle DM preview mentions Athar (A4 · 160g)" "Athar (A4 · 160g)"
assert_body_contains "Custom bundle renders copy toast container" 'id="dm-copy-toast"'
assert_body_not_contains "Custom bundle removes WhatsApp storefront DM button" "Composer ce pack sur WhatsApp"
assert_body_not_contains "Custom bundle hides +8 DT shipping copy on tier cards" "+ 8 DT livraison"
assert_body_contains "Custom bundle renders universe filter Velours" "Velours"
assert_body_contains "Custom bundle renders universe filter Café & Chill" "Café &amp; Chill"
assert_body_not_contains "Custom bundle hides empty universe filter Éducatif" 'data-universe="educatif"'
assert_body_contains "Custom bundle renders 12-pencils order bump checkbox" 'name="include_pencils"'
assert_body_contains "Custom bundle uses non-breaking space in (+6 DT) label" '(+6&nbsp;DT)'
assert_body_contains "Custom bundle hides pencils recap row by default" 'id="summary-pencils-row" class="recap-row is-hidden" hidden'
assert_body_contains "Custom bundle displays Livraison gratuite badge on Pack Atelier" "Livraison gratuite"
assert_body_not_contains "Custom bundle uses gratuite instead of offerte for shipping" "livraison offerte"
assert_body_not_contains "Custom bundle avoids capitalized Livraison offerte" "Livraison offerte"
assert_body_contains "Custom bundle renders disabled mobile CTA initially" 'id="mobile-bar-btn" type="button" class="mobile-bar-btn" disabled'
assert_body_contains "Custom bundle displays individual sheet title Porte Sidi Bou" "Porte Sidi Bou"
assert_body_contains "Custom bundle renders sheet input for Porte Sidi Bou" "name=\"sheet_${IMG_2_ID}\""

SECOND_SHEET_ID="$(grep -Eo 'name="sheet_[0-9a-fA-F-]{36}"' "${RESP_BODY_FILE}" | sed -E 's/^name="sheet_([^"]+)"$/\1/' | grep -v "^${IMG_2_ID}$" | head -n 1)"
if [[ -n "${SECOND_SHEET_ID}" ]]; then
  pass "Extracted second individual sheet UUID (${SECOND_SHEET_ID})"
else
  fail "Extracted second individual sheet UUID" "no second sheet_<uuid> input found"
fi

# 5a. CSRF & honeypot guards on POST /boutique/pack-sur-mesure.
http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: https://evil.example" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  -d "csrf_token=${BUNDLE_CSRF_TOKEN}&website=&bundle_format=A4&pack_size=5&sheet_${IMG_2_ID}=5&customer_name=Test&customer_phone=22444555&governorate=Tunis&address=10+Rue+Test"
assert_status "POST /boutique/pack-sur-mesure cross-site refused (403)" "403"

http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  -d "csrf_token=&website=&bundle_format=A4&pack_size=5&sheet_${IMG_2_ID}=5&customer_name=Test&customer_phone=22444555&governorate=Tunis&address=10+Rue+Test"
assert_status "POST /boutique/pack-sur-mesure missing CSRF refused (403)" "403"

http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  -d "csrf_token=${BUNDLE_CSRF_TOKEN}&website=https://spam.example&bundle_format=A4&pack_size=5&sheet_${IMG_2_ID}=5&customer_name=Test&customer_phone=22444555&governorate=Tunis&address=10+Rue+Test"
assert_status "POST /boutique/pack-sur-mesure non-empty honeypot refused (403)" "403"

# 5b. Reject incomplete tier (3 sheets for Pack 5), overflow (16 sheets for Pack 15), and retired format A5.
http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  -d "csrf_token=${BUNDLE_CSRF_TOKEN}&website=&format=A4&pack_size=5&sheet_${IMG_2_ID}=3&customer_name=Sami+Tunis&customer_phone=22444555&governorate=Tunis&address=10+Rue+Test"
assert_status "Incomplete Pack 5 (3/5 sheets) rejected (400)" "400"

fetch_bundle_csrf
http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  -d "csrf_token=${BUNDLE_CSRF_TOKEN}&website=&format=A4&pack_size=15&sheet_${IMG_2_ID}=10&sheet_${SECOND_SHEET_ID}=6&customer_name=Sami+Tunis&customer_phone=22444555&governorate=Tunis&address=10+Rue+Test"
assert_status "Overflow Pack 15 (16/15 sheets) rejected (400)" "400"

fetch_bundle_csrf
http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  -d "csrf_token=${BUNDLE_CSRF_TOKEN}&website=&format=A5&pack_size=5&sheet_${IMG_2_ID}=5&customer_name=Sami+Tunis&customer_phone=22444555&governorate=Tunis&address=10+Rue+Test"
assert_status "Retired format A5 on custom bundle rejected (400)" "400"

# 5c. Valid Pack Découverte (5 sheets -> 24 DT + 6 DT crayons + 8 DT shipping = 38 DT).
fetch_bundle_csrf
http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  --data-urlencode "csrf_token=${BUNDLE_CSRF_TOKEN}" \
  -d "website=&format=A4&pack_size=5&include_pencils=1&sheet_${IMG_2_ID}=3&sheet_${SECOND_SHEET_ID}=2" \
  --data-urlencode "customer_name=Salma Ben Salah" \
  --data-urlencode "customer_phone=22 666 777" \
  --data-urlencode "governorate=Sousse" \
  --data-urlencode "address=25 Boulevard Corniche" \
  --data-urlencode "notes=Livraison apres 14h"
assert_status "Valid Pack 5 + pencils custom bundle order returns 303" "303"
assert_header_contains "Pack 5 redirects to ?ordered=1&ref=ATH-" "location" "?ordered=1&ref=ATH-"

BUNDLE_REF="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^.*\?ordered=1&ref=(ATH-[A-Z0-9]{6})$|\1|'
)"
if [[ "${BUNDLE_REF}" =~ ^ATH-[A-Z0-9]{6}$ ]]; then
  pass "Extracted valid Pack 5 reference (${BUNDLE_REF})"
else
  fail "Extracted valid Pack 5 reference" "got '${BUNDLE_REF:-}'"
fi

http_request GET "/boutique/pack-sur-mesure?ordered=1&ref=${BUNDLE_REF}"
assert_status "Pack 5 confirmation page returns 200" "200"
assert_body_contains "Pack 5 confirmation shows reference" "${BUNDLE_REF}"
assert_body_contains "Pack 5 confirmation shows 24 DT subtotal" "24 DT"
assert_body_contains "Pack 5 confirmation shows +6 DT pencils bump" "+6 DT"
assert_body_contains "Pack 5 confirmation shows 8 DT shipping" "8 DT"
assert_body_contains "Pack 5 confirmation shows 38 DT total" "38 DT"

# 5d. Valid Pack Atelier (15 sheets -> 49 DT + GRATUITE shipping = 49 DT).
fetch_bundle_csrf
http_request POST "/boutique/pack-sur-mesure" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_shop_csrf=${BUNDLE_CSRF_COOKIE}" \
  --data-urlencode "csrf_token=${BUNDLE_CSRF_TOKEN}" \
  -d "website=&format=A4&pack_size=15&sheet_${IMG_2_ID}=8&sheet_${SECOND_SHEET_ID}=7" \
  --data-urlencode "customer_name=Karim Gharbi" \
  --data-urlencode "customer_phone=22 777 888" \
  --data-urlencode "governorate=Tunis" \
  --data-urlencode "address=12 Rue du Lac"
assert_status "Valid Pack 15 custom bundle order returns 303" "303"

BUNDLE_15_REF="$(
  awk 'BEGIN{IGNORECASE=1} /^location:/ { sub(/\r$/, ""); print $2; exit }' "${RESP_HEADERS_FILE}" \
    | sed -E 's|^.*\?ordered=1&ref=(ATH-[A-Z0-9]{6})$|\1|'
)"
http_request GET "/boutique/pack-sur-mesure?ordered=1&ref=${BUNDLE_15_REF}"
assert_status "Pack 15 confirmation page returns 200" "200"
assert_body_contains "Pack 15 confirmation shows GRATUITE shipping" "GRATUITE"
assert_body_contains "Pack 15 confirmation shows 49 DT total" "49 DT"

# 6. Admin displays custom bundle with tier, pencils badge & WhatsApp link; transitions status.
http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin displays custom bundle section (200)" "200"
assert_body_contains "Admin renders Packs sur mesure (COD) heading" "Packs sur mesure (COD)"
assert_body_contains "Admin displays Pack 5 reference" "${BUNDLE_REF}"
assert_body_contains "Admin displays 38 DT total for Pack 5 + pencils" "38 DT"
assert_body_contains "Admin displays 12-pencils badge on Pack 5" "Boîte de 12 crayons (+6 DT)"
assert_body_contains "Admin displays 49 DT total for Pack 15" "49 DT"
assert_body_contains "Admin displays WhatsApp confirm link for bundle" "https://wa.me/21622666777?text="

BUNDLE_ID="$(
  awk -v ref="${BUNDLE_REF}" '
    index($0, ref) > 0 { found=1 }
    found && match($0, /\/admin\/shop\/bundles\/[0-9a-f-]{36}\/status/) {
      s = substr($0, RSTART, RLENGTH)
      gsub(/^\/admin\/shop\/bundles\//, "", s)
      gsub(/\/status$/, "", s)
      print s
      exit
    }
  ' "${RESP_BODY_FILE}"
)"
if [[ -n "${BUNDLE_ID}" ]]; then
  pass "Extracted custom bundle UUID (${BUNDLE_ID})"
else
  fail "Extracted custom bundle UUID" "no /admin/shop/bundles/<uuid>/status found for ${BUNDLE_REF}"
fi

http_request POST "/admin/shop/bundles/${BUNDLE_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=confirmed"
assert_status "Custom bundle pending -> confirmed returns 303" "303"

http_request POST "/admin/shop/bundles/${BUNDLE_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=shipped"
assert_status "Custom bundle confirmed -> shipped returns 303" "303"

http_request POST "/admin/shop/bundles/${BUNDLE_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=delivered"
assert_status "Custom bundle shipped -> delivered returns 303" "303"

http_request POST "/admin/shop/bundles/${BUNDLE_ID}/status" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}" \
  -d "status=confirmed"
assert_status "Custom bundle transition from terminal delivered refused (409)" "409"

# 7. Loyalty editorial bridge on /mes-cartes points to /boutique and /boutique/pack-sur-mesure.
http_request GET "/mes-cartes"
assert_status "GET /mes-cartes returns 200" "200"
assert_body_contains "/mes-cartes shows editorial card heading" "Emporter ces planches chez soi"
assert_body_contains "/mes-cartes links to /boutique" 'href="/boutique"'
assert_body_contains "/mes-cartes links to /boutique/pack-sur-mesure" 'href="/boutique/pack-sur-mesure"'

finish_suite "shop-packs.test.sh"
