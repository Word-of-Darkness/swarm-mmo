#!/usr/bin/env sh
set -eu

TOKEN="${1:-}"
REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

if [ -n "$TOKEN" ]; then
  spacetime login --token "$TOKEN"
fi

# AUTOSTART is baked into the module at build time (read via option_env! in the
# Rust source). When truthy a finished round auto-resets into a new one; when
# "false" or unset no new round starts until a dev runs `trigger_world_reset`.
# Export it before running this script, e.g.  AUTOSTART=true ./scripts/publish-production.sh
echo "Building with AUTOSTART=${AUTOSTART:-<unset> (autostart disabled)}"

(
  cd "$REPO_ROOT/server/spacetimedb"
  spacetime build
)

spacetime publish swarm-mmo --server production --module-path "$REPO_ROOT/server/spacetimedb"

spacetime call swarm-mmo migration_update --server production

echo "Done."
