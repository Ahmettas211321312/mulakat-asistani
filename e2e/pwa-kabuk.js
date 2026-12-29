'use strict';
/* Telefon (PWA) uçtan uca testleri için kabuk: Electron'un Chromium'unu düz bir tarayıcı gibi kullanır.
 *  • Derlenmiş PWA çıktısını (COPILOT_PWA_KOK) yalnız bu bilgisayarda, 127.0.0.1'de sunar; pencere o adresi açar
 *  • Preload YOKTUR: window.copilot'u telefondaki gibi pwa/kopru.js kurar; uygulamanın masaüstü ana süreci (index.js) hiç yüklenmez
 *  • İndirilen dosyalar (Excel, takvim, yedek) soru sorulmadan COPILOT_PWA_INDIR klasörüne sıra numarasıyla yazılır; testler oradan okur
 *  • İnternet kapalıdır: Gemini ve Deepgram'a istek gidemez
 * Ek tarayıcı indirmek gerekmez: `npm run test:e2e` masaüstü testleriyle aynı Electron'u kullanır. */
const fs = require('fs'); const http = require('http'); const path = require('path');
const { app, BrowserWindow, session } = require('electron');

const KOK = process.env.COPILOT_PWA_KOK || ''; const PROFIL = process.env.COPILOT_E2E_PROFIL || ''; const INDIR = process.env.COPILOT_PWA_INDIR || '';
try {
  if (!path.basename(PROFIL).startsWith('copilot-e2e-')) throw new Error('COPILOT_E2E_PROFIL geçici bir test klasörü değil');
  if (!fs.existsSync(path.join(KOK, 'sw.js')) || !fs.existsSync(path.join(KOK, 'manifest.webmanifest'))) throw new Error('COPILOT_PWA_KOK bir PWA çıktısı değil');
  if (path.relative(PROFIL, INDIR).startsWith('..') || !INDIR) throw new Error('COPILOT_PWA_INDIR test profilinin içinde değil');
  for (const ad of ['appData', 'userData', 'desktop', 'documents', 'downloads']) app.setPath(ad, ad === 'downloads' ? INDIR : PROFIL);
} catch (err) { console.error('[E2E-PWA] Kabuk başlatılmadı:', err.message); process.exit(1); }

app.commandLine.appendSwitch('use-fake-device-for-media-stream'); app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'); // internet kapalı; yalnız bu bilgisayardaki test sunucusu açık
app.commandLine.appendSwitch('no-proxy-server'); // sistemde vekil sunucu tanımlı olsa da istek dışarı çıkmaz: sonuç her makinede aynıdır

const TUR = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
// Yalnız çıktı klasöründeki dosyalar; klasör dışına çıkan yol reddedilir
function sun(istek, yanit) {
  let yol; try { yol = decodeURIComponent(new URL(istek.url, 'http://127.0.0.1').pathname); } catch { yanit.writeHead(400).end(); return; }
  const dosya = path.join(KOK, yol === '/' ? 'index.html' : yol); if (path.relative(KOK, dosya).startsWith('..') || !fs.existsSync(dosya) || !fs.statSync(dosya).isFile()) { yanit.writeHead(404).end(); return; }
  yanit.writeHead(200, { 'Content-Type': TUR[path.extname(dosya)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(fs.readFileSync(dosya));
}

app.whenReady().then(async () => {
  const sunucu = http.createServer(sun); await new Promise((r) => sunucu.listen(0, '127.0.0.1', r));
  const durum = { adres: `http://127.0.0.1:${sunucu.address().port}/`, indirilen: [], suren: 0, sunucu, kapat: () => new Promise((r) => { sunucu.close(() => r(true)); sunucu.closeAllConnections(); }) };
  globalThis.pwa = durum; // testler ana süreçten okur: adres, indirilen dosyalar, sunucuyu kapatma (çevrimdışı sınaması)
  // Diskteki ad sıra numarasıdır (indirilen-1.xlsx). Dili "C" olan bir Linux'ta Chromium Türkçe harfli adı tanımaz ve dosyaya uzantısız
  // "download" der; uzantı o zaman içerik türünden alınır. Testler adı uygulamanın kendi bildiriminden sınar ("İndirilenler’e kaydedildi: ...")
  const UZANTI = { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx', 'text/calendar': '.ics', 'text/csv': '.csv', 'application/json': '.json', 'image/png': '.png', 'text/plain': '.txt' };
  session.defaultSession.on('will-download', (e, oge) => {
    const onerilen = oge.getFilename(); const uzanti = path.extname(onerilen).replace(/[^.\w]/g, '') || UZANTI[String(oge.getMimeType() || '').split(';')[0].trim()] || '';
    const ad = `indirilen-${durum.indirilen.length + durum.suren + 1}${uzanti}`; durum.suren++; oge.setSavePath(path.join(INDIR, ad));
    oge.once('done', (_, sonuc) => { durum.suren--; durum.indirilen.push({ ad, onerilen, sonuc }); });
  });
  // Telefon ölçüsü: 412 × 915 (yaygın Android). Dokunma ve telefon görünümü testte CDP ile açılır
  const pencere = new BrowserWindow({ width: 412, height: 915, useContentSize: true, show: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  pencere.setMenuBarVisibility(false); await pencere.loadURL('about:blank');
});
app.on('window-all-closed', () => app.quit());
