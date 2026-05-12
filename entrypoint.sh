#!/bin/bash
set -e

# Publish the SpacetimeDB module using the internal (private network) URL
if [ -n "$SPACETIMEDB_INTERNAL_URL" ]; then
  MODULE_NAME="${VITE_MODULE_NAME:-swarm-mmo}"

  # Authenticate with a persistent token (owner identity) or fall back to server-issued login
  TOKEN_FILE="/data/.spacetimedb_token"
  if [ -n "$SPACETIMEDB_TOKEN" ]; then
    spacetime login --token "$SPACETIMEDB_TOKEN"
  elif [ -f "$TOKEN_FILE" ]; then
    # Reuse token from a previous deploy (persisted on volume)
    spacetime login --token "$(cat "$TOKEN_FILE")"
  else
    spacetime login --server-issued-login "$SPACETIMEDB_INTERNAL_URL"
    # Persist the newly issued token to the volume for future deploys
    if [ -d "/data" ]; then
      grep '^spacetimedb_token' ~/.config/spacetime/cli.toml | head -1 | sed 's/.*= *"\(.*\)"/\1/' > "$TOKEN_FILE"
    fi
  fi

  DELETE_FLAG="--delete-data=never"
  if [ "$DELETE_DATA" = "always" ]; then
    DELETE_FLAG="--delete-data=always"
  elif [ "$DELETE_DATA" = "on-conflict" ]; then
    DELETE_FLAG="--delete-data=on-conflict"
  fi

  # If DELETE_DB is set, delete the existing database first to reset ownership
  if [ "$DELETE_DB" = "true" ]; then
    echo "Deleting existing database $MODULE_NAME..."
    spacetime delete -s "$SPACETIMEDB_INTERNAL_URL" "$MODULE_NAME" -y || echo "Warning: delete failed (database may not exist)"
  fi

  echo "Publishing module to $SPACETIMEDB_INTERNAL_URL as $MODULE_NAME..."
  spacetime publish -s "$SPACETIMEDB_INTERNAL_URL" -b ./module.wasm "$MODULE_NAME" $DELETE_FLAG -y
  PUBLISH_EXIT=$?
  if [ $PUBLISH_EXIT -ne 0 ]; then
    echo "FATAL: publish failed with exit code $PUBLISH_EXIT — aborting to prevent schema mismatch"
    exit 1
  fi

  # Run migrations after successful publish
  echo "Running migrations..."
  spacetime call -s "$SPACETIMEDB_INTERNAL_URL" "$MODULE_NAME" migration_update || echo "Warning: migration_update failed or not found"

  # Export the token obtained from login so the Node server can use it as service account
  if [ -z "$SPACETIMEDB_TOKEN" ]; then
    SPACETIMEDB_TOKEN=$(grep '^spacetimedb_token' ~/.config/spacetime/cli.toml | head -1 | sed 's/.*= *"\(.*\)"/\1/')
    export SPACETIMEDB_TOKEN
  fi
fi

# Start the Express server (exec directly to receive SIGTERM cleanly)
exec node_modules/.bin/tsx server.ts
