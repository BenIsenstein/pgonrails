#!/usr/bin/env node
// Refresh the pgonrails-upstream-sync checkpoint: boot from it, run update-deps.sh (fetch,
// then the pipeline), save it back. The cron does the same before every sync run.
//
//   node --env-file=.env upstream/sandbox/refresh-checkpoint.mjs
//
// Env: RAILWAY_CRON_PROJECT_TOKEN, GH_PGONRAILS_TOKEN.

import { refreshedSandbox } from "./sandbox.mjs";

const sbx = await refreshedSandbox();
await sbx.destroy();
console.log("refreshed");
