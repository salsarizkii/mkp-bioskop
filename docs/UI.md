# Antarmuka web

Buka `http://127.0.0.1:8090` setelah `docker compose up -d --build`. Tombol "Coba cepat" (Admin / Pelanggan)
hanya muncul di localhost.

## Semua pengguna
- Jadwal berikutnya ditampilkan paling atas dengan hitung mundur.
- Pilih tanggal (7 hari), kota, waktu tayang (pagi/siang/malam), atau cari judul.
- Dua tampilan: **Daftar** per film dan **Timeline studio** per jam.
- Klik jam tayang untuk denah kursi. Memilih kursi (maks. 8) menghitung total harga.
  Ini simulasi: kursi tidak dipesan.
- Mode terang (utama) dan mode gelap; pilihan diingat.
- Keyboard: `/` mencari, panah kiri/kanan pindah hari, `Esc` menutup panel.

## Admin
- Tombol **+ Jadwal**, atau klik bagian kosong pada timeline (studio dan jam terisi otomatis).
- Ubah atau hapus dari panel detail, untuk jadwal yang belum mulai.
- Bentrok dan penolakan lain ditampilkan dalam bahasa Indonesia.

Poster pada data contoh adalah ilustrasi SVG buatan sendiri untuk judul fiktif.
