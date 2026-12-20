/*
 * Copilot PRO — Deterministik hesap motoru ve beyan takvimi (sıfır API çağrısı)
 *
 * Ö3 compute(soru): YALNIZCA soruda net tutar/oran geçtiğinde çalışır; belirsizlikte null döner (yanlış sayı üretmez).
 *    - KDV (+ tevkifat X/10) — tek TL tutarı + tek KDV oranı (%1/%10/%20) şart; alış/satış kelimesi varsa yevmiye
 *    - Kur farkı — tek döviz tutarı + iki kur şart; borç/alacak yönü netse 646/656 kaydı
 *    - Amortisman — tek TL tutarı + faydalı ömür (yıl) ya da oran şart; azalan bakiye istenirse 2× (en çok %50)
 *    - Kıdem, binek kıst, gecikme zammı gibi güncel tutara/güne bağlı hesaplar BİLEREK yapılmaz.
 * Ö4 deadlineFor(soru, bugün): KDV-1 / KDV-2 / MUHSGK / geçici vergi son günü; hafta sonu ve tam gün resmi
 *    tatilde ilk iş gününe kayar (VUK md. 18). Arife (yarım gün) ve mali tatil yalnızca not olarak düşülür.
 *    Yalnızca 2026-2027 tatil listesi bilinir; dışındaki tarihlerde null.
 * Ö12 isFigureQuestion(soru): güncel tutar/oran/tarih/had soran soru mu?
 * Tarayıcıda window.HESAP, Node'da module.exports.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HESAP = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  function fold(s) { return String(s || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]); }
  // Kelime sınırlı arama için baş/son boşluklu katlanmış metin
  function nq(s) { return ' ' + fold(s).replace(/[’']/g, ' ').replace(/[^a-z0-9%/.,₺$€£\s-]/g, ' ').replace(/[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim() + ' '; }

  /*
   * Sayı ayrıştırma (kesinlik öncelikli). Belirsiz biçimde null:
   *  "100.000" → 100000 · "100.000,50" → 100000.5 · "1,5" → 1.5 · "35.20" → 35.2 · "250000" → 250000
   *  "100,000" → EN'de 100000, TR'de null (1,000 mı 1000 mi belirsiz)
   */
  function parseNum(raw, isEn) {
    const s = String(raw || '').trim();
    if (/^\d+$/.test(s)) return Number(s);
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return isEn ? Number(s.replace(/,/g, '')) : null;
    if (/^\d+,\d+$/.test(s)) return Number(s.replace(',', '.'));
    if (/^\d+\.\d+$/.test(s)) return /^\d+\.\d{3}$/.test(s) ? (isEn ? Number(s) : Number(s.replace('.', ''))) : Number(s);
    return null;
  }

  const CUR = [
    { code: 'TL', re: /^(tl|try|₺|lira|liralık|liralik|türk lirası|turk lirasi)/i },
    { code: 'USD', re: /^(usd|\$|dolar|dollar|dolarlık|dolarlik)/i },
    { code: 'EUR', re: /^(eur|€|euro|avro|avroluk)/i },
    { code: 'GBP', re: /^(gbp|£|sterlin|pound)/i }
  ];
  const MULT = [[/^(milyar|billion|bn)\b/i, 1e9], [/^(milyon|million|mn|m)\b/i, 1e6], [/^(bin|thousand|k)\b/i, 1e3]];
  const NUM_RE = /(^|[^\d.,])(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?![\d])/g;

  // Para tutarları: [{ value, cur, start, end }] — para birimi (ya da bin/milyon + para birimi) yanında olmayan sayı ALINMAZ
  function extractMoney(text, isEn) {
    const s = String(text || '');
    const out = [];
    let m;
    NUM_RE.lastIndex = 0;
    while ((m = NUM_RE.exec(s))) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      let v = parseNum(m[2], isEn);
      if (v === null || !Number.isFinite(v)) continue;
      let rest = s.slice(end, end + 30).replace(/^\s+/, '');
      let mult = 1;
      for (const [re, k] of MULT) { if (re.test(rest)) { mult = k; rest = rest.replace(re, '').replace(/^\s+/, ''); break; } }
      let cur = null;
      for (const c of CUR) if (c.re.test(rest)) { cur = c.code; break; }
      if (!cur) {
        const pre = s.slice(Math.max(0, start - 2), start);
        if (/\$\s?$/.test(pre)) cur = 'USD'; else if (/€\s?$/.test(pre)) cur = 'EUR'; else if (/£\s?$/.test(pre)) cur = 'GBP'; else if (/₺\s?$/.test(pre)) cur = 'TL';
      }
      if (!cur) continue;
      out.push({ value: v * mult, cur, start, end });
    }
    return out;
  }

  // Yüzdeler: [{ value, start, end }] — "%20", "% 20", "yüzde 20", "20%"
  function extractPercents(text) {
    const s = String(text || '');
    const out = [];
    const re = /(?:%\s?(\d{1,3}(?:[.,]\d+)?)|(?:yüzde|yuzde)\s+(\d{1,3}(?:[.,]\d+)?)|(\d{1,3}(?:[.,]\d+)?)\s?%)/gi;
    let m;
    while ((m = re.exec(s))) {
      const raw = m[1] || m[2] || m[3];
      const v = Number(String(raw).replace(',', '.'));
      if (Number.isFinite(v)) out.push({ value: v, start: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }
  function fmt(x, isEn) {
    const v = round2(x);
    return isEn
      ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtRate(x) { return String(round2(x)).replace('.', ','); }

  const ALIS = / (alis|alisi|alisinda|alim|alimi|aldik|aldim|aldigimiz|satin al|hizmet al|gelen fatura|faturasi geldi|purchase|purchased|bought) /;
  const SATIS = / (satis|satisi|satisinda|sattik|sattim|sattigimiz|kestik|kestigimiz|kesilen fatura|fatura kestik|sale|sold|invoice we issued) /;
  const HIZMET = / (hizmet|danismanlik|temizlik|guvenlik|yemek|yapim|bakim onarim|service|consulting) /;

  /* ---------- KDV + tevkifat ---------- */
  function computeKdv(q, isEn) {
    const n = nq(q);
    if (!/ (kdv|katma deger|vat) /.test(n.replace(/kdv(si|yi|li|siz|ye|nin|sini)/g, 'kdv'))) return null;
    if (/ (binek|kist|ihrac|export|istisna) /.test(n)) return null; // kısıt/istisna hesapları kapsam dışı
    const money = extractMoney(q, isEn).filter((x) => x.cur === 'TL');
    const foreign = extractMoney(q, isEn).filter((x) => x.cur !== 'TL');
    if (money.length !== 1 || foreign.length) return null;
    const amt = money[0];
    const s = String(q);
    const lower = fold(s);
    // Tutar KDV'nin kendisi gibi görünüyorsa ("KDV'si 20.000 TL") belirsiz → hesap yok
    const before = fold(s.slice(Math.max(0, amt.start - 14), amt.start));
    if (/kdv/.test(before) && !/dahil|haric|matrah/.test(before)) return null;
    const pct = extractPercents(s);
    const tevkifIdx = [];
    let tm; const tre = /tevkif/g;
    while ((tm = tre.exec(lower))) tevkifIdx.push(tm.index);
    // Yüzde ile 'tevkif' arasında başka 'kdv' ya da '%' yoksa ve yakınsa tevkifat oranıdır ("%20 KDV'li, %50 tevkifatlı" → yalnız %50)
    const clean = (a, b) => { const mid = lower.slice(a, b); return !/kdv|%|yuzde/.test(mid); };
    const nearTevkif = (p) => tevkifIdx.some((i) => (p.end <= i && i - p.end <= 14 && clean(p.end, i)) || (p.start >= i && p.start - i <= 22 && clean(i + 6, p.start)));
    const kdvRates = [...new Set(pct.filter((p) => !nearTevkif(p)).map((p) => p.value))];
    if (kdvRates.length !== 1 || ![1, 10, 20].includes(kdvRates[0])) return null;
    const rate = kdvRates[0] / 100;
    // Tevkifat: "5/10", "2/10" (yalnız "tevkifat" geçiyorsa) ya da tevkifat yanındaki %50 gibi oran
    let tev = 0;
    if (tevkifIdx.length) {
      const frac = [...s.matchAll(/(?<![\d/])(10|[1-9])\s*\/\s*10(?![\d])/g)].map((x) => Number(x[1]));
      const pctTev = [...new Set(pct.filter(nearTevkif).map((p) => p.value))];
      const cands = [...new Set([...frac.map((x) => x / 10), ...pctTev.filter((v) => v % 10 === 0 && v >= 10 && v <= 100).map((v) => v / 100)])];
      if (cands.length !== 1) return null; // tevkifat geçiyor ama oran net değil → hesap yok
      tev = cands[0];
    }
    const inclusive = /(kdv ?dahil|kdv'?li (tutar|toplam|bedel)|dahil tutar|vat[- ]inclusive|including vat|incl\.? vat)/.test(lower);
    const base = inclusive ? amt.value / (1 + rate) : amt.value;
    const kdv = base * rate;
    const tevAmt = kdv * tev;
    const tevFrac = tev ? `${Math.round(tev * 10)}/10` : '';
    const F = (x) => fmt(x, isEn) + ' TL';
    const lines = [];
    lines.push(isEn
      ? `Base ${F(base)} × ${fmtRate(rate * 100)}% VAT = ${F(kdv)}${inclusive ? ' (gross figure split)' : ''}`
      : `Matrah ${F(base)} × %${fmtRate(rate * 100)} KDV = ${F(kdv)}${inclusive ? ' (KDV dahil tutardan ayrıştırıldı)' : ''}`);
    if (tev) {
      lines.push(isEn
        ? `Withholding ${tevFrac}: ${F(tevAmt)} paid by buyer via KDV-2 (360); VAT to supplier ${F(kdv - tevAmt)}`
        : `Tevkifat ${tevFrac}: ${F(tevAmt)} alıcı KDV-2 ile öder (360); satıcıya ödenecek KDV ${F(kdv - tevAmt)}`);
    }
    const n2 = nq(q);
    const isAlis = ALIS.test(n2);
    const isSatis = SATIS.test(n2);
    let journal = '';
    if (isAlis && !isSatis) {
      const dr = HIZMET.test(n2) ? '740/770' : '153';
      journal = tev
        ? `${dr} (B) ${F(base)} + 191 (B) ${F(kdv)} / 320 (A) ${F(base + kdv - tevAmt)} + 360 (A) ${F(tevAmt)}`
        : `${dr} (B) ${F(base)} + 191 (B) ${F(kdv)} / 320 (A) ${F(base + kdv)}`;
    } else if (isSatis && !isAlis) {
      journal = tev
        ? `120 (B) ${F(base + kdv - tevAmt)} / 600 (A) ${F(base)} + 391 (A) ${F(kdv - tevAmt)}`
        : `120 (B) ${F(base + kdv)} / 600 (A) ${F(base)} + 391 (A) ${F(kdv)}`;
    }
    if (journal) lines.push((isEn ? 'Entry: ' : 'Kayıt: ') + journal);
    return { kind: tev ? 'kdv_tevkifat' : 'kdv', values: { base: round2(base), kdv: round2(kdv), tevkifat: round2(tevAmt), rate, tev }, lines };
  }

  /* ---------- Kur farkı ---------- */
  function extractRates(text, money) {
    const s = String(text || '');
    const lower = fold(s);
    const out = [];
    const re = /(\d{1,3}(?:[.,]\d{1,4})?)(?![\d])/g;
    let m;
    while ((m = re.exec(s))) {
      const start = m.index;
      const end = start + m[0].length;
      if (start > 0 && /[\d.,]/.test(s[start - 1])) continue;
      if (money.some((x) => start >= x.start && start < x.end)) continue;
      if (/^\s*(\/|%|yil|yıl|gun|gün|ay|day|month|year)/i.test(s.slice(end, end + 6))) continue;
      const v = Number(m[0].replace(',', '.'));
      if (!Number.isFinite(v) || v < 0.5 || v > 500) continue;
      const pre = lower.slice(Math.max(0, start - 22), start);
      const post = lower.slice(end, end + 16);
      const near = /(kur|kuru|kurundan|kurdan|kurla|kuruyla|rate)\b[^0-9]{0,18}$/.test(pre) || /^\s*(tl|₺)?\s*'?\s*(den|dan|ten|tan)?\s*(kur|kurdan|kuruyla|kurla|kuru|rate)\b/.test(post);
      if (near) out.push({ value: v, start });
    }
    return out;
  }

  function computeKur(q, isEn) {
    const n = nq(q);
    if (!/ (kur|kur farki|kambiyo|exchange rate|fx|rate) /.test(n) && !/kur(u|dan|la|uyla|undan) /.test(n)) return null;
    const money = extractMoney(q, isEn);
    const fx = money.filter((x) => x.cur !== 'TL');
    if (fx.length !== 1) return null;
    if (money.some((x) => x.cur === 'TL' && !/kur/.test(fold(String(q).slice(x.end, x.end + 14))) && !/kur/.test(fold(String(q).slice(Math.max(0, x.start - 16), x.start))))) return null;
    const rates = extractRates(q, fx);
    if (rates.length !== 2) return null;
    const [k1, k2] = rates.map((r) => r.value);
    if (k1 === k2) return null;
    const amt = fx[0].value;
    const diff = amt * (k2 - k1);
    const borc = / (satici|saticiya|borc|borcu|borcumuz|kredi|ithalat|import|payable|loan|supplier|320|300|400) /.test(n);
    const alacak = / (alici|alicidan|alacak|alacagi|alacagimiz|ihracat|export|receivable|customer|tahsil|120) /.test(n);
    const F = (x) => fmt(Math.abs(x), isEn) + ' TL';
    const lines = [isEn
      ? `${fmt(amt, true)} ${fx[0].cur} × (${fmtRate(k2)} − ${fmtRate(k1)}) = ${diff >= 0 ? '' : '−'}${F(diff)} FX difference`
      : `${fmt(amt, false)} ${fx[0].cur} × (${fmtRate(k2)} − ${fmtRate(k1)}) = ${diff >= 0 ? '' : '−'}${F(diff)} kur farkı`];
    let journal = '';
    if (borc !== alacak) {
      const acc = borc ? (/ (kredi|loan) /.test(n) ? '300' : '320') : '120';
      const up = diff > 0;
      if (borc) journal = up ? `656 (B) / ${acc} (A) ${F(diff)}` : `${acc} (B) / 646 (A) ${F(diff)}`;
      else journal = up ? `${acc} (B) / 646 (A) ${F(diff)}` : `656 (B) / ${acc} (A) ${F(diff)}`;
      lines.push((isEn ? 'Entry: ' : 'Kayıt: ') + journal + (isEn ? (up === borc ? ' (FX loss)' : ' (FX gain)') : (up === borc ? ' (kambiyo zararı)' : ' (kambiyo kârı)')));
      if (/ (ithalat|import) /.test(n)) lines.push(isEn ? 'Import note: until goods enter stock the difference is added to cost (159).' : 'İthalat notu: mal stoka girene kadarki fark maliyete (159) eklenir.');
    } else {
      lines.push(isEn ? 'Rule: rise on payables → 656 loss, on receivables → 646 gain.' : 'Kural: borçta kur artışı 656 zarar, alacakta kur artışı 646 kâr.');
    }
    return { kind: 'kur', values: { amount: amt, cur: fx[0].cur, k1, k2, diff: round2(diff) }, lines };
  }

  /* ---------- Amortisman ---------- */
  function computeAmortisman(q, isEn) {
    const n = nq(q);
    if (!/ (amortisman|amortismani|amortismanini|depreciation) /.test(n)) return null;
    if (/ (kist|binek|yeniden degerleme|enflasyon|itfa|tukenme|amortization of intangible) /.test(n)) return null;
    const money = extractMoney(q, isEn);
    if (money.length !== 1 || money[0].cur !== 'TL') return null;
    const cost = money[0].value;
    const lifeM = [...String(q).matchAll(/(?<![\d.,])(\d{1,2})\s*(?:yıl|yil|year)/gi)].map((x) => Number(x[1])).filter((v) => v >= 2 && v <= 50);
    const pct = extractPercents(q).map((p) => p.value).filter((v) => v > 0 && v <= 50);
    let rate = 0;
    let basis = '';
    if (lifeM.length === 1 && / (omur|omru|faydali|useful life|life) /.test(n) && !pct.length) { rate = 1 / lifeM[0]; basis = isEn ? `${lifeM[0]}-year life` : `${lifeM[0]} yıl ömür`; }
    else if (pct.length === 1 && !lifeM.length) { rate = pct[0] / 100; basis = isEn ? `${fmtRate(pct[0])}% rate` : `%${fmtRate(pct[0])} oran`; }
    else return null;
    const F = (x) => fmt(x, isEn) + ' TL';
    const lines = [isEn
      ? `Straight-line: ${F(cost)} × ${fmtRate(rate * 100)}% (${basis}) = ${F(cost * rate)} per year`
      : `Normal: ${F(cost)} × %${fmtRate(rate * 100)} (${basis}) = yıllık ${F(cost * rate)}`];
    if (/ (azalan|declining) /.test(n)) {
      const r2 = Math.min(rate * 2, 0.5);
      lines.push(isEn
        ? `Declining balance: rate ${fmtRate(r2 * 100)}% (2×, max 50%) → year 1 ${F(cost * r2)}`
        : `Azalan bakiyeler: oran %${fmtRate(r2 * 100)} (2 kat, en çok %50) → 1. yıl ${F(cost * r2)}`);
    }
    lines.push((isEn ? 'Entry: ' : 'Kayıt: ') + '770 (B) / 257 (A)' + (isEn ? ' (or 730/760 by function)' : ' (fonksiyona göre 730/760)'));
    return { kind: 'amortisman', values: { cost, rate: round2(rate * 10000) / 10000, yearly: round2(cost * rate) }, lines };
  }

  /*
   * compute(soru, { isEn }) → null | { kind, values, lines, prompt, card }
   * Sırası: kur (döviz tutarı varsa) → KDV → amortisman. Aynı anda iki türün tetiklenmesi → belirsiz, null.
   */
  function compute(question, opts = {}) {
    const q = String(question || '');
    if (!q.trim() || !/\d/.test(q)) return null;
    const isEn = !!opts.isEn;
    const hits = [computeKur, computeKdv, computeAmortisman].map((fn) => { try { return fn(q, isEn); } catch { return null; } }).filter(Boolean);
    if (hits.length !== 1) return null;
    const r = hits[0];
    r.prompt = (isEn ? '[CALC — computed by the app; use these figures exactly, do not recompute]\n' : '[HESAP — uygulama hesapladı; rakamları aynen kullan, yeniden hesaplama]\n') + r.lines.join('\n');
    r.card = r.lines.join(' · ');
    return r;
  }

  /* ---------- Ö4: Beyan takvimi ---------- */
  const HOLIDAYS = new Set([
    // 2026 (tam gün): yılbaşı, Ramazan B. 20-22 Mart, 23 Nisan, 1 Mayıs, 19 Mayıs, Kurban B. 27-30 Mayıs, 15 Temmuz, 30 Ağustos, 29 Ekim
    '2026-01-01', '2026-03-20', '2026-03-21', '2026-03-22', '2026-04-23', '2026-05-01', '2026-05-19', '2026-05-27', '2026-05-28', '2026-05-29',
    '2026-05-30', '2026-07-15', '2026-08-30', '2026-10-29',
    // 2027 (tam gün): yılbaşı, Ramazan B. 9-11 Mart, 23 Nisan, 1 Mayıs, Kurban B. 16-19 Mayıs (19 Mayıs çakışık), 15 Temmuz, 30 Ağustos, 29 Ekim
    '2027-01-01', '2027-03-09', '2027-03-10', '2027-03-11', '2027-04-23', '2027-05-01', '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19',
    '2027-07-15', '2027-08-30', '2027-10-29'
  ]);
  // Arife ve 28 Ekim: öğleden sonra yarım gün → kaydırma yok, yalnız not
  // Kaydırma gerekçesinde kullanılan tatil adları (TR / EN)
  const HOLIDAY_NAMES = {
    '01-01': ['Yılbaşı', "New Year's Day"], '04-23': ['23 Nisan', '23 April holiday'], '05-01': ['1 Mayıs', 'Labour Day'],
    '05-19': ['19 Mayıs', '19 May holiday'], '07-15': ['15 Temmuz', '15 July holiday'], '08-30': ['30 Ağustos', '30 August holiday'],
    '10-29': ['29 Ekim', 'Republic Day'],
    '2026-03-20': ['Ramazan Bayramı', 'Ramadan Feast'], '2026-03-21': ['Ramazan Bayramı', 'Ramadan Feast'], '2026-03-22': ['Ramazan Bayramı', 'Ramadan Feast'],
    '2026-05-27': ['Kurban Bayramı', 'Sacrifice Feast'], '2026-05-28': ['Kurban Bayramı', 'Sacrifice Feast'], '2026-05-29': ['Kurban Bayramı', 'Sacrifice Feast'],
    '2026-05-30': ['Kurban Bayramı', 'Sacrifice Feast'],
    '2027-03-09': ['Ramazan Bayramı', 'Ramadan Feast'], '2027-03-10': ['Ramazan Bayramı', 'Ramadan Feast'], '2027-03-11': ['Ramazan Bayramı', 'Ramadan Feast'],
    '2027-05-16': ['Kurban Bayramı', 'Sacrifice Feast'], '2027-05-17': ['Kurban Bayramı', 'Sacrifice Feast'], '2027-05-18': ['Kurban Bayramı', 'Sacrifice Feast'],
    '2027-05-19': ['Kurban Bayramı', 'Sacrifice Feast']
  };
  // Bir günün tatil adları (bayram + sabit gün çakışabilir: 19.05.2027 = Kurban Bayramı + 19 Mayıs)
  function holidayNames(d, isEn) {
    const k = ymd(d);
    const i = isEn ? 1 : 0;
    const out = [];
    if (HOLIDAY_NAMES[k]) out.push(HOLIDAY_NAMES[k][i]);
    if (HOLIDAYS.has(k) && HOLIDAY_NAMES[k.slice(5)]) out.push(HOLIDAY_NAMES[k.slice(5)][i]);
    return out;
  }
  // Kanuni günden kaydırılmış güne kadar atlanan günlerin gerekçesi: ["Kurban Bayramı", "19 Mayıs"] / ["hafta sonu"]
  function shiftReasons(raw, final, isEn) {
    const out = [];
    for (let x = new Date(raw.getTime()); x < final; x = new Date(x.getTime() + 86400000)) {
      const names = holidayNames(x, isEn);
      if (names.length) names.forEach((n) => { if (!out.includes(n)) out.push(n); });
      else if (x.getUTCDay() === 0 || x.getUTCDay() === 6) { const w = isEn ? 'weekend' : 'hafta sonu'; if (!out.includes(w)) out.push(w); }
    }
    return out;
  }
  const HALF_DAYS = new Set(['2026-03-19', '2026-05-26', '2026-10-28', '2027-03-08', '2027-05-15', '2027-10-28']);
  const CAL_YEARS = [2026, 2027];
  const MONTHS_TR = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
  const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const MONTH_LABEL = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const DAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function ymd(d) { return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; }
  function dmy(d) { return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`; }
  function utc(y, m0, day) { return new Date(Date.UTC(y, m0, day)); }
  function isOff(d) { const w = d.getUTCDay(); return w === 0 || w === 6 || HOLIDAYS.has(ymd(d)); }
  function nextBusinessDay(d) {
    let x = new Date(d.getTime());
    for (let i = 0; i < 15 && isOff(x); i++) x = new Date(x.getTime() + 86400000);
    return x;
  }

  const DEADLINE_WORDS = / (ne zaman|son gun|son gunu|kacinda|kacina kadar|hangi gun|hangi tarih|deadline|due date|due|when is|when are|when do|when should) /;
  function detectType(n) {
    const found = [];
    const kdv2 = / (kdv ?2|kdv-2|sorumlu sifat) /.test(n);
    if (kdv2) found.push({ id: 'kdv2', label: 'KDV-2', day: 25 });
    if (/ (muhsgk|muhtasar) /.test(n)) found.push({ id: 'muhsgk', label: 'MUHSGK', day: 26 });
    if (/ (gecici vergi|provisional tax) /.test(n)) found.push({ id: 'gecici', label: 'Geçici vergi', day: 17 });
    if (/ (kdv ?1|kdv-1|vat return) /.test(n) || (!kdv2 && / kdv /.test(n))) found.push({ id: 'kdv1', label: 'KDV-1', day: 28 });
    return found.length === 1 ? found[0] : null; // iki beyan birden → belirsiz
  }

  // Dönem → kanuni son gün (kaydırmasız). Aylık: izleyen ayın günü. Geçici: 1→17 Mayıs, 2→17 Ağustos, 3→17 Kasım, 4→17 Şubat (ertesi yıl)
  function rawDeadline(type, periodYear, periodIdx) {
    if (type.id === 'gecici') {
      const m0 = [4, 7, 10, 1][periodIdx - 1];
      return utc(periodIdx === 4 ? periodYear + 1 : periodYear, m0, 17);
    }
    return utc(periodYear, periodIdx + 1, type.day); // periodIdx: 0-11 → izleyen ay (Date taşmayı yıl olarak çözer)
  }

  /*
   * deadlineFor(soru, bugün) → null | { type, period, raw, final, shifted, notes, prompt, card }
   * Şartlar: son gün sorusu + beyan türü + net dönem (aylıkta tek ay adı, geçicide "N. dönem"). Yıl yazılmazsa
   * son günü bugünden sonra gelen ilk dönem yılı alınır. Tatil listesi dışındaki yıllarda null.
   */
  function deadlineFor(question, now, isEnOpt) {
    const q = String(question || '');
    const n = nq(q);
    if (!DEADLINE_WORDS.test(n)) return null;
    const type = detectType(n);
    if (!type) return null;
    const isEn = typeof isEnOpt === 'boolean' ? isEnOpt : (!/[çğıöşüÇĞİÖŞÜ]/.test(q) && / (when|due|deadline|return) /.test(n));
    const years = [...n.matchAll(/ (20\d\d) /g)].map((x) => Number(x[1]));
    if (years.length > 1) return null;
    let periodIdx;
    if (type.id === 'gecici') {
      const pm = [...n.matchAll(/ ([1-4])\.? ?(donem|ceyrek|quarter) /g)].map((x) => Number(x[1]));
      [...n.matchAll(/ q([1-4]) /g)].forEach((x) => pm.push(Number(x[1]))); // İngilizce "2027 Q1"
      const words = [[/ (birinci|ilk) donem /, 1], [/ ikinci donem /, 2], [/ ucuncu donem /, 3], [/ (dorduncu|son) donem /, 4]].filter(([re]) => re.test(n)).map(([, v]) => v);
      const all = [...new Set([...pm, ...words])];
      if (all.length !== 1) return null;
      periodIdx = all[0];
    } else {
      const found = [];
      MONTHS_TR.forEach((m, i) => { if (new RegExp(` ${m}(in|da|ta|daki|taki|ayi|ayina|ayinin| ayi| ayina| ayinin| donemi| donemine)? `).test(n)) found.push(i); });
      MONTHS_EN.forEach((m, i) => { if (new RegExp(` ${m} `).test(n) && !(m === 'may' && / may (i|we|you) /.test(n))) found.push(i); });
      const uniq = [...new Set(found)];
      if (uniq.length !== 1) return null;
      // "28 Mart'ta mı?" gibi gün + ay bir TARİHTİR, dönem değil → belirsiz
      if (new RegExp(` (\\d{1,2}) (${MONTHS_TR[uniq[0]]}|${MONTHS_EN[uniq[0]]})`).test(n)) return null;
      periodIdx = uniq[0];
    }
    const today = now instanceof Date && !isNaN(now) ? utc(now.getFullYear(), now.getMonth(), now.getDate()) : null;
    let periodYear = years[0];
    if (!periodYear) {
      if (!today) return null;
      const base = today.getUTCFullYear();
      periodYear = [base - 1, base, base + 1].find((y) => rawDeadline(type, y, periodIdx) >= today);
      if (!periodYear) return null;
    }
    const raw = rawDeadline(type, periodYear, periodIdx);
    const final = nextBusinessDay(raw);
    if (!CAL_YEARS.includes(raw.getUTCFullYear()) || !CAL_YEARS.includes(final.getUTCFullYear())) return null;
    const shifted = ymd(final) !== ymd(raw);
    const D = isEn ? DAYS_EN : DAYS_TR;
    const period = type.id === 'gecici'
      ? (isEn ? `${periodYear} Q${periodIdx}` : `${periodYear} ${periodIdx}. dönem`)
      : (isEn ? `${MONTHS_EN[periodIdx][0].toUpperCase()}${MONTHS_EN[periodIdx].slice(1)} ${periodYear}` : `${MONTH_LABEL[periodIdx]} ${periodYear}`);
    const notes = [];
    if (HALF_DAYS.has(ymd(final))) notes.push(isEn ? 'that day is a half-day holiday: file before noon to be safe' : 'o gün yarım gün tatil (arife/28 Ekim): öğleden önce vermek güvenli');
    const fm = final.getUTCMonth();
    const fd = final.getUTCDate();
    if (fm === 6 && fd <= 20) notes.push(isEn ? 'inside the 1-20 July fiscal holiday: Law 5604 may extend it' : '1-20 Temmuz mali tatiline denk geliyor: 5604 s.K. uzatmasını teyit ederim');
    const reasons = shifted ? shiftReasons(raw, final, isEn) : [];
    const why = reasons.join(' + ');
    // Söylenecek biçim: "20 Mayıs 2027 Perşembe" / "Thursday, 20 May 2027"
    const finalSpoken = isEn
      ? `${D[final.getUTCDay()]}, ${final.getUTCDate()} ${MONTHS_EN[final.getUTCMonth()][0].toUpperCase()}${MONTHS_EN[final.getUTCMonth()].slice(1)} ${final.getUTCFullYear()}`
      : `${final.getUTCDate()} ${MONTH_LABEL[final.getUTCMonth()]} ${final.getUTCFullYear()} ${D[final.getUTCDay()]}`;
    const rawSpoken = isEn
      ? `${raw.getUTCDate()} ${MONTHS_EN[raw.getUTCMonth()][0].toUpperCase()}${MONTHS_EN[raw.getUTCMonth()].slice(1)}`
      : `${raw.getUTCDate()} ${MONTH_LABEL[raw.getUTCMonth()]}`;
    const main = isEn
      ? `${period} ${type.label}: statutory day ${dmy(raw)} ${D[raw.getUTCDay()]}${shifted ? ` → moves to ${dmy(final)} ${D[final.getUTCDay()]} because of ${why} (VUK art. 18)` : ''}`
      : `${period} ${type.label}: kanuni son gün ${dmy(raw)} ${D[raw.getUTCDay()]}${shifted ? ` → ${why} nedeniyle ${dmy(final)} ${D[final.getUTCDay()]} (VUK md. 18)` : ''}`;
    const line = main + (notes.length ? '; ' + notes.join('; ') : '') + (isEn ? '; unless GİB announces an extension.' : '; GİB süre uzatımı yoksa.');
    // Sert kural: model tatili görmezden gelip kanuni günü söylemesin
    const rule = shifted
      ? (isEn
        ? `HARD RULE: this date is computed exactly by the app. Your FIRST sentence must state the shifted deadline (${finalSpoken}) and that ${rawSpoken} is moved because of ${why}. NEVER say there is no holiday, and never give ${rawSpoken} as the last day.`
        : `KESİN KURAL: Bu tarih uygulama tarafından kesin olarak hesaplanmıştır. Cevabın İLK cümlesinde kaydırılmış tarihi (${finalSpoken}) ve ${rawSpoken}'ın ${why} nedeniyle kaydığını yaz; asla "tatil yok/çakışma yok" deme, ${rawSpoken}'ı son gün olarak verme.`)
      : (isEn ? `HARD RULE: this date is computed exactly by the app; state ${finalSpoken} as the deadline.` : `KESİN KURAL: Bu tarih uygulama tarafından kesin olarak hesaplanmıştır; son gün olarak ${finalSpoken} yaz.`);
    return {
      type: type.id, period, raw: ymd(raw), final: ymd(final), shifted, notes, reasons, finalSpoken,
      prompt: (isEn ? '[CALENDAR — computed by the app; definitive]\n' : '[TAKVİM — uygulama hesapladı; kesin]\n') + line + '\n' + rule,
      card: '📅 ' + line
    };
  }

  /*
   * Canlı kontrol: takvim kaydırması varken cevap kaydırılmış günü içermiyor ya da "tatil yok" diyorsa uyarı etiketi döner.
   * cal: deadlineFor sonucu (ya da { final, shifted, finalSpoken } taşıyan geçmiş kaydı). Sorun yoksa ''.
   */
  const MONTH_FORMS_TR = ['ocak', 'şubat|subat', 'mart', 'nisan', 'mayıs|mayis', 'haziran', 'temmuz', 'ağustos|agustos', 'eylül|eylul', 'ekim', 'kasım|kasim', 'aralık|aralik'];
  const MONTH_FORMS_EN = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sep(?:t(?:ember)?)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];
  const NO_HOLIDAY_RE = /(tatil|bayram|çakışma|cakisma)[^.!?\n]{0,45}(yok|bulunmad|bulunmuyor|bulunmamakta|rastlamad|rastlamıyor|rastlamiyor|rastlamaz|denk gelmed|denk gelmiyor|denk gelmez|olmadığ|olmadig)|no (public )?holiday|not (a|on a) (public )?holiday|does not fall on a holiday/i;
  function checkDeadlineAnswer(answer, cal) {
    if (!cal || !cal.shifted || !/^\d{4}-\d{2}-\d{2}$/.test(String(cal.final || ''))) return '';
    const t = String(answer || '');
    if (!t.trim()) return '';
    const [y, m, d] = cal.final.split('-').map(Number);
    const dd = String(d);
    const d2 = String(d).padStart(2, '0');
    const m2 = String(m).padStart(2, '0');
    const forms = [
      new RegExp(`(?<![\\d.])(?:${dd}|${d2})\\s*(?:${MONTH_FORMS_TR[m - 1]})`, 'i'),
      new RegExp(`(?<![\\d.])(?:${dd}|${d2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH_FORMS_EN[m - 1]})\\b`, 'i'),
      new RegExp(`\\b(?:${MONTH_FORMS_EN[m - 1]})\\s+(?:${dd}|${d2})(?:st|nd|rd|th)?(?!\\d)`, 'i'),
      new RegExp(`(?<![\\d.])(?:${dd}|${d2})[./](?:${m}|${m2})(?:[./](?:${y}|${String(y).slice(2)}))?(?![\\d])`)
    ];
    const hasFinal = forms.some((re) => re.test(t));
    const denies = NO_HOLIDAY_RE.test(t);
    if (hasFinal && !denies) return '';
    const label = cal.finalSpoken || cal.final;
    return denies
      ? `Takvim: cevap "tatil yok" diyor ama son gün ${label} (tatil kaydırması)`
      : `Takvim: kaydırılmış son gün (${label}) cevapta yok`;
  }

  /* ---------- Ö12: güncel rakam/oran/tarih soran soru ---------- */
  const FIGURE_RE = / (oran|orani|oranlari|yuzde|%|tutar|tutari|kac|kac tl|ne kadar|had|haddi|esik|esigi|sinir|siniri|limit|limiti|tavan|tavani|taban|tabani|ne zaman|son gun|son gunu|kacinda|tarih|tarihi|vade|rate|rates|amount|how much|how many|threshold|cap|ceiling|limit|deadline|due date|when is) /;
  function isFigureQuestion(question) { return FIGURE_RE.test(nq(question).replace(/%(\S)/g, '% $1')); }

  return { parseNum, extractMoney, extractPercents, compute, deadlineFor, nextBusinessDay, isFigureQuestion, checkDeadlineAnswer, HOLIDAYS, HALF_DAYS };
}));
