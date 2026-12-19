#!/usr/bin/env node
// Build (or rebuild) the pgonrails-upstream-sync sandbox checkpoint that upstream-drift
// boots its sync runs from: clones of pgonrails and supabase, upstream/ deps, the compose
// images and their build cache. No secrets are written to disk; runs get them through
// sandbox env.
//
//   node --env-file=.env upstream/sandbox/build-checkpoint.mjs
//
// Env: RAILWAY_CRON_PROJECT_TOKEN (project token for the cron-jobs environment),
// GH_PGONRAILS_TOKEN. Rerun whenever the sandbox tooling changes; the cron refreshes the
// clones and images itself on every run.

import { Sandbox, CHECKPOINT, RESOURCES, railwayAuth, saveCheckpoint } from "./sandbox.mjs";

const auth = railwayAuth();
const gh = process.env.GH_PGONRAILS_TOKEN;
if (!gh) {
  console.error("GH_PGONRAILS_TOKEN is required");
  process.exit(2);
}

const sbx = await Sandbox.create({ ...auth, resources: RESOURCES, destroyAfterIdleMinutes: 30, env: { GH_TOKEN: gh } });
console.log(`sandbox ${sbx.id}`);
try {
  const run = (cmd) =>
    sbx.exec(cmd, { onStdout: (d) => process.stdout.write(d), onStderr: (d) => process.stderr.write(d) }).then((r) => {
      if (r.exitCode !== 0) throw new Error(`exit ${r.exitCode}: ${cmd}`);
    });
  await run("gh auth setup-git && git clone -q https://github.com/BenIsenstein/pgonrails /root/pgonrails");
  await run("bash /root/pgonrails/upstream/sandbox/update-deps.sh");

  const cp = await saveCheckpoint(sbx);
  console.log(`checkpoint ${cp.key} (${cp.id})`);
} finally {
  await sbx.destroy();
}
