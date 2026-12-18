#!/usr/bin/env node
// Deploy railway/template.json into a throwaway Railway project, exactly like create-pgonrails
// (templateDeployV2 + generated HS256 JWT trio), optionally building every repo service from a
// branch. Prints the new project id. Delete it afterwards:
//   python3 -c 'from _railway import gql; gql("mutation($i:String!){ projectDelete(id:$i) }", {"i": "<id>"})'
//
//   node test_deploy.mjs [--branch <git branch>] [--name <project name>]
import { readFileSync } from "node:fs";
import { createHmac, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const TEMPLATE_ID = "f6965ebc-7a84-4cad-8070-c36ee3d4c9fd";
const WORKSPACE_ID = "6b81f102-dec6-4730-87a9-3e17742655e9";
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : undefined; };
const TOKEN = process.env.RAILWAY_API_TOKEN ?? readFileSync(`${REPO}.env`, "utf8").match(/^RAILWAY_API_TOKEN=(.*)$/m)?.[1];

async function gql(query, variables) {
  const res = await fetch("https://backboard.railway.com/graphql/v2", {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

const b64u = (b) => Buffer.from(b).toString("base64url");
const jwt = (secret, payload) => {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" })), p = b64u(JSON.stringify(payload));
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
};
const jwtSecret = randomBytes(20).toString("hex");
const iat = Math.floor(Date.now() / 1000), exp = iat + 5 * 365 * 24 * 3600;

const config = JSON.parse(readFileSync(`${REPO}railway/template.json`, "utf8"));
const services = {};
for (const [id, s] of Object.entries(config.services)) {
  const variables = Object.fromEntries(Object.entries(s.variables ?? {}).map(([k, v]) => [k, { value: v.defaultValue ?? "" }]));
  if (s.name === "Postgres") {
    variables.JWT_SECRET = { value: jwtSecret };
    variables.SUPABASE_ANON_KEY = { value: jwt(jwtSecret, { role: "anon", iss: "supabase", iat, exp }) };
    variables.SUPABASE_SERVICE_KEY = { value: jwt(jwtSecret, { role: "service_role", iss: "supabase", iat, exp }) };
  }
  const source = arg("branch") && s.source.repo ? { ...s.source, branch: arg("branch") } : s.source;
  services[id] = { icon: s.icon, name: s.name, build: s.build, deploy: s.deploy, source, networking: s.networking, volumeMounts: s.volumeMounts, variables };
}

const { templateDeployV2 } = await gql(
  "mutation($input: TemplateDeployV2Input!) { templateDeployV2(input: $input) { projectId } }",
  { input: { templateId: TEMPLATE_ID, workspaceId: WORKSPACE_ID, serializedConfig: { services } } }
);
await gql("mutation($id:String!,$n:String!){ projectUpdate(id:$id, input:{name:$n}){ id } }",
  { id: templateDeployV2.projectId, n: arg("name") ?? "zz-template-test (delete me)" });
console.log(templateDeployV2.projectId);
