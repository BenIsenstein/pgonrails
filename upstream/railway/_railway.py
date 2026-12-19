"""Shared helpers for the upstream-sync scripts: Railway GraphQL with RAILWAY_API_TOKEN
(environment, else the repo's .env)."""
import json, os, pathlib, re, urllib.error, urllib.request

REPO = pathlib.Path(__file__).resolve().parents[2]
PROD_PROJECT = "cd22524a-2d8b-4ec7-8ea5-bedb4df89632"
PROD_ENV = "4f9133fe-f189-4160-944b-45ad5d2f039d"  # the project also has PR environments


def token():
    if os.environ.get("RAILWAY_API_TOKEN"):
        return os.environ["RAILWAY_API_TOKEN"]
    env = REPO / ".env"
    if env.exists():
        m = re.search(r"^RAILWAY_API_TOKEN=(.*)$", env.read_text(), re.M)
        if m:
            return m.group(1).strip().strip('"')
    raise SystemExit("RAILWAY_API_TOKEN not set (environment or repo .env)")


def gql(query, variables=None, endpoint="v2"):
    req = urllib.request.Request(
        f"https://backboard.railway.com/graphql/{endpoint}",
        data=json.dumps({"query": query, "variables": variables or {}}).encode(),
        # Railway's edge rejects Python's default User-Agent with a 403
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json", "User-Agent": "pgonrails-upstream-sync"},
    )
    try:
        with urllib.request.urlopen(req) as r:
            out = json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Railway API {e.code}: {e.read().decode()[:500]}")
    if out.get("errors"):
        raise SystemExit(json.dumps(out["errors"], indent=1))
    return out["data"]


def project(project_id, env_id=None):
    """(environment id, {service name: service id}). Defaults to the first environment."""
    p = gql("query($p:String!){ project(id:$p){ environments { edges { node { id name } } } services { edges { node { id name } } } } }",
            {"p": project_id})["project"]
    envs = p["environments"]["edges"]
    env = env_id or envs[0]["node"]["id"]
    return env, {e["node"]["name"]: e["node"]["id"] for e in p["services"]["edges"]}


def variables(project_id, env_id, service_id, unrendered=False):
    return gql("query($p:String!,$e:String!,$s:String!,$u:Boolean){ variables(projectId:$p, environmentId:$e, serviceId:$s, unrendered:$u) }",
               {"p": project_id, "e": env_id, "s": service_id, "u": unrendered})["variables"]
