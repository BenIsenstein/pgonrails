#!/usr/bin/env node
// Run upstream/sandbox/pipeline.json (see its $comment). Started by update-deps.sh after it
// fetches, so this file and the steps always come from the commit just fetched.
//
//   node upstream/sandbox/pipeline.mjs [--force]

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const STATE = "/root/.pipeline-state.json";
const force = process.argv.includes("--force");
const { steps } = JSON.parse(readFileSync(new URL("./pipeline.json", import.meta.url), "utf8"));
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};

const key = (step) =>
  createHash("sha256")
    .update(JSON.stringify(step))
    .update(step.inputs.length ? execFileSync("git", ["ls-tree", "-r", "HEAD", "--", ...step.inputs]) : "")
    .digest("hex");

const rows = [];
let failed = false;
for (const step of steps) {
  const hash = step.inputs && key(step);
  if (!force && hash && state[step.name] === hash) {
    rows.push([step.name, "skipped", ""]);
    continue;
  }
  const script = [step.run].flat().join("\n");
  console.log(`--- ${step.name}`);
  const t0 = performance.now();
  const { status } = spawnSync("bash", ["-euo", "pipefail", "-c", script], { stdio: "inherit" });
  const secs = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
  if (status !== 0) {
    rows.push([step.name, `FAILED (exit ${status})`, secs]);
    failed = true;
    break;
  }
  rows.push([step.name, "ran", secs]);
  if (hash) {
    state[step.name] = hash;
    writeFileSync(STATE, JSON.stringify(state, null, 2));
  }
}

const w = Math.max(...rows.map((r) => r[0].length));
console.log(`\npipeline (pgonrails ${execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim()}):`);
for (const [name, result, secs] of rows) console.log(`  ${name.padEnd(w)}  ${result.padEnd(16)} ${secs}`);
process.exit(failed ? 1 : 0);
