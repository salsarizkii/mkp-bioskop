package api

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

// cleaningTime is added after the movie before the studio can be used again.
const cleaningTime = 15 * time.Minute

type showtime struct {
	ID             int64     `json:"id"`
	MovieID        int64     `json:"movie_id"`
	MovieTitle     string    `json:"movie_title"`
	StudioID       int64     `json:"studio_id"`
	StudioName     string    `json:"studio_name"`
	CinemaName     string    `json:"cinema_name"`
	CityName       string    `json:"city_name"`
	StartsAt       time.Time `json:"starts_at"`
	EndsAt         time.Time `json:"ends_at"`
	Price          int64     `json:"price"`
	Status         string    `json:"status"`
	AvailableSeats int       `json:"available_seats"`
}

type showtimeInput struct {
	MovieID  int64     `json:"movie_id"`
	StudioID int64     `json:"studio_id"`
	StartsAt time.Time `json:"starts_at"`
	Price    int64     `json:"price"`
}

func (in showtimeInput) validate() error {
	switch {
	case in.MovieID <= 0 || in.StudioID <= 0:
		return apiError{http.StatusUnprocessableEntity, "movie_id and studio_id are required"}
	case in.Price <= 0:
		return apiError{http.StatusUnprocessableEntity, "price must be greater than 0"}
	case !in.StartsAt.After(time.Now()):
		return apiError{http.StatusUnprocessableEntity, "starts_at must be in the future (RFC 3339)"}
	}
	return nil
}

const selectShowtime = `
SELECT s.id, s.movie_id, m.title, s.studio_id, st.name, c.name, ci.name,
       s.starts_at, s.ends_at, s.price, s.status,
       (SELECT count(*) FROM showtime_seats ss
         WHERE ss.showtime_id = s.id
           AND (ss.status = 'AVAILABLE' OR (ss.status = 'HELD' AND ss.held_until < now())))
FROM showtimes s
JOIN movies m ON m.id = s.movie_id
JOIN studios st ON st.id = s.studio_id
JOIN cinemas c ON c.id = st.cinema_id
JOIN cities ci ON ci.id = c.city_id
WHERE s.deleted_at IS NULL`

func scanShowtime(row pgx.Row) (showtime, error) {
	var v showtime
	err := row.Scan(&v.ID, &v.MovieID, &v.MovieTitle, &v.StudioID, &v.StudioName, &v.CinemaName, &v.CityName,
		&v.StartsAt, &v.EndsAt, &v.Price, &v.Status, &v.AvailableSeats)
	return v, err
}

// queryInt reads an optional positive integer query parameter.
func queryInt(r *http.Request, name string, fallback int64) (int64, error) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 {
		return 0, apiError{http.StatusBadRequest, name + " must be a positive number"}
	}
	return n, nil
}

func (s *server) listShowtimes(w http.ResponseWriter, r *http.Request) {
	page, err := queryInt(r, "page", 1)
	if err != nil {
		failErr(w, err)
		return
	}
	limit, err := queryInt(r, "limit", 20)
	if err != nil {
		failErr(w, err)
		return
	}
	limit, page = min(limit, 100), min(page, 1_000_000)
	movieID, err := queryInt(r, "movie_id", 0)
	if err != nil {
		failErr(w, err)
		return
	}
	cityID, err := queryInt(r, "city_id", 0)
	if err != nil {
		failErr(w, err)
		return
	}
	var date *string
	if d := r.URL.Query().Get("date"); d != "" {
		if _, err := time.Parse(time.DateOnly, d); err != nil {
			fail(w, http.StatusBadRequest, "date must be YYYY-MM-DD")
			return
		}
		date = &d
	}

	// The date filter follows the cinema's local time zone.
	const filter = `
  AND ($1 = 0 OR s.movie_id = $1)
  AND ($2 = 0 OR ci.id = $2)
  AND ($3::date IS NULL OR (s.starts_at AT TIME ZONE c.time_zone)::date = $3::date)`
	var total int64
	err = s.db.QueryRow(r.Context(), `SELECT count(*) FROM (`+selectShowtime+filter+`) t`,
		movieID, cityID, date).Scan(&total)
	if err != nil {
		failErr(w, err)
		return
	}
	rows, err := s.db.Query(r.Context(), selectShowtime+filter+` ORDER BY s.starts_at, s.id LIMIT $4 OFFSET $5`,
		movieID, cityID, date, limit, (page-1)*limit)
	if err != nil {
		failErr(w, err)
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (showtime, error) { return scanShowtime(row) })
	if err != nil {
		failErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, envelope{Data: items, Meta: map[string]int64{"page": page, "limit": limit, "total": total}})
}

func pathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, apiError{http.StatusBadRequest, "invalid id"}
	}
	return id, nil
}

func (s *server) find(ctx context.Context, id int64) (showtime, error) {
	return scanShowtime(s.db.QueryRow(ctx, selectShowtime+` AND s.id = $1`, id))
}

