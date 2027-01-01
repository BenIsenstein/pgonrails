# PG On Rails

This is a Docker Compose setup for self-hosting Supabase. It is compatible with hosting on Railway. It is being closely maintained to support the full self-hosted feature set.

PG On Rails is betting on **TanStack Start** as the full-stack React framework of the future, and now ships a `site` service built with Start!

PG On Rails is **local-first** and provides an amazing developer experience. Run the entire stack locally in a way that is *transparent, configurable, and **versionable in code***. By tracking **every service in its own directory**, we can *co-locate config, app logic and build information (Dockerfile) for each service,* and utilize the modern deployment pattern of **watch paths in monorepos.**

My longterm vision is to make PG On Rails *the best strategy for bootstrapping, building and self-hosting Supabase projects, on the Railway platform and beyond.*

You can now **deploy to Railway with a single command:**

```sh
npx create-pgonrails
```

Prefer to use Railway's web UI?

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/pg-on-rails?referralCode=benisenstein&utm_medium=integration&utm_source=template&utm_campaign=generic)

## Required for local dev

- <a href="https://docs.docker.com/desktop/" target="_blank" rel="noopener noreferrer">Docker Desktop</a>&nbsp;&nbsp;<img src="https://docs.docker.com/assets/images/favicon.svg" alt="description" width="20" height="20" />
- <a href="https://supabase.com/docs/guides/local-development/cli/getting-started" target="_blank" rel="noopener noreferrer">Supabase CLI</a>&nbsp;&nbsp;<img src="https://avatars.githubusercontent.com/u/54469796?s=20" alt="description" width="20" height="20" />

## Get Started

Setup environment and volumes

`./setup-env.sh`

Run the app locally

`docker compose up`

Run with Caddy TLS Proxy

`docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d`

Visit the supabase studio at http://localhost:8000

Visit the frontend site in dev mode at http://localhost:5173

Happy hacking!

## Features

### Sane and simple defaults

Get working on real application features in seconds. We go the extra mile to make default configuration minimal while still covering everything needed to run out-of-the-box. Avoid drowning in config, and opt in to more hackability as needed.

### Add your app logic, deploy seamlessly

Every service gets its own directory, so watchpaths just work. Add new functions, configuration files, migrations, and anything else to a service's repo, commit your work, and Railway (or your CI/CD of choice) will trigger a new build.

### Your frontend, included in the stack

Reduce context-switching and host as much of your stack as possible on the same platform. For TanStack, Django, htmx or any server-rendered frontend, get fast and secure access to Supabase data APIs via the shared internal network.

### Full control over your application

For the hackers. Configure every aspect of your Supabase application and version it in code:
- Email templates
- Third-party auth providers
- Environment variables
- Networking settings
- Railway config-as-code

## Deploy on Railway

