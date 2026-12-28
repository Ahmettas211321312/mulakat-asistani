(function initMevzuatModule(root) {
  if (typeof document === 'undefined' || root.__mevzuatInit) return;
  root.__mevzuatInit = true;

  const STORE_KEY = 'copilotpro_mevzuat_v1';
  const byId = (id) => document.getElementById(id);
  const notifyToast = (msg, type) => { if (typeof root.toast === 'function') root.toast(msg, type); };

  function loadState() {
    try { return JSON.parse(root.localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { return {}; }
  }
  function saveState(patch) {
    const next = Object.assign(loadState(), patch);
    try { root.localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch {}
    return next;
  }
  function hashText(s) {
    let h = 0;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    return String(h);
  }
  function getGmKey() {
    const inp = byId('gmKey');
    if (inp && inp.value && inp.value.trim()) return inp.value.trim();
    try { if (typeof root.store !== 'undefined' && root.store.get) { const k = String(root.store.get('gmKey', '') || '').trim(); if (k) return k; } } catch {}
    try {
      const raw = root.localStorage.getItem('copilotpro_pwa_keys');
      if (raw) { const o = JSON.parse(raw); if (o && o.gmKey) return String(o.gmKey).trim(); }
    } catch {}
    return '';
  }
  function getCandidateModels() {
    const pMod = typeof root.primaryModel === 'function' ? String(root.primaryModel() || '').trim() : '';
    const fMod = typeof root.fallbackModel === 'function' ? String(root.fallbackModel() || '').trim() : '';
    const list = [];
    const add = (m) => { if (m && !/neon/i.test(m) && !list.includes(m)) list.push(m); };
    add('gemini-2.5-flash');
    add(pMod);
    add(fMod);
    return list;
  }
  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function renderMd(raw) {
    let html = escHtml(raw || '');
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#60a5fa;text-decoration:underline;">$1</a>');
    html = html.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#60a5fa;text-decoration:underline;">$2</a>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#fff;">$1</strong>');
    return html.split('\n').map((line) => {
      const t = line.trim();
      if (!t) return '<div style="height:6px;"></div>';
      if (/^#{1,3}\s+/.test(t)) return `<div style="font-weight:700;color:#93c5fd;margin:8px 0 4px;">${t.replace(/^#{1,3}\s+/, '')}</div>`;
      if (/^[-*]\s+/.test(t)) return `<div style="padding-left:12px;margin:3px 0;">• ${t.replace(/^[-*]\s+/, '')}</div>`;
      return `<div style="margin:3px 0;">${t}</div>`;
    }).join('');
  }
  function renderLinks(links) {
    if (!Array.isArray(links) || !links.length) return '';
    const items = links.map((l) => `<a href="${escHtml(l.uri)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin:4px 6px 0 0;padding:3px 8px;border-radius:6px;background:#1e293b;border:1px solid #334155;color:#93c5fd;font-size:11px;text-decoration:none;">🔗 ${escHtml(l.title || l.uri)}</a>`).join('');
    return `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);"><div style="font-size:11px;color:#94a3b8;margin-bottom:2px;">Doğrulanan Kaynak Bağlantıları:</div>${items}</div>`;
  }

  function callGeminiOnce(model, sys, userPrompt, disableThinking) {
    const gmKey = getGmKey();
    if (!gmKey) return Promise.reject(new Error('Gemini API anahtarı bulunamadı. Ayarlar panelinden kaydedin.'));
    if (root.navigator && root.navigator.onLine === false) return Promise.reject(new Error('İnternet bağlantısı yok.'));
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const genCfg = { temperature: 0.1, maxOutputTokens: 8192 };
    if (disableThinking && /^gemini-2\.5-flash/i.test(model)) {
      genCfg.thinkingConfig = { thinkingBudget: 0 };
    }
    const payload = {
      systemInstruction: { parts: [{ text: sys }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: genCfg
    };
    const parseResp = (parsed) => {
      const obj = Array.isArray(parsed) ? parsed[parsed.length - 1] : parsed;
      const cand = obj?.candidates?.[0];
      const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
      const visible = parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
      const text = visible || parts.filter((p) => typeof p.text === 'string').map((p) => p.text).join('').trim();
      const seen = new Set();
      const links = [];
      (cand?.groundingMetadata?.groundingChunks || []).forEach((ch) => {
        const uri = ch?.web?.uri;
        if (uri && !seen.has(uri)) {
          seen.add(uri);
          links.push({ uri, title: ch?.web?.title || uri });
        }
      });
      if (!text) {
        const reason = cand?.finishReason || obj?.promptFeedback?.blockReason || 'BOS';
        throw new Error(`Model boş yanıt döndürdü (${model} / ${reason}).`);
      }
      return { text, links };
    };

    if (root.kopru && typeof root.kopru.send === 'function' && typeof root.kopru.on === 'function') {
      const id = 'mevzuat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      return new Promise((resolve, reject) => {
        const chunks = [];
        let status = 200, done = false;
        const finish = (err, val) => { if (done) return; done = true; clearTimeout(timer); off(); err ? reject(err) : resolve(val); };
        const timer = setTimeout(() => { root.kopru.send('llm-abort', id); finish(new Error('Zaman aşımı (60 sn).')); }, 60000);
        const off = root.kopru.on('llm-event', (eid, msg) => {
          if (eid !== id || !msg) return;
          if (msg.t === 'head') status = msg.status || 200;
          else if (msg.t === 'data' && msg.d) chunks.push(msg.d);
          else if (msg.t === 'error') finish(new Error(msg.message || 'Bağlantı hatası'));
          else if (msg.t === 'end') {
            try {
              const total = chunks.reduce((n, c) => n + c.length, 0);
              const buf = new Uint8Array(total);
              let pos = 0; chunks.forEach((c) => { buf.set(c, pos); pos += c.length; });
              const parsed = JSON.parse(new TextDecoder().decode(buf));
              if (status >= 400) return finish(new Error(parsed?.error?.message || `HTTP ${status}`));
              finish(null, parseResp(parsed));
            } catch (e) { finish(e); }
          }
        });
        root.kopru.send('llm-start', id, {
          method: 'POST',
          url,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': gmKey },
          body: JSON.stringify(payload)
        });
      });
    }

    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': gmKey },
      body: JSON.stringify(payload)
    }).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);
      return parseResp(j);
    });
  }

  async function callGeminiGrounded(sys, userPrompt) {
    const models = getCandidateModels();
    const attempts = [];
    models.forEach((m) => {
      if (/^gemini-2\.5-flash/i.test(m)) attempts.push({ m, nt: true });
      attempts.push({ m, nt: false });
    });
    let lastErr = null;
    for (const a of attempts) {
      try {
        return await callGeminiOnce(a.m, sys, userPrompt, a.nt);
      } catch (e) {
        lastErr = e;
        if (/API anahtarı bulunamadı|İnternet bağlantısı yok/i.test(String(e && e.message))) throw e;
      }
    }
    throw lastErr || new Error('Mevzuat sorgusu başarısız.');
  }

  function sendOsNotification(title, body) {
    if (!('Notification' in root) || root.Notification.permission !== 'granted') return;
    try { new root.Notification(title, { body: String(body || '').slice(0, 180) }); } catch {}
  }

  function findAnchorButton() {
    const byIds = ['masrafBtn', 'tabMasraf', 'navMasraf', 'beyanBtn', 'tabBeyan', 'navBeyan'];
    for (const id of byIds) {
      const b = byId(id);
      if (b && b.parentElement) return b;
    }
    const allBtns = Array.from(document.querySelectorAll('button, [role="tab"]'));
    const norm = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
    const inBar = (b) => b.parentElement && b.parentElement.querySelectorAll('button, [role="tab"]').length >= 3;
    return allBtns.find((b) => inBar(b) && /masraf/.test(norm(b.textContent)))
      || allBtns.find((b) => inBar(b) && /beyan/.test(norm(b.textContent)))
      || allBtns.find((b) => inBar(b) && /stüdyo|studyo/.test(norm(b.textContent)))
      || allBtns.find((b) => /masraf/.test(norm(b.textContent)))
      || allBtns.find((b) => /beyan/.test(norm(b.textContent)))
      || null;
  }

  function mount(attempt) {
    if (byId('mevzuatBtn')) return;
    const anchorBtn = findAnchorButton();
    const tries = attempt || 0;
    if (!anchorBtn && tries < 10) {
      setTimeout(() => mount(tries + 1), 300);
      return;
    }

    const navBtn = document.createElement('button');
    navBtn.id = 'mevzuatBtn';
    navBtn.type = 'button';
    navBtn.innerHTML = 'Mevzuat<span id="mevzuatBadge" style="display:none;position:absolute;top:2px;right:2px;width:7px;height:7px;border-radius:50%;background:#ef4444;"></span>';

    if (anchorBtn && anchorBtn.parentElement) {
      navBtn.className = (anchorBtn.className || '').replace(/\bactive\b/g, '').trim();
      navBtn.style.position = 'relative';
      anchorBtn.parentElement.insertBefore(navBtn, anchorBtn.nextSibling);
    } else {
      navBtn.style.cssText = 'position:fixed;top:8px;right:12px;z-index:96;padding:6px 10px;border-radius:8px;border:1px solid #3f3f46;background:#18181b;color:#fff;font-size:12px;cursor:pointer;';
      document.body.appendChild(navBtn);
    }

    const panel = document.createElement('div');
    panel.id = 'mevzuatPanel';
    panel.style.cssText = 'display:none;position:fixed;inset:52px 0 0 0;z-index:95;background:#09090b;color:#e4e4e7;overflow-y:auto;padding:14px 14px 88px;font-family:inherit;font-size:13px;line-height:1.5;';
    panel.innerHTML = [
      '<div style="max-width:860px;margin:0 auto;">',
      '  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:12px;">',
      '    <div><div style="font-size:16px;font-weight:700;color:#fff;">Resmî Mevzuat & Kritik Vergi Takibi</div><div style="font-size:11px;color:#a1a1aa;">Resmî Gazete, GİB (gib.gov.tr, ebelge.gib.gov.tr) ve HMB kaynaklı</div></div>',
      '    <div style="display:flex;flex-wrap:wrap;gap:6px;">',
      '      <button id="mevzuatKritikBtn" type="button" style="padding:6px 10px;border-radius:8px;border:1px solid #dc2626;background:#7f1d1d;color:#fff;cursor:pointer;font-size:12px;">Kritik Tara</button>',
      '      <button id="mevzuatHaftalikBtn" type="button" style="padding:6px 10px;border-radius:8px;border:1px solid #2563eb;background:#1d4ed8;color:#fff;cursor:pointer;font-size:12px;">Haftalık Özet</button>',
      '      <button id="mevzuatNotifBtn" type="button" style="padding:6px 10px;border-radius:8px;border:1px solid #3f3f46;background:#18181b;color:#e4e4e7;cursor:pointer;font-size:12px;">Bildirim</button>',
      '      <button id="mevzuatCloseBtn" type="button" style="padding:6px 10px;border-radius:8px;border:1px solid #3f3f46;background:#18181b;color:#e4e4e7;cursor:pointer;font-size:12px;">✕</button>',
      '    </div>',
      '  </div>',
      '  <div id="mevzuatKritikCard" style="margin-bottom:12px;padding:12px;border-radius:10px;border:1px solid #3f3f46;background:#18181b;">',
      '    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><strong style="color:#fca5a5;">🚨 Günlük Kritik Uyarılar (Süre Uzatımı / Acil Duyuru)</strong><span id="mevzuatKritikTime" style="font-size:11px;color:#a1a1aa;"></span></div>',
      '    <div id="mevzuatKritikBody" style="color:#d4d4d8;">Henüz kontrol edilmedi. <strong>Kritik Tara</strong> düğmesine basın.</div>',
      '  </div>',
      '  <div id="mevzuatHaftalikCard" style="padding:12px;border-radius:10px;border:1px solid #27272a;background:#18181b;">',
      '    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><strong style="color:#93c5fd;">📅 Haftalık Pazartesi Özeti (Son 7 Gün: e-Fatura, e-Arşiv, KDV, Stopaj)</strong><span id="mevzuatHaftalikTime" style="font-size:11px;color:#a1a1aa;"></span></div>',
      '    <div id="mevzuatHaftalikBody" style="color:#d4d4d8;">Henüz taranmadı. <strong>Haftalık Özet</strong> düğmesine basın.</div>',
      '  </div>',
      '</div>'
    ].join('\n');
    document.body.appendChild(panel);

    const badge = byId('mevzuatBadge');
    const kCard = byId('mevzuatKritikCard');
    const kBody = byId('mevzuatKritikBody');
    const kTime = byId('mevzuatKritikTime');
    const hBody = byId('mevzuatHaftalikBody');
    const hTime = byId('mevzuatHaftalikTime');

    function renderFromState() {
      const st = loadState();
      if (st.kritikText) {
        const clean = st.kritikText.replace(/^KRITIK_DURUM:\s*(VAR|YOK)\s*/i, '').trim();
        kBody.innerHTML = renderMd(clean) + renderLinks(st.kritikLinks);
        kTime.textContent = st.kritikAt ? new Date(st.kritikAt).toLocaleString('tr-TR') : '';
        kCard.style.borderColor = st.kritikHas ? '#dc2626' : '#3f3f46';
        kCard.style.background = st.kritikHas ? 'rgba(127,29,29,0.28)' : '#18181b';
      }
      if (st.haftalikText) {
        hBody.innerHTML = renderMd(st.haftalikText) + renderLinks(st.haftalikLinks);
        hTime.textContent = st.haftalikAt ? new Date(st.haftalikAt).toLocaleString('tr-TR') : '';
      }
      if (badge) badge.style.display = st.unreadCritical ? 'block' : 'none';
    }

    async function runKritik(silent) {
      const btn = byId('mevzuatKritikBtn');
      if (btn) btn.disabled = true;
      if (!silent) kBody.textContent = 'Resmî kaynaklarda kritik duyurular taranıyor...';
      const today = new Date().toLocaleDateString('tr-TR');
      const sys = 'Sen Türkiye vergi ve muhasebe mevzuatı asistanısın. Sadece resmigazete.gov.tr, gib.gov.tr, ebelge.gib.gov.tr ve hmb.gov.tr gibi resmî kaynaklara dayan. Uydurma link veya tarih verme; doğrulama yapılamazsa açıkça belirt.';
      const prompt = `Bugün ${today}. Son 48 saat içinde Türkiye'de yayımlanan KRİTİK vergi ve muhasebe duyurularını kontrol et (kurumlar vergisi, KDV, muhtasar, geçici vergi veya e-Defter süre uzatımları, vergi oranı değişiklikleri, acil GİB sirküleri/tebliğleri). İlk satıra mutlaka sadece "KRITIK_DURUM: VAR" veya "KRITIK_DURUM: YOK" yaz. Ardından Türkçe maddeler hâlinde: doğrudan resmî kaynak bağlantısı, yayımlanma/yürürlük veya son başvuru tarihi, Durum (Yürürlükte / Taslak) ve muhasebe işlemlerine pratik etkisini özetle. Kritik gelişme yoksa kısaca bildir.`;
      try {
        const res = await callGeminiGrounded(sys, prompt);
        const hasCrit = /^KRITIK_DURUM:\s*VAR\b/im.test(res.text);
        const prev = loadState();
        const h = hashText(res.text);
        const isNewCrit = hasCrit && prev.lastCritHash !== h;
        saveState({
          kritikText: res.text,
          kritikLinks: res.links,
          kritikAt: Date.now(),
          kritikHas: hasCrit,
          lastCritHash: h,
          unreadCritical: isNewCrit ? true : (panel.style.display === 'block' ? false : prev.unreadCritical)
        });
        renderFromState();
        if (isNewCrit) {
          notifyToast('🚨 Yeni kritik vergi/mevzuat duyurusu bulundu!', 'err');
          sendOsNotification('Copilot PRO — Kritik Mevzuat Uyarısı', res.text.replace(/^KRITIK_DURUM:\s*\w+\s*/i, ''));
        } else if (!silent) {
          notifyToast(hasCrit ? 'Kritik duyurular güncellendi.' : 'Yeni kritik duyuru yok.', 'ok');
        }
      } catch (e) {
        if (!silent) {
          kBody.textContent = 'Doğrulama yapılamadı: ' + (e.message || e);
          notifyToast('Kritik tarama hatası: ' + (e.message || e), 'err');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function runHaftalik(silent) {
      const btn = byId('mevzuatHaftalikBtn');
      if (btn) btn.disabled = true;
      if (!silent) hBody.textContent = 'Son 7 günün resmî mevzuat özeti hazırlanıyor...';
      const today = new Date().toLocaleDateString('tr-TR');
      const sys = 'Sen Türkiye muhasebe ve vergi mevzuatı uzmanısın. Yalnızca Resmî Gazete (resmigazete.gov.tr), GİB (gib.gov.tr, ebelge.gib.gov.tr) ve Hazine ve Maliye Bakanlığı (hmb.gov.tr) kaynaklarına dayan. Taslakları yürürlükteki düzenlemelerden açıkça ayır; doğrulanamayan bilgi verme.';
      const prompt = `Bugün ${today}. Türkiye'de son 7 gün içinde e-Fatura, e-Arşiv, KDV ve stopaj uygulamalarını etkileyen yeni düzenlemeleri resmî kaynaklardan araştır ve Türkçe özetle. Her düzenleme için: 1) Doğrudan resmî kaynak bağlantısı, 2) Yayımlanma ve yürürlük tarihi, 3) Statü (Yürürlükte / Taslak), 4) Yeni yükümlülükler ve muhasebe işlemlerine pratik etkileri. Önemli bir değişiklik yoksa kısaca bildir; doğrulama yapılamadıysa açıkça belirt.`;
      try {
        const res = await callGeminiGrounded(sys, prompt);
        saveState({ haftalikText: res.text, haftalikLinks: res.links, haftalikAt: Date.now() });
        renderFromState();
        if (!silent) notifyToast('Haftalık mevzuat özeti güncellendi.', 'ok');
      } catch (e) {
        if (!silent) {
          hBody.textContent = 'Doğrulama yapılamadı: ' + (e.message || e);
          notifyToast('Haftalık tarama hatası: ' + (e.message || e), 'err');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function openPanel() {
      if (typeof root.closePanels === 'function') { try { root.closePanels(); } catch {} }
      panel.style.display = 'block';
      navBtn.classList.add('active');
      saveState({ unreadCritical: false });
      renderFromState();
    }
    function closePanel() {
      panel.style.display = 'none';
      navBtn.classList.remove('active');
    }

    navBtn.addEventListener('click', () => (panel.style.display === 'block' ? closePanel() : openPanel()));
    byId('mevzuatCloseBtn').addEventListener('click', closePanel);
    byId('mevzuatKritikBtn').addEventListener('click', () => runKritik(false));
    byId('mevzuatHaftalikBtn').addEventListener('click', () => runHaftalik(false));
    byId('mevzuatNotifBtn').addEventListener('click', async () => {
      if (!('Notification' in root)) return notifyToast('Bu ortam masaüstü bildirimini desteklemiyor.', 'info');
      const p = await root.Notification.requestPermission();
      notifyToast(p === 'granted' ? 'Kritik mevzuat bildirimleri açıldı.' : 'Bildirim izni verilmedi.', p === 'granted' ? 'ok' : 'info');
    });

    if (anchorBtn && anchorBtn.parentElement) {
      Array.from(anchorBtn.parentElement.querySelectorAll('button, [role="tab"]')).forEach((b) => {
        if (b !== navBtn) b.addEventListener('click', closePanel);
      });
    }

    renderFromState();

    function autoCheck() {
      if (!getGmKey()) return;
      const st = loadState();
      const now = Date.now();
      if (!st.kritikAt || now - st.kritikAt > 4 * 3600 * 1000) runKritik(true);
      const d = new Date();
      const isMon = d.getDay() === 1;
      const sameDay = st.haftalikAt && new Date(st.haftalikAt).toDateString() === d.toDateString();
      if ((isMon && !sameDay) || !st.haftalikAt) runHaftalik(true);
    }
    setTimeout(autoCheck, 6000);
    setInterval(autoCheck, 60 * 60 * 1000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(0));
  else mount(0);
})(window);
