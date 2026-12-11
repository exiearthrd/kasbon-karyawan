/**
 * KASBON KARYAWAN — EXIE ART
 * Backend Google Apps Script. Database = spreadsheet tempat script ini dipasang.
 *
 * Sheet yang dipakai:
 *  - Karyawan   : data karyawan + rencana potongan
 *  - Transaksi  : semua kasbon & pembayaran (1 baris = 1 transaksi)
 *  - Pengguna   : siapa yang boleh masuk (PIN) dan perannya
 *  - Pengaturan : batas kasbon SP 1, dll.
 *  - Rekap      : dibuat otomatis oleh setup(), berisi rumus sisa per karyawan
 *
 * Peran:
 *  - Admin : semua akses, kelola pengguna, ubah/hapus transaksi, ubah data & status SP karyawan
 *  - Input : tambah kasbon, catat bayar, atur rencana potongan, tambah karyawan baru
 *  - Lihat : hanya melihat
 */

const SH = { K: 'Karyawan', T: 'Transaksi', U: 'Pengguna', S: 'Pengaturan', R: 'Rekap' };
const HEAD = {
  K: ['ID', 'Nama', 'Divisi', 'Gaji', 'Status', 'Saldo Awal', 'Mode Potong', 'Potong Kali', 'Potong Per', 'Mulai Potong', 'Catatan', 'Diubah'],
  T: ['ID', 'Tanggal', 'ID Karyawan', 'Nama', 'Jenis', 'Nominal', 'Rencana Kali', 'Keterangan', 'Dicatat Oleh', 'Dicatat Pada'],
  U: ['Nama', 'PIN', 'Peran', 'Aktif'],
  S: ['Kunci', 'Nilai', 'Keterangan']
};
const PERAN = ['Admin', 'Input', 'Lihat'];
const STATUS = ['Aktif', 'SP1', 'SP2', 'Out'];
const SESI_DETIK = 21600; // 6 jam
const BATAL_MENIT = 10;   // pencatat boleh membatalkan transaksinya sendiri dalam 10 menit

/* ======================= WEB APP ======================= */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Kasbon Karyawan')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Jalankan SEKALI dari editor Apps Script setelah kode ditempel. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(HEAD).forEach(function (k) {
    let sh = ss.getSheetByName(SH[k]);
    if (!sh) sh = ss.insertSheet(SH[k]);
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, HEAD[k].length).setValues([HEAD[k]]);
    sh.getRange(1, 1, 1, HEAD[k].length).setFontWeight('bold').setBackground('#1B2A4A').setFontColor('#F2E9D7');
    sh.setFrozenRows(1);
  });
  // kolom ID, tanggal, PIN disimpan sebagai teks agar tidak diubah otomatis oleh Sheets
  ss.getSheetByName(SH.K).getRange('A:A').setNumberFormat('@');
  ss.getSheetByName(SH.K).getRange('J:J').setNumberFormat('@');
  ss.getSheetByName(SH.T).getRange('A:C').setNumberFormat('@');
  ss.getSheetByName(SH.U).getRange('B:B').setNumberFormat('@');
  ss.getSheetByName(SH.K).getRange('F:F').setNumberFormat('#,##0');
  ss.getSheetByName(SH.K).getRange('I:I').setNumberFormat('#,##0');
  ss.getSheetByName(SH.T).getRange('F:F').setNumberFormat('#,##0');

  const u = ss.getSheetByName(SH.U);
  if (u.getLastRow() < 2) u.appendRow(['Admin', '123456', 'Admin', true]);
  if (setting_('BATAS_SP1', null) === null) {
    ss.getSheetByName(SH.S).appendRow(['BATAS_SP1', 300000, 'Batas total sisa kasbon untuk karyawan SP 1 (Rupiah)']);
  }
  buatRekap_(ss);
  return 'Setup selesai. Lanjut ke Deploy > New deployment > Web app.';
}

