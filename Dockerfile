# RisiLANko: ein Image mit Go-Server, gebautem Browser-Client und Karten.
# Alles wird lokal ausgeliefert, das Spiel braucht im LAN kein Internet.

FROM node:22-alpine AS client
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM golang:1.26-alpine AS server
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/risilanko ./cmd/risilanko

FROM alpine:3.21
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
