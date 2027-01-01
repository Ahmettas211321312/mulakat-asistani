'use strict';
/* ============================================================
 * Copilot PRO — Otomatik güncelleme (electron-updater, GitHub sürümleri)
 *
 * Güvenli varsayılanlar:
 *  - Yalnızca KURULU uygulamada çalışır. Geliştirme modunda (npm start) hata vermez; "Geliştirme modunda çalışıyorsunuz" bilgisini döner.
 *  - Yayın yeri ayarlı değilse (package.json → build.publish.owner hâlâ yer tutucuysa)
 *    ya da electron-updater kurulu değilse sessizce kapalı kalır; uygulama etkilenmez.
 *  - Yeni sürüm arka planda iner; görüşme sırasında ASLA yeniden başlatmaz.
 *    Uygulama kapanınca kurulur ya da kullanıcı "Yeniden Başlat ve Kur"a basınca
 *    (dinleme kapalıysa) kurulur.
 *  - Sürüm notu arayüze düz metin olarak gider (GitHub onu HTML verir).
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const { redact } = require('./renderer/veri');
const { htmlToText } = require('./webtext');

const PLACEHOLDER = 'GITHUB_KULLANICI_ADIN';
const CHECK_DELAY_MS = 20000;            // açılıştan 20 sn sonra ilk kontrol (açılışı yavaşlatmaz)
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000; // sonra 6 saatte bir
const SORGU_MS = 60000;                  // electron-updater'ın kendi süresi yok: yanıt vermeyen sunucu denetimi süresiz bekletirdi
const NOT_SINIRI = 4000;                 // sürüm notundan arayüze giden en çok karakter

// electron-builder'ın kuruluma koyduğu resources/app-update.yml dosyasından yayın yeri
function readFeedConfig(resourcesPath) {
  try {
    const t = fs.readFileSync(path.join(resourcesPath, 'app-update.yml'), 'utf8');
    const get = (k) => {
      const m = t.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'));
      return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
    };
    return { provider: get('provider'), owner: get('owner'), repo: get('repo') };
  } catch {
    return null;
  }
}

function shortError(err) {
  const msg = String((err && err.message) || err || 'Bilinmeyen hata').split('\n')[0];
  // Sıra önemli: kütüphane bağlantı ve sunucu hatasını da "Unable to find latest version…: <asıl neden>" içine sarar
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(msg)) return 'İnternet bağlantısı yok; daha sonra tekrar denenecek.';
  if (/(?:^|HttpError: )5\d\d\b/.test(msg)) return 'GitHub şu an yanıt veremiyor; daha sonra tekrar denenecek.';
  if (/404|not found|no published versions|unable to find latest version/i.test(msg)) return 'Sürüm bulunamadı (GitHub reposu veya yayınlanmış sürüm yok).';
  return redact(msg).slice(0, 160);
}

// Sürüm notu → düz metin. electron-updater tek metin (HTML) ya da sürüm başına bir kayıt ([{ version, note }]) verebilir
function notMetni(notlar) {
  const l = Array.isArray(notlar) ? notlar.map((x) => [x && x.version, x && x.note]) : [['', notlar]];
  const metin = l.filter((x) => typeof x[1] === 'string' && x[1].trim()).map(([surum, not]) => `${surum ? `Sürüm ${surum}\n` : ''}${htmlToText(not, NOT_SINIRI).text}`).join('\n\n');
  return metin.length > NOT_SINIRI ? `${metin.slice(0, NOT_SINIRI)}…` : metin;
}

/*
 * setupAutoUpdate({ app, getWin, isListening, resourcesPath, loadUpdater })
 *  → { state, check, denetle, install }
 * check: zamanlayıcının sessiz denetimi · denetle: kullanıcının başlattığı denetim, biter bitmez durumu döner
 * loadUpdater: test için enjekte edilebilir (varsayılan: require('electron-updater'))
 */
