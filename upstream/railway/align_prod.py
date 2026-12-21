#!/usr/bin/env python3
"""Bring prod's variables, service settings and images in line with railway/template.json.
align_prod.py                       print the plan
align_prod.py --apply               apply it (variables with skipDeploys; services pick them up on next deploy)
align_prod.py --apply --redeploy    then redeploy the changed services: Postgres alone first (it briefly
                                    drops connections), then the rest; fails unless every deploy succeeds

Never overwrites what prod already has for secret()-generated, deployer-supplied or optional
values. Template refs to multi-word services (${{Supabase Auth.PORT}}) are stored quoted in
projects (${{"Supabase Auth".PORT}}), so they're compared in that form."""
import json, re, sys
from _railway import REPO, gql, deploy, project, variables, wait_deployments, PROD_PROJECT, PROD_ENV

APPLY = "--apply" in sys.argv
REDEPLOY = "--redeploy" in sys.argv
if REDEPLOY and not APPLY:
    raise SystemExit("--redeploy needs --apply")
tpl = json.loads((REPO / "railway/template.json").read_text())
_, S = project(PROD_PROJECT, PROD_ENV)


def project_form(val):
    return re.sub(r'\$\{\{([^}".]* [^}".]*)\.([A-Z_]+)\}\}', r'${{"\1".\2}}', val)


def keep_prod(v):
    d = v.get("defaultValue", "")
    return "secret(" in d or v.get("isOptional") or d == ""


def instance(sid):
    return gql("query($s:String!,$e:String!){ serviceInstance(serviceId:$s, environmentId:$e){ preDeployCommand preDeployTimeoutSeconds restartPolicyType restartPolicyMaxRetries watchPatterns startCommand source { image } } }",
               {"s": sid, "e": PROD_ENV})["serviceInstance"]


plan = []
for s in tpl["services"].values():
    sid = S[s["name"]]
    pv = {k: x for k, x in variables(PROD_PROJECT, PROD_ENV, sid, unrendered=True).items() if not k.startswith("RAILWAY_")}
    upserts = {}
    for k, v in s["variables"].items():
        want = project_form(v.get("defaultValue", ""))
        if k in pv and keep_prod(v):
            continue
        if k not in pv and "secret(" in want:
            raise SystemExit(f"{s['name']}.{k}: missing in prod and needs a generated secret; set it by hand")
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
        print(f"   set    {k}: {pv.get(k)!r} -> {v!r}")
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
    names = [p[0] for p in plan]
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
