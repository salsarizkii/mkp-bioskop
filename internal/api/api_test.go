package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"mkp-bioskop/internal/api"
)

// Runs against a real database: TEST_DATABASE_URL=... go test ./...
func TestShowtimeAPI(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	h := api.New(pool, []byte("test-secret-test-secret-test-secret"))

	call := func(method, path, token, body string, want int) map[string]any {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, rec.Code, want, rec.Body)
		}
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		data, _ := out["data"].(map[string]any)
		return data
	}
	login := func(email string) string {
		return call("POST", "/api/v1/auth/login", "", `{"email":"`+email+`","password":"DemoBioskop123"}`, 200)["access_token"].(string)
	}

	call("POST", "/api/v1/auth/login", "", `{"email":"admin@example.com","password":"wrong"}`, 401)
	call("POST", "/api/v1/auth/login", "", `{"email":"nobody@example.com","password":"wrong"}`, 401)
	call("GET", "/api/v1/showtimes", "", "", 401)
	call("GET", "/api/v1/showtimes", "not-a-token", "", 401)
	admin, customer := login("admin@example.com"), login("customer@example.com")

	// A far random date keeps repeated runs from overlapping.
	start := time.Now().AddDate(1, 0, 0).Add(time.Duration(time.Now().UnixNano()%100000) * time.Hour).UTC().Truncate(time.Second)
	body := func(studio int, at time.Time) string {
		return fmt.Sprintf(`{"movie_id":1,"studio_id":%d,"starts_at":%q,"price":45000}`, studio, at.Format(time.RFC3339))
	}

	call("POST", "/api/v1/showtimes", customer, body(1, start), 403)
	call("POST", "/api/v1/showtimes", admin, body(1, time.Now().Add(-time.Hour)), 422)
	call("POST", "/api/v1/showtimes", admin, body(999, start), 422)
	created := call("POST", "/api/v1/showtimes", admin, body(1, start), 201)
	if created["available_seats"].(float64) != 50 {
		t.Fatalf("want 50 seats, got %v", created["available_seats"])
	}
	url := fmt.Sprintf("/api/v1/showtimes/%.0f", created["id"])
	call("POST", "/api/v1/showtimes", admin, body(1, start.Add(30*time.Minute)), 409) // overlap
	call("GET", url, customer, "", 200)
	call("GET", url+"/seats", customer, "", 200)
	call("GET", url+"/seats", "", "", 401)
	call("GET", "/api/v1/catalog", customer, "", 200)
	call("GET", "/api/v1/catalog", "", "", 401)
	call("GET", "/", "", "", 200)
	call("GET", "/api/v1/showtimes?page=1&limit=5&city_id=1", customer, "", 200)
	call("PUT", url, admin, body(2, start), 200)
	call("DELETE", url, customer, "", 403)

	id := int64(created["id"].(float64))
	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(context.Background(), sql, id); err != nil {
			t.Fatal(err)
		}
	}
	// A held seat blocks changes; an expired hold does not.
	exec(`WITH b AS (INSERT INTO bookings (user_id, showtime_id, total_amount, expires_at, status)
	        VALUES (2, $1, 45000, now(), 'EXPIRED') RETURNING id)
	      UPDATE showtime_seats SET status = 'HELD', booking_id = (SELECT id FROM b), held_until = now() + interval '5 minutes'
	       WHERE showtime_id = $1 AND seat_id = (SELECT min(seat_id) FROM showtime_seats WHERE showtime_id = $1)`)
	call("DELETE", url, admin, "", 409)
	exec(`UPDATE showtime_seats SET status = 'AVAILABLE', booking_id = NULL, held_until = NULL WHERE showtime_id = $1`)
	exec(`DELETE FROM bookings WHERE showtime_id = $1`)

	// A showtime that has started is history and cannot be changed.
	exec(`UPDATE showtimes SET starts_at = '2000-01-01'::timestamptz + $1 * interval '1 day',
	        ends_at = '2000-01-01 02:00'::timestamptz + $1 * interval '1 day' WHERE id = $1`)
	call("PUT", url, admin, body(2, start), 409)
	call("DELETE", url, admin, "", 409)
	exec(`UPDATE showtimes SET starts_at = '2100-01-01'::timestamptz + $1 * interval '1 day',
	        ends_at = '2100-01-01 02:00'::timestamptz + $1 * interval '1 day' WHERE id = $1`)

	call("DELETE", url, admin, "", http.StatusNoContent)
	call("GET", url, admin, "", 404)
	call("DELETE", url, admin, "", 404)
	call("GET", url+"/seats", admin, "", 404)
}
