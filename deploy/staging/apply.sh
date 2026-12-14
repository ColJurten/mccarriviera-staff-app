#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
: "${STAGING_ENV_FILE:?}" "${STAGING_STATE_DIR:?}"
state_dir=$STAGING_STATE_DIR
[[ "$state_dir" = /* ]] || exit 1
postgres_init="$state_dir/postgres-init.sh"
# Install once, outside release bundles. Keep its inode/content across releases
# and pruning; PostgreSQL is never recreated by an automatic deployment.
if [[ ! -e "$postgres_init" && ! -L "$postgres_init" ]]; then
  source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../postgres" && pwd)
  temporary=$(mktemp "$state_dir/.postgres-init-XXXXXX")
  if ! install -m 0644 "$source_dir/init.sh" "$temporary" || ! mv -T "$temporary" "$postgres_init"; then
    rm -f "$temporary"
    echo 'Could not install PostgreSQL init file' >&2
    exit 1
  fi
fi
[[ -f "$postgres_init" && ! -L "$postgres_init" && $(stat -c %a "$postgres_init") = 644 ]] || {
  echo 'PostgreSQL init file must be a regular mode-644 file' >&2; exit 1;
}
mode=${1:?}
if [[ "$mode" = prepare ]]; then exit; fi
log() { printf '%s\n' "$*"; }
record_failure() {
  printf '%s\n' "$1" > "$state_dir/.failed"
  mv -f "$state_dir/.failed" "$state_dir/failed"
}
# Compose only sees the protected env files, never caller image overrides.
compose() {
  local bundle=$1; shift
  timeout --signal=TERM --kill-after=10 180 env -i \
    PATH="$PATH" HOME="$HOME" DOCKER_CONFIG="${DOCKER_CONFIG:-$HOME/.docker}" \
    STAGING_POSTGRES_INIT_FILE="$postgres_init" \
    docker compose -p mcr-staging --env-file "$STAGING_ENV_FILE" \
    --env-file "$bundle/images.env" -f "$bundle/deploy/compose.staging.yml" "$@" \
    >/dev/null 2>&1
}
healthy() {
  local bundle=$1
  for ((attempt=0; attempt<12; attempt++)); do
    if compose "$bundle" exec -T api node -e "fetch('http://caddy/api/health',{signal:AbortSignal.timeout(5000)}).then(async r=>{const b=await r.json();if(!r.ok||b.database!=='ok'||b.storage!=='ok')process.exit(1)}).catch(()=>process.exit(1))"; then
      return 0
    fi
    sleep 2
  done
  return 1
}
recover() {
  if [[ -L "$state_dir/current" ]]; then
    local previous
    previous=$(readlink "$state_dir/current")
    log 'Restoring last healthy application images; retaining applied migrations'
    if ! compose "$previous" up -d --no-deps --wait --wait-timeout 60 api caddy cloudflared || ! healthy "$previous"; then
      log 'Recovery failed; pending marker retained for operator intervention' >&2
      return 1
    fi
  else
    # A first start has no previous application release. Keep its database.
    local candidate
    candidate=$(cat "$state_dir/pending")
    compose "$candidate" stop api caddy cloudflared || return 1
    touch "$state_dir/first-failed"
    log 'No previous release; candidate stopped, database retained' >&2
  fi
  rm -f "$state_dir/pending"
}
if [[ "$mode" = recover ]]; then recover; exit; fi
[[ "$mode" = deploy || "$mode" = rollback ]] || exit 1
: "${STAGING_BUNDLE:?}" "${STAGING_REGISTRY:?}" "${STAGING_REVISION:?}"
bundle=$STAGING_BUNDLE
phase='image pulls'
switching=false
migration_active=false
finish() {
  local status=$?
  trap - EXIT INT TERM
  if $migration_active; then
    timeout 30 docker rm -f mcr-staging-migrate >/dev/null 2>&1 || true
  fi
  if ((status)); then
    log "Release $STAGING_REVISION failed during $phase" >&2
    case "$phase" in
      migrations|'application restart and health'|'state commit')
        record_failure "$bundle" || log 'Could not persist the failed release marker' >&2 ;;
    esac
    if $switching; then recover || status=1; fi
    if [[ ! -L "$state_dir/current" ]]; then touch "$state_dir/first-failed"; fi
  fi
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Pull all members before touching running services. Never deploy a partial push.
[[ $(wc -l < "$bundle/images.env") = 3 ]] || exit 1
for spec in API_IMAGE:api WEB_IMAGE:web MIGRATION_IMAGE:migrations; do
  variable=${spec%:*}
  repository="$STAGING_REGISTRY/${spec#*:}"
  digest=$(sed -n "s/^$variable=//p" "$bundle/images.env")
  [[ "${digest%@*}" = "$repository" && "${digest#*@}" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
  timeout 120 docker pull "$digest" >/dev/null 2>&1
done
phase=validation
compose "$bundle" config --quiet
# A Compose one-off would collide with the running Caddy's fixed address.
web_image=$(sed -n 's/^WEB_IMAGE=//p' "$bundle/images.env")
timeout 60 docker run --rm --network none "$web_image" caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1
# Do not recreate or upgrade PostgreSQL automatically; previous API stays up.
phase='database readiness'
compose "$bundle" up -d --no-recreate --wait --wait-timeout 90 postgres
# A killed Docker CLI can leave its job running. The lock is held, so there
# cannot be a legitimate concurrent migration owned by another deployment.
timeout 30 docker rm -f mcr-staging-migrate >/dev/null 2>&1 || true
if [[ "$mode" = deploy ]]; then
  phase=migrations
  migration_active=true
  compose "$bundle" run --rm --no-deps --name mcr-staging-migrate migrate
  migration_active=false
fi
phase='application restart and health'
printf '%s\n' "$bundle" > "$state_dir/.pending"
mv "$state_dir/.pending" "$state_dir/pending"
switching=true
compose "$bundle" up -d --no-deps --wait --wait-timeout 60 api caddy cloudflared
healthy "$bundle"
phase='state commit'
if [[ -L "$state_dir/current" ]]; then
  ln -sfn "$(readlink "$state_dir/current")" "$state_dir/.previous"
  mv -Tf "$state_dir/.previous" "$state_dir/previous"
fi
ln -sfn "$bundle" "$state_dir/.current"
mv -Tf "$state_dir/.current" "$state_dir/current"
# An interruption here recovers current, which already points to the healthy release.
switching=false
rm -f "$state_dir/pending" "$state_dir/failed"
log "Release $STAGING_REVISION healthy ($mode); applied migrations retained"
