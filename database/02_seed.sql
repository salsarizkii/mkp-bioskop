-- Demo data for local testing only. Password for both accounts: DemoBioskop123
INSERT INTO users (name, email, password_hash, role) VALUES
    ('Admin Bioskop', 'admin@example.com', crypt('DemoBioskop123', gen_salt('bf', 10)), 'ADMIN'),
    ('Pelanggan Demo', 'customer@example.com', crypt('DemoBioskop123', gen_salt('bf', 10)), 'CUSTOMER');

INSERT INTO cities (name) VALUES ('Semarang'), ('Jakarta');

INSERT INTO cinemas (city_id, name, address) VALUES
    (1, 'MKP Cinema Pleburan', 'Jl. Singosari, Semarang'),
    (2, 'MKP Cinema Slipi', 'Jl. Letjen S. Parman, Jakarta');

INSERT INTO studios (cinema_id, name) VALUES (1, 'Studio 1'), (1, 'Studio 2'), (2, 'Studio 1');

INSERT INTO seats (studio_id, row_label, number)
SELECT s.id, r, n
FROM studios s, unnest(ARRAY['A', 'B', 'C', 'D', 'E']) AS r, generate_series(1, 10) AS n;

INSERT INTO movies (title, duration_min, rating) VALUES
    ('Senja di Pelabuhan', 110, 'SU'),
    ('Orbit Terakhir', 135, '13+');
