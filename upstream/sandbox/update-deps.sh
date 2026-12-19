#!/usr/bin/env bash
# Refresh a pgonrails sandbox: fetch both repos, then hand off to the pipeline in the commit
# just fetched (upstream/sandbox/pipeline.json, run by pipeline.mjs).
#
# CONTRACT: this file runs from whatever checkpoint the sandbox booted from, which may be
# months old, so its behavior must never change: fetch supabase, fetch pgonrails and reset it
# to origin/main, exec `node upstream/sandbox/pipeline.mjs "$@"`. Everything else belongs in
# pipeline.json, where a change takes effect on the very next refresh.
#
# Run inside the sandbox (refresh-checkpoint.mjs and build-checkpoint.mjs do). Needs GH_TOKEN.
#
# Wrapped in main() so bash parses the whole script before `git reset` can rewrite it.
main() {
  set -euo pipefail
  [ -d /root/supabase.git ] || git clone -q --bare --filter=blob:none https://github.com/supabase/supabase /root/supabase.git
  git --git-dir=/root/supabase.git fetch -q --prune --tags origin '+refs/heads/master:refs/heads/master'

  cd /root/pgonrails
  gh auth setup-git
  git fetch -q --prune origin
  git checkout -q -B main origin/main
  git reset -q --hard origin/main
  exec node upstream/sandbox/pipeline.mjs "$@"
}
main "$@"
