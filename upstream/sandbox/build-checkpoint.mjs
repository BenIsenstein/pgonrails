#!/usr/bin/env node
// Build (or rebuild) the pgonrails-upstream-sync sandbox checkpoint that upstream-drift
// boots its sync runs from: clones of pgonrails and supabase, upstream/ deps and the
// compose images. No secrets are written to disk; runs get them through sandbox env.
//
//   node --env-file=.env upstream/sandbox/build-checkpoint.mjs
//
// Env: RAILWAY_CRON_PROJECT_TOKEN (project token for the cron-jobs environment),
// GH_PGONRAILS_TOKEN. Rerun whenever the sandbox tooling changes; the cron refreshes the
// clones and images itself on every run.

import { Sandbox } from "railway";

export const CHECKPOINT = "pgonrails-upstream-sync";
export const RESOURCES = { cpu: 8, memoryGB: 16 };

const auth = { token: process.env.RAILWAY_CRON_PROJECT_TOKEN, authType: "project-token" };
const gh = process.env.GH_PGONRAILS_TOKEN;
if (!auth.token || !gh) {
  console.error("RAILWAY_CRON_PROJECT_TOKEN and GH_PGONRAILS_TOKEN are required");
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

  // Reusing the name replaces the previous checkpoint.
  const cp = await sbx.checkpoint(CHECKPOINT);
  console.log(`checkpoint ${cp.key} (${cp.id})`);
} finally {
  await sbx.destroy();
}
