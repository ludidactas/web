# Build context = raíz del repo (necesita package.json/lockfile de raíz).
# npm instala (matchea 1:1 el package-lock.json, sin la migración a bun.lock que
# rompe en resolver paquetes con alias @npm: del lockfile); bun solo corre el server.
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM oven/bun:1.2.19-slim
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY tsconfig.json ./
COPY wss ./wss
# `wss/suscripciones/planes.ts` lee las suscripciones con el schema de Drizzle del servicio.
COPY suscripciones/db ./suscripciones/db
# El wss importa lógica de Go vía el alias `@/` (tsconfig → src/). Solo se copian los .ts de
# lógica pura: el glob deja afuera los .tsx (React) y .dockerignore los tests.
COPY src/lib/go/*.ts ./src/lib/go/

ENV NODE_ENV=production

# Documentativo: el puerto real lo decide la env var PORT en runtime (default 3005,
# ver wss/server.ts). Este ARG solo permite que Coolify detecte el puerto correcto
# por instancia si se buildea con --build-arg PORT=<otro>.
ARG PORT=3005
EXPOSE ${PORT}

USER bun

# Las migraciones de redis pendientes corren antes de levantar el server; si una falla (p. ej. falta
# de exclusividad o caída de redis), revierte el backup y termina con error sin levantar el server (ver docs/versionado-redis.md).
CMD ["sh", "-c", "bun run wss/migrar.ts && exec bun run wss/server.ts"]
