#!/usr/bin/env bash
# Runs the full HTTP & security invariant suite and exits non-zero on any failure.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=tests/lib.sh
source "${SCRIPT_DIR}/lib.sh"

load_test_env
check_target_url

SUITES=(
  "scan.test.sh"
  "redeem.test.sh"
  "dashboard.test.sh"
  "delete.test.sh"
  "admin.test.sh"
  "orders.test.sh"
  "onboarding.test.sh"
  "wallet-and-auth.test.sh"
  "shop.test.sh"
  "shop-packs.test.sh"
  "shop-delete-offers.test.sh"
)

FAILED_SUITES=0
PASSED_SUITES=0

printf '==============================================\n'
printf 'Running HTTP invariant suite against %s\n' "${TEST_BASE_URL}"
printf '==============================================\n'

for suite in "${SUITES[@]}"; do
  if bash "${SCRIPT_DIR}/${suite}"; then
    PASSED_SUITES=$((PASSED_SUITES + 1))
  else
    FAILED_SUITES=$((FAILED_SUITES + 1))
  fi
done

printf '\n==============================================\n'
printf 'Summary: %d/%d suites passed, %d failed\n' "${PASSED_SUITES}" "${#SUITES[@]}" "${FAILED_SUITES}"
printf '==============================================\n'

if [[ "${FAILED_SUITES}" -gt 0 ]]; then
  exit 1
fi
exit 0
