# Sourced by run.sh and diagnose.sh, which call it on exit so the sandbox goes idle and Railway
# destroys it after its destroyAfterIdleMinutes.
#
# Remove every container (whatever compose project the agent used), then kill what the run
# left running: once opencode exits, its leftovers are orphaned to PID 1. Nothing else in the
# sandbox is PID 1's child (Docker and the exec and console shells hang off PID 0); the calling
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
