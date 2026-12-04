# syntax=docker/dockerfile:1.7
# Multi-arch image (linux/amd64, linux/arm64 – Raspberry Pi 4/5 with 64-bit OS).
# Build stages that produce platform-independent output run on the build machine
# ($BUILDPLATFORM), so cross-building for arm64 needs no slow emulation.

ARG NODE_VERSION=24
ARG PMTILES_VERSION=1.31.2
ARG PLANETILER_VERSION=0.11.1
ARG BROUTER_VERSION=1.7.10

# ---------------------------------------------------------------- web (PWA)
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---------------------------------------------------------------- server deps (pure JS)
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS server-deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------- tools & map assets
FROM --platform=$BUILDPLATFORM debian:bookworm-slim AS tools
ARG TARGETARCH
ARG PMTILES_VERSION
ARG PLANETILER_VERSION
ARG BROUTER_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates git unzip && rm -rf /var/lib/apt/lists/*
# go-pmtiles CLI for the target architecture
RUN case "$TARGETARCH" in \
      amd64) PA=x86_64 ;; \
      arm64) PA=arm64 ;; \
      *) echo "unsupported arch $TARGETARCH" && exit 1 ;; \
    esac \
 && mkdir -p /out/bin \
 && curl -fsSL "https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/go-pmtiles_${PMTILES_VERSION}_Linux_${PA}.tar.gz" \
    | tar xz -C /out/bin pmtiles
# Planetiler (Java, architecture independent) builds the offroad overlay from OSM data
RUN mkdir -p /out/planetiler \
 && curl -fsSL -o /out/planetiler/planetiler.jar \
    "https://github.com/onthegomap/planetiler/releases/download/v${PLANETILER_VERSION}/planetiler.jar"
# BRouter (Java) for the route planner, with its lookup table and profiles
RUN curl -fsSL -o /tmp/brouter.zip "https://github.com/abrensch/brouter/releases/download/v${BROUTER_VERSION}/brouter-${BROUTER_VERSION}.zip" \
 && mkdir -p /tmp/brouter /out/brouter && unzip -q /tmp/brouter.zip -d /tmp/brouter \
 && cp "$(find /tmp/brouter -name 'brouter-*-all.jar' | head -n1)" /out/brouter/brouter.jar \
 && cp -r "$(find /tmp/brouter -type d -name profiles2 | head -n1)" /out/brouter/profiles2 \
 && test -f /out/brouter/profiles2/lookups.dat
# Fonts + sprites for the Protomaps basemap style (self-hosted so the app works offline)
RUN git clone --depth 1 --filter=blob:none --sparse https://github.com/protomaps/basemaps-assets /tmp/ba \
 && cd /tmp/ba \
 && git sparse-checkout set "fonts/Noto Sans Regular" "fonts/Noto Sans Medium" "fonts/Noto Sans Italic" "sprites/v4" \
 && mkdir -p /out/assets && cp -r fonts sprites /out/assets/

# ---------------------------------------------------------------- Java runtime for the target arch
FROM eclipse-temurin:25-jre AS jre

# ---------------------------------------------------------------- runtime
FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080 \
    JAVA_HOME=/opt/java/openjdk \
    PATH=/opt/java/openjdk/bin:$PATH \
    WEB_DIR=/app/web \
    MAP_ASSETS_DIR=/app/assets \
    PLANETILER_JAR=/opt/planetiler/planetiler.jar \
    BROUTER_JAR=/opt/brouter/brouter.jar \
    BROUTER_PROFILES=/opt/brouter/profiles2
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/*
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
COPY --from=tools /out/bin/pmtiles /usr/local/bin/pmtiles
COPY --from=tools /out/planetiler /opt/planetiler
COPY --from=tools /out/brouter /opt/brouter
COPY server/brouter/*.brf /opt/brouter/profiles2/
COPY --from=tools /out/assets /app/assets
COPY --from=server-deps /app/server/node_modules /app/server/node_modules
COPY server/ /app/server/
COPY --from=web /web/dist /app/web
WORKDIR /app/server
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/index.js"]
