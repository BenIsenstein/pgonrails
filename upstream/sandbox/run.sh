#!/usr/bin/env bash
# Run one unattended upstream sync inside a pgonrails-upstream-sync sandbox, then report on
# the open upstream-drift issue. Started detached by the upstream-drift cron after
# update-deps.sh.
#
#   upstream/sandbox/run.sh <upstream commit sha>
#
# Env: GH_TOKEN (pgonrails contents/PRs/issues), OPENCODE_API_KEY, optional
# UPSTREAM_SYNC_MODEL. Writes the full log to /root/run.log and the exit code to
# /root/run.status (the cron reads both when it reaps a run that never reported). On exit it
# stops everything the run started (teardown), so the sandbox goes idle and Railway destroys
# it after its destroyAfterIdleMinutes.
#
# Wrapped in main() so bash parses the whole script before git checkout can rewrite it.
main() {
  set -uo pipefail
  local target=${1:?usage: run.sh <upstream commit sha>}
  local model=${UPSTREAM_SYNC_MODEL:-opencode-go/deepseek-v4.1-flash}
  local log=/root/run.log
  rm -f /root/run.status
  : >"$log"
  exec > >(tee -a "$log") 2>&1
  trap teardown EXIT

  cd /root/pgonrails
  gh auth setup-git
  git config user.name "PG On Rails upstream sync"
  git config user.email "upstream-sync@users.noreply.github.com"
  ln -sfn /root/supabase.git /tmp/supabase.git
  git --git-dir=/root/supabase.git fetch -q --tags origin '+refs/heads/master:refs/heads/master'

  # Build on the open automation branch if there is one, never on a stale local copy.
  git fetch -q --prune origin
  local base=origin/automation/upstream-sync
  git rev-parse -q --verify "$base" >/dev/null || base=origin/main
  git checkout -q -B automation/upstream-sync "$base"

  local issue
  issue=$(gh issue list --label upstream-drift --state open --json number -q '.[0].number')

  local status=0
  # </dev/null: opencode run reads a non-TTY stdin to EOF before starting, and a detached
  # sandbox exec holds stdin open forever.
  opencode run --auto --archived --title "upstream sync ${target:0:10}" --model "$model" </dev/null \
    "Sync pgonrails with upstream supabase. New target commit: $target

This is an unattended run in a Railway Sandbox: follow the upstream-sync skill's
\"Unattended runs\" section. Already done for you: step 1's upstream clone is at
/tmp/supabase.git (fetched), and step 2 (you are on automation/upstream-sync, based on
$base). The open upstream-drift issue is #${issue:-none}.

After all functional verifications pass, call the skill tool with 'code-review'. Make any
significant recommended changes that came from code review. For the review, the fixed point
is origin/main and the spec is upstream's change set: in /tmp/supabase.git, git log and
git diff <commit in origin/main's upstream/synced.json>..$target -- docker. There is no
issue tracker setup; don't ask for one. Write the PR body last, after the review,
describing only changes that appear in git diff origin/main...HEAD." || status=$?

  echo "$status" >/root/run.status
  report "$status" "$target" "$issue"
  return "$status"
}

# Remove every container (whatever compose project the agent used), then kill what the run
# left running: once opencode exits, its leftovers are orphaned to PID 1. Nothing else in the
# sandbox is PID 1's child (Docker and the exec and console shells hang off PID 0); this
# script is spared in case it ever is.
teardown() {
  docker ps -aq | xargs -r docker rm -f >/dev/null 2>&1
  local i pids
  for i in 1 2 3 4 5; do
    pids=$(pgrep -P 1 | grep -vx "$$") || break
    kill -KILL $pids 2>/dev/null
    sleep 1
  done
  echo "teardown: $(docker ps -q | wc -l) containers, $(pgrep -P 1 | grep -cvx "$$") orphaned processes left"
}

report() {
  local status=$1 target=$2 issue=$3
  [ -n "$issue" ] || return 0
  local pr body
  pr=$(gh pr list --head automation/upstream-sync --state open --json url -q '.[0].url')
  body=$(mktemp)
  {
    if [ "$status" = 0 ]; then echo "Sandbox sync to \`${target:0:10}\` finished."; else echo "Sandbox sync to \`${target:0:10}\` **failed** (exit $status)."; fi
    echo
    echo "PR: ${pr:-none open}"
    echo
    echo "<details><summary>Run log (tail)</summary>"
    echo
    echo '```'
    tail -c 50000 /root/run.log
    echo '```'
    echo "</details>"
  } >"$body"
  gh issue comment "$issue" --body-file "$body" >/dev/null
}

main "$@"