function buatRekap_(ss) {
  let r = ss.getSheetByName(SH.R);
  if (!r) r = ss.insertSheet(SH.R);
  r.clear();
  r.getRange(1, 1, 1, 9).setValues([['ID', 'Nama', 'Divisi', 'Gaji', 'Status', 'Saldo Awal', 'Total Kasbon', 'Total Bayar', 'Sisa Kasbon']])
    .setFontWeight('bold').setBackground('#1B2A4A').setFontColor('#F2E9D7');
  r.getRange('A2').setFormula('=FILTER({Karyawan!A2:A,Karyawan!B2:B,Karyawan!C2:C,Karyawan!D2:D,Karyawan!E2:E,Karyawan!F2:F},Karyawan!A2:A<>"")');
  r.getRange('G2').setFormula('=ARRAYFORMULA(IF(A2:A="",,SUMIF(Transaksi!C2:C&Transaksi!E2:E,A2:A&"Kasbon",Transaksi!F2:F)))');
  r.getRange('H2').setFormula('=ARRAYFORMULA(IF(A2:A="",,SUMIF(Transaksi!C2:C&Transaksi!E2:E,A2:A&"Bayar",Transaksi!F2:F)))');
  r.getRange('I2').setFormula('=ARRAYFORMULA(IF(A2:A="",,F2:F+G2:G-H2:H))');
  r.getRange('F:I').setNumberFormat('#,##0');
  r.setFrozenRows(1);
  r.getRange('K1').setValue('Sheet ini dihitung otomatis. Jangan diketik manual.');
}

/* ======================= LOGIN ======================= */

function login(pin) {
  pin = String(pin || '').trim();
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN harus 4–8 angka.');
  const u = rows_(SH.U).find(function (r) { return String(r[1]).trim() === pin && aktif_(r[3]); });
  if (!u) { Utilities.sleep(800); throw new Error('PIN salah atau pengguna tidak aktif.'); }
  const me = { nama: String(u[0]).trim(), peran: peran_(u[2]) };
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('kasbon_' + token, JSON.stringify(me), SESI_DETIK);
  return { token: token, data: data_(me) };
}

function keluar(token) {
  if (token) CacheService.getScriptCache().remove('kasbon_' + token);
  return true;
}

function me_(token) {
  const v = token && CacheService.getScriptCache().get('kasbon_' + token);
  if (!v) throw new Error('SESI_HABIS');
  const s = JSON.parse(v);
  // cek ulang ke sheet Pengguna: kalau dinonaktifkan / peran diubah, langsung berlaku
  const u = rows_(SH.U).find(function (r) { return String(r[0]).trim() === s.nama; });
  if (!u || !aktif_(u[3])) throw new Error('SESI_HABIS');
  return { nama: s.nama, peran: peran_(u[2]) };
}

function need_(me, roles) {
  if (roles.indexOf(me.peran) < 0) throw new Error('Akses kamu (' + me.peran + ') tidak boleh melakukan ini.');
}

/* ======================= BACA DATA ======================= */

function getData(token) {
  return data_(me_(token));
}

function data_(me) {
  const K = rows_(SH.K).filter(function (r) { return r[0] !== '' && r[1] !== ''; }).map(kObj_);
  const T = rows_(SH.T).filter(function (r) { return r[0] !== '' && r[2] !== ''; }).map(function (r) {
    return [String(r[0]), String(r[4]) === 'Bayar' ? 'B' : 'K', d_(r[1]), n_(r[5]),
      r[6] === '' || r[6] === null ? null : n_(r[6]), String(r[7] || ''), String(r[2]), String(r[8] || ''),
      r[9] instanceof Date ? r[9].getTime() : 0];
  });
  const out = { karyawan: K, tx: T, me: me, batasSP1: n_(setting_('BATAS_SP1', 300000)) };
  if (me.peran === 'Admin') {
    out.pengguna = rows_(SH.U).filter(function (r) { return r[0] !== ''; }).map(function (r) {
      return { nama: String(r[0]), pin: String(r[1]), peran: peran_(r[2]), aktif: aktif_(r[3]) };
    });
    out.sheetUrl = SpreadsheetApp.getActive().getUrl();
  }
  return out;
}

