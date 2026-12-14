#!/usr/bin/env bash
# Stable VM entry point. The release-matched apply.sh owns the transaction.
set -Eeuo pipefail
umask 077
env_file=/etc/mcr/staging.env
state_dir=/var/lib/mcr-staging
mode=deploy
tag=staging
retry=false
while (($#)); do
  case "$1" in
    --env-file) env_file=$2; shift 2 ;;
    --state-dir) state_dir=$2; shift 2 ;;
    --rollback) mode=rollback; tag=$2; shift 2 ;;
    --retry) retry=true; shift ;;
    *) echo 'Unknown deployment argument' >&2; exit 1 ;;
  esac
done
[[ "$env_file" = /* && "$state_dir" = /* ]] || exit 1
[[ -f "$env_file" && $(stat -c %a "$env_file") = 600 && -O "$env_file" ]] || {
  echo 'Environment file must be owned by the deploy user and mode 600' >&2; exit 1;
}
[[ "$tag" = staging || "$tag" =~ ^[a-f0-9]{40}$ ]] || exit 1
registry=$(sed -n 's/^STAGING_REGISTRY=//p' "$env_file")
[[ "$registry" =~ ^ghcr\.io/[a-z0-9._/-]+$ ]] || {
  echo 'Invalid STAGING_REGISTRY' >&2; exit 1;
}
mkdir -p "$state_dir/releases"
exec 9>"$state_dir/deploy.lock"
flock -n 9 || { echo 'Another deployment owns the lock'; exit 0; }
export STAGING_ENV_FILE="$env_file" STAGING_STATE_DIR="$state_dir"
# Derive this from our state directory, never a caller or release descriptor.
export STAGING_POSTGRES_INIT_FILE="$state_dir/postgres-init.sh"
# Recover a killed restart before polling the registry, even if it is offline.
if [[ -e "$state_dir/pending" ]]; then
  interrupted=$(cat "$state_dir/pending")
  if [[ ! -L "$state_dir/current" || $(readlink "$state_dir/current") != "$interrupted" ]]; then
    # Recovery may use an older release's apply.sh. Persist this in the
    # bootstrap too, so a killed candidate cannot be restarted by the timer.
    printf '%s\n' "$interrupted" > "$state_dir/.failed"
    mv -f "$state_dir/.failed" "$state_dir/failed"
  fi
  if [[ -L "$state_dir/current" ]]; then
    bash "$state_dir/current/deploy/staging/apply.sh" recover
  else
    echo 'Interrupted first deployment; stopping candidate applications' >&2
    bash "$(cat "$state_dir/pending")/deploy/staging/apply.sh" recover
  fi
fi
if [[ -e "$state_dir/first-failed" ]]; then
  if ! $retry; then
    echo 'First deployment failed; inspect the journal and rerun with --retry' >&2
    exit 1
  fi
  rm -f "$state_dir/first-failed"
fi
phase='release lookup'
container=
trap 'status=$?; if [[ -n "$container" ]]; then timeout 30 docker rm -f "$container" >/dev/null 2>&1 || true; fi; if ((status)); then echo "Deployment failed during $phase" >&2; fi' EXIT
timeout 120 docker pull "$registry/release:$tag" >/dev/null 2>&1
image=$(timeout 30 docker image inspect --format '{{.Id}}' "$registry/release:$tag")
revision=$(timeout 30 docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")
[[ "$revision" =~ ^[a-f0-9]{40}$ ]] || exit 1
[[ "$tag" = staging || "$tag" = "$revision" ]] || exit 1
# A content-addressed directory preserves rollback config even on reruns.
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
bundle="$state_dir/releases/$revision-${image#sha256:}"
if [[ -f "$state_dir/failed" ]]; then
  if [[ $(cat "$state_dir/failed") = "$bundle" ]] && ! $retry; then
    echo "Release $revision failed previously; waiting for a new release or --retry"
    exit 0
  fi
  rm -f "$state_dir/failed"
fi
if [[ -L "$state_dir/current" && $(readlink "$state_dir/current") = "$bundle" ]]; then
  echo "Release $revision already deployed"
  exit 0
fi
phase='release extraction'
if [[ ! -d "$bundle" ]]; then
  temporary=$(mktemp -d "$state_dir/releases/.extract-XXXXXX")
  container=$(timeout 30 docker create "$image")
  timeout 30 docker cp "$container:/release/." "$temporary/" >/dev/null 2>&1
  timeout 30 docker rm "$container" >/dev/null
  container=
  mv "$temporary" "$bundle"
fi
export STAGING_REGISTRY="$registry" STAGING_REVISION="$revision" STAGING_BUNDLE="$bundle"
# The release-matched apply script installs the stable init file before Compose.
# Descriptor 9 stays open: the lock covers the entire apply/recovery operation.
phase=apply
exec bash "$bundle/deploy/staging/apply.sh" "$mode"
