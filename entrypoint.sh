#!/bin/sh
set -eu

# Module name to publish under — same source/default as server.ts (VITE_MODULE_NAME).
MODULE_NAME="${VITE_MODULE_NAME:-swarm-mmo}"

# Both are required to publish the module to the internal SpacetimeDB.
: "${SPACETIMEDB_INTERNAL_URL:?SPACETIMEDB_INTERNAL_URL must be set}"
: "${SPACETIMEDB_TOKEN:?SPACETIMEDB_TOKEN must be set}"

# Authenticate the CLI non-interactively with the service-account token, then publish the
# prebuilt WASM module (built in the Docker image, not here) to the internal SpacetimeDB.
echo "Publishing module '${MODULE_NAME}' to ${SPACETIMEDB_INTERNAL_URL} ..."
spacetime login --token "$SPACETIMEDB_TOKEN"
spacetime publish "$MODULE_NAME" \
  --server "$SPACETIMEDB_INTERNAL_URL" \
  --bin-path module.wasm \
  -y

exec node_modules/.bin/tsx server.ts
