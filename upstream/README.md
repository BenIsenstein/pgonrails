# upstream

Tracks how PG On Rails differs from upstream self-hosted Supabase
([`supabase/supabase` `docker/`](https://github.com/supabase/supabase/tree/master/docker)).

```bash
git clone --bare --filter=blob:none https://github.com/supabase/supabase /tmp/supabase.git
cd upstream && bun install && cd ..
git --git-dir=/tmp/supabase.git fetch origin '+refs/heads/master:refs/heads/master'
node upstream/drift.mjs --repo /tmp/supabase.git            # newest self-hosted/v* release
node upstream/drift.mjs --repo /tmp/supabase.git --target master   # or any commit SHA / tag
node upstream/drift.mjs --repo /tmp/supabase.git --write   # regenerate out-of-sync mirrored files
```

The report (Markdown, exit code 1 when anything needs attention) covers:

- **Mirrored files**: files kept byte-identical to upstream apart from a documented
  transform (Envoy, Kong, Vector, the functions main worker, Realtime's entrypoint,
  Caddyfile, the database init scripts). The transforms live in `drift.mjs`; any other difference is drift.
- **Compose environment**: upstream env vars missing from our compose files, except
  those in `allowlist.json` (each with the reason we differ), plus what upstream added
  or removed since the last sync.
- **Image versions**: every upstream image, including the override files, against our
  Dockerfiles.
- **Upstream commits and changes** under `docker/` since the commit in `synced.json`, and
  the `CHANGELOG.md` lines added in that range.

`synced.json` records the upstream `commit` we're synced to and the newest `release` that
commit contains. After porting, set both to the values the report header prints for the
target and re-run until the report is clean.

## Layout

All upstream-sync tooling lives here; `.agents/skills/upstream-sync/SKILL.md` is only the
procedure.

- `drift.mjs`, `synced.json`, `allowlist.json`: the drift report and its state.
- `railway/`: throwaway test deploys, status/e2e checks, prod alignment and redeploys, the
  Studio crawler (skill steps 5–6).
- `sandbox/`: unattended syncs in a Railway Sandbox, booted from the
  `pgonrails-upstream-sync` checkpoint (clones, tools, deps, images and build cache; no
  secrets).
  - `update-deps.sh` refreshes a sandbox. Its contract never changes: fetch both repos,
    reset pgonrails to `origin/main`, hand off to `pipeline.mjs`, which runs the steps in
    `pipeline.json` from the fetched commit, skipping steps whose inputs haven't changed.
    Change what a refresh does in `pipeline.json`.
  - `refresh-checkpoint.mjs`: boot, `update-deps.sh`, save back. The cron does the same
    before each sync run (`refreshedSandbox()` in `sandbox.mjs`).
  - `build-checkpoint.mjs`: from scratch on Railway's current base image, verified before it
    replaces the checkpoint. Monthly cron; by hand after changing first-time setup.
  - `run.sh <sha>` checks out `automation/upstream-sync` from the remote (or `main`), runs
    OpenCode with the skill (then the `code-review` skill, pinned in the root
    `skills-lock.json`), and reports on the open `upstream-drift` issue.
  - `diagnose.sh <issue>` runs OpenCode on a failed Railway build or deploy. The
    pgonrails-cron-jobs `diagnose` service starts it after a Railway webhook, with the event and
    logs in `/root/diagnose/context.md`. It posts the diagnosis on that `diagnose` issue, and may
    open a PR for a small fix.
  - `teardown.sh`: sourced by both; on exit it removes containers and leftover processes, so the
    sandbox idles out.
  - `sandbox.mjs`: checkpoint name, size, auth, save-with-retry; shared with the cron.

## Automation

The pgonrails-cron-jobs `upstream-drift` job checks hourly for upstream commits under
`docker/` newer than `synced.json`'s `commit` (read from `automation/upstream-sync` when it
exists, else `main`), files the report as an `upstream-drift` issue, and launches a sandbox
sync. All automated upstream work shares the `automation/upstream-sync` branch and PR.
