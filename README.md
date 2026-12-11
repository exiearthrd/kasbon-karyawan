# Kasbon Karyawan

Aplikasi internal untuk mencatat kasbon (pinjaman) karyawan: tambah kasbon, catat pembayaran atau potongan gaji, dan atur rencana potongan. Database-nya Google Sheets, backend-nya Google Apps Script, dan aplikasinya dibuka lewat URL Web app di laptop atau HP.

## Fitur

- Tambah kasbon dan catat bayar/potongan, masing-masing dengan tanggal
- Cari karyawan berdasarkan nama, lalu filter per divisi, gaji mingguan/bulanan, status (Aktif / SP 1 / SP 2 / Out), atau yang masih punya sisa
- Rencana potongan dengan dua cara: **berapa kali** (misal 3×) atau **nominal tetap per gajian** (misal Rp 700.000/bulan)
- Aturan SP:
  - **SP 1**: total sisa kasbon maksimal Rp 300.000 (bisa diubah di sheet `Pengaturan`, kunci `BATAS_SP1`)
  - **SP 2**: tidak boleh kasbon
  - **Out**: tidak bisa kasbon baru, tapi pembayaran tetap bisa dicatat
- Rangkuman per karyawan: total pinjam setahun, berapa kali kasbon dan bayar per bulan, serta buku kasbon dengan sisa setelah tiap transaksi
- Matriks frekuensi kasbon (karyawan × bulan)
- Ringkasan: total sisa, grafik kasbon vs bayar per bulan, sisa per divisi, dan daftar "perlu perhatian"
- Login pakai PIN dengan 3 peran:

| Peran | Bisa apa |
|---|---|
| Admin | Semua akses: kelola pengguna, ubah/hapus transaksi, ubah data & status SP karyawan |
| Input | Tambah kasbon, catat bayar, atur rencana potongan, tambah karyawan baru. Bisa membatalkan catatannya sendiri dalam 10 menit |
| Lihat | Hanya melihat |

Semua aturan dicek ulang di server (`Code.gs`), tidak hanya di tampilan.

## Isi repo

```
src/
  Code.gs           backend Apps Script (simpan, hitung, aturan SP, login PIN)
  Index.html        tampilan aplikasi
  appsscript.json   manifest Apps Script (zona waktu Asia/Jakarta, setelan web app)
```

> **Data karyawan tidak disimpan di repo ini.** Nama, nominal kasbon, dan status SP adalah data pribadi karyawan. Data itu hanya ada di Google Sheet perusahaan. `.gitignore` sudah memblokir file `.xlsx` dan `.csv`.

## Cara pasang

1. **Siapkan Google Sheet.** Buat spreadsheet baru di sheets.google.com. Kalau punya file database awal (.xlsx), pakai **File → Import → Upload → Replace spreadsheet**.
2. **Tempel kode.** Buka **Extensions → Apps Script**:
   - Isi `Code.gs` dengan `src/Code.gs`.
   - Klik **＋ → HTML**, beri nama `Index`, lalu isi dengan `src/Index.html`.
   - Simpan.
3. **Jalankan `setup`.** Pilih fungsi `setup`, lalu klik **Run** dan beri izin. Fungsi ini membuat sheet yang belum ada (`Karyawan`, `Transaksi`, `Pengguna`, `Pengaturan`), sheet `Rekap` berisi rumus otomatis, dan pengguna awal **Admin / PIN 123456**.
4. **Deploy.** Klik **Deploy → New deployment → Web app**, isi *Execute as: Me* dan *Who has access: Anyone*, lalu klik Deploy dan salin URL-nya.
5. **Mulai pakai.** Buka URL itu dan login dengan PIN 123456. **Segera ganti PIN Admin** di tab Pengguna. Di HP, pakai *Add to Home Screen* supaya muncul ikon seperti aplikasi.

### Memperbarui kode

Setelah mengubah kode di Apps Script, pilih **Deploy → Manage deployments → ✏️ → Version: New version**, supaya URL-nya tetap sama.

Kalau pakai [clasp](https://github.com/google/clasp), isi folder `src/` bisa langsung di-push: `clasp push` dari folder `src` setelah `clasp clone <scriptId>`.

## Struktur sheet

| Sheet | Kolom |
|---|---|
| Karyawan | ID, Nama, Divisi, Gaji, Status, Saldo Awal, Mode Potong, Potong Kali, Potong Per, Mulai Potong, Catatan, Diubah |
| Transaksi | ID, Tanggal, ID Karyawan, Nama, Jenis (Kasbon/Bayar), Nominal, Rencana Kali, Keterangan, Dicatat Oleh, Dicatat Pada |
| Pengguna | Nama, PIN, Peran (Admin/Input/Lihat), Aktif |
| Pengaturan | Kunci, Nilai, Keterangan |
| Rekap | dibuat otomatis oleh `setup()`, berisi sisa kasbon per karyawan |

Sisa kasbon = Saldo Awal + total Kasbon − total Bayar.

## Keamanan

- Siapa pun yang punya URL Web app bisa membuka halaman login, tapi datanya terlindung PIN. Bagikan URL hanya ke tim internal dan pakai PIN yang tidak mudah ditebak.
- Sesi login berlaku 6 jam. Pengguna yang dinonaktifkan di sheet `Pengguna` langsung tidak bisa memakai aplikasi lagi.
- Admin bisa melihat PIN semua pengguna di tab Pengguna.
