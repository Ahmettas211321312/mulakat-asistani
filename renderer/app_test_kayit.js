/* ============================================================
 * Copilot PRO — API & Sistem Testi ve görüşme kaydı (renderer/app.js'ten ayrıldı; app.js'ten hemen sonra yüklenir)
 * Klasik betiktir: app.js'in üst düzey tanımlarını (store, $, showToast, ipcFetch...) aynen kullanır; kod taşındı, davranış değişmedi.
 * Ayarlar'daki "API & Sistem Testi" düğmesi ile araç çubuğundaki "Kaydet" (.txt dışa aktarım).
 * Canlı cevap hattı (ses, tetikleme, istem, LLM akışı, kartlar) bilerek app.js'te tek parça kalır.
 * ============================================================ */
testApiBtn.onclick = async () => {
  const dgKey = dgKeyInput.value.trim();
  const gmKey = gmKeyInput.value.trim();
  const pModel = cleanModel(gmModelInput.value) || DEFAULT_MODEL;
  const fModel = isNeonModel(pModel) ? NEON_FALLBACK_MODEL : cleanModel(gmFallbackInput.value);
  testApiBtn.disabled = true;
  testResult.style.display = 'block';
  testResult.className = 'surer';
  testResult.textContent = 'Test ediliyor (DB + Gemini + Yedek + Deepgram)...';

  const modelList = gmKey ? listGeminiModels(gmKey) : Promise.resolve(null);
  const fixes = []; // { input, model, label } → "Önerilen modeli yaz" düğmeleri
  const geminiTest = async (model, label, kind, input) => {
    if (!gmKey) return `${label} ✗ (Anahtar boş)`;
    delete thinkingSession[model]; // test her zaman yeniden doğrular
    const [r, avail] = await Promise.all([probeThinking(model, gmKey), modelList]);
    if (r.ok) thinkingProbeDone[model] = true;
    if (r.ok) return `${label} ✓ ${model} (${r.ms}ms, ${thinkingLabel(r)})`;
    if (Array.isArray(avail) && !avail.includes(model)) {
      const sug = suggestModel(avail, kind);
      if (sug) fixes.push({ input, model: sug, label });
      return `${label} ✗ ${model} bu anahtarla kullanılamıyor (model kaldırılmış veya adı yanlış)${sug ? ` → öneri: ${sug}` : ''}`;
    }
    return `${label} ✗ ${model} (${r.error})`;
  };

  const deepgramTest = (async () => {
    if (!dgKey) return 'Deepgram ✗ (Anahtar boş)';
    return await new Promise((resolve) => {
      const t0 = performance.now();
      let settled = false;
      let ws;
      const finish = (msg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ws) {
          ws.onopen = ws.onerror = ws.onclose = null;
          try { ws.close(); } catch {}
        }
        resolve(msg);
      };
      const timer = setTimeout(() => finish('Deepgram ✗ (Zaman aşımı)'), 4000);
      try {
        ws = new WebSocket('wss://api.deepgram.com/v1/listen?model=nova-3&language=multi', ['token', dgKey]);
      } catch {
        finish('Deepgram ✗ (Geçersiz anahtar biçimi)');
        return;
      }
      ws.onopen = () => finish(`Deepgram ✓ (${Math.round(performance.now() - t0)}ms)`);
      ws.onerror = () => finish('Deepgram ✗ (Anahtar/Bağlantı hatası)');
      ws.onclose = () => finish('Deepgram ✗ (Bağlantı reddedildi)');
    });
  })();

  const tests = [geminiTest(pModel, 'Gemini', 'primary', gmModelInput)];
  if (fModel && fModel !== pModel) tests.push(geminiTest(fModel, 'Yedek', 'fallback', gmFallbackInput));
  tests.push(deepgramTest);
  const results = (await Promise.allSettled(tests)).map(r => r.status === 'fulfilled' ? r.value : 'Bağlantı ✗ (test tamamlanamadı)');
  const avail = await modelList;
  if (gmKeyInput.value.trim() !== gmKey || dgKeyInput.value.trim() !== dgKey) { testApiBtn.disabled = false; return false; }
  if (Array.isArray(avail)) { store.set(MODEL_SCAN_KEY, buildModelScan(avail)); try { renderModelNotice(); } catch {} }
  const state = await refreshHealth(true);
  const parts = [state && !state.readOnly && !state.writeFailed && !state.pending ? 'DB ✓' : 'DB ✗ (disk kaydı doğrulanamadı)', ...results];
  if (Array.isArray(avail)) parts.push(`Anahtar: ${avail.length} metin modeli erişilebilir`);
  const allOk = parts.filter((p) => !p.startsWith('Anahtar:')).every((p) => p.includes('✓'));
  testResult.className = allOk ? 'iyi' : 'kotu';
  testResult.textContent = veri.redact(parts.join('  |  '), [gmKey, dgKey]);
  for (const f of fixes) {
    const b = document.createElement('button');
    b.style.marginLeft = '6px';
    b.textContent = `${f.label}: ${f.model} yaz`;
    b.title = 'Model kutusuna yazar; kalıcı olması için "Kaydet ve Kapat"a bas.';
    b.onclick = () => { f.input.value = f.model; b.disabled = true; showToast(`${f.model} yazıldı. Kalıcı olması için "Kaydet ve Kapat"a bas.`, 'info'); };
    testResult.appendChild(b);
  }
  testApiBtn.disabled = false;
  return allOk;
};

exportBtn.onclick = async () => {
  if (sessionHistory.length === 0 && !lastSummaryText && !cheatNotes.value.trim()) {
    return showToast('Henüz kaydedilecek görüşme verisi yok.', 'err');
  }
  const lines = [
    'Copilot PRO — Mülakat Kaydı',
    `Tarih: ${new Date().toLocaleString('tr-TR')}`,
    `Şirket: ${activeCompanyKey}`,
    '==================================================\n'
  ];
  let qNum = 0;
  sessionHistory.forEach((item) => {
    if (item.type === 'candidate') {
      lines.push(`[Senin Ek Yanıtın]: ${item.spoken || ''}\n`);
    } else if (item.q) {
      qNum++;
      lines.push(`${qNum}. SORU: ${item.q}`);
      lines.push(`ÖNERİLEN CEVAP: ${item.a || ''}`);
      if (item.spoken) lines.push(`SENİN SÖYLEDİĞİN: ${item.spoken}`);
      lines.push('');
    }
  });
  if (lastSummaryText) {
    lines.push('==================================================');
    lines.push(`MÜLAKAT ÖZETİ:\n${lastSummaryText}\n`);
  }
  if (cheatNotes.value.trim()) {
    lines.push('==================================================');
    lines.push(`HIZLI NOTLAR:\n${cheatNotes.value.trim()}\n`);
  }
  exportBtn.disabled = true;
  try {
    const fileName = await bridge.invoke('export-log', veri.redact(lines.join('\n'), secretValues()));
    exportBtn.textContent = 'Kaydedildi';
    exportBtn.classList.add('auto-on');
    setTimeout(() => {
      exportBtn.textContent = 'Kaydet';
      exportBtn.classList.remove('auto-on');
    }, 2000);
    return showToast(`${bridge.mobil ? 'İndirilenler’e' : 'Masaüstüne'} kaydedildi: ${fileName}`, 'ok');
  } catch (err) {
    return showToast('Kaydetme hatası: ' + stripIpcPrefix(err.message || err), 'err');
  } finally {
    exportBtn.disabled = false;
  }
};
