#!/usr/bin/env bash
# Refresh the pgonrails-upstream-sync checkpoint's contents: both clones, upstream/ deps and
# the compose stack's images. Runs inside the sandbox; the caller (build-checkpoint.mjs or the
# upstream-drift cron) saves the checkpoint afterwards. Needs GH_TOKEN in the environment.
#
# Wrapped in main() so bash parses the whole script before the `git reset` below can rewrite it.
main() {
  set -euo pipefail
  cd /root/pgonrails
  gh auth setup-git

  # Leave the checkpoint on a clean main with no local automation branch: a merged and
  # deleted automation/upstream-sync must not survive in the snapshot.
  git fetch -q --prune origin
  git checkout -q -B main origin/main
  git reset -q --hard origin/main
  git branch -D automation/upstream-sync 2>/dev/null || true

  [ -d /root/supabase.git ] || git clone -q --bare --filter=blob:none https://github.com/supabase/supabase /root/supabase.git
  git --git-dir=/root/supabase.git fetch -q --prune --tags origin '+refs/heads/master:refs/heads/master'

  (cd upstream && npm ci --silent --no-audit --no-fund)
  uvx -q --from awscli aws --version >/dev/null
  [ -x /usr/local/bin/aws ] || printf '#!/bin/sh\nexec uvx -q --from awscli aws "$@"\n' >/usr/local/bin/aws && chmod +x /usr/local/bin/aws

  docker compose --env-file .env.example pull -q --ignore-buildable
  docker compose --env-file .env.example build -q
  docker image prune -f >/dev/null
  # Superseded images (old FROM versions after a bump) would otherwise pile up in the
  # checkpoint, which every run saves back. Keep exactly what compose references now.
  # (`prune --filter until=` goes by build date, which would drop current upstream images.)
  local keep
  keep=$(docker compose --env-file .env.example config --images | sed -E '/:[^/]*$/!s/$/:latest/' | sort -u)
  docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -vxF "$keep" | grep -v '<none>' \
    | xargs -r docker image rm >/dev/null || true
  # The caller checkpoints the disk next; flush Docker's metadata so the snapshot is consistent.
  sync

  echo "update-deps: pgonrails $(git rev-parse --short HEAD), supabase master $(git --git-dir=/root/supabase.git rev-parse --short master)"
}
main "$@"
