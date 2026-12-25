'use strict';
/* ============================================================
 * Copilot PRO — Otomatik güncelleme (electron-updater, GitHub sürümleri)
 *
 * Güvenli varsayılanlar:
 *  - Yalnızca KURULU uygulamada çalışır (npm start / geliştirme modunda kapalı).
 *  - Yayın yeri ayarlı değilse (package.json → build.publish.owner hâlâ yer tutucuysa)
 *    ya da electron-updater kurulu değilse sessizce kapalı kalır; uygulama etkilenmez.
 *  - Yeni sürüm arka planda iner; görüşme sırasında ASLA yeniden başlatmaz.
 *    Uygulama kapanınca kurulur ya da kullanıcı "Şimdi yeniden başlat"a basınca
 *    (dinleme kapalıysa) kurulur.
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const { redact } = require('./renderer/veri');

const PLACEHOLDER = 'GITHUB_KULLANICI_ADIN';
const CHECK_DELAY_MS = 20000;            // açılıştan 20 sn sonra ilk kontrol (açılışı yavaşlatmaz)
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000; // sonra 6 saatte bir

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
  if (/404|not found/i.test(msg)) return 'Sürüm bulunamadı (GitHub reposu veya yayınlanmış sürüm yok).';
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(msg)) return 'İnternet bağlantısı yok; daha sonra tekrar denenecek.';
  return redact(msg).slice(0, 160);
}

/*
 * setupAutoUpdate({ app, getWin, isListening, resourcesPath, loadUpdater })
 *  → { state, check, install }
 * loadUpdater: test için enjekte edilebilir (varsayılan: require('electron-updater'))
 */
function setupAutoUpdate({ app, getWin, isListening = () => false, resourcesPath = process.resourcesPath, loadUpdater } = {}) {
  const state = { status: 'off', reason: '', version: null, percent: 0, error: '', current: app && app.getVersion ? app.getVersion() : '' };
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
    return { state, check: () => {}, install: () => false };
  };

  if (!app || !app.isPackaged) return off('Geliştirme modunda kapalı (yalnızca kurulu uygulamada çalışır).');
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
  listen('checking-for-update', () => { state.status = 'checking'; state.error = ''; emit(); });
  listen('update-not-available', () => { state.status = 'latest'; emit(); });
  listen('update-available', (info) => { state.status = 'downloading'; state.version = info && info.version; state.percent = 0; emit(); });
  listen('download-progress', (p) => {
    const pct = Math.round((p && p.percent) || 0);
    if (pct - state.percent >= 10 || pct === 100) { state.percent = pct; emit(); }
  });
  listen('update-downloaded', (info) => { state.status = 'ready'; state.version = (info && info.version) || state.version; state.percent = 100; emit(); });
  listen('error', (err) => {
    // İndirilmiş bir sürüm varsa "hazır" durumu korunur
    if (state.status !== 'ready') state.status = 'error';
    state.error = shortError(err);
    emit();
  });

  let checking = false;
  const check = () => {
    if (disposed || isListening() || checking || state.status === 'downloading' || state.status === 'ready') return;
    checking = true;
    Promise.resolve()
      .then(() => { if (!disposed && !isListening()) return autoUpdater.checkForUpdates(); })
      .catch((err) => { if (state.status !== 'ready') state.status = 'error'; state.error = shortError(err); emit(); })
      .finally(() => { checking = false; });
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
  return { state, check, install, dispose };
}

module.exports = { setupAutoUpdate, readFeedConfig, PLACEHOLDER, shortError };
