'use strict';
/* ============================================================
 * Copilot PRO — Ek özellikler (app.js'ten SONRA yüklenir; aynı global kapsamı kullanır)
 * 1) Prova modu          — altın sorular, yerel puanlama (API yok), geçmiş
 * 2) Mevzuat kontrolü    — Google aramalı Gemini kontrolü, onaylı düzeltmeler (DB: mevzuatDuzeltmeleri)
 * 3) STAR hikâye bankası — CV'den taslak, deneyim sorularında en uygun hikâye (DB: starStories)
 * 4) Görüşme raporu      — eksik zorunlu kodlar + teşekkür e-postası taslağı
 * Bu dosya yüklenemezse app.js'teki bağlantılar (typeof kontrolü) sessizce devre dışı kalır;
 * canlı mülakat akışı etkilenmez. Node'da saf yardımcılar birim testi için dışa aktarılır.
 * ============================================================ */
const _hasDOM = typeof document !== 'undefined' && typeof $ === 'function';
const _NLP = (typeof NLP !== 'undefined' && NLP) || (typeof require === 'function' ? require('./nlp.js') : null);
const _MUH = (typeof MUH !== 'undefined' && MUH) || (typeof require === 'function' ? require('./tr_muhasebe_2026.js') : null);

/* ---------------- 3) STAR hikâye bankası ---------------- */
const STAR_MAX_CHARS = 600;

function getStarStories() {
  return String(store.get('starStories', '') || '')
    .split(/\r?\n\s*\r?\n/)
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter((x) => x.length >= 20);
}

// Taslaktaki "[rakam ekle]" yer tutucusu: modele ham haliyle gitmez (ekrana aynen yazılabilir
// ya da modeli rakam uydurmaya iter); "rakam yok" olarak açıkça işaretlenir.
const STAR_PLACEHOLDER_RE = /\[\s*rakam\s+ekle\s*\]/gi;

function starPlaceholderCount() {
  return getStarStories().filter((x) => { STAR_PLACEHOLDER_RE.lastIndex = 0; return STAR_PLACEHOLDER_RE.test(x); }).length;
}

// Soruyla en alakalı tek hikâye ('' → eşleşme yok, prompt'a hiçbir şey eklenmez)
function pickStarStory(question, storiesOverride = null) {
  const stories = Array.isArray(storiesOverride) ? storiesOverride : getStarStories();
  if (!stories.length || !question || !_NLP) return '';
  const ranked = _NLP.rankDocs(question, stories, (s) => s, 1, 0.5);
  if (!ranked.length) return '';
  return ranked[0].replace(STAR_PLACEHOLDER_RE, '(rakam belirtilmemiş; rakam verme)').slice(0, STAR_MAX_CHARS);
}

if (_hasDOM) (() => {
  const starInput = $('starStories');
  const starDraftBtn = $('starDraftBtn');
  if (starInput) starInput.value = store.get('starStories', '');
  if (!starDraftBtn || !starInput) return;
  starDraftBtn.onclick = async () => {
    const cv = String($('cvText') ? $('cvText').value : store.get('cvText', '')).trim();
    if (!cv) return showToast('Önce CV özetini yaz.', 'err');
    if (!store.get('gmKey', '')) return showToast('Önce Gemini API anahtarını gir ve kaydet.', 'err');
    if (starInput.value.trim() && !starInput.dataset.confirmReplace) {
      starInput.dataset.confirmReplace = '1';
      setTimeout(() => { delete starInput.dataset.confirmReplace; }, 4000);
      return showToast('Kutuda hikâye var. Üzerine yazmak için 4 sn içinde tekrar bas.', 'info');
    }
    delete starInput.dataset.confirmReplace;
    starDraftBtn.disabled = true;
    const old = starDraftBtn.textContent;
    starDraftBtn.textContent = 'Hazırlanıyor...';
    try {
      const { text } = await geminiGenerateText({
        timeoutMs: 30000,
        body: {
          contents: [{ parts: [{ text: `Aşağıdaki CV'den adayın mülakatta anlatabileceği 5 STAR hikâyesi çıkar. Her hikâye TEK satır olsun ve şu biçimde yazılsın: "Başlık | Durum: ... | Eylem: ... | Sonuç: ...". Hikâyeleri birer BOŞ satırla ayır. Yalnızca CV'de geçen işveren, görev ve rakamları kullan; CV'de rakam yoksa sonuç kısmına "[rakam ekle]" yaz, asla rakam uydurma. Markdown, madde işareti veya giriş cümlesi kullanma.\n\nCV:\n${cv.slice(0, 2500)}` }] }],
          generationConfig: { maxOutputTokens: 900, temperature: 0.2 }
        }
      });
      starInput.value = text.replace(/^•\s*/gm, '').trim();
      showToast('Taslak hazır. Gözden geçir, rakamları düzelt ve "Kaydet ve Kapat"a bas.', 'ok');
    } catch (err) {
      showToast('STAR taslağı oluşturulamadı: ' + (err && err.message ? err.message : err), 'err');
    } finally {
      starDraftBtn.disabled = false;
      starDraftBtn.textContent = old;
    }
  };
})();