function setupAutoUpdate({ app, getWin, isListening = () => false, resourcesPath = process.resourcesPath, loadUpdater } = {}) {
  const state = { status: 'off', reason: '', version: null, percent: 0, error: '', notlar: '', current: app && app.getVersion ? app.getVersion() : '' };
  let disposed = false;
  const emit = () => {
    if (disposed) return;
    try {
      const w = getWin && getWin();
      if (w && !w.isDestroyed()) w.webContents.send('update-status', { ...state });
    } catch {}
  };
  const off = (reason) => {
    state.status = 'off';
    state.reason = reason;
    return { state, check: () => {}, denetle: async () => ({ ...state }), install: () => false };
  };

  if (!app || !app.isPackaged) {
    state.gelistirme = true;
    state.mesaj = 'Geliştirme modunda çalışıyorsunuz';
    return off('Geliştirme modunda kapalı (yalnızca kurulu uygulamada çalışır).');
  }
  const cfg = readFeedConfig(resourcesPath);
  if (!cfg || cfg.provider !== 'github' || !cfg.repo || !cfg.owner || cfg.owner === PLACEHOLDER) return off('Yayın yeri ayarlı değil (package.json → build.publish → owner).');

  let autoUpdater;
  try {
    ({ autoUpdater } = (loadUpdater || (() => require('electron-updater')))());
  } catch {
    return off('electron-updater kurulu değil (proje klasöründe "npm install" çalıştır).');
  }
  if (!autoUpdater) return off('electron-updater yüklenemedi.');

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // indirilen sürüm uygulama kapanınca kurulur
  autoUpdater.logger = null;

  const subscriptions = [];
  function listen(name, listener) {
    autoUpdater.on(name, listener);
    subscriptions.push([name, listener]);
  }
  state.status = 'idle';
  state.reason = `${cfg.owner}/${cfg.repo}`;
  let suresiDoldu = false; // süre dolunca bırakılan isteğin düşme hatası, ekrandaki asıl nedeni ezmesin. Denetimin kendi hatası söz reddiyle de gelir
  listen('checking-for-update', () => { state.status = 'checking'; state.error = ''; emit(); });
  listen('update-not-available', () => { state.status = 'latest'; state.version = null; state.notlar = ''; emit(); }); // geri çekilen sürümün notu kalmasın
  listen('update-available', (info) => { suresiDoldu = false; state.status = 'downloading'; state.version = info && info.version; state.percent = 0; state.notlar = notMetni(info && info.releaseNotes); emit(); });
  listen('download-progress', (p) => {
    const pct = Math.min(100, Math.round((p && p.percent) || 0));
    if (pct !== state.percent) { state.percent = pct; emit(); } // yüzde değişmedikçe ileti yok; parçalı indirme düşüp tam indirme başlarsa yüzde geri gider
  });
  listen('update-downloaded', (info) => { state.status = 'ready'; state.version = (info && info.version) || state.version; state.percent = 100; state.notlar = state.notlar || notMetni(info && info.releaseNotes); emit(); });
  listen('error', (err) => {
    if (suresiDoldu) return;
    // İndirilmiş bir sürüm varsa "hazır" durumu korunur
    if (state.status !== 'ready') state.status = 'error';
    state.error = shortError(err);
    emit();
  });

  let suren = null; // süren denetimin sözü: aynı anda ikinci istek gitmez
  const sorgula = () => {
    if (disposed || isListening() || state.status === 'downloading' || state.status === 'ready') return null;
    if (!suren) {
      let sure;
      const sinir = new Promise((_, rej) => {
        sure = setTimeout(() => {
          suresiDoldu = true;
          rej(new Error('GitHub zamanında yanıt vermedi.'));
          // Sonraki denetim yeni bağlantıyla yeni istek göndersin: kütüphane bitmeyen denetimin sözünü saklar, her çağrıda onu döndürür
          autoUpdater.checkForUpdatesPromise = null;
          try { autoUpdater.netSession.closeAllConnections(); } catch {}
        }, SORGU_MS);
        if (sure.unref) sure.unref();
      });
      const istek = Promise.resolve()
        .then(() => { if (!disposed && !isListening()) return autoUpdater.checkForUpdates(); })
        .then((r) => { if (r && r.downloadPromise) r.downloadPromise.catch(() => {}); }); // indirme hatasını "error" olayı duyurur; yanıt süre dolduktan sonra gelse de yakalanır
      suren = Promise.race([istek, sinir])
        .catch((err) => { if (state.status !== 'ready') state.status = 'error'; state.error = shortError(err); emit(); })
        .finally(() => { clearTimeout(sure); suren = null; });
    }
    return suren;
  };
  const check = () => { sorgula(); };
  const denetle = async () => {
    if (!disposed && isListening()) return { ...state, mesaj: 'Dinleme açıkken sürüm denetlenmez. Görüşme bitince yeniden dene.' };
    await sorgula();
    return { ...state };
  };
  const t1 = setTimeout(check, CHECK_DELAY_MS);
  const t2 = setInterval(check, CHECK_EVERY_MS);
  if (t1.unref) t1.unref();
  if (t2.unref) t2.unref();

  // Kullanıcı isterse hemen kur: yalnızca sürüm hazırsa ve görüşme (dinleme) sürmüyorsa
  let installing = false;
  const install = () => {
    if (disposed || installing || state.status !== 'ready' || isListening()) return false;
    installing = true;
    setImmediate(() => {
      if (disposed || isListening() || state.status !== 'ready') { installing = false; return; }
      try { autoUpdater.quitAndInstall(true, true); }
      catch (err) { installing = false; state.error = shortError(err); emit(); }
    });
    return true;
  };
  function dispose() {
    disposed = true;
    clearTimeout(t1);
    clearInterval(t2);
    for (const [name, listener] of subscriptions) autoUpdater.removeListener(name, listener);
    subscriptions.length = 0;
  }
  return { state, check, denetle, install, dispose };
}

module.exports = { setupAutoUpdate, readFeedConfig, PLACEHOLDER, shortError, notMetni };
