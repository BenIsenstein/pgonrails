---
name: upstream-sync
description: Bring PG On Rails up to date with the Supabase team's self-hosting example (supabase/supabase docker/, released as self-hosted/vX.Y.Z tags). Use when asked to sync or update pgonrails with upstream / the official self-hosted Supabase / the docker directory, to port a new self-hosted release, or to resolve an open `upstream-drift` GitHub issue.
---

# Sync PG On Rails with upstream self-hosted Supabase

PG On Rails mirrors `supabase/supabase` `docker/`, restructured as one directory per service
(each with a Dockerfile) and deployed to Railway from `railway/template.json`. Everything
upstream changes (image versions, compose patterns, env vars, gateway routing, the functions
main worker, init SQL, tests, utils) is ported with this skill, by hand or unattended. Goal: functional and API-surface parity with a target
upstream commit, not just a numbered release.

The target usually arrives in the first message, from the pgonrails-cron-jobs
`upstream-drift` job (via `upstream/sandbox/run.sh`) or the maintainer: *"Sync pgonrails with upstream supabase. New target commit:
`<sha>`"*. Use that SHA as `<target>` everywhere below. With no SHA given, use the current
`master` HEAD of supabase/supabase (`git ls-remote https://github.com/supabase/supabase
refs/heads/master`) and say so; a `self-hosted/vX.Y.Z` tag is also a valid target.

Read first: the newest section of `UPSTREAM_SYNC.md` (how the last sync went),
`upstream/README.md`, `upstream/synced.json` (`commit`: the upstream commit we're synced to;
`release`: the newest release that commit contains), and any open GitHub issue labeled
`upstream-drift` (the cron's report).

All sync tooling lives in `upstream/`: `drift.mjs`, `railway/` (test deploys, prod
alignment, e2e) and `sandbox/` (the unattended Railway Sandbox flow). This skill is only the
procedure.

## Unattended runs

When the prompt says the run is unattended (`upstream/sandbox/run.sh` sends it), nobody can
answer questions. Wherever this skill says to ask the maintainer, choose the option that
keeps pgonrails' current behavior (or upstream's documented default for brand-new settings),
keep going, and list every such call under **Decisions for review** in the PR body. Do
steps 1–4 and open/update the PR (step 6.1); skip step 5 and the rest of step 6. Never
merge, never touch prod.

## Ground rules (decided with the maintainer, don't re-litigate)

- **Images stay platform-agnostic.** Railway-specific behavior goes in the template
  (variables, pre-deploy commands, build args), never in images. Upstream's runtime files
  that compose bind-mounts (e.g. `volumes/realtime/docker-entrypoint.sh`) get baked into the
  service image with `COPY`, which matches upstream behavior everywhere.
- **Mirrored files stay byte-identical to upstream** apart from the transforms encoded in
  `upstream/drift.mjs` (whitespace included). Never hand-edit a mirrored file: change the
  transform, then `--write`.
- **Intentional divergences stay:** S3 storage via RustFS by default (not the filesystem
  backend); PgBouncer instead of Supavisor; Envoy default with Kong as override; per-role DB
  passwords; our env naming (`DB_*`, `<SVC>_HOST`/`_PORT`/`_LISTEN`, `KONG_PORT` for the
  gateway port). Document any new divergence in `upstream/allowlist.json` with its reason.
