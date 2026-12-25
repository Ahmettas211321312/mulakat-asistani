/*
 * Copilot PRO — "Cevap Düzenle & Hatırla" (kayıtlı düzeltmeler) mantığı — saf modül, ağ/DOM yok
 *
 * - Kayıt: { id, q, norm, toks, lock, calSig, calcSig, a, isEn, cardType, badge, ts, uses }
 * - Eşleşme: normalize metin aynıysa ya da (≥ 2 içerik kelimesi) her iki yöndeki TÜM içerik kelimeleri birbirine
 *   eşleşiyorsa (aynı kelime, 1 harf yazım farkı ya da ek farkı: "kapnış"~"kapanış", "yaparsın"~"yaparsınız").
 *   Dolgu kelimeleri ("peki", "şey", "mı", "can you") ve noktalama yok sayılır. Eşleşmeyen tek kelime bile ("değil",
 *   "satış"↔"alış") reddeder.
 * - GÜVENLİK KİLİDİ: sayılar/tutarlar/oranlar/yıllar, sıra sayıları ("birinci", "1."), ay adları, çeyrek ("Q1"),
 *   sayı kelimeleri ve para birimleri birebir aynı olmalı; ayrıca hesap.js'in hesap (compute) ve takvim (deadlineFor)
 *   sonucu kayıt anındakiyle aynı olmalı (ör. yılı belirtilmemiş dönem bugün başka yıla düşüyorsa getirmez).
 * Tarayıcıda window.DUZELTME, Node'da module.exports.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DUZELTME = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_ITEMS = 300;
  const MAX_ANSWER_CHARS = 4000;
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  function fold(s) { return String(s || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]); }

  // Normalize: küçük harf + Türkçe katlama + noktalama/kesme → boşluk
  function normQ(q) {
    return fold(q).replace(/[’'`´]/g, ' ').replace(/[^a-z0-9%₺$€£\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const FILLERS = new Set([
    'peki', 'sey', 'yani', 'acaba', 'e', 'ee', 'eee', 'hmm', 'hm', 'im', 'bana', 'biraz', 'lutfen', 'sizce', 'size', 'sence', 'sana',
    'mi', 'mu', 'misin', 'misiniz', 'musun', 'musunuz', 'da', 'de', 'ki', 've', 'bir', 'bize', 'hani', 'evet', 'tamam', 'pekala',
    'um', 'uh', 'so', 'well', 'okay', 'ok', 'please', 'can', 'could', 'would', 'you', 'tell', 'me', 'us', 'the', 'a', 'an', 'just', 'kindly',
    'maybe', 'actually', 'basically', 'like', 'and', 'right', 'now'
  ]);
  // Sayı/dönem anlamı taşıyan kelimeler: içerik eşleşmesinde değil, KİLİTTE birebir aranır
  const LOCK_WORDS = new Set([
    'iki', 'uc', 'dort', 'bes', 'alti', 'yedi', 'sekiz', 'dokuz', 'on', 'yirmi', 'otuz', 'kirk', 'elli', 'altmis', 'yetmis', 'seksen', 'doksan',
    'yuz', 'bin', 'milyon', 'milyar', 'yarim', 'birinci', 'ikinci', 'ucuncu', 'dorduncu', 'besinci', 'altinci', 'ilk',
    'ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik',
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'twenty', 'hundred', 'thousand', 'million', 'billion', 'half',
    'first', 'second', 'third', 'fourth', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
    'november', 'december', 'q1', 'q2', 'q3', 'q4',
    'tl', 'try', 'lira', 'usd', 'dolar', 'dollar', 'eur', 'euro', 'avro', 'gbp', 'sterlin', 'pound', '₺', '$', '€', '£'
  ]);
  // Ekli ay/sayı kelimeleri de kilide girer: "martta", "mayısın", "birincisi"
  const LOCK_STEMS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik',
    'birinci', 'ikinci', 'ucuncu', 'dorduncu', 'milyon', 'milyar', 'dolar', 'euro', 'avro', 'sterlin'];

  function lockWordOf(t) {
    if (LOCK_WORDS.has(t)) return t;
    const stem = LOCK_STEMS.find((s) => t.startsWith(s) && t.length - s.length <= 4);
    return stem || '';
  }

  // Sayı normalizasyonu: "100.000" → 100000, "1,5" → 1.5, "35.20" → 35.2 ; diğerleri metin olarak
  function normNumber(raw) {
    const s = String(raw);
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return String(Number(s.replace(/\./g, '').replace(',', '.')));
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return 'x' + s; // belirsiz (EN binlik / TR ondalık) → olduğu gibi
    if (/^\d+[.,]\d+$/.test(s)) return String(Number(s.replace(',', '.')));
    return String(Number(s));
  }

  // Kilit imzası: sıralı sayı + sayı/dönem/para kelimeleri listesi
  function lockSignature(q) {
    const raw = String(q || '');
    const nums = (raw.match(/\d+(?:[.,]\d+)*/g) || []).map(normNumber);
    const symbols = (raw.match(/[₺$€£%]/g) || []).filter((c) => c !== '%');
    const words = normQ(raw).split(' ').filter(Boolean).map(lockWordOf).filter(Boolean);
    const qs = (fold(raw).match(/\bq[1-4]\b/g) || []);
    return [...nums, ...symbols, ...words, ...qs].sort().join('|');
  }

  function contentTokens(q) {
    return normQ(q).split(' ').filter((t) => t && !FILLERS.has(t) && !/^\d/.test(t) && !lockWordOf(t));
  }

  function lev(a, b, max = 2) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      let diag = prev[0];
      prev[0] = i;
      let rowMin = prev[0];
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
        diag = tmp;
        if (prev[j] < rowMin) rowMin = prev[j];
      }
      if (rowMin > max) return max + 1;
    }
    return prev[b.length];
  }

  // Kelime eşleşmesi: aynı / 1 harf yazım farkı (≥ 4 harf) / ek farkı (≥ 5 harf kök, ≤ 3 harf ek)
  function tokMatch(a, b) {
    if (a === b) return true;
    if (a.length >= 4 && b.length >= 4 && lev(a, b, 1) <= 1) return true;
    const [s, l] = a.length <= b.length ? [a, b] : [b, a];
    return s.length >= 5 && l.startsWith(s) && l.length - s.length <= 3;
  }

  function allMatched(xs, ys) { return xs.every((x) => ys.some((y) => tokMatch(x, y))); }

  // Metin benzerliği (kilitten bağımsız): aynı normalize metin ya da iki yönde tüm içerik kelimeleri eşleşir
  function similar(q1, q2) {
    const n1 = normQ(q1);
    const n2 = normQ(q2);
    if (!n1 || !n2) return false;
    if (n1 === n2) return true;
    const t1 = contentTokens(q1);
    const t2 = contentTokens(q2);
    if (t1.length < 2 || t2.length < 2) return false;
    return allMatched(t1, t2) && allMatched(t2, t1);
  }

  // hesap.js imzaları: hesap sonucu ve takvimin kesin son günü (bugüne göre)
  function calcSignature(q, H, isEn) {
    try { const r = H && H.compute ? H.compute(q, { isEn: !!isEn }) : null; return r ? `${r.kind}:${JSON.stringify(r.values)}` : ''; } catch { return ''; }
  }
  function calSignature(q, H, now, isEn) {
    try { const r = H && H.deadlineFor ? H.deadlineFor(q, now || new Date(), !!isEn) : null; return r ? `${r.type}:${r.final}` : ''; } catch { return ''; }
  }

  function makeEntry(q, a, meta = {}, H = null, now = new Date()) {
    const question = String(q || '').trim();
    const answer = String(a || '').trim().slice(0, MAX_ANSWER_CHARS);
    if (!question || !answer) return null;
    const isEn = !!meta.isEn;
    return {
      id: meta.id || `e${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      ...(meta.companyKey && meta.identityVersion ? { companyKey: meta.companyKey, identityVersion: meta.identityVersion } : {}),
      q: question.slice(0, 600),
      norm: normQ(question),
      lock: lockSignature(question),
      calcSig: calcSignature(question, H, isEn),
      calSig: calSignature(question, H, now, isEn),
      a: answer,
      isEn,
      cardType: meta.cardType || 'tech',
      badge: meta.badge || '',
      ts: now.getTime(),
      uses: 0
    };
  }

  function sanitizeList(list) {
    return (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object' && typeof x.q === 'string' && typeof x.a === 'string' && x.q && x.a);
  }

  // Kilit + hesap/takvim imzası aynı mı? (kayıt güvenle yeniden kullanılabilir mi)
  function lockOk(entry, q, H, now, isEn) {
    if ((entry.lock || '') !== lockSignature(q)) return false;
    if ((entry.calcSig || '') !== calcSignature(q, H, isEn)) return false;
    if ((entry.calSig || '') !== calSignature(q, H, now, isEn)) return false;
    return true;
  }

  // Aynı soru tekrar düzenlenirse üzerine yazar (benzer + aynı kilit); en yeni başta, en çok MAX_ITEMS
  function sameScope(a, b) {
    return (a.companyKey || '') === (b.companyKey || '') && (a.identityVersion || '') === (b.identityVersion || '');
  }
  function upsert(list, entry) {
    const items = sanitizeList(list);
    if (!entry) return items;
    const idx = items.findIndex((x) => sameScope(x, entry) && (x.id === entry.id || (x.lock === entry.lock && similar(x.q, entry.q))));
    const next = idx >= 0 ? items.filter((_, i) => i !== idx) : items.slice();
    const keep = idx >= 0 ? { ...entry, id: items[idx].id, uses: items[idx].uses || 0 } : entry;
    return [keep, ...next].slice(0, MAX_ITEMS);
  }

  function remove(list, id) { return sanitizeList(list).filter((x) => x.id !== id); }

  // Yeni soru için güvenle getirilebilecek kayıt; yoksa null
  function find(list, q, opts = {}) {
    const items = sanitizeList(list);
    const question = String(q || '').trim();
    if (!question || !items.length) return null;
    const now = opts.now || new Date();
    const H = opts.H || null;
    for (const e of items) {
      if (!sameScope(e, opts)) continue;
      if (!similar(e.q, question)) continue;
      if (!lockOk(e, question, H, now, e.isEn)) continue;
      return e;
    }
    return null;
  }

  // Kart üzerindeki "Kaydı Sil" için: bu soruya ait kayıt (kilit dahil) — find ile aynı kural
  function findForQuestion(list, q, opts = {}) { return find(list, q, opts); }

  return { sameScope, normQ, contentTokens, lockSignature, similar, tokMatch, makeEntry, upsert, remove, find, findForQuestion, sanitizeList, MAX_ITEMS };
}));
