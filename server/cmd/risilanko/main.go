// RisiLANko-Server: liefert den Browser-Client aus und führt die Partie.
//
// Umgebungsvariablen:
//
//	RISILANKO_ADDR            Adresse, Standard ":8080"
//	RISILANKO_MAPS_DIR        Kartenordner, Standard "maps"
//	RISILANKO_CLIENT_DIR      gebauter Client, Standard "client/dist"
//	RISILANKO_ADMIN_PASSWORD  Admin-Passwort; fehlt es, wird beim Start eins erzeugt und ausgegeben
//	RISILANKO_DEV_ORIGINS     zusätzlich erlaubte WebSocket-Origins, kommagetrennt (nur Entwicklung)
//	RISILANKO_PLAN_SECONDS    Planungszeit pro Runde, Standard 180
//	RISILANKO_PLACE_SECONDS   Zeit zum Verteilen der Startarmeen, Standard 180
//	RISILANKO_REINFORCE_SECONDS Zeit für die Verstärkungsphase jeder Runde, Standard 180
//	RISILANKO_MOVE_SECONDS    Zeit für die Bewegungsphase am Ende jeder Runde, Standard 180
//	RISILANKO_CONFIRM_SECONDS Höchste Wartezeit auf Bestätigungen zwischen den Phasen und Kämpfen; 0 = ohne Grenze; Standard 60
//	RISILANKO_DICE_SECONDS    Wartezeit auf den Würfeln-Knopf, danach automatisch; 0 = aus; Standard 8
//	RISILANKO_SMALL_BATTLE    Kämpfe mit weniger Armeen je Seite laufen ohne Knopf; 0 = aus (Standard)
//	RISILANKO_ALLOW_BLITZ     1 = Angreifer dürfen „Durchkämpfen“ (Standard), 0 = abgeschaltet; im Admin-Panel änderbar
//	RISILANKO_MAX_SESSIONS    Höchstzahl gleichzeitiger Sessions, Standard 20
//	RISILANKO_SESSION_IDLE    Minuten, nach denen eine leere Session verschwindet, Standard 30
//	RISILANKO_SERVER_PASSWORD Server-Passwort für den internen Modus; leer = offen. Im Admin-Panel änderbar.
//	RISILANKO_MUSIC_DIR       Ordner für eigene Musik aus dem Admin-Panel, Standard "music"; "-" = aus
//	RISILANKO_DATA_DIR        Datenordner für Rangliste, Admin-Einstellungen (einstellungen.json) und hochgeladene Karten (maps/), Standard "data"; "-" = nur im Speicher
//
// Die Regel- und Zeitwerte oben sind nur Startwerte: Sobald im Admin-Panel
// etwas gespeichert wurde, gilt die Datei einstellungen.json im Datenordner.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
	"github.com/AdrianNoss/RisiLANko/server/internal/web"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// secondsEnv liest eine Phasenzeit; 0 = ohne Zeitlimit.
func secondsEnv(log *slog.Logger, key string, fallback time.Duration) time.Duration {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil || (n < 5 && n != 0) {
		log.Warn("Ungültige Sekundenangabe, nehme Standard", "variable", key, "wert", v)
		return fallback
	}
	return time.Duration(n) * time.Second
}

func intEnv(log *slog.Logger, key string, fallback, lo, hi int) int {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < lo || n > hi {
		log.Warn("Ungültiger Wert, nehme Standard", "variable", key, "wert", v)
		return fallback
	}
	return n
}

// version setzt der Release-Build per -ldflags "-X main.version=1.2.3".
var version = "dev"

func main() {
	if len(os.Args) > 1 && (os.Args[1] == "--version" || os.Args[1] == "-v") {
		fmt.Println(version)
		return
	}
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))

	mapsDir := env("RISILANKO_MAPS_DIR", "maps")
	maps, rejected, err := gamemap.LoadAll(mapsDir)
	if err != nil {
		log.Error("Kartenordner nicht lesbar", "dir", mapsDir, "err", err)
		os.Exit(1)
	}
	for _, r := range rejected {
		log.Warn("Karte abgelehnt", "ordner", r.Folder, "fehler", strings.Join(r.Problems, "; "))
	}
	for id, l := range maps {
		log.Info("Karte geladen", "id", id, "name", l.Map.Name, "gebiete", len(l.Map.Territories))
	}
	if len(maps) == 0 {
		log.Error("Keine gültige Karte gefunden", "dir", mapsDir)
		os.Exit(1)
	}

	adminPassword := os.Getenv("RISILANKO_ADMIN_PASSWORD")
	if adminPassword == "" {
		b := make([]byte, 6)
		_, _ = rand.Read(b)
		adminPassword = hex.EncodeToString(b)
		log.Warn("Kein RISILANKO_ADMIN_PASSWORD gesetzt, erzeugtes Admin-Passwort für diesen Start", "passwort", adminPassword)
	}

	var origins []string
	for _, o := range strings.Split(os.Getenv("RISILANKO_DEV_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			origins = append(origins, o)
		}
	}

	timing := web.DefaultTiming()
	timing.Planning = secondsEnv(log, "RISILANKO_PLAN_SECONDS", timing.Planning)
	timing.Placement = secondsEnv(log, "RISILANKO_PLACE_SECONDS", timing.Placement)
	timing.Reinforce = secondsEnv(log, "RISILANKO_REINFORCE_SECONDS", timing.Reinforce)
	timing.Move = secondsEnv(log, "RISILANKO_MOVE_SECONDS", timing.Move)
	timing.AutoDice = time.Duration(intEnv(log, "RISILANKO_DICE_SECONDS", int(timing.AutoDice/time.Second), 0, 120)) * time.Second
	timing.SmallBattle = intEnv(log, "RISILANKO_SMALL_BATTLE", 0, 0, 100)
	timing.NoBlitz = intEnv(log, "RISILANKO_ALLOW_BLITZ", 1, 0, 1) == 0
	timing.Confirm = time.Duration(intEnv(log, "RISILANKO_CONFIRM_SECONDS", int(timing.Confirm/time.Second), 0, 600)) * time.Second

	musicDir := env("RISILANKO_MUSIC_DIR", "music")
	if musicDir == "-" {
		musicDir = ""
	}

	dataDir := env("RISILANKO_DATA_DIR", "data")
	if dataDir == "-" {
		dataDir = ""
	}

	srv := web.New(web.Config{
		Timing:         timing,
		ClientDir:      env("RISILANKO_CLIENT_DIR", "client/dist"),
		AdminPassword:  adminPassword,
		ExtraOrigins:   origins,
		ServerPassword: os.Getenv("RISILANKO_SERVER_PASSWORD"),
		MusicDir:       musicDir,
		DataDir:        dataDir,
		MaxSessions:    intEnv(log, "RISILANKO_MAX_SESSIONS", web.DefaultMaxSessions, 1, 1000),
		SessionIdle:    time.Duration(intEnv(log, "RISILANKO_SESSION_IDLE", int(web.DefaultSessionIdle/time.Minute), 1, 24*60)) * time.Minute,
		LobbyGrace:     time.Duration(intEnv(log, "RISILANKO_LOBBY_GRACE", int(web.DefaultLobbyGrace/time.Second), 10, 3600)) * time.Second,
	}, maps, rejected, log)

	httpServer := &http.Server{
		Addr:              env("RISILANKO_ADDR", ":8080"),
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go srv.Run(ctx)
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpServer.Shutdown(shutdownCtx)
	}()

	log.Info("RisiLANko läuft", "version", version, "adresse", httpServer.Addr)
	if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Error("Server beendet", "err", err)
		os.Exit(1)
	}
}
