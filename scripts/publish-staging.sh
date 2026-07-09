#!/usr/bin/env sh
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

(
  cd "$REPO_ROOT/server/spacetimedb"
  spacetime build
)

spacetime publish swarm-mmo-staging-mmb95 --server maincloud --module-path "$REPO_ROOT/server/spacetimedb"

spacetime call swarm-mmo-staging-mmb95 migration_update --server maincloud

echo "Done."
