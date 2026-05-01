#!/bin/bash
set -e

# Publish the SpacetimeDB module using the internal (private network) URL
if [ -n "$SPACETIMEDB_INTERNAL_URL" ]; then
  MODULE_NAME="${VITE_MODULE_NAME:-swarm-mmo}"

  # Authenticate with a persistent token (owner identity) or fall back to server-issued login
  if [ -n "$SPACETIMEDB_TOKEN" ]; then
    spacetime login --token "$SPACETIMEDB_TOKEN"
  else
    spacetime login --server-issued-login "$SPACETIMEDB_INTERNAL_URL"
  fi

  echo "Publishing module to $SPACETIMEDB_INTERNAL_URL as $MODULE_NAME..."
  spacetime publish -s "$SPACETIMEDB_INTERNAL_URL" -b ./module.wasm "$MODULE_NAME" --clear-database -y || echo "Warning: publish failed, continuing with server startup"
fi

# Start the Express server
exec npx tsx server.ts