1. Visit the [template page](https://railway.com/deploy/pg-on-rails?referralCode=benisenstein&utm_medium=integration&utm_source=template&utm_campaign=generic) for PG On Rails and click "Deploy Now".

2. Use the Supabase self-hosting tool to [generate a JWT secret and keys](https://supabase.com/docs/guides/self-hosting/docker#generate-api-keys) for your project. Add them to the input fields provided by the `Postgres` service.

![Deploy](https://github.com/BenIsenstein/pgonrails-media/blob/main/Deploy_Template_and_Input_JWTs.gif)

3. Wait for the project to deploy.

![Wait For Deployment](https://github.com/BenIsenstein/pgonrails-media/blob/main/Wait_For_Deployment.gif)

4. Eject from the template repo and Railway will create a fork for you on GitHub.

![Eject](https://github.com/BenIsenstein/pgonrails-media/blob/main/Eject.gif)

5. On each service, turn on `Wait For CI` to make CI/CD more targeted.

- `Watch Paths` come preconfigured from the template: each service rebuilds only when its own directory changes (e.g. `/site/**`). `Supabase Studio` also watches `/functions/functions/**`, because it bakes a read-only copy of your edge functions into its image.

![CI and Watch Paths](https://github.com/BenIsenstein/pgonrails-media/blob/main/CI_and_Watch_Paths.gif)

6. Clone your repo and begin building features locally. Push to GitHub and watch Railway CI/CD work wonders!

![Begin Using Your App](https://github.com/BenIsenstein/pgonrails-media/blob/main/Begin_Using_Your_App.gif)

![Use Your App](https://github.com/BenIsenstein/pgonrails-media/blob/main/Use_your_app.gif)

![Use Supabase Studio](https://github.com/BenIsenstein/pgonrails-media/blob/main/Use_Supabase_Studio.gif)

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/pg-on-rails?referralCode=benisenstein&utm_medium=integration&utm_source=template&utm_campaign=generic)

### Direct access to RustFS (opt-in)

`RustFS`, the S3 backend behind Storage, is private by default, on Railway and in docker compose alike. For S3 clients, use Storage's S3 endpoint at `<SUPABASE_PUBLIC_URL>/storage/v1/s3`: it goes through Storage, so access rules apply and Studio sees every object.

To reach RustFS itself (backups, migrations, raw S3 tooling), open the `RustFS` service → Settings → Networking → **Generate Domain** and target port `9000`. Keep in mind:

- Only RustFS's admin key (`S3_ID` / `S3_SECRET` on the `RustFS` service) gets in; anonymous requests are refused. That key is also the one Storage uses, and it can read, change and delete everything, bypassing Storage's access rules.
- Objects written or deleted directly in RustFS don't update Storage's records, so Studio and the Storage API won't match the bucket.
- Use a domain (HTTPS, with TLS at Railway's edge), not a TCP proxy, which would carry S3 traffic unencrypted. Don't expose the console port (`9001`).

Locally, `tests/docker-compose.rustfs.test.yml` publishes the S3 API on port 9100 for `tests/test-s3-backend.sh`.

### Maintaining the template

The published template's configuration lives in [`railway/template.json`](railway/template.json). Edit that file, then:

```bash
node railway/template.mjs check   # validate references, defaults, descriptions, no literal secrets
node railway/template.mjs diff    # compare with the published template (needs RAILWAY_API_TOKEN)
node railway/template.mjs push    # replace the published template's configuration
```

Merging to `main` does this for you. When `railway/template.json` changes, two GitHub workflows run with the `RAILWAY_API_TOKEN` repo secret:

- [`railway-template.yml`](.github/workflows/railway-template.yml) publishes it (`template.mjs push`).
- [`railway-prod.yml`](.github/workflows/railway-prod.yml) brings the example project's prod environment in line with it (`upstream/railway/align_prod.py --apply --redeploy`). It sets and deletes variables, updates deploy settings and images, and redeploys the services that changed, Postgres first.

Config goes in before code. Prod's services have Railway's "Wait for CI" on, so the deploys a merge triggers wait (`WAITING`) until the commit's workflows finish. Railway reads a deploy's variables when it releases it, so those deploys start with the new config. `railway-prod.yml` therefore never waits on them, and only redeploys changed services that have no held deploy of their own.

A `secret()` variable that prod doesn't have yet is generated the way a template deploy would. The exceptions are values that must match existing state, such as database role passwords, Realtime's `DB_ENC_KEY` and RustFS's admin key (`STATEFUL` in `align_prod.py`). Those fail the run; set them in prod by hand and re-run. Secret values never appear in the output.

On a pull request that changes the template, both workflows post a preview to the job summary: the diff against the published template, and the prod changes merging would make.

Don't regenerate the template from a project: Railway's "Generate Template from Project" drops every literal value, including ports and `secret()` generators.

Railway templates can't carry shared variables, so each value used by more than one service has a single owner and everything else references it:

- `Postgres` owns the database passwords, `JWT_SECRET` and the API keys (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY`, and the opt-in `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY`)
- `Envoy` owns the gateway URLs (`SUPABASE_PUBLIC_URL`, `SUPABASE_PRIVATE_URL`)
- `RustFS` owns the S3 credentials, bucket name and `S3_ENDPOINT`
- `Postgres Meta` owns `CRYPTO_KEY`, `PostgREST` owns `PGRST_DB_SCHEMAS`, `Site` owns `SITE_URL`, `Supabase Auth` owns the password reauthentication flag

Secrets are generated per deploy with `${{secret()}}`. The only inputs a deployer must provide are the three JWT values on `Postgres`, which `npx create-pgonrails` generates for you.

Railway starts every service at once; references don't order deploys. Services that can't start without a dependency wait for it in a Railway pre-deploy command, which runs in the service's own image on the private network before the new deployment starts. `Supabase Auth`, `Supabase Storage` and `Supabase Realtime` wait for `Postgres`, and `Site` waits for `Supabase Storage` (`WAIT_HOST` / `WAIT_PORT`). The Docker images stay platform-agnostic: docker compose uses `depends_on` instead.

## Frontend included with seamless dev mode

We included a frontend app in the stack and named it `site`. The frontend site is a TanStack Start app built with `TanStack Start`, `tailwindCSS` and `shadcn/ui`. It includes basic auth functionality so you can begin building user experiences out of the box.

### Security note (Next.js)

Some deployment platforms (including Railway) run dependency vulnerability scans as part of the build. If you see a failure referencing `CVE-2025-55184` / `GHSA-mwv6-3258-q52c`, and you're continuing to use a NextJS frontend, the fix is to ensure the `site` app uses a patched `next` version:

- `site/package.json` should be `next >= 15.5.9`
- Then re-generate the lockfile from the `site` directory: `npm install`

### Separate Dockerfiles for development and deployment

The project is setup so that running the Docker Compose stack locally **runs the site in dev mode**. See how this is possible in `docker-compose.yml`:

```yml
  services:
    site:
      build:
        context: ./site
        dockerfile: dev.Dockerfile
      volumes:
        - ./site:/app
```

The local development experience, which runs on Docker Compose, points to a `dev.Dockerfile` in the `site` repo. This dockerfile runs the vite dev server. For production, however, Railway looks for a `Dockerfile` by default (no `dev` prefix), and will deploy using the `Dockerfile` which builds and serves the optimized site.

The other strategy which enables smooth local development inside Docker, is mounting the entire `site` directory as a volume inside the dev container (`volumes: - ./site:/app`). This exposes the codebase from your local filesystem inside the container, where the dev server can pick up any changes and deliver that hot-reload experience we all love.

## Set up DB migration GitHub action

By default, the `Site` service runs its DB migrations on startup:

`ENTRYPOINT supabase db push ... && node server.js`

This way, the example web app is usable from the moment you deploy. However it's understandable if you'd rather move this function into a GitHub action. The code for that GitHub action is already included! Check it out in the `.github/workflows`. All you have to do is add a `DB_URL` secret to the Actions secrets for the repo, and it'll automatically run whenever new migrations are added to the `/site/supabase/migrations` folder.

1. Copy the `DB_PUBLIC_CONNECTION_STRING` from the `Postgres` service.

2. Visit your new repo and add the `DB_URL` secret to GitHub Actions secrets.

3. Manually run the DB migrations action.

![GH Action Migrate DB](https://github.com/BenIsenstein/pgonrails-media/blob/main/Add_GH_Actions_Secret_and_Run_Migrations.gif)

## No mail server yet, no problem

By default, mailing is disabled. Once a user signs up with their email and password, their email is "auto-confirmed" by the auth server and they are signed in.

## Setup mailing fast

The auth server requires an SMTP server to send transactional emails. In my experience, the quickest way to get up and running in both **local** and **non-production cloud** environments, is through a gmail account with an app password.

Log in to the Google account you want all transactional emails to come from. Visit the following link to [create a Google app password.](https://myaccount.google.com/u/4/apppasswords)

Make sure the email signup and SMTP environment variables are set:

```Dotenv
    GOTRUE_MAILER_AUTOCONFIRM=false
    GOTRUE_SMTP_ADMIN_EMAIL=johndoe@gmail.com
    GOTRUE_SMTP_USER=myapp@gmail.com
    GOTRUE_SMTP_PASS="abcd efgh ijkl mnop"
    GOTRUE_SMTP_HOST=smtp.gmail.com
    GOTRUE_SMTP_PORT=587
    GOTRUE_SMTP_SENDER_NAME: "PG On Rails"
```

**NOTE** - SMTP traffic on Railway is only allowed for the Pro Plan and above.
