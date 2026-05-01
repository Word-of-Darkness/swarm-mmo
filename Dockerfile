FROM node:22-slim AS build
WORKDIR /app
COPY client/package*.json ./
RUN npm ci
COPY client/ .
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY client/package*.json ./
RUN npm ci --omit=dev && npm install tsx
COPY --from=build /app/dist ./dist
COPY client/server.ts ./
COPY client/src/generated ./src/generated
COPY .env* ./
EXPOSE 8080
CMD ["npx", "tsx", "server.ts"]
