#!/usr/bin/env sh
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

(
  cd "$REPO_ROOT/server/spacetimedb"
  spacetime build
)

# -y: a schema change that adds a column is flagged as "breaking" because it
# disconnects connected clients, and publish prompts for confirmation. This script is
# non-interactive, so without -y the deploy just aborts. -y does NOT permit data loss —
# anything that would drop or rewrite rows still requires an explicit --delete-data.
spacetime publish swarm-mmo-staging-mmb95 -y --server maincloud --module-path "$REPO_ROOT/server/spacetimedb"

spacetime call swarm-mmo-staging-mmb95 migration_update --server maincloud

echo "Done."
