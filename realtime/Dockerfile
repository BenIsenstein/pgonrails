FROM supabase/realtime:v2.190.20

# Generates an ephemeral Erlang cookie when RELEASE_COOKIE is unset, then chains to
# the image's own entrypoint (tini + /app/run.sh).
COPY ./docker-entrypoint.sh /docker-entrypoint.sh

ENTRYPOINT ["/bin/sh", "/docker-entrypoint.sh"]
CMD ["/app/bin/server"]
