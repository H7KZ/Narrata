#!/usr/bin/env bash
# Narrata backup component list, declared by BACKUP_COMPONENTS in deployment/toolkit.conf and
# sourced as root by `deployment/toolkit backup` (control copy /opt/toolkit/narrata/).
#
# Each component is one file: produce_<name with _> writes the plaintext to stdout, the toolkit
# pipes it through zstd and age and uploads it. A producer must exit non-zero on any failure.
# BACKUP_DRILL says how the weekly restore drill restores it; drill_check_<name with _> adds
# repository-specific checks. Guide: https://github.com/H7KZ/Toolkit/tree/main/docs/backups.md
# Production is the only application environment, so it is the only one backed up.
# shellcheck disable=SC2034 # arrays are read by the toolkit

declare -gA BACKUP_EXT BACKUP_PAUSE BACKUP_MIN_BYTES BACKUP_DRILL

BACKUP_COMPONENTS=(postgres)
BACKUP_DEFAULT_MIN_BYTES=300
BACKUP_EXT["postgres"]=pgdump
BACKUP_MIN_BYTES["postgres"]=600
# <kind> <Compose file whose image the drill restores into>
BACKUP_DRILL["postgres"]="postgres deployment/production/docker-compose.production.yml"

# Exactly one running container for a Compose project/service, found by label (names are not fixed).
_container() {
  local ids
  ids="$(docker ps --filter "label=com.docker.compose.project=$1" --filter "label=com.docker.compose.service=$2" --format '{{.ID}}')"
  [[ -n "$ids" && "$ids" != *$'\n'* ]] || {
    echo "expected exactly one running container for $1/$2" >&2
    return 1
  }
  printf '%s\n' "$ids"
}

# Custom-format dump (what the drill's pg_restore expects). Credentials stay inside the container
# environment; nothing is passed on a command line.
produce_postgres() {
  local id
  id="$(_container narrata postgres)" || return 1
  docker exec "$id" sh -ceu 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump --format=custom --compress=0 --no-owner --no-privileges --username="$POSTGRES_USER" --dbname="$POSTGRES_DB"'
}

# Drill hook: receives the throwaway Postgres container holding the restored dump (database
# `restored`). The schema must have come back with its core tables.
drill_check_postgres() {
  local tables
  tables="$(docker exec "$1" psql -U postgres -d restored -XAtc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")" || return 1
  [[ "$tables" =~ ^[0-9]+$ && "$tables" -gt 0 ]] || {
    echo 'postgres: restored database has no tables in schema public' >&2
    return 1
  }
  printf 'drill: postgres public_tables=%s\n' "$tables" >&2
}
