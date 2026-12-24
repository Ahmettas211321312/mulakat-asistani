'use strict';
/*
 * `npm run eval` başlatıcısı: Electron ana süreci olarak çalışır, böylece database.json içindeki
 * şifreli Gemini anahtarı (gmKeyEnc, Windows safeStorage/DPAPI) uygulamayla aynı anahtarla çözülür.
 * Anahtar yalnızca bu sürecin belleğinde tutulur; hiçbir dosyaya yazılmaz.
 * GEMINI_API_KEY ortam değişkeni verilmişse o kullanılır.
 */
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

// Uygulamayla aynı userData → aynı şifreleme anahtarı (index.js ile birebir)
app.setPath('userData', path.join(app.getPath('appData'), 'mulakat-asistani'));
// Önbellek ve oturum verileri geçici klasörde: uygulama açıkken bile disk önbelleği çakışmaz
// ("Unable to move the cache" uyarıları); şifreleme anahtarı (Local State) userData'da kalır
app.setPath('sessionData', path.join(require('os').tmpdir(), 'copilotpro-eval-session'));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  if (!process.env.GEMINI_API_KEY) {
    try {
      const file = path.join(app.getPath('appData'), 'CopilotPRO-Data', 'database.json');
      const db = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
      let key = typeof db.gmKey === 'string' ? db.gmKey : '';
      if (!key && typeof db.gmKeyEnc === 'string' && db.gmKeyEnc) {
        const kasa = require('../main/anahtar_kasasi').kasaKur({ safeStorage, readDB: () => db });
        await kasa.hazirla(); // Electron 46+
        key = kasa.decryptedView(db).gmKey || '';
      }
      if (key) process.env.GEMINI_API_KEY = key;
    } catch (err) {
      console.error('Gemini anahtarı okunamadı:', err && err.message ? err.message : err);
    }
  }
  require('./eval.js');
}).catch((err) => {
  console.error(err);
  process.exit(2);
});
