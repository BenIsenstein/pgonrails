FROM caddy:2.11.9

COPY ./Caddyfile /etc/caddy/Caddyfile

# Write the dashboard basic-auth credentials (bcrypt) to a file the Caddyfile imports,
# so they survive `caddy reload`.
CMD ["/bin/sh", "-c", "PROXY_AUTH_HASH=$(caddy hash-password --plaintext \"$PROXY_AUTH_PASSWORD\") && printf '%s %s\\n' \"$PROXY_AUTH_USERNAME\" \"$PROXY_AUTH_HASH\" > /config/dashboard-auth && PROXY_AUTH_PASSWORD=\"$PROXY_AUTH_HASH\" exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile"]