/* ======================= KASBON & BAYAR ======================= */

function tambahKasbon(token, p) {
  const me = me_(token); need_(me, ['Admin', 'Input']);
  return locked_(function () {
    const k = findK_(p.karyawanId), e = kObj_(k.r);
    const n = n_(p.jml), tgl = tgl_(p.tgl);
    if (n <= 0) throw new Error('Nominal kasbon harus lebih dari 0.');
    const s = sisa_(e.id, e.saldoAwal), batas = n_(setting_('BATAS_SP1', 300000));
    if (e.status === 'SP2') throw new Error(e.nama + ' kena SP 2 — tidak boleh kasbon.');
    if (e.status === 'Out') throw new Error(e.nama + ' berstatus Out — tidak bisa kasbon baru.');
    if (e.status === 'SP1' && s + n > batas) {
      throw new Error('SP 1: total kasbon maksimal ' + rp_(batas) + '. Sisa sekarang ' + rp_(s) + ', maksimal tambah ' + rp_(Math.max(0, batas - s)) + '.');
    }
    const tot = s + n, pl = plan_(p, tot);
    let ket = String(p.ket || '').trim().slice(0, 120);
    if (pl.mode === 'nominal') ket = [ket, 'potong ' + rp_(pl.per) + '/' + (e.tipe === 'Bulanan' ? 'bulan' : 'minggu')].filter(String).join(' · ');
    const id = newId_();
    simpanPlanLama_(id, k);
    sheet_(SH.T).appendRow([id, tgl, e.id, e.nama, 'Kasbon', n, pl.kali, ket, me.nama, new Date()]);
    setPlan_(k, pl, tgl);
    return { ok: true, msg: 'Kasbon ' + e.nama + ' ' + rp_(n) + ' tersimpan', txId: id, data: data_(me) };
  });
}

function bayar(token, p) {
  const me = me_(token); need_(me, ['Admin', 'Input']);
  return locked_(function () {
    const k = findK_(p.karyawanId), e = kObj_(k.r);
    const n = n_(p.jml), tgl = tgl_(p.tgl);
    if (n <= 0) throw new Error('Nominal bayar harus lebih dari 0.');
    const s = sisa_(e.id, e.saldoAwal);
    if (s <= 0) throw new Error(e.nama + ' tidak punya sisa kasbon.');
    if (n > s) throw new Error('Melebihi sisa kasbon (' + rp_(s) + ').');
    const id = newId_();
    simpanPlanLama_(id, k);
    sheet_(SH.T).appendRow([id, tgl, e.id, e.nama, 'Bayar', n, '', String(p.ket || '').trim().slice(0, 120), me.nama, new Date()]);
    if (s - n <= 0) setPlan_(k, null);
    return { ok: true, msg: 'Pembayaran ' + e.nama + ' ' + rp_(n) + ' tersimpan' + (s - n <= 0 ? ' — lunas!' : ''), txId: id, data: data_(me) };
  });
}

/** Pencatat bisa membatalkan transaksinya sendiri dalam 10 menit; Admin kapan saja. */
function batalkan(token, p) {
  const me = me_(token); need_(me, ['Admin', 'Input']);
  return locked_(function () {
    const t = findT_(p.txId);
    const umurMenit = t.r[9] instanceof Date ? (Date.now() - t.r[9].getTime()) / 60000 : 1e9;
    if (me.peran !== 'Admin' && (String(t.r[8]) !== me.nama || umurMenit > BATAL_MENIT)) {
      throw new Error('Hanya pencatatnya (maks. ' + BATAL_MENIT + ' menit) atau Admin yang bisa membatalkan.');
    }
    cekSisaSetelah_(String(t.r[2]), t.r, null);
    t.sh.deleteRow(t.row);
    // kembalikan rencana potongan seperti sebelum transaksi ini dicatat
    const lama = CacheService.getScriptCache().get('kasbon_plan_' + p.txId);
    if (lama) { const k = findK_(String(t.r[2])); k.sh.getRange(k.row, 7, 1, 4).setValues([JSON.parse(lama)]); }
    return { ok: true, msg: 'Transaksi dibatalkan', data: data_(me) };
  });
}

