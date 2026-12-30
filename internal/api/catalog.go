package api

import (
	"net/http"

	"github.com/jackc/pgx/v5"
)

type movie struct {
	ID          int64  `json:"id"`
	Title       string `json:"title"`
	DurationMin int    `json:"duration_min"`
	Rating      string `json:"rating"`
}

type studio struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	CinemaName string `json:"cinema_name"`
	CityID     int64  `json:"city_id"`
	CityName   string `json:"city_name"`
}

type seat struct {
	Row       string `json:"row"`
	Number    int    `json:"number"`
	Available bool   `json:"available"`
}

// catalog returns the reference data needed to filter and schedule showtimes.
func (s *server) catalog(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(r.Context(), `SELECT id, title, duration_min, rating FROM movies ORDER BY title`)
	if err != nil {
		failErr(w, err)
		return
	}
	movies, err := pgx.CollectRows(rows, pgx.RowToStructByPos[movie])
	if err != nil {
		failErr(w, err)
		return
	}
	rows, err = s.db.Query(r.Context(), `
		SELECT st.id, st.name, c.name, ci.id, ci.name
		FROM studios st
		JOIN cinemas c ON c.id = st.cinema_id
		JOIN cities ci ON ci.id = c.city_id
		ORDER BY ci.name, c.name, st.name`)
	if err != nil {
		failErr(w, err)
		return
	}
	studios, err := pgx.CollectRows(rows, pgx.RowToStructByPos[studio])
	if err != nil {
		failErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, envelope{Data: map[string]any{"movies": movies, "studios": studios}})
}

// listSeats returns the seat map of one showtime.
func (s *server) listSeats(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		failErr(w, err)
		return
	}
	if _, err := s.find(r.Context(), id); err != nil {
		failErr(w, err)
		return
	}
	rows, err := s.db.Query(r.Context(), `
		SELECT se.row_label, se.number,
		       ss.status = 'AVAILABLE' OR (ss.status = 'HELD' AND ss.held_until < now())
		FROM showtime_seats ss
		JOIN seats se ON se.id = ss.seat_id
		WHERE ss.showtime_id = $1
		ORDER BY se.row_label, se.number`, id)
	if err != nil {
		failErr(w, err)
		return
	}
	seats, err := pgx.CollectRows(rows, pgx.RowToStructByPos[seat])
	if err != nil {
		failErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, envelope{Data: seats})
}
