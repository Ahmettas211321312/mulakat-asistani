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
  const isDbKey = (k) => typeof k === 'string' && !!k && !/Enc$/.test(k);
  // Masaüstündeki safeStorage mobilde bulunmaz. Uygulama açılışta geçici anahtar kipini seçer.
  let sessionKeys = false;
  const failedWrites = new Set();
  const dbStatus = () => ({ temporary: [...privateKeys], writeFailed: failedWrites.size > 0 });
  const privateKeys = new Set(['gmKey', 'dgKey']);
  function useSessionKeys() {
    sessionKeys = true;
    for (const key of privateKeys) writeKey(key, undefined);
  }
  function writeKey(key, value) {
    if (sessionKeys && privateKeys.has(key)) value = undefined;
    if (!isDbKey(key)) return;
    try {
      if (value === undefined) root.localStorage.removeItem(PREFIX + key);
      else root.localStorage.setItem(PREFIX + key, JSON.stringify(value));
      failedWrites.delete(key);
    } catch (err) { failedWrites.add(key); storageFail(err); }
  }
  function loadDbSync() {
    const db = { ...DEVICE_DEFAULTS };
    try {
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        if (!k || !k.startsWith(PREFIX)) continue;
        try { db[k.slice(PREFIX.length)] = JSON.parse(root.localStorage.getItem(k)); } catch { /* bozuk kayıt atlanır, silinmez */ }
      }
    } catch (err) { storageFail(err); }
    db.audioSource = 'mic'; // telefonda sistem sesi alınamaz
    return db;
  }

  /* ---------- Gemini: doğrudan ağ (index.js'teki llm-start ile aynı olay sözleşmesi) ---------- */
  const jobs = new Map();
  function urlAllowed(url, method) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || u.hostname !== LLM_HOST) return false;
      return method !== 'GET' || u.pathname === '/v1beta/models';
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
      const init = { method, headers: safeHeaders(req.headers), signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };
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
    'export-backup': (json) => download(`CopilotPRO_Yedek_${stamp()}.json`, String(json || ''), 'application/json'),
    'xlsx-write': async (belge) => download(studyoAd(belge && belge.ad, 'xlsx'), await root.XLSXYAZ.yaz(await excelJs(), belge), XLSX_TUR),
    'xlsx-read': async (veri) => root.XLSXYAZ.oku(await excelJs(), veri),
    'studio-save': (o) => (o.tur === 'csv' ? download(studyoAd(o.ad, 'csv'), o.data, 'text/csv;charset=utf-8') : download(studyoAd(o.ad, 'png'), Uint8Array.from(atob(o.data), (c) => c.charCodeAt(0)), 'image/png')),
    'rapor-pdf': () => { root.print(); return ''; }, // Android yazdırma ekranı → "PDF olarak kaydet"
    'update-status': () => ({ status: 'off', current: version, reason: 'Mobil sürüm' }),
    'update-install': () => false
  };

  root.copilot = {
    mobil: true,
    useSessionKeys,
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
