// Package api holds the HTTP handlers for authentication and showtimes.
package api

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type server struct {
	db     *pgxpool.Pool
	secret []byte
}

// New wires the routes.
func New(db *pgxpool.Pool, secret []byte) http.Handler {
	s := &server{db: db, secret: secret}
	mux := http.NewServeMux()

	mux.HandleFunc("POST /api/v1/auth/login", s.login)
	mux.Handle("GET /api/v1/showtimes", s.auth(s.listShowtimes))
	mux.Handle("GET /api/v1/showtimes/{id}", s.auth(s.getShowtime))
	mux.Handle("POST /api/v1/showtimes", s.admin(s.createShowtime))
	mux.Handle("PUT /api/v1/showtimes/{id}", s.admin(s.updateShowtime))
	mux.Handle("DELETE /api/v1/showtimes/{id}", s.admin(s.deleteShowtime))
	mux.Handle("GET /api/v1/showtimes/{id}/seats", s.auth(s.listSeats))
	mux.Handle("GET /api/v1/catalog", s.auth(s.catalog))
	mux.Handle("GET /", webUI())
	return mux
}

type envelope struct {
	Data    any    `json:"data,omitempty"`
	Meta    any    `json:"meta,omitempty"`
	Message string `json:"message,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, body envelope) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func fail(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, envelope{Message: message})
}

// apiError is an error whose message is safe to show to the client.
type apiError struct {
	status  int
	message string
}

func (e apiError) Error() string { return e.message }

// failErr translates application and database errors into HTTP responses.
func failErr(w http.ResponseWriter, err error) {
	var known apiError
	var pg *pgconn.PgError
	switch {
	case errors.As(err, &known):
		fail(w, known.status, known.message)
	case errors.Is(err, pgx.ErrNoRows):
		fail(w, http.StatusNotFound, "showtime not found")
	case errors.As(err, &pg) && pg.Code == "23P01":
		fail(w, http.StatusConflict, "the studio already has a showtime in this time range")
	case errors.As(err, &pg) && pg.Code == "23503":
		fail(w, http.StatusUnprocessableEntity, "movie or studio does not exist")
	default:
		slog.Error("request failed", "error", err)
		fail(w, http.StatusInternalServerError, "internal server error")
	}
}

func decode(w http.ResponseWriter, r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return apiError{http.StatusBadRequest, "invalid JSON body"}
	}
	if _, err := dec.Token(); err != io.EOF {
		return apiError{http.StatusBadRequest, "invalid JSON body"}
	}
	return nil
}
