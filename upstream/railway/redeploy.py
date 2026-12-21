#!/usr/bin/env python3
"""Deploy services from their latest commit with current variables.
redeploy.py "Supabase Auth" PostgREST ...   (prod)
Redeploy Postgres on its own first and wait (status.py --wait): it briefly drops connections."""
import sys
from _railway import deploy, project, PROD_PROJECT, PROD_ENV

_, S = project(PROD_PROJECT, PROD_ENV)
for name in sys.argv[1:]:
    print(name, deploy(S[name], PROD_ENV))
