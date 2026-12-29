'use strict';
/* Test ortamı: Electron bunu index.js'ten önce yükler (-r). Uygulama kodu değişmez.
 * 1) Veri klasörleri testin geçici profiline çevrilir. Çevrilemezse uygulama hiç başlamaz; gerçek ayar ve anahtarlara dokunulamaz
 * 2) Mikrofon sahte, internet kapalı: Deepgram ve Gemini'ye istek gidemez */
const path = require('path');
const { app } = require('electron');

const profil = process.env.COPILOT_E2E_PROFIL || '';
try {
  if (!path.basename(profil).startsWith('copilot-e2e-')) throw new Error('COPILOT_E2E_PROFIL geçici bir test klasörü değil');
  for (const ad of ['appData', 'desktop', 'documents', 'downloads']) {
    app.setPath(ad, profil);
    if (path.relative(profil, app.getPath(ad))) throw new Error(`${ad} klasörü çevrilemedi`);
  }
} catch (err) {
  console.error('[E2E] Uygulama başlatılmadı:', err.message);
  process.exit(1);
}

process.env.COPILOT_EKRAN2_BAGLA = '127.0.0.1'; // ikinci ekran sunucusu testte yalnız bu bilgisayarı dinler: Windows güvenlik duvarı sorusu çıkmaz
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'); // internet kapalı; yalnız bu bilgisayarın kendisi (ikinci ekran sayfası testi) açık
