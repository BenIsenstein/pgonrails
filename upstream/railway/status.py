#!/usr/bin/env python3
"""Latest deployment per service.  status.py [project] [env] [--wait]
Defaults to prod. --wait polls until nothing is building/deploying."""
import sys, time
from _railway import gql, PROD_PROJECT, PROD_ENV

args = [a for a in sys.argv[1:] if not a.startswith("--")]
P = args[0] if args else PROD_PROJECT
E = args[1] if len(args) > 1 else (PROD_ENV if P == PROD_PROJECT else None)
PENDING = {"BUILDING", "DEPLOYING", "INITIALIZING", "QUEUED", "WAITING"}


def latest():
    inp = {"projectId": P, **({"environmentId": E} if E else {})}
    edges = gql("query($i:DeploymentListInput!){ deployments(first:100, input:$i){ edges { node { status createdAt meta service { name } } } } }",
                {"i": inp})["deployments"]["edges"]
    out = {}
    for e in edges:
        n = e["node"]
        if n["service"]["name"] not in out or n["createdAt"] > out[n["service"]["name"]]["createdAt"]:
            out[n["service"]["name"]] = n
    return out


while True:
    d = latest()
    pending = [n for n in d.values() if n["status"] in PENDING]
    if "--wait" not in sys.argv or not pending:
        break
    time.sleep(15)
for name in sorted(d):
    n = d[name]
    print(f"{name:22} {n['status']:10} {n['createdAt'][:19]} {(n['meta'] or {}).get('commitHash', '')[:7]}")
print(f"pending: {len(pending)}")
