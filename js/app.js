(() => {
    'use strict';

    const HARGA_PORSI_DEFAULT = 15000;
    const KATEGORI_PEMASUKAN = ['Tambahan Modal', 'Pendapatan Lain-lain'];
    const KATEGORI_PENGELUARAN = ['Belanja Bahan', 'Operasional/Gas', 'Lainnya'];

    const STORAGE_KEYS = {
        PENJUALAN: 'gultik_penjualans',
        PEMASUKAN: 'gultik_pemasukans',
        PENGELUARAN: 'gultik_pengeluarans',
        HARGA_PORSI: 'gultik_harga_porsi',
    };

    const state = {
        tabAktif: 'jualan',
        porsiDipilih: 0,
        hargaPorsi: bacaHargaPorsi(),
        periodeRekap: 'hari_ini',
        tanggalRekap: getLocalDateKey(),
        tanggalMulaiRekap: getLocalDateKey(),
        tanggalSelesaiRekap: getLocalDateKey(),
        periodeRiwayat: 'semua',
        metodeRiwayat: '',
        pendingDeleteAction: null,
    };

    // =========================================================================
    // Helper Format & Tanggal (Terjemahan FormatUang.php & PeriodFilter.php)
    // =========================================================================
    function getLocalDateKey(date = new Date()) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function getLocalTimeString(date = new Date()) {
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        return `${h}:${m}`;
    }

    function toDatetimeLocalValue(isoString) {
        const date = isoString ? new Date(isoString) : new Date();
        if (Number.isNaN(date.getTime())) return '';
        return `${getLocalDateKey(date)}T${getLocalTimeString(date)}`;
    }

    function formatRupiah(nominal) {
        const nilai = Number.isFinite(Number(nominal)) ? Math.round(Number(nominal)) : 0;
        const prefix = nilai < 0 ? '-Rp ' : 'Rp ';
        return prefix + Math.abs(nilai).toLocaleString('id-ID');
    }

    function normalisasiInputAngka(value) {
        if (typeof value !== 'string') return value;
        const trimmed = value.trim();
        if (trimmed === '') return '';
        if (/^\d{1,3}(\.\d{3})+$/.test(trimmed)) {
            return trimmed.replace(/\./g, '');
        }
        return trimmed;
    }

    function formatTanggalIndonesia(dateKey) {
        if (!dateKey || typeof dateKey !== 'string') return '-';
        const parts = dateKey.split('-').map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
        const [year, month, day] = parts;
        const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        return `${day} ${bulan[month - 1] || ''} ${year}`;
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function resolvePeriodeInfo(periode, tanggalDipilih, tanggalMulaiCustom, tanggalSelesaiCustom) {
        const today = new Date();
        const todayKey = getLocalDateKey(today);

        if (periode === 'hari_ini') {
            return { mulai: todayKey, selesai: todayKey, label: 'Hari Ini' };
        }
        if (periode === 'minggu_ini') {
            const start = new Date(today);
            start.setDate(start.getDate() - 6);
            const startKey = getLocalDateKey(start);
            return {
                mulai: startKey,
                selesai: todayKey,
                label: `7 Hari Terakhir (${formatTanggalIndonesia(startKey)} - ${formatTanggalIndonesia(todayKey)})`,
            };
        }
        if (periode === 'bulan_ini') {
            const start = new Date(today.getFullYear(), today.getMonth(), 1);
            const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
            const namaBulan = today.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
            return {
                mulai: getLocalDateKey(start),
                selesai: getLocalDateKey(end),
                label: `Bulan ${namaBulan}`,
            };
        }
        if (periode === 'pilih_tanggal') {
            const target = tanggalDipilih || todayKey;
            return {
                mulai: target,
                selesai: target,
                label: `Tanggal ${formatTanggalIndonesia(target)}`,
            };
        }
        if (periode === 'kustom') {
            let m = tanggalMulaiCustom || '';
            let s = tanggalSelesaiCustom || '';
            if (m && s && m > s) {
                [m, s] = [s, m];
            }
            if (!m && !s) {
                return { mulai: todayKey, selesai: todayKey, label: 'Hari Ini' };
            }
            const parts = [];
            if (m) parts.push(`Mulai ${formatTanggalIndonesia(m)}`);
            if (s) parts.push(`Sampai ${formatTanggalIndonesia(s)}`);
            return { mulai: m || null, selesai: s || null, label: parts.join(' ') };
        }
        return { mulai: null, selesai: null, label: 'Semua Waktu' };
    }

    function ambilTanggalItemPenjualan(item) {
        const raw = item.tanggal_waktu || item.waktu_transaksi;
        if (raw) {
            const parsed = new Date(raw);
            if (!Number.isNaN(parsed.getTime())) {
                return getLocalDateKey(parsed);
            }
        }
        return item.tanggal || getLocalDateKey();
    }

    function filterBerdasarkanPeriode(items, periodeInfo, isPenjualan = false) {
        if (!periodeInfo.mulai && !periodeInfo.selesai) {
            return items;
        }
        return items.filter((item) => {
            const tgl = isPenjualan ? ambilTanggalItemPenjualan(item) : (item.tanggal || '');
            if (periodeInfo.mulai && tgl < periodeInfo.mulai) return false;
            if (periodeInfo.selesai && tgl > periodeInfo.selesai) return false;
            return true;
        });
    }

    // =========================================================================
    // Storage Adapter (localStorage untuk D1, D2, D3)
    // =========================================================================
    function bacaHargaPorsi() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.HARGA_PORSI);
            const parsed = parseInt(raw, 10);
            return Number.isFinite(parsed) && parsed >= 500 ? parsed : HARGA_PORSI_DEFAULT;
        } catch {
            return HARGA_PORSI_DEFAULT;
        }
    }

    function simpanHargaPorsi(harga) {
        state.hargaPorsi = harga;
        try {
            localStorage.setItem(STORAGE_KEYS.HARGA_PORSI, String(harga));
        } catch {
            // Abaikan error kuota storage
        }
    }

    function bacaData(key) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function simpanData(key, items) {
        try {
            localStorage.setItem(key, JSON.stringify(items));
        } catch {
            tampilkanNotifikasi('Penyimpanan browser penuh. Silakan ekspor cadangan data terlebih dahulu.', 'error');
        }
    }

    function tampilkanNotifikasi(pesan, tipe = 'success') {
        const box = document.getElementById('notifikasi-global');
        if (!box) return;

        if (!pesan) {
            box.className = 'd-none mb-3';
            box.innerHTML = '';
            return;
        }

        if (tipe === 'error') {
            box.className = 'warung-alert-error d-flex align-items-center justify-content-between gap-2 mb-3';
            box.setAttribute('role', 'alert');
            box.innerHTML = `
                <div class="d-flex align-items-center gap-2">
                    <i class="bi bi-exclamation-circle-fill fs-4 flex-shrink-0" aria-hidden="true"></i>
                    <span>${escapeHtml(pesan)}</span>
                </div>
                <button type="button" class="btn btn-sm bg-white border border-danger-subtle fw-bold text-danger px-3 py-2 rounded-3 flex-shrink-0" data-tutup-notif>Tutup</button>
            `;
        } else {
            box.className = 'warung-alert-success d-flex align-items-center justify-content-between gap-2 mb-3';
            box.setAttribute('role', 'status');
            box.innerHTML = `
                <div class="d-flex align-items-center gap-2">
                    <i class="bi bi-check-circle-fill fs-4 flex-shrink-0" aria-hidden="true"></i>
                    <span>${escapeHtml(pesan)}</span>
                </div>
                <button type="button" class="btn btn-sm bg-white border border-success-subtle fw-bold text-success px-3 py-2 rounded-3 flex-shrink-0" data-tutup-notif>Tutup</button>
            `;
        }

        box.querySelector('[data-tutup-notif]')?.addEventListener('click', () => {
            tampilkanNotifikasi(null);
        });

        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // =========================================================================
    // Logika Rekap & Inferensi Kategori
    // =========================================================================
    function hitungRekapPenjualan(daftarPenjualan) {
        return daftarPenjualan.reduce(
            (acc, item) => {
                const porsi = Number(item.jumlah_porsi) || 0;
                const total = Number(item.total_harga) || 0;
                acc.total_transaksi += 1;
                acc.total_porsi += porsi;
                acc.total_omzet += total;

                if (item.metode_pembayaran === 'Tunai') {
                    acc.tunai_transaksi += 1;
                    acc.tunai_porsi += porsi;
                    acc.tunai_omzet += total;
                } else {
                    acc.qris_transaksi += 1;
                    acc.qris_porsi += porsi;
                    acc.qris_omzet += total;
                }
                return acc;
            },
            {
                total_transaksi: 0,
                total_porsi: 0,
                total_omzet: 0,
                tunai_transaksi: 0,
                tunai_porsi: 0,
                tunai_omzet: 0,
                qris_transaksi: 0,
                qris_porsi: 0,
                qris_omzet: 0,
            }
        );
    }

    function inferKategoriPengeluaran(keterangan) {
        const teks = (keterangan || '').toLowerCase();
        if (teks.includes('gas') || teks.includes('elpiji') || teks.includes('plastik') || teks.includes('listrik')) {
            return 'Operasional/Gas';
        }
        if (teks.includes('daging') || teks.includes('beras') || teks.includes('bumbu') || teks.includes('santan')) {
            return 'Belanja Bahan';
        }
        return teks ? 'Belanja Bahan' : 'Lainnya';
    }

    function inferKategoriPemasukan(keterangan) {
        const teks = (keterangan || '').toLowerCase();
        if (teks.includes('modal') || teks.includes('kembalian')) {
            return 'Tambahan Modal';
        }
        return 'Pendapatan Lain-lain';
    }

    // =========================================================================
    // Navigasi Tab Instan Tanpa Reload (4 Menu Utama)
    // =========================================================================
    function bukaTab(namaTab, bersihkanNotif = false) {
        const validTabs = ['jualan', 'kas', 'rekap', 'riwayat'];
        state.tabAktif = validTabs.includes(namaTab) ? namaTab : 'jualan';

        validTabs.forEach((tab) => {
            const section = document.getElementById(`tab-${tab}`);
            if (section) {
                section.classList.toggle('d-none', tab !== state.tabAktif);
            }
        });

        document.querySelectorAll('[data-nav-tab]').forEach((el) => {
            const aktif = el.getAttribute('data-nav-tab') === state.tabAktif;
            if (el.classList.contains('warung-desktop-link') || el.classList.contains('warung-bottom-link')) {
                el.classList.toggle('is-active', aktif);
                el.setAttribute('aria-current', aktif ? 'page' : 'false');
            }
        });

        if (bersihkanNotif) {
            tampilkanNotifikasi(null);
        }

        if (state.tabAktif === 'rekap') renderRekap();
        if (state.tabAktif === 'riwayat') renderRiwayat();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // =========================================================================
    // Menu 1: Form Penjualan (AD-01 & AD-02)
    // =========================================================================
    function setupFormPenjualan() {
        const form = document.getElementById('form-penjualan');
        const panelHarga = document.getElementById('panel-harga');
        const btnToggleHarga = document.getElementById('btn-toggle-harga');
        const btnTutupHarga = document.getElementById('btn-tutup-harga');
        const inputHargaManual = document.getElementById('input-harga-manual');
        const btnSimpanHarga = document.getElementById('btn-simpan-harga');
        const labelHargaHeader = document.getElementById('label-harga-header');
        const tampilanPorsi = document.getElementById('tampilan-porsi');
        const totalTagihanEl = document.getElementById('total-tagihan');
        const rincianTagihanEl = document.getElementById('rincian-tagihan');
        const quickPorsiBtns = document.querySelectorAll('[data-porsi-preset]');
        const quickHargaBtns = document.querySelectorAll('[data-harga-preset]');
        const metodeRadios = document.querySelectorAll('input[name="metode_pembayaran"]');

        const ambilMetode = () => {
            const checked = form?.querySelector('input[name="metode_pembayaran"]:checked');
            return checked ? checked.value : '';
        };

        const perbaruiTampilan = () => {
            const porsi = state.porsiDipilih;
            const harga = state.hargaPorsi;
            const total = porsi * harga;
            const metode = ambilMetode();

            if (tampilanPorsi) tampilanPorsi.textContent = `${porsi} Porsi`;
            if (totalTagihanEl) totalTagihanEl.textContent = formatRupiah(total);
            if (rincianTagihanEl) {
                rincianTagihanEl.textContent = `${porsi} porsi × ${formatRupiah(harga)}${metode ? ' · ' + metode.toUpperCase() : ''}`;
            }
            if (labelHargaHeader) {
                labelHargaHeader.textContent = `Harga: ${formatRupiah(harga)}/porsi`;
            }

            quickPorsiBtns.forEach((btn) => {
                const nilai = parseInt(btn.getAttribute('data-porsi-preset'), 10);
                const terpilih = nilai === porsi;
                btn.classList.toggle('is-selected', terpilih);
                btn.setAttribute('aria-pressed', terpilih ? 'true' : 'false');
            });

            quickHargaBtns.forEach((btn) => {
                const nilai = parseInt(btn.getAttribute('data-harga-preset'), 10);
                if (nilai === harga) {
                    btn.style.backgroundColor = '#14532D';
                    btn.style.borderColor = '#14532D';
                    btn.style.color = '#FFFFFF';
                } else {
                    btn.style.backgroundColor = '#FFFFFF';
                    btn.style.borderColor = '#D6D0C4';
                    btn.style.color = '#1C1917';
                }
            });
        };

        quickPorsiBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                state.porsiDipilih = parseInt(btn.getAttribute('data-porsi-preset'), 10) || 0;
                perbaruiTampilan();
            });
        });

        document.getElementById('btn-porsi-kurang')?.addEventListener('click', () => {
            state.porsiDipilih = Math.max(0, state.porsiDipilih - 1);
            perbaruiTampilan();
        });

        document.getElementById('btn-porsi-tambah')?.addEventListener('click', () => {
            state.porsiDipilih += 1;
            perbaruiTampilan();
        });

        btnToggleHarga?.addEventListener('click', () => {
            if (!panelHarga) return;
            const tersembunyi = panelHarga.classList.toggle('d-none');
            btnToggleHarga.setAttribute('aria-expanded', tersembunyi ? 'false' : 'true');
            if (!tersembunyi && inputHargaManual) {
                inputHargaManual.value = String(state.hargaPorsi);
            }
        });

        btnTutupHarga?.addEventListener('click', () => {
            panelHarga?.classList.add('d-none');
            btnToggleHarga?.setAttribute('aria-expanded', 'false');
        });

        quickHargaBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const nilai = parseInt(btn.getAttribute('data-harga-preset'), 10) || HARGA_PORSI_DEFAULT;
                simpanHargaPorsi(nilai);
                if (inputHargaManual) inputHargaManual.value = String(nilai);
                panelHarga?.classList.add('d-none');
                btnToggleHarga?.setAttribute('aria-expanded', 'false');
                perbaruiTampilan();
            });
        });

        btnSimpanHarga?.addEventListener('click', () => {
            const angka = parseInt(normalisasiInputAngka(inputHargaManual?.value || ''), 10);
            if (!Number.isFinite(angka) || angka < 500) {
                tampilkanNotifikasi('Harga per porsi minimal Rp 500.', 'error');
                return;
            }
            simpanHargaPorsi(angka);
            panelHarga?.classList.add('d-none');
            btnToggleHarga?.setAttribute('aria-expanded', 'false');
            perbaruiTampilan();
            tampilkanNotifikasi(`Harga satuan diubah menjadi ${formatRupiah(angka)}/porsi.`);
        });

        metodeRadios.forEach((radio) => radio.addEventListener('change', perbaruiTampilan));

        form?.addEventListener('submit', (event) => {
            event.preventDefault();
            const metode = ambilMetode();

            if (!Number.isFinite(state.porsiDipilih) || state.porsiDipilih <= 0) {
                tampilkanNotifikasi('Jumlah porsi harus diisi', 'error');
                return;
            }
            if (!metode) {
                tampilkanNotifikasi('Pilih metode pembayaran', 'error');
                return;
            }

            const sekarang = new Date();
            const totalHarga = state.porsiDipilih * state.hargaPorsi;
            const transaksiBaru = {
                id: `JUAL-${sekarang.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
                jumlah_porsi: state.porsiDipilih,
                harga_satuan: state.hargaPorsi,
                total_harga: totalHarga,
                metode_pembayaran: metode,
                tanggal_waktu: sekarang.toISOString(),
            };

            const daftar = bacaData(STORAGE_KEYS.PENJUALAN);
            daftar.unshift(transaksiBaru);
            simpanData(STORAGE_KEYS.PENJUALAN, daftar);

            const porsiTersimpan = state.porsiDipilih;
            state.porsiDipilih = 0;
            metodeRadios.forEach((r) => { r.checked = false; });
            perbaruiTampilan();
            renderRingkasanSamping();

            tampilkanNotifikasi(
                `Transaksi berhasil — ${porsiTersimpan} porsi (${formatRupiah(totalHarga)} · ${metode.toUpperCase()}) sudah dicatat.`
            );
        });

        perbaruiTampilan();
    }

    // =========================================================================
    // Menu 2: Form Catat Kas (AD-03)
    // =========================================================================
    function setupFormKas() {
        const form = document.getElementById('form-kas');
        const jenisRadios = document.querySelectorAll('input[name="jenis_kas"]');
        const inputNominal = document.getElementById('input-nominal-kas');
        const inputKeterangan = document.getElementById('input-keterangan-kas');
        const btnResetNominal = document.getElementById('btn-nominal-reset');
        const btnSubmit = document.getElementById('btn-kas-submit');
        const labelSubmit = document.getElementById('label-kas-submit');
        const chipsPengeluaran = document.getElementById('chips-pengeluaran');
        const chipsPemasukan = document.getElementById('chips-pemasukan');
        const quickNominalBtns = document.querySelectorAll('[data-nominal-set]');
        const quickKetBtns = document.querySelectorAll('[data-keterangan-preset]');

        const ambilJenis = () => {
            const checked = form?.querySelector('input[name="jenis_kas"]:checked');
            return checked ? checked.value : 'pengeluaran';
        };

        const syncJenis = () => {
            const jenis = ambilJenis();
            chipsPengeluaran?.classList.toggle('d-none', jenis !== 'pengeluaran');
            chipsPemasukan?.classList.toggle('d-none', jenis !== 'pemasukan');
            if (btnSubmit) {
                btnSubmit.classList.toggle('is-pengeluaran', jenis === 'pengeluaran');
                btnSubmit.classList.toggle('is-pemasukan', jenis === 'pemasukan');
            }
            if (labelSubmit) {
                labelSubmit.textContent = jenis === 'pengeluaran' ? 'Simpan Pengeluaran' : 'Simpan Pemasukan';
            }
        };

        const syncNominal = () => {
            const nilai = parseInt(inputNominal?.value, 10) || 0;
            btnResetNominal?.classList.toggle('d-none', !inputNominal?.value);
            quickNominalBtns.forEach((btn) => {
                const preset = parseInt(btn.getAttribute('data-nominal-set'), 10);
                const terpilih = nilai > 0 && nilai === preset;
                btn.classList.toggle('is-selected', terpilih);
                btn.setAttribute('aria-pressed', terpilih ? 'true' : 'false');
            });
        };

        const syncKeterangan = () => {
            const teks = inputKeterangan?.value || '';
            quickKetBtns.forEach((btn) => {
                const preset = btn.getAttribute('data-keterangan-preset') || '';
                btn.classList.toggle('is-selected', teks !== '' && teks === preset);
            });
        };

        jenisRadios.forEach((r) => r.addEventListener('change', syncJenis));

        quickNominalBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                if (!inputNominal) return;
                inputNominal.value = btn.getAttribute('data-nominal-set') || '';
                syncNominal();
            });
        });

        btnResetNominal?.addEventListener('click', () => {
            if (!inputNominal) return;
            inputNominal.value = '';
            syncNominal();
        });

        quickKetBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                if (!inputKeterangan) return;
                inputKeterangan.value = btn.getAttribute('data-keterangan-preset') || '';
                syncKeterangan();
            });
        });

        inputNominal?.addEventListener('input', syncNominal);
        inputKeterangan?.addEventListener('input', syncKeterangan);

        form?.addEventListener('submit', (event) => {
            event.preventDefault();
            const jenis = ambilJenis();
            const normalized = normalisasiInputAngka(inputNominal?.value || '');
            const nominal = /^\d+$/.test(String(normalized)) ? parseInt(normalized, 10) : 0;

            if (!Number.isFinite(nominal) || nominal <= 0) {
                tampilkanNotifikasi('Nominal tidak valid', 'error');
                return;
            }

            const ketInput = (inputKeterangan?.value || '').trim();
            const sekarang = new Date();
            const tanggal = getLocalDateKey(sekarang);

            if (jenis === 'pengeluaran') {
                const keterangan = ketInput || 'Pengeluaran operasional';
                const daftar = bacaData(STORAGE_KEYS.PENGELUARAN);
                daftar.unshift({
                    id: `KELUAR-${sekarang.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
                    kategori: inferKategoriPengeluaran(keterangan),
                    nominal,
                    keterangan,
                    tanggal,
                });
                simpanData(STORAGE_KEYS.PENGELUARAN, daftar);
                tampilkanNotifikasi(`Pengeluaran sebesar ${formatRupiah(nominal)} berhasil disimpan.`);
            } else {
                const keterangan = ketInput || 'Pemasukan tambahan';
                const daftar = bacaData(STORAGE_KEYS.PEMASUKAN);
                daftar.unshift({
                    id: `MASUK-${sekarang.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
                    kategori: inferKategoriPemasukan(keterangan),
                    nominal,
                    keterangan,
                    tanggal,
                });
                simpanData(STORAGE_KEYS.PEMASUKAN, daftar);
                tampilkanNotifikasi(`Pemasukan tambahan sebesar ${formatRupiah(nominal)} berhasil disimpan.`);
            }

            if (inputNominal) inputNominal.value = '';
            if (inputKeterangan) inputKeterangan.value = '';
            syncNominal();
            syncKeterangan();
            renderRingkasanSamping();
        });

        syncJenis();
        syncNominal();
        syncKeterangan();
    }

    // =========================================================================
    // Menu 3: Rekap & Laporan Keuangan (AD-04 & AD-05)
    // =========================================================================
    function renderRekap() {
        const container = document.getElementById('konten-rekap');
        if (!container) return;

        const periodeInfo = resolvePeriodeInfo(
            state.periodeRekap,
            state.tanggalRekap,
            state.tanggalMulaiRekap,
            state.tanggalSelesaiRekap
        );

        const semuaPenjualan = bacaData(STORAGE_KEYS.PENJUALAN);
        const semuaPemasukan = bacaData(STORAGE_KEYS.PEMASUKAN);
        const semuaPengeluaran = bacaData(STORAGE_KEYS.PENGELUARAN);

        const penjualan = filterBerdasarkanPeriode(semuaPenjualan, periodeInfo, true);
        const pemasukanList = filterBerdasarkanPeriode(semuaPemasukan, periodeInfo, false);
        const pengeluaranList = filterBerdasarkanPeriode(semuaPengeluaran, periodeInfo, false);

        const rekap = hitungRekapPenjualan(penjualan);
        const totalPenjualan = rekap.total_omzet;
        const totalPemasukanLain = pemasukanList.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0);
        const totalPengeluaran = pengeluaranList.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0);
        const saldoBersih = totalPenjualan + totalPemasukanLain - totalPengeluaran;
        const isKosongTotal = rekap.total_transaksi === 0 && pemasukanList.length === 0 && pengeluaranList.length === 0;

        const persenTunai = totalPenjualan > 0 ? Math.round((rekap.tunai_omzet / totalPenjualan) * 100) : 0;
        const persenQris = totalPenjualan > 0 ? 100 - persenTunai : 0;

        const renderDaftarKas = (items, jenis) => {
            const isKeluar = jenis === 'pengeluaran';
            return items
                .map((item) => {
                    const judul = escapeHtml(item.keterangan || item.kategori);
                    const tgl = escapeHtml(formatTanggalIndonesia(item.tanggal));
                    const kat = escapeHtml(item.kategori || '');
                    return `
                        <li class="py-3 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-3" style="border-color: var(--warung-border-soft) !important;">
                            <div>
                                <div class="fs-5 fw-bold">${judul}</div>
                                <div class="small fw-medium" style="color: var(--warung-muted);">
                                    ${tgl}${kat ? ' &middot; ' + kat : ''}
                                </div>
                            </div>
                            <div class="d-flex align-items-center gap-2">
                                <span class="fs-5 fw-bold font-mono-num" style="color: var(${isKeluar ? '--warung-red' : '--warung-green'}); font-weight: 800;">
                                    ${isKeluar ? '-' : '+'} ${formatRupiah(item.nominal)}
                                </span>
                                <button type="button"
                                        class="btn btn-sm btn-outline-secondary fw-bold px-3 py-2 rounded-3"
                                        data-edit-kas="${escapeHtml(item.id)}"
                                        data-edit-kas-jenis="${jenis}">
                                    Ubah
                                </button>
                                <button type="button"
                                        class="btn-hapus-icon"
                                        aria-label="Hapus ${judul}"
                                        data-hapus-kas="${escapeHtml(item.id)}"
                                        data-hapus-kas-jenis="${jenis}">
                                    <i class="bi bi-trash" aria-hidden="true"></i>
                                </button>
                            </div>
                        </li>
                    `;
                })
                .join('');
        };

        container.innerHTML = `
            <section aria-label="Filter Periode Laporan" class="warung-panel p-3 p-sm-4">
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                    <h2 class="h5 fw-bold mb-0" style="font-weight: 800;">Pilih Periode Laporan</h2>
                    <span class="fw-bold" style="color: var(--warung-muted);">Menampilkan: ${escapeHtml(periodeInfo.label)}</span>
                </div>

                <div class="row g-2">
                    <div class="col-6 col-sm-3"><button type="button" class="btn-periode-tab w-100 ${state.periodeRekap === 'hari_ini' ? 'is-active' : ''}" data-rekap-periode="hari_ini">Hari Ini</button></div>
                    <div class="col-6 col-sm-3"><button type="button" class="btn-periode-tab w-100 ${state.periodeRekap === 'minggu_ini' ? 'is-active' : ''}" data-rekap-periode="minggu_ini">7 Hari</button></div>
                    <div class="col-6 col-sm-3"><button type="button" class="btn-periode-tab w-100 ${state.periodeRekap === 'bulan_ini' ? 'is-active' : ''}" data-rekap-periode="bulan_ini">Bulan Ini</button></div>
                    <div class="col-6 col-sm-3"><button type="button" class="btn-periode-tab w-100 ${state.periodeRekap === 'semua' ? 'is-active' : ''}" data-rekap-periode="semua">Semua Waktu</button></div>
                </div>

                <div class="mt-2">
                    <button type="button" class="btn-periode-tab w-100 ${state.periodeRekap === 'pilih_tanggal' ? 'is-active' : ''}" data-rekap-periode="pilih_tanggal">
                        <i class="bi bi-calendar3 me-2" aria-hidden="true"></i> Pilih Tanggal Tertentu
                    </button>
                </div>

                ${
                    state.periodeRekap === 'pilih_tanggal'
                        ? `<div class="mt-3 pt-3 border-top d-flex flex-wrap align-items-center gap-3" style="border-color: var(--warung-border-soft) !important;">
                               <label for="filter-tanggal-rekap" class="fw-bold mb-0">Tanggal Dipilih:</label>
                               <input type="date" id="filter-tanggal-rekap" value="${escapeHtml(state.tanggalRekap)}" class="form-control warung-input-lg fw-bold w-auto" style="min-height: 52px; background-color: var(--warung-cream);">
                           </div>`
                        : ''
                }
            </section>

            <section aria-labelledby="judul-rekap-penjualan" class="warung-panel p-4">
                <div class="warung-panel-header">
                    <h2 id="judul-rekap-penjualan" class="h4 fw-bold mb-0" style="font-weight: 800;">
                        Rekap Penjualan (${escapeHtml(periodeInfo.label)})
                    </h2>
                </div>

                ${
                    rekap.total_transaksi === 0
                        ? `<div class="py-5 text-center">
                               <p class="h4 fw-bold mb-2" style="color: var(--warung-muted); font-weight: 800;">Data belum tersedia</p>
                               <p class="mb-0" style="color: var(--warung-subtle);">Belum ada penjualan gultik tercatat untuk periode ini.</p>
                           </div>`
                        : `<div class="mt-4 d-flex flex-column gap-4">
                               <div class="row g-3">
                                   <div class="col-12 col-sm-6">
                                       <div class="warung-cream-bordered p-3 p-sm-4 h-100">
                                           <div class="fw-bold" style="color: var(--warung-muted);">Total Mangkok / Porsi Terjual</div>
                                           <div class="display-6 fw-bold font-mono-num mt-1" style="font-weight: 800;">${rekap.total_porsi} Porsi</div>
                                           <div class="fw-semibold mt-1" style="color: var(--warung-muted);">Dari ${rekap.total_transaksi} kali transaksi</div>
                                       </div>
                                   </div>
                                   <div class="col-12 col-sm-6">
                                       <div class="rekap-omzet-box p-3 p-sm-4 h-100">
                                           <div class="fw-bold" style="color: var(--warung-green);">Total Pendapatan Penjualan</div>
                                           <div class="display-6 fw-bold font-mono-num mt-1" style="font-weight: 800; color: var(--warung-green);">${formatRupiah(rekap.total_omzet)}</div>
                                           <div class="fw-semibold mt-1" style="color: var(--warung-green-hover);">Otomatis terhitung dari penjualan</div>
                                       </div>
                                   </div>
                               </div>

                               <div>
                                   <h3 class="h5 fw-bold mb-3" style="font-weight: 800;">Rincian Metode Pembayaran (Tunai vs QRIS)</h3>
                                   <div class="row g-3">
                                       <div class="col-12 col-sm-6">
                                           <div class="warung-cream-bordered p-3 p-sm-4 h-100">
                                               <div class="d-flex align-items-center justify-content-between gap-2">
                                                   <span class="d-inline-flex align-items-center gap-2 fs-5 fw-bold" style="color: var(--warung-green); font-weight: 800;">
                                                       <i class="bi bi-cash-stack" aria-hidden="true"></i>
                                                       <span>TUNAI</span>
                                                   </span>
                                                   <span class="fw-bold font-mono-num" style="color: var(--warung-muted);">${persenTunai}%</span>
                                               </div>
                                               <div class="h3 fw-bold font-mono-num mt-2 mb-1" style="font-weight: 800;">${formatRupiah(rekap.tunai_omzet)}</div>
                                               <div class="fw-medium" style="color: var(--warung-muted);">${rekap.tunai_porsi} porsi &middot; ${rekap.tunai_transaksi} transaksi</div>
                                           </div>
                                       </div>
                                       <div class="col-12 col-sm-6">
                                           <div class="warung-cream-bordered p-3 p-sm-4 h-100">
                                               <div class="d-flex align-items-center justify-content-between gap-2">
                                                   <span class="d-inline-flex align-items-center gap-2 fs-5 fw-bold" style="color: var(--warung-amber); font-weight: 800;">
                                                       <i class="bi bi-qr-code" aria-hidden="true"></i>
                                                       <span>QRIS</span>
                                                   </span>
                                                   <span class="fw-bold font-mono-num" style="color: var(--warung-muted);">${persenQris}%</span>
                                               </div>
                                               <div class="h3 fw-bold font-mono-num mt-2 mb-1" style="font-weight: 800;">${formatRupiah(rekap.qris_omzet)}</div>
                                               <div class="fw-medium" style="color: var(--warung-muted);">${rekap.qris_porsi} porsi &middot; ${rekap.qris_transaksi} transaksi</div>
                                           </div>
                                       </div>
                                   </div>
                               </div>
                           </div>`
                }
            </section>

            <section aria-labelledby="judul-ringkasan-keuangan" class="warung-panel p-4">
                <div class="warung-panel-header">
                    <h2 id="judul-ringkasan-keuangan" class="h4 fw-bold mb-1" style="font-weight: 800;">Informasi Pemasukan &amp; Pengeluaran</h2>
                    <p class="mb-0" style="color: var(--warung-muted);">
                        Ringkasan gabungan penjualan, pemasukan tambahan, dan pengeluaran (${escapeHtml(periodeInfo.label)}).
                    </p>
                </div>

                ${
                    isKosongTotal
                        ? `<div class="py-5 text-center">
                               <p class="h4 fw-bold mb-2" style="color: var(--warung-muted); font-weight: 800;">Data belum tersedia</p>
                               <p class="mb-0" style="color: var(--warung-subtle);">Belum ada catatan penjualan, pemasukan tambahan, maupun pengeluaran pada periode ini.</p>
                           </div>`
                        : `<div class="mt-3">
                               <div class="py-3 border-bottom d-flex align-items-center justify-content-between gap-3" style="border-color: var(--warung-border-soft) !important;">
                                   <div>
                                       <div class="fs-5 fw-bold">Pendapatan Penjualan</div>
                                       <div class="small" style="color: var(--warung-muted);">Otomatis dari transaksi jualan gultik</div>
                                   </div>
                                   <div class="fs-4 fw-bold font-mono-num" style="color: var(--warung-green); font-weight: 800;">+ ${formatRupiah(totalPenjualan)}</div>
                               </div>

                               <div class="py-3 border-bottom d-flex align-items-center justify-content-between gap-3" style="border-color: var(--warung-border-soft) !important;">
                                   <div>
                                       <div class="fs-5 fw-bold">Pemasukan Lain (Non-Penjualan)</div>
                                       <div class="small" style="color: var(--warung-muted);">${pemasukanList.length} catatan pemasukan tambahan</div>
                                   </div>
                                   <div class="fs-4 fw-bold font-mono-num" style="color: var(--warung-green); font-weight: 800;">+ ${formatRupiah(totalPemasukanLain)}</div>
                               </div>

                               <div class="py-3 d-flex align-items-center justify-content-between gap-3">
                                   <div>
                                       <div class="fs-5 fw-bold">Total Pengeluaran Operasional</div>
                                       <div class="small" style="color: var(--warung-muted);">${pengeluaranList.length} catatan belanja &amp; biaya</div>
                                   </div>
                                   <div class="fs-4 fw-bold font-mono-num" style="color: var(--warung-red); font-weight: 800;">- ${formatRupiah(totalPengeluaran)}</div>
                               </div>
                           </div>

                           <div class="mt-3 p-4 d-flex flex-wrap align-items-center justify-content-between gap-3 ${saldoBersih >= 0 ? 'saldo-banner-untung' : 'saldo-banner-defisit'}">
                               <div>
                                   <div class="fs-5 fw-bold opacity-90">Saldo Bersih Usaha</div>
                                   <div class="small fw-medium opacity-75 mt-1">
                                       ${saldoBersih >= 0 ? 'Pemasukan lebih besar dari pengeluaran (Untung)' : 'Pengeluaran melebihi pemasukan (Defisit)'}
                                   </div>
                               </div>
                               <div class="display-6 fw-bold font-mono-num mb-0" style="font-weight: 800;">${formatRupiah(saldoBersih)}</div>
                           </div>`
                }

                ${
                    pengeluaranList.length > 0 || pemasukanList.length > 0
                        ? `<div class="mt-4 pt-4 border-top d-flex flex-column gap-4" style="border-color: var(--warung-border-soft) !important;">
                               ${
                                   pengeluaranList.length > 0
                                       ? `<div>
                                              <h3 class="h5 fw-bold d-flex align-items-center gap-2 mb-3" style="font-weight: 800;">
                                                  <i class="bi bi-graph-down-arrow" style="color: var(--warung-red);" aria-hidden="true"></i>
                                                  <span>Daftar Pengeluaran (${pengeluaranList.length})</span>
                                              </h3>
                                              <ul class="list-unstyled mb-0">${renderDaftarKas(pengeluaranList, 'pengeluaran')}</ul>
                                          </div>`
                                       : ''
                               }
                               ${
                                   pemasukanList.length > 0
                                       ? `<div>
                                              <h3 class="h5 fw-bold d-flex align-items-center gap-2 mb-3" style="font-weight: 800;">
                                                  <i class="bi bi-graph-up-arrow" style="color: var(--warung-green);" aria-hidden="true"></i>
                                                  <span>Daftar Pemasukan Lain (${pemasukanList.length})</span>
                                              </h3>
                                              <ul class="list-unstyled mb-0">${renderDaftarKas(pemasukanList, 'pemasukan')}</ul>
                                          </div>`
                                       : ''
                               }
                           </div>`
                        : ''
                }
            </section>
        `;

        container.querySelectorAll('[data-rekap-periode]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.periodeRekap = btn.getAttribute('data-rekap-periode') || 'hari_ini';
                renderRekap();
            });
        });

        document.getElementById('filter-tanggal-rekap')?.addEventListener('change', (e) => {
            if (e.target.value) {
                state.tanggalRekap = e.target.value;
                renderRekap();
            }
        });

        container.querySelectorAll('[data-edit-kas]').forEach((btn) => {
            btn.addEventListener('click', () => {
                bukaModalEditKas(
                    btn.getAttribute('data-edit-kas'),
                    btn.getAttribute('data-edit-kas-jenis')
                );
            });
        });

        container.querySelectorAll('[data-hapus-kas]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-hapus-kas');
                const jenis = btn.getAttribute('data-hapus-kas-jenis');
                const key = jenis === 'pengeluaran' ? STORAGE_KEYS.PENGELUARAN : STORAGE_KEYS.PEMASUKAN;
                const item = bacaData(key).find((x) => x.id === id);
                if (!item) return;

                bukaModalKonfirmasiHapus(
                    'Apakah Anda yakin ingin menghapus catatan kas berikut?',
                    `${item.kategori} — ${formatRupiah(item.nominal)}`,
                    'Ya, Hapus',
                    () => {
                        simpanData(key, bacaData(key).filter((x) => x.id !== id));
                        renderRekap();
                        renderRingkasanSamping();
                        tampilkanNotifikasi(`Catatan ${jenis} berhasil dihapus.`);
                    }
                );
            });
        });
    }

    // =========================================================================
    // Menu 4: Riwayat Penjualan (AD-06)
    // =========================================================================
    function renderRiwayat() {
        const container = document.getElementById('konten-riwayat');
        if (!container) return;

        const semua = bacaData(STORAGE_KEYS.PENJUALAN);
        const periodeInfo = resolvePeriodeInfo(state.periodeRiwayat, getLocalDateKey());
        let tampil = filterBerdasarkanPeriode(semua, periodeInfo, true);

        if (state.metodeRiwayat === 'Tunai' || state.metodeRiwayat === 'QRIS') {
            tampil = tampil.filter((item) => item.metode_pembayaran === state.metodeRiwayat);
        }

        container.innerHTML = `
            <div class="warung-panel-header d-flex flex-wrap align-items-center justify-content-between gap-3">
                <div>
                    <h2 id="judul-riwayat-penjualan" class="h3 fw-bold mb-1" style="font-weight: 800;">Riwayat Penjualan</h2>
                    <p class="mb-0" style="color: var(--warung-muted);">Daftar transaksi tersimpan (${escapeHtml(periodeInfo.label)}).</p>
                </div>

                <div class="d-flex flex-wrap align-items-center gap-2">
                    <button type="button" class="btn-periode-tab px-3 ${state.periodeRiwayat === 'hari_ini' ? 'is-active' : ''}" style="min-height: 46px;" data-riwayat-periode="hari_ini">
                        Hari Ini
                    </button>
                    <button type="button" class="btn-periode-tab px-3 ${state.periodeRiwayat === 'semua' ? 'is-active' : ''}" style="min-height: 46px;" data-riwayat-periode="semua">
                        Semua (${semua.length})
                    </button>
                    <select id="filter-metode-riwayat" class="form-select fw-bold w-auto" style="min-height: 46px; border: 2px solid var(--warung-border-btn); border-radius: 0.75rem;">
                        <option value="" ${state.metodeRiwayat === '' ? 'selected' : ''}>Semua Metode</option>
                        <option value="Tunai" ${state.metodeRiwayat === 'Tunai' ? 'selected' : ''}>Tunai</option>
                        <option value="QRIS" ${state.metodeRiwayat === 'QRIS' ? 'selected' : ''}>QRIS</option>
                    </select>
                </div>
            </div>

            ${
                tampil.length === 0
                    ? `<div class="py-5 text-center">
                           <p class="h4 fw-bold mb-2" style="color: var(--warung-muted); font-weight: 800;">Tidak ada riwayat penjualan</p>
                           <p class="mb-0" style="color: var(--warung-subtle);">
                               ${
                                   semua.length > 0
                                       ? 'Belum ada transaksi pada filter ini. Ketuk tombol Semua untuk melihat transaksi lain.'
                                       : 'Transaksi penjualan yang disimpan akan muncul di daftar ini.'
                               }
                           </p>
                       </div>`
                    : `<ul class="list-unstyled mt-2 mb-0">
                           ${tampil
                               .map((item) => {
                                   const rawTime = item.tanggal_waktu || item.waktu_transaksi;
                                   const waktu = rawTime ? new Date(rawTime) : new Date();
                                   const jam = getLocalTimeString(waktu);
                                   const tgl = formatTanggalIndonesia(getLocalDateKey(waktu));
                                   const isTunai = item.metode_pembayaran === 'Tunai';

                                   return `
                                       <li class="py-3 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-3" style="border-color: var(--warung-border-soft) !important;">
                                           <div class="d-flex align-items-center gap-3">
                                               <div class="text-center py-2 px-3 rounded-3" style="min-width: 78px; background-color: var(--warung-cream); border: 1px solid var(--warung-border);">
                                                   <div class="fs-5 fw-bold font-mono-num" style="font-weight: 800;">${escapeHtml(jam)}</div>
                                                   <div class="fw-semibold" style="font-size: 0.75rem; color: var(--warung-muted);">${escapeHtml(tgl)}</div>
                                               </div>
                                               <div>
                                                   <div class="fs-5 fw-bold" style="font-weight: 800;">${item.jumlah_porsi} Porsi</div>
                                                   <div class="small fw-medium" style="color: var(--warung-muted);">&commat;${formatRupiah(item.harga_satuan)}</div>
                                               </div>
                                           </div>

                                           <div class="d-flex align-items-center gap-2 ms-auto">
                                               <div class="text-end me-1">
                                                   <div class="fs-5 fw-bold font-mono-num" style="font-weight: 800;">${formatRupiah(item.total_harga)}</div>
                                                   <div class="mt-1 d-flex justify-content-end">
                                                       <span class="${isTunai ? 'badge-tunai' : 'badge-qris'}">
                                                           <i class="bi ${isTunai ? 'bi-cash-stack' : 'bi-qr-code'}" aria-hidden="true"></i>
                                                           <span>${isTunai ? 'TUNAI' : 'QRIS'}</span>
                                                       </span>
                                                   </div>
                                               </div>

                                               <button type="button"
                                                       class="btn btn-sm btn-outline-secondary fw-bold px-3 py-2 rounded-3"
                                                       data-edit-penjualan="${escapeHtml(item.id)}">
                                                   Ubah
                                               </button>

                                               <button type="button"
                                                       class="btn-hapus-icon"
                                                       aria-label="Hapus transaksi ${item.jumlah_porsi} porsi jam ${escapeHtml(jam)}"
                                                       data-hapus-penjualan="${escapeHtml(item.id)}">
                                                   <i class="bi bi-trash" aria-hidden="true"></i>
                                               </button>
                                           </div>
                                       </li>
                                   `;
                               })
                               .join('')}
                       </ul>`
            }
        `;

        container.querySelectorAll('[data-riwayat-periode]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.periodeRiwayat = btn.getAttribute('data-riwayat-periode') || 'semua';
                renderRiwayat();
            });
        });

        document.getElementById('filter-metode-riwayat')?.addEventListener('change', (e) => {
            state.metodeRiwayat = e.target.value || '';
            renderRiwayat();
        });

        container.querySelectorAll('[data-edit-penjualan]').forEach((btn) => {
            btn.addEventListener('click', () => {
                bukaModalEditPenjualan(btn.getAttribute('data-edit-penjualan'));
            });
        });

        container.querySelectorAll('[data-hapus-penjualan]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-hapus-penjualan');
                const item = bacaData(STORAGE_KEYS.PENJUALAN).find((x) => x.id === id);
                if (!item) return;

                bukaModalKonfirmasiHapus(
                    'Apakah Anda yakin ingin menghapus transaksi penjualan berikut?',
                    `${item.jumlah_porsi} Porsi (${formatRupiah(item.total_harga)} · ${item.metode_pembayaran})`,
                    'Ya, Hapus',
                    () => {
                        simpanData(STORAGE_KEYS.PENJUALAN, bacaData(STORAGE_KEYS.PENJUALAN).filter((x) => x.id !== id));
                        renderRiwayat();
                        renderRingkasanSamping();
                        tampilkanNotifikasi('Catatan penjualan berhasil dihapus.');
                    }
                );
            });
        });
    }

    // =========================================================================
    // Modal Bootstrap 5: Edit Penjualan, Edit Kas, & Konfirmasi Hapus
    // =========================================================================
    function bukaModalEditPenjualan(id) {
        const item = bacaData(STORAGE_KEYS.PENJUALAN).find((x) => x.id === id);
        const modalEl = document.getElementById('modalEditPenjualan');
        if (!item || !modalEl || !window.bootstrap) return;

        document.getElementById('edit-penjualan-id').value = item.id;
        document.getElementById('edit-penjualan-porsi').value = item.jumlah_porsi;
        document.getElementById('edit-penjualan-harga').value = item.harga_satuan;
        document.getElementById('edit-penjualan-waktu').value = toDatetimeLocalValue(item.tanggal_waktu || item.waktu_transaksi);

        const rTunai = document.getElementById('edit-metode-tunai');
        const rQris = document.getElementById('edit-metode-qris');
        if (rTunai && rQris) {
            rTunai.checked = item.metode_pembayaran === 'Tunai';
            rQris.checked = item.metode_pembayaran === 'QRIS';
        }

        document.getElementById('edit-penjualan-error')?.classList.add('d-none');
        perbaruiTotalModalPenjualan();
        window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    function perbaruiTotalModalPenjualan() {
        const porsi = parseInt(document.getElementById('edit-penjualan-porsi')?.value, 10) || 0;
        const harga = parseInt(document.getElementById('edit-penjualan-harga')?.value, 10) || 0;
        const totalEl = document.getElementById('edit-penjualan-total');
        if (totalEl) {
            totalEl.textContent = formatRupiah(porsi > 0 && harga > 0 ? porsi * harga : 0);
        }
        document.querySelectorAll('[data-edit-porsi-preset]').forEach((btn) => {
            const val = parseInt(btn.getAttribute('data-edit-porsi-preset'), 10);
            btn.classList.toggle('is-selected', val === porsi);
        });
    }

    function setupModalEditPenjualan() {
        const modalEl = document.getElementById('modalEditPenjualan');
        const form = document.getElementById('form-edit-penjualan');
        const inputPorsi = document.getElementById('edit-penjualan-porsi');
        const inputHarga = document.getElementById('edit-penjualan-harga');
        const errorBox = document.getElementById('edit-penjualan-error');

        document.querySelectorAll('[data-edit-porsi-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (inputPorsi) inputPorsi.value = btn.getAttribute('data-edit-porsi-preset');
                perbaruiTotalModalPenjualan();
            });
        });

        document.getElementById('edit-porsi-kurang')?.addEventListener('click', () => {
            if (!inputPorsi) return;
            const cur = parseInt(inputPorsi.value, 10) || 0;
            inputPorsi.value = String(cur > 1 ? cur - 1 : 1);
            perbaruiTotalModalPenjualan();
        });

        document.getElementById('edit-porsi-tambah')?.addEventListener('click', () => {
            if (!inputPorsi) return;
            const cur = parseInt(inputPorsi.value, 10) || 0;
            inputPorsi.value = String(cur + 1);
            perbaruiTotalModalPenjualan();
        });

        inputPorsi?.addEventListener('input', perbaruiTotalModalPenjualan);
        inputHarga?.addEventListener('input', perbaruiTotalModalPenjualan);

        form?.addEventListener('submit', (event) => {
            event.preventDefault();
            const id = document.getElementById('edit-penjualan-id').value;
            const porsi = parseInt(inputPorsi?.value, 10) || 0;
            const harga = parseInt(inputHarga?.value, 10) || 0;
            const waktuVal = document.getElementById('edit-penjualan-waktu')?.value;
            const metode = form.querySelector('input[name="edit_metode"]:checked')?.value || '';

            if (porsi <= 0) {
                if (errorBox) {
                    errorBox.textContent = 'Jumlah porsi harus diisi';
                    errorBox.classList.remove('d-none');
                }
                return;
            }
            if (!metode) {
                if (errorBox) {
                    errorBox.textContent = 'Pilih metode pembayaran';
                    errorBox.classList.remove('d-none');
                }
                return;
            }

            const hargaFinal = harga >= 500 ? harga : HARGA_PORSI_DEFAULT;
            const daftar = bacaData(STORAGE_KEYS.PENJUALAN);
            const idx = daftar.findIndex((x) => x.id === id);
            if (idx !== -1) {
                daftar[idx] = {
                    ...daftar[idx],
                    jumlah_porsi: porsi,
                    harga_satuan: hargaFinal,
                    total_harga: porsi * hargaFinal,
                    metode_pembayaran: metode,
                    tanggal_waktu: waktuVal ? new Date(waktuVal).toISOString() : daftar[idx].tanggal_waktu,
                };
                simpanData(STORAGE_KEYS.PENJUALAN, daftar);
            }

            window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
            renderRiwayat();
            renderRingkasanSamping();
            tampilkanNotifikasi('Catatan penjualan berhasil diperbarui.');
        });
    }

    function bukaModalEditKas(id, jenis) {
        const key = jenis === 'pengeluaran' ? STORAGE_KEYS.PENGELUARAN : STORAGE_KEYS.PEMASUKAN;
        const item = bacaData(key).find((x) => x.id === id);
        const modalEl = document.getElementById('modalEditKas');
        if (!item || !modalEl || !window.bootstrap) return;

        document.getElementById('edit-kas-id').value = item.id;
        document.getElementById('edit-kas-jenis').value = jenis;
        document.getElementById('modalEditKasLabel').textContent =
            jenis === 'pengeluaran' ? 'Ubah Catatan Pengeluaran' : 'Ubah Catatan Pemasukan Tambahan';

        const selectKategori = document.getElementById('edit-kas-kategori');
        const opsiKategori = jenis === 'pengeluaran' ? KATEGORI_PENGELUARAN : KATEGORI_PEMASUKAN;
        if (selectKategori) {
            selectKategori.innerHTML = opsiKategori
                .map((kat) => `<option value="${escapeHtml(kat)}" ${item.kategori === kat ? 'selected' : ''}>${escapeHtml(kat)}</option>`)
                .join('');
        }

        document.getElementById('edit-kas-nominal').value = item.nominal;
        document.getElementById('edit-kas-tanggal').value = item.tanggal || getLocalDateKey();
        document.getElementById('edit-kas-keterangan').value = item.keterangan || '';

        const btnSimpan = document.getElementById('btn-simpan-edit-kas');
        if (btnSimpan) {
            btnSimpan.classList.toggle('is-pengeluaran', jenis === 'pengeluaran');
            btnSimpan.classList.toggle('is-pemasukan', jenis === 'pemasukan');
        }

        document.getElementById('edit-kas-error')?.classList.add('d-none');
        window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    function setupModalEditKas() {
        const modalEl = document.getElementById('modalEditKas');
        const form = document.getElementById('form-edit-kas');
        const inputNominal = document.getElementById('edit-kas-nominal');
        const errorBox = document.getElementById('edit-kas-error');

        document.querySelectorAll('[data-edit-nominal]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (inputNominal) inputNominal.value = btn.getAttribute('data-edit-nominal');
            });
        });

        form?.addEventListener('submit', (event) => {
            event.preventDefault();
            const id = document.getElementById('edit-kas-id').value;
            const jenis = document.getElementById('edit-kas-jenis').value;
            const kategori = document.getElementById('edit-kas-kategori').value;
            const nominal = parseInt(normalisasiInputAngka(inputNominal?.value || ''), 10) || 0;
            const tanggal = document.getElementById('edit-kas-tanggal').value || getLocalDateKey();
            const keterangan = (document.getElementById('edit-kas-keterangan').value || '').trim();

            if (nominal <= 0) {
                if (errorBox) {
                    errorBox.textContent = 'Nominal tidak valid';
                    errorBox.classList.remove('d-none');
                }
                return;
            }

            const key = jenis === 'pengeluaran' ? STORAGE_KEYS.PENGELUARAN : STORAGE_KEYS.PEMASUKAN;
            const daftar = bacaData(key);
            const idx = daftar.findIndex((x) => x.id === id);
            if (idx !== -1) {
                daftar[idx] = {
                    ...daftar[idx],
                    kategori,
                    nominal,
                    tanggal,
                    keterangan: keterangan || (jenis === 'pengeluaran' ? 'Pengeluaran operasional' : 'Pemasukan tambahan'),
                };
                simpanData(key, daftar);
            }

            window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
            renderRekap();
            renderRingkasanSamping();
            tampilkanNotifikasi(`Catatan ${jenis} berhasil diperbarui.`);
        });
    }

    function bukaModalKonfirmasiHapus(pesan, detail, labelTombol, callback) {
        const modalEl = document.getElementById('modalKonfirmasiHapus');
        if (!modalEl || !window.bootstrap) return;

        document.getElementById('modalKonfirmasiPesan').textContent = pesan;
        document.getElementById('modalKonfirmasiDetail').textContent = detail;
        document.getElementById('btn-konfirmasi-hapus-ya').textContent = labelTombol;
        state.pendingDeleteAction = callback;

        window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    function setupModalKonfirmasiHapus() {
        const modalEl = document.getElementById('modalKonfirmasiHapus');
        document.getElementById('btn-konfirmasi-hapus-ya')?.addEventListener('click', () => {
            if (typeof state.pendingDeleteAction === 'function') {
                state.pendingDeleteAction();
            }
            state.pendingDeleteAction = null;
            window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
        });
    }

    // =========================================================================
    // Sidebar Ringkasan & Utilitas (DataDemoController + Backup JSON)
    // =========================================================================
    function renderRingkasanSamping() {
        const semuaPenjualan = bacaData(STORAGE_KEYS.PENJUALAN);
        const semuaPemasukan = bacaData(STORAGE_KEYS.PEMASUKAN);
        const semuaPengeluaran = bacaData(STORAGE_KEYS.PENGELUARAN);

        const infoHariIni = resolvePeriodeInfo('hari_ini', getLocalDateKey());
        const jualHariIni = filterBerdasarkanPeriode(semuaPenjualan, infoHariIni, true);
        const masukHariIni = filterBerdasarkanPeriode(semuaPemasukan, infoHariIni, false);
        const keluarHariIni = filterBerdasarkanPeriode(semuaPengeluaran, infoHariIni, false);

        const rekap = hitungRekapPenjualan(jualHariIni);
        const totalMasukLain = masukHariIni.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0);
        const totalKeluar = keluarHariIni.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0);
        const saldoHariIni = rekap.total_omzet + totalMasukLain - totalKeluar;

        const elPorsi = document.getElementById('side-porsi-hari-ini');
        const elOmzet = document.getElementById('side-omzet-hari-ini');
        const elTunaiQris = document.getElementById('side-tunai-qris');
        const elSaldo = document.getElementById('side-saldo-hari-ini');

        if (elPorsi) elPorsi.textContent = `${rekap.total_porsi} Porsi`;
        if (elOmzet) elOmzet.textContent = formatRupiah(rekap.total_omzet);
        if (elTunaiQris) elTunaiQris.textContent = `${formatRupiah(rekap.tunai_omzet)} / ${formatRupiah(rekap.qris_omzet)}`;
        if (elSaldo) {
            elSaldo.textContent = formatRupiah(saldoHariIni);
            elSaldo.style.color = saldoHariIni >= 0 ? 'var(--warung-green)' : 'var(--warung-red)';
        }

        const cJual = document.getElementById('side-count-penjualan');
        const cMasuk = document.getElementById('side-count-pemasukan');
        const cKeluar = document.getElementById('side-count-pengeluaran');

        if (cJual) cJual.textContent = `${semuaPenjualan.length} catatan`;
        if (cMasuk) cMasuk.textContent = `${semuaPemasukan.length} catatan`;
        if (cKeluar) cKeluar.textContent = `${semuaPengeluaran.length} catatan`;
    }

    function muatDataDemo() {
        const sekarang = new Date();
        const hariIni = getLocalDateKey(sekarang);
        const kemarinDate = new Date(sekarang);
        kemarinDate.setDate(kemarinDate.getDate() - 1);
        kemarinDate.setHours(20, 15, 0, 0);
        const kemarin = getLocalDateKey(kemarinDate);

        const demoPenjualan = [
            { id: 'DEMO-JUAL-4', jumlah_porsi: 4, harga_satuan: 15000, total_harga: 60000, metode_pembayaran: 'QRIS', tanggal_waktu: new Date(sekarang.getTime() - 25 * 60000).toISOString() },
            { id: 'DEMO-JUAL-3', jumlah_porsi: 1, harga_satuan: 15000, total_harga: 15000, metode_pembayaran: 'Tunai', tanggal_waktu: new Date(sekarang.getTime() - 60 * 60000).toISOString() },
            { id: 'DEMO-JUAL-2', jumlah_porsi: 3, harga_satuan: 15000, total_harga: 45000, metode_pembayaran: 'QRIS', tanggal_waktu: new Date(sekarang.getTime() - 120 * 60000).toISOString() },
            { id: 'DEMO-JUAL-1', jumlah_porsi: 2, harga_satuan: 15000, total_harga: 30000, metode_pembayaran: 'Tunai', tanggal_waktu: new Date(sekarang.getTime() - 180 * 60000).toISOString() },
            { id: 'DEMO-JUAL-5', jumlah_porsi: 5, harga_satuan: 15000, total_harga: 75000, metode_pembayaran: 'Tunai', tanggal_waktu: kemarinDate.toISOString() },
        ];

        const demoPemasukan = [
            { id: 'DEMO-MASUK-1', kategori: 'Pendapatan Lain-lain', nominal: 40000, keterangan: 'Titipan es teh & kerupuk', tanggal: hariIni },
            { id: 'DEMO-MASUK-2', kategori: 'Pendapatan Lain-lain', nominal: 50000, keterangan: 'Pesanan tambahan sate telur puyuh', tanggal: kemarin },
        ];

        const demoPengeluaran = [
            { id: 'DEMO-KELUAR-1', kategori: 'Belanja Bahan', nominal: 50000, keterangan: 'Beli daging sapi & jeroan', tanggal: hariIni },
            { id: 'DEMO-KELUAR-2', kategori: 'Operasional/Gas', nominal: 22000, keterangan: 'Gas elpiji 3 kg', tanggal: hariIni },
            { id: 'DEMO-KELUAR-3', kategori: 'Belanja Bahan', nominal: 30000, keterangan: 'Beras, santan & bumbu gultik', tanggal: kemarin },
        ];

        simpanData(STORAGE_KEYS.PENJUALAN, demoPenjualan);
        simpanData(STORAGE_KEYS.PEMASUKAN, demoPemasukan);
        simpanData(STORAGE_KEYS.PENGELUARAN, demoPengeluaran);
        simpanHargaPorsi(HARGA_PORSI_DEFAULT);

        renderRingkasanSamping();
        if (state.tabAktif === 'rekap') renderRekap();
        if (state.tabAktif === 'riwayat') renderRiwayat();
        tampilkanNotifikasi('Data contoh berhasil diisi ke penyimpanan Penjualan, Pemasukan, dan Pengeluaran.');
    }

    function resetSemuaData() {
        try {
            localStorage.removeItem(STORAGE_KEYS.PENJUALAN);
            localStorage.removeItem(STORAGE_KEYS.PEMASUKAN);
            localStorage.removeItem(STORAGE_KEYS.PENGELUARAN);
            localStorage.removeItem(STORAGE_KEYS.HARGA_PORSI);
        } catch {
            // Abaikan error storage
        }

        state.hargaPorsi = HARGA_PORSI_DEFAULT;
        state.porsiDipilih = 0;
        renderRingkasanSamping();
        if (state.tabAktif === 'rekap') renderRekap();
        if (state.tabAktif === 'riwayat') renderRiwayat();
        tampilkanNotifikasi('Semua data penjualan, pemasukan, dan pengeluaran telah direset.');
    }

    function eksporBackupJson() {
        const payload = {
            aplikasi: 'Sistem Pencatatan Warung Gultik Nusantara',
            dieksport_pada: new Date().toISOString(),
            harga_porsi: state.hargaPorsi,
            gultik_penjualans: bacaData(STORAGE_KEYS.PENJUALAN),
            gultik_pemasukans: bacaData(STORAGE_KEYS.PEMASUKAN),
            gultik_pengeluarans: bacaData(STORAGE_KEYS.PENGELUARAN),
        };

        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `backup-warung-gultik-${getLocalDateKey()}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        tampilkanNotifikasi('File backup JSON berhasil diunduh ke perangkat Anda.');
    }

    function setupUtilitasDanPwa() {
        const labelTanggal = document.getElementById('label-tanggal-hari-ini');
        if (labelTanggal) {
            labelTanggal.textContent = formatTanggalIndonesia(getLocalDateKey());
        }

        document.querySelectorAll('[data-nav-tab]').forEach((el) => {
            el.addEventListener('click', (event) => {
                event.preventDefault();
                bukaTab(el.getAttribute('data-nav-tab'), true);
            });
        });

        document.querySelectorAll('[data-aksi-demo]').forEach((btn) => {
            btn.addEventListener('click', muatDataDemo);
        });

        document.querySelectorAll('[data-aksi-backup]').forEach((btn) => {
            btn.addEventListener('click', eksporBackupJson);
        });

        document.querySelectorAll('[data-aksi-reset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                bukaModalKonfirmasiHapus(
                    'Hapus semua catatan penjualan, pemasukan, dan pengeluaran dari penyimpanan perangkat ini?',
                    'Semua data di localStorage akan dihapus permanen.',
                    'Ya, Hapus Semua',
                    resetSemuaData
                );
            });
        });

        const updateStatusKoneksi = () => {
            const badge = document.getElementById('status-koneksi-badge');
            if (!badge) return;
            if (navigator.onLine) {
                badge.innerHTML = '<i class="bi bi-wifi me-1" aria-hidden="true"></i> Online (Siap Offline)';
                badge.style.backgroundColor = 'var(--warung-green-soft)';
                badge.style.color = 'var(--warung-green)';
                badge.style.borderColor = 'var(--warung-green-border)';
            } else {
                badge.innerHTML = '<i class="bi bi-wifi-off me-1" aria-hidden="true"></i> Mode Offline Aktif';
                badge.style.backgroundColor = 'var(--warung-amber-soft)';
                badge.style.color = 'var(--warung-amber-text)';
                badge.style.borderColor = 'var(--warung-amber-border)';
            }
        };

        window.addEventListener('online', updateStatusKoneksi);
        window.addEventListener('offline', updateStatusKoneksi);
        updateStatusKoneksi();

        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js').catch(() => {
                    // Registrasi SW diabaikan jika dibuka langsung via file://
                });
            });
        }
    }

    // Inisialisasi Aplikasi
    setupUtilitasDanPwa();
    setupFormPenjualan();
    setupFormKas();
    setupModalEditPenjualan();
    setupModalEditKas();
    setupModalKonfirmasiHapus();
    renderRingkasanSamping();
})();
