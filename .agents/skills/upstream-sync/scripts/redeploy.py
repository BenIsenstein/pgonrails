#!/usr/bin/env python3
"""Deploy services from their latest commit with current variables.
redeploy.py "Supabase Auth" PostgREST ...   (prod)
Redeploy Postgres on its own first and wait (status.py --wait): it briefly drops connections."""
import sys
from _railway import gql, project, PROD_PROJECT, PROD_ENV

_, S = project(PROD_PROJECT, PROD_ENV)
for name in sys.argv[1:]:
    print(name, gql("mutation($s:String!,$e:String!){ serviceInstanceDeployV2(serviceId:$s, environmentId:$e) }",
                    {"s": S[name], "e": PROD_ENV})["serviceInstanceDeployV2"])
