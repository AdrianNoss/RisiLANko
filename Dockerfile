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
RUN adduser -D -H -u 10001 risilanko
WORKDIR /app
COPY --from=server /out/risilanko /app/risilanko
COPY --from=client /src/client/dist /app/client
COPY maps /app/maps
ENV RISILANKO_ADDR=:8080 \
    RISILANKO_MAPS_DIR=/app/maps \
    RISILANKO_CLIENT_DIR=/app/client
USER risilanko
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/app/risilanko"]
