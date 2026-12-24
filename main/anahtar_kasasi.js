'use strict';
/*
 * API anahtarı kasası (gmKey, dgKey): diskte yalnız şifreli alan durur (gmKeyEnc / dgKeyEnc, safeStorage/DPAPI).
 *  - Electron 45 ve öncesi: eşzamanlı safeStorage çağrıları, davranış eskisiyle aynı.
 *  - Electron 46+: eşzamanlı çağrılar kaldırıldı. Anahtarlar açılışta eşzamansız çözülüp yalnız RAM'de tutulur.
 *    Eski sürümün şifrelediği veri yeni API ile de çözülür (Electron belgeleri), anahtarı yeniden girmek gerekmez.
 * Şifreleme hiç kullanılamıyorsa eski düz metin davranışı aynen sürer.
 */
const SECRET_KEYS = ['gmKey', 'dgKey'];
const duzNesne = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function kasaKur({ safeStorage, readDB, degisti = () => {}, uyar = (...a) => console.warn(...a), sureMs = 5000 }) {
  const bellek = {};
  let yeniHazir = false;
  const eskiVar = () => !!safeStorage && typeof safeStorage.isEncryptionAvailable === 'function';
  const yeniVar = () => !eskiVar() && !!safeStorage && typeof safeStorage.encryptStringAsync === 'function' && typeof safeStorage.decryptStringAsync === 'function';

  // Yeni API yanıt vermezse açılış kilitlenmesin
  function sureli(is) {
    let t;
    return Promise.race([is, new Promise((_, ret) => { t = setTimeout(() => ret(new Error('zaman aşımı')), sureMs); })]).finally(() => clearTimeout(t));
  }

  function sifrelenebilir() {
    if (eskiVar()) { try { return !!safeStorage.isEncryptionAvailable(); } catch { return false; } }
    return yeniHazir;
  }

  // Pencere açılmadan önce bir kez çağrılır; Electron 45'te hiçbir şey yapmaz
  async function hazirla() {
    if (!yeniVar()) return false;
    try { yeniHazir = !!(await sureli(safeStorage.isAsyncEncryptionAvailable())); } catch (err) { uyar('[DB] Şifreleme hazır değil:', err && err.message); }
    if (!yeniHazir) return false;
    const db = readDB();
    for (const k of SECRET_KEYS) {
      const enc = db[`${k}Enc`];
      if (typeof enc !== 'string' || !enc) continue;
      try { bellek[k] = String((await sureli(safeStorage.decryptStringAsync(Buffer.from(enc, 'base64')))).result || ''); } catch (err) {
        uyar(`[DB] ${k} çözülemedi (farklı Windows kullanıcısı/bilgisayar?). Ayarlardan yeniden girin.`, err && err.message);
      }
    }
    return true;
  }

  // Açılış geçişi (yeni API): düz metin ancak şifreli alan yazıldıktan sonra silinir
  async function gecir(db) {
    if (!duzNesne(db) || !yeniHazir) return false;
    let changed = false;
    for (const k of SECRET_KEYS) {
      if (typeof db[k] !== 'string') continue;
      const val = db[k];
      try {
        if (val) { db[`${k}Enc`] = (await sureli(safeStorage.encryptStringAsync(val))).toString('base64'); bellek[k] = val; }
        delete db[k];
        changed = true;
      } catch (err) { uyar(`[DB] ${k} şifrelenemedi, düz metin kaldı:`, err && err.message); }
    }
    return changed;
  }

  // db içindeki düz metin anahtarları şifreli alana taşır; bir şey değiştiyse true
  function encryptSecrets(db) {
    if (!duzNesne(db) || !sifrelenebilir()) return false;
    let changed = false;
    for (const k of SECRET_KEYS) {
      if (typeof db[k] !== 'string') continue;
      const val = db[k];
      if (yeniHazir) {
        // Düz metin diske hiç inmez: RAM'e alınır, şifreli hâli hazır olunca yazılır
        delete db[k];
        bellek[k] = val;
        changed = true;
        if (!val) { delete db[`${k}Enc`]; continue; }
        Promise.resolve().then(() => safeStorage.encryptStringAsync(val)).then((buf) => {
          if (bellek[k] !== val) return; // bu arada yeni anahtar girildi ya da silindi
          readDB()[`${k}Enc`] = buf.toString('base64');
          degisti();
        }).catch((err) => uyar(`[DB] ${k} şifrelenemedi; yalnız bu oturumda geçerli:`, err && err.message));
        continue;
      }
      try {
        if (val) db[`${k}Enc`] = safeStorage.encryptString(val).toString('base64');
        else delete db[`${k}Enc`];
        delete db[k];
        changed = true;
      } catch (err) {
        uyar(`[DB] ${k} şifrelenemedi, düz metin kaldı:`, err && err.message);
      }
    }
    return changed;
  }

  // Renderer'a gönderilecek kopya: şifreli anahtarlar çözülür, ...Enc alanları gönderilmez
  function decryptedView(db) {
    const out = { ...(duzNesne(db) ? db : {}) };
    for (const k of SECRET_KEYS) {
      const enc = out[`${k}Enc`];
      delete out[`${k}Enc`];
      if (typeof out[k] === 'string' && out[k]) continue;
      if (yeniHazir) { if (typeof bellek[k] === 'string') out[k] = bellek[k]; else if (enc) out[k] = ''; continue; }
      if (typeof enc !== 'string' || !enc) continue;
      try {
        out[k] = sifrelenebilir() ? safeStorage.decryptString(Buffer.from(enc, 'base64')) : '';
      } catch (err) {
        out[k] = '';
        uyar(`[DB] ${k} çözülemedi (farklı Windows kullanıcısı/bilgisayar?). Ayarlardan yeniden girin.`, err && err.message);
      }
    }
    return out;
  }

  function sil(db, k) { delete db[`${k}Enc`]; delete bellek[k]; }
  return { hazirla, gecir, encryptSecrets, decryptedView, sil, sifrelenebilir };
}

module.exports = { kasaKur, SECRET_KEYS };
