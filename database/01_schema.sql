-- Online cinema ticketing - PostgreSQL 16+
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(150) NOT NULL,
    password_hash TEXT NOT NULL,
    role          VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER' CHECK (role IN ('ADMIN', 'CUSTOMER')),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_email ON users (lower(email));

CREATE TABLE cities (
    id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE cinemas (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    city_id   BIGINT NOT NULL REFERENCES cities (id),
    name      VARCHAR(150) NOT NULL,
    address   TEXT NOT NULL,
    time_zone VARCHAR(50) NOT NULL DEFAULT 'Asia/Jakarta',
    UNIQUE (city_id, name)
);

CREATE TABLE studios (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cinema_id BIGINT NOT NULL REFERENCES cinemas (id),
    name      VARCHAR(50) NOT NULL,
    UNIQUE (cinema_id, name)
);

CREATE TABLE seats (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id BIGINT NOT NULL REFERENCES studios (id),
    row_label VARCHAR(2) NOT NULL,
    number    SMALLINT NOT NULL CHECK (number > 0),
    UNIQUE (studio_id, row_label, number)
);

CREATE TABLE movies (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        VARCHAR(200) NOT NULL,
    duration_min SMALLINT NOT NULL CHECK (duration_min > 0),
    rating       VARCHAR(10) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE showtimes (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    movie_id   BIGINT NOT NULL REFERENCES movies (id),
    studio_id  BIGINT NOT NULL REFERENCES studios (id),
    starts_at  TIMESTAMPTZ NOT NULL,
    ends_at    TIMESTAMPTZ NOT NULL,
    price      BIGINT NOT NULL CHECK (price > 0), -- rupiah
    status     VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CANCELLED', 'FINISHED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    CHECK (ends_at > starts_at),
    -- one studio cannot show two movies at the same time
    CONSTRAINT ex_showtimes_overlap EXCLUDE USING gist (
        studio_id WITH =, tstzrange(starts_at, ends_at) WITH &&
    ) WHERE (deleted_at IS NULL AND status <> 'CANCELLED')
);
CREATE INDEX ix_showtimes_movie_start ON showtimes (movie_id, starts_at) WHERE deleted_at IS NULL;
CREATE INDEX ix_showtimes_start ON showtimes (starts_at) WHERE deleted_at IS NULL;

CREATE TABLE bookings (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code         UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    user_id      BIGINT NOT NULL REFERENCES users (id),
    showtime_id  BIGINT NOT NULL REFERENCES showtimes (id),
    status       VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                 CHECK (status IN ('PENDING', 'PAID', 'EXPIRED', 'CANCELLED', 'REFUNDED')),
    total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
    expires_at   TIMESTAMPTZ NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_bookings_user ON bookings (user_id, created_at DESC);
CREATE INDEX ix_bookings_pending ON bookings (expires_at) WHERE status = 'PENDING';
CREATE INDEX ix_bookings_showtime ON bookings (showtime_id);

-- Live seat state per showtime: exactly one row per (showtime, seat), so a seat cannot be sold twice.
CREATE TABLE showtime_seats (
    showtime_id BIGINT NOT NULL REFERENCES showtimes (id),
    seat_id     BIGINT NOT NULL REFERENCES seats (id),
    status      VARCHAR(10) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'HELD', 'SOLD')),
    booking_id  BIGINT REFERENCES bookings (id),
    held_until  TIMESTAMPTZ,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (showtime_id, seat_id),
    CHECK ((status = 'AVAILABLE') = (booking_id IS NULL))
);
CREATE INDEX ix_showtime_seats_booking ON showtime_seats (booking_id);

-- History of what each booking bought (kept after a refund releases the seat).
CREATE TABLE booking_seats (
    booking_id BIGINT NOT NULL REFERENCES bookings (id),
    seat_id    BIGINT NOT NULL REFERENCES seats (id),
    price      BIGINT NOT NULL,
    PRIMARY KEY (booking_id, seat_id)
);

CREATE TABLE payments (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id   BIGINT NOT NULL REFERENCES bookings (id),
    provider     VARCHAR(30) NOT NULL,
    provider_ref VARCHAR(100) NOT NULL,
    amount       BIGINT NOT NULL,
    status       VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_ref) -- a repeated webhook is processed once
);
CREATE INDEX ix_payments_booking ON payments (booking_id);

CREATE TABLE refunds (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    booking_id   BIGINT NOT NULL UNIQUE REFERENCES bookings (id), -- never refund twice
    payment_id   BIGINT NOT NULL REFERENCES payments (id),
    amount       BIGINT NOT NULL,
    reason       TEXT NOT NULL,
    status       VARCHAR(20) NOT NULL DEFAULT 'REQUESTED'
                 CHECK (status IN ('REQUESTED', 'PROCESSING', 'DONE', 'FAILED')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ
);
CREATE INDEX ix_refunds_open ON refunds (requested_at) WHERE status <> 'DONE';
