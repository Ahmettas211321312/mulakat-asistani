'use strict';
/*
 * API anahtarı kasası (gmKey, dgKey): diskte yalnız şifreli alan durur (gmKeyEnc / dgKeyEnc, safeStorage/DPAPI).
 *  - Electron 45 ve öncesi: eşzamanlı safeStorage çağrıları, davranış eskisiyle aynı.
 *  - Electron 46+: eşzamanlı çağrılar kaldırıldı. Anahtarlar açılışta eşzamansız çözülüp yalnız RAM'de tutulur.
 *    Eski sürümün şifrelediği veri yeni API ile de çözülür (Electron belgeleri), anahtarı yeniden girmek gerekmez.
 * Kasa kullanılamıyorsa anahtar yalnız o oturum için RAM’de kalır.
 */
const SECRET_KEYS = ['gmKey', 'dgKey'];
const duzNesne = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function kasaKur({ safeStorage, readDB, degisti = () => {}, uyar = (...a) => console.warn(...a), sureMs = 5000 }) {
  const bellek = {};
  const revision = {};
  const temporary = new Set();
  const guvenli = () => {
    try { return safeStorage?.getSelectedStorageBackend?.() !== 'basic_text'; } catch { return false; }
  };
  let yeniHazir = false;
  const eskiVar = () => !!safeStorage && typeof safeStorage.isEncryptionAvailable === 'function';
  const yeniVar = () => !eskiVar() && !!safeStorage && typeof safeStorage.encryptStringAsync === 'function' && typeof safeStorage.decryptStringAsync === 'function';

  // Yeni API yanıt vermezse açılış kilitlenmesin
  function sureli(is) {
    let t;
    return Promise.race([is, new Promise((_, ret) => { t = setTimeout(() => ret(new Error('zaman aşımı')), sureMs); })]).finally(() => clearTimeout(t));
  }

  function sifrelenebilir() {
    if (!guvenli()) return false;
    if (eskiVar()) { try { return !!safeStorage.isEncryptionAvailable(); } catch { return false; } }
    return yeniHazir;
  }

  // Pencere açılmadan önce bir kez çağrılır; Electron 45'te hiçbir şey yapmaz
  async function hazirla() {
    if (!yeniVar() || !guvenli()) return false;
    try { yeniHazir = !!(await sureli(safeStorage.isAsyncEncryptionAvailable())); } catch (err) { uyar('[DB] Şifreleme hazır değil:'); }
    if (!yeniHazir) return false;
    const db = readDB();
    for (const k of SECRET_KEYS) {
      const enc = db[`${k}Enc`];
      if (typeof enc !== 'string' || !enc) continue;
      try { bellek[k] = String((await sureli(safeStorage.decryptStringAsync(Buffer.from(enc, 'base64')))).result || ''); } catch (err) {
        uyar(`[DB] ${k} çözülemedi (farklı Windows kullanıcısı/bilgisayar?). Ayarlardan yeniden girin.`);
      }
    }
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
      const val = al(db, k);
      const rev = revision[k];
      pending.push(null);
      if (!val) continue;
      if (!sifrelenebilir()) { uyarRam(k); continue; }
      try {
        if (!yeniHazir) kaydet(db, k, safeStorage.encryptString(val));
        else pending[pending.length - 1] = sureli(safeStorage.encryptStringAsync(val)).then(buf => {
          if (revision[k] !== rev) return;
          kaydet(db, k, buf);
          if (!wait) degisti();
        }).catch(() => { if (revision[k] === rev) uyarRam(k); });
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
  return { keys: () => Object.values(bellek), temporary: () => [...temporary], hazirla, gecir, encryptSecrets, decryptedView, sil, sifrelenebilir };
}

module.exports = { kasaKur, SECRET_KEYS };
