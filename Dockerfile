# Stage 1: Build the frontend
FROM node:22-slim AS client-build
WORKDIR /app
ARG VITE_SPACETIMEDB_URL
ARG VITE_MODULE_NAME
ENV VITE_SPACETIMEDB_URL=$VITE_SPACETIMEDB_URL
ENV VITE_MODULE_NAME=$VITE_MODULE_NAME
COPY client/package*.json ./
RUN npm ci
COPY client/ .
RUN npm run build

# Stage 2: Build the SpacetimeDB WASM module
FROM rust:slim AS server-build
RUN rustup target add wasm32-unknown-unknown
RUN apt-get update && apt-get install -y curl && \
    curl -fsSL -o /usr/local/bin/spacetime https://github.com/clockworklabs/SpacetimeDB/releases/latest/download/spacetime.linux-amd64 && \
    chmod +x /usr/local/bin/spacetime && \
    apt-get remove -y curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/spacetimedb/ .
RUN spacetime build

# Stage 3: Production runtime
FROM node:22-slim
WORKDIR /app

# Install spacetime CLI for publishing
RUN apt-get update && apt-get install -y curl && \
    curl -fsSL -o /usr/local/bin/spacetime https://github.com/clockworklabs/SpacetimeDB/releases/latest/download/spacetime.linux-amd64 && \
    chmod +x /usr/local/bin/spacetime && \
    apt-get remove -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

# Node dependencies
COPY client/package*.json ./
RUN npm ci --omit=dev && npm install tsx

# Frontend build output
COPY --from=client-build /app/dist ./dist

# Server + generated types
COPY client/server.ts ./
COPY client/src/generated ./src/generated

# Pre-built WASM module
COPY --from=server-build /app/target/wasm32-unknown-unknown/release/server.wasm ./module.wasm

# Entrypoint script
COPY entrypoint.sh ./
RUN chmod +x entrypoint.sh

EXPOSE 8080
ENTRYPOINT ["./entrypoint.sh"]
