/* ============================================================
 * Copilot PRO — PWA uyum köprüsü (yalnızca dist-pwa çıktısında yüklenir)
 * Electron köprüsü (preload.js → window.copilot) YOKSA aynı arayüzü tarayıcı API'leriyle kurar:
 *   - Veritabanı   → yalnızca bu cihazın localStorage'ı (hiçbir ara sunucu yok)
 *   - Gemini       → doğrudan Google'a fetch (akışlı); SW ve HTTP önbelleği devre dışı
 *   - Mikrofon     → dokunuşla uyanan AudioContext + getUserMedia; 16 kHz PCM'e app.js'teki worklet çevirir
 *   - Masaüstüne özel kanallar (pencere, ekran görüntüsü, güncelleme, site çekme) kapalıdır
 * Renderer dosyaları çatallanmaz; app.js masaüstünde de burada da aynı dosyadır.
 * ============================================================ */
(function (root) {
  'use strict';
  if (root.electronAPI || root.copilot) return; // masaüstü: hiçbir şey yapma

  const PREFIX = 'copilotpro:';
  const LLM_HOST = 'generativelanguage.googleapis.com';
  const JD_MSG = 'Mobilde ilanı JD kutusuna yapıştırın (site çekme yalnızca bilgisayar sürümünde var).';
  const COMPANY_MSG = 'Mobilde şirket bilgisini kutuya yapıştırın (site çekme yalnızca bilgisayar sürümünde var).';
  const DEVICE_DEFAULTS = { ansFontSize: '16px' };

  /* ---------- Olaylar ---------- */
  const listeners = new Map();
  function on(channel, fn) {
    if (typeof fn !== 'function') return () => {};
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(fn);
    return () => listeners.get(channel).delete(fn);
  }
  function emit(channel, ...args) {
    (listeners.get(channel) || []).forEach((fn) => { try { fn(...args); } catch (err) { console.error(err); } });
  }

  /* ---------- Kalıcı depo: anahtar başına bir localStorage kaydı ---------- */
  let storageWarned = false;
  function storageFail(err) {
    console.warn('[Depo]', err && err.name);
    if (storageWarned) return;
    storageWarned = true;
    const full = err && /quota/i.test(`${err.name} ${err.message}`);
    setTimeout(() => {
      storageWarned = false;
      emit('pwa-uyari', full
        ? 'Telefonun uygulama depolama alanı doldu; son değişiklik kaydedilemedi. Yedek alıp eski şirket hafızalarını sil.'
        : 'Tarayıcı kayıt yapmaya izin vermiyor; değişiklikler uygulama kapanınca kaybolur. Gizli sekmede olmadığından emin ol.');
    }, 300);
  }
  const isDbKey = (k) => typeof k === 'string' && !!k && !/Enc$|^(?:__proto__|constructor|prototype|masraf:)/.test(k);
  // Masaüstündeki safeStorage mobilde bulunmaz. Uygulama açılışta geçici anahtar kipini seçer.
  let sessionKeys = false;
  let oturumPat = ''; // GitHub belirteci (senkron)
  const PERSIST_FLAG = 'copilotpro_persist_keys';
  let persistKeys = false;
  try { persistKeys = root.localStorage.getItem(PERSIST_FLAG) === '1'; } catch {}
  function setPersistKeys(enabled, current) {
    if (enabled) {
      try { root.localStorage.setItem(PERSIST_FLAG, '1'); }
      catch (err) { storageFail(err); return false; }
      persistKeys = true;
      sessionKeys = false;
      if (current && typeof current === 'object') {
        for (const key of privateKeys) {
          if (typeof current[key] === 'string' && current[key]) writeKey(key, current[key]);
        }
        if (oturumPat && !current.gistPat) writeKey('gistPat', oturumPat);
      }
      return true;
    }
    persistKeys = false;
    sessionKeys = true;
    try { root.localStorage.removeItem(PERSIST_FLAG); } catch (err) { storageFail(err); }
    const pat = kayitliPat(); // diskten silinir ama bu oturumda kalır: Ayarlar "kayıtlı" derken senkron "belirteç yok" demesin
    for (const key of privateKeys) writeKey(key, undefined);
    oturumPat = pat;
    return false;
  }
  function kayitliPat() {
    if (oturumPat) return oturumPat;
    try { const v = JSON.parse(root.localStorage.getItem(`${PREFIX}gistPat`)); return typeof v === 'string' ? v : ''; } catch { return ''; }
  }
  const failedWrites = new Set();
  const neden = {}; // anahtar → yazılamama nedeni (ekranda söylenir)
  const dbStatus = () => ({ temporary: persistKeys ? [] : [...privateKeys], writeFailed: failedWrites.size > 0, failed: [...failedWrites], neden: { ...neden } });
  const privateKeys = new Set(['gmKey', 'dgKey', 'gistPat']);
  function useSessionKeys() {
    if (persistKeys) return;
    sessionKeys = true;
    const pat = kayitliPat(); // eski sürümden kalan düz kayıt: Gemini/Deepgram anahtarı gibi bir kez RAM'e alınır
    for (const key of privateKeys) writeKey(key, undefined);
    oturumPat = pat;
  }
  /* Masraf kayıtları şirket şirket saklanır: copilotpro:masraf:<şirket> = "<sürüm>|<json>". Yalnız değişen şirket yazılır; başka sekmede
   * değişmiş şirketin üstüne eski kopya yazılmaz (sürüm tutmaz, kayıt reddedilir). Eski tek parça kayıt açılışta şirketlere ayrılır */
  const MASRAF = `${PREFIX}masraf:`;
  const ESKI = `${PREFIX}masraf`;
  const bilinen = new Map(); // şirket → { surum, metin }: bu sekmenin son okuduğu ya da yazdığı
  const surumu = (ham) => (ham === null ? '' : ham.slice(0, Math.max(0, ham.indexOf('|'))) || 'bozuk');
  const eskiHarita = () => { try { const j = JSON.parse(root.localStorage.getItem(ESKI)); return j && typeof j === 'object' && !Array.isArray(j) ? j : null; } catch { return null; } };
  const eskiYaz = (m) => (Object.keys(m).length ? root.localStorage.setItem(ESKI, JSON.stringify(m)) : root.localStorage.removeItem(ESKI));
  const temizMetin = (ad, v) => { const m = root.VERI ? root.VERI.clean('masraf', { [ad]: v }) : { [ad]: v }; return JSON.stringify(m[ad]); }; // app.js'in göndereceği biçim: değişmeyen şirket değişmiş görünmez
  const guvenliAd = ad => !!ad && !['__proto__', 'constructor', 'prototype'].includes(ad);
  const sirketKaydi = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function masrafOku() {
    const depo = root.localStorage; const out = {}; const adlar = []; bilinen.clear();
    for (let i = 0; i < depo.length; i++) { const k = depo.key(i); if (k && k.startsWith(MASRAF)) adlar.push(k.slice(MASRAF.length)); }
    adlar.forEach((ad) => {
      const ham = depo.getItem(MASRAF + ad); const surum = surumu(ham); let v;
      if (!guvenliAd(ad)) return;
      try {
        if (surum !== 'bozuk') v = JSON.parse(ham.slice(ham.indexOf('|') + 1));
        if (!sirketKaydi(v)) v = undefined;
      } catch { /* bozuk kayıt atlanır, silinmez */ }
      bilinen.set(ad, { surum, metin: v === undefined ? undefined : temizMetin(ad, v) }); if (v !== undefined) out[ad] = v;
    });
    const eski = eskiHarita(); if (!eski) return adlar.length ? out : undefined;
    Object.keys(eski).forEach((ad) => {
      if (!guvenliAd(ad)) return;
      const v = eski[ad]; if (Object.hasOwn(out, ad)) { delete eski[ad]; return; } // yarım kalmış geçiş: şirket kaydı geçerlidir
      if (!sirketKaydi(v)) return;
      // Bozuk yeni kaydı koru. Eski kopya ancak ilk başarılı kullanıcı kaydında kaldırılır.
      if (bilinen.has(ad)) {
        out[ad] = v;
        bilinen.get(ad).metin = temizMetin(ad, v);
        return;
      }
      out[ad] = v; const ham = `1.${damga()}|${JSON.stringify(v)}`; let surum = ''; const kalan = { ...eski }; delete kalan[ad];
      try { depo.setItem(MASRAF + ad, ham); surum = surumu(ham); } catch { // iki kopyaya yer yok: önce eskisi küçülür, olmazsa geri konur
        try { eskiYaz(kalan); depo.setItem(MASRAF + ad, ham); surum = surumu(ham); } catch { try { eskiYaz(eski); } catch { /* yoksay */ } }
      }
      if (surum) delete eski[ad]; bilinen.set(ad, { surum, metin: temizMetin(ad, v) });
    });
    try { eskiYaz(eski); } catch { /* şirket kayıtları geçerli; eskisi sonraki açılışta temizlenir */ }
    return out;
  }
  const damga = () => Math.random().toString(36).slice(2, 10);
  function masrafYaz(harita) {
    const depo = root.localStorage; const m = harita && typeof harita === 'object' ? harita : {}; const is = [];
    Object.keys(m).filter(guvenliAd).forEach((ad) => { const metin = JSON.stringify(m[ad]); const b = bilinen.get(ad); if (metin !== undefined && (!b || b.metin !== metin)) is.push({ ad, metin, surum: b ? b.surum : '' }); });
    bilinen.forEach((b, ad) => { if (b.metin !== undefined && !Object.prototype.hasOwnProperty.call(m, ad)) is.push({ ad, metin: undefined, surum: b.surum }); });
    is.forEach((x) => { x.once = depo.getItem(MASRAF + x.ad); });
    const cakisan = is.find((x) => surumu(x.once) !== x.surum);
    if (cakisan) throw Object.assign(new Error(`${cakisan.ad} şirketinin masraf kaydı başka bir sekmede değişmiş. Uygulamayı yenile, sonra yeniden dene.`), { name: 'SurumHatasi' });
    const eski = eskiHarita(); const yazilan = [];
    try {
      is.forEach((x) => { // biri yazılamazsa hepsi eski hâline döner
        yazilan.push(x); if (x.metin === undefined) { depo.removeItem(MASRAF + x.ad); return; }
        x.yeni = `${(parseInt(x.surum, 10) || 0) + 1}.${damga()}`; depo.setItem(MASRAF + x.ad, `${x.yeni}|${x.metin}`);
      });
      if (eski && is.some((x) => x.ad in eski)) { is.forEach((x) => { delete eski[x.ad]; }); eskiYaz(eski); }
    } catch (err) {
      yazilan.reverse().forEach((x) => { if (x.once === null) depo.removeItem(MASRAF + x.ad); else depo.setItem(MASRAF + x.ad, x.once); });
      throw err;
    }
    is.forEach((x) => { if (x.metin === undefined) bilinen.delete(x.ad); else bilinen.set(x.ad, { surum: x.yeni, metin: x.metin }); });
  }
  function writeKey(key, value) {
    if (key === 'gistPat') oturumPat = typeof value === 'string' ? value : ''; // kalıcı saklama kapalıysa yalnız bu oturumda
    if (sessionKeys && privateKeys.has(key)) value = undefined;
    if (!isDbKey(key)) return;
    try {
      if (key === 'masraf') masrafYaz(value);
      else if (value === undefined) root.localStorage.removeItem(PREFIX + key);
      else root.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      failedWrites.delete(key); delete neden[key];
    } catch (err) {
      failedWrites.add(key);
      if (err && err.name === 'SurumHatasi') { neden[key] = err.message; emit('pwa-uyari', err.message); } else storageFail(err);
    }
  }
  function loadDbSync() {
    const db = { ...DEVICE_DEFAULTS };
    try {
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        if (!k || !k.startsWith(PREFIX) || k === ESKI || !isDbKey(k.slice(PREFIX.length))) continue;
        try { db[k.slice(PREFIX.length)] = JSON.parse(root.localStorage.getItem(k)); } catch { /* bozuk kayıt atlanır, silinmez */ }
      }
      const masraf = masrafOku();
      if (masraf) db.masraf = masraf;
    } catch (err) { storageFail(err); }
    db.audioSource = 'mic'; // telefonda sistem sesi alınamaz
    return db;
  }

  /* ---------- Gemini: doğrudan ağ (index.js'teki llm-start ile aynı olay sözleşmesi) ---------- */
  const jobs = new Map();
  function urlAllowed(url, method) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || u.host !== LLM_HOST || u.username || u.password) return false;
      return method === 'GET' ? u.pathname === '/v1beta/models'
        : /^\/v1beta\/models\/[\w.-]+:(?:generateContent|streamGenerateContent)$/.test(u.pathname);
    } catch { return false; }
  }
  function safeHeaders(h) {
    const out = {};
    Object.entries(h || {}).forEach(([k, v]) => {
      const key = k.toLowerCase();
      if (key === 'content-type' || key === 'x-goog-api-key') out[key] = String(v);
    });
    return out;
  }
  async function runLlm(id, req) {
    if (jobs.has(id)) return;
    const send = (msg) => emit('llm-event', id, msg);
    const method = req && req.method === 'GET' ? 'GET' : 'POST';
    if (!req || !urlAllowed(req.url, method)) {
      send({ t: 'error', name: 'TypeError', message: 'İzin verilmeyen LLM adresi.' });
      return;
    }
    const ctrl = new AbortController();
    jobs.set(id, ctrl);
    try {
      const init = { method, redirect: 'error', headers: safeHeaders(req.headers), signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };
      if (method === 'POST') init.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
      const res = await root.fetch(req.url, init);
      ctrl.signal.throwIfAborted();
      send({ t: 'head', retryAfter: res.headers?.get('retry-after') || '', status: res.status, statusText: res.statusText || '' });
      if (res.body) {
        const reader = res.body.getReader();
        const stop = () => reader.cancel().catch(() => {});
        ctrl.signal.addEventListener('abort', stop, { once: true });
        try {
          while (true) {
            const { done, value } = await reader.read();
            ctrl.signal.throwIfAborted();
            if (done) break;
            if (value?.length) send({ t: 'data', d: value });
          }
        } finally {
          ctrl.signal.removeEventListener('abort', stop);
          reader.releaseLock();
        }
      }
      send({ t: 'end' });
    } catch (err) {
      const aborted = ctrl.signal.aborted || (err && err.name === 'AbortError');
      const offline = root.navigator.onLine === false;
      send({
        t: 'error',
        name: aborted ? 'AbortError' : (err && err.name) || 'Error',
        message: offline ? 'İnternet bağlantısı yok.' : (err && err.message) || String(err)
      });
    } finally {
      jobs.delete(id);
    }
  }
  function warm() {
    if (root.navigator.onLine === false) return;
    root.fetch(`https://${LLM_HOST}/`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).catch(() => {});
  }

  /* ---------- Pano ve dosya ---------- */
  function copyFallback(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed; left:-9999px; top:0;';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* yoksay */ }
    ta.remove();
  }
  function copyText(text) {
    if (typeof text !== 'string') return;
    if (root.navigator.clipboard && root.navigator.clipboard.writeText) root.navigator.clipboard.writeText(text).catch(() => copyFallback(text));
    else copyFallback(text);
  }
  function stamp(now = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
  }
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return name;
  }

  /* ---------- Ekran kilidi: dinlerken telefon uykuya geçmesin ---------- */
  let wakeWanted = false;
  let wakeLock = null;
  let requestingWakeLock = false;
  async function syncWakeLock() {
    try {
      if (wakeWanted && document.visibilityState === 'visible' && root.navigator.wakeLock) {
        if (requestingWakeLock || (wakeLock && !wakeLock.released)) return;
        requestingWakeLock = true;
        try {
          const lock = await root.navigator.wakeLock.request('screen');
          if (wakeWanted && document.visibilityState === 'visible') wakeLock = lock;
          else await lock.release();
        } finally { requestingWakeLock = false; }
      } else if (!wakeWanted && wakeLock) {
        const l = wakeLock;
        wakeLock = null;
        await l.release();
      }
    } catch { /* pil tasarrufu vb. — dinlemeyi engellemez */ }
  }
  document.addEventListener('visibilitychange', () => { if (wakeWanted) syncWakeLock(); });

  /* ---------- Mikrofon ---------- */
  let wokenCtx = null;
  function dropWokenContext() {
    const c = wokenCtx;
    wokenCtx = null;
    if (c && c.state !== 'closed') c.close().catch(() => {});
  }
  // Dokunuş olayının İÇİNDE çağrılır: Android Chrome AudioContext'i ancak böyle kesin çalıştırır
  function wakeAudio() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!wokenCtx || wokenCtx.state === 'closed') wokenCtx = new AC({ latencyHint: 'interactive' });
    wokenCtx.resume().catch(() => {});
    return wokenCtx;
  }
  function takeAudioContext() {
    const c = wokenCtx;
    wokenCtx = null;
    return c && c.state !== 'closed' ? c : null;
  }
  function named(name) { const e = new Error(name); e.name = name; return e; }
  async function getMicStream() {
    if (root.isSecureContext === false) throw named('InsecureContextError');
    const md = root.navigator.mediaDevices;
    if (!md || !md.getUserMedia) throw named('NoMediaDevicesError');
    try {
      return await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false });
    } catch (err) {
      if (err && (err.name === 'OverconstrainedError' || err.name === 'TypeError')) return md.getUserMedia({ audio: true });
      throw err;
    }
  }
  function audioErrorMessage(err) {
    dropWokenContext();
    const n = (err && err.name) || '';
    if (n === 'InsecureContextError') return 'Mikrofon yalnızca güvenli (https://) adreste çalışır. Uygulamayı https ile başlayan adresten aç.';
    if (n === 'NoMediaDevicesError') return 'Bu tarayıcı mikrofona izin vermiyor. Uygulamayı Android Chrome ile aç.';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Mikrofon izni verilmedi. Chrome → Site ayarları → Mikrofon → İzin ver, sonra tekrar Dinle’ye bas.';
    if (n === 'NotFoundError') return 'Mikrofon bulunamadı. Kulaklık/mikrofon bağlantısını kontrol et.';
    if (n === 'NotReadableError' || n === 'AbortError') return 'Mikrofon başka bir uygulamada (arama, ses kaydı vb.) kullanılıyor. Onu kapatıp tekrar dene.';
    return `Mikrofon açılamadı: ${(err && err.message) || n || 'bilinmeyen hata'}`;
  }

  /* ---------- Excel: exceljs tarayıcı paketi yalnız gerektiğinde yüklenir ---------- */
  let excelSoz = null;
  function excelJs() {
    if (root.ExcelJS) return Promise.resolve(root.ExcelJS);
    if (!excelSoz) excelSoz = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/exceljs.min.js';
      s.onload = () => (root.ExcelJS ? resolve(root.ExcelJS) : reject(new Error('Excel bileşeni başlatılamadı.')));
      s.onerror = () => { excelSoz = null; s.remove(); reject(new Error('Excel bileşeni bu sürüme eklenmemiş; CSV olarak indir.')); };
      document.head.appendChild(s);
    });
    return excelSoz;
  }
  const XLSX_TUR = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const studyoAd = (ad, u) => `CopilotPRO ${root.XLSXYAZ.dosyaAdi(ad)} ${stamp()}.${u}`;

  /* ---------- Bildirim: Android Chrome'da new Notification() hata verir, service worker üzerinden gösterilir ---------- */
  function bildirimIzin() {
    if (!('Notification' in root) || !root.navigator.serviceWorker) return 'unsupported';
    return root.Notification.permission === 'default' ? root.Notification.requestPermission() : root.Notification.permission;
  }
  async function bildirimGonder(o) {
    if (!o || !('Notification' in root) || root.Notification.permission !== 'granted' || !root.navigator.serviceWorker) return false;
    const reg = await root.navigator.serviceWorker.getRegistration();
    if (!reg || !reg.active) return false;
    await reg.showNotification(String(o.baslik || '').slice(0, 80), { body: String(o.metin || '').slice(0, 220), icon: 'icons/icon-192.png', tag: 'mevzuat', renotify: true, lang: 'tr' });
    return true;
  }
  root.navigator?.serviceWorker?.addEventListener?.('message', (e) => { if (e.data === 'mevzuat-ac') emit('mevzuat-ac'); });

  /* ---------- Senkron: kullanıcının kendi Gist'i (yalnız şifreli paket gider) ---------- */
  async function gistIstek(o) {
    const yol = String(o && o.yol); const tek = /^\/gists\/[0-9a-f]{20,40}$/.test(yol); const izin = { GET: tek || yol === '/gists?per_page=100', PATCH: tek, POST: yol === '/gists' };
    if (izin[o.yontem] !== true) throw new Error('İzin verilmeyen Gist isteği.');
    const pat = kayitliPat();
    if (!pat) throw new Error('GitHub belirteci kayıtlı değil.');
    // Masaüstündeki gibi 90 saniye sınırı: yanıt vermeyen bağlantıda "Gönderiliyor..." sonsuza dek kalmasın
    const c = new AbortController(); const sure = setTimeout(() => c.abort(), 90000);
    try {
      const res = await root.fetch(`https://api.github.com${yol}`, { method: o.yontem, redirect: 'error', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: c.signal, headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${pat}`, 'x-github-api-version': '2022-11-28', ...(o.govde ? { 'content-type': 'application/json' } : {}) }, ...(o.govde ? { body: JSON.stringify(o.yontem === 'POST' ? { ...o.govde, public: false } : o.govde) } : {}) });
      let json = null; try { json = await res.json(); } catch (err) { if (c.signal.aborted) throw err; /* hata sayfası */ } return { status: res.status, json };
    } catch (err) {
      throw new Error(c.signal.aborted ? 'GitHub zamanında yanıt vermedi.' : root.navigator.onLine === false ? 'İnternet bağlantısı yok.' : (err && err.message) || String(err));
    } finally { clearTimeout(sure); }
  }

  const versionMeta = document.querySelector('meta[name="application-version"]');
  const version = (versionMeta && versionMeta.content) || '-';

  const SEND = {
    'db-set': writeKey,
    'db-merge': (obj) => Object.entries(obj || {}).forEach(([k, v]) => writeKey(k, v)),
    'llm-start': (id, req) => { runLlm(id, req); },
    'llm-abort': (id) => { const c = jobs.get(id); if (c) c.abort(); },
    'net-warm': warm,
    'clipboard-write': copyText,
    'reload-app': () => root.location.reload(),
    'listening-state': (active) => { wakeWanted = !!active; syncWakeLock(); }
  };
  const INVOKE = {
    'db-flush': dbStatus,
    'db-health': dbStatus,
    'db-path': () => `yalnızca bu cihazda · sürüm ${version}`,
    'app-info': () => ({ version, electron: '', chrome: '' }),
    'web-fetch': (req) => ({ ok: false, blocked: true, message: req && req.kind === 'company' ? COMPANY_MSG : JD_MSG }),
    'export-log': (text, tur) => download(`CopilotPRO_${tur === '2tur' ? '2Tur' : 'Mulakat'}_${stamp()}.txt`, String(text || ''), 'text/plain;charset=utf-8'),
    'export-backup': (json) => download(`CopilotPRO_${/"veri":\s*\{\s*"masraf"/.test(String(json).slice(0, 400)) ? 'Masraf_' : ''}Yedek_${stamp()}.json`, String(json || ''), 'application/json'),
    'xlsx-write': async (belge) => download(studyoAd(belge && belge.ad, 'xlsx'), await root.XLSXYAZ.yaz(await excelJs(), belge), XLSX_TUR),
    'xlsx-read': async (veri) => root.XLSXYAZ.oku(await excelJs(), veri),
    'studio-save': (o) => (o.tur === 'csv' ? download(studyoAd(o.ad, 'csv'), o.data, 'text/csv;charset=utf-8') : o.tur === 'ics' ? download(studyoAd(o.ad, 'ics'), o.data, 'text/calendar;charset=utf-8') : download(studyoAd(o.ad, 'png'), Uint8Array.from(atob(o.data), (c) => c.charCodeAt(0)), 'image/png')),
    'rapor-pdf': () => { root.print(); return ''; }, // Android yazdırma ekranı → "PDF olarak kaydet"
    'update-status': () => ({ status: 'off', current: version, reason: 'Mobil sürüm' }),
    'update-install': () => false,
    'bildirim-izin': bildirimIzin,
    'bildirim-gonder': bildirimGonder,
    'gist-istek': gistIstek,
    'senkron-kaydet': (paket) => download(`CopilotPRO_Senkron_${stamp()}.json`, String(paket || ''), 'application/json')
  };

  root.copilot = {
    mobil: true,
    useSessionKeys,
    setPersistKeys,
    getPersistKeys: () => persistKeys,
    loadDbSync,
    send(channel, ...args) { if (Object.prototype.hasOwnProperty.call(SEND, channel)) SEND[channel](...args); },
    invoke(channel, ...args) {
      if (!Object.prototype.hasOwnProperty.call(INVOKE, channel)) return Promise.reject(new Error('Bu özellik yalnızca bilgisayar sürümünde var.'));
      return new Promise((resolve) => resolve(INVOKE[channel](...args)));
    },
    on,
    wakeAudio,
    takeAudioContext,
    getMicStream,
    audioErrorMessage,
    messages: { jd: JD_MSG, company: COMPANY_MSG }
  };
  document.documentElement.classList.add('pwa');
})(window);
