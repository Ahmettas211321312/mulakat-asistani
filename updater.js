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
  return msg.slice(0, 160);
}

/*
 * setupAutoUpdate({ app, getWin, isListening, resourcesPath, loadUpdater })
 *  → { state, check, install }
 * loadUpdater: test için enjekte edilebilir (varsayılan: require('electron-updater'))
 */
function setupAutoUpdate({ app, getWin, isListening = () => false, resourcesPath = process.resourcesPath, loadUpdater } = {}) {
  const state = { status: 'off', reason: '', version: null, percent: 0, error: '', current: app && app.getVersion ? app.getVersion() : '' };
  const emit = () => {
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
  if (!cfg || !cfg.owner || cfg.owner === PLACEHOLDER) return off('Yayın yeri ayarlı değil (package.json → build.publish → owner).');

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

  state.status = 'idle';
  state.reason = `${cfg.owner}/${cfg.repo}`;
  autoUpdater.on('checking-for-update', () => { state.status = 'checking'; state.error = ''; emit(); });
  autoUpdater.on('update-not-available', () => { state.status = 'latest'; emit(); });
  autoUpdater.on('update-available', (info) => { state.status = 'downloading'; state.version = info && info.version; state.percent = 0; emit(); });
  autoUpdater.on('download-progress', (p) => {
    const pct = Math.round((p && p.percent) || 0);
    if (pct - state.percent >= 10 || pct === 100) { state.percent = pct; emit(); }
  });
  autoUpdater.on('update-downloaded', (info) => { state.status = 'ready'; state.version = (info && info.version) || state.version; state.percent = 100; emit(); });
  autoUpdater.on('error', (err) => {
    // İndirilmiş bir sürüm varsa "hazır" durumu korunur
    if (state.status !== 'ready') state.status = 'error';
    state.error = shortError(err);
    emit();
  });

  let checking = false;
  const check = () => {
    if (checking || state.status === 'downloading' || state.status === 'ready') return;
    checking = true;
    Promise.resolve()
      .then(() => autoUpdater.checkForUpdates())
      .catch((err) => { if (state.status !== 'ready') state.status = 'error'; state.error = shortError(err); emit(); })
      .finally(() => { checking = false; });
  };
  const t1 = setTimeout(check, CHECK_DELAY_MS);
  const t2 = setInterval(check, CHECK_EVERY_MS);
  if (t1.unref) t1.unref();
  if (t2.unref) t2.unref();

  // Kullanıcı isterse hemen kur: yalnızca sürüm hazırsa ve görüşme (dinleme) sürmüyorsa
  const install = () => {
    if (state.status !== 'ready' || isListening()) return false;
    setImmediate(() => { try { autoUpdater.quitAndInstall(true, true); } catch {} });
    return true;
  };

  return { state, check, install };
}

module.exports = { setupAutoUpdate, readFeedConfig, PLACEHOLDER, shortError };