function setRencana(token, p) {
  const me = me_(token); need_(me, ['Admin', 'Input']);
  return locked_(function () {
    const k = findK_(p.karyawanId), e = kObj_(k.r);
    if (p.hapus) { setPlan_(k, null); return { ok: true, msg: 'Rencana potongan dihapus', data: data_(me) }; }
    const s = sisa_(e.id, e.saldoAwal);
    if (s <= 0) throw new Error('Kasbon ' + e.nama + ' sudah lunas.');
    setPlan_(k, plan_(p, s), tgl_(p.mulai));
    return { ok: true, msg: 'Rencana potongan tersimpan', data: data_(me) };
  });
}

/* ======================= ADMIN: TRANSAKSI ======================= */

function ubahTx(token, p) {
  const me = me_(token); need_(me, ['Admin']);
  return locked_(function () {
    const t = findT_(p.id), n = n_(p.jml), tgl = tgl_(p.tgl);
    if (n <= 0) throw new Error('Nominal harus lebih dari 0.');
    const baru = t.r.slice();
    baru[1] = tgl; baru[5] = n;
    baru[6] = String(t.r[4]) === 'Kasbon' ? (n_(p.kali) || '') : '';
    baru[7] = String(p.ket || '').trim().slice(0, 120);
    cekSisaSetelah_(String(t.r[2]), t.r, baru);
    t.sh.getRange(t.row, 1, 1, baru.length).setValues([baru]);
    return { ok: true, msg: 'Transaksi diperbarui', data: data_(me) };
  });
}

function hapusTx(token, p) {
  const me = me_(token); need_(me, ['Admin']);
  return locked_(function () {
    const t = findT_(p.id);
    cekSisaSetelah_(String(t.r[2]), t.r, null);
    t.sh.deleteRow(t.row);
    return { ok: true, msg: 'Transaksi dihapus', data: data_(me) };
  });
}

/* ======================= KARYAWAN ======================= */

function simpanKaryawan(token, p) {
  const me = me_(token);
  const baru = !p.id;
  need_(me, baru ? ['Admin', 'Input'] : ['Admin']);
  return locked_(function () {
    const nama = String(p.nama || '').trim().toUpperCase().slice(0, 60);
    const divisi = String(p.divisi || '').trim().toUpperCase().slice(0, 40);
    if (!nama || !divisi) throw new Error('Nama dan divisi wajib diisi.');
    const tipe = p.tipe === 'Bulanan' ? 'Bulanan' : 'Mingguan';
    const status = STATUS.indexOf(p.status) >= 0 ? p.status : 'Aktif';
    const sh = sheet_(SH.K), v = sh.getDataRange().getValues();
    for (let i = 1; i < v.length; i++) {
      if (String(v[i][1]).trim().toUpperCase() === nama && String(v[i][0]) !== String(p.id || '')) throw new Error('Nama ' + nama + ' sudah ada.');
    }
    if (baru) {
      if (me.peran !== 'Admin' && status !== 'Aktif') throw new Error('Status SP/Out hanya bisa diatur Admin.');
      const id = slug_(nama, v);
      sh.appendRow([id, nama, divisi, tipe, status, n_(p.saldoAwal), '', '', '', '', String(p.catatan || '').slice(0, 300), new Date()]);
      return { ok: true, msg: nama + ' ditambahkan', data: data_(me) };
    }
    const k = findK_(p.id);
    const row = k.r.slice();
    row[1] = nama; row[2] = divisi; row[3] = tipe; row[4] = status; row[5] = n_(p.saldoAwal);
    row[10] = String(p.catatan || '').slice(0, 300); row[11] = new Date();
    if (row[5] + jumlahTx_(String(row[0])) < 0) throw new Error('Saldo awal itu membuat sisa kasbon minus.');
    k.sh.getRange(k.row, 1, 1, row.length).setValues([row]);
    return { ok: true, msg: 'Data karyawan diperbarui', data: data_(me) };
  });
}

