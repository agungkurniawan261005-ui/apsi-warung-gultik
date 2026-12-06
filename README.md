# Sistem Pencatatan Penjualan dan Keuangan Warung Gultik Nusantara

Aplikasi web statis **PWA Offline-First** (HTML5, Bootstrap 5 CDN, CSS kustom, Vanilla JavaScript, dan `localStorage`) untuk pencatatan transaksi penjualan, metode pembayaran (Tunai & QRIS), serta arus kas (pemasukan non-penjualan dan pengeluaran) yang dirancang khusus dengan antarmuka ramah lansia dan minim pengetikan untuk pemilik Warung Gultik Nusantara (Pak Yusda).

**Mata Kuliah:** Analisis Perancangan Sistem Informasi (APSI) — Kelompok 1 (STT Terpadu Nurul Fikri)  
**Anggota Kelompok:**
- Inayah Safitri (0110125028)
- Nazla Nabila Hidayat Lubis (0110125152)
- Agung Kurniawan (0110125049)
- Khalid Alghifari (0110125004)

---

## Fitur Utama & Alur Data (DFD)

Aplikasi menerapkan 3 Data Store DFD secara terpisah di penyimpanan lokal browser (`localStorage`):
1. **`gultik_penjualans` (D1 — Data Penjualan):** Mencatat `id`, `jumlah_porsi`, `harga_satuan`, `total_harga`, `metode_pembayaran` (`Tunai` / `QRIS`), dan `tanggal_waktu`.
2. **`gultik_pemasukans` (D2 — Data Pemasukan Non-Penjualan):** Mencatat `id`, `kategori` (`Tambahan Modal`, `Pendapatan Lain-lain`), `nominal`, `keterangan`, dan `tanggal`.
3. **`gultik_pengeluarans` (D3 — Data Pengeluaran):** Mencatat `id`, `kategori` (`Belanja Bahan`, `Operasional/Gas`, `Lainnya`), `nominal`, `keterangan`, dan `tanggal`.

### 6 Use Case Utama
1. **Catat Penjualan (AD-01):** Preset cepat 1–5 porsi, tombol `-`/`+`, ubah harga satuan (default Rp 15.000), dan kalkulasi total otomatis.
2. **Catat Metode Pembayaran (AD-02):** Pilihan kartu besar **TUNAI** atau **QRIS** untuk setiap transaksi.
3. **Catat Kas Masuk & Keluar (AD-03):** Mencatat pengeluaran operasional dan pemasukan tambahan non-penjualan secara terpisah dengan tombol cepat nominal dan keterangan.
4. **Rekap Penjualan (AD-04):** Ringkasan total porsi terjual, omzet penjualan, serta pemisahan rincian Tunai vs QRIS.
5. **Laporan Keuangan Gabungan (AD-05):** Menghitung otomatis `Pendapatan Penjualan (D1) + Pemasukan Lain (D2) - Pengeluaran (D3) = Saldo Bersih Usaha` tanpa *double counting*, lengkap dengan filter periode tanggal.
6. **Riwayat Penjualan (AD-06):** Daftar transaksi penjualan dengan filter periode & metode, serta modal Bootstrap 5 untuk koreksi (**Ubah**) dan **Hapus**.

### Fitur Tambahan PWA & Cadangan Data
- **Offline-First & Installable:** Dilengkapi `manifest.json` dan Service Worker (`sw.js`) sehingga dapat diinstal ke layar utama HP Android dan digunakan 100% tanpa kuota internet.
- **Pengaturan & Cadangan:** Tombol **Muat Data Demo**, **Ekspor Backup (JSON)**, dan **Reset Semua Data**.

---

## Struktur Proyek

```text
warung-gultik/
├── index.html       # Single Page Application (4 menu utama, sidebar, & modal Edit/Hapus)
├── css/
│   └── warung.css   # Styling kontras tinggi & ukuran tombol ramah lansia
├── js/
│   └── app.js       # Logika bisnis, CRUD localStorage, filter periode, validasi, & PWA
├── manifest.json    # Konfigurasi Web App Manifest
├── sw.js            # Service Worker untuk mode offline
├── icon.svg         # Ikon aplikasi
└── README.md        # Dokumentasi proyek
```

---

## Cara Menjalankan di Lokal & Deploy

### Menjalankan di Laptop (Server Statis)
Karena aplikasi ini murni statis (tanpa PHP framework atau database server), cukup jalankan salah satu web server statis:
- **VS Code Live Server:** Klik kanan `index.html` → **Open with Live Server**.
- **Atau via Terminal (Node / Python / PHP built-in):**
  ```bash
  npx serve .
  # atau: python -m http.server 8000
  # atau: php -S 127.0.0.1:8000
  ```
Lalu buka `http://127.0.0.1:8000` di browser.

### Deploy Gratis (Vercel / GitHub Pages / Netlify)
- **Vercel:** Impor repositori GitHub dengan branch `main`, pilih **Framework Preset: Other** (tanpa Build Command, Output Directory `.`), lalu klik **Deploy**.
- **GitHub Pages:** Masuk ke **Settings → Pages**, pilih source **Deploy from a branch** → branch `main` folder `/ (root)`.
- **Netlify:** Impor repo atau *drag-and-drop* folder root proyek ke **Netlify Drop**.
