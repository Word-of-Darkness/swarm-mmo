# Stage 1: Build the SpacetimeDB WASM module and generate TypeScript bindings
FROM rust:slim AS server-build
RUN rustup target add wasm32-unknown-unknown
RUN apt-get update && apt-get install -y curl ca-certificates && \
    curl -fsSL https://install.spacetimedb.com | sh -s -- -y && \
    apt-get remove -y curl && rm -rf /var/lib/apt/lists/*
ENV PATH="/root/.local/bin:$PATH"
ENV SPACETIMEDB_NIX_BUILD_GIT_COMMIT="docker-build"
WORKDIR /app
COPY server/spacetimedb/ .
RUN spacetime build
RUN spacetime generate --lang typescript --out-dir /generated --module-path /app

# Stage 2: Build the frontend (uses bindings generated from the WASM module)
FROM node:22-slim AS client-build
WORKDIR /app
ARG VITE_SPACETIMEDB_URL
ARG VITE_MODULE_NAME
ENV VITE_SPACETIMEDB_URL=$VITE_SPACETIMEDB_URL
ENV VITE_MODULE_NAME=$VITE_MODULE_NAME
COPY client/package*.json ./
RUN npm ci
COPY client/ .
COPY --from=server-build /generated ./src/generated
RUN npm run build

# Stage 3: Production runtime
FROM node:22-slim
WORKDIR /app

# Copy spacetime CLI from build stage (launcher + actual binary)
COPY --from=server-build /root/.local/bin/spacetime /root/.local/bin/spacetime
COPY --from=server-build /root/.local/share/spacetime /root/.local/share/spacetime
ENV PATH="/root/.local/bin:$PATH"

# Node dependencies
COPY client/package*.json ./
RUN npm ci --omit=dev && npm install tsx

# Frontend build output
COPY --from=client-build /app/dist ./dist

# Server + generated types (from build, not git)
COPY client/server.ts ./
# Server-rendered pages (/, /wiki, /leaderboard, 404) imported by server.ts, plus the
# modules under src/ they pull in: the leaderboard ranking helpers, and the shared
# constants the landing page quotes its numbers from. Both are pure and import nothing
# further. src/ssr/deploy.test.ts checks this list against the real import graph, since
# a module that is missing here typechecks and builds fine and only fails at boot.
COPY client/src/ssr/ ./src/ssr/
COPY client/src/leaderboard.ts ./src/
COPY client/src/constants.ts ./src/
COPY --from=server-build /generated ./src/generated

# Pre-built WASM module
COPY --from=server-build /app/target/wasm32-unknown-unknown/release/server.wasm ./module.wasm

# Entrypoint script
COPY entrypoint.sh ./
RUN chmod +x entrypoint.sh

EXPOSE 8080
ENTRYPOINT ["./entrypoint.sh"]
