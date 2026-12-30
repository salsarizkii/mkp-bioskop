# Skill Test Backend Engineer - PT Mitra Kasih Perkasa

**Nama kandidat: Salsa Rizki Saputri**

| Soal | Jawaban |
|---|---|
| A. System design (flowchart, topologi, penjelasan) | [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md), `docs/flowchart.jpg`, `docs/topologi.jpg` |
| B. Database design + script PostgreSQL | `docs/erd.jpg`, `database/01_schema.sql`, `database/02_seed.sql` |
| C. API Golang (login + CRUD jadwal tayang) | `cmd/`, `internal/api/` |
| Export Postman | `postman/mkp-bioskop.postman_collection.json` |
| Dokumentasi lengkap | [docs/README.md](docs/README.md) |

## Menjalankan (Docker)

```bash
docker compose up -d --build
```

Web dan API: `http://127.0.0.1:8090` ([panduan UI](docs/UI.md)), PostgreSQL: `127.0.0.1:5433`. Skema dan data demo diimpor otomatis
pada pembuatan pertama (ulang dari nol: `docker compose down -v`).

Konfigurasi di `docker-compose.yml` hanya untuk percobaan lokal. Di luar itu, set `JWT_SECRET` sendiri.

## Menjalankan tanpa Docker (Go 1.26, PostgreSQL 16+)

```bash
createdb bioskop
psql -d bioskop -f database/01_schema.sql
psql -d bioskop -f database/02_seed.sql   # data dasar
psql -d bioskop -f database/03_demo.sql   # jadwal contoh 7 hari
# set DATABASE_URL, JWT_SECRET, HTTP_ADDR (lihat .env.example) sebagai environment variable
go run ./cmd/api
```

## Akun demo

| Email | Password | Peran |
|---|---|---|
| admin@example.com | DemoBioskop123 | ADMIN |
| customer@example.com | DemoBioskop123 | CUSTOMER |

## Endpoint

| Method | Path | Akses |
|---|---|---|
| POST | `/api/v1/auth/login` | publik |
| GET | `/api/v1/showtimes?date=&city_id=&movie_id=&page=&limit=` | login |
| GET | `/api/v1/showtimes/{id}` | login |
| POST | `/api/v1/showtimes` | admin |
| PUT | `/api/v1/showtimes/{id}` | admin |
| DELETE | `/api/v1/showtimes/{id}` | admin (soft delete) |
| GET | `/api/v1/showtimes/{id}/seats` | login |
| GET | `/api/v1/catalog` | login |

Header: `Authorization: Bearer <access_token>` (berlaku 1 jam). Body create/update:

```json
{"movie_id": 1, "studio_id": 1, "starts_at": "2027-02-01T19:00:00+07:00", "price": 45000}
```

Kode error: 400 input salah format, 401 token, 403 bukan admin, 404 tidak ada,
409 jadwal bertumpuk, sudah mulai, atau sudah ada pesanan, 422 validasi.

Di Postman: import collection, jalankan "Login admin" dulu (token tersimpan otomatis), lalu request lain.

## Test

```bash
docker compose up -d --wait db
TEST_DATABASE_URL="postgres://bioskop:bioskop_local@127.0.0.1:5433/bioskop?sslmode=disable" go test ./...
```
