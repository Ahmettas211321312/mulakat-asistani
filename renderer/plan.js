'use strict';
/* ============================================================
 * İlana göre çalışma planı (özellik 3) — saf yardımcılar, DOM/ağ yok.
 * İlan metni maddelere ayrılır; teknik maddeler bilgi bloklarıyla, diğer şartlar CV ile karşılaştırılır.
 * Sonuç: hazır / çalış / eksik listesi ve gün gün plan. Yapay zekâ isteği yoktur, sonuç anında gelir.
 * ============================================================ */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(
    isNode ? () => require('./tr_muhasebe_2026.js') : () => root.TR_MUHASEBE_2026,
    isNode ? () => require('./takip.js') : () => root.TAKIP
  );
  if (isNode) module.exports = api;
  else root.PLAN = api;
}(typeof self !== 'undefined' ? self : this, (muhApi, takipApi) => {
  const READY_SCORE = 80;     // son provaların ortalaması bu puandaysa konu "hazır"
  const MAX_TOPICS = 24;
  const MAX_UNKNOWN = 6;

  const norm = (t) => muhApi().norm(t);

  // İlan dilinin soru dilinden farklı kalıpları → konu (soru eşleştiricisi bunları tek başına yakalamaz)
  const ALIASES = [
    [/ (genel muhasebe|tekduzen|hesap plani|muhasebe kayit|yevmiye|general ledger|general accounting|bookkeeping)/, 'kayit_detay:mizan_temel'],
    [/ (kapanis|donem sonu|ay sonu|yil sonu|month end|year end|closing)/, 'kapanis_aylik_3aylik_yillik'],
    [/ (mutabakat|cari hesap|banka islem|banka hareket|banka hesap|reconcil)/, 'mutabakat_babs'],
    [/ (kdv|vat return|vat declar)/, 'kdv1'],
    [/ (tevkifat|kdv 2|sorumlu sifat)/, 'kdv2_tevkifat'],
    [/ (muhtasar|muhsgk|bordro|payroll|withholding)/, 'bordro_muhsgk'],
    [/ (ozluk|sgk bildir|sgk islem|ucret hesap)/, 'bordro_detay:brut_net'],
    [/ (gecici vergi|provisional tax|advance tax)/, 'gecici_vergi'],
    [/ (kurumlar vergisi|corporate tax|corporate income tax)/, 'kurumlar_vergisi'],
    [/ (rutin beyan|beyannameler|vergi mevzuat|tax compliance)/, 'kayit_detay:rutin_beyan'],
    [/ (arsivle|tasnif)/, 'kayit_detay:arsiv'],
    [/ (beyanname|vergi mevzuat|tax return|tax declar|tax compliance)/, 'kdv1'],
    [/ (damga)/, 'diger_hesap_vergiler:damga'],
    [/ (e defter|edefter|e ledger)/, 'edefter_etds'],
    [/ (e fatura|efatura|e arsiv|e irsaliye|e invoice)/, 'efatura_earsiv'],
    [/ (sabit kiymet|demirbas|duran varlik|amortisman|fixed asset|depreciation)/, 'diger_hesap_vergiler:amortisman'],
    [/ (stok|envanter|inventory|sayim)/, 'stok_tms2'],
    [/ (maliyet|cost accounting|costing)/, 'maliyet_butce:maliyet_yontem'],
    [/ (butce|budget)/, 'maliyet_butce:butce'],
    [/ (nakit ak|nakit yonet|hazine|cash flow|treasury|cash management)/, 'maliyet_butce:nakit_tahmin'],
    [/ (raporla|finansal rapor|yonetim rapor|finansal analiz|mali tablo|finansal tablo|financial report|management report|financial statement|financial analysis)/, 'finansal_analiz'],
    [/ (fatura kontrol|fatura giris|fatura kayit|alim fatura|gelen fatura|tedarikci|satici odeme|odeme listesi|accounts payable|vendor|supplier)/, 'ap_odeme'],
    [/ (siparis|irsaliye|3 way|three way|purchase order)/, 'uclu_eslestirme'],
    [/ (tahsilat|alacak takip|alacak yonet|accounts receivable|collection)/, 'diger_hesap_vergiler:supheli'],
    [/ (masraf|kredi karti|is avans|expense report|travel expense)/, 'kredi_karti_masraf'],
    [/ (ithalat|import)/, 'dis_ticaret:ithalat'],
    [/ (ihracat|export)/, 'dis_ticaret:ihracat'],
    [/ (ufrs|tfrs|ifrs)/, 'ufrs_vuk'],
    [/ (tms 12|ertelenmis|deferred tax)/, 'ertelenmis_vergi'],
    [/ (ic kontrol|internal control|gorevler ayri)/, 'ic_kontrol'],
    [/ (denetci|bagimsiz denetim|denetim surec|external audit|independent audit|auditor)/, 'denetim_tfrs:denetim_teknik'],
    [/ (konsolid|consolidat|grup sirket|intercompany)/, 'denetim_tfrs:konsolidasyon'],
    [/ (tms 21|kur degerleme|kur fark|currency revaluation|foreign currency)/, 'kapanis_aylik_3aylik_yillik:kur'],
    [/ (cek |cek$|cekler|senet)/, 'kayit_detay:cek_senet'],
    [/ (kredi takip|banka kredi|bank loan)/, 'diger_hesap_vergiler:kredi'],
    [/ (erp gecis|netsuite|veri aktarim|migration|altyapi kurulum)/, 'netsuite_erp'],
    [/ (dynamics|d365|navision)/, 'dynamics365'],
    [/ (yenilenebilir enerji|ruzgar (enerji|santral)|gunes enerji|elektrik uretim|enerji sirket|enerji sektor)/, 'enerji_uretim:beyanname'],
    [/ sap /, 'sap_fi'],
    [/ (excel|ms office)/, 'excel']
  ];

  // Program / belge / dil gibi şartlar: uygulama değil CV karşılar
  const PROGRAMS = [['SAP', / sap /], ['Logo', / logo /], ['Luca', / luca /], ['Netsis', / netsis /], ['Mikro', / mikro (yazilim|program|erp|muhasebe|fly|jump)|(logo|luca|netsis|sap) mikro /], ['Oracle', / oracle /], ['NetSuite', / netsuite /],
    ['Navision / Dynamics', / (navision|dynamics) /], ['Orka', / orka /], ['Zirve', / zirve (yazilim|program|musavir)/], ['Excel', / excel /], ['Power BI', / power bi /]];
  const PERSONAL = [
    { label: 'İngilizce', re: / (ingilizce|english) /, cv: / (ingilizce|english|ielts|toefl|yds|toeic) /, ask: 'İngilizceyi işinizde nasıl kullanıyorsunuz?' },
    { label: 'Üniversite mezuniyeti', re: / (mezun|lisans derece|lisans mezun|universite|fakulte|bachelor|degree|graduate)/, cv: / (mezun|lisans|universite|fakulte|bachelor|university|iktisat|isletme|maliye)/, ask: 'Eğitiminiz bu göreve sizi nasıl hazırladı?' },
    { label: 'SMMM ruhsatı', re: / (smmm|mali musavir|ruhsat|cpa) /, cv: / (smmm|mali musavir|ruhsat|cpa) /, ask: 'Mali müşavirlik ruhsatı süreciniz ne aşamada?' },
    { label: 'Ekip çalışması ve iletişim', re: / (ekip|takim calis|iletisim|insan iliski|team|communication)/, star: true, ask: 'Ekip içinde yaşadığınız bir anlaşmazlığı nasıl çözdünüz?' },
    { label: 'Analitik düşünme ve dikkat', re: / (analitik|dikkatli|detay|problem coz|cozum odak|analytical|attention to detail)/, star: true, ask: 'Fark ettiğiniz önemli bir hatayı ve sonucunu anlatır mısınız?' },
    { label: 'Yoğun tempo ve planlama', re: / (yogun tempo|stres|planlama|organizasyon|zaman yonet|deadline|time management|fast paced)/, star: true, ask: 'Aynı anda birden fazla teslim tarihini nasıl yönettiniz?' },
    { label: 'Askerlik durumu', re: / askerlik/, cv: / (askerlik|tecil|muaf|terhis)/, ask: 'Askerlik durumunuz nedir?' },
    { label: 'Seyahat ve ehliyet', re: / (seyahat|surucu belge|ehliyet|travel|driving licen)/, cv: / (ehliyet|surucu|seyahat|driving)/, ask: 'Seyahat engeliniz var mı?' }
  ];

  const REQ_RE = / (bilgi|hakim|deneyim|tecrube|takip|takib|hazirla|yurut|kontrol|sahip|kullan|yonet|analiz|raporla|destek|sagla|gercekles|duzenle|responsible|experience|knowledge|manage|prepare|ability|support|ensure|proficien)/;
  const HEAD_RE = /^(aranan nitelikler|genel nitelikler|sorumluluklar|is tanimi|gorev tanimi|araclar|nitelikler|requirements|responsibilities|qualifications|job description|tools)\b/;
  const PERK_RE = / (yemek kart|ozel saglik|servis imkan|yan hak|sunuyoruz|sizi bekliyor|basvuru|we offer|benefit|esit firsat|kvkk|aydinlatma)/;
  const STRONG_RE = / (zorunlu|sart|en az|mutlaka|cok iyi|ileri duzey|hakim|must|required|at least|strong|minimum)/;
  const SOFT_RE = / (tercihen|tercih sebebi|arti deger|preferred|nice to have|plus)/;

  function splitLines(jd) {
    return String(jd || '').split(/\r?\n|[•●▪◦;]|(?<=[a-zçğıöşü)]{2}[.!])\s+(?=[A-ZÇĞİÖŞÜ])/)
      .map((x) => x.replace(/^[\s\-–*·\d.)]+(?=\p{L})/u, '').replace(/\s+/g, ' ').trim())
      .filter((x) => x.length >= 3 && x.length <= 400);
  }

  function requiredYears(n) {
    const m = n.match(/ (\d{1,2})(?: (\d{1,2}))?(?: \+)? (?:yil|sene|year)/);
    return m ? Number(m[1]) : 0;
  }
  function cvYears(cvN) {
    const all = [...cvN.matchAll(/ (\d{1,2}) (?:yil|sene|year)/g)].map((m) => Number(m[1])).filter((x) => x <= 45);
    return all.length ? Math.max(...all) : 0;
  }

  // Bir ilan satırındaki teknik konular: kalıplar + virgül/ve ile ayrılan parçalarda soru eşleştiricisi
  function topicsOf(line) {
    const M = muhApi();
    const T = takipApi();
    const n = norm(line);
    const found = new Set();
    ALIASES.forEach(([re, key]) => { if (re.test(n)) found.add(key); });
    const pieces = line.split(/,|\/|\(|\)| ve | ile | and /i).map((x) => x.trim()).filter((x) => x.length >= 3).slice(0, 14);
    pieces.forEach((p) => {
      M.selectAccountingContext(p).slice(0, 1).forEach((b) => {
        const spec = String(b.spec || b.id);
        if (/:/.test(spec) || T.TOPICS[spec]) T.specKeys(spec).slice(0, 2).forEach((k) => found.add(k));
      });
    });
    return [...found].filter((k) => T.TOPICS[k]);
  }

  // provaHistory kayıtları → konu başına son 3 puanın ortalaması ("KALDI" denen prova hazır eşiğine sayılmaz). idToKeys: altın soru id'si → konu anahtarları
  function scoresByTopic(history, idToKeys) {
    const by = {};
    (history || []).forEach((h) => {
      if (!h || typeof h.score !== 'number') return;
      const keys = /^plan:/.test(String(h.id)) ? [String(h.id).slice(5)] : ((idToKeys && idToKeys[h.id]) || []);
      keys.forEach((k) => { (by[k] = by[k] || []).push(h.pass === false ? Math.min(h.score, READY_SCORE - 1) : h.score); });
    });
    const out = {};
    Object.keys(by).forEach((k) => { const l = by[k].slice(-3); out[k] = Math.round(l.reduce((a, b) => a + b, 0) / l.length); });
    return out;
  }

  /*
   * opts: { cv, stories: [], history: [], goldKeys: {id:[konu]}, marked: {anahtar: true}, days: 1-14 }
   * dönüş: { topics, personal, unknown, days, counts, percent }
   * durum: hazir | calis | eksik
   */
  function buildPlan(jd, opts = {}) {
    const T = takipApi();
    const cvN = norm(opts.cv || '');
    const marked = opts.marked || {};
    const scores = scoresByTopic(opts.history, opts.goldKeys);
    const topicMap = new Map();
    const personalMap = new Map();
    const unknown = [];
    let order = 0;

    splitLines(jd).forEach((line) => {
      const n = norm(line);
      if (PERK_RE.test(n) || (HEAD_RE.test(n.trim()) && (line.length < 45 && !/:\s*\S/.test(line)))) return;
      const w = (STRONG_RE.test(n) ? 2 : 1) - (SOFT_RE.test(n) ? 0.5 : 0);
      let hit = false;
      topicsOf(line).forEach((key) => {
        hit = true;
        const cur = topicMap.get(key);
        if (cur) { cur.weight += w; if (cur.lines.length < 2 && !cur.lines.includes(line)) cur.lines.push(line); } else topicMap.set(key, { key, weight: w, lines: [line], order: order++ });
      });
      const addP = (id, item) => { hit = true; if (!personalMap.has(id)) personalMap.set(id, { key: `kisisel:${id}`, weight: w, order: order++, lines: [line], ...item }); };
      PROGRAMS.forEach(([name, re]) => {
        if (!re.test(n)) return;
        addP(name, { label: `${name} kullanımı`, ready: re.test(cvN), ask: `${name} deneyiminizi anlatır mısınız?`, tip: re.test(cvN) ? "CV'nde geçiyor; kullandığın bir işi örnek ver." : "CV'nde geçmiyor; dürüst cevap ve hızlı uyum cümlesi hazırla." });
      });
      PERSONAL.forEach((p) => {
        if (!p.re.test(n)) return;
        const ready = p.star ? (opts.stories || []).length > 0 : p.cv.test(cvN);
        addP(p.label, { label: p.label, ready, ask: p.ask,
          tip: p.star ? (ready ? 'Hikâye bankandan bir örnek seç ve prova et.' : 'Hikâye bankan boş; Ayarlar’dan bir örnek ekle.') : (ready ? "CV'nde geçiyor; bir cümlelik cevap yeter." : "CV'nde geçmiyor; kısa ve net cevap hazırla.") });
      });
      const y = requiredYears(n);
      if (y && / (deneyim|tecrube|experience)/.test(n)) {
        const has = cvYears(cvN);
        addP('Deneyim süresi', { label: `Deneyim süresi (en az ${y} yıl)`, ready: has >= y, ask: 'Toplam deneyiminizi ve son görevinizi anlatır mısınız?', tip: has ? `CV'nde ${has} yıl geçiyor.` : "CV'nde yıl bilgisi geçmiyor; ekle." });
      }
      if (!hit && REQ_RE.test(n) && line.length <= 220 && line.length >= 15 && unknown.length < MAX_UNKNOWN && !unknown.some((u) => u.lines[0] === line)) {
        unknown.push({ key: `ilan:${T.fold(line).slice(0, 80)}`, label: line.length > 90 ? `${line.slice(0, 87)}...` : line, status: marked[`ilan:${T.fold(line).slice(0, 80)}`] ? 'hazir' : 'eksik', weight: w, order: order++, lines: [line], ask: '', tip: 'Uygulamada bu konunun hazır bilgisi yok; kendi deneyiminden bir örnek yaz.' });
      }
    });

    const topics = [...topicMap.values()].sort((a, b) => b.weight - a.weight || a.order - b.order).slice(0, MAX_TOPICS).map((t) => {
      const info = T.topic(t.key);
      const score = Number.isFinite(scores[t.key]) ? scores[t.key] : null;
      const status = marked[t.key] || (score !== null && score >= READY_SCORE) ? 'hazir' : 'calis';
      const tip = marked[t.key] ? 'Hazır olarak işaretledin.' : score === null ? 'Henüz prova yapılmadı.' : `Son prova ortalaması ${score}/100.`;
      return { ...t, label: info.label, ask: info.ask, score, status, tip };
    });
    const personal = [...personalMap.values()].map((p) => ({ ...p, status: marked[p.key] || p.ready ? 'hazir' : 'eksik' }));

    // Gün planı: eksik ve düşük puanlı olanlar öne; hazır konular yalnız son gün tekrar edilir
    const rank = (x) => x.weight + (x.status === 'eksik' ? 0.5 : 0) + (x.score !== null && x.score !== undefined && x.score < READY_SCORE ? 1 : 0);
    const todo = [...topics, ...personal, ...unknown].filter((x) => x.status !== 'hazir').sort((a, b) => rank(b) - rank(a) || a.order - b.order);
    const dayCount = Math.max(1, Math.min(14, Math.round(Number(opts.days) || 3)));
    const per = Math.max(1, Math.ceil(todo.length / dayCount));
    const days = [];
    for (let d = 0; d < dayCount; d++) days.push(todo.slice(d * per, (d + 1) * per).map((x) => x.key));

    const all = [...topics, ...personal, ...unknown];
    const count = (s) => all.filter((x) => x.status === s).length;
    const counts = { hazir: count('hazir'), calis: count('calis'), eksik: count('eksik'), toplam: all.length };
    return { topics, personal, unknown, days, counts, percent: all.length ? Math.round((counts.hazir / all.length) * 100) : 0 };
  }

  /*
   * Altın sorusu olmayan konu için prova sorusu. Ölçütler referanstan türetilir: zorunlu kodlar, yoksa şeritteki
   * rakamlar, o da yoksa şeridin anahtar sözcükleri. Böylece içeriksiz cevap "hazır" puanı alamaz.
   */
  function practiceQuestion(key) {
    const info = takipApi().topic(key);
    if (!info) return null;
    const M = muhApi();
    const sel = M.selectAccountingContext(info.ask).slice(0, 1);
    const must = {};
    if (sel.length) {
      const ref = M.formatReference(sel);
      const strip = M.quickJournalStrip(sel);
      const body = ref.split(strip).join(' ');
      M.requiredCodeGroups(sel.map((b) => b.spec)).slice(0, 4).forEach((g) => { must[`kod ${M.codeGroupLabel(g)}`] = { test: (t) => M.codeGroupSatisfied(t, g) }; });
      const add = (label, re) => { if (Object.keys(must).length < 4 && re.test(body)) must[label] = re; };
      [...new Set(strip.match(/%\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)* (?:gün|hafta|ay|yıl|kat|puan|saat)/g) || [])]
        .forEach((x) => add(x, new RegExp(`(^|[^\\d.,])${x.replace(/[.]/g, '\\.')}(?!\\d|[.,]\\d)`, 'i')));
      if (Object.keys(must).length < 3) {
        [...new Set((strip.match(/\p{L}{5,}/gu) || []).map((w) => w.toLocaleLowerCase('tr')))]
          .forEach((w) => { const stem = w.slice(0, Math.max(5, w.length - 3)); add(w, { test: (t) => String(t).toLocaleLowerCase('tr').includes(stem) }); });
      }
    }
    return { id: `plan:${key}`, konu: info.label, q: info.ask, must, allowErp: key === 'sap_fi' || key === 'netsuite_erp' || key === 'dynamics365' || / mikro ihracat/.test(norm(info.ask)) };
  }

  return { buildPlan, topicsOf, splitLines, scoresByTopic, practiceQuestion, READY_SCORE };
}));