func (s *server) respondShowtime(w http.ResponseWriter, r *http.Request, status int, id int64) {
	v, err := s.find(r.Context(), id)
	if err != nil {
		failErr(w, err)
		return
	}
	writeJSON(w, status, envelope{Data: v})
}

func (s *server) getShowtime(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		failErr(w, err)
		return
	}
	s.respondShowtime(w, r, http.StatusOK, id)
}

func endTime(ctx context.Context, tx pgx.Tx, in showtimeInput) (time.Time, error) {
	var minutes int
	err := tx.QueryRow(ctx, `SELECT duration_min FROM movies WHERE id = $1`, in.MovieID).Scan(&minutes)
	if err == pgx.ErrNoRows {
		return time.Time{}, apiError{http.StatusUnprocessableEntity, "movie does not exist"}
	}
	return in.StartsAt.Add(time.Duration(minutes)*time.Minute + cleaningTime), err
}

func addSeats(ctx context.Context, tx pgx.Tx, showtimeID, studioID int64) error {
	_, err := tx.Exec(ctx,
		`INSERT INTO showtime_seats (showtime_id, seat_id) SELECT $1, id FROM seats WHERE studio_id = $2`,
		showtimeID, studioID)
	return err
}

func (s *server) createShowtime(w http.ResponseWriter, r *http.Request) {
	var in showtimeInput
	if err := decode(w, r, &in); err != nil {
		failErr(w, err)
		return
	}
	if err := in.validate(); err != nil {
		failErr(w, err)
		return
	}

	var id int64
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		ctx := r.Context()
		ends, err := endTime(ctx, tx, in)
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx,
			`INSERT INTO showtimes (movie_id, studio_id, starts_at, ends_at, price) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
			in.MovieID, in.StudioID, in.StartsAt, ends, in.Price).Scan(&id)
		if err != nil {
			return err
		}
		return addSeats(ctx, tx, id, in.StudioID)
	})
	if err != nil {
		failErr(w, err)
		return
	}
	s.respondShowtime(w, r, http.StatusCreated, id)
}

// lockUnsold locks the showtime and its seats, and refuses changes once it has started or tickets exist.
func lockUnsold(ctx context.Context, tx pgx.Tx, id int64) (studioID int64, err error) {
	var started bool
	err = tx.QueryRow(ctx,
		`SELECT studio_id, starts_at <= now() FROM showtimes WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
		id).Scan(&studioID, &started)
	if err != nil {
		return 0, err
	}
	if started {
		return 0, apiError{http.StatusConflict, "showtime has already started and cannot be changed"}
	}
	rows, err := tx.Query(ctx,
		`SELECT status = 'SOLD' OR (status = 'HELD' AND held_until >= now())
		   FROM showtime_seats WHERE showtime_id = $1 FOR UPDATE`, id)
	if err != nil {
		return 0, err
	}
	taken, err := pgx.CollectRows(rows, pgx.RowTo[bool])
	if err != nil {
		return 0, err
	}
	for _, t := range taken {
		if t {
			return 0, apiError{http.StatusConflict, "seats are already sold or held; use the cancellation and refund flow"}
		}
	}
	// A booking history (for example a refunded one) also freezes the showtime.
	var booked bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM bookings WHERE showtime_id = $1)`, id).Scan(&booked); err != nil {
		return 0, err
	}
	if booked {
		return 0, apiError{http.StatusConflict, "showtime has booking history and cannot be changed"}
	}
	return studioID, nil
}

func (s *server) updateShowtime(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		failErr(w, err)
		return
	}
	var in showtimeInput
	if err := decode(w, r, &in); err != nil {
		failErr(w, err)
		return
	}
	if err := in.validate(); err != nil {
		failErr(w, err)
		return
	}

	err = pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		ctx := r.Context()
		oldStudio, err := lockUnsold(ctx, tx, id)
		if err != nil {
			return err
		}
		ends, err := endTime(ctx, tx, in)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx,
			`UPDATE showtimes SET movie_id=$2, studio_id=$3, starts_at=$4, ends_at=$5, price=$6, updated_at=now() WHERE id=$1`,
			id, in.MovieID, in.StudioID, in.StartsAt, ends, in.Price)
		if err != nil || oldStudio == in.StudioID {
			return err
		}
		if _, err = tx.Exec(ctx, `DELETE FROM showtime_seats WHERE showtime_id = $1`, id); err != nil {
			return err
		}
		return addSeats(ctx, tx, id, in.StudioID)
	})
	if err != nil {
		failErr(w, err)
		return
	}
	s.respondShowtime(w, r, http.StatusOK, id)
}

// deleteShowtime soft deletes, so the record can be audited or restored.
func (s *server) deleteShowtime(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		failErr(w, err)
		return
	}
	err = pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		if _, err := lockUnsold(r.Context(), tx, id); err != nil {
			return err
		}
		_, err := tx.Exec(r.Context(), `UPDATE showtimes SET deleted_at = now(), updated_at = now() WHERE id = $1`, id)
		return err
	})
	if err != nil {
		failErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
