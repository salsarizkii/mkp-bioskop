# Database

PostgreSQL 16. Skema: [`database/01_schema.sql`](../database/01_schema.sql). ERD: [erd.jpg](erd.jpg).

## Relasi
```mermaid
erDiagram
    cities ||--o{ cinemas : ""
    cinemas ||--o{ studios : ""
    studios ||--o{ seats : ""
    studios ||--o{ showtimes : ""
    movies ||--o{ showtimes : ""
    showtimes ||--o{ showtime_seats : ""
    seats ||--o{ showtime_seats : ""
    users ||--o{ bookings : ""
    showtimes ||--o{ bookings : ""
    bookings ||--o{ booking_seats : ""
    seats ||--o{ booking_seats : ""
    bookings ||--o{ payments : ""
    bookings ||--o| refunds : ""
    payments ||--o{ refunds : ""
```

## Tabel
| Tabel | Fungsi | Dipakai API saat ini |
|---|---|---|
| users | akun, hash password, peran ADMIN/CUSTOMER | ya |
| cities, cinemas, studios, seats | lokasi dan denah tetap | ya |
| movies | judul, durasi, rating usia | ya |
| showtimes | jadwal, harga, status, `deleted_at` | ya |
| showtime_seats | keadaan tiap kursi per jadwal: AVAILABLE/HELD/SOLD | ya (dibuat dan dibaca) |
| bookings | pesanan dan batas waktu bayar | hanya dicek saat ubah/hapus jadwal |
| booking_seats | riwayat kursi yang dibeli beserta harganya | belum |
| payments, refunds | uang masuk dan keluar | belum |

## Aturan yang dijaga database
| Aturan | Cara |
|---|---|
| Satu studio tidak memutar dua film bersamaan | `EXCLUDE USING gist` atas `studio_id` dan rentang waktu |
| Satu kursi satu keadaan per jadwal | primary key `(showtime_id, seat_id)` |
| Kursi HELD/SOLD selalu punya pemilik | `CHECK ((status = 'AVAILABLE') = (booking_id IS NULL))` |
| Webhook pembayaran ganda diproses sekali | `UNIQUE (provider, provider_ref)` |
| Tidak ada refund ganda | `UNIQUE (refunds.booking_id)` |
| Email unik tanpa membedakan huruf besar | indeks unik `lower(email)` |

## Indeks
| Indeks | Untuk |
|---|---|
| `ix_showtimes_start`, `ix_showtimes_movie_start` | daftar jadwal (hanya yang belum dihapus) |
| `ix_bookings_user`, `ix_bookings_showtime` | riwayat pelanggan, cek pesanan per jadwal |
| `ix_bookings_pending` | worker mencari pesanan kedaluwarsa |
| `ix_refunds_open` | antrean refund yang belum selesai |

## Konvensi
- Uang: bilangan bulat rupiah (`BIGINT`).
- Waktu: `TIMESTAMPTZ`; zona waktu bioskop di `cinemas.time_zone`.

## Mengisi database
File di `database/` dijalankan berurutan saat volume Docker pertama dibuat.
`03_demo.sql` membuat jadwal 7 hari ke depan dan aman dijalankan ulang:

```bash
docker compose exec -T db psql -U bioskop -d bioskop < database/03_demo.sql
```
