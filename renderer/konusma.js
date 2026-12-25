'use strict';
/* ============================================================
 * Canlı İngilizce okuma yardımları (24.12.2026, NAZALI) — saf mantık; DOM, ağ, depo YOK.
 *  1) kopru: cevap beklenirken gösterilen kısa başlangıç cümlesi
 *  2) vurguSec / parcala: cevaptaki en kritik 3-5 terim (metin değişmez, yalnız parçalara ayrılır)
 *  3) sadelestir: YALNIZ modelin canlı yazdığı İngilizceye uygulanır; hazır/kilitli metinlere uygulanmaz
 *  4) telaffuz: cevapta geçen zor terimlerin okunuşu
 *  5) davranissal / starDuzelt: "Tell me about a time..." → Situation / Action / Result satırları
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KONUSMA = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const alt = (t) => String(t || '').toLowerCase().replace(/[’‘]/g, "'");

  /* ---------- 5) Davranışsal soru ---------- */
  const DAVRANIS = [
    /\b(?:tell|talk to) (?:me|us) about (?:a|an|any|one|the last) (?:\w+ ){0,3}(?:time|situation|mistake|error|challenge|problem|conflict|disagreement|deadline|client|example)\b/,
    /\b(?:describe|share|recall|think of) (?:a|an|any|one) (?:\w+ ){0,3}(?:time|situation|mistake|error|challenge|problem|conflict|example)\b/,
    /\bgive (?:me|us) an example of (?:a time|when|how you)\b/,
    /\bhow (?:did|do|would) you (?:handle|deal with|manage|react to|cope with|work under|respond to|solve) (?:\w+ ){0,3}(?:mistakes?|errors?|tight deadlines?|difficult (?:clients?|customers?|situations?|people|colleagues?)|angry clients?|pressure|stress|conflicts?|disagreements?)\b/,
    /\bhave you ever (?:made|missed|had|faced|experienced) (?:a|an|any) (?:\w+ ){0,3}(?:mistake|error|deadline|conflict|problem|challenge)\b/,
    /\b(?:tell (?:me|us) about|describe|share|give (?:me|us) an example of) (?:a|an|any|your last) (?:\w+ ){0,3}(?:conflict|disagreement|argument)\b/,
    /\b(?:have you ever|did you ever) (?:disagreed?|argued?|had an argument)\b/,
    /\bhow (?:did|do|would) you (?:handle|deal with|manage|resolve|solve) (?:\w+ ){0,3}(?:conflicts?|disagreements?|arguments?)\b/,
    /\bwhat (?:was|is) (?:the|your) (?:biggest|most difficult|hardest) (?:\w+ )?(?:mistake|challenge|problem|situation)\b/
  ];
  const davranissal = (q) => { const t = alt(q); return DAVRANIS.some((r) => r.test(t)); };

  // Adayın verdiği iki gerçek örnek (24.12.2026 22:48). Bunların dışında olay, müşteri adı, tutar ya da tarih eklenmez
  const ORNEK = [
    { id: 'takvim', re: /\b(deadlines?|pressure|stress\w*|workload|busy|prioriti[sz]\w*|on time|difficult (?:clients?|customers?)|late documents?|missing documents?|yogun\w*|baski\w*|stres\w*|yetis\w*|son tarih\w*|sikisik\w*|zor musteri\w*|eksik belge\w*)\b/,
      en: 'Situation: At Crowe, I had seven clients with the same monthly VAT and withholding deadlines.\nAction: I kept a calendar, asked for missing documents early and told my manager about delays.\nResult: The returns were filed on time.',
      tr: 'Durum: Crowe\'da yedi müşterinin aylık KDV ve MUHSGK takvimi aynı günlere geliyordu. Eylem: Takvim tuttum, eksik belgeleri erken istedim, gecikmeyi yöneticime bildirdim. Sonuç: Beyannameler zamanında verildi.' },
    { id: 'mutabakat', re: /\b(mistakes?|errors?|wrong|problems?|challeng\w*|difficult situations?|difference|discrepanc\w*|reconcil\w*|solved?|hata\w*|sorun\w*|problem\w*|zorlan\w*|zorluk\w*|fark(?:i|ini)? (?:bul|yakala)\w*)\b/,
      en: 'Situation: At KPMG, serving Borusan, I found a difference in a month-end account reconciliation.\nAction: I checked the SAP FI and MM records and found the cause.\nResult: With my manager\'s approval, I corrected it before closing.',
      tr: 'Durum: KPMG üzerinden Borusan\'da ay sonu cari mutabakatında bir fark gördüm. Eylem: SAP FI ve MM kayıtlarını karşılaştırıp nedenini buldum. Sonuç: Kapanıştan önce yönetici onayıyla düzelttim.' }
  ];
  const katla = (q) => alt(q).replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/\u0307/g, '');
  // Uyuşmazlık örneği (adayın metni, 24.12.2026 23:28). İşyeri ve isim yoktur; teyit=true → kart "kendi yaşadığınla örtüşsün" notunu taşır
  const uyusmazlik = (kim, is, kimTr, isTr) => ({ id: 'uyusmazlik', teyit: true,
    en: `Situation: During a busy month-end, ${kim} and I disagreed on how to prioritize ${is}.\nAction: I stayed calm, listened first, and we checked the deadlines together to split the work.\nResult: We didn't miss the deadline, finished with zero errors, and worked more smoothly afterward.`,
    tr: `Durum: Yoğun bir ay sonunda ${kimTr} ${isTr} önceliği konusunda anlaşamadık. Eylem: Sakin kaldım, önce dinledim; son tarihlere birlikte bakıp işi paylaştık. Sonuç: Tarihi kaçırmadık, hatasız bitirdik ve sonrasında daha uyumlu çalıştık.` });
  const UYUSMAZLIK = {
    ekip: uyusmazlik('a teammate', 'pending reconciliations', 'bir ekip arkadaşımla', 'bekleyen mutabakatların'),
    musteri: uyusmazlik('a client', 'late invoices', 'bir müşteriyle', 'geciken faturaların'),
    departman: uyusmazlik('another department', 'late invoices', 'başka bir departmanla', 'geciken faturaların')
  };
  function starOrnek(q) {
    const t = katla(q);
    if (/\b(conflict\w*|disagree\w*|argument|colleagues?|teammates?|coworkers?|catisma\w*|anlasmazlik\w*|uyusmazlik\w*|tartis\w*)\b/.test(t)) {
      if (/\b(manager|boss|supervisor|yonetici\w*|mudur\w*)\b/.test(t)) return null; // yöneticiyle uyuşmazlık için örnek yok: kart uyarır
      return /\b(clients?|customers?|musteri\w*)\b/.test(t) ? UYUSMAZLIK.musteri : /\b(departments?|departman\w*|birim\w*)\b/.test(t) ? UYUSMAZLIK.departman : UYUSMAZLIK.ekip;
    }
    return ORNEK.find((o) => o.re.test(t)) || (davranissal(q) || /\b(somut (bir )?ornek\w*|basiniza gelen)\b/.test(t) ? ORNEK[1] : null);
  }
  const TR_DAVRANIS = /\b(anlat\w*|bahse\w*|ornek ver\w*|ne yaptiniz|nasil (basa ciktiniz|yonettiniz|cozdunuz|yetistirdiniz)|hic hata\w*|yasadiginiz|yaptiginiz bir)\b/;
  const trDavranissal = (q) => TR_DAVRANIS.test(katla(q));

  // Sesli okunacak biçim: Türkçede "Durum: / Eylem: / Sonuç:" etiketleri söylenmez
  const ornekMetni = (o, en) => (en ? o.en : o.tr.replace(/(^|\s)(?:Durum|Eylem|Sonuç):\s*/g, '$1').trim());
  const ornekIstegi = (q) => davranissal(q) || trDavranissal(q) || /\b(somut (bir )?ornek\w*|basiniza gelen)\b/.test(katla(q));

  // Satır düzeni: model etiketleri aynı satıra yazdıysa ayırır. Etiket yoksa metne dokunmaz
  function starDuzelt(t) {
    const s = String(t || '');
    if (!/\bSituation\s*:/i.test(s)) return s;
    return s.replace(/\s*[-•*]*\s*\b(Situation|Action|Result)\s*:\s*/gi, (m, e) => `\n${e.charAt(0).toUpperCase()}${e.slice(1).toLowerCase()}: `).trim();
  }

  /* ---------- 1) Köprü cümlesi ---------- */
  function kopru(q, { soruSayisi = 0, isTech = false, star = false } = {}) {
    const t = alt(q);
    if (soruSayisi >= 3) return 'Let me address each point briefly...';
    if (soruSayisi === 2) return 'Let me address both points briefly...';
    if (star || davranissal(q)) return 'A good example comes to mind...';
    if (/\b(?:did|have) you\b/.test(t) && !/\b(?:how|what|which)\b/.test(t)) return 'Sure—in my previous role...';
    if (isTech) return /\b(?:how|which|what) (?:do|did|would|are|were) you\b|\byour (?:routine|process|closing|work)\b/.test(t) && !/\bwhat is\b/.test(t) ? 'Good question—in my daily routine...' : 'Sure, let me explain briefly...';
    if (/\b(?:experience|previous|last (?:job|role|company)|worked?|responsib\w*|did you|have you|kpmg|crowe|satguru|borusan)\b/.test(t)) return 'Sure—in my previous role...';
    return 'Sure, let me explain briefly...';
  }

  /* ---------- 2) Anahtar terim vurgusu ---------- */
  // [kalıp, ağırlık]: uzun sabit metinde en ağır terimler, kısa cevapta ilk geçenler vurgulanır
  const TERIM = [
    ['(?:seven|7) clients\'?', 9], ['20 to 25', 9], ['(?:January|February|March|April|May|June|July|August|September|October|November|December) 20\\d\\d', 9], ['four years', 8],
    ['KPMG', 8], ['Borusan(?: Holding)?', 7], ['Crowe', 7], ['NAZALI', 5], ['Satguru', 5],
    ['VAT [12]', 7], ['reverse[- ]charge', 7], ['Withholding Tax', 7], ['Stamp Tax', 5], ['e-Ledger', 7], ['Uniform Chart of Accounts', 6], ['SSI', 6], ['TURKSTAT', 6], ['CBRT', 6],
    ['SAP(?: FI)?', 6], ['MM', 4], ['MIRO', 4], ['Logo Tiger', 6], ['Orka', 5], ['Luca', 5], ['Flovo', 3], ['SMMM', 7], ['EP[Iİ]A[SŞ]', 6], ['YEKDEM', 6],
    ['(?:335|360|361|646|656|181|600|191|391|190|258|522)', 6]
  ];
  const SOL = '(?<![A-Za-z0-9_.,/-])'; const SAG = '(?![A-Za-z0-9_/]|[.,]\\d|-\\d)';
  const TERIM_RE = new RegExp(`${SOL}(?:${TERIM.map((x) => x[0]).join('|')})${SAG}`, 'gi');
  const agirlik = (s) => { const x = TERIM.find((y) => new RegExp(`^(?:${y[0]})$`, 'i').test(s)); return x ? x[1] : 0; };
  // Kısa kelimeler yalnız büyük harfle terimdir ("mm", "luca" değil)
  const gecerli = (s) => !/^(?:mm|ssi|sap|may 20\d\d)$/.test(s);
  function vurguSec(metin, max = 5) {
    const t = String(metin || '');
    const l = [];
    for (const m of t.matchAll(TERIM_RE)) {
      const k = m[0].toLowerCase();
      if (gecerli(m[0]) && !l.some((x) => x.k === k)) l.push({ k, sira: m.index, a: agirlik(m[0]) });
    }
    const uzun = t.split(/\s+/).length > 100;
    const sec = uzun ? l.slice().sort((x, y) => y.a - x.a || x.sira - y.sira).slice(0, max) : l.slice(0, max);
    return new Set(sec.map((x) => x.k));
  }
  // Metni parçalar; parçaların birleşimi her zaman girdinin AYNISIDIR. Her terim cevapta bir kez vurgulanır (kalan kümesinden düşer)
  function parcala(satir, kalan) {
    const s = String(satir || '');
    const out = [];
    let son = 0;
    const e = s.match(/^(?:Situation|Action|Result):/);
    if (e) { out.push({ tur: 'etiket', metin: e[0] }); son = e[0].length; }
    for (const m of s.matchAll(TERIM_RE)) {
      const k = m[0].toLowerCase();
      if (m.index < son || !gecerli(m[0]) || !kalan || !kalan.has(k)) continue;
      kalan.delete(k);
      if (m.index > son) out.push({ tur: 'metin', metin: s.slice(son, m.index) });
      out.push({ tur: 'terim', metin: m[0] });
      son = m.index + m[0].length;
    }
    if (son < s.length) out.push({ tur: 'metin', metin: s.slice(son) });
    return out;
  }

  /* ---------- 3) Yazı dili → konuşma dili (yalnız canlı İngilizce) ---------- */
  const buyuk = (kaynak, yeni) => (/^[A-Z]/.test(kaynak) ? yeni.charAt(0).toUpperCase() + yeni.slice(1) : yeni);
  const BAGLAC = [
    [/\b(?:furthermore|moreover|additionally|in addition)\b,?/gi, 'also'], [/\b(?:consequently|therefore|thus|hence)\b,?/gi, 'so'], [/\b(?:nevertheless|nonetheless)\b,?/gi, 'still']
  ];
  const KALIP = [
    [/\bensuring compliance with\b/gi, 'following'], [/\bensured compliance with\b/gi, 'followed'], [/\bensures compliance with\b/gi, 'follows'], [/\bensure compliance with\b/gi, 'follow'],
    [/\bin order to\b/gi, 'to'], [/\bprior to\b/gi, 'before'], [/\butili[sz]ing\b/gi, 'using'], [/\butili[sz]ed\b/gi, 'used'], [/\butili[sz]e\b/gi, 'use']
  ];
  // Cümle sonunda kısaltma olmaz ("Yes, it is."): arkasından kelime gelmesi şarttır
  const KISALT = [
    [/\bcan ?not(?= [a-z])/gi, "can't"], [/\bwill not(?= [a-z])/gi, "won't"],
    [/\b(do|does|did|is|are|was|were|have|has|had|would|could|should) not(?= [a-z])/gi, (m, f) => `${f}n't`],
    [/\bI am(?= [a-z])/g, "I'm"], [/\bI will(?= [a-z])/g, "I'll"], [/\bI have(?= (?:been|used|worked|prepared|handled|done|also)\b)/g, "I've"],
    [/\b(it|that) is(?= [a-z])/gi, (m, f) => `${f}'s`], [/\b(we|they|you) are(?= [a-z])/gi, (m, f) => `${f}'re`]
  ];
  // Türkçe "KKEG" İngilizce cevapta söylenmez: her biçimi "non-deductible expenses" olur. Terim yoksa metin aynen döner
  const KK = "(?:KKEG|K\\.K\\.E\\.G\\.?|kanunen kabul edilmeyen gider(?:ler)?)(?:['’]?s)?(?![A-Za-zçğıöşü0-9])";
  const ND = '(?:non-?\\s?deductible|disallowed|disallowable)(?:\\s+(?:business\\s+)?(?:expenses?|items?|costs?))?';
  const kr = (k) => new RegExp(k, 'gi');
  function enTerim(metin) {
    const t = String(metin || '');
    if (!kr(KK).test(t)) return t;
    return t
      .replace(kr(`(${ND})\\s*(?:\\((?:[^()]{0,30}\\s)?["“]?${KK}["”]?[^()]{0,20}\\)|,?\\s*(?:or|also called|called|known as|/)\\s*["“]?${KK}["”]?(?:\\s+in\\s+(?:Turkey|Turkish))?)`), '$1')
      .replace(kr(`${KK}\\s*(?:\\((${ND})\\)|(?:,\\s*(?:or|meaning|which means)?|\\bor|\\bmeaning|/)\\s*(${ND}))`), (m, a, b) => a || b)
      .replace(kr(`\\b(a|an|one|each|every)\\s+${KK}(?:\\s+(expense|item|cost|adjustment|account))?`), (m, a, ek) => `${/^an$/i.test(a) ? a[0] : a} non-deductible ${ek || 'expense'}`)
      .replace(kr(`${KK}\\s+(expenses?|items?|costs?|adjustments?|accounts?|amounts?)\\b`), 'non-deductible $1')
      .replace(kr(KK), 'non-deductible expenses')
      .replace(/(non-deductible expenses), (?=(?:is|are|was|were|can|cannot|must|should|do|does)\b)/gi, '$1 ')
      .replace(/(^|[.!?]\s+|\n)non-deductible/g, '$1Non-deductible');
  }
  function sadelestir(metin) {
    let s = enTerim(metin);
    s = s.replace(/\b(?:in conclusion|to conclude|in summary|to summari[sz]e),?\s+([a-z])/gi, (m, h) => h.toUpperCase());
    BAGLAC.forEach(([re, y]) => {
      s = s.replace(re, (m, i) => {
        const basta = /(?:^|[.!?:)\n]\s*)$/.test(s.slice(0, i));
        return basta ? `${buyuk('A', y)}${y === 'so' ? '' : ','}` : y;
      });
    });
    KALIP.forEach(([re, y]) => { s = s.replace(re, (m) => buyuk(m, y)); });
    KISALT.forEach(([re, y]) => { s = s.replace(re, y); });
    return s.replace(/\bAlso, (I|we) also\b/g, (m, o) => `${o === 'we' ? 'We' : o} also`).replace(/, (also|so|still),/g, ', $1');
  }

  /* ---------- 4) Telaffuz şeridi ---------- */
  // [terim, düz okunuş, vurgulu okunuş (BÜYÜK hece vurguludur; adayın kartı 24.12.2026 23:33), diğer yazımlar]
  const OKUNUS = [
    ['reconciliation', 'rekınsilieyşın', 're-kın-si-li-EY-şın'], ['accrual', 'ekruıl', 'e-KRU-ıl'], ['statutory', 'steçütöri', 'STE-çü-tö-ri'], ['liquidation', 'likvideyşın', 'lik-vi-DEY-şın'],
    ['withholding', 'vitholding', 'vit-HOL-ding'], ['provisional', 'provijınıl', 'prı-Vİ-jı-nıl'], ['receivable', 'risivıbıl', 'ri-Sİ-vı-bıl'], ['payable', 'peyıbıl', 'PEY-ı-bıl'],
    ['depreciation', 'diprişieyşın', 'di-pri-şi-EY-şın'], ['compliance', 'kımplayıns', 'kım-PLA-yıns'], ['revaluation', 'rivalyueyşın', 'ri-vel-yu-EY-şın'], ['legislation', 'lecisleyşın', 'le-cis-LEY-şın'],
    ['registry', 'recistri', 'RE-cis-tri'], ['subsidiary', 'sıbsidyeri', 'sıb-SİD-ye-ri', 'subsidiaries'], ['inventory', 'invıntori', 'İN-vın-to-ri', 'inventories'], ['prioritize', 'prayorıtayz', 'pray-OR-ı-tayz', 'prioritizing'],
    ['reverse-charge', 'rivörs çarc', 'ri-VÖRS çarc', 'reverse charge'], ['deduction', 'didakşın', 'di-DAK-şın'], ['trial balance', 'trayıl belıns', 'TRA-yıl BE-lıns'], ['journal entry', 'cörnıl entri', 'CÖR-nıl ENT-ri', 'journal entries'],
    ['debt', 'det', 'det'], ['receipt', 'risiit', 'ri-SİİT'], ['mortgage', 'morgıc', 'MOR-gıc'], ['ledger', 'lecır', 'LE-cır']
  ];
  function telaffuz(metin, max = 4) {
    const t = String(metin || '');
    return OKUNUS.map(([k, o, v, cogul]) => ({ k, o, v, i: t.search(new RegExp(`\\b(?:${k}s?${cogul ? `|${cogul}` : ''})\\b`, 'i')) }))
      .filter((x) => x.i >= 0).sort((a, b) => a.i - b.i).slice(0, max).map((x) => ({ terim: x.k, okunus: x.o, vurgulu: x.v }));
  }

  return { kopru, davranissal, trDavranissal, starOrnek, ornekMetni, ornekIstegi, ORNEK, UYUSMAZLIK, starDuzelt, vurguSec, parcala, sadelestir, enTerim, telaffuz, OKUNUS };
}));
