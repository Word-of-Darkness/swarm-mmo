#!/bin/bash
set -e

# Publish the SpacetimeDB module using the internal (private network) URL
if [ -n "$SPACETIMEDB_PUBLISH_URL" ]; then
  MODULE_NAME="${VITE_MODULE_NAME:-swarm-mmo}"

  # Authenticate with a persistent token (owner identity) or fall back to server-issued login
  if [ -n "$SPACETIMEDB_TOKEN" ]; then
    spacetime login --token "$SPACETIMEDB_TOKEN" --server-issued-login "$SPACETIMEDB_PUBLISH_URL"
  else
    spacetime login --server-issued-login "$SPACETIMEDB_PUBLISH_URL"
  fi

  echo "Publishing module to $SPACETIMEDB_PUBLISH_URL as $MODULE_NAME..."
  spacetime publish -s "$SPACETIMEDB_PUBLISH_URL" -b ./module.wasm "$MODULE_NAME" -y || echo "Warning: publish failed, continuing with server startup"
fi

# Start the Express server
exec npx tsx server.ts
