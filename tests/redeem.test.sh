#!/usr/bin/env bash
# HTTP invariants for /s/[token]/redeem: eligibility checked before PIN (no
# oracle), brute-force lockout after 5 wrong PINs (429 on 6th attempt), valid
# redemption (200), and CSRF protection (403).

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url
require_vars TEST_DAILY_PIN TEST_TOKEN_REDEEM_INELIGIBLE TEST_TOKEN_REDEEM_LOCK TEST_TOKEN_REDEEM_OK

printf '\n--- Suite: redeem.test.sh ---\n'

# Pick a wrong PIN guaranteed to differ from TEST_DAILY_PIN.
WRONG_PIN="000000"
if [[ "${TEST_DAILY_PIN}" == "000000" ]]; then
  WRONG_PIN="999999"
fi

# 1. Cross-site POST -> 403 CSRF.
http_request POST "/s/${TEST_TOKEN_REDEEM_OK}/redeem" \
  -H "Origin: https://evil.example" \
  -d "pin=${TEST_DAILY_PIN}"
assert_status "POST /s/[token]/redeem cross-site refused (CSRF)" "403"

# 2. Ineligible customer + wrong PIN -> 409 not_eligible (never 403 wrong_pin).
http_request POST "/s/${TEST_TOKEN_REDEEM_INELIGIBLE}/redeem" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${WRONG_PIN}"
assert_status "Ineligible customer + wrong PIN returns 409 (no PIN oracle)" "409"
assert_body_contains "Ineligible response explains threshold not reached" "Pas de récompense disponible"

# 3. Eligible customer #1: 5 wrong PINs (403 each) then 6th attempt locked (429),
#    matching redeem_reward() v_max_echecs = 5.
for attempt in 1 2 3 4 5; do
  http_request POST "/s/${TEST_TOKEN_REDEEM_LOCK}/redeem" \
    -H "Origin: ${TEST_BASE_URL}" \
    -d "pin=${WRONG_PIN}"
  assert_status "Eligible customer wrong PIN attempt ${attempt}/5 returns 403" "403"
done

http_request POST "/s/${TEST_TOKEN_REDEEM_LOCK}/redeem" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${WRONG_PIN}"
assert_status "Eligible customer locked after 5 wrong PINs (6th attempt -> 429)" "429"
assert_body_contains "Lockout message displayed (with HTML-escaped apostrophe)" "Trop d&#39;essais"

# 4. Eligible customer #2: valid daily PIN -> 200 and counter reset.
http_request POST "/s/${TEST_TOKEN_REDEEM_OK}/redeem" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${TEST_DAILY_PIN}"
assert_status "Eligible customer + valid daily PIN redeems reward" "200"
assert_body_contains "Redemption confirmation displayed" "récompense validée"

# 5. Replay immediately after redemption -> 409 not_eligible (counter was reset).
http_request POST "/s/${TEST_TOKEN_REDEEM_OK}/redeem" \
  -H "Origin: ${TEST_BASE_URL}" \
  -d "pin=${TEST_DAILY_PIN}"
assert_status "Replay after redemption refused with 409" "409"

finish_suite "redeem.test.sh"
