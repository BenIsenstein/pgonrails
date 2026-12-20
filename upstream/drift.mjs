#!/usr/bin/env node
// Report drift between PG On Rails and upstream self-hosted Supabase (supabase/supabase docker/).
//
//   node upstream/drift.mjs --repo <path to a supabase/supabase clone> [--target <ref>] [--write]
//
// The clone can be bare and blobless. --target is any ref or commit SHA in the clone (e.g. a
// supabase/supabase master commit) and defaults to the newest self-hosted/v* tag. The
// baseline is upstream/synced.json's `commit` (falling back to its `release` tag). Prints a
// Markdown report and exits 1 when anything needs attention:
//   - mirrored files that no longer equal transform(upstream) (see MIRRORS)
//   - upstream env vars missing from our compose files (minus upstream/allowlist.json)
//   - image versions that differ from our Dockerfiles
//   - upstream commits and files changed since the baseline, plus the CHANGELOG.md additions
//
// --write regenerates out-of-sync mirrored files as transform(upstream) instead of only
// reporting them (review the git diff afterwards).
//
// After porting, set upstream/synced.json to the values the report header prints for the
// target (`commit`, and `release`: the newest release the target contains) and re-run until
// it exits 0.

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, statSync, writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);
const WRITE = process.argv.includes("--write");
// Exit 1 means drift; a crash must not look like it.
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(2);
});
if (!args.repo) {
  console.error("usage: node upstream/drift.mjs --repo <supabase clone> [--target <ref>] [--write]");
  process.exit(2);
}

