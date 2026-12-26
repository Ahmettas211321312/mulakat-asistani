/*
 * Copilot PRO — Deterministik hesap motoru ve beyan takvimi (sıfır API çağrısı)
 *
 * Ö3 compute(soru): YALNIZCA soruda net tutar/oran geçtiğinde çalışır; belirsizlikte null döner (yanlış sayı üretmez).
 *    - KDV (+ tevkifat X/10) — tek TL tutarı + tek KDV oranı (%1/%10/%20) şart; alış/satış kelimesi varsa yevmiye
 *    - Kur farkı — tek döviz tutarı + iki kur şart; borç/alacak yönü netse 646/656 kaydı
 *    - Amortisman — tek TL tutarı + faydalı ömür (yıl) ya da oran şart; azalan bakiye istenirse 2× (en çok %50)
 *    - İskonto — tek tutar + tek ya da kademeli (zincirleme) oran, ya da TL iskonto; net KDV matrahı, KDV, toplam
 *    - Komisyon — tek tutar + komisyon oranı; varsa KDV, KDV tevkifatı ve stopaj etkisi
 *    - Finansal oranlar — cari, asit-test, brüt/net kâr marjı, borç/özsermaye; gereken her kalem soruda olmalı
 *    Her oran ve tutar yanındaki tek ada bağlanır; açıkta kalan ya da iki yana uyan sayı varsa hesap yapılmaz.
 *    Ses tanıma Türkçe sayıları yazıyla verir ("yüz bin lira", "yüzde on"): sozRakam bunları önce rakama çevirir.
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
  function extractMoney(text, isEn, hepsi = false) { // hepsi: para birimi yazmayan sayılar da (yalnız finansal oranlar)
    const s = String(text || '');
    const out = [];
    let m;
    NUM_RE.lastIndex = 0;
    while ((m = NUM_RE.exec(s))) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      let v = parseNum(m[2], isEn);
      if (v === null || !Number.isFinite(v)) continue;
      // Sayının ardındaki çarpan (bin/milyon) ve para birimi okunur; son: ikisi dahil bitiş
      let kalan = s.slice(end, end + 30);
      let son = end;
      const al = (re) => { const b = kalan.length - kalan.trimStart().length; const k = kalan.slice(b).match(re); if (!k) return false; kalan = kalan.slice(b + k[0].length); son += b + k[0].length; return true; };
      let mult = 1;
      for (const [re, k] of MULT) if (al(re)) { mult = k; break; }
      let cur = null;
      for (const c of CUR) if (al(c.re)) { cur = c.code; break; }
      if (!cur) {
        const pre = s.slice(Math.max(0, start - 2), start);
        if (/\$\s?$/.test(pre)) cur = 'USD'; else if (/€\s?$/.test(pre)) cur = 'EUR'; else if (/£\s?$/.test(pre)) cur = 'GBP'; else if (/₺\s?$/.test(pre)) cur = 'TL';
      }
      if (!cur && !hepsi) continue;
      out.push({ value: v * mult, cur, start, end, son });
    }
    return out;
  }

  // Yüzdeler: [{ value, start, end }] — "%20", "% 20", "yüzde 20", "20%"
  function extractPercents(text) {
    const s = String(text || '');
    const out = [];
    const re = /(?:%\s?(\d{1,3}(?:[.,]\d+)?)|(?:yüzde|yuzde)\s+(\d{1,3}(?:[.,]\d+)?)|(\d{1,3}(?:[.,]\d+)?)\s?(?:%|per ?cent\b))/gi;
    let m;
    while ((m = re.exec(s))) {
      const raw = m[1] || m[2] || m[3];
      const v = Number(String(raw).replace(',', '.'));
      if (Number.isFinite(v)) out.push({ value: v, start: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  /*
   * Türkçe sayı sözcükleri → rakam. Deepgram Türkçe sayıları yazıyla bırakır: "yüz bin liralık malı yüzde on iskontoyla".
   * Yalnız yeri kesin olan sayı çevrilir: "yüzde ..." ardından, para birimi / yıl / kur yanında ya da bin ve üstü ("beş yüz bin").
   * Başka yerdeki "altı", "yüz", "on" sayı sayılmaz; ardından açıkta sayı sözcüğü kalan ("otuz beş yirmi") çevrilmez → hesap yapılmaz.
   */
  const BIRLER = { bir: 1, iki: 2, uc: 3, dort: 4, dord: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
  const ONLAR = { on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90 };
  const BUYUK = { bin: 1e3, milyon: 1e6, milyar: 1e9 };
  const SAYI_KOK = new RegExp(`^(${[...Object.keys(ONLAR), ...Object.keys(BIRLER), 'yuz', ...Object.keys(BUYUK)].sort((a, b) => b.length - a.length).join('|')})(lik|luk|e|a|ye|ya|i|u|yi|yu|si|den|dan|ten|tan|de|da|te|ta|in|un|nin|nun)?$`);
  const PARA_SOZ = /^(tl|try|lira\w*|dolar\w*|euro\w*|avro\w*|sterlin\w*|usd|eur|gbp)$/;
  const SOZ_ISARET = /y[üu]zde|bin|milyon|milyar|lira|\btl\b|dolar|euro|avro|sterlin|\bonda\b|\bkur|iskonto|indirim/i;
  function sozRakam(text) {
    const s = String(text || '');
    if (!SOZ_ISARET.test(s)) return s;
    const t = [...s.matchAll(/\p{L}+/gu)].map((m) => ({ w: fold(m[0]), b: m.index, e: m.index + m[0].length }));
    const bitisik = (i) => i > 0 && i < t.length && /^\s+$/.test(s.slice(t[i - 1].e, t[i].b));
    const kok = (i) => { const m = t[i] && t[i].w !== 'yuzde' && t[i].w.match(SAYI_KOK); return m ? { k: m[1], ek: m[2] || '' } : null; };
    // i'den başlayan en uzun geçerli sayı: { v, j: sonraki sözcük, adet, ek }
    const oku = (i) => {
      let top = 0; let yuz = 0; let on = 0; let bir = 0; let yarim = 0; let sinir = Infinity; let adet = 0; let ek = ''; let j = i;
      for (; j < t.length && (j === i || bitisik(j)) && !ek; j++) {
        if (t[j].w === 'bucuk' && adet && !yarim && (yuz || on || bir)) { yarim = 0.5; adet++; continue; }
        const x = kok(j); if (!x) break;
        const grup = yuz + on + bir + yarim;
        if (BUYUK[x.k]) { if (BUYUK[x.k] >= sinir || (!grup && x.k !== 'bin')) break; top += (grup || 1) * BUYUK[x.k]; sinir = BUYUK[x.k]; yuz = on = bir = yarim = 0; } else if (yarim) break;
        else if (x.k === 'yuz') { if (yuz || on) break; yuz = (bir || 1) * 100; bir = 0; } else if (ONLAR[x.k]) { if (on || bir) break; on = ONLAR[x.k]; } else { if (bir) break; bir = BIRLER[x.k]; }
        adet++; ek = x.ek;
      }
      return adet ? { v: top + yuz + on + bir + yarim, j, adet, ek } : null;
    };
    // "otuz beş virgül yirmi" → 35,20
    const ondalik = (n) => {
      if (n.ek || !bitisik(n.j) || t[n.j].w !== 'virgul' || !Number.isInteger(n.v)) return { ...n, yazi: String(n.v).replace('.', ',') };
      const sifir = bitisik(n.j + 1) && t[n.j + 1].w === 'sifir'; const k = bitisik(n.j + 1) ? oku(n.j + (sifir ? 2 : 1)) : null;
      return k && Number.isInteger(k.v) && k.v < (sifir ? 10 : 100) ? { ...k, v: n.v, adet: n.adet + k.adet + 1, yazi: `${n.v},${sifir ? 0 : ''}${k.v}` } : null;
    };
    const parca = []; let son = 0;
    const yaz = (i, j, y) => { parca.push(s.slice(son, t[i].b), y); son = t[j - 1].e; };
    for (let i = 0; i < t.length; i++) {
      if (t[i].w === 'onda' && bitisik(i + 1)) { const x = kok(i + 1); if (x && BIRLER[x.k]) { yaz(i, i + 2, `${BIRLER[x.k]}/10`); i++; continue; } } // "onda dokuz" tevkifat
      const yuzde = t[i].w === 'yuzde' && bitisik(i + 1); const bas = yuzde ? i + 1 : i;
      const ham = oku(bas); if (!ham) continue;
      if (/\d\s*$/.test(s.slice(son, t[i].b))) { i = ham.j - 1; continue; } // "200 bin TL": rakamla başlayan sayı zaten okunur
      // "on artı beş iskonto", "yüzde on artı beş iskonto": her biri yüzdedir
      const zincir = [ham]; let j = ham.j;
      while (t[j] && t[j].w === 'arti' && bitisik(j) && bitisik(j + 1)) { const y = t[j + 1].w === 'yuzde' ? oku(j + 2) : oku(j + 1); if (!y) break; zincir.push(y); j = y.j; }
      if (zincir.length > 1 && t[j] && /^(iskonto|indirim)/.test(t[j].w) && zincir.every((x) => x.v < 100)) { yaz(i, j, zincir.map((x) => `%${String(x.v).replace('.', ',')}`).join(' + ')); i = j - 1; continue; }
      const n = ondalik(ham);
      const acik = !n || (!n.ek && bitisik(n.j) && kok(n.j)); // açıkta kalan sayı sözcüğü: belirsiz
      const once = i > 0 ? t[i - 1].w : ''; const sonra = n && t[n.j] && bitisik(n.j) ? t[n.j].w : '';
      const kesin = yuzde || PARA_SOZ.test(sonra) || /^yil/.test(sonra) || /^kur/.test(once) || /^kur/.test(sonra) || (ham.v >= 1000 && ham.adet > 1);
      if (!acik && kesin) yaz(i, n.j, `${yuzde ? '%' : ''}${n.yazi}${n.ek ? `'${n.ek}` : ''}`);
      i = (n || ham).j - 1;
      if (acik) while (bitisik(i + 1) && kok(i + 1)) i++; // belirsiz dizinin kalan sözcükleri de tek başına sayı sayılmaz
    }
    return parca.join('') + s.slice(son);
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
  // Alış kaydının borç hesabı: mal 153, hizmet 740/770, komisyon 760/770. Kırtasiye, demirbaş, yakıt gibi alımda hesap alınan şeye göre değişir: kayıt satırı yazılmaz
  const BASKA_ALIM = / (?:kirtasiye|elektrik|telefon|internet|dogal ?gaz|yakit|akaryakit|benzin|mazot|motorin|kira|kargo|nakliye|navlun|reklam|ilan|sigorta|egitim|yazilim|lisans|demirbas|bilgisayar|laptop|makine|cihaz|mobilya|arac|araba|otomobil|tasit|bina|arsa|abonelik|stationery|electricity|rent|fuel|freight|advertis|insurance|software|licen[cs]e|computer|machine|equipment|furniture|vehicle|car)\w* /;
  function alisHesabi(n) { return / (?:komisyon|commission)\w* /.test(n) ? '760/770' : HIZMET.test(n) ? '740/770' : BASKA_ALIM.test(n) ? '' : '153'; }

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
    const dr = alisHesabi(n2);
    if (isAlis && !isSatis && dr) {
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

  /* ---------- Sayı ↔ ad eşleştirme (iskonto, komisyon, finansal oranlar) ----------
   * Her sayı yanındaki tek ada bağlanır ("%10 iskonto, KDV %20"). Bütün sayıların ad bulduğu dizilişlerden adlarına en yakın olanı alınır;
   * iki diziliş eşit yakınsa ya da bir sayı açıkta kalırsa belirsizdir → null. */
  const SAYI_SOZ = new RegExp(` (${[...Object.keys(ONLAR), ...Object.keys(BIRLER).filter((x) => x !== 'bir'), 'yuz', 'bin', 'milyon'].join('|')}) `);
  function esle(l, sayilar, adlar) { // l: katlanmış metin; sayilar/adlar: [{ start, end }], adlarda ad; dönüş: sayilar sırasıyla adlar
    const t = [...sayilar, ...adlar].sort((a, b) => a.start - b.start);
    const uzak = (a, b) => { const g = l.slice(a.end, b.start); return g.length > 45 || /[.;?!]\s|\d/.test(g) || SAYI_SOZ.test(` ${g.replace(/[^a-z]+/g, ' ').trim()} `) ? Infinity : g.trim().length + (/,/.test(g) ? 30 : 0); };
    const sec = sayilar.map((x) => { const i = t.indexOf(x); return [t[i - 1], t[i + 1]].filter((y) => y && y.ad).map((y) => [y, y.start < x.start ? uzak(y, x) : uzak(x, y)]).filter((y) => y[1] < Infinity); });
    let en = null; let esit = false;
    const dene = (i, kul, top) => {
      if (i < sayilar.length) { for (const [y, d] of sec[i]) if (!kul.includes(y)) dene(i + 1, [...kul, y], top + d); return; }
      const ad = kul.map((y) => y.ad);
      if (!en || top < en.top) { en = { top, ad }; esit = false; } else if (top === en.top && ad.join() !== en.ad.join()) esit = true;
    };
    dene(0, [], 0);
    return en && !esit ? en.ad : null;
  }
  const bul = (l, re, ad) => [...l.matchAll(re)].map((m) => ({ ad, start: m.index, end: m.index + m[0].length }));
  // "KDV hariç", "KDV dahil" oran adı değildir
  const kdvAdlari = (l) => bul(l, /(?:kdv|\bvat\b|katma deger vergisi)(?!\S{0,4}\s*(?:haric|dahil|excluded|exclusive|included|inclusive))/g, 'kdv');
  const DAHIL = /(kdv ?dahil|kdv'?li (tutar|toplam|bedel)|dahil tutar|vat[- ]inclusive|including vat|incl\.? vat)/;
  // Adetli sorularda tutar birim fiyat olabilir: hesap yapılmaz
  const ADETLI = / (adet\w*|adedi\w*|tane\w*|birim\w*|kilo\w*|kg|ton|tonu|koli\w*|kutu\w*|paket\w*|litre\w*|metre\w*|units?|pieces?|pcs|each) /;
  const yuzdeYaz = (v, isEn) => (isEn ? `${String(round2(v))}%` : `%${fmtRate(v)}`);
  // KDV tevkifatı: "9/10", "onda dokuz" ya da tevkifat adına bağlı yüzde (%90). Oranı net değilse null, tevkifat yoksa 0
  function tevkifatOrani(l, yuzdeler) {
    if (!/tevkif/.test(l) && !/withhold/.test(l)) return 0;
    const kesir = [...l.matchAll(/(?<![\d/])(10|[1-9])\s*\/\s*10(?![\d])/g)].map((x) => Number(x[1]) / 10);
    const aday = [...new Set([...kesir, ...yuzdeler.map((v) => v / 100)])];
    if (!aday.length) return /tevkif/.test(l) ? null : 0;
    return aday.length === 1 && [2, 3, 4, 5, 7, 9, 10].includes(round2(aday[0] * 10)) ? aday[0] : null; // 6/10 ve 8/10 yoktur
  }

  /* ---------- İskonto ---------- */
  // Dönüş (iskonto, komisyon, oranlar): undefined = konu değil, null = konu ama belirsiz, nesne = sonuç
  function computeIskonto(q, isEn) {
    const l = fold(q);
    if (!/iskonto|indirim|discount/.test(l)) return undefined;
    const n = nq(q);
    const yuzde = extractPercents(q);
    // "indirilecek KDV", "KDV indirimi", "vergi indirimi" iskonto değildir
    const adlar = bul(l, /iskonto(?!suz)\w*|(?<!(?:kdv|vergi|ar-ge|ar ge|sgk|faiz|prim|kurumlar|gelir|matrah)\w* )indirim(?!siz|e konu)(?! konusu| hakki)\w*|\bdiscounts?\b/g, 'isk');
    if (!adlar.length) return undefined;
    if (!/iskonto|\bdiscount/.test(l) && !yuzde.some((p) => /^\S{0,4}\s*(?:\w+ )?indirim/.test(l.slice(p.end)))) return undefined; // "indirim" sözü ancak oranla iskontodur
    if (ADETLI.test(n) || / (komisyon\w*|commissions?|reeskont\w*|senet\w*|senedi\w*|tahvil\w*|bond|bugunku deger\w*|nbd|npv|present value|nakit akis\w*|cash flows?|stopaj\w*|discount rate|discounted|erken odeme\w*|pesin odeme\w*|kasa iskonto\w*|early payment|cash discount|ciro prim\w*|kur\w*|exchange rate) /.test(n)) return null; // finansal iskonto ayrı faturayla gelir
    // Tutar iskontodan sonraki rakamsa ya da ilk fiyat soruluyorsa ters hesap gerekir: yapılmaz
    if (/ (liste fiyati|iskontosuz\w*|iskonto oncesi|indirimsiz\w*|indirim oncesi|ilk fiyat\w*|original price|list price|before (?:the )?discount)[^.\d%]{0,25} (ne|nedir|neydi|kac\w*|what|how much) /.test(n) || / (what|how much) [^.\d%]{0,30}(original|list|before) /.test(n)) return null;
    const para = extractMoney(q, isEn);
    if (!para.length || para.length > 2 || new Set(para.map((x) => x.cur)).size > 1) return null;
    const iskParasi = para.filter((x) => /^\S{0,4}\s*(?:ticari |pesin |nakit |of |a )?(?:iskonto|indirim|discount)/.test(l.slice(x.son)) || /(?:(?:iskonto|indirim)(?:su|i)?(?: tutari| bedeli)?|discount(?: amount)?(?: of| is)?)\s*[:=]?\s*$/.test(l.slice(0, x.start)));
    const ana = para.length === 2 ? para.find((x) => !iskParasi.includes(x)) : para[0];
    if (!ana || iskParasi.length !== para.length - 1 || /kdv(?:['’]?\w{1,4})?(?: tutari| bedeli)?\s*[:=]?\s*$/.test(l.slice(0, ana.start))) return null; // "KDV'si 20.000 TL": tutar KDV'nin kendisi
    if (/(?:iskontolu|indirimli|\bnet|iskonto sonrasi|iskontodan sonra|indirim sonrasi|indirimden sonra|discounted|after (?:the )?discount)\W*(?:\w+\W+){0,2}$/.test(l.slice(Math.max(0, ana.start - 40), ana.start))) return null;
    if (/^\s*['’]?\s*(?:y?[ae])\s+(?:\w+ ){0,2}(?:aldik|aldim|satin|sattik|geldi|mal oldu|indi|dustu|anlastik|kestik|faturalandi)|^\S{0,3}\s*(?:odedik|odedim|odendi|oduyoruz|kaldi|kalmis|tahsil|net after|after)\b/.test(l.slice(ana.son))) return null;

    // Oranların adı: önce her yüzde tek başına, olmazsa art arda söylenenler tek zincir ("%20 ve %10 kademeli iskonto", "%10+5")
    const etiket = [...adlar, ...kdvAdlari(l), ...bul(l, /tevkif\w*|withhold\w*/g, 'tev')];
    const tek = yuzde.map((p) => ({ start: p.start, end: p.end, v: [p.value] }));
    const arti = /^\s*\+\s*%?\s*(\d{1,2}(?:[.,]\d+)?)(?![\d/])(?!\s*(?:tl|₺|lira|kdv|bin))/;
    tek.forEach((g) => { for (let m; (m = l.slice(g.end).match(arti)) && !tek.some((x) => x !== g && x.start < g.end + m[0].length && x.start >= g.end);) { g.v.push(Number(m[1].replace(',', '.'))); g.end += m[0].length; } });
    const ticari = l.match(/(?<![\d.,/%])(?<!%\s)(\d{1,2}(?:\s*\+\s*\d{1,2}){1,4})\s*(?=iskonto|indirim|discount)/); // "10+5 iskonto"
    if (ticari && !tek.some((g) => g.start < ticari.index + ticari[1].length && ticari.index < g.end)) { tek.push({ start: ticari.index, end: ticari.index + ticari[1].length, v: ticari[1].split('+').map(Number) }); tek.sort((a, b) => a.start - b.start); }
    const bag = /^\s*,?\s*(?:\+|ve|arti|sonra|ardindan|daha sonra|sonra da|ve sonra|ve ardindan|uzerine|then|and|plus|and then|followed by|)\s*$/;
    const zincirli = [];
    tek.forEach((g) => { const o = zincirli[zincirli.length - 1]; const ara = o ? l.slice(o.end, g.start) : ''; if (o && ara.trim() && bag.test(ara)) { o.v.push(...g.v); o.end = g.end; } else zincirli.push({ ...g, v: g.v.slice() }); });
    // "%10 iskonto, üzerine %5 daha": ikinci oran ayrıca adlandırılmamış
    const ek = tek.filter((g) => /(?:iskonto|indirim|discount)\w*\W+(?:\w+\W+){0,2}(?:uzerine|ardindan|sonra|ek|ilave|additional|another|further|extra)\W+(?:\w+\W+)?$/.test(l.slice(0, g.start))).map((g) => ({ ad: 'isk', start: g.end, end: g.end }));
    let grup = tek; let rol = esle(l, tek, etiket);
    if (!rol && zincirli.length < tek.length) { grup = zincirli; rol = esle(l, zincirli, etiket); }
    if (!rol && ek.length) { grup = tek; rol = esle(l, tek, [...etiket, ...ek]); }
    if (!rol) return null;
    const al = (ad) => grup.filter((g, i) => rol[i] === ad).flatMap((g) => g.v);
    const isk = al('isk'); const kdvO = [...new Set(al('kdv'))];
    if (iskParasi.length ? isk.length : !isk.length) return null;
    if (isk.length > 5 || isk.some((v) => !(v > 0 && v < 100)) || kdvO.length > 1 || (kdvO.length && ![1, 10, 20].includes(kdvO[0]))) return null;
    // İki oran ancak kademeli söylenmişse zincirdir; "%10 ve %5 iskonto" iki ayrı mal olabilir
    if (isk.length > 1 && !/\+| (arti|sonra\w*|ardindan|uzerine|once|kademeli\w*|zincir\w*|sirayla|pes pese|art arda|ust uste|then|plus|chain\w*|successive\w*|series|followed|additional|further|another|ek|ilave) /.test(` ${l} `)) return null;
    if (!kdvO.length && kdvAdlari(l).length) return null; // KDV soruluyor ama oranı yok
    const dahil = DAHIL.test(l);
    if (dahil && !kdvO.length) return null;
    const tev = tevkifatOrani(l, al('tev'));
    if (tev === null || (tev && !kdvO.length)) return null;

    const F = (x) => `${fmt(x, isEn)} ${ana.cur}`; const Y = (v) => yuzdeYaz(v, isEn);
    const r = kdvO.length ? kdvO[0] / 100 : 0;
    const brut = round2(dahil ? ana.value / (1 + r) : ana.value);
    const net = round2(iskParasi.length ? brut - (dahil ? iskParasi[0].value / (1 + r) : iskParasi[0].value) : isk.reduce((t, v) => t * (1 - v / 100), brut));
    if (!(net > 0 && net < brut)) return null;
    const tutar = round2(brut - net); const oran = round2(tutar / brut * 10000) / 100;
    const kdv = round2(net * r); const tevT = round2(kdv * tev); const lines = [];
    const ilk = dahil ? (isEn ? ` (VAT split out of ${F(ana.value)})` : ` (${F(ana.value)} KDV dahil tutardan ayrıştırıldı)`) : '';
    if (iskParasi.length) lines.push(isEn ? `Discount ${F(tutar)} (${Y(oran)}): net base ${F(brut)} − ${F(tutar)} = ${F(net)}${ilk}` : `İskonto ${F(tutar)} (${Y(oran)}): net matrah ${F(brut)} − ${F(tutar)} = ${F(net)}${ilk}`);
    else if (isk.length === 1) lines.push(isEn ? `Discount: ${F(brut)} × ${Y(isk[0])} = ${F(tutar)}; net base ${F(net)}${ilk}` : `İskonto: ${F(brut)} × ${Y(isk[0])} = ${F(tutar)}; net matrah ${F(net)}${ilk}`);
    else lines.push(isEn
      ? `Chain discount: ${F(brut)}${isk.map((v) => ` × (1 − ${Y(v)})`).join('')} = net base ${F(net)}${ilk}; total discount ${F(tutar)} (${Y(oran)}; not ${Y(isk.reduce((t, v) => t + v, 0))})`
      : `Kademeli iskonto: ${F(brut)}${isk.map((v) => ` × (1 − ${Y(v)})`).join('')} = net matrah ${F(net)}${ilk}; toplam iskonto ${F(tutar)} (${Y(oran)}; ${Y(isk.reduce((t, v) => t + v, 0))} değil)`);
    if (r) {
      lines.push(isEn ? `VAT: ${F(net)} × ${Y(r * 100)} = ${F(kdv)}; total ${F(net + kdv)}` : `KDV: ${F(net)} × ${Y(r * 100)} = ${F(kdv)}; genel toplam ${F(net + kdv)}`);
      if (tev) lines.push(isEn ? `Withholding ${Math.round(tev * 10)}/10: ${F(tevT)} paid by buyer via KDV-2 (360); payable to supplier ${F(net + kdv - tevT)}` : `Tevkifat ${Math.round(tev * 10)}/10: ${F(tevT)} alıcı KDV-2 ile öder (360); satıcıya ödenecek ${F(net + kdv - tevT)}`);
      const alis = ALIS.test(n); const satis = SATIS.test(n); let kayit = '';
      if (alis && !satis && alisHesabi(n)) kayit = `${alisHesabi(n)} (B) ${F(net)} + 191 (B) ${F(kdv)} / 320 (A) ${F(net + kdv - tevT)}${tev ? ` + 360 (A) ${F(tevT)}` : ''}`;
      else if (satis && !alis) kayit = `120 (B) ${F(net + kdv - tevT)} / 600 (A) ${F(net)} + 391 (A) ${F(kdv - tevT)}`;
      if (kayit) lines.push((isEn ? 'Entry: ' : 'Kayıt: ') + kayit);
    }
    return { kind: 'iskonto', values: { brut, iskonto: tutar, oran, net, kdv, tevkifat: tevT, toplam: round2(net + kdv), odenecek: round2(net + kdv - tevT) }, lines };
  }

  /* ---------- Komisyon ---------- */
  const PAZARYERI = / (e-ticaret|eticaret|e ticaret|pazar ?yeri\w*|platform\w*|trendyol\w*|hepsiburada\w*|amazon\w*|n11\w*|marketplace) /;
  function computeKomisyon(q, isEn) {
    const l = fold(q);
    if (!/komisyon|commission/.test(l)) return undefined;
    const n = nq(q);
    if (/ (takdir|tespit|uzlasma|ihale|sayim|imha|inceleme|denetim) komisyon\w* | komisyon\w* (karar\w*|rapor\w*|uye\w*|baskan\w*) /.test(n)) return undefined; // kurul anlamındaki komisyon
    const yuzde = extractPercents(q);
    if (!yuzde.length) return undefined;
    const rol = esle(l, yuzde, [...bul(l, /komisyon\w*|\bcommissions?\b/g, 'kom'), ...kdvAdlari(l), ...bul(l, /tevkif\w*/g, 'tev'), ...bul(l, /stopaj\w*|withholding(?: tax)?|gelir vergisi kesintisi/g, 'sto')]);
    if (!rol) return null;
    const al = (ad) => [...new Set(yuzde.filter((p, i) => rol[i] === ad).map((p) => p.value))];
    const kom = al('kom'); const kdvO = al('kdv'); const sto = al('sto');
    if (!kom.length) return undefined; // "5.000 TL komisyon faturası, %20 KDV": düz KDV hesabı
    const para = extractMoney(q, isEn);
    if (kom.length > 1 || kdvO.length > 1 || sto.length > 1 || para.length !== 1 || !(kom[0] > 0 && kom[0] < 100) || (kdvO.length && ![1, 10, 20].includes(kdvO[0]))) return null;
    if (ADETLI.test(n) || /bsmv|iskonto|discount|dahil|inclusive|including/.test(l) || (!kdvO.length && kdvAdlari(l).length) || (!sto.length && / (stopaj\w*|withholding) /.test(n) && !/\d\s*\/\s*10/.test(l))) return null;
    const ana = para[0];
    // Tutar komisyonun kendisiyse ("5.000 TL komisyon, oranı %5") satış tutarı sorulmuştur
    if (/^\S{0,4}\s*(?:\w+ ){0,1}komisyon/.test(l.slice(ana.son)) && !/^\S{0,4}\s*(?:satis\w*|ciro\w*|tahsilat\w*) /.test(l.slice(ana.son)) || /komisyon\w*(?: tutari| bedeli)?\s*[:=]?\s*$/.test(l.slice(0, ana.start))) return null;
    const tev = tevkifatOrani(l, al('tev'));
    if (tev === null || (tev && !kdvO.length)) return null;
    const pazar = PAZARYERI.test(n);
    if (sto.length && (pazar ? sto[0] !== 1 : !(sto[0] >= 5 && sto[0] < 50))) return null; // e-ticaret stopajı %1 ve matrahı satış; diğerlerinde matrah komisyon

    const F = (x) => `${fmt(x, isEn)} ${ana.cur}`; const Y = (v) => yuzdeYaz(v, isEn);
    const k = round2(ana.value * kom[0] / 100); const kdv = kdvO.length ? round2(k * kdvO[0] / 100) : 0; const tevT = round2(kdv * tev);
    const st = sto.length ? round2((pazar ? ana.value : k) * sto[0] / 100) : 0; const net = round2(k + kdv - tevT - (pazar ? 0 : st));
    const lines = [isEn ? `Commission: ${F(ana.value)} × ${Y(kom[0])} = ${F(k)}` : `Komisyon: ${F(ana.value)} × ${Y(kom[0])} = ${F(k)}`];
    if (kdvO.length) lines.push(isEn ? `VAT: ${F(k)} × ${Y(kdvO[0])} = ${F(kdv)}; commission invoice ${F(k + kdv)}` : `KDV: ${F(k)} × ${Y(kdvO[0])} = ${F(kdv)}; komisyon faturası ${F(k + kdv)}`);
    if (tev) lines.push(isEn ? `VAT withholding ${Math.round(tev * 10)}/10: ${F(tevT)} paid via KDV-2 (360)` : `Tevkifat ${Math.round(tev * 10)}/10: ${F(tevT)} KDV-2 ile ödenir (360)`);
    if (st && !pazar) lines.push(isEn ? `Withholding tax: ${F(k)} × ${Y(sto[0])} = ${F(st)} (360)` : `Stopaj: ${F(k)} × ${Y(sto[0])} = ${F(st)} (360)`);
    if (tev || (st && !pazar)) lines.push(isEn ? `Payable to the agent: ${F(net)}` : `Aracıya ödenecek net: ${F(net)}`);
    if (st && pazar) lines.push(isEn ? `E-commerce withholding: ${F(ana.value)} × ${Y(1)} = ${F(st)} (base is the sale excluding VAT; commission is not deducted)` : `E-ticaret stopajı: ${F(ana.value)} × ${Y(1)} = ${F(st)} (matrah KDV hariç satış, komisyon düşülmez; satıcıda 193)`);
    if (!kdvO.length && !st && / (kalir|kalan|kaliyor|kalacak|ele gecen|elime|remain\w*|left) /.test(n)) lines.push(isEn ? `Remaining: ${F(ana.value - k)}` : `Kalan: ${F(ana.value - k)}`);
    return { kind: 'komisyon', values: { tutar: ana.value, komisyon: k, kdv, tevkifat: tevT, stopaj: st, net }, lines };
  }

  /* ---------- Temel finansal oranlar ---------- */
  const ORAN_ADI = {
    cari: /cari (?:oran|likidite)\w*|\bcurrent ratio/g,
    asit: /asit[- ]?test\w*(?: oran\w*)?|likidite oran(?:i|ini|imiz)?\b|\bacid[- ]?test(?: ratio)?|\bquick ratio/g,
    brutMarj: /brut (?:satis )?kar\w* (?:marj|oran)\w*|brut marj\w*|\bgross (?:profit )?margin/g,
    netMarj: /net (?:donem )?kar\w* (?:marj|oran)\w*|net marj\w*|\bnet (?:profit )?margin/g,
    borcOz: /(?:toplam )?borc\w*\s*(?:\/|-|bolu)?\s*oz ?(?:sermaye|kaynak)\w* oran\w*|(?:toplam )?borc\w*\s*\/\s*oz ?(?:sermaye|kaynak)\w*|\bdebt[- ]?(?:to[- ]|\/ ?)equity(?: ratio)?/g
  };
  const KALEM = [ // uzun ad önce: "satışların maliyeti" satış, "kısa vadeli borç" borç sanılmasın
    ['kvyk', /kisa vadeli (?:yabanci kaynak|borc|yukumluluk)\w*(?: toplami)?|\bkvyk\w*|\b(?:current|short[- ]term) liabilit(?:y|ies)/g],
    ['kfb', /\bshort[- ]term (?:debts?|borrowings?|loans?)/g], // yalnız finansal borç: cari oranın paydası değildir
    ['uvyk', /uzun vadeli (?:yabanci kaynak|borc|yukumluluk)\w*(?: toplami)?|\buvyk\w*|\b(?:long[- ]term|non[- ]?current) (?:liabilit(?:y|ies)|debts?|borrowings?)/g],
    ['donen', /donen varlik\w*(?: toplami)?|\bcurrent assets?/g],
    ['smm', /satis(?:lar)?in(?:in)? maliyet\w*|satilan \w+(?:lar|ler)?\w* maliyet\w*|\bsmm\b|\bcost of (?:goods sold|sales|revenues?)|\bcogs\b/g],
    ['brut', /brut (?:satis )?kar\w*|\bgross profit/g],
    ['net', /net (?:donem )?kar\w*|\bnet (?:profit|income|earnings)/g],
    ['satis', /(?:net )?satis\w*(?: hasilat\w*| gelir\w*| tutar\w*)?|\bhasilat\w*|\bciro\w*|\b(?:net )?(?:sales|revenues?|turnover)/g],
    ['stok', /\bstok\w*|\bticari mal\w*|\binventor(?:y|ies)|\bstocks?\b/g],
    ['ozk', /oz ?(?:sermaye|kaynak)\w*|\b(?:shareholders?'? |owners?'? |total )?equity/g],
    ['borc', /toplam (?:borc|yabanci kaynak|yukumluluk)\w*|\byabanci kaynak\w*|\bborc\w*|\btotal (?:debts?|liabilit(?:y|ies))|\bdebts?\b|\bliabilit(?:y|ies)\b/g]
  ];
  function computeOranlar(q, isEn) {
    let l = fold(q);
    if (!/oran|marj|ratio|margin|cari likidite|borc|debt/.test(l)) return undefined;
    const sil = (re) => { let var_ = false; l = l.replace(re, (m) => { var_ = true; return ' '.repeat(m.length); }); return var_; };
    const istenen = Object.keys(ORAN_ADI).filter((k) => sil(ORAN_ADI[k]));
    if (!istenen.length) return undefined;
    // Tarih ve yıl tutar değildir
    const tarihsiz = String(q).replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b|\b(?:19|20)\d\d\b(?![.,]?\d)/g, (m) => ' '.repeat(m.length)).replace(/\b\d{1,2}(?= (?:Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık|January|February|March|April|May|June|July|August|September|October|November|December)\b)/gi, (m) => ' '.repeat(m.length));
    const sayi = extractMoney(tarihsiz, isEn, true).map((x) => ({ v: x.value, cur: x.cur, start: x.start, end: x.son }));
    if (!sayi.length) return undefined; // "Cari oran nedir?": kavram sorusu
    if (/%|yuzde|per ?cent|zarar|\bloss/.test(l) || new Set(sayi.map((x) => x.cur).filter(Boolean)).size > 1 || sayi.length > 6) return null;
    const ad = [];
    KALEM.forEach(([k, re]) => { l = l.replace(re, (m, i) => { ad.push({ ad: k, start: i, end: i + m.length }); return ' '.repeat(m.length); }); });
    const rol = esle(l, sayi, ad);
    if (!rol || new Set(rol).size !== rol.length) return null;
    const p = Object.fromEntries(rol.map((k, i) => [k, sayi[i].v]));
    const kisa = p.kvyk !== undefined ? p.kvyk : p.kfb;
    if (p.borc === undefined && kisa !== undefined && p.uvyk !== undefined) p.borc = kisa + p.uvyk;
    const S = (x) => x.toLocaleString(isEn ? 'en-US' : 'tr-TR', { maximumFractionDigits: 2 });
    const O = (x) => fmt(x, isEn); const Y = (x) => yuzdeYaz(x * 100, isEn);
    const var2 = (...k) => k.every((x) => p[x] !== undefined);
    const T = isEn
      ? { cari: 'Current ratio = current assets / current liabilities', asit: 'Acid-test = (current assets − inventory) / current liabilities', smm: 'Gross margin = (net sales − cost of sales) / net sales', brut: 'Gross margin = gross profit / net sales', net: 'Net margin = net profit / net sales', bo: 'Debt-to-equity = total debt / equity' }
      : { cari: 'Cari oran = dönen varlıklar / kısa vadeli borçlar', asit: 'Asit-test = (dönen varlıklar − stoklar) / kısa vadeli borçlar', smm: 'Brüt kâr marjı = (net satışlar − satışların maliyeti) / net satışlar', brut: 'Brüt kâr marjı = brüt kâr / net satışlar', net: 'Net kâr marjı = net kâr / net satışlar', bo: 'Borç/özsermaye = toplam borç / özsermaye' };
    const H = {
      cari: () => (var2('donen', 'kvyk') && p.kvyk > 0 ? [p.donen / p.kvyk, `${T.cari} = ${S(p.donen)} / ${S(p.kvyk)}`, O] : null),
      asit: () => (var2('donen', 'stok', 'kvyk') && p.kvyk > 0 && p.stok <= p.donen ? [(p.donen - p.stok) / p.kvyk, `${T.asit} = (${S(p.donen)} − ${S(p.stok)}) / ${S(p.kvyk)}`, O] : null),
      brutMarj: () => (!(p.satis > 0) || (p.brut === undefined) === (p.smm === undefined) ? null : p.brut !== undefined ? (p.brut <= p.satis ? [p.brut / p.satis, `${T.brut} = ${S(p.brut)} / ${S(p.satis)}`, Y] : null) : [(p.satis - p.smm) / p.satis, `${T.smm} = (${S(p.satis)} − ${S(p.smm)}) / ${S(p.satis)}`, Y]),
      netMarj: () => (var2('net', 'satis') && p.satis > 0 && p.net <= p.satis ? [p.net / p.satis, `${T.net} = ${S(p.net)} / ${S(p.satis)}`, Y] : null),
      borcOz: () => (var2('borc', 'ozk') && p.ozk > 0 ? [p.borc / p.ozk, `${T.bo} = ${p.uvyk !== undefined && kisa !== undefined ? `(${S(kisa)} + ${S(p.uvyk)})` : S(p.borc)} / ${S(p.ozk)}`, O] : null)
    };
    const sonuc = istenen.map((k) => [k, H[k]()]);
    if (sonuc.some(([, x]) => !x)) return null; // sorulan oranlardan birinin verisi eksik
    return { kind: 'oran', values: Object.fromEntries(sonuc.map(([k, x]) => [k, Math.round(x[0] * 1e4) / 1e4])), lines: sonuc.map(([, x]) => `${x[1]} = ${x[2](x[0])}`) };
  }

  /*
   * compute(soru, { isEn }) → null | { kind, values, lines, prompt, card }
   * Aynı anda iki türün tetiklenmesi → belirsiz, null. İskonto ve komisyon matrahı değiştirdiği için düz KDV hesabının yerine geçer.
   */
  function compute(question, opts = {}) {
    const isEn = !!opts.isEn;
    const q = isEn ? String(question || '') : sozRakam(question);
    if (!q.trim() || !/\d/.test(q)) return null;
    const dene = (fn) => { try { return fn(q, isEn); } catch { return null; } };
    const [isk, kom, oran] = [computeIskonto, computeKomisyon, computeOranlar].map(dene);
    if (isk === null || kom === null || oran === null) return null;
    const hits = [isk, kom, oran, ...[computeKur, ...(isk || kom ? [] : [computeKdv]), computeAmortisman].map(dene)].filter(Boolean);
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
  /* 2027 beyan ve ödeme günleri VUK md. 18'e göre hesaplanmış PLANLAMA tarihleridir (kanuni gün tatile rastlarsa izleyen ilk iş günü).
   * GİB'in sirkülerle verdiği özel uzatmalar burada yoktur; beyan etmeden önce gib.gov.tr'den ayrıca doğrulanır.
   * tr: beyanname ekranı ve raporu; kartTr / kartEn: takvim kartının sonuna eklenen kısa hâli. Canlı isteme (prompt) eklenmez. */
  const PLAN_NOTU = Object.freeze({
    tr: '2027 beyan ve ödeme günleri VUK md. 18\'e göre hesaplanan planlama tarihleridir; GİB\'in özel uzatmasını ayrıca doğrula.',
    kartTr: ' Planlama tarihidir; GİB özel uzatmasını ayrıca doğrula.', kartEn: ' Planning date; check separately for a special GİB extension.'
  });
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
    const kdv2 = / (kdv ?2|kdv-2|kdv iki|(?:2|iki) (?:no ?lu|numarali) (?:kdv|katma deger)|sorumlu sifat\w*|kdv[ -]?1 (?:ve|ile) 2|vat[ -]?2|vat two|reverse[- ]charge) /.test(n);
    if (kdv2) found.push({ id: 'kdv2', label: 'KDV-2', day: 25 });
    if (/ (muhsgk|muhtasar) /.test(n)) found.push({ id: 'muhsgk', label: 'MUHSGK', day: 26 });
    if (/ (gecici vergi|provisional tax) /.test(n)) found.push({ id: 'gecici', label: 'Geçici vergi', day: 17 });
    if (/ (kdv ?1|kdv-1|vat[ -]?1|vat one) /.test(n) || (!kdv2 && / (kdv|vat return) /.test(n))) found.push({ id: 'kdv1', label: 'KDV-1', day: 28 });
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
    const q = isEnOpt === true ? String(question || '') : sozRakam(question);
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
    const tr = now instanceof Date && !isNaN(now) ? new Date(now.getTime() + 3 * 3600000) : null;
    const today = tr ? utc(tr.getUTCFullYear(), tr.getUTCMonth(), tr.getUTCDate()) : null;
    let periodYear = years[0];
    if (!periodYear) {
      if (!today) return null;
      const base = today.getUTCFullYear();
      periodYear = [base - 1, base, base + 1].find((y) => nextBusinessDay(rawDeadline(type, y, periodIdx)) >= today);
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
      card: '📅 ' + line + (final.getUTCFullYear() >= 2027 ? PLAN_NOTU[isEn ? 'kartEn' : 'kartTr'] : '')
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

  return { parseNum, extractMoney, extractPercents, sozRakam, compute, deadlineFor, nextBusinessDay, isFigureQuestion, checkDeadlineAnswer, HOLIDAYS, HALF_DAYS, PLAN_NOTU };
}));
