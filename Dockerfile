# syntax=docker/dockerfile:1

# ---------- Build-Stage: Frontend & Tests bauen ----------
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# tsc --noEmit (inkl. Tests) + vite build -> dist/
RUN npm run build

# ---------- Runtime: schlanker Server-Container ----------
FROM node:22-alpine
WORKDIR /app

# tzdata für stabile Zeitzone in Logs (App nutzt Europe/Berlin)
RUN apk add --no-cache tzdata

LABEL org.opencontainers.image.title="JourneyPlanner" \
      org.opencontainers.image.description="Zugfahrten-Tracker für Deutschland (Transitous/MOTIS) – Node-Produktionsserver mit Login" \
      org.opencontainers.image.source="https://github.com/BartelLuis/JourneyPlanner" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    TZ=Europe/Berlin

# Nur das Nötigste: gebautes Bundle, Server, Nutzer-CLI, Manifest
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/scripts/user.mjs ./scripts/user.mjs
COPY package.json package-lock.json ./

RUN mkdir -p /data && chown -R node:node /data /app

# Kein Root im Container
USER node

VOLUME ["/data"]

EXPOSE 8787

# Blackbox-Healthcheck gegen den Health-Endpunkt des Servers
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