const git = (...a) => execFileSync("git", ["--git-dir", gitDir(args.repo), ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
function gitDir(p) {
  return existsSync(join(p, ".git")) ? join(p, ".git") : p;
}
const show = (ref, path) => {
  try {
    return git("show", `${ref}:docker/${path}`);
  } catch {
    return null;
  }
};
const lsTree = (ref, path) =>
  git("ls-tree", "-r", "--name-only", ref, `docker/${path}`).split("\n").filter(Boolean).map((p) => p.replace(/^docker\//, ""));
const ours = (path) => (existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8") : null);

const synced = JSON.parse(readFileSync(join(ROOT, "upstream/synced.json"), "utf8"));
const allowlist = JSON.parse(readFileSync(join(ROOT, "upstream/allowlist.json"), "utf8"));
const rev = (ref) => {
  try {
    return git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`).trim();
  } catch {
    console.error(`unknown upstream ref: ${ref} (fetch it into ${args.repo} first)`);
    process.exit(2);
  }
};
const short = (sha) => sha.slice(0, 10);
const targetRef =
  args.target ??
  git("tag", "-l", "self-hosted/v*", "--sort=-v:refname").split("\n").filter(Boolean)[0];
const baseline = rev(synced.commit ?? `self-hosted/v${synced.release}`);
const target = rev(targetRef);
// The newest release the target contains. A shallow clone (the cron fetches only the range)
// may not reach back to any release tag; fall back to the synced release.
let targetRelease = synced.release;
try {
  targetRelease = git("describe", "--tags", "--abbrev=0", "--match", "self-hosted/v*", target)
    .trim()
    .replace("self-hosted/v", "");
} catch {}
let isAncestor = true;
try {
  git("merge-base", "--is-ancestor", baseline, target);
} catch {
  isAncestor = false;
}

// ---------------------------------------------------------------------------
// Mirrored files: ours must equal transform(upstream), byte for byte.
// ---------------------------------------------------------------------------

const identity = (s) => s;

// Realtime reads its tenant from the Host header; Railway's private hostname differs.
// The listener binds dual-stack like every other pgonrails service: Railway private networks
// in older environments are IPv6-only, so an IPv4-only gateway is unreachable from Studio,
// Site and Edge Functions there.
const ldsTransform = (s) =>
  s
    .replaceAll("host_rewrite_literal: realtime-dev.supabase-realtime", "host_rewrite_literal: ${REALTIME_HOST}")
    .replace(
      "      socket_address:\n        address: 0.0.0.0\n        port_value: 8000\n",
      '      socket_address:\n        address: "::"\n        port_value: 8000\n        ipv4_compat: true\n'
    );

const SERVICES = {
  auth: ["AUTH", "9999"],
  rest: ["REST", "3000"],
  realtime: ["REALTIME", "4000"],
  storage: ["STORAGE", "5000"],
  functions: ["FUNCTIONS", "9000"],
  meta: ["META", "8080"],
  studio: ["STUDIO", "3000"],
};

// Envoy clusters resolve service hosts/ports from env (substituted by envoy/docker-entrypoint.sh).
const cdsTransform = (s) => {
  for (const [host, [v, port]] of Object.entries(SERVICES)) {
    s = s.replace(
      new RegExp(`(\\n\\s+address: )${host}(\\n\\s+port_value: )${port}\\n`, "g"),
      `$1\${${v}_HOST}$2\${${v}_PORT}\n`
    );
  }
  return s;
};

// Kong upstream URLs come from env (substituted by kong/kong-entrypoint.sh); comments untouched.
const KONG_HOSTS = {
  "auth:9999": "$AUTH_HOST:$AUTH_PORT",
  "rest:3000": "$REST_HOST:$REST_PORT",
  "realtime-dev.supabase-realtime:4000": "$REALTIME_HOST:$REALTIME_PORT",
  "storage:5000": "$STORAGE_HOST:$STORAGE_PORT",
  "functions:9000": "$FUNCTIONS_HOST:$FUNCTIONS_PORT",
  "meta:8080": "$META_HOST:$META_PORT",
  "studio:3000": "$STUDIO_HOST:$STUDIO_PORT",
  "analytics:4000": "$ANALYTICS_HOST:$ANALYTICS_PORT",
};
const kongTransform = (s) =>
  s
    .split("\n")
    .map((line) => {
      if (line.trimStart().startsWith("#") || line.includes("_comment:")) return line;
      for (const [from, to] of Object.entries(KONG_HOSTS)) {
        line = line.replace(new RegExp(`http://${from.replaceAll(".", "\\.")}\\b`, "g"), `http://${to}`);
      }
      return line;
    })
    .join("\n");

// Vector: listen address and analytics URL from env, our container names, substring routing.
const vectorTransform = (s) => {
  s = s.replace("  address: 0.0.0.0:9001", '  address: "${VECTOR_LISTEN}:${VECTOR_PORT}"');
  s = s.replace(
    "      - supabase-vector\n",
    "      - pgonrails-vector-01\n" +
      "      # - supabase-vector\n" +
      "      #\n" +
      "      # *NOTE: vector container name might differ if you changed your project name in docker-compose.yml.\n" +
      "      # Please check Docker Desktop for the vector container name.\n" +
      "      # This is a no-op and no big deal though, just more throughput going into vector.\n"
  );
  const routes = { kong: 'contains(string!(.appname), "kong") || contains(string!(.appname), "envoy")' };
  for (const svc of ["auth", "rest", "realtime", "storage", "functions", "db"]) {
    routes[svc] = `contains(string!(.appname), "${svc}")`;
  }
  for (const [svc, cond] of Object.entries(routes)) {
    s = s.replace(new RegExp(`^(\\s+${svc}: )'\\.appname == .*'$`, "m"), `$1'${cond}'`);
  }
  return s.replaceAll("http://analytics:4000/", "http://${ANALYTICS_HOST}:${ANALYTICS_PORT}/");
};

// pgonrails gives each database role its own password instead of sharing POSTGRES_PASSWORD.
const ROLE_PASSWORDS = {
  authenticator: "DB_AUTHENTICATOR_PASSWORD",
  pgbouncer: "DB_PGBOUNCER_PASSWORD",
  supabase_auth_admin: "DB_AUTH_PASSWORD",
  supabase_functions_admin: "DB_WEBHOOKS_PASSWORD",
  supabase_storage_admin: "DB_STORAGE_PASSWORD",
};
const psqlVar = (env) => env.replace(/^DB_/, "").toLowerCase();
const rolesTransform = (s) => {
  s = s.replace(
    '\\set pgpass `echo "$POSTGRES_PASSWORD"`\n',
    Object.values(ROLE_PASSWORDS).map((env) => `\\set ${psqlVar(env)} \`echo "$${env}"\`\n`).join("")
  );
  for (const [role, env] of Object.entries(ROLE_PASSWORDS)) {
    s = s.replace(`ALTER USER ${role} WITH PASSWORD :'pgpass';`, `ALTER USER ${role} WITH PASSWORD :'${psqlVar(env)}';`);
  }
  return s;
};

const MIRRORS = [
  ["envoy/lds.template.yaml", "volumes/api/envoy/lds.template.yaml", ldsTransform],
  ["envoy/cds.template.yaml", "volumes/api/envoy/cds.yaml", cdsTransform],
  ["envoy/envoy.yaml", "volumes/api/envoy/envoy.yaml", identity],
  ["kong/kong.yml", "volumes/api/kong.yml", kongTransform],
  ["vector/vector.yml", "volumes/logs/vector.yml", vectorTransform],
  ["realtime/docker-entrypoint.sh", "volumes/realtime/docker-entrypoint.sh", identity],
  ["caddy/Caddyfile", "volumes/proxy/caddy/Caddyfile", identity],
  ["functions/functions/deno.jsonc", "volumes/functions/deno.jsonc", identity],
  ["functions/functions/hello/index.ts", "volumes/functions/hello/index.ts", identity],
  ...["jwt", "logs", "realtime", "_supabase", "webhooks", "privileges"].map((f) => [`db/scripts/${f}.sql`, `volumes/db/${f}.sql`, identity]),
  ["db/scripts/roles.sql", "volumes/db/roles.sql", rolesTransform],
  // The main worker directory is mirrored file by file (see below).
];

function unifiedDiff(a, b, label) {
  const dir = mkdtempSync(join(tmpdir(), "drift-"));
  writeFileSync(join(dir, "expected"), a ?? "");
  writeFileSync(join(dir, "ours"), b ?? "");
  try {
    execFileSync("diff", ["-u", "--label", `${label} (upstream, transformed)`, "--label", `${label} (pgonrails)`, join(dir, "expected"), join(dir, "ours")], { encoding: "utf8" });
    return "";
  } catch (e) {
    return e.stdout;
  }
}

const report = [];
let drift = false;
const section = (title, lines) => {
  if (!lines.length) return;
  report.push(`## ${title}`, "", ...lines, "");
};

const mirrorLines = [];
const mirrors = [...MIRRORS];
const mainFiles = lsTree(target, "volumes/functions/main");
for (const f of mainFiles) mirrors.push([`functions/functions/${f.replace("volumes/functions/", "")}`, f, identity]);
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
for (const f of walk(join(ROOT, "functions/functions/main"))) {
  const rel = relative(ROOT, f);
  if (!mirrors.some(([o]) => o === rel)) {
    mirrorLines.push(`- \`${rel}\` exists here but not upstream`);
    drift = true;
  }
}
for (const [ourPath, upPath, transform] of mirrors) {
  const up = show(target, upPath);
  if (up === null) {
    mirrorLines.push(`- \`${ourPath}\`: upstream \`${upPath}\` no longer exists`);
    drift = true;
    continue;
  }
  const d = unifiedDiff(transform(up), ours(ourPath), ourPath);
  if (d && WRITE) {
    mkdirSync(dirname(join(ROOT, ourPath)), { recursive: true });
    writeFileSync(join(ROOT, ourPath), transform(up));
    mirrorLines.push(`- \`${ourPath}\` ← \`${upPath}\`: regenerated`);
  } else if (d) {
    drift = true;
    mirrorLines.push(`- \`${ourPath}\` ← \`${upPath}\``, "", "```diff", d.trimEnd(), "```", "");
  }
}
section("Mirrored files out of sync", mirrorLines);

// ---------------------------------------------------------------------------
// Compose: env vars and images.
// ---------------------------------------------------------------------------

const tag = (name, kind) => new yaml.Type(name, { kind, construct: (d) => d });
const schema = yaml.DEFAULT_SCHEMA.extend(
  ["!reset", "!override"].flatMap((n) => [tag(n, "sequence"), tag(n, "mapping"), tag(n, "scalar")])
);
const loadCompose = (text) => (text ? yaml.load(text, { schema })?.services ?? {} : {});
const envKeys = (svc) => {
  const e = svc?.environment ?? {};
  return new Set(Array.isArray(e) ? e.map((x) => x.split("=")[0]) : Object.keys(e));
};
// Opt-in settings upstream ships commented out with no space after `#`
// (`#SUPABASE_JWKS: ...`, uncommented by utils/add-new-auth-keys.sh) are invisible
// to YAML, so read them from the text inside the service's block. Spaced comments
// (`# KEY: ...`) are documentation examples, not drift-managed opt-in settings.
const commentedEnvKeys = (text, svc) => {
  const keys = new Set();
  let inSvc = false;
  for (const line of (text ?? "").split("\n")) {
    const serviceKey = line.match(/^ {2}([\w.-]+):/);
    if (serviceKey) inSvc = serviceKey[1] === svc;
    const m = inSvc && line.match(/^\s+#([A-Z][A-Z0-9_]*):/);
    if (m) keys.add(m[1]);
  }
  return keys;
};

// [upstream compose file, upstream service, our compose file, our service, our Dockerfile dir]
const COMPOSE = [
  ...["studio", "auth", "rest", "realtime", "storage", "imgproxy", "meta", "functions", "db"].map((s) => [
    "docker-compose.yml", s, "docker-compose.yml", s, s,
  ]),
  ["docker-compose.yml", "api-gw", "docker-compose.yml", "api-gw", "envoy"],
  ["docker-compose.rustfs.yml", "rustfs", "docker-compose.yml", "rustfs", "rustfs"],
  ["docker-compose.pgbouncer.yml", "pgbouncer", "docker-compose.yml", "pgbouncer", "pgbouncer"],
  ["docker-compose.kong.yml", "api-gw", "docker-compose.kong.yml", "api-gw", "kong"],
  ["docker-compose.logs.yml", "analytics", "docker-compose.logs.yml", "analytics", "analytics"],
  ["docker-compose.logs.yml", "vector", "docker-compose.logs.yml", "vector", "vector"],
  ["docker-compose.caddy.yml", "caddy", "docker-compose.caddy.yml", "caddy", "caddy"],
];

const envLines = [];
const imageLines = [];
// pgonrails pins every image exactly, so a more exact version of an upstream floating tag
// (ours `caddy:2.11.9` for upstream `caddy:2`, or any tag for an untagged upstream image)
// is in sync.
function satisfies(ours, upstream) {
  if (!ours || ours === upstream) return ours === upstream;
  const [upRepo, upTag] = upstream.split(/:(?=[^/]*$)/);
  const [ourRepo, ourTag] = ours.split(/:(?=[^/]*$)/);
  return ourRepo === upRepo && (upTag === undefined || !!ourTag?.startsWith(`${upTag}.`));
}
const upCache = {};
const ourCache = {};
const upText = {};
const ourText = {};
for (const [upFile, upSvc, ourFile, ourSvc, dir] of COMPOSE) {
  const up = (upCache[upFile] ??= loadCompose(show(target, upFile)))[upSvc];
  const base = loadCompose(show(baseline, upFile))[upSvc];
  const mine = (ourCache[ourFile] ??= loadCompose(ours(ourFile)))[ourSvc];
  if (!up) continue;

  const upKeys = envKeys(up);
  const baseKeys = envKeys(base);
  const ourKeys = envKeys(mine);
  const allowed = allowlist[`${upFile}:${upSvc}`] ?? {};
  const missing = [...upKeys].filter((k) => !ourKeys.has(k) && !(k in allowed));
  const ourCommented = commentedEnvKeys((ourText[ourFile] ??= ours(ourFile)), ourSvc);
  const missingOptIn = [...commentedEnvKeys((upText[upFile] ??= show(target, upFile)), upSvc)].filter(
    (k) => !ourKeys.has(k) && !ourCommented.has(k) && !(k in allowed)
  );
  if (missingOptIn.length) {
    drift = true;
    envLines.push(
      `- \`${upFile}\` **${upSvc}** → ours \`${ourFile}\` **${ourSvc}**: missing commented-out (opt-in) ${missingOptIn.map((k) => `\`${k}\``).join(", ")}`
    );
  }
  const added = [...upKeys].filter((k) => !baseKeys.has(k));
  const removed = [...baseKeys].filter((k) => !upKeys.has(k));
  if (missing.length) {
    drift = true;
    envLines.push(`- \`${upFile}\` **${upSvc}** → ours \`${ourFile}\` **${ourSvc}**: missing ${missing.map((k) => `\`${k}\``).join(", ")}`);
  }
  if (added.length || removed.length) {
    envLines.push(
      `- \`${upFile}\` **${upSvc}** since ${short(baseline)}: ` +
        [added.length && `added ${added.map((k) => `\`${k}\``).join(", ")}`, removed.length && `removed ${removed.map((k) => `\`${k}\``).join(", ")}`]
          .filter(Boolean)
          .join("; ")
    );
  }

  if (up.image) {
    const from = (ours(`${dir}/Dockerfile`) ?? "").match(/^FROM\s+(\S+)/m)?.[1];
    if (!satisfies(from, up.image)) {
      drift = true;
      imageLines.push(`- \`${dir}/Dockerfile\`: \`${from}\` → upstream \`${up.image}\``);
    }
  }
}
section("Compose environment", envLines);
section("Image versions", imageLines);

