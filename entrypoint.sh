#!/bin/bash
set -e

# Publish the SpacetimeDB module using the internal (private network) URL
if [ -n "$SPACETIMEDB_PUBLISH_URL" ]; then
  MODULE_NAME="${VITE_MODULE_NAME:-swarm-mmo}"

  echo "Publishing module to $SPACETIMEDB_PUBLISH_URL as $MODULE_NAME..."
  /root/.local/bin/spacetime publish -s "$SPACETIMEDB_PUBLISH_URL" -b ./module.wasm "$MODULE_NAME" -y || echo "Warning: publish failed, continuing with server startup"
fi

# Start the Express server
exec npx tsx server.ts
