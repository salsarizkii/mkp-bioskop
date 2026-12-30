# Arsitektur

Dokumen ini menjelaskan yang **sudah dibuat**. Rancangan skala nasional (Redis, queue, worker,
payment gateway) ada di [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md) dan belum diimplementasikan.

```mermaid
flowchart LR
    B[Browser / Postman] -->|HTTP JSON| A[API Go]
    A -->|pgx pool| D[(PostgreSQL 16)]
    A -.->|file statis tertanam| B
```

## Teknologi
| Bagian | Pilihan | Alasan |
|---|---|---|
| Bahasa | Go 1.26, `net/http` | Routing method + path sudah ada di standard library |
| Database | PostgreSQL 16, `pgx/v5` | Exclusion constraint dan row lock dipakai untuk integritas |
| Autentikasi | JWT HS256 1 jam, bcrypt | Stateless, server bisa ditambah tanpa sesi bersama |
| UI | HTML, CSS, JavaScript biasa | Tanpa build step, ikut dalam satu binary lewat `go:embed` |

## Struktur
```
cmd/api/main.go            konfigurasi, koneksi database, timeout, graceful shutdown
internal/api/server.go     routing, format response, pemetaan error
internal/api/auth.go       login, middleware auth dan admin
internal/api/showtimes.go  CRUD jadwal tayang
internal/api/catalog.go    data film, studio, dan denah kursi (hanya baca)
internal/api/web.go        menyajikan UI beserta header keamanannya
internal/api/web/          UI
database/                  01 skema, 02 data dasar, 03 jadwal contoh
```

## Alur membuat jadwal
```mermaid
sequenceDiagram
    participant C as Klien
    participant A as API
    participant D as PostgreSQL
    C->>A: POST /api/v1/showtimes (Bearer token)
    A->>A: cek token, peran ADMIN, validasi input
    A->>D: BEGIN, baca durasi film
    A->>D: INSERT showtimes (ends_at = mulai + durasi + 15 menit)
    D-->>A: ditolak bila bertumpuk di studio yang sama (409)
    A->>D: INSERT showtime_seats untuk semua kursi studio, COMMIT
    A-->>C: 201 + data jadwal
```

## Keputusan penting
- **Bentrok jadwal dicegah database**, bukan dicek dulu di aplikasi, sehingga aman saat request bersamaan.
- **Ubah/hapus mengunci baris** (`FOR UPDATE`) lalu ditolak bila jadwal sudah mulai, kursi terjual/ditahan,
  atau pernah dipesan.
- **Soft delete** agar riwayat bisa diaudit.
- **Pesan error internal tidak dikirim ke klien**; detailnya hanya di log server.
- **Keamanan:** query berparameter, batas body 64 KB, field JSON tak dikenal ditolak, waktu respons login
  dibuat mirip untuk email yang tidak ada, UI memakai Content-Security-Policy dan tidak memakai `innerHTML`.

## Batasan yang diketahui
- Pemesanan, pembayaran, dan refund baru berupa rancangan dan tabel; memilih kursi di UI hanya simulasi harga.
- Belum ada rate limit login (di rancangan ditempatkan pada gateway) dan belum ada uji beban.
- Token tetap berlaku sampai kedaluwarsa walau akun dinonaktifkan.
- UI menampilkan dan menerima jam WIB saja. Skema dan filter tanggal API sudah mendukung zona waktu per bioskop.
- UI memuat paling banyak 100 jadwal per tanggal.
- Film, studio, dan pengguna belum punya endpoint CRUD; diisi lewat SQL.
