# upstream

Tracks how PG On Rails differs from upstream self-hosted Supabase
([`supabase/supabase` `docker/`](https://github.com/supabase/supabase/tree/master/docker)).

```bash
git clone --bare --filter=blob:none https://github.com/supabase/supabase /tmp/supabase.git
cd upstream && npm install && cd ..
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
The pgonrails-cron-jobs `upstream-drift` job runs this on new releases and files a
GitHub issue with the report.
