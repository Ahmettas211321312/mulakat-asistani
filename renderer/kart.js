/* ============================================================
 * Copilot PRO — Terim ve soru kartları, aralıklı tekrar (Prova → Kartlar; sesle: "terim kartlarını aç", "arka yüzü göster", "bildim")
 * TAMAMEN YEREL: ağ ve yapay zekâ yok. Kartlar cihazda üretilir, ilerleme cihazda tutulur.
 *  • Üç deste:
 *      terim  Türkçe ↔ İngilizce muhasebe, vergi, denetim ve finans terimleri (aşağıdaki SOZLUK). Mülakatta terimi İngilizce söyleyebilmek için;
 *             okunuş, adayın kendi telaffuz kartından gelir (konusma.js OKUNUS): burada ikinci bir okunuş listesi tutulmaz
 *      soru   Başvuru panosuna yazılan "sorulan sorular": gerçek görüşmelerde sorulmuş sorular. Metin başvuru kaydında durur; burada yalnız ilerleme tutulur
 *      kendi  Kullanıcının eklediği kartlar (ön yüz / arka yüz)
 *  • Aralıklı tekrar (Leitner, 5 kutu): bilinen kart bir üst kutuya çıkar ve 1, 2, 4, 8, 16 gün sonra yeniden sorulur; "emin değilim" kutuyu
 *    değiştirmez, "bilemedim" kartı 1. kutuya indirir; ikisi de ertesi gün yeniden sorulur. Kendi kendini değerlendirme: puanı kullanıcı verir
 *  • Sözlük yalnız terim karşılığıdır: oran, had ve süre içermez (bunların tek kaynağı tr_muhasebe_2026.js'tir)
 * Kayıt: store 'kartlar' → [{ id, on, arka, ts }] · 'kartIlerleme' → { "<t|s|k>:<kimlik>": { k: kutu 1–5, son: sıradaki gün, n: tekrar sayısı, ts } }
 *        'kartAyar' → { deste, yon, kategori } (yalnız bu cihazın görünüm tercihi)
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./konusma.js') : root.KONUSMA, d ? require('./vergi_takvimi.js') : root.TAKVIM, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.KART = api;
}(typeof self !== 'undefined' ? self : this, function (KON, T, O) {
  'use strict';
  const KUTU = 5; const ARALIK = Object.freeze([0, 1, 2, 4, 8, 16]); const EN_COK = 300; const EN_COK_ILERLEME = 2000; const ANAHTAR = /^(?:t|s|k):[\w-]{1,40}$/; const YASAK = /^(?:__proto__|prototype|constructor)$/i;
  const DESTE = Object.freeze({ terim: 'Terimler (TR ↔ EN)', soru: 'Görüşmelerde sorulan sorular', kendi: 'Kendi kartlarım' });
  const YON = Object.freeze({ 'tr-en': 'Türkçe → İngilizce', 'en-tr': 'İngilizce → Türkçe' });
  const KATEGORI = Object.freeze({ muhasebe: 'Muhasebe', tablo: 'Finansal tablolar', vergi: 'Vergi', denetim: 'Denetim', finans: 'Finans ve hazine', bordro: 'Bordro' });
  const SONUC = Object.freeze({ bildim: 'Bildim', zor: 'Emin Değilim', bilemedim: 'Bilemedim' });
  /* [kimlik, kategori, Türkçe, İngilizce]. Kimlik değişmez (ilerleme ona bağlıdır); ayraç içi, aynı anlamda kabul edilen ikinci söyleyiştir */
  const SOZLUK = Object.freeze([
    ['mizan', 'muhasebe', 'Mizan', 'Trial balance'], ['yevmiye', 'muhasebe', 'Yevmiye kaydı', 'Journal entry'], ['buyukdefter', 'muhasebe', 'Büyük defter (defter-i kebir)', 'General ledger'],
    ['muavin', 'muhasebe', 'Muavin defter', 'Subsidiary ledger'], ['hesapplani', 'muhasebe', 'Hesap planı', 'Chart of accounts'], ['borc', 'muhasebe', 'Borç (kayıt yönü)', 'Debit'], ['alacak', 'muhasebe', 'Alacak (kayıt yönü)', 'Credit'],
    ['tahakkuk', 'muhasebe', 'Tahakkuk', 'Accrual'], ['gidertah', 'muhasebe', 'Gider tahakkuku', 'Accrued expense'], ['gelirtah', 'muhasebe', 'Gelir tahakkuku', 'Accrued income'], ['pesingider', 'muhasebe', 'Peşin ödenen gider', 'Prepaid expense'],
    ['ertelenmisgelir', 'muhasebe', 'Peşin tahsil edilen (ertelenmiş) gelir', 'Deferred income (unearned revenue)'], ['amortisman', 'muhasebe', 'Amortisman', 'Depreciation'], ['itfa', 'muhasebe', 'İtfa payı (maddi olmayan duran varlık)', 'Amortization'],
    ['karsilik', 'muhasebe', 'Karşılık', 'Provision'], ['suphelialacak', 'muhasebe', 'Şüpheli alacak karşılığı', 'Allowance for doubtful accounts (bad debt provision)'], ['mutabakat', 'muhasebe', 'Mutabakat', 'Reconciliation'],
    ['bankamutabakat', 'muhasebe', 'Banka mutabakatı', 'Bank reconciliation'], ['donemkapanis', 'muhasebe', 'Dönem sonu kapanışı', 'Period-end closing'], ['aykapanis', 'muhasebe', 'Ay sonu kapanışı', 'Month-end closing'],
    ['terskayit', 'muhasebe', 'Ters kayıt', 'Reversing entry'], ['duzeltmekaydi', 'muhasebe', 'Düzeltme kaydı', 'Adjusting entry'], ['aciliskaydi', 'muhasebe', 'Açılış kaydı', 'Opening entry'], ['devir', 'muhasebe', 'Devreden bakiye', 'Balance carried forward'],
    ['stok', 'muhasebe', 'Stok (envanter)', 'Inventory'], ['smm', 'muhasebe', 'Satılan malın maliyeti', 'Cost of goods sold (COGS)'], ['ticarialacak', 'muhasebe', 'Ticari alacaklar', 'Trade receivables (accounts receivable)'],
    ['ticariborc', 'muhasebe', 'Ticari borçlar', 'Trade payables (accounts payable)'], ['duranvarlik', 'muhasebe', 'Duran varlık', 'Non-current asset (fixed asset)'], ['donenvarlik', 'muhasebe', 'Dönen varlık', 'Current asset'],
    ['kvyk', 'muhasebe', 'Kısa vadeli yükümlülük', 'Current liability'], ['uvyk', 'muhasebe', 'Uzun vadeli yükümlülük', 'Non-current liability'], ['ozkaynak', 'muhasebe', 'Özkaynak', 'Equity (shareholders\' equity)'],
    ['odenmissermaye', 'muhasebe', 'Ödenmiş sermaye', 'Paid-in capital'], ['gecmisyilkar', 'muhasebe', 'Geçmiş yıl kârları', 'Retained earnings'], ['yenidendegerleme', 'muhasebe', 'Yeniden değerleme', 'Revaluation'],
    ['degerdusuklugu', 'muhasebe', 'Değer düşüklüğü', 'Impairment'], ['serefiye', 'muhasebe', 'Şerefiye', 'Goodwill'], ['kurfarki', 'muhasebe', 'Kur farkı', 'Foreign exchange difference (FX gain or loss)'], ['reeskont', 'muhasebe', 'Reeskont', 'Rediscount'],
    ['avans', 'muhasebe', 'Avans', 'Advance payment'], ['hakedis', 'muhasebe', 'Hakediş', 'Progress payment'], ['masrafmerkezi', 'muhasebe', 'Masraf merkezi', 'Cost center'], ['maliyetmuh', 'muhasebe', 'Maliyet muhasebesi', 'Cost accounting'],
    ['sabitgider', 'muhasebe', 'Sabit gider', 'Fixed cost'], ['degiskengider', 'muhasebe', 'Değişken gider', 'Variable cost'], ['basabas', 'muhasebe', 'Başabaş noktası', 'Break-even point'], ['butcesapma', 'muhasebe', 'Bütçe sapması', 'Budget variance'],
    ['makbuz', 'muhasebe', 'Makbuz', 'Receipt'], ['tasfiye', 'muhasebe', 'Tasfiye', 'Liquidation'],
    ['bilanco', 'tablo', 'Bilanço (finansal durum tablosu)', 'Balance sheet (statement of financial position)'], ['gelirtablosu', 'tablo', 'Gelir tablosu', 'Income statement (profit and loss statement)'],
    ['nakitakistablosu', 'tablo', 'Nakit akış tablosu', 'Cash flow statement'], ['ozkaynakdegisim', 'tablo', 'Özkaynak değişim tablosu', 'Statement of changes in equity'], ['dipnot', 'tablo', 'Dipnotlar', 'Notes to the financial statements'],
    ['konsolidasyon', 'tablo', 'Konsolidasyon', 'Consolidation'], ['bagliortaklik', 'tablo', 'Bağlı ortaklık', 'Subsidiary'], ['istirak', 'tablo', 'İştirak', 'Associate'], ['brutkar', 'tablo', 'Brüt kâr', 'Gross profit'],
    ['faaliyetkari', 'tablo', 'Faaliyet kârı', 'Operating profit'], ['netkar', 'tablo', 'Net kâr', 'Net profit (net income)'], ['favok', 'tablo', 'FAVÖK', 'EBITDA'], ['isletmesermayesi', 'tablo', 'İşletme sermayesi', 'Working capital'],
    ['carioran', 'tablo', 'Cari oran', 'Current ratio'], ['asittest', 'tablo', 'Asit-test oranı', 'Quick ratio (acid-test ratio)'], ['borcozkaynak', 'tablo', 'Borç / özkaynak oranı', 'Debt-to-equity ratio'],
    ['kdv', 'vergi', 'Katma değer vergisi (KDV)', 'Value added tax (VAT)'], ['indirilecekkdv', 'vergi', 'İndirilecek KDV', 'Input VAT (deductible VAT)'], ['hesaplanankdv', 'vergi', 'Hesaplanan KDV', 'Output VAT'],
    ['devredenkdv', 'vergi', 'Devreden KDV', 'VAT carried forward'], ['kdvtevkifat', 'vergi', 'KDV tevkifatı', 'VAT withholding'], ['kdv2', 'vergi', 'Sorumlu sıfatıyla KDV (KDV-2)', 'Reverse-charge VAT'],
    ['stopaj', 'vergi', 'Stopaj (kaynakta kesinti)', 'Withholding tax'], ['kurumlarvergisi', 'vergi', 'Kurumlar vergisi', 'Corporate income tax (corporate tax)'], ['gecicivergi', 'vergi', 'Geçici vergi', 'Provisional tax (advance tax)'],
    ['gelirvergisi', 'vergi', 'Gelir vergisi', 'Income tax (personal income tax)'], ['damgavergisi', 'vergi', 'Damga vergisi', 'Stamp duty (stamp tax)'], ['beyanname', 'vergi', 'Beyanname', 'Tax return'], ['matrah', 'vergi', 'Matrah', 'Tax base'],
    ['istisna', 'vergi', 'İstisna', 'Exemption'], ['vergiindirimi', 'vergi', 'Vergi indirimi', 'Tax deduction (deduction)'], ['kkeg', 'vergi', 'Kanunen kabul edilmeyen gider (KKEG)', 'Non-deductible expense'],
    ['ertelenmisvergi', 'vergi', 'Ertelenmiş vergi', 'Deferred tax'], ['gecicifark', 'vergi', 'Geçici fark', 'Temporary difference'], ['transferfiyat', 'vergi', 'Transfer fiyatlandırması', 'Transfer pricing'],
    ['ortulusermaye', 'vergi', 'Örtülü sermaye', 'Thin capitalization'], ['vergiincelemesi', 'vergi', 'Vergi incelemesi', 'Tax audit (tax inspection)'], ['vergiziyai', 'vergi', 'Vergi ziyaı cezası', 'Tax loss penalty'],
    ['gecikmezammi', 'vergi', 'Gecikme zammı', 'Late payment surcharge'], ['mukellef', 'vergi', 'Mükellef', 'Taxpayer'], ['vergidairesi', 'vergi', 'Vergi dairesi', 'Tax office'], ['efatura', 'vergi', 'e-Fatura', 'e-Invoice'],
    ['edefter', 'vergi', 'e-Defter', 'e-Ledger'], ['kdviadesi', 'vergi', 'KDV iadesi', 'VAT refund'], ['mahsup', 'vergi', 'Mahsup', 'Offset (set-off)'], ['muhtasar', 'vergi', 'Muhtasar ve Prim Hizmet Beyannamesi', 'Withholding tax and social security premium return'],
    ['ciftevergi', 'vergi', 'Çifte vergilendirmeyi önleme anlaşması', 'Double taxation treaty'], ['mevzuat', 'vergi', 'Mevzuat', 'Legislation'], ['ticaretsicili', 'vergi', 'Ticaret sicili', 'Trade registry'],
    ['bagimsizdenetim', 'denetim', 'Bağımsız denetim', 'Independent audit (external audit)'], ['icdenetim', 'denetim', 'İç denetim', 'Internal audit'], ['ickontrol', 'denetim', 'İç kontrol', 'Internal control'],
    ['onemlilik', 'denetim', 'Önemlilik', 'Materiality'], ['ornekleme', 'denetim', 'Örnekleme', 'Sampling'], ['denetimkaniti', 'denetim', 'Denetim kanıtı', 'Audit evidence'], ['teyitmektubu', 'denetim', 'Teyit mektubu', 'Confirmation letter'],
    ['olumlugorus', 'denetim', 'Olumlu görüş', 'Unqualified opinion (clean opinion)'], ['sartligorus', 'denetim', 'Şartlı görüş', 'Qualified opinion'], ['olumsuzgorus', 'denetim', 'Olumsuz görüş', 'Adverse opinion'],
    ['gorusbildirmeme', 'denetim', 'Görüş bildirmekten kaçınma', 'Disclaimer of opinion'], ['isletmesurekliligi', 'denetim', 'İşletmenin sürekliliği', 'Going concern'], ['gorevayriligi', 'denetim', 'Görevler ayrılığı', 'Segregation of duties'],
    ['hile', 'denetim', 'Hile', 'Fraud'], ['calismakagidi', 'denetim', 'Çalışma kâğıdı', 'Working paper'], ['denetimbulgusu', 'denetim', 'Denetim bulgusu', 'Audit finding'], ['uyum', 'denetim', 'Mevzuata uyum', 'Compliance'],
    ['yasaldefter', 'denetim', 'Yasal defterler', 'Statutory books'],
    ['nakityonetimi', 'finans', 'Nakit yönetimi', 'Cash management'], ['vade', 'finans', 'Vade', 'Maturity (due date)'], ['tahsilat', 'finans', 'Tahsilat', 'Collection'], ['yaslandirma', 'finans', 'Alacak yaşlandırma', 'Receivables aging'],
    ['teminatmektubu', 'finans', 'Teminat mektubu', 'Letter of guarantee'], ['akreditif', 'finans', 'Akreditif', 'Letter of credit'], ['faktoring', 'finans', 'Faktoring', 'Factoring'], ['finansalkiralama', 'finans', 'Finansal kiralama', 'Finance lease'],
    ['faizgideri', 'finans', 'Faiz gideri', 'Interest expense'], ['iskonto', 'finans', 'İskonto', 'Discount'], ['nbd', 'finans', 'Net bugünkü değer', 'Net present value (NPV)'], ['ivo', 'finans', 'İç verim oranı', 'Internal rate of return (IRR)'],
    ['ipotek', 'finans', 'İpotek', 'Mortgage'], ['borcyuk', 'finans', 'Borç (yükümlülük)', 'Debt'],
    ['bordro', 'bordro', 'Bordro', 'Payroll'], ['brutucret', 'bordro', 'Brüt ücret', 'Gross salary'], ['netucret', 'bordro', 'Net ücret', 'Net salary'], ['sgkprimi', 'bordro', 'Sosyal güvenlik primi', 'Social security premium (social security contribution)'],
    ['kidem', 'bordro', 'Kıdem tazminatı', 'Severance pay'], ['ihbar', 'bordro', 'İhbar tazminatı', 'Notice pay (pay in lieu of notice)'], ['izinkarsiligi', 'bordro', 'Yıllık izin karşılığı', 'Annual leave provision'],
    ['fazlamesai', 'bordro', 'Fazla mesai', 'Overtime'], ['asgariucret', 'bordro', 'Asgari ücret', 'Minimum wage']
  ].map((x) => Object.freeze(x)));
  const met = (x, n) => String(x === null || x === undefined ? '' : x).replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, n); const tekSatir = (x, n) => met(x, n * 2).replace(/\s+/g, ' ').slice(0, n);
  const isoMu = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); const dizi = (x) => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') : []);
  // Kısa, kararlı özet (FNV-1a, 32 bit): sorunun anahtarı metninden türer; metin değişmedikçe ilerleme korunur
  const ozet = (s) => { let h = 0x811c9dc5; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };
  const sade = (s) => O.fold(s).replace(/[^a-z0-9]+/g, ' ').trim();

  /* ---------- Kendi kartları ---------- */
  function kartTemiz(x, an) {
    const o = x && typeof x === 'object' ? x : {}; const on = met(o.on, 300); const arka = met(o.arka, 600); if (!on) throw new Error('Kartın ön yüzünü yaz (soru ya da terim).'); if (!arka) throw new Error('Kartın arka yüzünü yaz (cevap ya da karşılık).');
    return { id: met(o.id, 40), on, arka, ts: Number(an) || Number(o.ts) || 0 };
  }
  function kartKaydet(liste, x, an) {
    const l = dizi(liste); const y = kartTemiz(x, an); if (!/^[\w-]{1,40}$/.test(y.id) || YASAK.test(y.id)) throw new Error('Kayıt kimliği yok.'); const i = l.findIndex((z) => z.id === y.id);
    if (l.some((z) => z.id !== y.id && sade(z.on) === sade(y.on))) throw new Error('Bu ön yüzle bir kart zaten var.'); if (i < 0 && l.length >= EN_COK) throw new Error(`En çok ${EN_COK} kart tutulur; eski bir kartı sil.`);
    return i < 0 ? [...l, y] : l.map((z) => (z.id === y.id ? y : z));
  }

  /* ---------- Desteler → kartlar: { anahtar, deste, on, arka, kategori?, tr?, en?, kaynak? } ---------- */
  const terimler = (kategori = '') => SOZLUK.filter((x) => !kategori || x[1] === kategori).map(([id, kat, tr, en]) => ({ anahtar: `t:${id}`, deste: 'terim', kategori: kat, tr, en }));
  // Başvuru panosundaki "sorulan sorular": her satır bir sorudur. Baştaki madde imi ve numara atılır; aynı soru (yazım farkı gözetilmeden) bir kez alınır
  function sorular(basvurular) {
    const gorulen = new Set(); const l = [];
    dizi(basvurular).forEach((b) => String(b.sorular || '').split(/\r?\n/).forEach((s) => {
      const q = tekSatir(s.replace(/^\s*(?:[-–—•*·]+|\(?\d{1,2}[.)])\s*/, ''), 300); const k = sade(q); if (q.length < 8 || k.length < 6 || gorulen.has(k)) return; gorulen.add(k);
      l.push({ anahtar: `s:${ozet(k)}`, deste: 'soru', on: q, arka: 'Cevabını sesli söyle, sonra kendini değerlendir. Deneyim sorusuysa: Durum → Görev → Eylem → Sonuç (rakamla).', kaynak: [tekSatir(b.sirket, 80), tekSatir(b.pozisyon, 100), O.gunTr(b.tarih)].filter(Boolean).join(' · ') });
    }));
    return l.slice(0, 600);
  }
  const kendi = (kartlar) => dizi(kartlar).filter((x) => /^[\w-]{1,40}$/.test(x.id || '') && met(x.on, 300) && met(x.arka, 600)).slice(0, EN_COK).map((x) => ({ anahtar: `k:${x.id}`, deste: 'kendi', on: met(x.on, 300), arka: met(x.arka, 600) }));
  const deste = (ad, depo, { kategori = '' } = {}) => { const d = depo && typeof depo === 'object' ? depo : {}; return ad === 'soru' ? sorular(d.basvurular) : ad === 'kendi' ? kendi(d.kartlar) : terimler(Object.hasOwn(KATEGORI, kategori) ? kategori : ''); };
  // Kartın iki yüzü ve sesli okunacak İngilizce metin. Terimde yön seçilir; öbür destelerde ön yüz sorudur
  function yuzler(kart, yon = 'tr-en') {
    if (kart.deste !== 'terim') return { on: kart.on, arka: kart.arka, kaynak: kart.kaynak || '', oku: kart.on, okunus: [] };
    const tersten = yon === 'en-tr'; return { on: tersten ? kart.en : kart.tr, arka: tersten ? kart.tr : kart.en, kaynak: KATEGORI[kart.kategori], oku: kart.en.replace(/\s*\([^)]*\)/g, ''), okunus: KON && typeof KON.telaffuz === 'function' ? KON.telaffuz(kart.en, 3) : [] };
  }
  // Yazılan cevap doğru mu? Ayraç içi ve "/" ile ayrılan söyleyişlerden biriyle (büyük-küçük harf, noktalama ve Türkçe harf gözetilmeden) aynıysa true. Boşsa null
  function kontrol(yazilan, dogru) {
    const y = sade(yazilan); if (!y) return null; const l = String(dogru || '').split(/[()/]/).map(sade).filter(Boolean); l.push(sade(String(dogru || '').replace(/\s*\([^)]*\)/g, '')), sade(dogru)); return l.includes(y);
  }

  /* ---------- Aralıklı tekrar ---------- */
  const kayitTemiz = (e) => (e && typeof e === 'object' && Number.isInteger(e.k) && e.k >= 1 && e.k <= KUTU && isoMu(e.son) ? { k: e.k, son: e.son, n: Number.isInteger(e.n) && e.n >= 0 && e.n <= 1e6 ? e.n : 0, ts: Number(e.ts) > 0 ? Number(e.ts) : 0 } : null);
  function ilerlemeTemiz(m) {
    const l = Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {}).filter(([k]) => ANAHTAR.test(k) && !YASAK.test(k.slice(2))).map(([k, e]) => [k, kayitTemiz(e)]).filter(([, e]) => e);
    return Object.fromEntries(l.length > EN_COK_ILERLEME ? l.sort((a, b) => b[1].ts - a[1].ts).slice(0, EN_COK_ILERLEME) : l);
  }
  // → kartın yeni kaydı. bugun: yyyy-aa-gg (Türkiye günü)
  function puanla(kayit, sonuc, bugun, an) {
    if (!Object.hasOwn(SONUC, sonuc)) throw new Error('Değerlendirme geçersiz.'); if (!isoMu(bugun)) throw new Error('Tarih geçersiz.'); const e = kayitTemiz(kayit);
    const k = sonuc === 'bildim' ? Math.min(KUTU, (e ? e.k : 0) + 1) : sonuc === 'zor' ? (e ? e.k : 1) : 1; return { k, son: T.ek(bugun, sonuc === 'bildim' ? ARALIK[k] : 1), n: Math.min(1e6, (e ? e.n : 0) + 1), ts: Number(an) || 0 };
  }
  const ilerlemeKoy = (ilerleme, anahtar, kayit) => { if (!ANAHTAR.test(anahtar)) throw new Error('Kart anahtarı geçersiz.'); return ilerlemeTemiz({ ...ilerlemeTemiz(ilerleme), [anahtar]: kayit }); };
  /* Bugünün sırası: önce vadesi gelenler (en eski vade, sonra en alt kutu), sonra en çok `yeni` yeni kart.
   * Yeni kartların sırası güne göre değişir ama aynı gün içinde sabittir (rastgelelik yok: sayfa yenilenince sıra bozulmaz) */
  function sira(kartlar, ilerleme, bugun, { yeni = 10, adet = 20 } = {}) {
    const m = ilerlemeTemiz(ilerleme); const vadesi = []; const yeniler = [];
    kartlar.forEach((x) => { const e = m[x.anahtar]; if (!e) yeniler.push(x); else if (e.son <= bugun) vadesi.push([e, x]); });
    vadesi.sort((a, b) => (a[0].son < b[0].son ? -1 : a[0].son > b[0].son ? 1 : a[0].k - b[0].k || (a[1].anahtar < b[1].anahtar ? -1 : 1)));
    const karisik = yeniler.map((x) => [ozet(`${bugun}|${x.anahtar}`), x]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, Math.max(0, yeni)).map((x) => x[1]);
    return [...vadesi.map((x) => x[1]), ...karisik].slice(0, Math.max(1, adet));
  }
  function durum(kartlar, ilerleme, bugun) {
    const m = ilerlemeTemiz(ilerleme); const kutu = [0, 0, 0, 0, 0]; let yeni = 0; let vadesi = 0; let calisilan = 0;
    kartlar.forEach((x) => { const e = m[x.anahtar]; if (!e) { yeni++; return; } kutu[e.k - 1]++; if (e.son <= bugun) vadesi++; if (e.ts && T.bugun(e.ts) === bugun) calisilan++; });
    return { toplam: kartlar.length, yeni, vadesi, calisilan, ogrenilen: kutu[3] + kutu[4], kutu };
  }
  // Destenin ilerlemesini başa alır: kayıt silinmez (öbür cihazdaki eski ilerleme geri gelmesin diye), 1. kutuya ve bugüne çekilir
  function sifirla(ilerleme, kartlar, bugun, an) {
    const m = ilerlemeTemiz(ilerleme); kartlar.forEach((x) => { if (m[x.anahtar]) m[x.anahtar] = { k: 1, son: bugun, n: 0, ts: Number(an) || 0 }; }); return m;
  }
  // Silinen kendi kartının ilerlemesi de gider
  const buda = (ilerleme, kartlar) => { const var_ = new Set(dizi(kartlar).map((x) => `k:${x.id}`)); return Object.fromEntries(Object.entries(ilerlemeTemiz(ilerleme)).filter(([k]) => !k.startsWith('k:') || var_.has(k))); };
  return { KUTU, ARALIK, EN_COK, EN_COK_ILERLEME, DESTE, YON, KATEGORI, SONUC, SOZLUK, ozet, kartTemiz, kartKaydet, terimler, sorular, kendi, deste, yuzler, kontrol, ilerlemeTemiz, ilerlemeKoy, puanla, sira, durum, sifirla, buda };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.KART && document.getElementById('provaPanel')) (() => {
  const K = window.KART; const M = window.MODUL; const { el, dugme } = M; const T = window.TAKVIM; let kok = null; let kuyruk = []; let acikKart = null; let gorunen = false; let yazilan = ''; let form = false; let duzenlenen = '';
  const ayar = () => { const a = store.get('kartAyar', null); const o = a && typeof a === 'object' ? a : {}; return { deste: Object.hasOwn(K.DESTE, o.deste) ? o.deste : 'terim', yon: Object.hasOwn(K.YON, o.yon) ? o.yon : 'tr-en', kategori: Object.hasOwn(K.KATEGORI, o.kategori) ? o.kategori : '' }; };
  const ayarYaz = (ek) => store.set('kartAyar', { ...ayar(), ...ek });
  const ilerleme = () => K.ilerlemeTemiz(store.get('kartIlerleme', null)); const kendiKartlar = () => { const l = store.get('kartlar', null); return Array.isArray(l) ? l : []; };
  const depo = () => ({ basvurular: store.get('basvurular', null), kartlar: kendiKartlar() }); const bugun = () => T.bugun(Date.now());
  const kartlar = (a = ayar()) => K.deste(a.deste, depo(), { kategori: a.kategori });
  function sirala() { kuyruk = K.sira(kartlar(), ilerleme(), bugun()); acikKart = kuyruk[0] || null; gorunen = false; yazilan = ''; }
  // Sesli okuma: bilgisayarın / telefonun kendi sesi; ağ ve ücret yok. Dinleme sürerken okunmaz (mikrofon sesi geri alır)
  function sesliOku() {
    if (!acikKart) return showToast('Okunacak kart yok.', 'info') && false; if (typeof isListening !== 'undefined' && isListening) return showToast('Dinleme sürerken sesli okunmaz.', 'info') && false;
    const synth = window.speechSynthesis; if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return showToast('Bu sistemde sesli okuma yok.', 'err');
    try { const y = K.yuzler(acikKart, ayar().yon); const en = acikKart.deste === 'terim' || !/[çğıöşüÇĞİÖŞÜ]/.test(y.oku); synth.cancel(); const u = new window.SpeechSynthesisUtterance(y.oku.slice(0, 300)); const ses = (synth.getVoices() || []).find((v) => (en ? /^en/i : /^tr/i).test(v.lang)); if (ses) u.voice = ses; u.lang = (ses && ses.lang) || (en ? 'en-US' : 'tr-TR'); u.rate = 0.95; synth.speak(u); return true; } catch { return showToast('Sesli okuma başlatılamadı.', 'err'); }
  }
  function goster() { if (!acikKart) return showToast('Bu destede bugün sorulacak kart kalmadı.', 'info') && false; if (gorunen) return true; gorunen = true; ciz(); return true; }
  // Kendini değerlendirme: yalnız arka yüz görüldükten sonra. Bilinmeyen kart bu oturumun sonuna yeniden eklenir
  function puanla(sonuc) {
    if (!acikKart) return showToast('Bu destede bugün sorulacak kart kalmadı.', 'info') && false; if (!gorunen) return showToast('Önce arka yüzü göster.', 'info') && false;
    const m = ilerleme(); const x = acikKart; store.set('kartIlerleme', K.ilerlemeKoy(m, x.anahtar, K.puanla(m[x.anahtar], sonuc, bugun(), Date.now())));
    kuyruk = kuyruk.slice(1); if (sonuc === 'bilemedim' && !kuyruk.includes(x)) kuyruk.push(x); acikKart = kuyruk[0] || null; gorunen = false; yazilan = ''; ciz(); return true;
  }
  window.KART_ISLEM = { goster, puanla, oku: sesliOku, durum: () => ({ acik: !!acikKart, gorunen, kalan: kuyruk.length }) }; // sesli komut (renderer/sesli_komut.js) aynı işlevleri çağırır

  function kartFormu(x) {
    const k = el('div', 'st-kart'); const f = el('div', 'st-form'); const on = M.girdi(f, 'Ön yüz (soru ya da terim)', x.on || '', { tip: 'uzun' }); const arka = M.girdi(f, 'Arka yüz (cevap ya da karşılık)', x.arka || '', { tip: 'uzun' });
    const r = el('div', 'row'); r.append(dugme('Kartı Kaydet', 'primary', () => { try { store.set('kartlar', K.kartKaydet(kendiKartlar(), { id: x.id || M.kimlik('c'), on: on.value, arka: arka.value }, Date.now())); } catch (e) { return showToast(e.message, 'err'); } form = false; duzenlenen = ''; ayarYaz({ deste: 'kendi' }); sirala(); ciz(); return showToast('Kart kaydedildi.', 'ok'); }), dugme('Formu Kapat', '', () => { form = false; duzenlenen = ''; ciz(); return true; }));
    if (x.id) { const s = el('button', 'warn', 'Kartı Sil'); s.type = 'button'; armConfirm(s, 'Kartı Sil', () => { const l = kendiKartlar().filter((z) => z.id !== x.id); store.merge({ kartlar: l, kartIlerleme: K.buda(ilerleme(), l) }); form = false; duzenlenen = ''; sirala(); ciz(); }); r.append(s); }
    k.append(f, r); return k;
  }
  function kartKutusu(a) {
    const k = el('div', 'kt-kart'); if (!acikKart) { k.append(el('div', 'bos', kartlar(a).length ? 'Bugünlük bu destede sorulacak kart kalmadı. Yarın, vadesi gelen kartlar yeniden sorulur.' : a.deste === 'soru' ? 'Henüz soru yok. Prova → Başvurular’da bir başvurunun "Sorulan sorular" kutusuna her satıra bir soru yaz.' : a.deste === 'kendi' ? 'Henüz kendi kartın yok. "Kart Ekle" ile ilkini yaz.' : 'Bu kategoride kart yok.')); return k; }
    const y = K.yuzler(acikKart, a.yon); const e = ilerleme()[acikKart.anahtar]; const ust = el('div', 'kt-ust'); ust.append(el('span', 'hint', y.kaynak || K.DESTE[a.deste]), el('span', 'ms-durum', e ? `${e.k}. kutu` : 'Yeni')); k.append(ust, el('div', 'kt-on', y.on));
    if (!gorunen) {
      if (acikKart.deste === 'terim') { const f = el('div', 'st-form'); const g = M.girdi(f, 'Cevabını yaz (isteğe bağlı)', yazilan, { ipucu: a.yon === 'tr-en' ? 'İngilizcesi' : 'Türkçesi' }); g.addEventListener('input', () => { yazilan = g.value; }); g.addEventListener('keydown', (o) => { if (o.key === 'Enter') { o.preventDefault(); yazilan = g.value; goster(); } }); k.append(f); }
      const r = el('div', 'row'); r.append(dugme('Arka Yüzü Göster', 'primary', goster), dugme('Kartı Sesli Oku', '', sesliOku)); k.append(r); return k;
    }
    k.append(el('div', 'kt-arka', y.arka)); if (y.okunus.length) k.append(el('div', 'hint', `Okunuş: ${y.okunus.map((o) => `${o.terim} → ${o.vurgulu}`).join(' · ')}`));
    const d = acikKart.deste === 'terim' ? K.kontrol(yazilan, y.arka) : null; if (d !== null) k.append(el('div', `st-rozet ${d ? 'ok' : 'bad'}`, d ? '✓ Yazdığın cevap doğru.' : `⚠ Yazdığın: "${yazilan.trim().slice(0, 80)}". Doğrusu yukarıda; kendini ona göre değerlendir.`));
    const r = el('div', 'row kt-puan'); r.append(dugme('Bilemedim', 'warn', () => puanla('bilemedim')), dugme('Emin Değilim', '', () => puanla('zor')), dugme('Bildim', 'primary', () => puanla('bildim')), dugme('Kartı Sesli Oku', '', sesliOku)); k.append(r); return k;
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const a = ayar(); const l = kartlar(a); const d = K.durum(l, ilerleme(), bugun());
    kok.append(el('div', 'hint', 'Aralıklı tekrar: bildiğin kart 1, 2, 4, 8 ve 16 gün sonra yeniden sorulur; bilemediğin yarın gelir. Puanı sen verirsin. Kartlar ve ilerleme bu cihazda tutulur; internet ve yapay zekâ kullanılmaz.'));
    const f = el('div', 'st-form'); const sorulanSayi = K.sorular(depo().basvurular).length; const kendiSayi = K.kendi(kendiKartlar()).length;
    M.sec(f, 'Deste', [['terim', `${K.DESTE.terim} (${K.SOZLUK.length})`], ['soru', `${K.DESTE.soru} (${sorulanSayi})`], ['kendi', `${K.DESTE.kendi} (${kendiSayi})`]], a.deste, (v) => { ayarYaz({ deste: v }); sirala(); M.tazele(kok, ciz); });
    if (a.deste === 'terim') { M.sec(f, 'Yön', Object.entries(K.YON), a.yon, (v) => { ayarYaz({ yon: v }); gorunen = false; M.tazele(kok, ciz); }); M.sec(f, 'Kategori', [['', 'Tümü'], ...Object.entries(K.KATEGORI)], a.kategori, (v) => { ayarYaz({ kategori: v }); sirala(); M.tazele(kok, ciz); }); }
    kok.append(f, M.ozet([['Bugün sorulacak', String(kuyruk.length), kuyruk.length ? 'ms-net' : 'ms-iyi'], ['Vadesi gelen', String(d.vadesi), d.vadesi ? 'ms-uyar' : ''], ['Yeni', String(d.yeni)], ['Öğrenilen (4–5. kutu)', String(d.ogrenilen), d.ogrenilen ? 'ms-iyi' : ''], ['Bugün çalışılan', String(d.calisilan)]]));
    kok.append(kartKutusu(a));
    const r = el('div', 'row'); r.append(dugme('Kart Ekle', '', () => { form = !form; duzenlenen = ''; ciz(); return true; }));
    if (d.toplam - d.yeni > 0) { const s = el('button', 'warn', 'İlerlemeyi Sıfırla'); s.type = 'button'; armConfirm(s, 'İlerlemeyi Sıfırla', () => { store.set('kartIlerleme', K.sifirla(ilerleme(), kartlar(), bugun(), Date.now())); sirala(); ciz(); showToast('Bu destenin ilerlemesi başa alındı.', 'ok'); }); r.append(s); }
    kok.append(r); if (form && !duzenlenen) kok.append(kartFormu({}));
    if (a.deste === 'kendi' && kendiSayi) { const g = el('details', 'kt-liste'); g.open = !!duzenlenen; g.append(el('summary', '', `Kendi kartlarım (${kendiSayi})`)); kendiKartlar().forEach((x) => { if (duzenlenen === x.id) { g.append(kartFormu(x)); return; } const s = el('div', 'kt-satir'); s.append(el('span', 'kt-ad', x.on.slice(0, 120)), dugme('Kartı Düzenle', 'mini', () => { duzenlenen = x.id; form = true; ciz(); return true; })); g.append(s); }); kok.append(g); }
  }
  M.altSekme('prova', 'kart', 'Kartlar', (k) => { kok = k; sirala(); ciz(); }, () => { sirala(); ciz(); });
})();
