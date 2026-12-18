# upstream

Tracks how PG On Rails differs from upstream self-hosted Supabase
([`supabase/supabase` `docker/`](https://github.com/supabase/supabase/tree/master/docker)).

```bash
git clone --bare --filter=blob:none https://github.com/supabase/supabase /tmp/supabase.git
cd upstream && npm install && cd ..
node upstream/drift.mjs --repo /tmp/supabase.git            # newest self-hosted/v* release
node upstream/drift.mjs --repo /tmp/supabase.git --target self-hosted/v0.8.6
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
- **Upstream changes** since the release in `synced.json`, and that range of the changelog.

After porting a release, set `synced.json` to it and re-run until the report is clean.
The pgonrails-cron-jobs `upstream-drift` job runs this on new releases and files a
GitHub issue with the report.
