FROM supabase/edge-runtime:v1.79.2

COPY ./functions /home/deno/functions

ENTRYPOINT edge-runtime start --ip $EDGE_RUNTIME_LISTEN --user-worker-request-idle-timeout 150000 --event-worker /home/deno/functions/main/events --main-service /home/deno/functions/main
