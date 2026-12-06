# Build context = raíz del repo (necesita package.json/lockfile de raíz). Mismo esquema que `wss/Dockerfile`:
# npm instala desde package-lock.json; bun solo corre el server.
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM oven/bun:1.2.19-slim
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY tsconfig.json ./
COPY suscripciones ./suscripciones

ENV NODE_ENV=production
ARG PORT=3030
EXPOSE ${PORT}

USER bun

CMD ["sh", "-c", "bun run suscripciones/migrar.ts && exec bun run suscripciones/server.ts"]
