# Test

```bash
docker compose up -d --wait db
TEST_DATABASE_URL="postgres://bioskop:bioskop_local@127.0.0.1:5433/bioskop?sslmode=disable" go test ./...
```
Tanpa `TEST_DATABASE_URL`, test integrasi dilewati. Test memakai database asli, bukan mock.

## Yang diperiksa (`internal/api/api_test.go`)
- Login salah password / email tidak ada: 401. Tanpa token atau token palsu: 401.
- Pelanggan membuat atau menghapus jadwal: 403.
- Buat jadwal: waktu lampau dan studio tidak ada 422; sukses 201 dengan 50 kursi; bentrok 409.
- Detail, denah kursi, katalog, daftar dengan filter, halaman UI.
- Ubah studio: 200. Hapus saat kursi ditahan: 409. Jadwal yang sudah mulai: 409 untuk ubah dan hapus.
- Setelah dihapus: detail, hapus ulang, dan denah kursi 404.

## Belum diuji otomatis
UI (diperiksa manual di browser pada lebar desktop dan 390 px) dan beban tinggi.
