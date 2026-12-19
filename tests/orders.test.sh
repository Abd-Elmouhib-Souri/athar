#!/usr/bin/env bash
# HTTP invariants for Tranche 6 (pack orders): Tunisian WhatsApp phone
# validation, wa.me URL rendering, DB-first order creation with immutable
# snapshot, anti-duplicate (60s) and max-2-pending guards, Telegram retry,
# admin status transitions, CSRF 403, and auth 401.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_CAFE_ID TEST_OWNER_PIN TEST_ADMIN_PASSWORD TEST_ORDER_ID_UNNOTIFIED TEST_ORDER_ID_LIFECYCLE

printf '\n--- Suite: orders.test.sh ---\n'

# 1. Auth & CSRF guards on owner and admin order endpoints.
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

# 2. Owner login and Tunisian WhatsApp phone validation in settings.
http_request POST "/dashboard/${TEST_CAFE_ID}/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${TEST_OWNER_PIN}"
assert_status "Owner login for orders suite returns 303" "303"
OWNER_COOKIE="$(extract_cookie "athar_owner")"

http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "nom=Cafe+Pilote&recompense_label=1+Espresso+offert&seuil_tampons=5&telephone=12345"
assert_status "Invalid WhatsApp phone in settings rejected with 400" "400"

http_request POST "/dashboard/${TEST_CAFE_ID}/settings" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  --data-urlencode "nom=Café Pilote" \
  --data-urlencode "recompense_label=1 Espresso offert" \
  -d "seuil_tampons=5" \
  --data-urlencode "telephone=+216 22 444 555"
assert_status "Valid Tunisian WhatsApp phone saved via settings (303)" "303"

# 3. Order creation (order #1), anti-duplicate (<60s), order #2, and max-2-pending cap.
http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "pack_theme=cafe_chill&pack_format=A4&quantity=100" \
  --data-urlencode "notes=Impression_urgent *cafe* [test]"
assert_status "Create pack order #1 returns 303" "303"
assert_header_contains "Order #1 redirects with order=ok" "location" "?order=ok"

http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "pack_theme=cafe_chill&pack_format=A4&quantity=100"
assert_status "Duplicate order within 60s redirects with duplicate_recent" "303"
assert_header_contains "Anti-duplicate triggers duplicate_recent" "location" "?order=duplicate_recent"

http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "pack_theme=mandala&pack_format=A5&quantity=50"
assert_status "Create pack order #2 (distinct theme) returns 303" "303"
assert_header_contains "Order #2 redirects with order=ok" "location" "?order=ok"

http_request POST "/dashboard/${TEST_CAFE_ID}/orders" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}" \
  -d "pack_theme=enfants&pack_format=A3&quantity=250"
assert_status "Third pending order blocked by anti-spam cap (303)" "303"
assert_header_contains "Anti-spam triggers too_many_pending" "location" "?order=too_many_pending"

# Verify owner dashboard shows the newly created order history.
http_request GET "/dashboard/${TEST_CAFE_ID}" \
  -H "Cookie: athar_owner=${OWNER_COOKIE}"
assert_status "Owner dashboard renders pack orders section (200)" "200"
assert_body_contains "Owner dashboard displays Café Chill order" "100 dessins · Café Chill · A4"
assert_body_contains "Owner dashboard displays pending badge" "En attente"

# 4. Admin login, wa.me link rendering, Telegram retry, and status transitions.
http_request POST "/admin/login" \
  -H "Origin: ${TEST_BASE_URL}" \
  --data-urlencode "password=${TEST_ADMIN_PASSWORD}"
assert_status "Admin login for orders suite returns 303" "303"
ADMIN_COOKIE_VAL="$(extract_cookie "athar_admin")"

http_request GET "/admin" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "GET /admin renders pack orders panel (200)" "200"
assert_body_contains "Admin renders Commandes de paquets heading" "Commandes de paquets"
assert_body_contains "Admin renders safe https://wa.me/21622444555 link" 'href="https://wa.me/21622444555?text='
assert_body_contains "Admin renders ready-to-copy --order-id CLI command" "python qr/generate_batch.py --order-id "
assert_body_contains "Admin displays Telegram delivered badge" "Alerte envoyée"
assert_body_contains "Admin displays Telegram failed badge for unnotified order" "Alerte non envoyée"
assert_body_contains "Admin displays retry Telegram alert button" "Renvoyer l'alerte"

# Retry Telegram alert on previously failed order.
http_request POST "/admin/orders/${TEST_ORDER_ID_UNNOTIFIED}/notify" \
  -H "Origin: ${TEST_BASE_URL}" \
  -H "Cookie: athar_admin=${ADMIN_COOKIE_VAL}"
assert_status "POST /admin/orders/[id]/notify retries Telegram alert (303)" "303"
assert_header_contains "Retry Telegram alert succeeds" "location" "/admin?notice=order_notified"

# Lifecycle transitions: pending -> in_progress -> ready -> delivered -> 409 on terminal.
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
