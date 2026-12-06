#!/usr/bin/env node
// Source of truth for the published "PG On Rails" Railway template.
//
//   node railway/template.mjs check   validate railway/template.json (no network)
//   node railway/template.mjs pull    print the published template's config
//   node railway/template.mjs diff    compare railway/template.json with the published config
//   node railway/template.mjs push    validate, then replace the published config
//
// pull/diff/push need RAILWAY_API_TOKEN (an account token for the workspace that owns
// the template). Do NOT regenerate the template from the project ("Generate Template
// from Project" / templateGenerate): Railway drops every literal value, including
// ports and secret() generators, leaving a template that deploys broken services.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TEMPLATE_ID = "f6965ebc-7a84-4cad-8070-c36ee3d4c9fd";
const TEMPLATE_NAME = "PG On Rails";
const WORKSPACE_ID = "6b81f102-dec6-4730-87a9-3e17742655e9";
const CONFIG_PATH = fileURLToPath(new URL("./template.json", import.meta.url));

// Required inputs with no default: the deployer fills them in, or create-pgonrails
// injects them (see buildDeploymentPayload in packages/cli/src/cli.ts).
const DEPLOYER_INPUTS = new Set([
  "Postgres.JWT_SECRET",
  "Postgres.SUPABASE_ANON_KEY",
  "Postgres.SUPABASE_SERVICE_KEY",
]);

const SECRET_NAME = /PASSWORD$|_PASS$|SECRET|_KEY$|_KEYS$|KEY_ID$|ENC_KEY/;
const REF = /\$\{\{\s*([^}]+?)\s*\}\}/g;
const FUNC = /^(secret|randomInt)\(.*\)$/;

export function check(config) {
  const errors = [];
  const services = Object.values(config.services ?? {});
  const byName = new Map(services.map((s) => [s.name, s]));

  for (const svc of services) {
    for (const [key, v] of Object.entries(svc.variables ?? {})) {
      const id = `${svc.name}.${key}`;
      const value = v.defaultValue ?? "";

      if (!v.description) errors.push(`${id}: missing description`);

      if (value === "" && !v.isOptional && !DEPLOYER_INPUTS.has(id)) {
        errors.push(`${id}: required but has no default`);
      }

      if (SECRET_NAME.test(key) && value !== "") {
        const literal = value.replace(REF, "").replace(/[{}\[\]":,\s]|default|keys|supa-storage-/g, "");
        if (literal !== "") errors.push(`${id}: secret-looking variable has a literal value`);
      }

      for (const [, expr] of value.matchAll(REF)) {
        if (FUNC.test(expr)) continue;
        if (expr.startsWith("shared.")) {
          errors.push(`${id}: templates cannot carry shared variables (${expr})`);
          continue;
        }
        const dot = expr.lastIndexOf(".");
        const [target, ref] = dot === -1 ? [svc, expr] : [byName.get(expr.slice(0, dot)), expr.slice(dot + 1)];
        if (!target) {
          errors.push(`${id}: references unknown service in ${expr}`);
        } else if (!ref.startsWith("RAILWAY_") && !(ref in (target.variables ?? {}))) {
          errors.push(`${id}: references undefined variable ${expr}`);
        }
      }
    }
  }
  return errors;
}

async function railway(endpoint, query, variables) {
  const token = process.env.RAILWAY_API_TOKEN;
  if (!token) throw new Error("RAILWAY_API_TOKEN is not set");
  const res = await fetch(`https://backboard.railway.com/graphql/${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(json.errors.map((e) => e.message).join("\n"));
  return json.data;
}

async function pull() {
  const data = await railway("v2", `query($id: String!) { template(id: $id) { serializedConfig } }`, { id: TEMPLATE_ID });
  return data.template.serializedConfig;
}

// Railway doesn't preserve key order, so compare with sorted keys.
const stable = (v) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`
    : JSON.stringify(v);

function flatten(config) {
  const out = {};
  for (const svc of Object.values(config.services ?? {})) {
    const { variables, ...rest } = svc;
    out[`${svc.name} (service)`] = stable(rest);
    for (const [k, v] of Object.entries(variables ?? {})) out[`${svc.name}.${k}`] = stable(v);
  }
  return out;
}

function diff(local, remote) {
  const a = flatten(remote), b = flatten(local);
  const lines = [];
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (a[k] === b[k]) continue;
    if (a[k] !== undefined) lines.push(`- ${k} ${a[k]}`);
    if (b[k] !== undefined) lines.push(`+ ${k} ${b[k]}`);
  }
  return lines;
}

async function main() {
  const cmd = process.argv[2];
  const local = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));

  if (cmd === "check" || cmd === "push") {
    const errors = check(local);
    if (errors.length) {
      console.error(errors.join("\n"));
      process.exit(1);
    }
    console.error(`${CONFIG_PATH}: ok`);
  }

  if (cmd === "pull") {
    console.log(JSON.stringify(await pull(), null, 2));
  } else if (cmd === "diff") {
    const lines = diff(local, await pull());
    console.log(lines.length ? lines.join("\n") : "No differences.");
  } else if (cmd === "push") {
    // Internal API (what the dashboard's template editor uses): the public API has
    // no mutation that updates an existing template's service configuration.
    await railway(
      "internal",
      `mutation($id: String!, $input: TemplateUpsertConfigInput!) { templateUpsertConfig(id: $id, input: $input) { id } }`,
      { id: TEMPLATE_ID, input: { name: TEMPLATE_NAME, workspaceId: WORKSPACE_ID, serializedConfig: local } },
    );
    const remaining = diff(local, await pull());
    if (remaining.length) {
      console.error(`Pushed, but the published config differs:\n${remaining.join("\n")}`);
      process.exit(1);
    }
    console.error(`Pushed to template ${TEMPLATE_ID}.`);
  } else if (cmd !== "check") {
    console.error("usage: node railway/template.mjs <check|pull|diff|push>");
    process.exit(2);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