/* ---------------- 4) Görüşme raporu ---------------- */
function shortQ(q, n = 60) {
  const t = String(q || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

// Konuşma dökümündeki Türkçe sayı sözcüklerini rakama çevirir (yalnızca 3 haneli hesap kodu
// kontrolü için): "altı yüz doksan bir" → 691, "yüz doksan bir" → 191, muhasebeci kısaltması
// "üç altmış" → 360, "altı doksan bir" → 691. Rakamla yazılmış kodlara dokunmaz.
const TR_UNITS = { bir: 1, iki: 2, 'üç': 3, uc: 3, 'dört': 4, dort: 4, 'beş': 5, bes: 5, 'altı': 6, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const TR_TENS = { on: 10, yirmi: 20, otuz: 30, 'kırk': 40, kirk: 40, elli: 50, 'altmış': 60, altmis: 60, 'yetmiş': 70, yetmis: 70, seksen: 80, doksan: 90 };

function trNumWordsToDigits(text) {
  const toks = String(text || '').toLocaleLowerCase('tr-TR').split(/(\s+|[.,;:!?()"'’\-])/).filter((t) => t !== '');
  const wordIdx = [];
  toks.forEach((t, i) => { if (!/^(\s+|[.,;:!?()"'’\-])$/.test(t)) wordIdx.push(i); });
  const w = wordIdx.map((i) => toks[i]);
  const U = (x) => (x in TR_UNITS ? TR_UNITS[x] : 0);
  const T = (x) => (x in TR_TENS ? TR_TENS[x] : 0);
  const Y = (x) => x === 'yüz' || x === 'yuz';
  const repl = new Map(); // ilk kelime token indeksi → { end: son token indeksi, val }
  for (let p = 0; p < w.length;) {
    let q = p;
    let val = 0;
    if (U(w[q]) > 1 && Y(w[q + 1])) { val = U(w[q]) * 100; q += 2; }      // "altı yüz" (Türkçede "bir yüz" denmez)
    else if (Y(w[q])) { val = 100; q += 1; }                                 // "yüz"
    else if (U(w[q]) && T(w[q + 1])) { val = U(w[q]) * 100; q += 1; }      // "üç altmış" (kısaltma)
    if (T(w[q])) { val += T(w[q]); q += 1; }                                 // onlar
    if (U(w[q]) && (val && U(w[q]) === 1 || (!Y(w[q + 1]) && !T(w[q + 1])))) { val += U(w[q]); q += 1; } // birler (sonraki sayının başı değilse)
    if (q === p) { p += 1; continue; }
    repl.set(wordIdx[p], { end: wordIdx[q - 1], val });
    p = q;
  }
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const r = repl.get(i);
    if (r) { out.push(String(r.val)); i = r.end; } else out.push(toks[i]);
  }
  return out.join('');
}

// Özet metnine eklenecek yerel teknik kontrol ('' → teknik soru yoksa hiçbir şey eklenmez).
// Adayın SÖYLEDİĞİ cevap (mikrofon dökümü) varsa o kontrol edilir; yoksa önerilen cevap.
const SPOKEN_MIN_WORDS = 6;

function summaryTechSection(history) {
  const M = _MUH;
  if (!M || !M.missingCodes || !Array.isArray(history)) return '';
  const tech = history.filter((x) => x && Array.isArray(x.mevzuat) && x.mevzuat.length && (x.a || x.spoken));
  if (!tech.length) return '';
  const lines = [];
  let spokenCount = 0;
  for (const x of tech) {
    const spoken = String(x.spoken || '').trim();
    const useSpoken = spoken.split(/\s+/).filter(Boolean).length >= SPOKEN_MIN_WORDS;
    if (useSpoken) spokenCount++;
    const miss = M.missingCodes(useSpoken ? trNumWordsToDigits(spoken) : x.a, x.mevzuat);
    if (!miss.length) continue;
    const label = (grp) => (M.codeGroupLabel ? M.codeGroupLabel(grp) : String(grp).split('|').join('/'));
    const codes = miss.map((m) => m.missing.map(label).join(', ')).join('; ');
    lines.push(useSpoken ? `• ${shortQ(x.q)} → söylemediğin kod: ${codes}` : `• ${shortQ(x.q)} → önerilen cevapta eksik kod: ${codes}`);
  }
  const scope = spokenCount ? `; ${spokenCount} tanesinde senin söylediğin cevap kontrol edildi` : '';
  const none = spokenCount ? '• Söylediğin ve önerilen cevaplarda eksik zorunlu kod yok.' : '• Önerilen cevaplarda eksik zorunlu kod yok.';
  return `\n\nTeknik kontrol (${tech.length} mevzuat sorusu${scope}):\n${lines.length ? lines.join('\n') : none}`;
}

function decorateSummaryCard(card, history) {
  if (!card) return;
  const actions = card.querySelector('.card-actions');
  if (!actions || actions.querySelector('.mail-btn')) return;
  const btn = document.createElement('button');
  btn.className = 'mail-btn';
  btn.textContent = 'Teşekkür E-postası';
  btn.title = 'Görüşme sonrası teşekkür e-postası taslağı oluşturur';
  btn.onclick = () => generateThankYouMail(history, btn);
  actions.insertBefore(btn, actions.firstChild);
}

async function generateThankYouMail(history, btn) {
  if (!store.get('gmKey', '')) return showToast('Önce Gemini API anahtarını gir.', 'err');
  if (btn) btn.disabled = true;
  const company = activeCompanyKey !== 'Genel' ? activeCompanyKey : '';
  const jd = String(store.get('jdText', '') || '').slice(0, 400);
  const topics = (Array.isArray(history) ? history : []).filter((x) => x && x.q).slice(-5).map((x) => shortQ(x.q, 80)).join(' | ');
  const isEn = langSelect.value === 'en' || (!forcedAnswerLang() && lastDetectedLang === 'en');
  const { card, ansEl } = showCard('Teşekkür E-postası Taslağı', 'Hazırlanıyor...', 'screen', 'E-POSTA', 'simple');
  try {
    const { text } = await geminiGenerateText({
      timeoutMs: 30000,
      body: {
        contents: [{ parts: [{ text: `${isEn ? 'Write in ENGLISH ONLY.' : 'Türkçe yaz.'} Mülakat sonrası adayın göndereceği kısa, profesyonel bir teşekkür e-postası yaz: konu satırı, 3 kısa paragraf (teşekkür; görüşmede konuşulan 1-2 konuya somut atıf; pozisyona katkı ve ilgi), kapanış. 120 kelimeyi geçme. Markdown kullanma. Adayın adı yerine [Adınız], görüşmeci adı yerine [Görüşmeci] yaz; olmayan bilgi uydurma.\nŞirket: ${company || '[Şirket]'}\nİlan özeti: ${jd || '-'}\nKonuşulan konular: ${topics || '-'}` }] }],
        generationConfig: { maxOutputTokens: 500, temperature: 0.4 }
      }
    });
    setAnswerText(ansEl, text);
    scrollCardIntoView(card);
  } catch (err) {
    setAnswerText(ansEl, 'Hata: ' + (err && err.message ? err.message : err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---------------- 1) Prova modu ---------------- */
const KAL = (typeof window !== 'undefined' && window.KALITE) || (typeof require === 'function' ? require('./kalite.js') : null);
const PROVA_HISTORY_KEY = 'provaHistory';
const PROVA_HISTORY_MAX = 100;
let provaCurrent = null;
let provaLastId = '';

function provaHistory() {
  const h = store.get(PROVA_HISTORY_KEY, []);
  return Array.isArray(h) ? h.filter((x) => x && typeof x.score === 'number') : [];
}

function provaUpdateStats() {
  const el = $('provaStats');
  if (!el) return;
  const h = provaHistory();
  if (!h.length) { el.textContent = ''; return; }
  const last = h.slice(-10);
  const avg = Math.round(last.reduce((t, x) => t + x.score, 0) / last.length);
  el.textContent = `${h.length} prova · son ${last.length} ort. ${avg}`;
}

function provaPick(topic) {
  if (!KAL) return null;
  let pool = KAL.GOLD.filter((g) => !topic || g.konu === topic);
  if (pool.length > 1) pool = pool.filter((g) => g.id !== provaLastId);
  if (!pool.length) return null;
  // Daha az prova edilen ve düşük puanlı sorular önce gelsin (basit ağırlık)
  const h = provaHistory();
  const weight = (g) => {
    const mine = h.filter((x) => x.id === g.id);
    if (!mine.length) return 3;
    const avg = mine.reduce((t, x) => t + x.score, 0) / mine.length;
    return avg < 80 ? 2 : 1;
  };
  const bag = [];
  pool.forEach((g) => { for (let i = 0; i < weight(g); i++) bag.push(g); });
  return bag[Math.floor(Math.random() * bag.length)];
}

function provaReference(g) {
  if (!g || !MUH) return '';
  try { return MUH.formatReference(MUH.selectAccountingContext(g.q)); } catch { return ''; }
}

function escapeText(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Sorunun cevap biçimi (canlı cevap ve eval ile aynı kural): kısa not 30-55, geniş 75-95, normal 65-85
function provaFormat(g) {
  const M = _MUH;
  try {
    const blocks = M && M.selectAccountingContext ? M.selectAccountingContext(g.q) : [];
    const short = !!(M && M.isShortReference && M.isShortReference(blocks));
    const wide = !short && !!(M && M.isWideReference && M.isWideReference(blocks));
    return { short, wide, range: short ? '35-55' : wide ? '80-95' : '65-85', minHint: short ? 30 : 65 };
  } catch {
    return { short: false, wide: false, range: '65-85', minHint: 65 };
  }
}

function provaRenderResult(g, text) {
  const res = $('provaResult');
  if (!res || !KAL) return null;
  const fmt = provaFormat(g);
  const r = KAL.score(g, text, { checkLength: true, short: fmt.short, wide: fmt.wide });
  const filler = _MUH && _MUH.stripTrailingFiller ? _MUH.stripTrailingFiller(text, false) !== String(text).trim() : false;
  const lines = [];
  lines.push(`<span class="${r.pass ? 'ok' : 'bad'}">Puan: ${r.score}/100 — ${r.pass ? 'GEÇTİ' : 'KALDI'}</span> · ${r.words} kelime${r.long ? ' (uzun)' : ''} · ${r.sentences} cümle · hedef ${fmt.range}`);
  const keys = Object.keys(g.must);
  const got = keys.filter((k) => !r.missing.includes(k));
  if (got.length) lines.push(`✓ Söylediklerin: ${escapeText(got.join(', '))}`);
  if (r.missing.length) lines.push(`<span class="bad">✗ Eksik:</span> ${escapeText(r.missing.join(', '))}`);
  if (r.wrong.length) lines.push(`<span class="bad">⚠ Yanlış/eski bilgi:</span> ${escapeText(r.wrong.join(', '))}`);
  if (r.forbidden && r.forbidden.length) lines.push(`<span class="bad">⚠ Mevzuat hatası:</span> ${escapeText(r.forbidden.join(', '))}`);
  if (r.codesMissingLabels && r.codesMissingLabels.length) lines.push(`<span class="bad">✗ Söylenmeyen zorunlu kod:</span> ${escapeText(r.codesMissingLabels.join(', '))}`);
  if (r.off.length) lines.push(`<span class="bad">• Konu dışı:</span> ${escapeText(r.off.join(', '))}`);
  if (r.vague || filler) lines.push('<span class="bad">• Yuvarlak/dolgu ifade var</span> — son cümlede somut kod, tarih veya risk söyle.');
  if (r.erp) lines.push('<span class="bad">• Sorulmadan ERP/program adı verdin.</span>');
  if (r.markdown) lines.push('• Madde işareti / markdown yerine doğrudan konuşma cümleleri kur.');
  if (r.badSentences) lines.push(fmt.short ? '• Cümle sayısı: kısa konuda 2-3 vurucu cümle kur.' : '• Cümle sayısı: 4 vurucu cümle hedefle (tanım → kod → tarih → risk).');
  if (r.words && r.words < fmt.minHint) lines.push(fmt.short ? '• Cevap kısa: 2-3 cümlede kuralı, dönemi ve sonucunu söyle.' : '• Cevap kısa: 65-85 kelimede 4 cümleyle tanım → kod → tarih → risk sırasını dene.');
  else if (r.long) lines.push(`• Cevap uzun: ${fmt.range} kelimede kal; tekrar eden cümleyi at.`);
  res.innerHTML = lines.join('\n');
  return r;
}

if (_hasDOM) (() => {
  const provaBtn = $('provaBtn');
  const panel = $('provaPanel');
  if (!provaBtn || !panel) return;
  const qEl = $('provaQ');
  const ans = $('provaAnswer');
  const res = $('provaResult');
  const topicSel = $('provaTopic');
  const speakBtn = $('provaSpeakBtn');

  if (!KAL) {
    provaBtn.title = 'Prova modu yüklenemedi (renderer/kalite.js eksik).';
    provaBtn.onclick = () => showToast('Prova modu yüklenemedi (renderer/kalite.js eksik).', 'err');
    return;
  }
  Array.from(new Set(KAL.GOLD.map((g) => g.konu))).forEach((k) => {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = k;
    topicSel.appendChild(o);
  });

  provaBtn.onclick = () => {
    const open = panel.style.display === 'flex';
    if (!open) {
      settingsDiv.style.display = 'none';
      notesPanel.style.display = 'none';
      notesBtn.classList.remove('auto-on');
      closeLatPanel();
    }
    panel.style.display = open ? 'none' : 'flex';
    provaBtn.classList.toggle('auto-on', !open);
    if (!open) { provaUpdateStats(); if (!provaCurrent) $('provaNextBtn').click(); }
  };

  $('provaNextBtn').onclick = () => {
    const g = provaPick(topicSel.value);
    if (!g) return;
    provaCurrent = g;
    provaLastId = g.id;
    qEl.textContent = `[${g.konu}] ${g.q}`;
    ans.value = '';
    res.textContent = '';
    $('provaRefBtn').textContent = 'Referansı Göster';
    ans.focus();
  };

  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
    speakBtn.disabled = true;
    speakBtn.title = 'Bu sistemde sesli okuma yok';
  } else {
    speakBtn.onclick = () => {
      if (!provaCurrent) return;
      try {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(provaCurrent.q);
        const voices = synth.getVoices() || [];
        const tr = voices.find((v) => /^tr/i.test(v.lang));
        if (tr) u.voice = tr;
        u.lang = tr ? tr.lang : 'tr-TR';
        u.rate = 1;
        synth.speak(u);
      } catch (err) {
        showToast('Sesli okuma başlatılamadı.', 'err');
      }
    };
  }

  $('provaScoreBtn').onclick = () => {
    if (!provaCurrent) return showToast('Önce "Yeni Soru"ya bas.', 'info');
    const text = ans.value.trim();
    if (text.split(/\s+/).filter(Boolean).length < 3) return showToast('Puanlamak için cevabını yaz (en az birkaç kelime).', 'info');
    const r = provaRenderResult(provaCurrent, text);
    if (!r) return;
    const h = provaHistory();
    h.push({ id: provaCurrent.id, score: r.score, pass: r.pass, ts: Date.now() });
    store.set(PROVA_HISTORY_KEY, h.slice(-PROVA_HISTORY_MAX));
    provaUpdateStats();
  };

  $('provaRefBtn').onclick = () => {
    if (!provaCurrent) return;
    const btn = $('provaRefBtn');
    const existing = res.querySelector('.prova-ref');
    if (existing) {
      existing.remove();
      btn.textContent = 'Referansı Göster';
      return;
    }
    const div = document.createElement('div');
    div.className = 'prova-ref';
    div.textContent = '— Referans —\n' + (provaReference(provaCurrent) || 'Bu soru için referans bulunamadı.');
    res.appendChild(div);
    btn.textContent = 'Referansı Gizle';
  };

  // Ctrl+Enter ile puanla; yazarken genel kısayollar (oklar vb.) devreye girmesin
  ans.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey) { e.preventDefault(); $('provaScoreBtn').click(); }
  });
})();

/* ---------------- 2) Mevzuat kontrolü (onaylı düzeltmeler) ---------------- */
const MZ_KEY = 'mevzuatDuzeltmeleri';

function mzList() {
  const l = store.get(MZ_KEY, []);
  return Array.isArray(l) ? l.filter((c) => c && typeof c === 'object' && c.block && typeof c.eski === 'string' && typeof c.yeni === 'string') : [];
}

function mzSave(list) {
  store.set(MZ_KEY, list);
  if (MUH && MUH.setCorrections) MUH.setCorrections(list);
}

function mzBlockTitle(id) {
  const b = MUH && MUH.BLOCKS ? MUH.BLOCKS.find((x) => x.id === id) : null;
  return b ? b.title : id;
}

// Gemini çıktısından güvenli düzeltme önerileri: "eski" blok metninde BİREBİR geçmeli
function mzParse(raw, blockId, blockText) {
  const t = String(raw || '');
  const a = t.indexOf('[');
  const b = t.lastIndexOf(']');
  if (a < 0 || b <= a) return [];
  let arr;
  try { arr = JSON.parse(t.slice(a, b + 1)); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue;
    const eski = typeof it.eski === 'string' ? it.eski.trim() : '';
    const yeni = typeof it.yeni === 'string' ? it.yeni.trim() : '';
    if (eski.length < 3 || !yeni || eski === yeni || yeni.length > 600) continue;
    // Düzeltme tek bir parça içinde uygulanır → eski ifade tek satırda geçmeli (iki adıma yayılan öneri etkisiz kalırdı)
    if (/\n/.test(eski) || !String(blockText).split('\n').some((piece) => piece.includes(eski))) continue;
    if (seen.has(eski)) continue;
    seen.add(eski);
    const kaynak = typeof it.kaynak === 'string' && /^https?:\/\//i.test(it.kaynak.trim()) ? it.kaynak.trim() : '';
    const aciklama = typeof it.aciklama === 'string' ? it.aciklama.trim().slice(0, 300) : '';
    out.push({ block: blockId, eski, yeni, kaynak, aciklama });
  }
  return out;
}

function mzPrompt(title, text) {
  const today = new Date().toLocaleDateString('tr-TR');
  return `Aşağıdaki metin bir mülakat asistanının Türkiye muhasebe/vergi referans bloğudur (konu: ${title}). Bugünün tarihi: ${today}.\n` +
    'Google aramasıyla resmi kaynaklardan (GİB, Resmî Gazete, mevzuat.gov.tr, TCMB, KGK, SGK) kontrol et. YALNIZCA bugün itibarıyla YANLIŞ ya da süresi dolmuş ifadeleri bildir; doğru ifadeleri, üslup ve ekleme önerilerini BİLDİRME.\n' +
    '"eski" alanına metindeki ifadeyi harfi harfine kopyala; "yeni" alanına onun yerine geçecek düzeltilmiş ifadeyi yaz.\n' +
    'Yanıtın SADECE bir JSON dizisi olsun, başka hiçbir şey yazma: [{"eski":"...","yeni":"...","kaynak":"https://...","aciklama":"kısa gerekçe"}]. Düzeltme gerekmiyorsa yalnızca [] yaz.\n\nMETİN:\n' + text;
}

let mzSuggestions = [];
let mzStatus = '';

function mzRender(container, suggestions = mzSuggestions, status = mzStatus) {
  if (!container) return;
  container.innerHTML = '';
  const add = (el) => container.appendChild(el);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  if (status) add(mk('div', '', status));
  suggestions.forEach((sg) => {
    const item = mk('div', 'mz-item');
    item.appendChild(mk('div', '', `[${mzBlockTitle(sg.block)}]`));
    const oldEl = mk('div', 'mz-old', sg.eski);
    const newEl = mk('div', 'mz-new', sg.yeni);
    item.appendChild(oldEl);
    item.appendChild(newEl);
    if (sg.aciklama) item.appendChild(mk('div', '', sg.aciklama));
    if (sg.kaynak) item.appendChild(mk('div', 'mz-src', sg.kaynak));
    const row = mk('div', 'row');
    const okBtn = mk('button', 'teal', 'Onayla');
    const noBtn = mk('button', 'warn', 'Reddet');
    okBtn.onclick = () => {
      // Aynı bloğa gelen başka bir öneri onaylanınca bu önerinin "eski" ifadesi metinden çıkmış olabilir
      if (!mzApplies(sg.block, sg.eski)) {
        mzSuggestions = mzSuggestions.filter((x) => x !== sg);
        item.remove();
        return showToast('Bu öneri artık metinle eşleşmiyor (aynı yeri başka bir onay değiştirdi). Gerekirse kontrolü yeniden çalıştır.', 'info');
      }
      const list = mzList().filter((c) => !(c.block === sg.block && c.eski === sg.eski));
      list.push({ block: sg.block, eski: sg.eski, yeni: sg.yeni, kaynak: sg.kaynak, aciklama: sg.aciklama, tarih: new Date().toISOString() });
      mzSave(list);
      mzSuggestions = mzSuggestions.filter((x) => x !== sg);
      item.remove();
      mzRenderActive(container);
      showToast('Düzeltme uygulandı; cevaplar artık yeni ifadeyi kullanır.', 'ok');
    };
    noBtn.onclick = () => { mzSuggestions = mzSuggestions.filter((x) => x !== sg); item.remove(); };
    row.appendChild(okBtn);
    row.appendChild(noBtn);
    item.appendChild(row);
    add(item);
  });
  mzRenderActive(container);
}

// "eski" ifade şu anki (düzeltmeler uygulanmış) blok metninde tek bir parça içinde geçiyor mu
function mzApplies(blockId, eski) {
  if (!MUH || !MUH.blockFullText) return false;
  return String(MUH.blockFullText(blockId)).split('\n').some((piece) => piece.includes(eski));
}

// Artık uygulanmayan düzeltmeler (ör. mevzuat modülü güncellenip metin değiştiyse): sırayla, kendisinden
// önceki düzeltmeler uygulanmış metinde "eski" ifade aranır. Sonunda tam liste geri yüklenir.
function mzInactiveSet(list) {
  const out = new Set();
  if (!MUH || !MUH.setCorrections || !MUH.blockFullText) return out;
  try {
    for (let i = 0; i < list.length; i++) {
      MUH.setCorrections(list.slice(0, i));
      if (!mzApplies(list[i].block, list[i].eski)) out.add(i);
    }
  } finally {
    MUH.setCorrections(list);
  }
  return out;
}

function mzRenderActive(container) {
  if (!container) return;
  const old = container.querySelector('.mz-active');
  if (old) old.remove();
  const list = mzList();
  if (!list.length) return;
  const inactive = mzInactiveSet(list);
  const box = document.createElement('div');
  box.className = 'mz-active';
  const head = document.createElement('div');
  head.textContent = `Aktif düzeltmeler (${list.length - inactive.size}${inactive.size ? `, uygulanmayan ${inactive.size}` : ''}):`;
  box.appendChild(head);
  list.forEach((c, i) => {
    const item = document.createElement('div');
    item.className = 'mz-item';
    const t = document.createElement('div');
    t.textContent = `[${mzBlockTitle(c.block)}] ${c.eski} → ${c.yeni}`;
    if (inactive.has(i)) {
      item.classList.add('mz-stale');
      t.textContent = `⚠ Artık uygulanmıyor (mevzuat metni değişmiş; kaldırabilirsin) — ${t.textContent}`;
    }
    item.appendChild(t);
    const row = document.createElement('div');
    row.className = 'row';
    const rm = document.createElement('button');
    rm.className = 'warn';
    rm.textContent = 'Kaldır';
    rm.onclick = () => {
      mzSave(mzList().filter((x) => !(x.block === c.block && x.eski === c.eski)));
      mzRenderActive(container);
      showToast('Düzeltme kaldırıldı; özgün ifade geri geldi.', 'ok');
    };
    row.appendChild(rm);
    item.appendChild(row);
    box.appendChild(item);
  });
  container.appendChild(box);
}

let mzRunning = false;

const MZ_GAP_MS = 1000;        // bloklar arası bekleme (dakikalık istek kotası)
const MZ_429_WAIT_MS = 15000;  // 429 sonrası tek tekrar öncesi bekleme

async function runMevzuatCheck() {
  const btn = $('mevzuatCheckBtn');
  const out = $('mevzuatResult');
  if (mzRunning || !btn || !out) return;
  if (!MUH || !MUH.BLOCKS || !MUH.blockFullText) return showToast('Mevzuat modülü yüklenemedi.', 'err');
  if (!store.get('gmKey', '')) return showToast('Önce Gemini API anahtarını gir ve kaydet.', 'err');
  // 16 aramalı istek kotayı zorlar: görüşme sırasında canlı cevaplarla yarışmasın
  if (isListening) return showToast('Mevzuat kontrolünü görüşme dışında çalıştır (önce Dinlemeyi durdur).', 'info');
  mzRunning = true;
  btn.disabled = true;
  const ids = MUH.BLOCKS.filter((b) => !b.noCheck).map((b) => b.id); // Excel gibi mevzuat dışı bloklar atlanır
  const suggestions = [];
  const errors = [];
  let checked = 0;
  let stopReason = '';
  mzSuggestions = suggestions;
  const ask = (title, text) => geminiGenerateText({
    timeoutMs: 45000,
    firstTokenMs: 20000,
    raw: true,
    background: true,
    body: {
      tools: [{ google_search: {} }],
      contents: [{ parts: [{ text: mzPrompt(title, text) }] }],
      generationConfig: { maxOutputTokens: 900, temperature: 0 }
    }
  });
  try {
    for (let i = 0; i < ids.length; i++) {
      if (isListening) { stopReason = 'Dinleme başladığı için kontrol durduruldu.'; break; }
      const id = ids[i];
      const title = mzBlockTitle(id);
      mzRender(out, suggestions, `Kontrol ediliyor ${i + 1}/${ids.length}: ${title}...`);
      const text = MUH.blockFullText(id);
      if (!text) continue;
      if (i > 0) await new Promise((r) => setTimeout(r, MZ_GAP_MS));
      try {
        let rawOut;
        try {
          ({ text: rawOut } = await ask(title, text));
        } catch (err) {
          if (!err || err.status !== 429) throw err;
          mzRender(out, suggestions, `Gemini kota sınırı: ${Math.round(MZ_429_WAIT_MS / 1000)} sn bekleniyor (${i + 1}/${ids.length})...`);
          await new Promise((r) => setTimeout(r, MZ_429_WAIT_MS));
          if (isListening) { stopReason = 'Dinleme başladığı için kontrol durduruldu.'; break; }
          try {
            ({ text: rawOut } = await ask(title, text));
          } catch (err2) {
            if (err2 && err2.status === 429) { stopReason = 'Gemini kota sınırına ulaşıldı; birkaç dakika sonra tekrar çalıştır.'; break; }
            throw err2;
          }
        }
        suggestions.push(...mzParse(rawOut, id, text));
        checked++;
      } catch (err) {
        errors.push(`${title}: ${err && err.message ? err.message : err}`);
      }
    }
    const done = stopReason ? `${checked}/${ids.length} blok kontrol edildi` : `${ids.length} blok kontrol edildi`;
    const status = suggestions.length
      ? `${done}: ${suggestions.length} öneri. Kaynağı inceleyip onayla ya da reddet.`
      : `${done}: düzeltme önerisi yok.`;
    mzStatus = (stopReason ? stopReason + '\n' : '') + status + (errors.length ? `\nKontrol edilemeyen: ${errors.join(' | ')}` : '');
    mzRender(out, suggestions, mzStatus);
  } finally {
    mzRunning = false;
    btn.disabled = false;
  }
}

if (_hasDOM) (() => {
  const btn = $('mevzuatCheckBtn');
  if (btn) btn.onclick = () => runMevzuatCheck();
})();

// Ayarlar açılınca: STAR kutusu ve aktif düzeltmeler güncel gösterilir
// Not: STAR kutusu açılışta bir kez doldurulur; burada sıfırlanmaz (diğer ayar alanları gibi
// kaydedilmemiş düzenleme Esc ile kapatıp yeniden açınca korunur).
function onSettingsOpen() {
  if (typeof refreshUpdateStatus === 'function') refreshUpdateStatus();
  const out = $('mevzuatResult');
  if (out && !mzRunning) mzRender(out, mzSuggestions, mzStatus);
}

/* ---------------- 5) Gecikme panosu ---------------- */
// Her canlı cevabın süreleri bellekte tutulur (diske yazılmaz): STT bekleme, ilk kelime, bitiş, model.
const LAT_MAX = 200;
const latencyLog = [];

function recordLatency(e) {
  if (!e || typeof e !== 'object') return;
  latencyLog.push({ ts: Date.now(), ...e });
  if (latencyLog.length > LAT_MAX) latencyLog.splice(0, latencyLog.length - LAT_MAX);
  if (latPanelOpen()) renderLatPanel();
}

function latPct(values, p) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))];
}

function latencyStats(log = latencyLog) {
  const ok = log.filter((x) => !x.failed);
  const pick = (k) => ok.map((x) => x[k]).filter(Number.isFinite);
  const st = (k) => ({ med: latPct(pick(k), 50), p90: latPct(pick(k), 90), n: pick(k).length });
  const models = {};
  ok.forEach((x) => { if (x.model) models[x.model] = (models[x.model] || 0) + 1; });
  const out = {
    n: log.length, ok: ok.length,
    timeouts: log.filter((x) => x.failed === 'timeout').length,
    errors: log.filter((x) => x.failed === 'error').length,
    stt: st('stt'), first: st('first'), total: st('total'),
    fallback: ok.filter((x) => x.fallback).length,
    spec: ok.filter((x) => x.spec).length,
    models
  };
  out.bottleneck = latBottleneck(out);
  return out;
}

// Darboğaz teşhisi: en çok zamanı hangi aşama yiyor
function latBottleneck(s) {
  if (!s.n) return '';
  if ((s.timeouts + s.errors) / s.n >= 0.2) return 'Sık zaman aşımı/hata: internet bağlantısını ve API kotasını kontrol et (Ayarlar → Bağlantıyı Test Et).';
  if (s.ok && s.fallback / s.ok >= 0.3) return 'Birincil model sık düşüyor (kota/429 veya yoğunluk): cevapların çoğu yedek modelden geliyor.';
  const stt = s.stt.med;
  const first = s.first.med;
  if (Number.isFinite(stt) && stt >= 900 && (!Number.isFinite(first) || stt > first)) return 'En çok bekleme konuşma sonunu algılamada (STT): görüşmeci sustuktan sonra tetikleme geç geliyor.';
  if (Number.isFinite(first) && first >= 1500) return 'Model ilk kelimeyi geç veriyor: ağ yavaş veya model yoğun; "Bağlantıyı Test Et" ile ms değerine bak.';
  if (Number.isFinite(s.total.med) && s.total.med >= 7000) return 'İlk kelime hızlı ama cevaplar geç tamamlanıyor (uzun cevap veya yavaş akış).';
  return 'Dengeli: belirgin bir darboğaz yok.';
}

function latCls(ms, good, mid) {
  if (!Number.isFinite(ms)) return '';
  return ms < good ? 'ok' : ms < mid ? 'mid' : 'bad';
}

function latFmt(ms) {
  if (!Number.isFinite(ms)) return '-';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}sn` : `${ms}ms`;
}

function latPanelOpen() {
  const p = $('latPanel');
  return !!p && p.style.display === 'flex';
}

function renderLatPanel() {
  const body = $('latBody');
  if (!body) return;
  // Ölçümün hangi ses ayarıyla alındığı: ayar değiştirilip karşılaştırma yapılabilsin
  const cfgOf = (x) => `${x.sttLang || '?'}|${x.ep || '?'}|${x.terms === false ? 0 : 1}`; // ep: ms (Nova-3) ya da flux-eşik
  const mixed = new Set(latencyLog.filter((x) => !x.failed && x.sttLang).map(cfgOf)).size > 1;
  let cfgLine = '';
  try {
    const c = sttConfigInfo();
    const langName = c.lang === 'tr' ? 'Türkçe' : c.lang === 'en' ? 'İngilizce' : 'çok dilli';
    const who = c.model === 'Flux' ? ' (mülakatçı; aday kanalı Nova-3)' : '';
    cfgLine = `Ses: ${c.model} ${langName}${who} · ${c.turn} · özel terim ${keytermsBroken ? '<span class="bad">KAPALI</span>' : 'açık'}`;
  } catch {}
  const s = latencyStats();
  if (!s.n) {
    body.innerHTML = `${cfgLine}${cfgLine ? '\n' : ''}Henüz ölçüm yok. Canlı cevaplar geldikçe burada STT, ilk kelime ve bitiş süreleri birikir.`;
    return;
  }
  const row = (label, st, good, mid) => `${label.padEnd(12, ' ')} medyan <span class="${latCls(st.med, good, mid)}">${latFmt(st.med)}</span> · p90 <span class="${latCls(st.p90, good, mid)}">${latFmt(st.p90)}</span>`;
  const models = Object.entries(s.models).sort((a, b) => b[1] - a[1]).map(([m, c]) => `${escapeText(m)} ×${c}`).join(', ') || '-';
  const last = latencyLog.slice(-5).reverse().map((x) => {
    const t = new Date(x.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (x.failed) return `${t}  <span class="bad">${x.failed === 'timeout' ? 'zaman aşımı' : 'hata'}</span>`;
    return `${t}  STT ${latFmt(x.stt)} · ilk ${latFmt(x.first)} · bitiş ${latFmt(x.total)}${x.spec ? ' · ön-hazır' : ''}${x.fallback ? ' · yedek' : ''}`;
  }).join('\n');
  body.innerHTML = [
    cfgLine,
    ...(mixed ? ['<span class="mid">Ölçümler farklı ses ayarlarıyla alınmış; karşılaştırma için Sıfırla\'ya basıp yeniden ölç.</span>'] : []),
    `${s.n} cevap · ${s.ok} başarılı${s.timeouts ? ` · ${s.timeouts} zaman aşımı` : ''}${s.errors ? ` · ${s.errors} hata` : ''}`,
    row('STT bekleme', s.stt, 700, 1200),
    row('İlk kelime', s.first, 800, 1500),
    row('Bitiş', s.total, 3500, 6500),
    `Ön-hazır (spekülatif): ${s.spec}/${s.ok} · yedek model: ${s.fallback}/${s.ok}`,
    `Modeller: ${models}`,
    `<b>Teşhis:</b> ${escapeText(s.bottleneck)}`,
    '',
    'Son cevaplar:',
    last
  ].join('\n');
}

function closeLatPanel() {
  const p = $('latPanel');
  if (p) p.style.display = 'none';
}

if (_hasDOM) (() => {
  const st = $('latStatus');
  const panel = $('latPanel');
  if (!st || !panel) return;
  if (!st.textContent.trim()) st.textContent = '⚡ –';
  const toggle = () => {
    if (latPanelOpen()) { closeLatPanel(); return; }
    panel.style.display = 'flex';
    renderLatPanel();
  };
  st.onclick = toggle;
  const closeBtn = $('latCloseBtn');
  if (closeBtn) closeBtn.onclick = closeLatPanel;
  const resetBtn = $('latResetBtn');
  if (resetBtn) resetBtn.onclick = () => { latencyLog.length = 0; renderLatPanel(); showToast('Gecikme ölçümleri sıfırlandı.', 'info'); };
})();

/* ---------------- 6) Sürüm ve otomatik güncelleme ---------------- */
let updState = null;
let updReadyToastShown = false;

function updateStatusText(st) {
  if (!st) return 'Sürüm: -';
  const cur = st.current ? `Sürüm ${st.current}` : 'Sürüm';
  switch (st.status) {
    case 'checking': return `${cur} · güncelleme denetleniyor...`;
    case 'latest': return `${cur} · güncel`;
    case 'downloading': return `${cur} · ${st.version || 'yeni sürüm'} indiriliyor (%${st.percent || 0})`;
    case 'ready': return `${cur} · ${st.version || 'yeni sürüm'} hazır: uygulamayı kapatınca kurulur`;
    case 'error': return `${cur} · güncelleme denetlenemedi: ${st.error || 'bilinmeyen hata'}`;
    case 'idle': return `${cur} · otomatik güncelleme açık`;
    default: return `${cur} · otomatik güncelleme kapalı${st.reason ? ` (${st.reason})` : ''}`;
  }
}

function renderUpdateStatus() {
  const el = $('updateStatus');
  const btn = $('updateInstallBtn');
  if (el) el.textContent = updateStatusText(updState);
  if (btn) btn.style.display = updState && updState.status === 'ready' ? '' : 'none';
}

function onUpdateStatus(st) {
  if (!st || typeof st !== 'object') return;
  updState = st;
  renderUpdateStatus();
  // Görüşme sırasında dikkat dağıtma: bildirim yalnızca dinleme kapalıyken, bir kez
  if (st.status === 'ready' && !updReadyToastShown && !isListening) {
    updReadyToastShown = true;
    showToast(`Yeni sürüm ${st.version || ''} indirildi; uygulamayı kapatınca kurulur (Ayarlar → Şimdi yeniden başlat).`, 'info');
  }
}

async function refreshUpdateStatus() {
  try { onUpdateStatus(await bridge.invoke('update-status')); } catch {}
}

if (_hasDOM) (() => {
  try { bridge.on('update-status', onUpdateStatus); } catch {}
  const btn = $('updateInstallBtn');
  if (btn) {
    btn.onclick = async () => {
      if (isListening) return showToast('Önce Dinlemeyi durdur; güncelleme görüşme sırasında kurulmaz.', 'info');
      if (typeof flushAllPendingSaves === 'function') flushAllPendingSaves();
      btn.disabled = true;
      let ok = false;
      try { ok = await bridge.invoke('update-install'); } catch {}
      if (!ok) { btn.disabled = false; showToast('Güncelleme şu an kurulamadı; uygulamayı kapatınca otomatik kurulur.', 'info'); }
    };
  }
  refreshUpdateStatus();
})();

if (typeof module === 'object' && module.exports) {
  module.exports = {
    trNumWordsToDigits, pickStarStory, summaryTechSection, shortQ, escapeText, provaFormat,
    mzParse, mzPrompt, latPct, latencyStats, latBottleneck, latFmt, updateStatusText
  };
}
