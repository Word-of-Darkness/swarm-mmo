#!/usr/bin/env sh
set -eu

TOKEN="${1:-}"
REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

if [ -n "$TOKEN" ]; then
  spacetime login --token "$TOKEN"
fi

(
  cd "$REPO_ROOT/server/spacetimedb"
  spacetime build
)

spacetime publish swarm-mmo --server production --module-path "$REPO_ROOT/server/spacetimedb"

spacetime call swarm-mmo migration_update --server production

echo "Done."
