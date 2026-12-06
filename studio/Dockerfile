FROM supabase/studio:2026.10.12-sha-3699278

COPY ./snippets /app/snippets

# Studio's Edge Functions page lists /app/edge-functions. Locally, docker-compose
# bind-mounts ./functions/functions there, so the editor writes to the repo. A deployed
# Studio can't see the functions/ directory (the build context is studio/), so when
# IS_DEPLOYMENT=true, bake in a read-only copy fetched from GIT_SOURCE_REPO at
# GIT_SOURCE_REF (commit, branch or tag). The shallow, sparse fetch downloads one commit
# and only the files under functions/functions, from any git host.
ARG IS_DEPLOYMENT=false
ARG GIT_SOURCE_REPO
ARG GIT_SOURCE_REF
# Railway exposes the commit being built only as these build args (they can't be
# referenced from service variables), so use them when the generic args are unset.
ARG RAILWAY_GIT_REPO_OWNER
ARG RAILWAY_GIT_REPO_NAME
ARG RAILWAY_GIT_COMMIT_SHA
RUN mkdir -p /app/edge-functions && \
    if [ "$IS_DEPLOYMENT" = "true" ]; then \
      repo="${GIT_SOURCE_REPO:-${RAILWAY_GIT_REPO_OWNER:+https://github.com/$RAILWAY_GIT_REPO_OWNER/$RAILWAY_GIT_REPO_NAME.git}}"; \
      ref="${GIT_SOURCE_REF:-$RAILWAY_GIT_COMMIT_SHA}"; \
      { [ -n "$repo" ] && [ -n "$ref" ] \
        && git init -q /tmp/src \
        && git -C /tmp/src remote add origin "$repo" \
        && git -C /tmp/src sparse-checkout set functions/functions \
        && git -C /tmp/src fetch -q --depth 1 --filter=blob:none origin "$ref" \
        && git -C /tmp/src checkout -q FETCH_HEAD \
        && cp -r /tmp/src/functions/functions/. /app/edge-functions/ \
        && echo "Edge functions copied from $repo@$ref:" && ls /app/edge-functions; } \
      || echo "WARNING: could not fetch edge functions (repo='$repo' ref='$ref'); Studio's Edge Functions page will be empty."; \
      rm -rf /tmp/src; \
    fi
