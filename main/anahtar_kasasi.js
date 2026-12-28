'use strict';
/*
 * API anahtarı kasası (gmKey, dgKey) ve senkron için GitHub belirteci (gistPat): diskte yalnız şifreli alan durur (gmKeyEnc / dgKeyEnc, safeStorage/DPAPI).
 * Güncel Electron'da asenkron API kullanılır. Asenkron yol yoksa, hazır değilse ya da bir kaydı açamazsa eski eşzamanlı API denenir
 * (Electron 45'te ikisi de vardır): anahtar, görüşme başında bir zaman aşımı yüzünden kaybolmuş görünmez.
 * Kasa kullanılamıyorsa anahtar yalnız o oturum için RAM’de kalır.
 */
const SECRET_KEYS = ['gmKey', 'dgKey', 'gistPat'];
const duzNesne = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function kasaKur({ safeStorage, readDB, degisti = () => {}, uyar = (...a) => console.warn(...a), sureMs = 5000 }) {
  const bellek = {};
  const revision = {};
  const temporary = new Set();
  const tasks = new Map();
  async function settled() {
    while (tasks.size) await Promise.all([...tasks.values()]);
  }
  const guvenli = () => {
    try { return safeStorage?.getSelectedStorageBackend?.() !== 'basic_text'; } catch { return false; }
  };
  let yeniHazir = false;
  const eskiVar = () => !!safeStorage && typeof safeStorage.isEncryptionAvailable === 'function';
  const yeniVar = () => !!safeStorage && typeof safeStorage.isAsyncEncryptionAvailable === 'function' && typeof safeStorage.encryptStringAsync === 'function' && typeof safeStorage.decryptStringAsync === 'function';

  const eskiHazir = () => { try { return eskiVar() && !!safeStorage.isEncryptionAvailable(); } catch { return false; } };
  function eskiCoz(enc) {
    try { return eskiHazir() ? safeStorage.decryptString(Buffer.from(enc, 'base64')) || '' : ''; } catch { return ''; }
  }

  // Yeni API yanıt vermezse açılış kilitlenmesin
  function sureli(is) {
    let t;
    return Promise.race([is, new Promise((_, ret) => { t = setTimeout(() => ret(new Error('zaman aşımı')), sureMs); })]).finally(() => clearTimeout(t));
  }

  function sifrelenebilir() { return guvenli() && (yeniHazir || eskiHazir()); }

  // Pencere açılmadan önce alanları aynı anda yükle.
  async function hazirla() {
    if (!yeniVar() || !guvenli()) return false;
    try { yeniHazir = !!(await sureli(safeStorage.isAsyncEncryptionAvailable())); } catch (err) { uyar('[DB] Şifreleme hazır değil:'); }
    if (!yeniHazir) return false;
    const db = readDB();
    await Promise.all(SECRET_KEYS.map(async k => {
      const enc = db[`${k}Enc`];
      if (typeof enc !== 'string' || !enc || Object.hasOwn(db, k)) return;
      try {
        const { result, shouldReEncrypt } = await sureli(safeStorage.decryptStringAsync(Buffer.from(enc, 'base64')));
        if (db[`${k}Enc`] !== enc || Object.hasOwn(db, k)) return;
        bellek[k] = String(result || '');
        if (shouldReEncrypt && bellek[k]) {
          try {
            const next = await sureli(safeStorage.encryptStringAsync(bellek[k]));
            if (db[`${k}Enc`] === enc && !Object.hasOwn(db, k)) { kaydet(db, k, next); degisti(); }
          } catch { uyar(`[DB] ${k} yenilenemedi. Önceki şifreli kayıt korundu.`); }
        }
      } catch {
        const deger = eskiCoz(enc);
        if (db[`${k}Enc`] !== enc || Object.hasOwn(db, k)) return;
        if (deger) bellek[k] = deger; else uyar(`[DB] ${k} çözülemedi. Ayarlardan yeniden girin.`);
      }
    }));
    return true;
  }

  // Düz alan ve eski şifreli değer, başarısızlık dahil hiçbir yolda geri gelmez.
  function al(db, k) {
    const value = typeof db[k] === 'string' ? db[k] : '';
    delete db[k];
    delete db[`${k}Enc`];
    bellek[k] = value;
    revision[k] = (revision[k] || 0) + 1;
    if (value) temporary.add(k);
    else temporary.delete(k);
    return value;
  }
  function kaydet(db, k, buf) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('Kasa yanıt vermedi');
    db[`${k}Enc`] = buf.toString('base64');
    temporary.delete(k);
  }
  function uyarRam(k) { uyar(`[DB] ${k} şifrelenemedi, yalnız bu oturumda geçerli.`); }
  function islem(db, wait) {
    if (!duzNesne(db)) return [];
    const pending = [];
    for (const k of SECRET_KEYS) {
      if (!Object.hasOwn(db, k)) continue;
      // Boş görünen, çözülememiş anahtarı sıradan ayar kaydında silme.
      if (db[`${k}Enc`] && (db[k] === bellek[k] || (!db[k] && !bellek[k]))) {
        delete db[k];
        pending.push(null);
        continue;
      }
      const val = al(db, k);
      const rev = revision[k];
      pending.push(null);
      if (!val) continue;
      if (!sifrelenebilir()) { uyarRam(k); continue; }
      try {
        if (!yeniHazir) kaydet(db, k, safeStorage.encryptString(val));
        else {
          const task = sureli(safeStorage.encryptStringAsync(val)).then(buf => {
            if (revision[k] !== rev) return;
            kaydet(db, k, buf);
            if (!wait) degisti();
          }).catch(() => {
            if (revision[k] !== rev) return;
            try { // asenkron yol yanıt vermedi: eski yol da olmazsa anahtar yalnız RAM'de kalır
              if (!eskiHazir()) throw new Error('kasa yok');
              kaydet(db, k, safeStorage.encryptString(val));
              if (!wait) degisti();
            } catch { uyarRam(k); }
          })
            .finally(() => { if (tasks.get(k) === task) tasks.delete(k); });
          tasks.set(k, task);
          pending[pending.length - 1] = task;
        }
      } catch { uyarRam(k); }
    }
    return pending;
  }
  async function gecir(db) {
    const pending = islem(db, true);
    await Promise.all(pending);
    return pending.length > 0;
  }
  function encryptSecrets(db) { return islem(db, false).length > 0; }

  // Renderer'a gönderilecek kopya: şifreli anahtarlar çözülür, ...Enc alanları gönderilmez
  function decryptedView(db) {
    const out = { ...(duzNesne(db) ? db : {}) };
    for (const k of SECRET_KEYS) {
      const enc = out[`${k}Enc`];
      delete out[`${k}Enc`];
      if (Object.hasOwn(bellek, k)) { out[k] = bellek[k]; continue; }
      if (yeniHazir) { if (enc) out[k] = ''; continue; }
      if (typeof enc !== 'string' || !enc) continue;
      try {
        out[k] = bellek[k] = sifrelenebilir() ? safeStorage.decryptString(Buffer.from(enc, 'base64')) : '';
      } catch (err) {
        out[k] = '';
        uyar(`[DB] ${k} çözülemedi (farklı Windows kullanıcısı/bilgisayar?). Ayarlardan yeniden girin.`);
      }
    }
    return out;
  }

  function sil(db, k) { db[k] = ''; al(db, k); delete bellek[k]; }
  return { settled, pending: () => tasks.size > 0, keys: () => Object.values(bellek), temporary: () => [...temporary], hazirla, gecir, encryptSecrets, decryptedView, sil, sifrelenebilir };
}

module.exports = { kasaKur, SECRET_KEYS };
