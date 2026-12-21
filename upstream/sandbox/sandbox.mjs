// Shared by the scripts in this directory and the pgonrails-cron-jobs jobs (which import
// this from their pgonrails clone), so a laptop and the cron create, refresh and save
// sandboxes the same way.

import { Sandbox } from "railway";

export const CHECKPOINT = "pgonrails-upstream-sync";
export const RESOURCES = { cpu: 8, memoryGB: 16 };
const REFRESH = "bash /root/pgonrails/upstream/sandbox/update-deps.sh";

export function railwayAuth(token = process.env.RAILWAY_CRON_PROJECT_TOKEN ?? process.env.RAILWAY_TOKEN) {
  if (!token) throw new Error("a Railway project token for the cron-jobs environment is required");
  return { token, authType: "project-token" };
}

export function sandboxEnv(extra = {}) {
  const gh = process.env.GH_PGONRAILS_TOKEN;
  if (!gh) throw new Error("GH_PGONRAILS_TOKEN is required");
  return { GH_TOKEN: gh, ...extra };
}

// Run a command, streaming its output; throw on a non-zero exit.
export async function run(sbx, cmd, opts = {}) {
  const r = await sbx.exec(cmd, { onStdout: (d) => process.stdout.write(d), onStderr: (d) => process.stderr.write(d), ...opts });
  if (r.exitCode !== 0) throw new Error(`exit ${r.exitCode}: ${cmd}`);
  return r;
}

// Saving now and then fails ("Checkpoint is taking longer than expected", HTTP 503) and
// succeeds right away on retry; retry once. Reusing a name replaces that checkpoint.
export async function saveCheckpoint(sbx, name = CHECKPOINT) {
  try {
    return await sbx.checkpoint(name);
  } catch (e) {
    console.error(`checkpoint save failed (${e.message}); retrying once`);
    return await sbx.checkpoint(name);
  }
}

// Boot from the checkpoint, refresh it (update-deps.sh), save it back, and return the live
// sandbox for the caller to use or destroy. A running exec, detached or not, counts as
// activity, so the idle countdown only starts once run.sh exits (it tears everything down).
export async function refreshedSandbox({ auth = railwayAuth(), env = {}, destroyAfterIdleMinutes = 5 } = {}) {
  const sbx = await Sandbox.create(CHECKPOINT, { ...auth, resources: RESOURCES, destroyAfterIdleMinutes, env: sandboxEnv(env) });
  console.log(`sandbox ${sbx.id} (from ${CHECKPOINT})`);
  try {
    await run(sbx, REFRESH);
    await saveCheckpoint(sbx);
    return sbx;
  } catch (e) {
    await sbx.destroy();
    throw e;
  }
}

export { Sandbox, REFRESH };