function hapusKaryawan(token, p) {
  const me = me_(token); need_(me, ['Admin']);
  return locked_(function () {
    const k = findK_(p.id);
    const ada = rows_(SH.T).some(function (r) { return String(r[2]) === String(p.id); });
    if (ada) throw new Error('Karyawan ini punya riwayat transaksi. Ubah statusnya jadi Out saja supaya riwayat tetap tersimpan.');
    k.sh.deleteRow(k.row);
    return { ok: true, msg: 'Karyawan dihapus', data: data_(me) };
  });
}

/* ======================= ADMIN: PENGGUNA ======================= */

function simpanPengguna(token, p) {
  const me = me_(token); need_(me, ['Admin']);
  return locked_(function () {
    const nama = String(p.nama || '').trim().slice(0, 40);
    const pin = String(p.pin || '').trim();
    const peran = PERAN.indexOf(p.peran) >= 0 ? p.peran : 'Lihat';
    const aktif = p.aktif !== false;
    if (!nama) throw new Error('Nama wajib diisi.');
    if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN harus 4–8 angka.');
    const sh = sheet_(SH.U), v = sh.getDataRange().getValues();
    let row = -1;
    for (let i = 1; i < v.length; i++) {
      const nm = String(v[i][0]).trim();
      if (p.namaLama && nm === p.namaLama) { row = i + 1; continue; }
      if (nm.toLowerCase() === nama.toLowerCase()) throw new Error('Nama pengguna ' + nama + ' sudah ada.');
      if (String(v[i][1]).trim() === pin) throw new Error('PIN itu sudah dipakai pengguna lain. Pilih PIN lain.');
    }
    // pastikan selalu ada minimal 1 Admin aktif
    const adminLain = v.slice(1).some(function (r, i) { return i + 2 !== row && peran_(r[2]) === 'Admin' && aktif_(r[3]); });
    if (!adminLain && !(peran === 'Admin' && aktif)) throw new Error('Harus ada minimal 1 Admin aktif.');
    const nilai = [[nama, pin, peran, aktif]];
    if (row > 0) sh.getRange(row, 1, 1, 4).setValues(nilai); else sh.appendRow(nilai[0]);
    return { ok: true, msg: 'Pengguna ' + nama + ' tersimpan', data: data_(me) };
  });
}

/* ======================= HELPER ======================= */

let TZ_CACHE = null;
function tz_() { return TZ_CACHE || (TZ_CACHE = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || 'Asia/Jakarta'); }

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Sheet "' + name + '" tidak ditemukan. Jalankan setup() dulu.');
  return sh;
}
function rows_(name) {
  const sh = sheet_(name), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, HEAD[keyOf_(name)].length).getValues();
}
function keyOf_(name) { return Object.keys(SH).filter(function (k) { return SH[k] === name; })[0]; }

