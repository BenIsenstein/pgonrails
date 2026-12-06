FROM supabase/studio:2026.10.12-sha-3699278

COPY ./snippets /app/snippets

# Studio's Edge Functions page lists /app/edge-functions. Locally, docker-compose
# bind-mounts ./functions/functions there, so the editor writes to the repo. Deployed
# Studio has no access to the functions/ directory (the build context is studio/), so
# when IS_DEPLOYMENT=true, bake in a read-only copy from the commit being deployed.
# RAILWAY_GIT_* are provided by Railway at build time. Private repos aren't fetched:
# the page then shows no functions instead of failing.
ARG IS_DEPLOYMENT=false
ARG RAILWAY_GIT_REPO_OWNER
ARG RAILWAY_GIT_REPO_NAME
ARG RAILWAY_GIT_COMMIT_SHA
RUN mkdir -p /app/edge-functions && \
    if [ "$IS_DEPLOYMENT" = "true" ]; then \
      node -e ' \
        const { RAILWAY_GIT_REPO_OWNER: o, RAILWAY_GIT_REPO_NAME: r, RAILWAY_GIT_COMMIT_SHA: s } = process.env; \
        const url = `https://codeload.github.com/${o}/${r}/tar.gz/${s}`; \
        fetch(url) \
          .then(async (res) => { \
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`); \
            require("fs").writeFileSync("/tmp/src.tar.gz", Buffer.from(await res.arrayBuffer())); \
          }) \
          .catch((e) => { console.error(e.message); process.exit(1); });' \
      && tar -xzf /tmp/src.tar.gz -C /app/edge-functions --strip-components=3 --wildcards '*/functions/functions/*' \
      && rm /tmp/src.tar.gz \
      && echo "Edge functions copied from ${RAILWAY_GIT_REPO_OWNER}/${RAILWAY_GIT_REPO_NAME}@${RAILWAY_GIT_COMMIT_SHA}:" && ls /app/edge-functions \
      || echo "WARNING: could not fetch edge functions; Studio's Edge Functions page will be empty."; \
    fi
