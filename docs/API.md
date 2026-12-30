# API

Base URL lokal: `http://127.0.0.1:8090`. Koleksi Postman: `postman/mkp-bioskop.postman_collection.json`
(jalankan "Login admin" dulu; token tersimpan otomatis).

Semua response berbentuk `{"data": ..., "meta": ..., "message": "..."}`; field kosong tidak dikirim.

| Method | Path | Akses | Sukses |
|---|---|---|---|
| POST | `/api/v1/auth/login` | publik | 200 |
| GET | `/api/v1/showtimes` | login | 200 |
| GET | `/api/v1/showtimes/{id}` | login | 200 |
| POST | `/api/v1/showtimes` | admin | 201 |
| PUT | `/api/v1/showtimes/{id}` | admin | 200 |
| DELETE | `/api/v1/showtimes/{id}` | admin | 204 |
| GET | `/api/v1/showtimes/{id}/seats` | login | 200 |
| GET | `/api/v1/catalog` | login | 200 |

Dua endpoint terakhir adalah tambahan untuk kebutuhan UI.

## Login
```http
POST /api/v1/auth/login
Content-Type: application/json

{"email": "admin@example.com", "password": "DemoBioskop123"}
```
```json
{"data": {"access_token": "<jwt>", "token_type": "Bearer", "expires_in": 3600,
          "user": {"id": 1, "name": "Admin Bioskop", "role": "ADMIN"}}}
```
Kirim token pada request lain: `Authorization: Bearer <jwt>`.

## Daftar jadwal
Query opsional: `date` (YYYY-MM-DD, zona waktu bioskop), `city_id`, `movie_id`, `page` (default 1),
`limit` (default 20, maksimal 100). `meta` berisi `page`, `limit`, `total`.

## Buat / ubah jadwal
```json
{"movie_id": 1, "studio_id": 1, "starts_at": "2027-02-01T19:00:00+07:00", "price": 45000}
```
`ends_at` dihitung server: durasi film + 15 menit. `PUT` mengganti keempat field sekaligus.

## Denah kursi
```json
{"data": [{"row": "A", "number": 1, "available": true}]}
```

## Kode error
| Kode | Arti |
|---|---|
| 400 | JSON atau parameter salah format |
| 401 | token tidak ada/tidak valid, atau email/password salah |
| 403 | bukan admin |
| 404 | jadwal tidak ada atau sudah dihapus |
| 409 | studio bentrok, jadwal sudah mulai, atau sudah ada pesanan |
| 422 | validasi: field wajib, harga, waktu lampau, film/studio tidak ada |
| 500 | kesalahan server (detail hanya di log) |
