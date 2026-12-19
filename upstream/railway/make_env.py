#!/usr/bin/env python3
"""Print a .env for running tests/*.sh against a Railway deploy (contains secrets: write it to a
private temp dir, never the repo).   make_env.py [project] [env] > "$dir/.env"
Then: cd "$dir" && sh <repo>/tests/test-self-hosted.sh "$(grep ^BASE_URL= .env | cut -d= -f2-)" """
import sys
from _railway import project, variables, PROD_PROJECT, PROD_ENV

P = sys.argv[1] if len(sys.argv) > 1 else PROD_PROJECT
E, S = project(P, sys.argv[2] if len(sys.argv) > 2 else (PROD_ENV if P == PROD_PROJECT else None))
pg, en, st = (variables(P, E, S[n]) for n in ("Postgres", "Envoy", "Supabase Storage"))
out = {
    "ANON_KEY": pg["SUPABASE_ANON_KEY"], "SERVICE_ROLE_KEY": pg["SUPABASE_SERVICE_KEY"], "JWT_SECRET": pg["JWT_SECRET"],
    "DB_SUPERUSER_PASSWORD": pg["DB_SUPERUSER_PASSWORD"], "POSTGRES_PASSWORD": pg["DB_SUPERUSER_PASSWORD"],
    "DASHBOARD_USERNAME": en["DASHBOARD_USERNAME"], "DASHBOARD_PASSWORD": en["DASHBOARD_PASSWORD"],
    **{k: pg.get(k, "") for k in ("SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "ANON_KEY_ASYMMETRIC",
                                  "SERVICE_ROLE_KEY_ASYMMETRIC", "JWT_KEYS", "JWT_JWKS")},
    "S3_PROTOCOL_ACCESS_KEY_ID": st["S3_PROTOCOL_ACCESS_KEY_ID"], "S3_PROTOCOL_ACCESS_KEY_SECRET": st["S3_PROTOCOL_ACCESS_KEY_SECRET"],
    "REGION": st["STORAGE_S3_REGION"], "BASE_URL": "https://" + en["RAILWAY_PUBLIC_DOMAIN"],
}
for k, x in out.items():
    print(f"{k}={x}")