function kObj_(r) {
  const per = n_(r[8]);
  return {
    id: String(r[0]), nama: String(r[1]).trim(), divisi: String(r[2] || 'BELUM DIATUR').trim(),
    tipe: String(r[3]) === 'Bulanan' ? 'Bulanan' : 'Mingguan',
    status: STATUS.indexOf(String(r[4]).trim()) >= 0 ? String(r[4]).trim() : 'Aktif',
    saldoAwal: n_(r[5]),
    plan: per > 0 ? { mode: String(r[6]) === 'nominal' ? 'nominal' : 'kali', kali: n_(r[7]) || 1, per: per, mulai: d_(r[9]) } : null,
    catatan: String(r[10] || '')
  };
}
function findK_(id) {
  const sh = sheet_(SH.K), v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return { row: i + 1, r: v[i].slice(0, HEAD.K.length), sh: sh };
  throw new Error('Karyawan tidak ditemukan. Muat ulang halaman.');
}
function findT_(id) {
  const sh = sheet_(SH.T), v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return { row: i + 1, r: v[i].slice(0, HEAD.T.length), sh: sh };
  throw new Error('Transaksi tidak ditemukan. Mungkin sudah dihapus — muat ulang halaman.');
}
function jumlahTx_(kid) {
  let s = 0;
  rows_(SH.T).forEach(function (r) { if (String(r[2]) === kid) s += (String(r[4]) === 'Bayar' ? -1 : 1) * n_(r[5]); });
  return s;
}
function sisa_(kid, saldoAwal) { return n_(saldoAwal) + jumlahTx_(kid); }

/** Tolak perubahan yang membuat sisa kasbon minus di titik mana pun. */
function cekSisaSetelah_(kid, lama, baru) {
  const e = kObj_(findK_(kid).r);
  let s = e.saldoAwal + jumlahTx_(kid);
  s -= (String(lama[4]) === 'Bayar' ? -1 : 1) * n_(lama[5]);
  if (baru) s += (String(baru[4]) === 'Bayar' ? -1 : 1) * n_(baru[5]);
  if (s < 0) throw new Error('Perubahan ini membuat sisa kasbon ' + e.nama + ' minus. Cek atau hapus pembayarannya dulu.');
}

function plan_(p, tot) {
  if (tot <= 0) throw new Error('Tidak ada sisa kasbon untuk direncanakan.');
  if (p.mode === 'nominal') {
    const per = Math.min(n_(p.per), tot);
    if (per <= 0) throw new Error('Isi nominal potongan per gajian.');
    return { mode: 'nominal', per: per, kali: Math.max(1, Math.ceil(tot / per)) };
  }
  const kali = Math.min(52, Math.max(1, Math.floor(n_(p.kali)) || 1));
  return { mode: 'kali', kali: kali, per: Math.ceil(tot / kali / 1000) * 1000 };
}
function setPlan_(k, pl, mulai) {
  const v = pl ? [pl.mode, pl.kali, pl.per, mulai] : ['', '', '', ''];
  k.sh.getRange(k.row, 7, 1, 4).setValues([v]);
  k.sh.getRange(k.row, 12).setValue(new Date());
}

function simpanPlanLama_(txId, k) {
  const v = k.r.slice(6, 10).map(function (x) { return x instanceof Date ? d_(x) : x; });
  CacheService.getScriptCache().put('kasbon_plan_' + txId, JSON.stringify(v), BATAL_MENIT * 60 + 300);
}

function setting_(key, def) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SH.S);
  if (!sh || sh.getLastRow() < 2) return def;
  const r = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().find(function (x) { return String(x[0]).trim() === key; });
  return r ? r[1] : def;
}

function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Sedang ada yang menyimpan. Coba lagi beberapa detik lagi.');
  try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function n_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v === null || v === undefined ? '' : v).replace(/[^\d-]/g, '');
  return Number(s) || 0;
}
function d_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}
function tgl_(v) {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Tanggal tidak valid.');
  return s;
}
function aktif_(v) { return !(v === false || String(v).trim().toUpperCase() === 'FALSE' || String(v).trim().toUpperCase() === 'TIDAK'); }
function peran_(v) { const s = String(v || '').trim(); return PERAN.indexOf(s) >= 0 ? s : 'Lihat'; }
function rp_(n) { return 'Rp ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function newId_() { return 't' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
function slug_(nama, v) {
  const base = nama.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'k';
  const ada = {}; v.forEach(function (r) { ada[String(r[0])] = 1; });
  let id = base, i = 2;
  while (ada[id]) id = base + '-' + (i++);
  return id;
}
