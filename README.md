# Kasbon Karyawan

Aplikasi internal untuk mencatat kasbon (pinjaman) karyawan: tambah kasbon, catat pembayaran atau potongan gaji, dan atur rencana potongan. Satu halaman web dengan database **Firebase Firestore**, login **Firebase Authentication** (email + password), dan hosting gratis di **GitHub Pages**.

## Fitur

- Tambah kasbon dan catat bayar/potongan, masing-masing dengan tanggal
- Cari karyawan berdasarkan nama, lalu filter per divisi, gaji mingguan/bulanan, status (Aktif / SP 1 / SP 2 / Out), atau yang masih punya sisa
- Rencana potongan dengan dua cara: **berapa kali** (misal 3×) atau **nominal tetap per gajian** (misal Rp 700.000/bulan)
- Aturan SP:
  - **SP 1**: total sisa kasbon maksimal Rp 300.000
  - **SP 2**: tidak boleh kasbon
  - **Out**: tidak bisa kasbon baru, tapi pembayaran tetap bisa dicatat
- Rangkuman per karyawan: total pinjam setahun, berapa kali kasbon dan bayar per bulan, serta buku kasbon dengan sisa setelah tiap transaksi
- Matriks frekuensi kasbon (karyawan × bulan)
- Ringkasan: total sisa, grafik kasbon vs bayar per bulan, sisa per divisi, dan daftar "perlu perhatian"
- Data tersinkron langsung di semua perangkat
- Unduh CSV (khusus Admin)

## Peran pengguna

| Peran | Bisa apa |
|---|---|
| Admin | Semua akses: kelola pengguna, ubah/hapus transaksi, ubah data & status SP karyawan, impor data, unduh CSV |
| Input | Tambah kasbon, catat bayar, atur rencana potongan, tambah karyawan baru. Bisa membatalkan catatannya sendiri dalam 10 menit |
| Lihat | Hanya melihat |

Pembagian peran ini dikunci di server lewat `firestore.rules`, bukan hanya disembunyikan di tampilan.

## Isi repo

```
index.html        seluruh aplikasi (tampilan + logika)
firestore.rules   aturan keamanan database — tempel di Firebase Console → Firestore → Rules
```

> **Data karyawan tidak ada di repo ini.** Data tersimpan di Firestore dan hanya bisa dibaca oleh pengguna yang terdaftar di aplikasi. File impor data awal (`data-awal-kasbon.json`) **jangan** di-upload ke repo.

Config Firebase di `index.html` (apiKey dan lainnya) memang boleh terlihat publik. Itu hanya alamat proyek, bukan password. Yang menjaga data adalah `firestore.rules`.

## Cara pasang

1. **Firebase:** buat proyek, aktifkan Firestore dan Authentication (Email/Password), lalu buat satu akun Admin di Authentication → Users.
2. **Rules:** di `firestore.rules`, fungsi `adminUtama()` berisi email Admin pertama (huruf kecil). Tempel isinya di Firestore → **Rules**, lalu klik **Publish**.
3. **GitHub Pages:** di repo, buka Settings → Pages → *Deploy from a branch* → `main` / `(root)` → Save.
4. **Login pertama:** buka `https://<username>.github.io/kasbon-karyawan/` dan masuk dengan akun Admin. Akun Admin terdaftar otomatis di aplikasi.
5. **Impor data awal (opsional):** tab Pengguna → bagian Data → Impor data awal → pilih `data-awal-kasbon.json`.
6. **Tambah tim:** tab Pengguna → ＋ Pengguna. Isi nama, email, password awal, dan peran. Akun login dibuat otomatis.

## Struktur data (Firestore)

- `users/{email}` → `nama, email, peran (Admin/Input/Lihat), aktif, dibuat`
- `karyawan/{id}` → `nama, divisi, tipe (Mingguan/Bulanan), status (Aktif/SP1/SP2/Out), saldoAwal, plan, catatan, diubah, tx[]`
  - `tx[]` → `{ id, t: 'K' (kasbon) / 'B' (bayar), d: 'yyyy-mm-dd', n: nominal, k: rencana kali, c: keterangan, by: email pencatat, nm: nama pencatat, at: waktu catat }`

Sisa kasbon = `saldoAwal` + total kasbon − total bayar.
