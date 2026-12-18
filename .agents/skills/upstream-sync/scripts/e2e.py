#!/usr/bin/env python3
"""End-to-end smoke test of a Railway deploy through Envoy's public URL; cleans up after itself.
e2e.py [project] [env]   (defaults to prod)"""
import base64, json, sys, urllib.error, urllib.request, uuid
from _railway import project, variables, PROD_PROJECT, PROD_ENV

P = sys.argv[1] if len(sys.argv) > 1 else PROD_PROJECT
E, S = project(P, sys.argv[2] if len(sys.argv) > 2 else (PROD_ENV if P == PROD_PROJECT else None))
v = lambda n: variables(P, E, S[n])
pg, envoy, site = v("Postgres"), v("Envoy"), v("Site")
base = "https://" + envoy["RAILWAY_PUBLIC_DOMAIN"]
anon, service = pg["SUPABASE_ANON_KEY"], pg["SUPABASE_SERVICE_KEY"]


def req(method, path, key=None, body=None, headers=None, url=None, raw=False):
    h = {"User-Agent": "pgonrails-upstream-sync", **(headers or {})}
    if key:
        h.update({"apikey": key, "Authorization": f"Bearer {key}"})
    data = None
    if body is not None:
        data = body if raw else json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    r = urllib.request.Request((url or base) + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


s, _ = req("GET", "/auth/v1/health", anon)
check("auth health", s == 200, s)
s, b = req("POST", "/auth/v1/signup", anon, {"email": f"e2e-{uuid.uuid4().hex[:8]}@example.com", "password": "Sup3r-secret-pw!"})
tok = json.loads(b).get("access_token") if s == 200 else None
check("auth signup", tok, s)
claims = json.loads(base64.urlsafe_b64decode(tok.split(".")[1] + "==")) if tok else {}
if tok:
    check("jwt issuer is <envoy>/auth/v1", claims.get("iss") == base + "/auth/v1", claims.get("iss"))
s, _ = req("GET", "/rest/v1/", service)
check("rest openapi (service_role)", s == 200, s)
s, _ = req("GET", "/rest/v1/", anon)
check("rest openapi blocked for anon", s in (401, 403), s)
bucket = f"e2e-{uuid.uuid4().hex[:6]}"
s, b = req("POST", "/storage/v1/bucket", service, {"name": bucket, "id": bucket, "public": False})
check("storage create bucket", s == 200, (s, b[:120]))
s, b = req("POST", f"/storage/v1/object/{bucket}/hello.txt", service, b"hello rustfs", {"Content-Type": "text/plain"}, raw=True)
check("storage upload", s == 200, (s, b[:120]))
s, b = req("GET", f"/storage/v1/object/{bucket}/hello.txt", service)
check("storage download", s == 200 and b == b"hello rustfs", s)
basic = base64.b64encode(f"{envoy['DASHBOARD_USERNAME']}:{envoy['DASHBOARD_PASSWORD']}".encode()).decode()
s, _ = req("GET", "/project/default", headers={"Authorization": f"Basic {basic}"})
check("studio via basic auth", s == 200, s)
s, _ = req("GET", "/project/default")
check("studio rejects no auth", s == 401, s)
s, _ = req("GET", "/", url="https://" + site["RAILWAY_PUBLIC_DOMAIN"])
check("site", s == 200, s)
s, b = req("GET", "/functions/v1/health", anon)
check("edge function health", s == 200, (s, b[:60]))
if tok:
    s, _ = req("DELETE", f"/auth/v1/admin/users/{claims['sub']}", service)
    check("cleanup: delete test user", s == 200, s)
req("DELETE", f"/storage/v1/object/{bucket}/hello.txt", service)
s, _ = req("DELETE", f"/storage/v1/bucket/{bucket}", service)
check("cleanup: delete test bucket", s == 200, s)
print(f"{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
