#!/usr/bin/env bash
# Shared HTTP test helpers, environment loader, and anti-production guard.
# Compatible with Git Bash (Windows), macOS, and Linux.

set -uo pipefail

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PASS_COUNT=0
FAIL_COUNT=0
HTTP_STATUS=""
RESP_HEADERS_FILE=""
RESP_BODY_FILE=""
CURL_NOPROXY_ARGS=()

_lib_cleanup() {
  [[ -n "${RESP_HEADERS_FILE}" ]] && rm -f "${RESP_HEADERS_FILE}"
  [[ -n "${RESP_BODY_FILE}" ]] && rm -f "${RESP_BODY_FILE}"
}
trap _lib_cleanup EXIT

# Load tests/.env.test without overriding variables already exported by caller.
load_test_env() {
  local env_file="${TESTS_DIR}/.env.test"
  if [[ ! -f "${env_file}" ]]; then
    return 0
  fi

  local line key val
  while IFS= read -r line || [[ -n "${line}" ]]; do
    line="${line%$'\r'}"
    [[ -z "${line}" || "${line}" =~ ^[[:space:]]*# ]] && continue
    [[ "${line}" != *"="* ]] && continue
    key="${line%%=*}"
    val="${line#*=}"
    # Trim leading/trailing whitespace on key.
    key="${key#"${key%%[![:space:]]*}"}"
    key="${key%"${key##*[![:space:]]}"}"
    [[ ! "${key}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && continue
    # Strip matching surrounding quotes on value.
    if [[ "${val}" =~ ^\"(.*)\"$ ]]; then
      val="${BASH_REMATCH[1]}"
    elif [[ "${val}" =~ ^\'(.*)\'$ ]]; then
      val="${BASH_REMATCH[1]}"
    fi
    # Keep caller-provided env vars intact (e.g. TEST_BASE_URL=... bash ...).
    if [[ -z "${!key+x}" ]]; then
      export "${key}=${val}"
    fi
  done < "${env_file}"
}

# Refuse to run against non-local hosts unless ALLOW_REMOTE_TEST=1 is set.
check_target_url() {
  if [[ -z "${TEST_BASE_URL:-}" ]]; then
    echo "ERROR: TEST_BASE_URL is not set. Copy tests/.env.test.example to tests/.env.test or export TEST_BASE_URL." >&2
    exit 2
  fi

  # Strip trailing slash for clean URL joins.
  TEST_BASE_URL="${TEST_BASE_URL%/}"

  if [[ ! "${TEST_BASE_URL}" =~ ^https?:// ]]; then
    echo "ERROR: TEST_BASE_URL must start with http:// or https:// (got: ${TEST_BASE_URL})." >&2
    exit 2
  fi

  local no_scheme authority host
  no_scheme="${TEST_BASE_URL#http://}"
  no_scheme="${no_scheme#https://}"
  authority="${no_scheme%%/*}"
  if [[ "${authority}" == \[*\]* ]]; then
    host="${authority%%]*}]"
  else
    host="${authority%%:*}"
  fi
  host="$(printf '%s' "${host}" | tr '[:upper:]' '[:lower:]')"

  case "${host}" in
    localhost|127.0.0.1|"[::1]"|"::1")
      # Bypass system proxies for local loopback requests.
      CURL_NOPROXY_ARGS=(--noproxy "*")
      ;;
    *)
      if [[ "${ALLOW_REMOTE_TEST:-0}" != "1" ]]; then
        echo "REFUSED: TEST_BASE_URL (${TEST_BASE_URL}) points to a non-local host (${host})." >&2
        echo "To prevent touching production by mistake, remote tests are blocked by default." >&2
        echo "Export ALLOW_REMOTE_TEST=1 explicitly only if targeting an isolated staging host." >&2
        exit 2
      fi
      echo "WARNING: Running against remote host ${host} (ALLOW_REMOTE_TEST=1)." >&2
      CURL_NOPROXY_ARGS=()
      ;;
  esac
}

require_vars() {
  local missing=0
  local var
  for var in "$@"; do
    if [[ -z "${!var:-}" ]]; then
      echo "ERROR: required variable ${var} is empty or unset." >&2
      missing=1
    fi
  done
  if [[ "${missing}" -ne 0 ]]; then
    exit 2
  fi
}

# Perform an HTTP request and populate HTTP_STATUS, RESP_HEADERS_FILE, RESP_BODY_FILE.
# Usage: http_request METHOD /path [extra curl args...]
http_request() {
  local method="$1"
  local path="$2"
  shift 2

  [[ -z "${RESP_HEADERS_FILE}" ]] && RESP_HEADERS_FILE="$(mktemp)"
  [[ -z "${RESP_BODY_FILE}" ]] && RESP_BODY_FILE="$(mktemp)"

  HTTP_STATUS="$(
    curl -sS "${CURL_NOPROXY_ARGS[@]}" \
      -X "${method}" \
      -D "${RESP_HEADERS_FILE}" \
      -o "${RESP_BODY_FILE}" \
      -w '%{http_code}' \
      "$@" \
      "${TEST_BASE_URL}${path}"
  )" || {
    echo "ERROR: curl failed for ${method} ${TEST_BASE_URL}${path}" >&2
    HTTP_STATUS="000"
  }
}

# Extract cookie value from Set-Cookie header in the last response.
extract_cookie() {
  local name="$1"
  awk -v cname="${name}" '
    BEGIN { IGNORECASE=1 }
    {
      sub(/\r$/, "", $0)
      if ($0 ~ /^set-cookie:[[:space:]]*/) {
        sub(/^set-cookie:[[:space:]]*/, "", $0)
        prefix = cname "="
        if (substr($0, 1, length(prefix)) == prefix) {
          rest = substr($0, length(prefix) + 1)
          split(rest, parts, ";")
          print parts[1]
          exit
        }
      }
    }
  ' "${RESP_HEADERS_FILE}"
}

pass() {
  local label="$1"
  PASS_COUNT=$((PASS_COUNT + 1))
  printf '  [PASS] %s\n' "${label}"
}

fail() {
  local label="$1"
  local detail="$2"
  FAIL_COUNT=$((FAIL_COUNT + 1))
  printf '  [FAIL] %s — %s\n' "${label}" "${detail}"
}

assert_status() {
  local label="$1"
  local expected="$2"
  if [[ "${HTTP_STATUS}" == "${expected}" ]]; then
    pass "${label} (HTTP ${HTTP_STATUS})"
  else
    fail "${label}" "expected HTTP ${expected}, got HTTP ${HTTP_STATUS}"
  fi
}

assert_header_contains() {
  local label="$1"
  local header_name="$2"
  local expected_sub="$3"
  local matched
  matched="$(
    awk -v hname="${header_name}" '
      {
        sub(/\r$/, "", $0)
        if (tolower($0) ~ ("^" tolower(hname) ":")) {
          print $0
        }
      }
    ' "${RESP_HEADERS_FILE}"
  )"
  local found
  found="$(
    awk -v hname="${header_name}" -v needle="${expected_sub}" '
      {
        sub(/\r$/, "", $0)
        low = tolower($0)
        if (index(low, tolower(hname) ":") == 1 && index(low, tolower(needle)) > 0) {
          print "1"
          exit
        }
      }
    ' "${RESP_HEADERS_FILE}"
  )"
  if [[ "${found}" == "1" ]]; then
    pass "${label}"
  else
    fail "${label}" "header '${header_name}' missing '${expected_sub}' (got: ${matched:-<absent>})"
  fi
}

assert_body_contains() {
  local label="$1"
  local expected_sub="$2"
  if grep -Fq -- "${expected_sub}" "${RESP_BODY_FILE}"; then
    pass "${label}"
  else
    fail "${label}" "body missing expected text: '${expected_sub}'"
  fi
}

assert_body_not_contains() {
  local label="$1"
  local forbidden_sub="$2"
  if grep -Fq -- "${forbidden_sub}" "${RESP_BODY_FILE}"; then
    fail "${label}" "body unexpectedly contained: '${forbidden_sub}'"
  else
    pass "${label}"
  fi
}

finish_suite() {
  local name="$1"
  printf '=== %s: %d passed, %d failed ===\n' "${name}" "${PASS_COUNT}" "${FAIL_COUNT}"
  if [[ "${FAIL_COUNT}" -gt 0 ]]; then
    return 1
  fi
  return 0
}
