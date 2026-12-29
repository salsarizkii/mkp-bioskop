package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

const tokenTTL = time.Hour

type claims struct {
	Role string `json:"role"`
	jwt.RegisteredClaims
}

// dummyHash keeps the response time similar when the email is unknown.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("not-a-real-password"), 10)

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decode(w, r, &in); err != nil {
		failErr(w, err)
		return
	}
	if in.Email == "" || in.Password == "" {
		fail(w, http.StatusUnprocessableEntity, "email and password are required")
		return
	}

	var (
		id         int64
		name, role string
		hash       []byte
	)
	err := s.db.QueryRow(r.Context(),
		`SELECT id, name, role, password_hash FROM users WHERE lower(email) = lower($1) AND is_active`,
		strings.TrimSpace(in.Email)).Scan(&id, &name, &role, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		hash = dummyHash
	} else if err != nil {
		failErr(w, err)
		return
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(in.Password)) != nil || id == 0 {
		fail(w, http.StatusUnauthorized, "wrong email or password")
		return
	}

	now := time.Now()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims{
		Role: role,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   strconv.FormatInt(id, 10),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(tokenTTL)),
		},
	}).SignedString(s.secret)
	if err != nil {
		failErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, envelope{Data: map[string]any{
		"access_token": token,
		"token_type":   "Bearer",
		"expires_in":   int(tokenTTL.Seconds()),
		"user":         map[string]any{"id": id, "name": name, "role": role},
	}})
}

type roleKey struct{}

// auth requires a valid bearer token.
func (s *server) auth(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		var c claims
		if ok {
			_, err := jwt.ParseWithClaims(raw, &c, func(*jwt.Token) (any, error) { return s.secret, nil },
				jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithExpirationRequired())
			ok = err == nil
		}
		if !ok {
			fail(w, http.StatusUnauthorized, "missing or invalid token")
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), roleKey{}, c.Role)))
	})
}

// admin requires a valid token that belongs to an administrator.
func (s *server) admin(next http.HandlerFunc) http.Handler {
	return s.auth(func(w http.ResponseWriter, r *http.Request) {
		if r.Context().Value(roleKey{}) != "ADMIN" {
			fail(w, http.StatusForbidden, "administrator access required")
			return
		}
		next(w, r)
	})
}
