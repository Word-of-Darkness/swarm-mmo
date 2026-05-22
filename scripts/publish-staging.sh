#!/usr/bin/env sh
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

(
  cd "$REPO_ROOT/server/spacetimedb"
  spacetime build
)

spacetime publish swarm-mmo-staging --server staging --module-path "$REPO_ROOT/server/spacetimedb"

echo "Done."
