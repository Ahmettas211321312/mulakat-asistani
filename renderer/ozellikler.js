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
  if (!Array.isArray(storiesOverride)) {
    const kendi = pickStarStory(question, getStarStories()); // adayın kendi yazdığı hikâye önceliklidir
    if (kendi) return kendi;
    if (typeof fixedProfileAllowed === 'function' && !fixedProfileAllowed()) return '';
    const K = typeof KONUSMA !== 'undefined' ? KONUSMA : null;
    const o = K && (K.davranissal(question) || K.trDavranissal(question)) ? K.starOrnek(question) : null;
    return o ? (K.davranissal(question) ? o.en : o.tr).replace(/\n/g, ' ') : '';
  }
  const stories = storiesOverride;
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
      showToast('Kutuda hikâye var. Üzerine yazmak için 4 sn içinde tekrar bas.', 'info');
      return false;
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
      return showToast('Taslak hazır. Gözden geçir, rakamları düzelt ve "Kaydet ve Kapat"a bas.', 'ok');
    } catch (err) {
      return showToast('STAR taslağı oluşturulamadı: ' + (err && err.message ? err.message : err), 'err');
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
const TR_UNITS_SUF = {
  bire: 1, biri: 1, birin: 1, birde: 1, birden: 1, ikiye: 2, ikiyi: 2, ikinin: 2, ikide: 2, ikiden: 2,
  'üçe': 3, uce: 3, 'üçü': 3, ucu: 3, 'üçün': 3, ucun: 3, 'üçte': 3, ucte: 3, 'üçten': 3, ucten: 3,
  'dörde': 4, dorde: 4, 'dördü': 4, dordu: 4, 'dördün': 4, dordun: 4, 'dörtte': 4, dortte: 4, 'dörtten': 4, dortten: 4,
  'beşe': 5, bese: 5, 'beşi': 5, besi: 5, 'beşin': 5, besin: 5, 'beşte': 5, beste: 5, 'beşten': 5, besten: 5,
  'altıya': 6, altiya: 6, 'altıyı': 6, altiyi: 6, 'altının': 6, altinin: 6, 'altıda': 6, altida: 6, 'altıdan': 6, altidan: 6,
  yediye: 7, yediyi: 7, yedinin: 7, yedide: 7, yediden: 7, sekize: 8, sekizi: 8, sekizin: 8, sekizde: 8, sekizden: 8,
  dokuza: 9, dokuzu: 9, dokuzun: 9, dokuzda: 9, dokuzdan: 9
};
const TR_TENS_SUF = {
  ona: 10, onu: 10, onun: 10, onda: 10, ondan: 10, yirmiye: 20, yirmiyi: 20, yirminin: 20, yirmide: 20, yirmiden: 20,
  otuza: 30, otuzu: 30, otuzun: 30, otuzda: 30, otuzdan: 30, 'kırka': 40, kirka: 40, 'kırkı': 40, kirki: 40, 'kırkın': 40, kirkin: 40, 'kırkta': 40, kirkta: 40, 'kırktan': 40, kirktan: 40,
  elliye: 50, elliyi: 50, ellinin: 50, ellide: 50, elliden: 50,
  'altmışa': 60, altmisa: 60, 'altmışı': 60, altmisi: 60, 'altmışın': 60, altmisin: 60, 'altmışta': 60, altmista: 60, 'altmıştan': 60, altmistan: 60,
  'yetmişe': 70, yetmise: 70, 'yetmişi': 70, yetmisi: 70, 'yetmişin': 70, yetmisin: 70, 'yetmişte': 70, yetmiste: 70, 'yetmişten': 70, yetmisten: 70,
  seksene: 80, sekseni: 80, seksenin: 80, seksende: 80, seksenden: 80,
  doksana: 90, doksanı: 90, doksani: 90, doksanın: 90, doksanin: 90, doksanda: 90, doksandan: 90
};
const TR_ZERO_SET = new Set(['sıfır', 'sifir', 'sıfıra', 'sifira', 'sıfırı', 'sifiri', 'sıfırın', 'sifirin']);

function trNumWordsToDigits(text) {
  const toks = String(text || '').toLocaleLowerCase('tr-TR').split(/(\s+|[.,;:!?()"'’\-])/).filter((t) => t !== '');
  const wordIdx = [];
  toks.forEach((t, i) => { if (!/^(\s+|[.,;:!?()"'’\-])$/.test(t)) wordIdx.push(i); });
  const w = wordIdx.map((i) => toks[i]);
  const U = (x) => (x in TR_UNITS ? TR_UNITS[x] : 0);
  const USuf = (x) => (x in TR_UNITS_SUF ? TR_UNITS_SUF[x] : 0);
  const T = (x) => (x in TR_TENS ? TR_TENS[x] : 0);
  const TSuf = (x) => (x in TR_TENS_SUF ? TR_TENS_SUF[x] : 0);
  const Z = (x) => x === 'sıfır' || x === 'sifir';
  const ZAny = (x) => TR_ZERO_SET.has(x);
  const Y = (x) => x === 'yüz' || x === 'yuz';
  const repl = new Map(); // ilk kelime token indeksi → { end: son token indeksi, val }
  for (let p = 0; p < w.length;) {
    let q = p;
    let val = 0;
    let done = false;
    // Tek tek rakam okuma: "altı sıfır bir" → 601, "bir sıfır iki" → 102, "dört sıfır sıfır" → 400
    if (U(w[q]) && Z(w[q + 1]) && (U(w[q + 2]) || USuf(w[q + 2]) || ZAny(w[q + 2]))) {
      const lastDigit = U(w[q + 2]) || USuf(w[q + 2]) || 0;
      val = U(w[q]) * 100 + lastDigit;
      q += 3;
      done = true;
    } else {
      if (U(w[q]) > 1 && Y(w[q + 1])) { val = U(w[q]) * 100; q += 2; }      // "altı yüz" (Türkçede "bir yüz" denmez)
      else if (Y(w[q])) { val = 100; q += 1; }                                 // "yüz"
      else if (U(w[q]) && T(w[q + 1])) { val = U(w[q]) * 100; q += 1; }      // "üç altmış" (kısaltma)
      else if (U(w[q]) && TSuf(w[q + 1])) { val = U(w[q]) * 100 + TSuf(w[q + 1]); q += 2; done = true; } // "üç altmışa"
      if (!done) {
        if (T(w[q])) { val += T(w[q]); q += 1; }
        else if (val && TSuf(w[q])) { val += TSuf(w[q]); q += 1; done = true; }
      }
      if (!done) {
        if (U(w[q]) && (val && U(w[q]) === 1 || (!Y(w[q + 1]) && !T(w[q + 1]) && !Z(w[q + 1])))) { val += U(w[q]); q += 1; }
        else if (val && USuf(w[q])) { val += USuf(w[q]); q += 1; }
      }
    }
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
    const targetText = useSpoken ? trNumWordsToDigits(spoken) : x.a;
    const miss = M.missingCodes(targetText, x.mevzuat);
    if (miss.length) {
      const label = (grp) => (M.codeGroupLabel ? M.codeGroupLabel(grp) : String(grp).split('|').join('/'));
      const codes = miss.map((m) => m.missing.map(label).join(', ')).join('; ');
      lines.push(useSpoken ? `• ${shortQ(x.q)} → söylemediğin kod: ${codes}` : `• ${shortQ(x.q)} → önerilen cevapta eksik kod: ${codes}`);
    }
    const forb = M.findForbidden ? M.findForbidden(useSpoken ? spoken : x.a, x.mevzuat) : [];
    if (forb.length) {
      lines.push(`• ${shortQ(x.q)} → ⚠ mevzuat uyarısı (${useSpoken ? 'söylediğin' : 'önerilen'}): ${forb.map((f) => f.label).join('; ')}`);
    }
  }
  const scope = spokenCount ? `; ${spokenCount} tanesinde senin söylediğin cevap kontrol edildi` : '';
  const none = spokenCount ? '• Söylediğin ve önerilen cevaplarda eksik zorunlu kod veya mevzuat hatası yok.' : '• Önerilen cevaplarda eksik zorunlu kod veya mevzuat hatası yok.';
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
    return true;
  } catch (err) {
    setAnswerText(ansEl, 'Hata: ' + (err && err.message ? err.message : err));
    return false;
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---------------- 1) Prova modu ---------------- */
const KAL = (typeof window !== 'undefined' && window.KALITE) || (typeof require === 'function' ? require('./kalite.js') : null);
const _HAZIR = (typeof window !== 'undefined' && window.HAZIR) || (typeof require === 'function' ? require('./hazir.js') : null);
// Hypers (ajans) provası: yalnız Prova modunda sorulur. Canlı havuzda (pool.js) ve HAZIR eşleşmesinde yer almaz.
const PROVA_HYPERS = [
  { id: 'hypers:tevkifat', konu: 'Ajans (Hypers)', q: 'Reklam hizmeti faturasında KDV tevkifatını nasıl uygular ve kaydedersiniz?',
    cevap: 'Ticari reklam hizmetinde KDV\'nin onda üçü tevkifata tabidir. Yüz bin liralık hizmette yirmi bin lira KDV hesaplanır, altı bin lirasını alıcı keser ve bana yüz on dört bin lira öder. Satışta 120 hesabı yüz on dört bin borçlandırır, 600 hesaba yüz bin, 391 hesaba on dört bin alacak yazarım. Alışta kestiğim altı bini 360 hesapta izleyip KDV-2 beyannamesiyle öderim. Tutar KDV dahil fatura düzenleme sınırını aşmıyorsa tevkifat uygulamam.',
    must: { '3/10 oranı': /3\/10|onda üç|10.da 3/i, '391': /391/, '360 / KDV-2': /360|kdv-?2|2 no/i, 'alt sınır': /sınır/i, '120 / 600': /120|600/ } },
  { id: 'hypers:influencer', konu: 'Ajans (Hypers)', q: 'Influencer ve içerik üreticisi ödemelerini nasıl belgeler ve vergilendirirsiniz?',
    cevap: 'Önce içerik üreticisinin statüsüne bakarım. Şirketi ya da şahıs firması varsa yüzde yirmi KDV\'li fatura keser, reklam hizmeti olduğu için onda üç KDV tevkifatı uygularım. Mükerrer 20/B istisna belgesi varsa ödemeyi mutlaka istisna kapsamındaki banka hesabına yaparım; yüzde on beş stopajı banka keser, ben ayrıca kesinti yapmam, sözleşme ile dekontu saklarım. Mükellefiyeti ve belgesi yoksa gider pusulası düzenler, stopajı muhtasar beyannameyle öderim. Statüyü cari kartı açarken netleştiririm.',
    must: { 'faturalıda tevkifat': /tevkifat/i, '20/B istisna belgesi': /20\/?b|istisna belge/i, 'banka %15 keser': /banka[\s\S]{0,90}(15|on beş)|(15|on beş)[\s\S]{0,90}banka/i, 'gider pusulası': /gider pusula/i, 'muhtasar': /muhtasar|muhsgk/i } },
  { id: 'hypers:yurtdisi', konu: 'Ajans (Hypers)', q: 'Meta, Google veya TikTok gibi yurt dışı platformlardan gelen reklam faturasını nasıl kaydedersiniz?',
    cevap: 'Önce faturayı kimin kestiğine bakarım. Türkiye\'deki şirketi KDV\'li e-fatura kesiyorsa normal alış faturası gibi işlerim. Fatura yurt dışından geliyorsa tutarı TCMB döviz alış kuruyla liraya çevirip 740 hesaba gider yazarım. KDV\'yi sorumlu sıfatıyla hesaplar, 360 hesaba alır, KDV-2 beyannamesiyle öder ve aynı dönemde 191 hesapta indiririm. Dar mükellefe internet reklamı ödemesinde yüzde on beş stopaj yönünü de kontrol edip muhtasarla beyan ederim.',
    must: { 'sorumlu sıfatıyla KDV': /sorumlu sıfat/i, 'KDV-2': /kdv-?2|2 no/i, '191 indirim': /191|indir/i, 'kur': /kur/i, 'stopaj kontrolü': /stopaj/i } },
  { id: 'hypers:yansitma', konu: 'Ajans (Hypers)', q: 'Müşteri adına yaptığınız harcamayı nasıl faturalarsınız, yansıtma faturası nedir?',
    cevap: 'Yansıtma faturası, müşteri adına yaptığım harcamayı kâr eklemeden aynen müşteriye faturalamaktır. Medya bedeli, prodüksiyon ya da seyahat gideri tipik örnektir. Tedarikçi faturasını 740 hesaba proje koduyla alır, müşteriye aynı tutarı asıl hizmetin KDV oranı ve tevkifat durumuyla yansıtırım. Hizmet bedelimle karıştırmam; gelir hesabında ayrı alt hesapta izlerim ki proje kârlılığı şişmesin. Yansıtmadan önce müşteri onayının ve sipariş numarasının olduğunu kontrol ederim.',
    must: { 'kâr eklemeden aynen': /aynen|k[âa]r ekleme/i, 'KDV oranı': /kdv/i, 'ayrı izleme': /ayrı/i, 'proje kodu': /proje/i, 'müşteri onayı': /onay|sipariş/i } },
  { id: 'hypers:proje', konu: 'Ajans (Hypers)', q: 'Proje bazlı kârlılığı nasıl takip edersiniz?',
    cevap: 'Her projeye ayrı bir iş kodu açarım ve geliri de doğrudan giderleri de bu koda işlerim. Proje kârını, müşteriye faturalanan tutardan prodüksiyon, içerik üreticisi, medya ve seyahat maliyetlerini düşerek bulurum. Faturası henüz gelmemiş maliyetler için ay sonunda 381 hesapta tahakkuk ayırırım; yoksa kâr olduğundan yüksek görünür. Bütçeyle gerçekleşeni karşılaştırır, sapmayı hesap yöneticisine sorarım. Raporu pivot tabloyla müşteri, proje ve ay kırılımında hazırlarım.',
    must: { 'iş / proje kodu': /kod|masraf merkez/i, 'doğrudan maliyet': /maliyet|gider/i, 'tahakkuk': /tahakkuk|381/i, 'bütçe-gerçekleşen': /bütçe/i, 'rapor': /pivot|rapor/i } },
  { id: 'hypers:ajans_farki', konu: 'Ajans (Hypers)', q: 'Ajans muhasebesinin diğer sektörlerden farkı nedir?',
    cevap: 'Ajansta stok yoktur, iş proje bazlıdır ve kârlılık müşteri ile proje kırılımında izlenir. Çok sayıda serbest çalışan, içerik üreticisi ve prodüksiyon tedarikçisi olduğu için serbest meslek makbuzu, gider pusulası ve stopaj takibi yoğundur. Reklam hizmetinde onda üç KDV tevkifatı hem alışta hem satışta karşıma çıkar. Müşteriler uzun vadede öder, tedarikçiler kısa vade ister; bu yüzden nakit akışı kritiktir. Dönemsellik de önemlidir, kampanya hangi ayda yayınlandıysa gelir o aya yazılır.',
    must: { 'proje bazlı': /proje/i, 'stopaj': /stopaj/i, 'tevkifat': /tevkifat/i, 'nakit akışı / vade': /nakit|vade/i, 'dönemsellik': /dönemsel|o aya/i } },
  { id: 'hypers:nakit', konu: 'Ajans (Hypers)', q: 'Nakit akışını nasıl takip eder ve raporlarsınız?',
    cevap: 'Haftalık bir nakit akış tablosu tutarım. Açılış banka bakiyesinden başlar, cari yaşlandırmadan beklenen tahsilatları ve vadesi gelen ödemeleri haftalara yerleştiririm. Maaş, SGK, muhtasar ve KDV gibi tarihi belli zorunlu ödemeleri önce koyarım. Açık görünen haftayı önceden yöneticime bildirir, tahsilatı öne çekmeyi ya da tedarikçi vadesini kaydırmayı öneririm. Her hafta gerçekleşen banka hareketleriyle tabloyu günceller, sapmaları nedenleriyle birlikte yöneticime raporlarım. Böylece ödeme günü sürprizle karşılaşmayız.',
    must: { 'haftalık tablo': /hafta/i, 'açılış bakiyesi': /bakiye/i, 'tahsilat': /tahsilat/i, 'zorunlu ödemeler': /maaş|sgk|vergi|kdv/i, 'gerçekleşen / sapma': /gerçekleş|sapma/i } },
  { id: 'hypers:tahsilat', konu: 'Ajans (Hypers)', q: 'Vadesi geçen müşteri alacaklarını nasıl takip edersiniz?',
    cevap: 'Her hafta 120 hesaptan cari yaşlandırma raporu çıkarırım ve vadesi geçenleri gün aralığına göre gruplarım. Önce faturanın müşteride kayıtlı ve onaylı olup olmadığını sorarım; gecikmelerin çoğu eksik sipariş numarası ya da onaydan kaynaklanır. Müşterinin muhasebesinden yazılı ödeme tarihi alır, mutabakat yaparım. Sonucu hesap yöneticisi ve yöneticimle paylaşırım. Uzayan gecikmede konuyu yönetime taşırım; ihtar ve hukuki süreç kararı yönetimindir, o aşamada alacağı 128 hesaba alırız.',
    must: { 'yaşlandırma': /yaşlandırma/i, 'fatura onayı / sipariş no': /onay|sipariş/i, 'ödeme tarihi teyidi': /ödeme tarih/i, 'mutabakat': /mutabakat/i, 'yönetime taşıma': /yönetim|yönetici/i } },
  { id: 'hypers:smm', konu: 'Ajans (Hypers)', q: 'Serbest meslek makbuzunu nasıl hesaplar ve kaydedersiniz?',
    cevap: 'Brüt tutar üzerinden yüzde yirmi gelir vergisi stopajı keser, yüzde yirmi KDV eklerim. Brüt on bin liralık makbuzda stopaj iki bin, KDV iki bin lira olur ve serbest çalışana net on bin lira öderim. Gideri proje işiyse 740, genel işse 770 hesaba, KDV\'yi 191 hesaba borç yazarım; stopajı 360 hesaba alıp muhtasar beyannameyle ayın yirmi altısına kadar öderim. Besteci gibi telif kazançlarında stopaj yüzde on yedidir.',
    must: { 'stopaj': /stopaj/i, 'KDV': /kdv/i, '360': /360/, 'muhtasar': /muhtasar|muhsgk/i, 'brüt / net': /brüt|net/i } },
  { id: 'hypers:donemsellik', konu: 'Ajans (Hypers)', q: 'Aralıkta faturalanan ama Ocakta gerçekleşecek kampanyayı nasıl kaydedersiniz?',
    cevap: 'Dönemsellik gereği geliri hizmetin verildiği döneme yazarım. Aralıkta kesilen faturanın KDV\'sini aralıkta 391 hesapta beyan ederim, ama hasılatı 600 yerine 380 hesapta bekletirim. Kampanya Ocakta yayınlanınca 380 hesaptan 600 hesaba aktarırım. Gider tarafında da aynı mantık geçerlidir; peşin ödenen gelecek ay giderini 180 hesaba alırım. Hizmeti verdiğim halde faturayı kesemediysem 181 hesapta gelir tahakkuku yaparım. Böylece yıl sonu kârı doğru döneme düşer.',
    must: { 'dönemsellik': /dönemsel|verildiği dönem/i, '380': /380/, '600': /600/, '180': /180/, 'tahakkuk': /181|381|tahakkuk/i } },
  { id: 'hypers:mikro', konu: 'Ajans (Hypers)', allowErp: true, q: 'Mikro kullandınız mı, yeni bir muhasebe programına nasıl uyum sağlarsınız?',
    cevap: 'Mikro\'yu bugüne kadar kullanmadım; SAP, Logo Tiger, Orka ve Luca kullandım. Dört programda da mantık aynıydı: önce cari, hizmet ve banka kartları tanımlanır, sonra fatura ve banka hareketleri girilir, bunlar muhasebe fişine dönüşüp muavin ve mizana yansır. Yeni programda ilk gün hesap planını ve entegrasyon kodlarını incelerim. Birkaç örnek faturayı girip mizandan doğru hesaba düştüğünü kontrol ederim. Bu yöntemle bir hafta içinde günlük işleri kendi başıma yürütürüm.',
    must: { 'dürüst cevap': /kullanmadım|kullandım/i, 'bildiğin programlar': /sap|logo|luca|orka/i, 'kart mantığı': /kart/i, 'fiş / mizan': /fiş|mizan/i, 'uyum süresi': /hafta|gün/i } },
  { id: 'hypers:komisyon', konu: 'Ajans (Hypers)', q: 'Yetenek yönetiminde ajans komisyonunu ve sanatçı adına tahsilatı nasıl kaydedersiniz?',
    cevap: 'Önce sözleşmeye bakarım, çünkü kayıt modele göre değişir. Ajans yalnızca aracıysa gelirim komisyon tutarıdır; komisyon için KDV\'li fatura keser, 600 hesaba yazarım. Yetenek adına tahsil ettiğim tutar gelir değildir, yeteneğe borcumdur ve ayrı bir borç hesabında izlerim. Faturayı markaya ajans kesiyorsa tamamı hasılattır, yeteneğe ödediğim tutar da 740 hesapta maliyettir. Hangi modelin uygulandığını ilk hafta öğrenir, cari kartları ona göre açarım.',
    must: { 'sözleşme': /sözleşme/i, 'komisyon geliri': /komisyon/i, 'yeteneğe borç': /bor[cç]|emanet/i, 'brüt model': /hasılat|maliyet/i, 'KDV': /kdv/i } }
];
// Hypers soru bankasının kalanı (soru-bankasi.json): yalnız Prova modunda sorulur; canlı havuzda (pool.js) yer almaz.
const PROVA_HYPERS_BANKA = [
  { id: 'hypers:thp', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Tekdüzen hesap planını anlatır mısın? Hesap sınıfları nelerdir?',
    cevap: '7 ana sınıf var: 1 Dönen varlıklar, 2 Duran varlıklar, 3 Kısa vadeli yabancı kaynaklar, 4 Uzun vadeli yabancı kaynaklar, 5 Özkaynaklar, 6 Gelir tablosu hesapları, 7 Maliyet hesapları. 1-2 aktif, 3-4-5 pasif; 6 ve 7 dönem sonunda kapanır.',
    must: { 'dönen/duran varlık': /dönen|duran/i, 'yabancı kaynak / özkaynak': /kaynak|özkaynak/i, 'gelir tablosu hesapları': /gelir tablosu/i, 'maliyet hesapları': /maliyet|7\/?a|740/i } },
  { id: 'hypers:satis_kaydi', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Müşteriye kesilen hizmet (satış) faturasının muhasebe kaydı nasıl yapılır?',
    cevap: '120 Alıcılar borç; 600 Yurt İçi Satışlar ve 391 Hesaplanan KDV alacak. Örnek: 100.000 TL + %20 KDV reklam hizmeti (tevkifatsız). Tahsil edilince: 102 Bankalar borç / 120 Alıcılar alacak.',
    must: { '120': /120/i, '600': /600/i, '391': /391/i } },
  { id: 'hypers:alis_kaydi', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Tedarikçiden gelen gider / alış faturası nasıl kaydedilir?',
    cevap: 'İlgili gider hesabı (740/760/770) ve 191 İndirilecek KDV borç; 320 Satıcılar alacak. Projeye/müşteri işine doğrudan bağlı gider (prodüksiyon, influencer, medya) → 740. Ofis kirası, genel giderler → 770. Satış-pazarlama → 760. Ödenince: 320 borç / 102 alacak.',
    must: { 'gider hesabı': /740|760|770/i, '191': /191/i, '320': /320/i } },
  { id: 'hypers:borc_alacak', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Borç ve alacak mantığı nedir? 120 ile 320 arasındaki fark?',
    cevap: 'Aktif hesaplar borçtan artar alacaktan azalır; pasif hesaplar tam tersi. 120 müşteriden alacağımız (aktif), 320 tedarikçiye borcumuz (pasif). Gider hesapları borç, gelir hesapları alacak çalışır. 120 normalde borç bakiye verir; alacak bakiye veriyorsa alınan avans olabilir (340\'a alınmalı).',
    must: { 'aktif borçtan artar': /aktif/i, 'pasif': /pasif/i, '120': /120/i, '320': /320/i } },
  { id: 'hypers:avans', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Avans hesapları nelerdir? İş avansı ile personel avansı farkı?',
    cevap: '195 İş Avansları şirket adına harcama için verilir ve masraf belgesiyle kapanır; 196 Personel Avansları maaştan mahsup edilir. 159 tedarikçiye verilen, 340 müşteriden alınan avanstır. İş avansı kapatma: gider (740/770) + 191 borç / 195 alacak; artan para kasaya/bankaya iade.',
    must: { '195': /195/i, '196': /196/i, '159 / 340': /159|340/i, 'masraf belgesiyle kapanır': /belge|kapan/i } },
  { id: 'hypers:amortisman', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Amortisman nedir? Demirbaş alımı nasıl kaydedilir, doğrudan gider yazma sınırı nedir?',
    cevap: 'Duran varlığın maliyetinin faydalı ömrüne yayılarak gider yazılmasıdır. 2026 için 12.000 TL\'yi (KDV hariç) aşmayan demirbaş doğrudan gider yazılabilir; üstü 255\'e alınıp amortismana tabi tutulur. Alım: 255 Demirbaşlar + 191 borç / 320 alacak. Ayırma: 770 (veya 740) borç / 257 Birikmiş Amortismanlar alacak.',
    must: { 'faydalı ömür': /faydalı ömr|faydalı ömü/i, 'doğrudan gider sınırı': /12\.?000|on iki bin|sınır/i, '255': /255/i, '257': /257|birikmiş/i } },
  { id: 'hypers:supheli', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Şüpheli alacak nedir, karşılık nasıl ayrılır?',
    cevap: 'Dava veya icra aşamasındaki tahsili şüpheli hale gelmiş alacaktır. 120\'den 128\'e alınır ve 654 / 129 ile karşılık ayrılır. Şart (VUK 323): ticari kazançla ilgili olmalı, dava/icra safhasında olmalı, teminatsız kısım için ayrılır. KDV kısmı için de karşılık ayrılabiliyor.',
    must: { 'dava / icra': /dava|icra/i, '128': /128/i, '129 / 654': /129|654|karşılık/i } },
  { id: 'hypers:kdv_mahsup', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'KDV mahsup kaydı nasıl yapılır? Devreden KDV nedir?',
    cevap: 'Ay sonunda 391 borç, 191 alacak çalıştırılır. Hesaplanan büyükse fark 360 Ödenecek Vergi\'ye, indirilecek büyükse 190 Devreden KDV\'ye alınır. Varsa önceki aydan 190 Devreden KDV de mahsuba katılır. Kayıt sonrası 191 ve 391 sıfır bakiye vermeli; beyanname ile mizan tutmalı.',
    must: { '391': /391/i, '191': /191/i, '360': /360|ödenecek/i, '190': /190|devreden/i } },
  { id: 'hypers:mizan', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Mizan nedir, mizanda neleri kontrol edersin?',
    cevap: 'Hesapların borç-alacak toplamlarını ve bakiyelerini gösteren kontrol tablosudur. Borç=alacak eşitliğine ve ters bakiye veren hesaplara bakarım. Kasa (100) alacak bakiye veremez; 102 eksi ise KMH/kredi kontrolü. 120 alacak, 320 borç bakiye → avans mı hata mı? 191/391 ay sonunda kapanmış mı, 360 beyannameyle tutuyor mu.',
    must: { 'borç = alacak': /borç[\s\S]{0,30}alacak|eşit/i, 'ters bakiye': /ters bakiye/i, 'bakiye kontrolü': /bakiye/i } },
  { id: 'hypers:bilanco_gelir', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Bilanço ile gelir tablosu arasındaki fark nedir?',
    cevap: 'Bilanço belli bir tarihteki varlık ve kaynakları (anlık fotoğraf), gelir tablosu bir dönemdeki gelir-gider ve kâr/zararı gösterir. Bilanço: Aktif = Pasif (varlıklar = borçlar + özkaynak). Gelir tablosu: Net satışlar − satılan hizmet maliyeti = brüt kâr; − faaliyet giderleri = faaliyet kârı; ± diğer/finansman = dönem kârı.',
    must: { 'belli bir tarih': /tarih|an/i, 'dönem': /dönem/i, 'varlık ve kaynak': /varlık/i, 'kâr/zarar': /k[âa]r/i } },
  { id: 'hypers:ay_sonu', konu: 'Hypers: Temel muhasebe', kisa: true, q: 'Ay sonu kapanışında hangi işlemleri yaparsın?',
    cevap: 'Tüm fatura ve banka kayıtlarını tamamlar, mutabakatları yapar, KDV mahsubunu ve tahakkukları işler, mizanı kontrol ederim. 1) Gelen/giden e-fatura, e-arşiv, e-SMM portalıyla kayıtların karşılaştırılması. 2) Banka ve kredi kartı ekstre mutabakatı. 3) Masraf formları ve iş avanslarının kapatılması.',
    must: { 'fatura / banka kayıtları': /fatura|banka/i, 'mutabakat': /mutabakat/i, 'KDV mahsubu': /kdv/i, 'tahakkuk': /tahakkuk/i, 'mizan': /mizan/i } },
  { id: 'hypers:kdv_oran', konu: 'Hypers: KDV ve tevkifat', kisa: true, q: 'KDV oranları nelerdir? Ajans hizmetinde hangi oran uygulanır?',
    cevap: 'Genel oran %20; indirimli oranlar %10 ve %1. Reklam, prodüksiyon, danışmanlık gibi ajans hizmetleri %20\'dir. KDV dahilden hariç bulma: tutar / 1,20. Konser/etkinlik bileti ve eğitim hizmetlerinde indirimli oran olabilir; listeye bakarak teyit ederim.',
    must: { '%20': /20|yirmi/i, '%10': /10|on/i, '%1': /1|bir/i, 'reklam %20': /reklam|ajans/i } },
  { id: 'hypers:kdv1_kdv2', konu: 'Hypers: KDV ve tevkifat', kisa: true, q: '1 No\'lu ve 2 No\'lu KDV beyannamesi farkı nedir?',
    cevap: '1 No\'lu beyannamede kendi satış ve alışlarımın KDV\'sini beyan ederim; ayın 28\'ine kadar verilir ve ödenir. 2 No\'lu ise sorumlu sıfatıyla kestiğim KDV içindir, tevkifat ve yurt dışından alınan hizmetleri kapsar; ayın 25\'ine kadar verilir ve ödenir. 2 No\'lu KDV\'yi ödemeden 1 No\'luda indiremem, bu yüzden önce onu öderim.',
    must: { 'sorumlu sıfatıyla': /sorumlu sıfat/i, '25\'i': /25|yirmi ?beş/i, '28\'i': /28|yirmi ?sekiz/i, 'ödenmeden indirim yok': /öden[\s\S]{0,60}indir|indir[\s\S]{0,60}öden/i } },
  { id: 'hypers:internet_stopaj', konu: 'Hypers: KDV ve tevkifat', kisa: true, q: 'İnternet reklamlarında stopaj (gelir/kurumlar vergisi kesintisi) nedir?',
    cevap: 'İnternet ortamında reklam hizmeti verenlere veya aracılık edenlere yapılan ödemelerden stopaj yapılır: gerçek kişilere ve dar mükellef kurumlara %15, tam mükellef kurumlara %0. Kesinti muhtasar beyanname ile beyan edilir. Ödeme mük. 20/B istisnası kapsamındaki influencer\'ın banka hesabına yapılıyorsa ödeyen ayrıca stopaj yapmaz; stopajı banka keser.',
    must: { '%15': /15|on ?beş/i, 'dar mükellef': /dar mükellef/i, 'tam mükellef %0': /tam mükellef|sıfır|%\s?0/i, 'muhtasar': /muhtasar/i } },
  { id: 'hypers:dhv', konu: 'Hypers: KDV ve tevkifat', kisa: true, q: 'Dijital hizmet vergisi nedir, oranı kaç?',
    cevap: 'Dijital reklam, içerik satışı ve platform hizmetlerinden elde edilen hasılat üzerinden alınan vergidir. Oran 2026\'da %5, 1 Ocak 2027\'den itibaren %2,5. Mükellefi büyük dijital hizmet sağlayıcılardır (Google, Meta, TikTok gibi); ajans genelde mükellef değildir. Platform faturalarında maliyete yansıdığı görülebilir.',
    must: { 'hasılat üzerinden': /hasılat/i, '2026 %5': /5|beş/i, '2027 %2,5': /2,5|iki buçuk/i, 'platform mükellef': /platform|sağlayıcı/i } },
  { id: 'hypers:tevkifatsiz_fatura', konu: 'Hypers: KDV ve tevkifat', kisa: true, q: 'Tedarikçi tevkifatlı kesmesi gereken faturayı tevkifatsız keserse ne yaparsın?',
    cevap: 'Faturayı işleme almadan tedarikçiye bildirir, iptal edip tevkifatlı yeniden düzenlemesini isterim; çünkü tevkifattan alıcı olarak biz sorumluyuz. Ticari senaryo e-faturada 8 gün içinde sistemden reddedilir. Temel senaryoda/e-arşivde GİB portalından iptal-itiraz talebi veya iade faturası yolu kullanılır. Ödeme, düzeltme gelmeden tam tutar üzerinden yapılmaz.',
    must: { 'işleme almam': /işleme alma|kaydetme/i, 'iptal / yeniden düzenleme': /iptal|yeniden/i, 'alıcı sorumlu': /sorumlu/i, '8 gün': /8|sekiz/i } },
  { id: 'hypers:kira_stopaj', konu: 'Hypers: Stopaj ve beyannameler', kisa: true, q: 'Kira stopajı nedir? Ofis/stüdyo kirası nasıl kaydedilir?',
    cevap: 'İşyeri mal sahibi gerçek kişiyse brüt kira üzerinden %20 stopaj kesilir, muhtasarla ödenir; mal sahibine net tutar ödenir. Brüt 100.000 → stopaj 20.000 → net ödeme 80.000. Net üzerinden anlaşıldıysa brüt = net / 0,80. Mal sahibi şirketse stopaj yok, KDV\'li fatura keser.',
    must: { '%20': /20|yirmi/i, 'gerçek kişi': /gerçek kişi/i, 'muhtasar': /muhtasar/i, 'net ödeme': /net/i } },
  { id: 'hypers:beyan_takvim', konu: 'Hypers: Stopaj ve beyannameler', kisa: true, q: 'Hangi beyannameler var, ne zaman verilir?',
    cevap: 'Sorumlu sıfatıyla KDV (2 No\'lu) ayın 25\'i, Muhtasar ve Prim Hizmet 26\'sı, KDV (1 No\'lu) 28\'i; geçici vergi üçer aylık dört dönem, kurumlar vergisi nisan sonu. 2 No\'lu KDV (tevkifat, yurt dışı hizmet): takip eden ayın 25\'i (beyan ve ödeme).',
    must: { 'KDV-2 25': /25|yirmi ?beş/i, 'muhtasar 26': /26|yirmi ?altı/i, 'KDV-1 28': /28|yirmi ?sekiz/i, 'geçici vergi': /geçici vergi/i, 'kurumlar nisan': /nisan/i } },
  { id: 'hypers:babs', konu: 'Hypers: Stopaj ve beyannameler', kisa: true, q: 'Ba-Bs formları hâlâ veriliyor mu?',
    cevap: 'Hayır, Ba-Bs bildirimleri Eylül 2024\'te tamamen kaldırıldı ve artık verilmiyor. Eskiden beş bin lira ve üzeri alım ve satışlar aylık bildirilirdi. Form kalktı ama ihtiyaç kalkmadı; ay ve yıl sonunda müşteri ve tedarikçilerle cari bakiye mutabakatı yapmaya devam ederim.',
    must: { 'kaldırıldı': /kaldırıl|verilmiyor/i, '2024': /2024/i, 'mutabakat sürer': /mutabakat/i } },
  { id: 'hypers:kkeg', konu: 'Hypers: Stopaj ve beyannameler', kisa: true, q: 'Kanunen kabul edilmeyen gider (KKEG) nedir? Örnek verir misin?',
    cevap: 'Ticari kârdan düşülmüş olsa da vergi matrahından indirilemeyen giderlerdir; beyannamede matraha eklenir. Örnek: belgesiz giderler, vergi ve trafik cezaları, gecikme zamları, MTV, işle ilgisi olmayan harcamalar. Binek oto giderlerinin %30\'u KKEG\'dir (%70\'i indirilebilir); kiralama ve amortismanda tutar sınırları vardır.',
    must: { 'matraha eklenir': /matrah/i, 'belgesiz gider': /belgesiz/i, 'ceza': /ceza/i, 'binek %30': /binek|30|70/i } },
  { id: 'hypers:damga', konu: 'Hypers: Stopaj ve beyannameler', kisa: true, q: 'Damga vergisi nedir? Sözleşmelerde nasıl uygulanır?',
    cevap: 'Kâğıtlar üzerinden alınan vergidir. Belli parayı ihtiva eden sözleşmelerde binde 9,48, kira sözleşmelerinde binde 1,89 uygulanır. Ajans-marka, ajans-influencer sözleşmeleri kapsamdadır; her nüsha ayrı vergiye tabidir. Sürekli mükellefiyette takip eden ayın 26\'sına kadar beyan edilir.',
    must: { 'sözleşme': /sözleşme/i, 'binde 9,48': /9,48/i, 'kira binde 1,89': /1,89|kira/i } },
  { id: 'hypers:efatura_earsiv', konu: 'Hypers: Fatura ve e-belge', kisa: true, q: 'e-Fatura ile e-Arşiv fatura arasındaki fark nedir?',
    cevap: 'Alıcı e-fatura mükellefiyse e-fatura, değilse (veya nihai tüketiciyse) e-arşiv fatura kesilir. e-Fatura GİB sistemi üzerinden alıcıya iletilir; e-arşiv elektronik düzenlenip alıcıya e-posta/çıktı olarak verilir. Fatura kesmeden önce alıcının VKN\'si ile mükellefiyet sorgulanır. 2026 itibarıyla e-fatura mükellefi olmayana kesilen faturalar tutar sınırı olmadan e-arşiv olarak düzenlenir.',
    must: { 'mükellefse e-fatura': /mükellef/i, 'değilse e-arşiv': /e-?arşiv/i, 'VKN sorgusu': /vkn|sorgu/i } },
  { id: 'hypers:temel_ticari', konu: 'Hypers: Fatura ve e-belge', kisa: true, q: 'Temel fatura ile ticari fatura senaryosu farkı nedir? Faturaya nasıl itiraz edilir?',
    cevap: 'Ticari faturada alıcı sistem üzerinden 8 gün içinde kabul veya ret verebilir; temel faturada sistemden ret yoktur. Temel faturaya itiraz: GİB portalından iptal/itiraz talebi, KEP, noter veya iade faturasıyla. 8 gün içinde itiraz edilmeyen fatura içeriği kabul edilmiş sayılır (TTK 21).',
    must: { 'ticari: kabul/ret': /ret|red|kabul/i, '8 gün': /8|sekiz/i, 'temelde sistemden ret yok': /temel/i, 'iptal/itiraz yolu': /iptal|itiraz|iade/i } },
  { id: 'hypers:fatura_sure', konu: 'Hypers: Fatura ve e-belge', kisa: true, q: 'Fatura ne zaman kesilmelidir? Faturada neler bulunmalı?',
    cevap: 'Hizmetin tamamlanmasından itibaren 7 gün içinde kesilir. Zorunlu bilgiler: tarih ve numara, satıcı ve alıcının unvanı, adresi, vergi dairesi ve VKN/TCKN\'si, hizmetin cinsi, miktarı, fiyatı, tutarı, KDV. Tevkifatlı faturada tevkifat oranı, tutarı ve ödenecek tutar ayrıca gösterilir. Ajansta: müşteri PO/sipariş numarası, proje adı, dönem bilgisi eklenir; yoksa müşteri faturayı reddeder.',
    must: { '7 gün': /7|yedi/i, 'VKN / unvan': /vkn|unvan/i, 'KDV / tutar': /kdv|tutar/i, 'tevkifat gösterimi': /tevkifat|sipariş/i } },
  { id: 'hypers:hatali_fatura', konu: 'Hypers: Fatura ve e-belge', kisa: true, q: 'Yanlış kestiğin bir faturayı fark ettin, ne yaparsın?',
    cevap: 'Hemen yöneticime ve karşı tarafa bildirir, süre içindeyse iptal edip doğrusunu keserim; süre geçtiyse iade faturası veya iptal talebiyle düzeltirim. Muhasebe kaydını da ters kayıtla düzeltirim. Beyanname verildiyse düzeltme gerekip gerekmediğini mali müşavire sorarım. Hatanın nedenini bulup tekrarını önleyecek kontrolü eklerim (ör. kesmeden önce VKN, tevkifat, tutar kontrol listesi).',
    must: { 'bildirim': /bildir/i, 'iptal': /iptal/i, 'iade faturası': /iade/i, 'ters kayıt': /ters kay|düzelt/i } },
  { id: 'hypers:dovizli_fatura', konu: 'Hypers: Fatura ve e-belge', kisa: true, q: 'Dövizli fatura nasıl kesilir? Kur farkı nasıl kaydedilir?',
    cevap: 'Fatura dövizli kesilebilir ama TL karşılığı gösterilir; kur olarak fatura tarihinde geçerli TCMB döviz alış kuru kullanılır. Tahsilat/ödeme günü kur farklıysa: lehe fark 646 Kambiyo Kârları, aleyhe fark 656 Kambiyo Zararları. Kur farkı için lehine fark oluşan taraf KDV\'li kur farkı faturası keser.',
    must: { 'TL karşılığı': /tl|lira/i, 'TCMB döviz alış': /tcmb|döviz alış/i, '646': /646/i, '656': /656/i, 'kur farkı faturası': /kur farkı/i } },
  { id: 'hypers:saklama', konu: 'Hypers: Fatura ve e-belge', kisa: true, q: 'Belgeleri ne kadar süre saklamak gerekir? Arşivi nasıl düzenlersin?',
    cevap: 'Vergi Usul Kanunu\'na göre 5 yıl, Türk Ticaret Kanunu\'na göre 10 yıl saklanır; pratikte 10 yıl esas alınır. e-Belgeler elektronik ortamda, orijinal formatında (XML) saklanır. Düzen: yıl / ay / belge türü (satış, alış, banka, masraf, beyanname, sözleşme) ve fiş numarasıyla eşleştirme.',
    must: { '5 yıl': /5|beş/i, '10 yıl': /10|on/i, 'elektronik saklama': /elektronik|xml/i, 'düzen': /ay|tür|dosya/i } },
  { id: 'hypers:barter', konu: 'Hypers: Ajans ve içerik üreticisi', kisa: true, q: 'Barter (ürün karşılığı iş birliği) nasıl muhasebeleştirilir?',
    cevap: 'Barter iki ayrı satış gibi işlem görür: taraflar birbirine emsal bedel üzerinden KDV\'li fatura keser ve cariler mahsup edilir. Para hareketi olmasa da gelir ve gider kaydı yapılır. Bedeller farklıysa fark nakden kapatılır.',
    must: { 'karşılıklı fatura': /fatura/i, 'emsal bedel': /emsal/i, 'KDV': /kdv/i, 'mahsup': /mahsup/i } },
  { id: 'hypers:muzik_telif', konu: 'Hypers: Ajans ve içerik üreticisi', kisa: true, q: 'Müzik tarafında telif / royalty gelirleri ve sanatçı ödemeleri nasıl işler?',
    cevap: 'Platformlardan gelen gelir dönemsel raporla tahakkuk eder; sanatçıya sözleşmedeki pay oranına göre hakediş hesaplanıp ödenir. Yurt dışı platformdan dövizli gelir: fatura, kur ve hizmet ihracı KDV istisnası şartları kontrol edilir. Besteci/söz yazarı gibi GVK 18 kapsamındaki telif ödemelerinde stopaj %17\'dir.',
    must: { 'dönemsel rapor': /rapor/i, 'hakediş / pay oranı': /hakediş|pay|oran/i, 'telif stopajı %17': /17|on ?yedi/i, 'mutabakat': /mutabakat|kur/i } },
  { id: 'hypers:sponsorluk', konu: 'Hypers: Ajans ve içerik üreticisi', kisa: true, q: 'Sponsorluk ve etkinlik gelirleri nasıl faturalanır?',
    cevap: 'Marka görünürlüğü karşılığı alınan sponsorluk reklam hizmeti niteliğindedir; %20 KDV\'li fatura kesilir ve reklam tevkifatı şartları değerlendirilir. Etkinlik öncesi alınan bedel avanstır (340), gelir etkinlik gerçekleşince yazılır. Etkinlik giderleri (mekân, teknik, catering) proje koduna işlenir.',
    must: { 'reklam niteliği': /reklam/i, 'KDV %20': /kdv/i, 'avans 340': /340|avans/i, 'proje kodu': /proje|etkinlik/i } },
  { id: 'hypers:odeme_listesi', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Ödeme listesini nasıl hazırlarsın? Ödemelerde nelere dikkat edersin?',
    cevap: 'Vadesi gelen borçları cari ekstrelerden çıkarır, faturası ve onayı tam olanları listeler, nakit durumuna göre önceliklendirip onaya sunarım. Kontrol: fatura sistemde kayıtlı mı, tevkifat/stopaj düşülmüş net tutar doğru mu, IBAN cari karttakiyle aynı mı, mükerrer ödeme var mı.',
    must: { 'vade': /vade/i, 'onay': /onay/i, 'IBAN kontrolü': /iban/i, 'mükerrer kontrol': /mükerrer/i, 'öncelik': /öncelik|vergi|maaş/i } },
  { id: 'hypers:banka_hareket', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Banka hareketlerini nasıl işlersin? Banka mutabakatı nedir?',
    cevap: 'Ekstredeki her hareketi ilgili cari veya gider hesabıyla günlük kayda alırım; mutabakat, 102 hesap bakiyesinin ekstre bakiyesiyle tutturulmasıdır. Tahsilat: 102 borç / 120 alacak. Ödeme: 320 borç / 102 alacak. Banka masrafları ve komisyonlar: 780 veya 653; faiz geliri 642.',
    must: { 'günlük kayıt': /gün/i, '102': /102/i, 'ekstre mutabakatı': /ekstre/i, 'masraf / komisyon': /komisyon|masraf|780/i } },
  { id: 'hypers:masraf_formu', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Masraf formlarını nasıl kontrol edersin?',
    cevap: 'Her harcamanın belgesi var mı, şirket adına mı düzenlenmiş, işle ilgili ve onaylı mı diye bakarım. Belgesiz ya da şahsi harcamayı ayırırım. Sonra doğru gider hesabına ve proje koduna işlerim. İş avansı verildiyse 195 hesabı formla kapatır, farkı iade alır ya da öderim.',
    must: { 'belge': /belge|fiş|fatura/i, 'onay': /onay/i, 'işle ilgili': /işle ilgili|şahsi/i, 'proje kodu / gider hesabı': /proje|hesab/i, 'avans kapatma': /avans|195/i } },
  { id: 'hypers:cari_mutabakat', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Cari hesap mutabakatı nasıl yapılır?',
    cevap: 'Belirli tarih itibarıyla bizdeki bakiyeyi karşı tarafa bildirir, onların kaydıyla karşılaştırır, fark varsa ekstre üzerinden hareket hareket bulurum. Tipik farklar: kayda alınmamış fatura, tevkifat/stopaj farkı, kur farkı, yoldaki ödeme, mükerrer kayıt. Ay sonu ve özellikle yıl sonunda yazılı (e-posta/mutabakat formu) yapılır.',
    must: { 'bakiye karşılaştırma': /bakiye/i, 'ekstre': /ekstre/i, 'fark nedenleri': /fark/i, 'yazılı': /yazılı|e-?posta|form/i } },
  { id: 'hypers:nakit_oncelik', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Ay içinde nakit sıkışırsa hangi ödemeye öncelik verirsin?',
    cevap: 'Kararı yönetici verir; ben önce yasal ve ertelenemeyen ödemeleri (maaş, SGK, vergi), sonra işin devamı için kritik tedarikçileri öne alan bir öneri hazırlarım. Vergi/SGK gecikmesi faiz ve teşvik kaybı doğurur. Tedarikçilerle vade görüşmesi, müşterilerden erken tahsilat talebi alternatif olarak sunulur.',
    must: { 'karar yöneticide': /yönetic|yönetim/i, 'yasal ödemeler önce': /maaş|sgk|vergi/i, 'kritik tedarikçi': /tedarikçi/i, 'alternatif öneri': /vade|tahsilat/i } },
  { id: 'hypers:denetim_destek', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Denetim sürecinde senden ne beklenir, nasıl destek olursun?',
    cevap: 'Denetçinin istediği mizan, muavin, fatura, sözleşme, banka ekstresi ve mutabakatları eksiksiz ve zamanında hazırlarım. Örnekleme ile seçilen kayıtların belgelerini arşivden çıkarırım. Cari ve banka mutabakat mektuplarının takibini yaparım. Düzenli arşiv ve açıklamalı kayıt denetimi kısaltır.',
    must: { 'mizan / muavin': /mizan|muavin/i, 'belge': /belge|fatura|sözleşme/i, 'mutabakat': /mutabakat/i, 'zamanında': /zaman|eksiksiz/i } },
  { id: 'hypers:aylik_rapor', konu: 'Hypers: Finans operasyonu', kisa: true, q: 'Aylık finansal raporlarda neler olur?',
    cevap: 'Gelir tablosu, mizan özeti, nakit durumu, alacak-borç yaşlandırma ve proje/müşteri bazlı kârlılık. Bütçe-gerçekleşen karşılaştırması ve sapma açıklamaları. Tahsilat süresi (ortalama vade), açık avanslar, vadesi geçen alacaklar. Benim rolüm: verinin zamanında ve doğru kayıtla hazır olması, Excel\'de tabloların hazırlanması.',
    must: { 'gelir tablosu': /gelir tablosu/i, 'nakit': /nakit/i, 'yaşlandırma': /yaşlandırma/i, 'kârlılık': /k[âa]rlılık/i, 'bütçe': /bütçe/i } },
  { id: 'hypers:excel_fonksiyon', konu: 'Hypers: Excel ve program', kisa: true, q: 'Excel\'de hangi fonksiyonları kullanıyorsun? Düşeyara nedir?',
    cevap: 'En çok DÜŞEYARA/ÇAPRAZARA, ETOPLA/ÇOKETOPLA, EĞER/EĞERHATA, pivot tablo, filtre ve koşullu biçimlendirme kullanırım. DÜŞEYARA: bir değeri tablonun ilk sütununda arar, aynı satırdaki istenen sütunu getirir. =DÜŞEYARA(aranan; tablo; sütun_no; 0). ÇAPRAZARA sola da bakabilir, sütun eklenince bozulmaz. ÇOKETOPLA: birden çok koşula göre toplama (ör. müşteri + ay bazında ciro).',
    must: { 'DÜŞEYARA / ÇAPRAZARA': /düşeyara|çaprazara/i, 'ÇOKETOPLA': /etopla/i, 'pivot': /pivot/i, 'EĞER': /eğer/i } },
  { id: 'hypers:excel_ornek', konu: 'Hypers: Excel ve program', kisa: true, q: 'Excel\'i işinde nasıl kullanırsın? Somut bir örnek ver.',
    cevap: 'Örneğin banka ekstresi ile muhasebe kayıtlarını DÜŞEYARA/EĞERSAY ile eşleştirip eşleşmeyenleri bulurum; cari yaşlandırma ve nakit akış tablosunu pivotla hazırlarım. Portaldeki e-fatura listesi ile programdaki kayıtları fatura numarasından karşılaştırma. Vade tarihine göre 0-30 / 31-60 / 61-90 / 90+ gün yaşlandırma (EĞER + BUGÜN).',
    must: { 'banka mutabakatı': /banka|ekstre/i, 'eşleştirme': /eşleş|karşılaştır/i, 'yaşlandırma': /yaşlandırma/i, 'pivot': /pivot/i } },
  { id: 'hypers:cari_kart', konu: 'Hypers: Excel ve program', kisa: true, q: 'Yeni bir cari kart açarken nelere dikkat edersin?',
    cevap: 'Unvan, vergi dairesi, VKN/TCKN, adres, IBAN, vade ve e-fatura mükellefiyetini resmi belgeden doğrulayarak girerim; mükerrer kart açmamaya dikkat ederim. VKN ile önce mevcut kart sorgulanır. Tedarikçinin statüsü (şirket, serbest meslek, 20/B istisna belgeli, mükellef değil) belirtilir; stopaj/tevkifat buna göre çalışır.',
    must: { 'VKN': /vkn|tckn/i, 'IBAN': /iban/i, 'mükerrer kart': /mükerrer/i, 'statü / e-fatura': /statü|e-?fatura|mükellefiyet/i } },
  { id: 'hypers:fatura_red', konu: 'Hypers: Durum soruları', kisa: true, q: 'Müşteri faturayı reddetti veya ödemiyor, ne yaparsın?',
    cevap: 'Önce ret nedenini öğrenirim: çoğunlukla PO numarası, tutar, tevkifat veya unvan hatasıdır. Hesap yöneticisiyle teyit edip faturayı düzeltir, yeniden gönderirim. Ret gelen faturanın muhasebe kaydı iptal edilir. Tekrarı önlemek için fatura öncesi kontrol listesi: PO, onaylı tutar, dönem, tevkifat.',
    must: { 'ret nedeni': /neden/i, 'sipariş no / tutar': /sipariş|tutar|tevkifat/i, 'düzeltip yeniden': /düzelt|yeniden/i, 'kayıt iptali': /iptal/i } },
  { id: 'hypers:onceliklendirme', konu: 'Hypers: Durum soruları', kisa: true, q: 'Aynı anda çok sayıda iş ve son tarih olduğunda nasıl önceliklendirirsin?',
    cevap: 'Yasal süresi olan işleri ve nakde etkisi olanları öne alırım. Ayın takvimini bilirim: 25\'inde KDV-2, 26\'sında muhtasar, 28\'inde KDV-1, ay sonunda SGK ödemesi. Günlük banka ve fatura kaydını biriktirmem. Yetişmeyecek bir iş görürsem son günü beklemeden yöneticime haber veririm.',
    must: { 'yasal süreler': /beyanname|sgk|yasal/i, 'takvim': /25|26|28|takvim/i, 'günlük rutin': /gün/i, 'yöneticiye haber': /yönetic/i } },
  { id: 'hypers:emin_degilim', konu: 'Hypers: Durum soruları', kisa: true, q: 'Emin olmadığın bir vergisel konuyla karşılaşırsan ne yaparsın?',
    cevap: 'Tahminle kayıt yapmam; mevzuata (GİB tebliğ, özelge) bakar, mali müşavire veya yöneticime teyit ettirir, sonucu not alırım. Özellikle tevkifat, stopaj ve yurt dışı işlemlerde hata cezalı tarhiyata yol açar. Aynı soru tekrar geldiğinde kullanmak için kısa bir uygulama notu tutarım.',
    must: { 'tahminle kayıt yok': /tahmin/i, 'mevzuata bakma': /mevzuat|tebliğ|özelge/i, 'mali müşavire teyit': /müşavir|yönetic/i, 'not alma': /not/i } },
  { id: 'hypers:tutarsizlik', konu: 'Hypers: Durum soruları', kisa: true, q: 'Kayıtlarda bir tutarsızlık veya şüpheli bir işlem fark edersen ne yaparsın?',
    cevap: 'Belgeleriyle birlikte derhal yöneticime bildiririm; kendi başıma düzeltip geçmem veya görmezden gelmem. Önce farkı somutlaştırırım: hangi kayıt, hangi belge, ne kadar. Mükerrer ödeme gibi durumlarda tedarikçiyle iade/mahsup süreci başlatılır. Finans kayıtlarının gizliliğine dikkat ederim.',
    must: { 'yöneticiye bildirim': /yönetic/i, 'belgeyle': /belge/i, 'görmezden gelmeme': /görmezden|kendi başıma/i, 'somutlaştırma': /hangi|tutar|kayıt/i } },
  { id: 'hypers:finans_muhasebe', konu: 'Hypers: Durum soruları', kisa: true, q: 'Finans ile muhasebe arasındaki fark nedir?',
    cevap: 'Muhasebe geçmiş işlemleri mevzuata uygun kaydeder ve raporlar; fatura, mutabakat, beyanname ve mali tablolar bu taraftadır. Finans ise nakdi ve geleceği yönetir; nakit akışı, tahsilat, ödeme, banka ilişkileri ve bütçe bu taraftadır. Bu pozisyon ikisinin günlük operasyonunu birlikte yürütüyor.',
    must: { 'muhasebe kaydeder': /kayd|rapor/i, 'finans nakdi yönetir': /nakit|nakd/i, 'geçmiş / gelecek': /geçmiş|gelecek/i } },
  { id: 'hypers:finansal_terimler', konu: 'Hypers: Durum soruları', kisa: true, q: 'Temel finansal terimler: ciro, brüt kâr, net kâr, FAVÖK, işletme sermayesi nedir?',
    cevap: 'Ciro toplam satış; brüt kâr satışlar eksi doğrudan maliyet; net kâr tüm gider ve vergiden sonra kalan; FAVÖK faiz, amortisman ve vergi öncesi kâr; işletme sermayesi dönen varlıklar eksi kısa vadeli borçlar. Tahsilat süresi: alacağın ortalama kaç günde tahsil edildiği. Ajansta 60-90 gün olabilir.',
    must: { 'ciro': /ciro/i, 'brüt kâr': /brüt/i, 'net kâr': /net/i, 'FAVÖK': /favök/i, 'işletme sermayesi': /işletme sermayesi/i } },
  { id: 'hypers:tevsik', konu: 'Hypers: Stopaj ve beyannameler', kisa: true, q: 'Tevsik zorunluluğu (bankadan ödeme sınırı) nedir?',
    cevap: 'Otuz bin lirayı aşan tahsilat ve ödemelerin banka ya da diğer aracı finansal kurumlar üzerinden yapılması zorunluluğudur. Sınır Kasım 2024\'te yedi bin liradan otuz bin liraya çıktı. Bedel parça parça ödense de toplam tutara bakılır. Uymayan iki tarafa da ayrı ceza kesilir; bu yüzden kasadan nakit ödemeyi azaltırım.',
    must: { '30.000 TL': /30\.?000|otuz bin/i, 'banka üzerinden': /banka|finans/i, 'ceza': /ceza/i, 'parçalama': /toplam|parça/i } },
];
function provaPool() {
  const pool = KAL ? KAL.GOLD.filter(g => g.konu !== 'Enerji Sektörü' || window.KIMLIK?.enerjiMi?.()) : [];
  if (typeof window !== 'undefined' && window.VAKALAR) pool.push(...window.VAKALAR.liste()); // gerçek fişten anonim vakalar (yalnız bu oturum)
  // Hypers provası: yalnız Prova modunda ve şirket adı alanında "Hypers" yazarken havuza girer (diğer şirketlerin soru dağılımı değişmez)
  if (typeof activeCompanyKey !== 'undefined' && /hypers/i.test(String(activeCompanyKey || ''))) pool.push(...PROVA_HYPERS, ...PROVA_HYPERS_BANKA);
  if (typeof fixedProfileAllowed !== 'function' || !fixedProfileAllowed()) return pool;
  const hz = _HAZIR;
  if (hz?.isDeliDeli(activeCompanyKey)) pool.push(...hz.LIST);
  else if (hz?.isFiba(activeCompanyKey)) pool.push(...hz.FIBA);
  else if (hz?.isNazali(activeCompanyKey)) pool.push(..._HAZIR.NAZALI, ..._HAZIR.NAZALI_PROVA);
  pool.push(...(window.KIMLIK.provaGecmis?.() || window.KIMLIK.GECMIS));
  return pool;
}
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
  let pool = provaPool().filter((g) => !topic || g.konu === topic);
  if (pool.length > 1) pool = pool.filter((g) => g.id !== provaLastId);
  if (!pool.length) return null;
  // Daha az prova edilen ve düşük puanlı sorular önce gelsin (basit ağırlık)
  const h = provaHistory();
  const weight = (g) => {
    const w = typeof window !== 'undefined' && typeof window.provaAgirlik === 'function' ? window.provaAgirlik(g) : undefined; // "Zayıftan sor" açıksa konu ağırlığı
    if (typeof w === 'number' && w > 0) return w;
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
  if (g && g.vaka) return g.vaka.referans; // cevap + denk yevmiye kaydı + takip soruları
  if (g && g.cevap) {
    if (!fixedProfileAllowed() || !provaPool().some(x => x.id === g.id)) return '';
    return kilitle(g.cevap, { q: g.q, isEn: !!g.en });
  }
  if (!g || !_MUH) return '';
  try { return _MUH.formatReference(_MUH.selectAccountingContext(g.q)); } catch { return ''; }
}

function escapeText(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Sorunun cevap biçimi (canlı cevap ve eval ile aynı kural): kısa not 30-55, geniş 75-95, normal 65-85
// Yalnız <span class="ok|mid|bad"> ve <b> işaretlerini düğüme çevirir; geri kalan her şey düz metindir (innerHTML yok)
function renkliYaz(el, s) {
  const duz = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
  el.textContent = '';
  let son = 0;
  for (const m of String(s).matchAll(/<(?:span class="(\w*)"|b)>([^<]*)<\/(?:span|b)>/g)) {
    el.appendChild(document.createTextNode(duz(s.slice(son, m.index))));
    const e = document.createElement(m[1] === undefined ? 'b' : 'span');
    if (m[1]) e.className = m[1];
    e.textContent = duz(m[2]);
    el.appendChild(e);
    son = m.index + m[0].length;
  }
  el.appendChild(document.createTextNode(duz(String(s).slice(son))));
}

function provaFormat(g) {
  if (g && g.uzun) return { short: false, wide: false, range: '120-200', minHint: 120 }; // sabit kendini tanıtma
  if (g && g.kisa) return { short: true, wide: false, range: '35-55', minHint: 30 };
  if (g && g.cevap) return { short: false, wide: false, range: '65-85', minHint: 65 };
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
  const r = KAL.score(g, text, { checkLength: true, short: fmt.short, wide: fmt.wide, ...(g.cevap ? { specs: [] } : {}) });
  const filler = _MUH && _MUH.stripTrailingFiller ? _MUH.stripTrailingFiller(text, false) !== String(text).trim() : false;
  const lines = [];
  lines.push(`<span class="${r.pass ? 'ok' : 'bad'}">Puan: ${r.score}/100 — ${r.pass ? 'GEÇTİ' : 'KALDI'}</span> · ${r.words} kelime${r.long ? ' (uzun)' : ''} · ${r.sentences} cümle · hedef ${fmt.range}`);
  const keys = Object.keys(g.must);
  const got = keys.filter((k) => !r.missing.includes(k));
  if (got.length) lines.push(`✓ Söylediklerin: ${escapeText(got.join(', '))}`);
  if (r.missing.length) lines.push(`<span class="bad">✗ Eksik:</span> ${escapeText(r.missing.join(', '))}`);
  if (r.wrong.length) lines.push(`<span class="bad">⚠ Yanlış/eski bilgi:</span> ${escapeText(r.wrong.join(', '))}`);
  if (r.forbidden && r.forbidden.length) lines.push(`<span class="bad">⚠ Mevzuat hatası:</span> ${escapeText(r.forbidden.join(', '))}`);
  if (r.codeName && r.codeName.length) lines.push(`<span class="bad">⚠ Hesap kodu-adı uyuşmuyor:</span> ${escapeText(r.codeName.join(', '))}`);
  if (r.codesMissingLabels && r.codesMissingLabels.length) lines.push(`<span class="bad">✗ Söylenmeyen zorunlu kod:</span> ${escapeText(r.codesMissingLabels.join(', '))}`);
  if (r.off.length) lines.push(`<span class="bad">• Konu dışı:</span> ${escapeText(r.off.join(', '))}`);
  if (r.vague || filler) lines.push('<span class="bad">• Yuvarlak/dolgu ifade var</span> — son cümlede somut kod, tarih veya risk söyle.');
  if (r.erp) lines.push('<span class="bad">• Sorulmadan ERP/program adı verdin.</span>');
  if (r.markdown) lines.push('• Madde işareti / markdown yerine doğrudan konuşma cümleleri kur.');
  if (r.badSentences) lines.push(fmt.short ? '• Cümle sayısı: kısa konuda 2-3 vurucu cümle kur.' : '• Cümle sayısı: 4 vurucu cümle hedefle (tanım → kod → tarih → risk).');
  if (r.words && r.words < fmt.minHint) lines.push(fmt.short ? '• Cevap kısa: 2-3 cümlede kuralı, dönemi ve sonucunu söyle.' : '• Cevap kısa: 65-85 kelimede 4 cümleyle tanım → kod → tarih → risk sırasını dene.');
  else if (r.long) lines.push(`• Cevap uzun: ${fmt.range} kelimede kal; tekrar eden cümleyi at.`);
  if (g.vaka) lines.push(`<b>Takip:</b> ${escapeText(g.vaka[g.vaka.dil].takip.join(' · '))}`);
  renkliYaz(res, lines.join('\n'));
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
  function topics() {
    const chosen = topicSel.value;
    while (topicSel.options.length > 1) topicSel.remove(1);
    const names = new Set(provaPool().map(g => g.konu));
    names.forEach(name => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      topicSel.appendChild(opt);
    });
    topicSel.value = names.has(chosen) ? chosen : '';
  }
  window.resetPractice = () => {
    window.speechSynthesis?.cancel?.();
    provaCurrent = null;
    provaLastId = '';
    qEl.textContent = res.textContent = ans.value = '';
    $('provaRefBtn').textContent = 'Referansı Göster';
    $('planHead').textContent = $('planList').textContent = '';
    $('planBox').style.display = 'none';
    $('provaPlanBtn').classList.remove('auto-on');
    topics();
    window.vakaGoster?.(null);
  };
  topics();
  // Kartlardaki "Provaya Ekle" ile kurulan vaka: panel açılır, konu seçilir, soru ekrana gelir
  window.provaAc = (g) => {
    if (panel.style.display !== 'flex') { closePanels(); panel.style.display = 'flex'; provaBtn.classList.add('auto-on'); provaUpdateStats(); }
    if (window.MODUL) window.MODUL.ana('prova'); // Başvurular alt sekmesi açık kaldıysa soru gizli bölümde kalmasın
    topics();
    topicSel.value = g.konu;
    soruYaz(g);
    qEl.scrollIntoView({ block: 'nearest' });
  };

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
    if (!open) { topics(); provaUpdateStats(); if (!provaCurrent) $('provaNextBtn').click(); }
  };

  function soruYaz(g) {
    provaCurrent = g;
    provaLastId = g.id;
    qEl.textContent = `[${g.konu}] ${g.q}`;
    ans.value = '';
    res.textContent = '';
    $('provaRefBtn').textContent = 'Referansı Göster';
    ans.focus();
    window.vakaGoster?.(g);
  }
  $('provaNextBtn').onclick = () => {
    const g = provaPick(topicSel.value);
    if (!g) return false;
    soruYaz(g);
  };

  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
    speakBtn.disabled = true;
    speakBtn.title = 'Bu sistemde sesli okuma yok';
  } else {
    speakBtn.onclick = () => {
      if (!provaCurrent) return false;
      try {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(provaCurrent.q);
        const voices = synth.getVoices() || [];
        const en = provaCurrent.en || _NLP?.detectLang(provaCurrent.q, '', 'tr') === 'en';
        const voice = voices.find(v => (en ? /^en/i : /^tr/i).test(v.lang));
        if (voice) u.voice = voice;
        u.lang = voice?.lang || (en ? 'en-US' : 'tr-TR');
        u.rate = 1;
        synth.speak(u);
      } catch (err) {
        return showToast('Sesli okuma başlatılamadı.', 'err');
      }
    };
  }

  $('provaScoreBtn').onclick = () => {
    if (!provaCurrent) { showToast('Önce "Yeni Soru"ya bas.', 'info'); return false; }
    const text = ans.value.trim();
    if (text.split(/\s+/).filter(Boolean).length < 3) { showToast('Puanlamak için cevabını yaz (en az birkaç kelime).', 'info'); return false; }
    const r = provaRenderResult(provaCurrent, text);
    if (!r) return false;
    const h = provaHistory();
    // Ölçümler (süre, hız, dolgu, STAR) sonuç kutusuna eklenir; kayda yalnız sayılar girer (renderer/prova_akis.js)
    const olcum = (typeof window !== 'undefined' && typeof window.provaOlcumKaydi === 'function' && window.provaOlcumKaydi(provaCurrent, text)) || {};
    h.push({ ...olcum, id: provaCurrent.id, score: r.score, pass: r.pass, ts: Date.now() });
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

/* ---------------- 5) İlana göre çalışma planı (saf hesap: plan.js; yapay zekâ isteği yok) ---------------- */
const _PLAN = (typeof window !== 'undefined' && window.PLAN) || (typeof require === 'function' ? require('./plan.js') : null);
const _TAKIP = (typeof window !== 'undefined' && window.TAKIP) || (typeof require === 'function' ? require('./takip.js') : null);
const PLAN_MARK_KEY = 'planHazir';
const PLAN_DAYS_KEY = 'planGun';

// Altın soru id'si → konu anahtarları (prova puanı plandaki konuya işlensin)
function planGoldKeys() {
  const out = {};
  if (!KAL || !_MUH || !_TAKIP) return out;
  KAL.GOLD.forEach((g) => {
    try { out[g.id] = _MUH.selectAccountingContext(g.q).slice(0, 1).flatMap((b) => _TAKIP.specKeys(b.spec)); } catch { out[g.id] = []; }
  });
  return out;
}

if (_hasDOM) (() => {
  const box = $('planBox');
  const btn = $('provaPlanBtn');
  const fromJd = $('planFromJdBtn');
  const daysSel = $('planDays');
  const list = $('planList');
  const head = $('planHead');
  if (!box || !btn || !list || !head || !daysSel) return;
  if (!_PLAN || !_TAKIP || !KAL) { btn.disabled = true; if (fromJd) fromJd.disabled = true; return; }
  let goldKeys = null;
  let goldByKey = null;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const marks = () => { const m = store.get(PLAN_MARK_KEY, {}); return m && typeof m === 'object' && !Array.isArray(m) ? { ...m } : {}; };
  const STATUS = { hazir: ['✓ Hazır', 'ok'], calis: ['Çalış', 'mid'], eksik: ['Eksik', 'bad'] };

  function practice(key, ask) {
    const g = (goldByKey && goldByKey[key]) || (/^(kisisel|ilan):/.test(key) ? null : _PLAN.practiceQuestion(key));
    if (g) {
      provaCurrent = g;
      provaLastId = g.id;
      $('provaQ').textContent = `[${g.konu}] ${g.q}`;
      $('provaAnswer').value = '';
      $('provaResult').textContent = '';
      $('provaRefBtn').textContent = 'Referansı Göster';
      window.vakaGoster?.(g);
      $('provaAnswer').focus();
      $('provaQ').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (ask) generateAnswer(ask, true); // CV / hikâye sorusu: canlı cevap motoru CV'den cevaplar
  }

  function row(x) {
    const r = el('div', 'plan-item');
    const top = el('div', 'plan-top');
    const [txt, cls] = STATUS[x.status];
    top.appendChild(el('span', `plan-st ${cls}`, txt));
    const name = el('span', 'plan-name', x.label);
    name.title = `İlanda: ${x.lines.join(' · ')}`;
    top.appendChild(name);
    if (x.ask) {
      const p = el('button', 'plan-btn', /^kisisel:/.test(x.key) ? 'Sor' : 'Prova');
      p.title = x.ask;
      p.onclick = () => practice(x.key, x.ask);
      top.appendChild(p);
    }
    const marked = !!marks()[x.key];
    if (marked || x.status !== 'hazir') {
      const m = el('button', 'plan-btn', marked ? 'Geri al' : 'Hazırım');
      m.onclick = () => {
        const cur = marks();
        if (cur[x.key]) delete cur[x.key]; else cur[x.key] = Date.now();
        store.set(PLAN_MARK_KEY, cur);
        render();
      };
      top.appendChild(m);
    }
    r.appendChild(top);
    r.appendChild(el('div', 'hint', x.tip));
    return r;
  }

  function render() {
    list.replaceChildren();
    const jd = String(($('jdText') && $('jdText').value) || store.get('jdText', '') || '').trim();
    if (jd.length < 30) { head.textContent = 'Önce Ayarlar’daki İş İlanı kutusuna ilan metnini yapıştır (veya İlanı Çek’e bas).'; return; }
    if (!goldKeys) {
      goldKeys = planGoldKeys();
      goldByKey = {};
      KAL.GOLD.forEach((g) => { const ks = goldKeys[g.id] || []; if (ks.length === 1 && !goldByKey[ks[0]]) goldByKey[ks[0]] = g; });
    }
    let plan;
    try {
      plan = _PLAN.buildPlan(jd, {
        cv: String(($('cvText') && $('cvText').value) || store.get('cvText', '') || ''), stories: getStarStories(), history: provaHistory(),
        goldKeys, marked: marks(), days: Number(daysSel.value) || 3
      });
    } catch (err) { console.warn('[Plan]', err); head.textContent = 'Plan çıkarılamadı: ' + err.message; return; }
    const c = plan.counts;
    if (!c.toplam) { head.textContent = 'İlanda eşleşen bir şart bulunamadı. İlanın nitelik ve sorumluluk maddelerini yapıştır.'; return; }
    head.textContent = `Hazırlık %${plan.percent} · ${c.hazir} hazır · ${c.calis} çalışılacak · ${c.eksik} eksik`;
    const all = {};
    [...plan.topics, ...plan.personal, ...plan.unknown].forEach((x) => { all[x.key] = x; });
    plan.days.forEach((keys, i) => {
      if (!keys.length) return;
      list.appendChild(el('div', 'plan-day', `${i + 1}. gün`));
      keys.forEach((k) => list.appendChild(row(all[k])));
    });
    const ready = Object.values(all).filter((x) => x.status === 'hazir');
    if (ready.length) {
      list.appendChild(el('div', 'plan-day', 'Hazır olanlar (mülakattan önce hızlı tekrar)'));
      ready.forEach((x) => list.appendChild(row(x)));
    }
  }

  const show = (on) => {
    box.style.display = on ? 'flex' : 'none';
    btn.classList.toggle('auto-on', on);
    if (on) render();
  };
  daysSel.value = String(store.get(PLAN_DAYS_KEY, 3));
  if (!daysSel.value) daysSel.value = '3';
  daysSel.onchange = () => { store.set(PLAN_DAYS_KEY, Number(daysSel.value)); render(); };
  btn.onclick = () => show(box.style.display !== 'flex');
  if (fromJd) fromJd.onclick = () => {
    if ($('provaPanel').style.display !== 'flex') $('provaBtn').click();
    if (window.MODUL) window.MODUL.ana('prova'); // plan ana görünümdedir; Başvurular açık kaldıysa görünmezdi
    show(true);
  };
  // Prova puanlanınca açık plan güncellensin
  $('provaScoreBtn').addEventListener('click', () => { if (box.style.display === 'flex') render(); });
})();

/* ---------------- 6) Takip sorusu tahmini ----------------
 * Ana cevap bittikten ve süresi ölçüldükten SONRA çalışır; ana isteğe, istemine ve süresine dokunmaz.
 * Teknik Türkçe soruda cihazdaki tablodan anında gelir. Tabloda yoksa (kişisel / İngilizce) 1,2 sn boşluktan sonra
 * arka planda HIZLI modele (Helium) kısa bir istek atılır: ana model (ör. Neon) takip sorusuyla meşgul edilmez.
 * Yeni soru başladığı an iptal edilir. */
const TAKIP_MODEL = 'gemini-helium';
const TAKIP_AI_DELAY_MS = 1200;
let takipTimer = null;
let takipCtrl = null;

function followUpsOn() { return store.get('takipSorusu', true) !== false; }

function cancelFollowUps() {
  clearTimeout(takipTimer);
  takipTimer = null;
  if (takipCtrl) { takipCtrl.abort(); takipCtrl = null; }
}

function renderFollowUps(card, questions) {
  if (!card || !card.isConnected || !questions.length) return;
  const old = card.querySelector('.takip');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.className = 'takip';
  const lab = document.createElement('span');
  lab.className = 'takip-lab';
  lab.textContent = 'Olası takip:';
  wrap.appendChild(lab);
  questions.forEach((q) => {
    const b = document.createElement('button');
    b.className = 'takip-q';
    b.textContent = q;
    b.title = 'Cevabını şimdi hazırla';
    b.onclick = () => generateAnswer(q, true);
    wrap.appendChild(b);
  });
  const actions = card.querySelector('.card-actions');
  if (actions) card.insertBefore(wrap, actions); else card.appendChild(wrap);
}

function scheduleFollowUps(info, card, question, answer) {
  cancelFollowUps();
  if (!_TAKIP || !followUpsOn() || !card) return;
  const { specs = [], isEn = false, localOnly = false } = info || {};
  takipTimer = setTimeout(() => {
    takipTimer = null;
    const asked = sessionHistory.map((x) => x.q).filter(Boolean).slice(-20);
    const local = isEn ? [] : _TAKIP.localFollowUps(specs, question, asked);
    if (local.length || localOnly) { renderFollowUps(card, local); return; }
    takipTimer = setTimeout(async () => {
      takipTimer = null;
      const busy = (typeof specJob !== 'undefined' && specJob?.state === 'running') || (visibleJob && visibleJob.state === 'running') || (modelCooldownUntil[TAKIP_MODEL] || 0) > Date.now() || navigator.onLine === false;
      if (busy || !card.isConnected || !store.get('gmKey', '')) return;
      const ctrl = new AbortController();
      takipCtrl = ctrl;
      try {
        const lang = MUH_RULES.lang[isEn ? 'en' : 'tr'].short;
        const { text } = await geminiGenerateText({
          signal: ctrl.signal, timeoutMs: 8000, background: true, raw: true, modeller: [TAKIP_MODEL],
          body: { contents: [{ parts: [{ text: _TAKIP.buildPrompt(question, answer, isEn, lang) }] }], generationConfig: { maxOutputTokens: 120, temperature: 0.3 } }
        });
        if (!ctrl.signal.aborted) renderFollowUps(card, _TAKIP.parseFollowUps(text, question));
      } catch (err) {
        if (!ctrl.signal.aborted) console.warn('[Takip sorusu]', err && err.message);
      } finally {
        if (takipCtrl === ctrl) takipCtrl = null;
      }
    }, TAKIP_AI_DELAY_MS);
  }, 0);
}

if (_hasDOM) (() => {
  const chk = $('takipChk');
  if (!chk) return;
  chk.checked = followUpsOn();
  chk.onchange = () => {
    store.set('takipSorusu', chk.checked);
    if (!chk.checked) { cancelFollowUps(); document.querySelectorAll('.takip').forEach((x) => x.remove()); }
  };
})();

/* ---------------- 2) Mevzuat kontrolü (onaylı düzeltmeler) ---------------- */
const MZ_KEY = 'mevzuatDuzeltmeleri';

function mzList() {
  const l = store.get(MZ_KEY, []);
  return Array.isArray(l) ? l.filter((c) => c && typeof c === 'object' && c.block && typeof c.eski === 'string' && typeof c.yeni === 'string') : [];
}

function mzSave(list) {
  store.set(MZ_KEY, list);
  if (_MUH && _MUH.setCorrections) _MUH.setCorrections(list);
}

function mzBlockTitle(id) {
  const b = _MUH && _MUH.BLOCKS ? _MUH.BLOCKS.find((x) => x.id === id) : null;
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
// Süren kontrol bulduklarını bu diziye ekler: sonuçlanan öneri yerinde çıkarılır, dizi yenilenmez
const mzSil = (sg) => { const i = mzSuggestions.indexOf(sg); if (i >= 0) mzSuggestions.splice(i, 1); };
let mzStatus = '';

function mzRender(container, suggestions = mzSuggestions, status = mzStatus) {
  if (!container) return;
  container.textContent = '';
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
        mzSil(sg);
        item.remove();
        return showToast('Bu öneri artık metinle eşleşmiyor (aynı yeri başka bir onay değiştirdi). Gerekirse kontrolü yeniden çalıştır.', 'info');
      }
      const list = mzList().filter((c) => !(c.block === sg.block && c.eski === sg.eski));
      list.push({ block: sg.block, eski: sg.eski, yeni: sg.yeni, kaynak: sg.kaynak, aciklama: sg.aciklama, tarih: new Date().toISOString() });
      mzSave(list);
      mzSil(sg);
      item.remove();
      mzRenderActive(container);
      showToast('Düzeltme uygulandı; cevaplar artık yeni ifadeyi kullanır.', 'ok');
    };
    noBtn.onclick = () => { mzSil(sg); item.remove(); };
    row.appendChild(okBtn);
    row.appendChild(noBtn);
    item.appendChild(row);
    add(item);
  });
  mzRenderActive(container);
}

// "eski" ifade şu anki (düzeltmeler uygulanmış) blok metninde tek bir parça içinde geçiyor mu
function mzApplies(blockId, eski) {
  if (!_MUH || !_MUH.blockFullText) return false;
  return String(_MUH.blockFullText(blockId)).split('\n').some((piece) => piece.includes(eski));
}

// Artık uygulanmayan düzeltmeler (ör. mevzuat modülü güncellenip metin değiştiyse): sırayla, kendisinden
// önceki düzeltmeler uygulanmış metinde "eski" ifade aranır. Sonunda tam liste geri yüklenir.
function mzInactiveSet(list) {
  const out = new Set();
  if (!_MUH || !_MUH.setCorrections || !_MUH.blockFullText) return out;
  try {
    for (let i = 0; i < list.length; i++) {
      _MUH.setCorrections(list.slice(0, i));
      if (!mzApplies(list[i].block, list[i].eski)) out.add(i);
    }
  } finally {
    _MUH.setCorrections(list);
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
  if (mzRunning || !btn || !out) return false;
  if (!_MUH || !_MUH.BLOCKS || !_MUH.blockFullText) return showToast('Mevzuat modülü yüklenemedi.', 'err');
  if (!store.get('gmKey', '')) return showToast('Önce Gemini API anahtarını gir ve kaydet.', 'err');
  // 16 aramalı istek kotayı zorlar: görüşme sırasında canlı cevaplarla yarışmasın
  if (isListening) { showToast('Mevzuat kontrolünü görüşme dışında çalıştır (önce Dinlemeyi durdur).', 'info'); return false; }
  mzRunning = true;
  btn.disabled = true;
  const ids = _MUH.BLOCKS.filter((b) => !b.noCheck).map((b) => b.id); // Excel gibi mevzuat dışı bloklar atlanır
  const suggestions = [];
  const errors = [];
  let checked = 0;
  let bulunan = 0; // kontrol sürerken sonuçlandırılanlar da sayılır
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
      const text = _MUH.blockFullText(id);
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
        const yeni = mzParse(rawOut, id, text);
        suggestions.push(...yeni);
        bulunan += yeni.length;
        checked++;
      } catch (err) {
        errors.push(`${title}: ${err && err.message ? err.message : err}`);
      }
    }
    const done = stopReason || errors.length ? `${checked}/${ids.length} blok kontrol edildi` : `${ids.length} blok kontrol edildi`;
    const status = suggestions.length
      ? `${done}: ${suggestions.length} öneri. Kaynağı inceleyip onayla ya da reddet.`
      : bulunan ? `${done}: bulunan önerilerin hepsini sonuçlandırdın.` : `${done}: düzeltme önerisi yok.`;
    mzStatus = (stopReason ? stopReason + '\n' : '') + status + (errors.length ? `\nKontrol edilemeyen: ${errors.join(' | ')}` : '');
    mzRender(out, suggestions, mzStatus);
    return checked > 0 && !stopReason; // hiçbir istek tamamlanmadıysa kontrol yapılmamıştır; kısmi hatada toplanan öneriler durur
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
  try { renderSectorPanel(); } catch (err) { console.warn('[Sektör]', err); }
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
  // Gün gün eğilim: yalnız süreler kovalara sayılır, soru ve cevap saklanmaz (renderer/gecikme.js)
  if (typeof window !== 'undefined' && typeof window.gecikmeKaydi === 'function') window.gecikmeKaydi(latencyLog[latencyLog.length - 1]);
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
    stt: st('stt'), local: st('local'), modelTTFT: st('modelTTFT'), first: st('first'), total: st('total'),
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
  const first = s.modelTTFT?.med ?? s.first.med;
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
    renkliYaz(body, `${cfgLine}${cfgLine ? '\n' : ''}Henüz ölçüm yok. Canlı cevaplar geldikçe burada STT, ilk kelime ve bitiş süreleri birikir.`);
    return;
  }
  const row = (label, st, good, mid) => `${label.padEnd(12, ' ')} medyan <span class="${latCls(st.med, good, mid)}">${latFmt(st.med)}</span> · p90 <span class="${latCls(st.p90, good, mid)}">${latFmt(st.p90)}</span>`;
  const models = Object.entries(s.models).sort((a, b) => b[1] - a[1]).map(([m, c]) => `${escapeText(m)} ×${c}`).join(', ') || '-';
  const last = latencyLog.slice(-5).reverse().map((x) => {
    const t = new Date(x.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (x.failed) return `${t}  <span class="bad">${x.failed === 'timeout' ? 'zaman aşımı' : 'hata'}</span>`;
    return `${t}  STT ${latFmt(x.stt)} · yerel ${latFmt(x.local)} · model ${latFmt(x.modelTTFT)} · ilk ${latFmt(x.first)} · bitiş ${latFmt(x.total)}${x.spec ? ' · ön-hazır' : ''}${x.fallback ? ' · yedek' : ''}`;
  }).join('\n');
  renkliYaz(body, [
    cfgLine,
    ...(mixed ? ['<span class="mid">Ölçümler farklı ses ayarlarıyla alınmış; karşılaştırma için Sıfırla\'ya basıp yeniden ölç.</span>'] : []),
    `${s.n} cevap · ${s.ok} başarılı${s.timeouts ? ` · ${s.timeouts} zaman aşımı` : ''}${s.errors ? ` · ${s.errors} hata` : ''}`,
    row('STT bekleme', s.stt, 700, 1200),
    row('Yerel analiz', s.local, 50, 150),
    row('Model TTFT', s.modelTTFT, 800, 1500),
    row('İlk görünüm', s.first, 900, 1800),
    row('Toplam', s.total, 3500, 6500),
    'STT son kelimenin ses zamanından (yoksa ilk gözlemden) tetiklemeye kadar ölçülür. İlk görünüm ve toplam STT beklemesini içerir.',
    'Model süresi son istekte ilk metne kadardır. Yerel yanıtlarda boş kalır. Ön istek süreleri çakışabilir.',
    `Ön-hazır (spekülatif): ${s.spec}/${s.ok} · yedek model: ${s.fallback}/${s.ok}`,
    `Modeller: ${models}`,
    `<b>Teşhis:</b> ${escapeText(s.bottleneck)}`,
    '',
    'Son cevaplar:',
    last
  ].join('\n'));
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
    refreshHealth();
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
    default: return st.gelistirme ? `${cur} · ${st.mesaj}: sürüm denetimi yalnız kurulu uygulamada yapılır` : `${cur} · otomatik güncelleme kapalı${st.reason ? ` (${st.reason})` : ''}`;
  }
}

function renderUpdateStatus() {
  const el = $('updateStatus');
  const btn = $('updateInstallBtn');
  if (el) el.textContent = updateStatusText(updState);
  if (btn) btn.style.display = updState && updState.status === 'ready' ? '' : 'none';
  const yuzde = $('updateYuzde');
  if (yuzde) { yuzde.hidden = !updState || updState.status !== 'downloading'; yuzde.value = (updState && updState.percent) || 0; }
  const not = $('updateNot');
  if (not) { not.textContent = (updState && updState.notlar) || ''; not.parentElement.hidden = !not.textContent; }
  guncelleRozeti();
}

// Dişli düğmesindeki nokta: kurulmayı bekleyen sürüm ya da onay bekleyen mevzuat değeri var (ikincisini renderer/guncelleme.js bildirir)
let mevzuatBekliyor = false;
function guncelleRozeti(bekliyor = mevzuatBekliyor) {
  mevzuatBekliyor = bekliyor;
  const r = $('guncelleRozet');
  if (r) r.hidden = !(bekliyor || (updState && updState.status === 'ready'));
}

function onUpdateStatus(st) {
  if (!st || typeof st !== 'object') return;
  updState = st;
  renderUpdateStatus();
  // Görüşme sırasında dikkat dağıtma: bildirim yalnızca dinleme kapalıyken, bir kez
  if (st.status === 'ready' && !updReadyToastShown && !isListening) {
    updReadyToastShown = true;
    showToast(`Yeni sürüm ${st.version || ''} indirildi; uygulamayı kapatınca kurulur (Ayarlar → Yeniden Başlat ve Kur).`, 'info');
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
      if (isListening) { showToast('Önce Dinlemeyi durdur; güncelleme görüşme sırasında kurulmaz.', 'info'); return false; }
      if (typeof flushAllPendingSaves === 'function') flushAllPendingSaves();
      btn.disabled = true;
      let ok = false;
      try { ok = await bridge.invoke('update-install'); } catch {}
      if (!ok) { btn.disabled = false; showToast('Güncelleme şu an kurulamadı; uygulamayı kapatınca otomatik kurulur.', 'info'); }
      return !!ok;
    };
  }
  refreshUpdateStatus();
})();

/* ---------------- 6) Sektör ve rol odaklı muhasebe profili (Şirket Hafızası) ----------------
 * DB: companyProfiles[şirket].{ sector, roleFocus, sectorAccountingBrief, sectorQuestions[], sectorContextEnabled,
 *     sectorManual?, sectorAt } — yalnızca EK alanlar; eski kayıtlar aynen okunur (yoksa boş / bağlam açık sayılır).
 * Kaynak: kayıtlı şirket özeti (companyInfo) + iş ilanı (JD); site yeniden çekilmez.
 * Canlı cevapta YALNIZCA: bağlam açık + özet dolu + teknik/muhasebe sorusu → kısa [SEKTÖR BAĞLAMI] notu.
 * Mevzuat kilidi: tr_muhasebe_2026 yasak kurallarına takılan ya da ERP adı geçen cümle/soru kaydedilmez;
 * canlı istemde referans, mustCodes ve forbid kuralları her zaman mutlak önceliklidir.
 * ------------------------------------------------------------------------------------------ */
const SECTOR_BRIEF_MAX_WORDS = 80;
const SECTOR_Q_MAX = 8;
const SECTOR_LABEL_MAX = 60;
const SECTOR_BLOCK_MAX_CHARS = 650;
const SECTOR_ERP_RE = /\b(?:SAP|Logo|Orka|Luca|Netsis|Mikro|Tiger|Zirve|Paraşüt|Navision|Oracle|NetSuite|Dynamics)\b/;
const SECTOR_EMPTY = { sector: '', roleFocus: '', sectorAccountingBrief: '', sectorQuestions: [] };

// manual: kullanıcının elle yazdığı sektör/rol (varsa model bunları DEĞİŞTİRMEZ)
function sectorPrompt(name, companyInfo, jdText, manual = {}) {
  const ms = String((manual && manual.sector) || '').trim().slice(0, SECTOR_LABEL_MAX);
  const mr = String((manual && manual.roleFocus) || '').trim().slice(0, SECTOR_LABEL_MAX);
  return [
    `"${String(name || '').slice(0, 80)}" şirketinde muhasebe/finans mülakatı hazırlığı. Şirket özeti ve iş ilanından sektör ve rol odaklı muhasebe profili çıkar.`,
    ms ? `SEKTÖR kullanıcı tarafından "${ms}" olarak belirlendi; aynen bunu yaz ve özeti/soruları bu sektöre göre üret.`
      : 'SEKTÖR: kısa etiket (ör. Enerji, İnşaat/Taahhüt, Lojistik, Üretim, E-Ticaret, Perakende, Sağlık, Turizm, SaaS). Holding ya da çok alanlıysa "Genel/Holding" YAZMA; en baskın faaliyet kolunu yaz.',
    mr ? `ROL kullanıcı tarafından "${mr}" olarak belirlendi; aynen bunu yaz.`
      : 'ROL: iş ilanındaki muhasebe odağı (ör. Genel Muhasebe & Vergi, Maliyet Muhasebesi, Proje/Hakediş, Raporlama & Konsolidasyon); ilan yoksa şirket özetinden en olası odağı yaz.',
    'Biçim (yalnızca bu dört bölüm; markdown, yıldız, başlık yok):',
    'SEKTÖR: <etiket>',
    'ROL: <odak>',
    'ÖZET: <60-80 kelime, yoğun Türkçe: bu sektör + rol için kritik TDHP hesapları (3 haneli kodla), istisna/teşvik, dönem sonu ve mutabakat noktaları>',
    'SORULAR:',
    '1. <mülakat öncesi çalışılacak, bu sektör ve role özel muhasebe sorusu>',
    '(toplam 6-8 soru; her biri tek satır ve soru işaretiyle biter)',
    'Kurallar: 2026 Türkiye mevzuatıyla (VUK, KDVK, GVK, KVK, TDHP) çelişme. Emin olmadığın oran, tutar, beyan günü ve kanun maddesi numarası YAZMA; ilkeyi anlat. ERP/yazılım adı verme.',
    ms ? '' : 'Sektör metinden hiç anlaşılmıyorsa YALNIZCA "SEKTÖR: YOK" yaz.',
    '',
    `ŞİRKET ÖZETİ:\n${String(companyInfo || '').trim().slice(0, 1500) || '-'}`,
    '',
    `İŞ İLANI:\n${String(jdText || '').trim().slice(0, 2000) || '-'}`
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n');
}

function sectorWords(s) {
  return String(s || '').split(/\s+/).filter(Boolean).length;
}

// Yasak (yanlış mevzuat) ya da ERP adı içeren cümleleri at; bütün cümlelerle ≤ 80 kelimeye indir
function sanitizeSectorBrief(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const allIds = _MUH && Array.isArray(_MUH.BLOCKS) ? _MUH.BLOCKS.map((b) => b.id) : [];
  const sentences = flat.split(/(?<=[.!?])\s+/).filter(Boolean);
  const keep = sentences.filter((sn) => !SECTOR_ERP_RE.test(sn) && !(_MUH && _MUH.findForbidden && _MUH.findForbidden(sn, allIds).length));
  const out = [];
  let words = 0;
  for (const sn of keep) {
    const w = sectorWords(sn);
    if (words + w > SECTOR_BRIEF_MAX_WORDS) break;
    out.push(sn);
    words += w;
  }
  if (!out.length && keep.length) {
    const cut = keep[0].split(/\s+/).slice(0, SECTOR_BRIEF_MAX_WORDS).join(' ').replace(/[,;:]$/, '');
    return /[.!?]$/.test(cut) ? cut : cut + '.';
  }
  return out.join(' ');
}

function cleanSectorLabel(v) {
  const s = String(v || '').replace(/\*\*|__/g, '').replace(/[.;:]+$/, '').replace(/\s+/g, ' ').trim().slice(0, SECTOR_LABEL_MAX);
  return /^(?:yok|none|null|belirsiz|bilinmiyor|tespit edilemedi|-+)$/i.test(s) ? '' : s;
}

function cleanSectorQuestions(list) {
  const qs = [];
  const seen = new Set();
  for (const rawQ of Array.isArray(list) ? list : []) {
    const q = String(rawQ || '').replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s*/, '').replace(/\s+/g, ' ').trim();
    if (q.length < 12 || q.length > 220 || !/\?$/.test(q) || SECTOR_ERP_RE.test(q)) continue;
    const k = q.toLocaleLowerCase('tr-TR');
    if (seen.has(k)) continue;
    seen.add(k);
    qs.push(q);
    if (qs.length === SECTOR_Q_MAX) break;
  }
  return qs;
}

// Gemini çıktısı (metin ya da JSON) → { sector, roleFocus, sectorAccountingBrief, sectorQuestions }; sektör yoksa hepsi boş
function parseSectorProfile(raw) {
  const src = String(raw || '').replace(/\r/g, '');
  const jm = src.match(/\{[\s\S]*\}/);
  if (jm) {
    let j = null;
    try { j = JSON.parse(jm[0]); } catch {}
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      const sector = cleanSectorLabel(j.sector || j.sektor || j['sektör']);
      if (!sector) return { ...SECTOR_EMPTY, sectorQuestions: [] };
      return {
        sector,
        roleFocus: cleanSectorLabel(j.roleFocus || j.rol || j.role),
        sectorAccountingBrief: sanitizeSectorBrief(j.sectorAccountingBrief || j.brief || j.ozet || j['özet']),
        sectorQuestions: cleanSectorQuestions(j.sectorQuestions || j.questions || j.sorular)
      };
    }
  }
  const lines = src.replace(/\*\*|__/g, '').split('\n');
  const head = (re) => lines.findIndex((l) => re.test(l));
  const strip = (l, re) => l.replace(re, '');
  const SEC = /^\s*(?:•\s*)?SEKT[ÖO]R\s*:\s*/i;
  const ROL = /^\s*(?:•\s*)?ROL(?:\s*ODA[ĞG]I)?\s*:\s*/i;
  const OZ = /^\s*(?:•\s*)?[ÖO]ZET\s*:\s*/i;
  const SOR = /^\s*(?:•\s*)?SORULAR\s*:\s*/i;
  const iSec = head(SEC);
  const sector = iSec === -1 ? '' : cleanSectorLabel(strip(lines[iSec], SEC));
  if (!sector) return { ...SECTOR_EMPTY, sectorQuestions: [] };
  const iRol = head(ROL);
  const iBrief = head(OZ);
  const iQ = head(SOR);
  const briefEnd = [iQ, iRol].filter((i) => i > iBrief).sort((a, b) => a - b)[0] || lines.length;
  return {
    sector,
    roleFocus: iRol === -1 ? '' : cleanSectorLabel(strip(lines[iRol], ROL)),
    sectorAccountingBrief: iBrief === -1 ? '' : sanitizeSectorBrief([strip(lines[iBrief], OZ), ...lines.slice(iBrief + 1, briefEnd)].join(' ')),
    sectorQuestions: iQ === -1 ? [] : cleanSectorQuestions([strip(lines[iQ], SOR), ...lines.slice(iQ + 1)])
  };
}

/*
 * companyProfiles[ad] için birleştirilecek yama. Diğer alanlar (companyInfo, URL'ler) saveCompanyProfile ile korunur.
 * - Elle yazılan sektör/rol model çıktısının önüne geçer (yanlış tespit koruması).
 * - sectorContextEnabled: kullanıcının seçimi korunur; ilk üretimde true.
 */
function mergeSectorProfile(existing, parsed, manual = {}) {
  const ex = existing && typeof existing === 'object' ? existing : {};
  const p = parsed && typeof parsed === 'object' ? parsed : {};
  const ms = cleanSectorLabel(manual && manual.sector);
  const mr = cleanSectorLabel(manual && manual.roleFocus);
  const sector = ms || cleanSectorLabel(p.sector);
  const has = !!sector;
  return {
    sector,
    roleFocus: has ? (mr || cleanSectorLabel(p.roleFocus)) : '',
    sectorAccountingBrief: has ? String(p.sectorAccountingBrief || '') : '',
    sectorQuestions: has && Array.isArray(p.sectorQuestions) ? p.sectorQuestions.slice(0, SECTOR_Q_MAX).map(String) : [],
    sectorContextEnabled: typeof ex.sectorContextEnabled === 'boolean' ? ex.sectorContextEnabled : true,
    sectorManual: !!ms,
    sectorAt: Date.now()
  };
}

// Geriye uyumluluk: eski kayıt (alan yok) → boş; sectorContextEnabled yoksa açık sayılır
function sectorContextOn(profile) {
  const p = profile && typeof profile === 'object' ? profile : {};
  return p.sectorContextEnabled !== false && !!String(p.sector || '').trim() && !!String(p.sectorAccountingBrief || '').trim();
}

// Canlı istem notu: şartlar sağlanmazsa '' (0 ek token). Referanstan SONRA eklenir ve ona tabidir.
function sectorContextBlock(profile, isEn = false) {
  if (!sectorContextOn(profile)) return '';
  const sector = String(profile.sector).trim();
  const role = String(profile.roleFocus || '').trim();
  const brief = String(profile.sectorAccountingBrief).replace(/\s+/g, ' ').trim().slice(0, SECTOR_BLOCK_MAX_CHARS);
  const label = role ? `${sector} · ${role}` : sector;
  const rule = isEn
    ? 'Light background only (Turkish notes). The reference, ZORUNLU codes and forbidden-claim rules above ALWAYS take absolute priority. Use this ONLY if directly relevant to the question, as at most 1 short example/emphasis; never force it into unrelated general tax questions. Do not exceed the 65-85 word limit.'
    : 'Yalnızca hafif arka plan. Yukarıdaki referans, ZORUNLU kodlar ve yasak (forbid) kuralları DAİMA mutlak önceliklidir. Bunu YALNIZCA soruyla doğrudan ilgiliyse en fazla 1 kısa örnek/vurgu olarak kullan; alakasız genel vergi sorularına zorla sokma. 65-85 kelime tavanını aşma.';
  return `[SEKTÖR BAĞLAMI] ${label} — ${rule}\n${brief}\n`;
}

/* Arayüz: Ayarlar → Şirket Hafızası (JD kutusunun altına JS ile eklenir; yalnızca createElement/textContent, HTML/CSP değişmez) */
const sectorBusy = {};

function sectorTargetName() {
  return typeof profileTargetName === 'function' ? profileTargetName() : '';
}

function sectorProfileOf(name) {
  return name && typeof getCompanyProfile === 'function' ? getCompanyProfile(name) : {};
}

function sectorSourceTexts(name) {
  const cp = sectorProfileOf(name);
  const saved = typeof getProfilesObj === 'function' ? getProfilesObj()[name] : '';
  const live = name === sectorTargetName() && _hasDOM && $('jdText') ? $('jdText').value.trim() : '';
  return { info: String(cp.companyInfo || '').trim(), jd: String(live || (typeof saved === 'string' ? saved : '') || '').trim() };
}

// manual: { sector, roleFocus } — panelde elle yazılanlar (yanlış tespit düzeltmesi); otomatik akışta boş
function refreshSectorProfile(name, { silent = false, manual = {} } = {}) {
  const say = (m, t) => { if (!silent && typeof showToast === 'function') showToast(m, t); };
  if (!name) { say('Önce Şirket Adı alanını doldur.', 'err'); return Promise.resolve(null); }
  if (!store.get('gmKey', '')) { say('Önce Gemini API anahtarını gir.', 'err'); return Promise.resolve(null); }
  const src = sectorSourceTexts(name);
  const ms = cleanSectorLabel(manual.sector);
  if (!src.info && !src.jd && !ms) { say('Önce "Bilgileri Çek" veya "İlanı Çek" ile şirket/ilan metni ekle ya da sektörü elle yaz.', 'err'); return Promise.resolve(null); }
  if (sectorBusy[name]) return sectorBusy[name];
  const signal = typeof profileLife !== 'undefined' ? profileLife.signal : null;
  sectorBusy[name] = (async () => {
    try {
      const { text } = await geminiGenerateText({
        timeoutMs: 30000, background: true,
        body: { contents: [{ parts: [{ text: sectorPrompt(name, src.info, src.jd, manual) }] }], generationConfig: { maxOutputTokens: 1024, temperature: 0.2 } }
      });
      if (signal?.aborted) return null;
      const patch = mergeSectorProfile(sectorProfileOf(name), parseSectorProfile(text), manual);
      saveCompanyProfile(name, patch);
      if (typeof showToast === 'function' && (!silent || patch.sector)) {
        showToast(patch.sector
          ? `Sektör profili kaydedildi: ${name} → ${patch.sector}${patch.roleFocus ? ' · ' + patch.roleFocus : ''} (${patch.sectorQuestions.length} soru)`
          : 'Sektör tespit edilemedi; sektör alanları boş bırakıldı. Sektörü elle yazıp "Profili Yenile"ye basabilirsin.', patch.sector ? 'ok' : 'info');
      }
      return patch;
    } catch (err) {
      if (signal?.aborted) return null;
      say('Sektör profili oluşturulamadı: ' + (err && err.message ? err.message : err), 'err');
      return null;
    } finally {
      delete sectorBusy[name];
      renderSectorPanel();
    }
  })();
  renderSectorPanel();
  return sectorBusy[name];
}

function askSectorQuestion(q) {
  if (typeof generateAnswer !== 'function') return;
  if (typeof settingsDiv !== 'undefined' && settingsDiv) settingsDiv.style.display = 'none';
  generateAnswer(q, true); // mevcut manuel soru akışı (kart, teleprompter, mevzuat kilitleri aynen)
}

function ensureSectorPanel() {
  let el = $('sectorPanel');
  if (el) return el;
  const jd = $('jdText');
  if (!jd || !jd.parentElement) return null;
  el = document.createElement('div');
  el.id = 'sectorPanel';
  el.className = 'mz-item';
  jd.parentElement.insertBefore(el, jd.nextSibling);
  return el;
}

function sectorEl(tag, props = {}, style = '') {
  const e = document.createElement(tag);
  Object.assign(e, props);
  if (style) e.style.cssText = style;
  return e;
}

function renderSectorPanel() {
  if (!_hasDOM) return;
  const el = ensureSectorPanel();
  if (!el) return;
  const name = sectorTargetName();
  const p = sectorProfileOf(name);
  const busy = !!(name && sectorBusy[name]);
  el.textContent = '';

  const title = sectorEl('span', { className: 'hint' });
  title.textContent = !name ? 'Sektör ve rol profili: önce Şirket Adı gir.'
    : busy ? `Sektör profili hazırlanıyor (${name})...`
      : p.sector ? 'Sektör ve rol profili (yanlışsa düzelt, "Profili Yenile"ye bas):' : 'Sektör profili yok — Bilgileri Çek / İlanı Çek sonrası otomatik oluşur ya da sektörü yazıp "Profili Yenile"ye bas.';
  el.appendChild(title);

  const row = sectorEl('div', {}, 'display:flex; align-items:center; gap:6px;');
  const secIn = sectorEl('input', { id: 'sectorInput', placeholder: 'Sektör (ör. Lojistik)', value: p.sector || '', maxLength: SECTOR_LABEL_MAX, disabled: !name || busy }, 'flex:1; min-width:0;');
  const roleIn = sectorEl('input', { id: 'roleFocusInput', placeholder: 'Rol odağı (ör. Genel Muhasebe & Vergi)', value: p.roleFocus || '', maxLength: SECTOR_LABEL_MAX, disabled: !name || busy }, 'flex:1; min-width:0;');
  secIn.title = 'Yanlış tespit edildiyse düzelt. Özet ve sorular için "Profili Yenile"ye bas.';
  roleIn.title = 'İlandaki muhasebe odağı; elle düzeltebilirsin.';
  const saveLabels = () => {
    if (!name) return;
    const cur = sectorProfileOf(name);
    const s = cleanSectorLabel(secIn.value);
    const r = cleanSectorLabel(roleIn.value);
    if (s === (cur.sector || '') && r === (cur.roleFocus || '')) return;
    // Sektör değişince eski özet/sorular yeni sektöre ait değildir → bağlama girmesin, yenilenene kadar boş
    const sectorChanged = s !== (cur.sector || '');
    saveCompanyProfile(name, { sector: s, roleFocus: r, sectorManual: !!s, ...(sectorChanged ? { sectorAccountingBrief: '', sectorQuestions: [] } : {}) });
    if (sectorChanged && typeof showToast === 'function') showToast(s ? `Sektör "${s}" olarak kaydedildi. Özet ve sorular için "Profili Yenile"ye bas.` : 'Sektör temizlendi; canlı cevaba sektör bağlamı eklenmez.', 'info');
    renderSectorPanel();
  };
  secIn.addEventListener('change', saveLabels);
  roleIn.addEventListener('change', saveLabels);
  const btn = sectorEl('button', { className: 'teal', textContent: busy ? 'Hazırlanıyor...' : 'Profili Yenile', disabled: !name || busy });
  btn.title = 'Şirket özeti + iş ilanından (ve elle yazdığın sektör/rol ile) 60-80 kelimelik özet ve 6-8 soru üretir (1 Gemini isteği).';
  btn.onclick = () => refreshSectorProfile(name, { manual: { sector: secIn.value, roleFocus: roleIn.value } }).then((p) => !!p); // null: yapılamadı
  row.append(secIn, roleIn, btn);
  el.appendChild(row);

  const lab = sectorEl('label', { className: 'chk' });
  const chk = sectorEl('input', { type: 'checkbox', id: 'sectorCtxChk', checked: p.sectorContextEnabled !== false, disabled: !name });
  chk.onchange = () => {
    if (!name) return;
    saveCompanyProfile(name, { sectorContextEnabled: chk.checked });
    if (typeof showToast === 'function') showToast(chk.checked ? 'Canlı teknik cevaplarda sektör bağlamı AÇIK.' : 'Sektör bağlamı KAPALI: canlı istemine hiçbir şey eklenmez.', 'info');
  };
  lab.title = 'Açıkken yalnızca teknik/muhasebe sorularında kısa bir sektör notu eklenir; İK sorularına hiç eklenmez.';
  lab.append(chk, document.createTextNode(' Canlı cevapta sektör bağlamı'));
  el.appendChild(lab);

  if (p.sectorAccountingBrief) {
    el.appendChild(sectorEl('div', { className: 'hint', textContent: p.sectorAccountingBrief }, 'color:var(--yazi-2);'));
  }
  const qs = Array.isArray(p.sectorQuestions) ? p.sectorQuestions : [];
  if (qs.length) {
    el.appendChild(sectorEl('span', { className: 'hint', textContent: `Mülakat öncesi çalış (${qs.length} soru) — tıkla, hemen cevaplat:` }));
    qs.forEach((q) => {
      const b = sectorEl('button', { textContent: q, title: 'Ayarlar kapanır ve bu soru manuel soru akışıyla cevaplanır.' }, 'text-align:left; white-space:normal; font-size:11px; padding:3px 6px;');
      b.onclick = () => askSectorQuestion(q);
      el.appendChild(b);
    });
  }
}

if (_hasDOM) (() => {
  const nameEl = $('companyName');
  if (nameEl) nameEl.addEventListener('change', () => renderSectorPanel());
  const sel = $('profileSelect');
  if (sel) sel.addEventListener('change', () => setTimeout(renderSectorPanel, 0));
  renderSectorPanel();
})();

/* ---------------- 7) Sağ tık düzen menüsü (Kes / Kopyala / Yapıştır / Tümünü Seç) ----------------
 * Yazı yazılabilen her alanda (input, textarea, contenteditable) sağ tık menüsü; seçili cevap metninde "Kopyala".
 * Menü pencerenin İÇİNDE çizilir → gizlilik (setContentProtection) korunur, ekran paylaşımında görünmez.
 * Komutlar main'de webContents.cut/copy/paste/selectAll ile yerel çalışır: yapıştırma normal yazım gibi
 * 'input' olayı üretir (kayıt/otomatik kaydetme akışları aynen çalışır). Şifre alanında Kes/Kopyala kapalı.
 */
const EDIT_TEXT_TYPES = new Set(['text', 'search', 'url', 'email', 'password', 'tel', 'number']);

// Saf model (test edilir): ctx { editable, readOnly, password, hasSelection, pageSelection } → menü öğeleri
function editMenuModel(ctx) {
  const c = ctx || {};
  if (c.editable) {
    const ro = !!c.readOnly;
    const secret = !!c.password;
    const sel = !!c.hasSelection;
    return [
      { cmd: 'cut', label: 'Kes', enabled: !ro && !secret && sel },
      { cmd: 'copy', label: 'Kopyala', enabled: !secret && sel },
      { cmd: 'paste', label: 'Yapıştır', enabled: !ro },
      { sep: true },
      { cmd: 'selectAll', label: 'Tümünü Seç', enabled: true }
    ];
  }
  if (c.pageSelection) return [{ cmd: 'copy', label: 'Kopyala', enabled: true }];
  return [];
}

function editableTarget(t) {
  const el = t && typeof t.closest === 'function' ? t.closest('input, textarea, [contenteditable]') : null;
  if (!el || el.disabled) return null;
  if (el.tagName === 'INPUT' && !EDIT_TEXT_TYPES.has(String(el.type || 'text').toLowerCase())) return null;
  if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && !el.isContentEditable) return null;
  return el;
}

function fieldHasSelection(el) {
  try {
    if (typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') return el.selectionStart !== el.selectionEnd;
  } catch { /* number alanı seçim API'si desteklemez */ }
  const s = window.getSelection ? window.getSelection() : null;
  return !!(s && !s.isCollapsed && s.anchorNode && el.contains(s.anchorNode));
}

let editMenuEl = null;
let editMenuOpenedAt = 0;

function closeEditMenu() {
  if (!editMenuEl) return;
  editMenuEl.remove();
  editMenuEl = null;
}

function openEditMenu(x, y, items) {
  closeEditMenu();
  const m = document.createElement('div');
  m.id = 'editMenu';
  m.setAttribute('role', 'menu');
  m.style.cssText = 'position:fixed; left:0; top:0; z-index:2147483647; min-width:150px; padding:4px 0; background:var(--y3); border:1px solid var(--cizgi-2); border-radius:8px; box-shadow:0 8px 24px rgba(0,0,0,.5); font-size:12px; -webkit-app-region:no-drag; user-select:none;';
  for (const it of items) {
    if (it.sep) {
      const hr = document.createElement('div');
      hr.style.cssText = 'height:1px; margin:4px 0; background:var(--cizgi-2);';
      m.appendChild(hr);
      continue;
    }
    const b = document.createElement('div');
    b.setAttribute('role', 'menuitem');
    b.dataset.cmd = it.cmd;
    b.textContent = it.label;
    b.style.cssText = 'padding:5px 14px; cursor:default; white-space:nowrap; color:' + (it.enabled ? 'var(--yazi)' : 'var(--yazi-3)') + ';';
    if (it.enabled) {
      b.addEventListener('mouseenter', () => { b.style.background = 'var(--vurgu)'; });
      b.addEventListener('mouseleave', () => { b.style.background = ''; });
      b.addEventListener('click', () => {
        closeEditMenu();
        window.copilot.send('edit-cmd', it.cmd);
      });
    } else {
      b.setAttribute('aria-disabled', 'true');
    }
    m.appendChild(b);
  }
  m.addEventListener('mousedown', (e) => e.preventDefault()); // odak ve seçim yazı alanında kalsın
  m.addEventListener('contextmenu', (e) => e.preventDefault());
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(2, Math.min(x, window.innerWidth - r.width - 2)) + 'px';
  m.style.top = Math.max(2, Math.min(y, window.innerHeight - r.height - 2)) + 'px';
  editMenuEl = m;
  editMenuOpenedAt = Date.now();
}

if (_hasDOM && window.copilot && !window.copilot.mobil && typeof window.copilot.send === 'function') (() => { // PWA: Android'in kendi seçim menüsü
  document.addEventListener('contextmenu', (e) => {
    if (editMenuEl && editMenuEl.contains(e.target)) return;
    const el = editableTarget(e.target);
    let items;
    if (el) {
      // preventScroll: kısmen görünen alana odaklanınca sayfa kaymasın (kayma 'scroll' ile menüyü hemen kapatıyordu)
      if (document.activeElement !== el) { try { el.focus({ preventScroll: true }); } catch { /* yoksay */ } }
      // API anahtarı kutusu göz simgesiyle açılmış olsa da (type=text) Kes/Kopyala kapalı kalır; Yapıştır açık
      const secret = el.tagName === 'INPUT' && (el.type === 'password' || (el.dataset && el.dataset.secret === '1'));
      items = editMenuModel({ editable: true, readOnly: !!el.readOnly, password: secret, hasSelection: fieldHasSelection(el) });
    } else {
      const s = window.getSelection ? String(window.getSelection()) : '';
      items = editMenuModel({ pageSelection: !!s.trim() });
    }
    if (!items.length) { closeEditMenu(); return; }
    e.preventDefault();
    openEditMenu(e.clientX, e.clientY, items);
  });
  document.addEventListener('mousedown', (e) => { if (editMenuEl && !editMenuEl.contains(e.target)) closeEditMenu(); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editMenuEl) { closeEditMenu(); e.stopPropagation(); e.preventDefault(); }
  }, true);
  window.addEventListener('blur', closeEditMenu);
  window.addEventListener('resize', closeEditMenu);
  // Sağ tıkla odaklanan, kısmen görünen alanı tarayıcı kaydırır; bu açılış kaymasında menü kapanmasın (300 ms)
  document.addEventListener('scroll', () => { if (editMenuEl && Date.now() - editMenuOpenedAt < 300) return; closeEditMenu(); }, true);
})();

if (typeof module === 'object' && module.exports) {
  module.exports = {
    trNumWordsToDigits, pickStarStory, summaryTechSection, shortQ, escapeText, provaFormat,
    mzParse, mzPrompt, latPct, latencyStats, latBottleneck, latFmt, updateStatusText,
    sectorPrompt, sanitizeSectorBrief, parseSectorProfile, mergeSectorProfile, sectorContextOn, sectorContextBlock,
    editMenuModel
  };
}
