#!/usr/bin/env bash
# Renders the release dotenv for one application environment from APP_* variables (GitHub
# Environment secrets and variables, see .github/workflows/_deploy.yml). Never logs a value.
set -euo pipefail
set +x
umask 077
[[ $# == 2 && "$1" =~ ^(production|development)$ && "$2" == /* ]] || {
  echo 'usage: render-env.sh <production|development> <absolute-new-dotenv>' >&2; exit 2;
}
output="$2"
[[ ! -e "$output" && ! -L "$output" ]] || { echo 'ERROR: dotenv already exists' >&2; exit 1; }
require() {
  local name
  for name in "$@"; do
    [[ -n "${!name:-}" ]] || { echo "ERROR: missing $name" >&2; exit 1; }
  done
}
# Literal dotenv quotes preserve $, #, backticks and backslashes. Reject quote/control
# characters instead of relying on shell escaping or Compose interpolation.
put() {
  case "$2" in
    *"'"*|*[[:cntrl:]]*|*\\) echo "ERROR: unsafe dotenv value for $1 (quote, control character or trailing backslash)" >&2; exit 1 ;;
  esac
  printf "%s='%s'\n" "$1" "$2"
}
temporary="$(mktemp "${output}.XXXXXX")"
trap 'rm -f -- "$temporary"' EXIT
require APP_PROJECT APP_DOMAIN APP_POSTGRES_PASSWORD APP_CREDENTIALS_SECRET
[[ "$APP_DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || { echo 'ERROR: DOMAIN must be a hostname' >&2; exit 1; }
[[ "$APP_PROJECT" =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]] || { echo 'ERROR: PROJECT must be a safe distinct route suffix' >&2; exit 1; }
# The password is embedded in DATABASE_URL (docker-compose.<env>.yml), so it must be URL-safe.
[[ "$APP_POSTGRES_PASSWORD" =~ ^[A-Za-z0-9._~-]{16,}$ ]] || { echo 'ERROR: POSTGRES_PASSWORD must be 16+ URL-safe characters (openssl rand -hex 32)' >&2; exit 1; }
[[ "$APP_CREDENTIALS_SECRET" =~ ^[0-9a-fA-F]{64}$ ]] || { echo 'ERROR: CREDENTIALS_SECRET must be 64 hex characters (openssl rand -hex 32)' >&2; exit 1; }
[[ -z "${APP_WORKER_CONCURRENCY:-}" || "$APP_WORKER_CONCURRENCY" =~ ^[1-8]$ ]] || { echo 'ERROR: WORKER_CONCURRENCY must be 1-8' >&2; exit 1; }
{
  put PROJECT "$APP_PROJECT"
  put DOMAIN "$APP_DOMAIN"
  put POSTGRES_PASSWORD "$APP_POSTGRES_PASSWORD"
  put CREDENTIALS_SECRET "$APP_CREDENTIALS_SECRET"
  put WORKER_CONCURRENCY "${APP_WORKER_CONCURRENCY:-2}"
} > "$temporary"
chmod 600 "$temporary"
mv -T -- "$temporary" "$output"
