# RisiLANko: ein Image mit Go-Server, gebautem Browser-Client und Karten.
# Alles wird lokal ausgeliefert, das Spiel braucht im LAN kein Internet.

# Versionsnummer: setzt der Release-Workflow aus dem Git-Tag (v1.2.3 -> 1.2.3).
# Ohne Angabe gilt die Version aus client/package.json, der Server meldet "dev".
ARG VERSION=

# Client und Server werden auf der Bau-Maschine gebaut und nur für die Zielplattform
# übersetzt, das hält Multi-Arch-Builds (amd64, arm64) schnell.
FROM --platform=$BUILDPLATFORM node:22-alpine AS client
ARG VERSION
ENV RISILANKO_VERSION=$VERSION
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS server
ARG VERSION TARGETOS TARGETARCH
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w -X main.version=${VERSION:-dev}" -o /out/risilanko ./cmd/risilanko

FROM alpine:3.21
ARG VERSION
LABEL org.opencontainers.image.title="RisiLANko" \
      org.opencontainers.image.description="Rundenbasiertes Eroberungsspiel für LAN-Partys" \
      org.opencontainers.image.source="https://github.com/AdrianNoss/RisiLANko" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.version="$VERSION"
RUN adduser -D -H -u 10001 risilanko \
 && mkdir -p /app/music /app/data && chown risilanko:risilanko /app/music /app/data
WORKDIR /app
COPY --from=server /out/risilanko /app/risilanko
COPY --from=client /src/client/dist /app/client
COPY maps /app/maps
ENV RISILANKO_ADDR=:8080 \
    RISILANKO_MAPS_DIR=/app/maps \
    RISILANKO_CLIENT_DIR=/app/client \
    RISILANKO_MUSIC_DIR=/app/music \
    RISILANKO_DATA_DIR=/app/data
# Eigene Musik aus dem Admin-Panel, bleibt über Neustarts und Updates erhalten
VOLUME /app/music
# Rangliste des Abends, übersteht Neustarts
VOLUME /app/data
USER risilanko
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/app/risilanko"]
