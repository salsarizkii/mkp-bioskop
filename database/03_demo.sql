-- Demo schedule for the next 7 days, loaded on the first start. Safe to run again to add newer dates:
-- docker compose exec -T db psql -U bioskop -d bioskop < database/03_demo.sql
INSERT INTO movies (title, duration_min, rating)
SELECT v.title, v.duration_min, v.rating
FROM (VALUES ('Hujan di Kota Lama', 118, '13+'),
             ('Penjaga Mercusuar', 126, '17+'),
             ('Kucing Antariksa', 95, 'SU'),
             ('Lampu Merah Terakhir', 104, '17+')) AS v(title, duration_min, rating)
WHERE NOT EXISTS (SELECT 1 FROM movies m WHERE m.title = v.title);

WITH films AS (
    SELECT id, duration_min, row_number() OVER (ORDER BY id) - 1 AS n, count(*) OVER () AS total
    FROM movies
), slots AS (
    SELECT st.id AS studio_id,
           ((current_date + d) + t.at) AT TIME ZONE c.time_zone AS starts_at,
           (d + st.id * 2 + t.n) AS pick,
           t.price + CASE WHEN extract(isodow FROM current_date + d) > 5 THEN 10000 ELSE 0 END AS price
    FROM studios st
    JOIN cinemas c ON c.id = st.cinema_id
    CROSS JOIN generate_series(0, 6) AS d
    CROSS JOIN (VALUES (0, time '10:30', 35000), (1, time '13:30', 40000),
                       (2, time '16:30', 45000), (3, time '19:30', 50000)) AS t(n, at, price)
), added AS (
    INSERT INTO showtimes (movie_id, studio_id, starts_at, ends_at, price)
    SELECT f.id, s.studio_id, s.starts_at, s.starts_at + make_interval(mins => f.duration_min + 15), s.price
    FROM slots s
    JOIN films f ON f.n = s.pick % f.total
    WHERE s.starts_at > now()
    ON CONFLICT DO NOTHING
    RETURNING id, studio_id
)
INSERT INTO showtime_seats (showtime_id, seat_id)
SELECT a.id, se.id FROM added a JOIN seats se ON se.studio_id = a.studio_id;
