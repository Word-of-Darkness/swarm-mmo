#!/bin/sh
set -eu

# Module name to publish under — same source/default as server.ts (VITE_MODULE_NAME).
MODULE_NAME="${VITE_MODULE_NAME:-swarm-mmo}"

# Both are required to publish the module to the internal SpacetimeDB.
: "${SPACETIMEDB_INTERNAL_URL:?SPACETIMEDB_INTERNAL_URL must be set}"
: "${SPACETIMEDB_TOKEN:?SPACETIMEDB_TOKEN must be set}"

# `spacetime publish --server` wants an http(s):// URL and panics on a ws(s):// scheme
# ("Invalid protocol: ws"). SPACETIMEDB_INTERNAL_URL is often set to the ws(s):// address,
# so map the scheme the same way server.ts does (ws -> http, wss -> https).
PUBLISH_URL=$(printf '%s' "$SPACETIMEDB_INTERNAL_URL" | sed -e 's|^wss://|https://|' -e 's|^ws://|http://|')

# Authenticate the CLI non-interactively with the service-account token, then publish the
# prebuilt WASM module (built in the Docker image, not here) to the internal SpacetimeDB.
#
# NEVER add `-c` / `--clear-database` / `--delete-data` here. This runs on every container
# boot, so a data-clearing flag would wipe the live world on an ordinary restart. `-y` is
# safe: it only skips the "clients will be disconnected" confirmation that an additive
# schema change triggers. A change that genuinely could not be applied without dropping
# rows aborts the publish instead ("would require manual migration or deletion of data and
# --delete-data was not specified"), which is the behaviour we want — fail the deploy
# rather than destroy the database.
echo "Publishing module '${MODULE_NAME}' to ${PUBLISH_URL} ..."
spacetime login --token "$SPACETIMEDB_TOKEN"
spacetime publish "$MODULE_NAME" \
  --server "$PUBLISH_URL" \
  --bin-path module.wasm \
  -y

# Apply pending one-time data migrations (server/spacetimedb/src/migrations.rs). Safe to
# run on every boot: each migration is guarded by a row in the `applied_migration` table,
# so this is a no-op except on the first boot after a new migration ships.
#
# Deliberately NOT fatal, unlike the publish above. Migrations are designed to degrade
# safely when they do not run — the tech re-pricing keeps the previous pricing curve live
# until its marker row exists, so a skipped migration leaves the game consistent rather
# than half-applied. Refusing to start the web server over it would take the whole site
# down to fix an economy tweak, which is the worse trade. Failures are logged loudly and
# the next boot retries.
echo "Applying data migrations for '${MODULE_NAME}' ..."
if spacetime call "$MODULE_NAME" migration_update --server "$PUBLISH_URL"; then
  echo "Data migrations up to date."
else
  echo "WARNING: migration_update failed. The module is published and the app will start," >&2
  echo "         but any pending one-time migration has NOT been applied. Retry with:" >&2
  echo "         spacetime call ${MODULE_NAME} migration_update --server ${PUBLISH_URL}" >&2
fi

# The bundle built by client/vite.config.server.ts. Plain node: nothing transpiles at
# runtime, so no TypeScript toolchain sits resident in the web process for the life of the
# container. `--enable-source-maps` picks up server.js.map so stack traces name the original
# .ts files.
exec node --enable-source-maps server.js