// ---------------------------------------------------------------------------
// Everything upstream changed since the baseline (review list).
// ---------------------------------------------------------------------------

const commits = git("log", "--format=- %h %s", `${baseline}..${target}`, "--", "docker").split("\n").filter(Boolean);
section(`Upstream commits ${short(baseline)}..${short(target)} touching docker/`, commits);

const changed = git("diff", "--name-status", baseline, target, "--", "docker").split("\n").filter(Boolean);
section(
  `Upstream changes ${short(baseline)} → ${short(target)}`,
  changed.map((l) => {
    const [status, path] = l.split("\t");
    return `- ${status} \`${path}\``;
  })
);
if (baseline !== target && changed.length) drift = true;

// CHANGELOG.md lines added since the baseline (works between any two commits, not just releases).
const changelog = git("diff", "-U0", baseline, target, "--", "docker/CHANGELOG.md")
  .split("\n")
  .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
  .map((l) => l.slice(1));
if (changelog.length) section("Changelog additions", [changelog.join("\n").trim()]);

console.log(`# Upstream drift: pgonrails vs ${targetRef}\n`);
console.log(`- Synced: \`${synced.commit ?? "(none)"}\` (release ${synced.release})`);
console.log(`- Target: \`${target}\` (release ${targetRelease})`);
if (!isAncestor) console.log(`- **Warning:** the synced commit is not an ancestor of the target; the change lists may include reverts.`);
console.log();
console.log(report.length ? report.join("\n") : "No drift.");
process.exit(drift ? 1 : 0);
