package web

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"time"
)

// Interner Modus: Mit einem Server-Passwort kommt nur hinein, wer es kennt.
// Gesperrt sind Session-Liste, Sessions, Karten und WebSocket; die Seite
// selbst und das Admin-Panel bleiben erreichbar. Nach richtiger Eingabe
// setzt der Server ein Cookie mit einem Schlüssel, der sich bei jeder
// Passwortänderung erneuert, damit alte Zugänge verfallen.

const (
	serverCookie    = "risilanko_server"
	serverCookieAge = 30 * 24 * time.Hour
	// Bremse für falsche Passwörter
	wrongPasswordDelay = 400 * time.Millisecond
)

// setServerPassword schaltet den internen Modus ein; leer schaltet ihn aus.
func (s *Server) setServerPassword(password string) error {
	var pw *passwordHash
	if password != "" {
		var err error
		if pw, err = hashPassword(password); err != nil {
			return err
		}
	}
	s.gateMu.Lock()
	s.serverPW = pw
	s.serverKey = randomHex(16)
	s.gateMu.Unlock()
	return nil
}

func (s *Server) internalMode() bool {
	s.gateMu.Lock()
	defer s.gateMu.Unlock()
	return s.serverPW != nil
}

// serverAuthorized: im offenen Modus immer, sonst nur mit gültigem Cookie.
func (s *Server) serverAuthorized(r *http.Request) bool {
	s.gateMu.Lock()
	enabled, key := s.serverPW != nil, s.serverKey
	s.gateMu.Unlock()
	if !enabled {
		return true
	}
	c, err := r.Cookie(serverCookie)
	return err == nil && subtle.ConstantTimeCompare([]byte(c.Value), []byte(key)) == 1
}

func (s *Server) requireServer(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.serverAuthorized(r) {
			writeError(w, http.StatusUnauthorized, "Dieser Server ist intern. Bitte zuerst das Server-Passwort eingeben.")
			return
		}
		next(w, r)
	}
}

func (s *Server) handleServerStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]bool{"internal": s.internalMode(), "authorized": s.serverAuthorized(r)})
}

func (s *Server) handleServerLogin(w http.ResponseWriter, r *http.Request) {
	var req accessRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	s.gateMu.Lock()
	pw, key := s.serverPW, s.serverKey
	s.gateMu.Unlock()
	if pw == nil {
		writeJSON(w, map[string]bool{"ok": true})
		return
	}
	if !pw.matches(req.Password) {
		time.Sleep(wrongPasswordDelay)
		writeError(w, http.StatusForbidden, "Falsches Server-Passwort.")
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     serverCookie,
		Value:    key,
		Path:     "/",
		MaxAge:   int(serverCookieAge / time.Second),
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
	})
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) handleServerLogout(w http.ResponseWriter, _ *http.Request) {
	http.SetCookie(w, &http.Cookie{Name: serverCookie, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) handleAdminServerPassword(w http.ResponseWriter, r *http.Request) {
	var req accessRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	dec.DisallowUnknownFields()
	err := dec.Decode(&req)
	if err == nil {
		err = checkPassword(req.Password)
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.setServerPassword(req.Password); err != nil {
		writeError(w, http.StatusInternalServerError, "Passwort konnte nicht gespeichert werden.")
		return
	}
	s.log.Info("Interner Modus geändert", "aktiv", req.Password != "")
	writeJSON(w, map[string]bool{"internal": req.Password != ""})
}
