# AGENTS.md

`create-pgonrails` (npm): deploys the published "PG On Rails" Railway template (`TEMPLATE_ID` in `src/cli.ts`) with freshly generated JWT keys, ejects it to the user's GitHub, and re-applies the template's watch patterns. Single file: `src/cli.ts`; tests in `src/cli.test.ts`.

## Develop

Bun isn't necessarily installed globally; `npx -y bun …` works.

```sh
bun install
bun test            # unit tests (buildDeploymentPayload, JWT generation, arg parsing)
bun run dev         # run from source; --dry-run prints the plan without deploying
bun run build       # dist/cli.js (what npm ships)
```

The CLI reads the template config live from Railway, so it's coupled to `railway/template.json`:
- `buildDeploymentPayload` forwards each service's `icon`, `name`, `build`, `deploy`, `source`, `networking`, `volumeMounts` and variables. If the template gains a new service-level key that must survive the deploy, add it here (and to the "preserves service metadata" test).
- Only the `Postgres` JWT trio is injected (`JWT_SECRET`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY`). Everything else comes from template defaults.
- If the template is ever replaced by a new one, update `TEMPLATE_ID` and the templateId test, then release. 1.0.0 silently broke when the old template was unpublished.

## When to bump the version

Releasing is only needed when the published behavior changes (`src/` or the template contract above), not for template-only changes, which the CLI picks up at runtime.

- Patch: bug fixes.
- Minor: new behavior or compatibility with new template/Railway features.
- Major: breaking changes to flags or the deploy flow.

## How to publish

Never `npm publish` locally. The account requires 2FA on every write, so a local publish needs the maintainer to approve it in a browser. CI publishes with npm trusted publishing (OIDC: no token, no 2FA, provenance attached) via `.github/workflows/publish-cli.yml`:

1. Bump `version` in `package.json` on a branch, PR, merge to `main` (`main` requires a PR).
2. From up-to-date `main`: `git tag cli-v<version> && git push origin cli-v<version>`.
3. Watch the "Publish CLI" run in GitHub Actions. It fails if the tag doesn't match `package.json`, then installs with `--frozen-lockfile`, runs `bun test`, and `npm publish` (its `prepublishOnly` builds `dist/`).

The trusted publisher on npmjs.com is pinned to repo `BenIsenstein/pgonrails`, workflow filename `publish-cli.yml` (no environment, allowed action `npm publish` only). Renaming or moving the workflow breaks publishing until those settings are updated.

Verify a release with a fresh npm cache (the Agent Canvas sandbox's shared cache can serve a stale package list):

```sh
npm view create-pgonrails dist-tags --prefer-online
cd "$(mktemp -d)" && npm i --no-save --cache "$(mktemp -d)" create-pgonrails@<version>
```
