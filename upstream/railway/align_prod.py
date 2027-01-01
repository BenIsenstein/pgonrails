#!/usr/bin/env python3
"""Bring prod's variables, service settings and images in line with railway/template.json.
align_prod.py                       print the plan
align_prod.py --apply               apply it (variables with skipDeploys; services pick them up on next deploy)
align_prod.py --apply --redeploy    then redeploy the changed services: Postgres alone first (it briefly
                                    drops connections), then the rest; fails unless every deploy succeeds.
                                    Skips services whose latest deploy is WAITING (held for CI): Railway
                                    reads variables when it releases a deploy, so it gets the new config.

Never overwrites what prod already has for secret()-generated, deployer-supplied or optional
values. A secret() variable prod lacks is generated like a template deploy would, unless it must
match state outside the variable (STATEFUL): then the run stops so it can be set by hand.
Secret-looking values are never printed. Template refs to multi-word services (${{Supabase Auth.PORT}}) are stored quoted in
projects (${{"Supabase Auth".PORT}}), so they're compared in that form."""
import json, re, secrets, sys
from _railway import REPO, gql, deploy, project, variables, wait_deployments, PROD_PROJECT, PROD_ENV

APPLY = "--apply" in sys.argv
REDEPLOY = "--redeploy" in sys.argv
if REDEPLOY and not APPLY:
    raise SystemExit("--redeploy needs --apply")
# Same test as railway/template.mjs.
SECRET_NAME = re.compile(r"PASSWORD$|_PASS$|SECRET|_KEY$|_KEYS$|KEY_ID$|ENC_KEY")
# Role passwords (set when the database volume was initialized), the Realtime key for rows already
# encrypted, and RustFS's admin key for its existing data: a fresh value would lock services out.
STATEFUL = re.compile(r"^DB_.*PASSWORD$|^DB_ENC_KEY$|^S3_ID$|^S3_SECRET$")
SECRET_FN = re.compile(r'\$\{\{\s*secret\(\s*(\d*)\s*(?:,\s*"([^"]*)"\s*)?\)\s*\}\}')
# Railway's docs give secret()'s default length (32) but not its alphabet; this is the one its
# generated values in prod use.
SECRET_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789-"

tpl = json.loads((REPO / "railway/template.json").read_text())
_, S = project(PROD_PROJECT, PROD_ENV)


def project_form(val):
    return re.sub(r'\$\{\{([^}".]* [^}".]*)\.([A-Z_]+)\}\}', r'${{"\1".\2}}', val)


def generate(val):
    """Evaluate each ${{secret(length, alphabet)}} in a template value, as a template deploy does."""
    return SECRET_FN.sub(lambda m: "".join(secrets.choice(m[2] or SECRET_ALPHABET) for _ in range(int(m[1] or 32))), val)


def show(k, v):
    """A value for the plan output: references are shown, secret-looking literals never are."""
    if v is None or not SECRET_NAME.search(k) or re.fullmatch(r"(\$\{\{[^}]*\}\})+", v):
        return repr(v)
    return "<secret>"


def latest_status(sid):
    d = gql("query($i:DeploymentListInput!){ deployments(first:1, input:$i){ edges { node { status } } } }",
            {"i": {"projectId": PROD_PROJECT, "environmentId": PROD_ENV, "serviceId": sid}})["deployments"]["edges"]
    return d[0]["node"]["status"] if d else None


def keep_prod(v):
    d = v.get("defaultValue", "")
    return "secret(" in d or v.get("isOptional") or d == ""


def instance(sid):
    return gql("query($s:String!,$e:String!){ serviceInstance(serviceId:$s, environmentId:$e){ preDeployCommand preDeployTimeoutSeconds restartPolicyType restartPolicyMaxRetries watchPatterns startCommand source { image } } }",
               {"s": sid, "e": PROD_ENV})["serviceInstance"]


plan, generated = [], set()
for s in tpl["services"].values():
    sid = S[s["name"]]
    pv = {k: x for k, x in variables(PROD_PROJECT, PROD_ENV, sid, unrendered=True).items() if not k.startswith("RAILWAY_")}
    upserts = {}
    for k, v in s["variables"].items():
        want = project_form(v.get("defaultValue", ""))
        if k in pv and keep_prod(v):
            continue
        if k not in pv and "secret(" in want:
            if STATEFUL.search(k):
                raise SystemExit(f"{s['name']}.{k}: missing in prod, and a generated value wouldn't match what it "
                                 "protects (see STATEFUL in align_prod.py); set it in prod by hand, then re-run")
            upserts[k] = generate(want)
            generated.add((s["name"], k))
            continue
        if pv.get(k) != want:
            upserts[k] = want
    deletes = sorted(k for k in pv if k not in s["variables"])
    inst, d, settings = instance(sid), s.get("deploy", {}), {}
    for k in ("preDeployCommand", "preDeployTimeoutSeconds", "restartPolicyType", "restartPolicyMaxRetries", "startCommand"):
        if k in d and inst.get(k) != d[k] and not (k == "preDeployCommand" and not d[k] and not inst.get(k)):
            settings[k] = d[k]
    wp = (s.get("build") or {}).get("watchPatterns")
    if wp and sorted(inst.get("watchPatterns") or []) != sorted(wp):
        settings["watchPatterns"] = wp
    image = (s.get("source") or {}).get("image")
    if image and (inst.get("source") or {}).get("image") != image:
        settings["source"] = {"image": image}
    if upserts or deletes or settings:
        plan.append((s["name"], sid, upserts, deletes, settings, pv, inst))

for name, _, up, dl, st, pv, inst in plan:
    print(f"== {name}")
    for k, v in up.items():
        print(f"   set    {k}: {show(k, pv.get(k))} -> {'<generated secret>' if (name, k) in generated else show(k, v)}")
    for k in dl:
        print(f"   delete {k}")
    for k, v in st.items():
        print(f"   config {k}: {inst.get(k)!r} -> {v!r}")
print(f"{len(plan)} services differ")

if APPLY:
    for name, sid, up, dl, st, _, _ in plan:
        if up:
            gql("mutation($i:VariableCollectionUpsertInput!){ variableCollectionUpsert(input:$i) }",
                {"i": {"projectId": PROD_PROJECT, "environmentId": PROD_ENV, "serviceId": sid, "variables": up, "skipDeploys": True}})
        for k in dl:
            gql("mutation($i:VariableDeleteInput!){ variableDelete(input:$i) }",
                {"i": {"projectId": PROD_PROJECT, "environmentId": PROD_ENV, "serviceId": sid, "name": k}})
        if st:
            gql("mutation($s:String!,$e:String!,$i:ServiceInstanceUpdateInput!){ serviceInstanceUpdate(serviceId:$s, environmentId:$e, input:$i) }",
                {"s": sid, "e": PROD_ENV, "i": st})
        print("applied", name)

if REDEPLOY and plan:
    names = []
    for name, sid, *_ in plan:
        if latest_status(sid) == "WAITING":
            print(f"not redeploying {name}: its deploy held for CI picks up the new config when Railway releases it")
        else:
            names.append(name)
    failed = []
    for group in (["Postgres"] if "Postgres" in names else [], [n for n in names if n != "Postgres"]):
        if not group:
            continue
        ids = {deploy(S[n], PROD_ENV): n for n in group}
        print("redeploying", ", ".join(group))
        for i, st in wait_deployments(list(ids)).items():
            print(f"   {ids[i]}: {st}")
            if st != "SUCCESS":
                failed.append(ids[i])
        if failed:
            raise SystemExit(f"redeploy failed: {', '.join(failed)}")
