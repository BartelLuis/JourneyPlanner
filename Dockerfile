# syntax=docker/dockerfile:1

# ---------- Build-Stage: Frontend & Tests bauen ----------
# --platform=$BUILDPLATFORM: Build läuft IMMER nativ auf dem Builder
# (GitHub-Runner = amd64). Der Build erzeugt plattformunabhängige Assets
# (JS/HTML/CSS) – dadurch kein QEMU für tsc/vite nötig;
# Multi-Arch-Builds bleiben schnell (sonst 30+ min Emulation).
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# tsc --noEmit (inkl. Tests) + vite build -> dist/
RUN npm run build

# ---------- Runtime: schlanker Server-Container ----------
FROM node:22-alpine
WORKDIR /app

# tzdata für stabile Zeitzone im Container-Log (kein ICU-Einfluss: die App
# formatiert Zeiten selbst via Intl mit Europe/Berlin)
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

# Nur das Nötigste: gebautes Bundle, Server, Nutzer-CLI, Manifest.
# --chown ersetzt ein teures „chown -R" per RUN (spart Emulation bei arm64).
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/scripts/user.mjs ./scripts/user.mjs
COPY --chown=node:node package.json package-lock.json ./

# Datenverzeichnis mit Schreibrechten für den Non-Root-Nutzer
RUN mkdir -p /data && chown -R node:node /data

# Kein Root im Container
USER node

VOLUME ["/data"]

EXPOSE 8787

# Blackbox-Healthcheck gegen den Health-Endpunkt des Servers
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
