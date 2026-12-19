// Shared by build-checkpoint.mjs and the pgonrails-cron-jobs upstream-drift job (which
// imports this from its pgonrails clone), so both create and save sandboxes the same way.

import { Sandbox } from "railway";

export const CHECKPOINT = "pgonrails-upstream-sync";
export const RESOURCES = { cpu: 8, memoryGB: 16 };

export function railwayAuth(token = process.env.RAILWAY_CRON_PROJECT_TOKEN) {
  if (!token) throw new Error("a Railway project token for the cron-jobs environment is required");
  return { token, authType: "project-token" };
}

// Saving now and then fails with "Checkpoint is taking longer than expected. Try again."
// and succeeds right away on retry; retry once. Reusing the name replaces the checkpoint.
export async function saveCheckpoint(sbx, name = CHECKPOINT) {
  try {
    return await sbx.checkpoint(name);
  } catch (e) {
    console.error(`checkpoint save failed (${e.message}); retrying once`);
    return await sbx.checkpoint(name);
  }
}

export { Sandbox };
