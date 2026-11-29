#!/usr/bin/env bash
# One-time GitHub setup for deploying Narrata (docs/deploy.md). Run by the repository owner from a
# workstation with the GitHub CLI logged in (`gh auth login`, scopes: repo, workflow).
#
#   scripts/setup-github.sh            # interactive; REPO=owner/name overrides the target repository
#
# Creates the GitHub Environments `production` and `development`, sets their variables, generates
# their app secrets, and stores the repository-wide SSH, backup and alert settings the workflows read.
# Secret input is hidden and goes to `gh` on stdin, never on a command line. Re-running is safe:
# existing generated secrets are kept (rotating POSTGRES_PASSWORD would lock the apps out of the
# existing database volume).
set -euo pipefail

REPO="${REPO:-H7KZ/Narrata}"
ENVIRONMENTS=(production development)
declare -A PROJECT=([production]=prod [development]=dev)
declare -A DOMAIN=([production]=narrata.jankominek.com [development]=narrata-dev.jankominek.com)

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33mWARNING:\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[31mERROR:\033[0m %s\n' "$*" >&2
  exit 1
}

confirm() {
  local answer
  read -r -p "$1 [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]]
}

# ask_secret NAME DESCRIPTION required|optional  -> stores a repository secret from hidden input
ask_secret() {
  local name="$1" description="$2" need="$3" value
  printf '\n%s: %s\n' "$name" "$description"
  read -r -s -p "  value (hidden, empty = skip): " value
  printf '\n'
  if [[ -z "$value" ]]; then
    if [[ "$need" == required ]]; then warn "$name skipped; the workflows that need it fail until it is set"; fi
    return 0
  fi
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" >/dev/null
  printf '  stored repository secret %s\n' "$name"
}

# ask_secret_file NAME DESCRIPTION required|optional  -> stores a repository secret from a file
ask_secret_file() {
  local name="$1" description="$2" need="$3" path
  printf '\n%s: %s\n' "$name" "$description"
  read -r -p "  path to file (empty = skip): " path
  path="${path/#\~/$HOME}"
  if [[ -z "$path" ]]; then
    if [[ "$need" == required ]]; then warn "$name skipped; the workflows that need it fail until it is set"; fi
    return 0
  fi
  [[ -f "$path" && -r "$path" ]] || die "cannot read $path"
  gh secret set "$name" --repo "$REPO" <"$path" >/dev/null
  printf '  stored repository secret %s from %s\n' "$name" "$path"
}

# ask_variable NAME DESCRIPTION DEFAULT  -> stores a repository variable
ask_variable() {
  local name="$1" description="$2" default="$3" value
  printf '\n%s: %s\n' "$name" "$description"
  read -r -p "  value [${default:-skip}]: " value
  value="${value:-$default}"
  if [[ -z "$value" ]]; then
    warn "$name skipped"
    return 0
  fi
  gh variable set "$name" --repo "$REPO" --body "$value" >/dev/null
  printf '  stored repository variable %s=%s\n' "$name" "$value"
}

# env_secret_exists ENVIRONMENT NAME
env_secret_exists() {
  gh secret list --repo "$REPO" --env "$1" --json name --jq '.[].name' | grep -qx "$2"
}

# generate_env_secret ENVIRONMENT NAME  -> 32 random bytes as 64 hex chars, kept if already present
generate_env_secret() {
  local environment="$1" name="$2"
  if env_secret_exists "$environment" "$name"; then
    printf '  %s/%s already exists, kept (rotation: docs/deploy.md)\n' "$environment" "$name"
    return 0
  fi
  openssl rand -hex 32 | tr -d '\n' | gh secret set "$name" --repo "$REPO" --env "$environment" >/dev/null
  printf '  generated %s/%s\n' "$environment" "$name"
}

# --- preflight ---------------------------------------------------------------------------------
command -v gh >/dev/null || die "GitHub CLI (gh) not found: https://cli.github.com"
command -v openssl >/dev/null || die "openssl not found"
gh auth status >/dev/null 2>&1 || die "gh is not logged in; run: gh auth login"
gh repo view "$REPO" --json name >/dev/null 2>&1 || die "cannot access $REPO (set REPO=owner/name)"

bold "Narrata GitHub deployment setup for $REPO"
cat <<EOF

This will:
  1. create (or update) the GitHub Environments: ${ENVIRONMENTS[*]}
  2. set Environment variables
       production:  PROJECT=${PROJECT[production]}  DOMAIN=${DOMAIN[production]}
       development: PROJECT=${PROJECT[development]}   DOMAIN=${DOMAIN[development]}
  3. generate per Environment (openssl rand -hex 32; existing ones are kept):
       secrets POSTGRES_PASSWORD, CREDENTIALS_SECRET
  4. ask for repository-wide settings (hidden input for secrets, empty = skip):
       secrets   SSH_HOST, SSH_PORT, SSH_PRIVATE_KEY (file), SSH_HOST_FINGERPRINT
       variable  SSH_USER
       backups   variable BACKUP_BUCKET; secrets BACKUP_B2_KEY_ID, BACKUP_B2_KEY, BACKUP_AGE_RECIPIENT
                 (required by Host Sync); BACKUP_B2_READER_KEY_ID, BACKUP_B2_READER_KEY,
                 BACKUP_AGE_IDENTITY (file), HC_PING_KEY (Backup Verify)
       optional  ALERT_DISCORD_WEBHOOK_URL, RUNNER_TOKEN

Nothing is deployed and no server is touched.
EOF
confirm "Proceed?" || die "aborted"

# --- 1-3: environments, variables, generated secrets -------------------------------------------
for environment in "${ENVIRONMENTS[@]}"; do
  bold ""
  bold "Environment $environment"
  # Only workflows running from main may deploy to (or read the secrets of) either environment.
  gh api --method PUT "repos/$REPO/environments/$environment" --input - >/dev/null <<'JSON'
{"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
  gh api --method POST "repos/$REPO/environments/$environment/deployment-branch-policies" \
    -f name=main -f type=branch >/dev/null 2>&1 || true
  printf '  environment %s ready (deployments from main only)\n' "$environment"
  read -r -p "  DOMAIN [${DOMAIN[$environment]}]: " value
  DOMAIN[$environment]="${value:-${DOMAIN[$environment]}}"
  gh variable set PROJECT --repo "$REPO" --env "$environment" --body "${PROJECT[$environment]}" >/dev/null
  gh variable set DOMAIN --repo "$REPO" --env "$environment" --body "${DOMAIN[$environment]}" >/dev/null
  printf '  variables PROJECT=%s DOMAIN=%s\n' "${PROJECT[$environment]}" "${DOMAIN[$environment]}"
  generate_env_secret "$environment" POSTGRES_PASSWORD
  generate_env_secret "$environment" CREDENTIALS_SECRET
done

# --- 4: repository-wide settings ---------------------------------------------------------------
bold ""
bold "Deploy host (SSH)"
ask_secret SSH_HOST "VPS hostname or IP address" required
ask_secret SSH_PORT "SSH port (usually 22)" required
ask_variable SSH_USER "deploy account on the VPS (non-root, the toolkit's --deploy-user)" deploy
ask_secret_file SSH_PRIVATE_KEY "private key of a key pair authorized for SSH_USER (e.g. ~/.ssh/narrata_deploy)" required
printf '\n  Fingerprint: run on the VPS itself (not over the network): ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub\n'
printf '\nSSH_HOST_FINGERPRINT: host key fingerprint the deploy jobs pin (format SHA256:...)\n'
while :; do
  read -r -s -p "  value (hidden, empty = skip): " fingerprint
  printf '\n'
  if [[ -z "$fingerprint" ]]; then
    warn "SSH_HOST_FINGERPRINT skipped; every deploy fails until it is set"
    break
  fi
  if [[ "$fingerprint" =~ ^SHA256:[A-Za-z0-9+/]+={0,2}$ ]]; then
    printf '%s' "$fingerprint" | gh secret set SSH_HOST_FINGERPRINT --repo "$REPO" >/dev/null
    printf '  stored repository secret SSH_HOST_FINGERPRINT\n'
    break
  fi
  warn "not a SHA256:... fingerprint, try again"
done

bold ""
bold "Backups (Toolkit docs/backups.md)"
ask_variable BACKUP_BUCKET "Backblaze B2 bucket for encrypted backups" ""
ask_secret BACKUP_B2_KEY_ID "B2 application key id (write, used on the VPS)" required
ask_secret BACKUP_B2_KEY "B2 application key (write, used on the VPS)" required
ask_secret BACKUP_AGE_RECIPIENT "age public key (age1...) backups are encrypted to" required
ask_secret BACKUP_B2_READER_KEY_ID "B2 read-only key id (Backup Verify)" optional
ask_secret BACKUP_B2_READER_KEY "B2 read-only key (Backup Verify)" optional
ask_secret_file BACKUP_AGE_IDENTITY "age identity file (private key) for the restore drill" optional
ask_secret HC_PING_KEY "healthchecks.io ping key (backup and drill check-ins)" optional

bold ""
bold "Alerts and runners"
ask_secret ALERT_DISCORD_WEBHOOK_URL "Discord webhook for failed deploy, rollback and Host Sync runs" optional
ask_secret RUNNER_TOKEN "token that may list self-hosted runners (empty = always GitHub-hosted runners)" optional

bold ""
bold "Done."
cat <<EOF
Check: gh secret list --repo $REPO; gh variable list --repo $REPO
       gh secret list --repo $REPO --env production; gh variable list --repo $REPO --env production
Next:  docs/deploy.md, "First deploy" (Host Sync, then Deploy development, then promote production).
Consider required reviewers on the production Environment (Settings > Environments > production).
EOF
