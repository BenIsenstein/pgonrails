#!/usr/bin/env node
// Build the pgonrails-upstream-sync checkpoint from scratch on Railway's current base image
// (new OpenCode, Docker, gh...): clone pgonrails, run update-deps.sh, save as a candidate,
// boot the candidate and verify it, and only then swap it in. No secrets are written to
// disk; runs get them through sandbox env. The monthly cron runs this; run it by hand after
// changing first-time setup (the clone below) or if the checkpoint breaks.
//
//   node --env-file=.env upstream/sandbox/build-checkpoint.mjs
//
// Env: RAILWAY_CRON_PROJECT_TOKEN, GH_PGONRAILS_TOKEN.

import { Sandbox, CHECKPOINT, RESOURCES, REFRESH, railwayAuth, sandboxEnv, run, saveCheckpoint } from "./sandbox.mjs";

const CANDIDATE = `${CHECKPOINT}-candidate`;
const VERIFY = [
  "docker system df",
  "opencode --version",
  "gh --version | head -1",
  "(cd /root/pgonrails/upstream && bun --version)",
  "aws --version",
  "cd /root/pgonrails && docker compose --env-file .env.example build -q && git status --short --branch",
].join(" && ");

const auth = railwayAuth();
const opts = { ...auth, resources: RESOURCES, destroyAfterIdleMinutes: 30, env: sandboxEnv() };

const build = await Sandbox.create(opts);
console.log(`building in sandbox ${build.id}`);
let candidate;
try {
  await run(build, "gh auth setup-git && git clone -q https://github.com/BenIsenstein/pgonrails /root/pgonrails");
  await run(build, REFRESH);
  candidate = await saveCheckpoint(build, CANDIDATE);
} finally {
  await build.destroy();
}

const check = await Sandbox.create(CANDIDATE, opts);
console.log(`verifying in sandbox ${check.id}`);
try {
  await run(check, VERIFY);
} catch (e) {
  await Sandbox.deleteCheckpoint(candidate.id, auth);
  throw new Error(`candidate failed verification, kept the current ${CHECKPOINT}: ${e.message}`);
} finally {
  await check.destroy();
}

for (const c of await Sandbox.checkpoints(auth)) if (c.key === CHECKPOINT) await Sandbox.deleteCheckpoint(c.id, auth);
await Sandbox.renameCheckpoint(candidate.id, CHECKPOINT, auth);
console.log(`swapped in ${CHECKPOINT}`);
