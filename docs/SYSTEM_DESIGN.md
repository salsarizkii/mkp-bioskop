# A. System Design - Platform Tiket Bioskop Online

## Flowchart (bahasa awam)
![Flowchart](flowchart.jpg)

## Topologi
![Topologi](topologi.jpg)

> Yang diimplementasikan pada skill test (bagian C) adalah login dan CRUD jadwal tayang, ditambah UI web
> untuk mencobanya (lihat [UI.md](UI.md)).
> Booking, pembayaran, refund, Redis, queue, dan worker di bawah ini adalah **rancangan**;
> tabelnya sudah tersedia di `database/01_schema.sql`.

## 1. Pemilihan kursi tanpa rebutan

**Prinsip:** database adalah satu-satunya sumber kebenaran. Setiap jadwal punya satu baris per kursi
di `showtime_seats` (primary key `showtime_id, seat_id`), jadi satu kursi tidak mungkin terjual dua kali.

Menahan kursi dilakukan dengan satu perintah atomik di dalam transaksi:

```sql
UPDATE showtime_seats
   SET status = 'HELD', booking_id = $1, held_until = now() + interval '10 minutes', updated_at = now()
 WHERE showtime_id = $2 AND seat_id = ANY($3)
   AND (status = 'AVAILABLE' OR (status = 'HELD' AND held_until < now()));
-- jika jumlah baris berubah < jumlah kursi diminta: ROLLBACK, kembalikan 409
```

Jika dua orang menekan kursi yang sama pada saat bersamaan, PostgreSQL mengunci baris itu; orang kedua
menunggu, lalu syarat `status = 'AVAILABLE'` tidak lagi terpenuhi sehingga ia gagal. Tidak perlu lock di aplikasi,
dan tetap benar walau server API berjumlah banyak.

Kursi yang dipilih diurutkan berdasarkan `seat_id` dan dikunci dengan `SELECT ... FOR UPDATE` sebelum
diubah, agar pemesanan banyak kursi tidak saling mengunci (deadlock).

**Saat pembayaran masuk (webhook):**
1. `payments` memiliki `UNIQUE (provider, provider_ref)`, jadi webhook ganda hanya diproses sekali.
2. Kursi diubah menjadi `SOLD` hanya jika `booking_id` masih milik pesanan tersebut.
3. Jika waktu tahan habis dan kursi sudah diambil orang lain, pembayaran otomatis masuk antrean refund.

**Performa saat ramai:**
- Denah kursi dan daftar jadwal dibaca dari Redis (TTL singkat); perubahan kursi disiarkan lewat pub/sub
  ke aplikasi (SSE/WebSocket). Cache boleh basi sesaat karena keputusan akhir tetap di database.
- API stateless di belakang load balancer, tinggal ditambah instance.
- Transaksi penahanan sangat pendek; pembayaran terjadi di luar transaksi.
- Antrean virtual dan rate limit untuk film yang sangat laris; anti-bot di WAF.
- Read replica untuk laporan; `showtime_seats` dan `bookings` dapat dipartisi per bulan tayang.

## 2. Pencatatan tiket terjual dan restok

| Data | Tabel |
|---|---|
| Stok kursi saat ini | `showtime_seats` (AVAILABLE / HELD / SOLD) |
| Riwayat pembelian | `bookings`, `booking_seats` (tetap ada walau direfund) |
| Uang masuk dan keluar | `payments`, `refunds` |

Stok kursi kembali (restok) pada tiga kejadian:
1. **Tidak dibayar:** setelah `held_until` lewat, kursi langsung bisa dipesan lagi (syarat di query di atas);
   worker juga merapikan status menjadi `AVAILABLE` dan pesanan menjadi `EXPIRED`.
2. **Pembayaran gagal atau dibatalkan pelanggan sebelum membayar:** kursi dilepas, pesanan `CANCELLED`.
3. **Refund satu pesanan:** setelah disetujui, kursi dilepas dan bisa dijual lagi selama film belum mulai.

Contoh laporan penjualan per jadwal:

```sql
SELECT b.showtime_id, count(*) AS tiket, sum(bs.price) AS pendapatan
  FROM bookings b JOIN booking_seats bs ON bs.booking_id = b.id
 WHERE b.status = 'PAID'
 GROUP BY b.showtime_id;
```

## 3. Refund / pembatalan dari pihak bioskop

1. Admin membatalkan jadwal dengan alasan. Dalam **satu transaksi**: `showtimes.status = 'CANCELLED'`
   (penjualan berhenti), pesanan `PENDING` menjadi `CANCELLED`, dan setiap pesanan `PAID` mendapat satu baris
   `refunds` berstatus `REQUESTED`.
2. Worker mengambil antrean dengan `SELECT ... FOR UPDATE SKIP LOCKED` lalu memanggil payment gateway
   memakai ID refund sebagai idempotency key. `UNIQUE (booking_id)` mencegah refund ganda.
3. Berhasil: refund `DONE`, pesanan `REFUNDED`, pelanggan diberi notifikasi.
4. Gagal: dicoba ulang dengan jeda bertambah; setelah batas percobaan ditandai `FAILED` untuk ditangani petugas.
5. Jika pembayaran sebuah pesanan baru masuk setelah jadwal dibatalkan, langsung dibuatkan refund.

Karena itu API jadwal **menolak** mengubah atau menghapus jadwal yang sudah mulai atau sudah punya pesanan: pembatalannya
harus lewat alur ini agar uang pelanggan tidak terlewat.

# B. Database Design
![ERD](erd.jpg)

Poin penting:
- Exclusion constraint pada `showtimes` menolak dua film bertumpuk di studio yang sama.
- Waktu selesai = jam mulai + durasi film + 15 menit bersih-bersih.
- Harga disimpan sebagai bilangan bulat rupiah; harga saat beli disalin ke `booking_seats`.
- Waktu disimpan sebagai `TIMESTAMPTZ`; filter tanggal mengikuti zona waktu bioskop (WIB/WITA/WIT).
- Hapus jadwal = soft delete (`deleted_at`).
