# AGENTS.md

PG On Rails: self-hosted Supabase as one directory per service (each with a Dockerfile), run
locally with docker compose and deployed to Railway from `railway/template.json`.

## Task Routing

| If you need to...                                              | Read                                         |
|----------------------------------------------------------------|----------------------------------------------|
| Sync with upstream self-hosted Supabase / resolve `upstream-drift` | `.agents/skills/upstream-sync/SKILL.md`   |
| Change or publish the Railway template                         | `README.md` → "Maintaining the template", `railway/template.mjs` |
| Develop or release the `create-pgonrails` CLI                  | `packages/cli/AGENTS.md`                     |
| Work on the frontend (`site/`)                                 | `site/AGENTS.md`                             |

Docker images stay platform-agnostic; Railway-specific behavior belongs in the template.