- **Railway template:** one owner per shared value, everything else references it (Railway
  templates can't hold shared variables). Never regenerate it from a project
  (`templateGenerate` drops every literal). Edit `railway/template.json` and run
  `node railway/template.mjs check`; merging to `main` publishes it (`railway-template.yml`).
- **Prod changes go through a PR merged to `main`** (`main` requires a PR; admin-merge with
  `gh pr merge --admin` when the maintainer asks). Merging a `railway/template.json` change
  also changes prod (`railway-prod.yml`, see step 6). Ask before merging or redeploying prod.

## 1. Get upstream and the drift report

```sh
[ -d /tmp/supabase.git ] || git clone --bare --filter=blob:none https://github.com/supabase/supabase /tmp/supabase.git
git --git-dir=/tmp/supabase.git fetch --tags origin '+refs/heads/master:refs/heads/master'
(cd upstream && bun install)   # already done in a sandbox
node upstream/drift.mjs --repo /tmp/supabase.git --target <target> > /tmp/drift.md
```

The header shows the synced and target commits (and the release each contains). The report
lists mirrored files out of sync, upstream env vars missing from our compose files, image
mismatches, every upstream commit and file under `docker/` changed since `synced.json`'s
commit, and the `CHANGELOG.md` lines added in that range. Commits and changelog say *why*;
read every entry (security notes, "requires `docker-compose.yml` update", one-way
migrations, behavior changes) and open the PRs (`#NNNNN`) for anything non-obvious. Between
releases the changelog entries sit under `## Unreleased`.

For reading or 3-way merging whole files, export both commits (`<synced>` is
`synced.json`'s `commit`). Use a sparse checkout, not
`git archive` on the blobless clone (that fetches blobs one at a time and takes minutes):

```sh
git clone -q --filter=blob:none --no-checkout https://github.com/supabase/supabase /tmp/up
cd /tmp/up && git sparse-checkout set docker
for c in <synced> <target>; do git checkout -q $c && mkdir -p /tmp/up-$c && cp -r docker /tmp/up-$c/; done
```

## 2. Branch

All upstream work, by hand or unattended, shares one
branch and PR: `automation/upstream-sync`. Never trust a local copy of it (a checkpointed
sandbox or old clone may hold one the remote already deleted after a merge):

```sh
git fetch --prune origin
base=origin/automation/upstream-sync
git rev-parse -q --verify $base >/dev/null || base=origin/main
git checkout -B automation/upstream-sync $base   # -B resets any stale local copy
```

`upstream/sandbox/run.sh` does this before the agent starts; skip it when the prompt says so.

When the branch already exists, build on it: keep its commits (the maintainer may have
pushed fixes) and use *its* `upstream/synced.json` as the baseline. Merge `origin/main` in if
it has moved.

## 3. Port, by kind of change

| Upstream (`docker/`) | PG On Rails | How |
|---|---|---|
| Mirrored files: `volumes/api/envoy/{lds.template.yaml,cds.yaml,envoy.yaml}`, `volumes/api/kong.yml`, `volumes/logs/vector.yml`, `volumes/functions/{main/**,deno.jsonc,hello/}`, `volumes/realtime/docker-entrypoint.sh`, `volumes/proxy/caddy/Caddyfile`, `volumes/db/*.sql` | `envoy/`, `kong/`, `vector/`, `functions/functions/`, `realtime/`, `caddy/`, `db/scripts/` | `node upstream/drift.mjs --repo /tmp/supabase.git --write`, then review `git diff`. New `${VAR}` placeholders in lds/kong need a substitution in `envoy/docker-entrypoint.sh` / `kong/kong-entrypoint.sh` and the env var wired in compose + template. A new hardcoded upstream hostname needs a new transform. |
| `volumes/api/envoy/docker-entrypoint.sh`, `kong-entrypoint.sh` | ours add host/port substitutions | Diff upstream baseline→target and apply the hunks by hand. |
| `docker-compose.yml` (+ `docker-compose.rustfs.yml`, `docker-compose.pgbouncer.yml`, which are defaults here) | `docker-compose.yml` | Port env vars, healthchecks, `init`, `mem_limit`, `command`/`entrypoint` per service in our naming. Keep upstream comments. `docker compose --env-file .env.example config -q` must be warning-free. |
| `docker-compose.{logs,kong,caddy,pg15}.yml` | same files | Port by hand. |
| `.env.example` | `.env.example` | Add new vars with upstream's comments and defaults. |
| New files compose bind-mounts | the service's image | `COPY` in its Dockerfile; set `ENTRYPOINT`/`CMD` to what compose sets (check the image's own with `docker inspect`). |
| `tests/*.sh`, `utils/*.sh` | `tests/`, `utils/` | `git merge-file ours /tmp/up-<synced>/docker/<f> /tmp/up-<target>/docker/<f>`. If ours predates the base, take upstream's file and adapt: `supabase-*` container names → `docker compose ps -q <svc>` / `docker compose exec -T <svc>`, `volumes/functions` → `functions/functions`, `POSTGRES_PASSWORD` → `DB_SUPERUSER_PASSWORD`, Supavisor → PgBouncer. New tests: copy, then adapt the same way. |
| `CONFIG.md` | synced to `main` by the sync-config-reference cron | Skip. |
| `update.sh`, `upgrades.json`, nginx override, `dev/` | not used by pgonrails | Skip (say so in the PR). |

Then mirror every compose/env change in `railway/template.json`:
- New literal → the service's own variable with upstream's default and a description.
- Value another service needs → owned by one service, referenced (`${{Owner.VAR}}`) elsewhere.
- Commented-out/opt-in upstream config → optional variable with upstream's *fallback* value,
  never an empty string for JSON-typed settings (`GOTRUE_JWT_KEYS: ""` crashes Auth;
  use `[]` / `{"keys":[]}`).
- Upstream service dependencies → a pre-deploy wait (`WAIT_HOST`/`WAIT_PORT`), not
  `depends_on` (Railway starts everything at once).
- `node railway/template.mjs check` must pass.

Finish the port with `node upstream/drift.mjs --repo /tmp/supabase.git --target <target>`:
only the "Upstream commits"/"Upstream changes"/"Changelog additions" sections may remain.
Then set `upstream/synced.json` to the full target SHA (`commit`) and the release the header
prints for it (`release`), and re-run until it exits 0.

## 4. Verify locally (compose)

Run in an isolated worktree: compose bind-mounts `./volumes` (real local DB data), and port
8000 may already be taken (Agent Canvas ingress).

```sh
git worktree add /tmp/wt HEAD && cd /tmp/wt
cp .env.example .env && echo REGION=default-region >> .env
sed -i 's/^KONG_PORT=.*/KONG_PORT=8100/; s/^FUNCTIONS_VERIFY_JWT=.*/FUNCTIONS_VERIFY_JWT=true/' .env  # exercise JWT checks in Functions
sh utils/add-new-auth-keys.sh --update-env      # opaque + asymmetric keys, uncomments JWKS lines
COMPOSE_PROJECT_NAME=pgsync docker compose up -d --build
export COMPOSE_PROJECT_NAME=pgsync PATH=<dir with an `aws` shim: exec uvx -q --from awscli aws "$@">:$PATH
# Realtime reports unhealthy for its first ~30s (so `up --wait` fails); wait it out.
for i in $(seq 60); do docker compose ps --format '{{.Health}}' | grep -qE 'starting|unhealthy' || break; sleep 5; done
for t in test-self-hosted test-auth-keys test-s3 test-functions-cors test-response-sandbox test-container-logs test-functions-codes; do
  sh tests/$t.sh http://localhost:8100 | grep -E 'FAIL|Results'; done
```

All suites must pass (last sync: 57, 63, 18, 12, 43, 15, 135 with no skips). Tear down:
`docker compose down -v`, then remove root-owned DB files with
`docker run --rm -v /tmp/wt:/w alpine rm -rf /w/volumes` before `git worktree remove --force`.

## 5. Verify on Railway

Push the branch, then use the scripts in `upstream/railway/` (Railway token from the
repo's `.env`; prod ids are built in):

```sh
S=upstream/railway
node $S/test_deploy.mjs --branch automation/upstream-sync   # prints a throwaway project id
python3 $S/status.py <project> --wait
python3 $S/e2e.py <project>                                     # 14 checks, cleans up
d=$(mktemp -d) && python3 $S/make_env.py <project> > $d/.env && cd $d \
  && for t in test-self-hosted test-auth-keys test-s3; do sh <repo>/tests/$t.sh "$(grep ^BASE_URL= .env | cut -d= -f2-)"; done
```

- Default template: key-gated checks fail (`hello`, JWKS EC key, signing key) and docker-only
  checks skip; everything else passes. To test the asymmetric-key path, run
  `utils/add-new-auth-keys.sh --update-env` in `$d`, set the six keys on Postgres and
  `PGRST_JWT_SECRET=${{Postgres.JWT_JWKS}}` on PostgREST and Storage, redeploy them; then all
  remote-capable suites pass.
- Studio: `upstream/railway/studio_crawl.mjs` (see its header) on every page; review screenshots as
  contact sheets. Fresh template deploys are dual-stack, but prod's private network is
  IPv6-only, so also crawl **prod** after the merge.
- Delete throwaway projects when done (`projectDelete`, see `test_deploy.mjs` header).

## 6. Ship

1. Add a section to `UPSTREAM_SYNC.md` (what was ported, decisions, test results), push
   `automation/upstream-sync` and open the PR, or update the open one: title
   `Upstream sync → <short target sha> (<release>)`, body with the ported commits, test
   results, **Decisions for review**, and `Closes #<n>` for the open `upstream-drift` issue.
   Get the maintainer's go-ahead before merging.
   The PR's `Railway template` and `Railway prod` checks show, in their job summaries, the
   published-template diff and the prod changes merging will make; mention anything
   surprising in **Decisions for review**.
2. The sync's work ends at the PR; merging is the maintainer's call, and nothing after it is a
   sync step. On merge, GitHub workflows and Railway roll it out, config before code:
   prod's services wait for CI, so Railway holds their deploys (`WAITING`) until the
   commit's workflows finish, and releases them with the variables as of then. When
   `railway/template.json` changed, `railway-template.yml` publishes it and
   `railway-prod.yml` runs `align_prod.py --apply --redeploy` without waiting for deploys:
   prod's variables, settings and images, generated values for new service-local
   `secret()`s, then redeploys of changed services that have no held deploy (Postgres first).
   A new `secret()` that must match existing state (`STATEFUL`: role passwords,
   `DB_ENC_KEY`, RustFS's key) fails the run by design: set it in prod, then `gh run rerun`.
   Never wait on `WAITING` deploys from a workflow: they're waiting on it. By hand,
   outside CI: `python3 $S/align_prod.py` (plan) → `--apply --redeploy`, and
   `node railway/template.mjs push`.
3. `python3 $S/e2e.py` and the suites against prod (`make_env.py` defaults to prod).
4. The upstream-drift cron closes its issue on its next run once `main` is clean.

## Gotchas

- Railway: the project has PR environments, so always pass prod's environment id (scripts
  default to it). Projects store refs to multi-word services quoted
  (`${{"Supabase Auth".PORT}}`), templates unquoted. `RAILWAY_GIT_*` can't be referenced
  from variables (build-time only). Railway's edge 403s Python's default User-Agent.
- Envoy re-resolves upstreams every 5s; a few 503s right after redeploys are expected.
- `drift.mjs` only reads git objects: the target tag must be fetched into the clone.
- Mirrored-file transforms are the contract. If a sync needs another pgonrails-specific
  change in a mirrored file, add it to the transform (with a comment explaining why), not to
  the file.
