/* ============================================================
 * Copilot PRO — Mizandan mali tablo: bilanço, gelir tablosu ve oranlar (Beyan → Mali Tablolar; sesle: "mali tabloları aç")
 * TAMAMEN YEREL: mizan bu cihazdan çıkmaz ve kaydedilmez; ağ ve yapay zekâ yok.
 *  • Dosya Beyanname motorunun KENDİ okuyucusundan geçer (mizan ya da muavin); hesaplar ana hesaba toplanır (mizan_fark.js topla)
 *  • Bilanço: Tekdüzen Hesap Planı grupları (10–59). Aktifte tutar = borç − alacak, pasifte alacak − borç: düzenleyici (−) hesaplar
 *    (103, 257, 580...) kendi grubundan düşer. Beklenen yönün tersine bakiye veren hesap uyarı olarak listelenir (yön kuralı denetim.js
 *    beklenenYon: tek kaynak)
 *  • Yeniden sınıflandırma VARSAYILAN KAPALIDIR. Açılırsa yalnız SINIFLA'daki üç hesabın ters bakiyeli ALT hesapları karşı hesabın grubunda
 *    gösterilir (120 → 340, 320 → 159, 102 → 300). Bu bir SUNUMDUR: mizana ve kayda dokunmaz; aktif ve pasif aynı tutarda artar, fark değişmez;
 *    aktarılan her alt hesap listelenir. Eşleme yaygın dönem sonu uygulamasıdır; mevzuat hükmü olarak sunulmaz
 *  • İki dönem: ikinci (önceki dönem) mizanı verilirse bilanço, gelir tablosu ve oranlar yan yana, fark ve değişim yüzdesiyle gösterilir.
 *    Önceki tutar 0 ise yüzde yazılmaz. İki dönem aynı sınıflandırma seçeneğiyle kurulur
 *  • Gelir tablosu: 60–68 grupları ve ara sonuçlar. Henüz yansıtılmamış 75–77 giderleri faaliyet giderlerine, 78 finansman giderlerine eklenir
 *    (Beyanname motorundaki ticari kâr hesabıyla aynı kural); 691 vergi karşılığı ayrıca düşülür. Vergi burada HESAPLANMAZ
 *  • Dönem sonucu bilançoya gelir tablosundan taşınır (6'lı hesaplar kapatılmamışsa); 590 / 591 bakiyesi kendi satırında durur
 *  • Fark gizlenmez, denkleştirme kalemi uydurulmaz: Aktif − Pasif tutmuyorsa tutarı ve nedeni yazılır (yansıtılmamış 70–74 üretim maliyeti,
 *    79 hesapları, 690 / 692 kapanış hesapları, nazım / serbest hesaplar, denk olmayan mizan). Denetim kilidi: fark = bu nedenlerin toplamı (kuruş)
 *  • Oranlar finans.js'teki "Finansal oran / DuPont" şablonundan gelir: formül burada yeniden yazılmaz. Şablonun ön koşulu tutmuyorsa
 *    (ör. öz kaynak eksi) oran hesaplanmaz, nedeni yazılır
 * Kayıt yoktur: mizan ve sonuç saklanmaz.
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./fis_ortak.js') : root.FISORTAK, d ? require('./mizan_fark.js') : root.MIZANFARK, d ? require('./denetim.js') : root.DENETIM, d ? require('./finans.js') : root.FINANS); if (d) module.exports = api; else root.MALITABLO = api;
}(typeof self !== 'undefined' ? self : this, function (O, MF, D, FIN) {
  'use strict';
  const { kr, tl, para } = O;
  // Tekdüzen Hesap Planı: bilanço sınıfları ve grupları
  const AKTIF = Object.freeze([
    ['1', 'Dönen Varlıklar', [['10', 'Hazır Değerler'], ['11', 'Menkul Kıymetler'], ['12', 'Ticari Alacaklar'], ['13', 'Diğer Alacaklar'], ['15', 'Stoklar'], ['17', 'Yıllara Yaygın İnşaat ve Onarım Maliyetleri'], ['18', 'Gelecek Aylara Ait Giderler ve Gelir Tahakkukları'], ['19', 'Diğer Dönen Varlıklar']]],
    ['2', 'Duran Varlıklar', [['22', 'Ticari Alacaklar'], ['23', 'Diğer Alacaklar'], ['24', 'Mali Duran Varlıklar'], ['25', 'Maddi Duran Varlıklar'], ['26', 'Maddi Olmayan Duran Varlıklar'], ['27', 'Özel Tükenmeye Tabi Varlıklar'], ['28', 'Gelecek Yıllara Ait Giderler ve Gelir Tahakkukları'], ['29', 'Diğer Duran Varlıklar']]]]);
  const PASIF = Object.freeze([
    ['3', 'Kısa Vadeli Yabancı Kaynaklar', [['30', 'Mali Borçlar'], ['32', 'Ticari Borçlar'], ['33', 'Diğer Borçlar'], ['34', 'Alınan Avanslar'], ['35', 'Yıllara Yaygın İnşaat ve Onarım Hakedişleri'], ['36', 'Ödenecek Vergi ve Diğer Yükümlülükler'], ['37', 'Borç ve Gider Karşılıkları'], ['38', 'Gelecek Aylara Ait Gelirler ve Gider Tahakkukları'], ['39', 'Diğer Kısa Vadeli Yabancı Kaynaklar']]],
    ['4', 'Uzun Vadeli Yabancı Kaynaklar', [['40', 'Mali Borçlar'], ['42', 'Ticari Borçlar'], ['43', 'Diğer Borçlar'], ['44', 'Alınan Avanslar'], ['47', 'Borç ve Gider Karşılıkları'], ['48', 'Gelecek Yıllara Ait Gelirler ve Gider Tahakkukları'], ['49', 'Diğer Uzun Vadeli Yabancı Kaynaklar']]],
    ['5', 'Öz Kaynaklar', [['50', 'Ödenmiş Sermaye'], ['52', 'Sermaye Yedekleri'], ['54', 'Kâr Yedekleri'], ['57', 'Geçmiş Yıllar Kârları'], ['58', 'Geçmiş Yıllar Zararları (-)'], ['59', 'Dönem Net Kârı (Zararı)']]]]);
  const TERS_EN_COK = 12;
  // Sunum için yeniden sınıflandırma: [kaynak hesap, karşı hesap]. Yön kuralı denetim.js'ten okunur; burada yön yazılmaz
  const SINIFLA = Object.freeze([['120', '340'], ['320', '159'], ['102', '300']]);

  /* veri: beyanname_motoru.js oku() sonucu (mizan ya da muavin) → mali tablo (tutarlar TL)
   * { ad, aktif, pasif: [{ sinif, ad, toplam, gruplar: [{ kod, ad, tutar, tanimsiz?, hesaplanan? }] }], aktifToplam, pasifToplam, fark, nedenler: [{ ad, tutar }],
   *   gelir: [{ kod, ad, tutar, tur: 'gelir' | 'gider' | 'ara' }], sonuc, ters, oran: finans şablonu sonucu | null, oranHata, uyari } */
  function kur(veri, { sinifla = false } = {}) {
    const m = MF.topla(veri, 'ana');
    // Ters bakiyeli alt hesaplar (dosyadaki en alt düzey). sinifla kapalıysa yalnız sayılır; açıksa bakiye kaynak hesaptan karşı hesaba geçer
    const aday = []; const yaprak = MF.topla(veri, 'alt');
    SINIFLA.forEach(([kaynak, hedef]) => { const yon = D.beklenenYon(kaynak); yaprak.forEach((e) => { if (e.kod.slice(0, 3) === kaynak && e.bak !== 0 && (e.bak > 0 ? 'B' : 'A') !== yon) aday.push({ kod: e.kod, ad: e.ad, k: e.bak, kaynak, hedef }); }); });
    aday.sort((p, q) => Math.abs(q.k) - Math.abs(p.k) || (p.kod < q.kod ? -1 : 1)); const adayTop = aday.reduce((t, x) => t + Math.abs(x.k), 0);
    if (sinifla) aday.forEach((x) => { m.get(x.kaynak).bak -= x.k; const h = m.get(x.hedef) || { kod: x.hedef, ad: O.hesapAdi(x.hedef) || '', bak: 0 }; h.bak += x.k; m.set(x.hedef, h); });
    const g2 = new Map(); let T = 0; m.forEach((e) => { T += e.bak; const g = e.kod.slice(0, 2); g2.set(g, (g2.get(g) || 0) + e.bak); });
    const grup = (g) => g2.get(g) || 0; const on = (...l) => [...g2].reduce((t, [g, v]) => t + (l.some((o) => g.startsWith(o)) ? v : 0), 0); const hesap = (kod) => (m.has(kod) ? m.get(kod).bak : 0);
    const taraf = (tanim, isaret) => tanim.map(([sinif, ad, gruplar]) => {
      const tanimli = new Set(gruplar.map((x) => x[0])); const l = gruplar.map(([g, gad]) => ({ kod: g, ad: gad, k: isaret * grup(g) })).filter((x) => x.k !== 0);
      [...g2.keys()].filter((g) => g[0] === sinif && !tanimli.has(g) && grup(g) !== 0).sort().forEach((g) => l.push({ kod: g, ad: 'Hesap planında tanımlı olmayan grup', k: isaret * grup(g), tanimsiz: true }));
      return { sinif, ad, gruplar: l };
    });
    const A = taraf(AKTIF, 1); const P = taraf(PASIF, -1);
    // Gelir tablosu (kuruş): gelir = alacak − borç, gider = borç − alacak
    const eksi = (x) => (x === 0 ? 0 : -x); // −0 yazılmaz
    const g60 = eksi(grup('60')); const g61 = grup('61'); const g62 = grup('62'); const y63 = on('75', '76', '77'); const g63 = grup('63') + y63; const g64 = eksi(grup('64')); const g65 = grup('65'); const y66 = grup('78'); const g66 = grup('66') + y66; const g67 = eksi(grup('67')); const g68 = grup('68'); const g691 = hesap('691');
    const netSatis = g60 - g61; const brut = netSatis - g62; const faaliyet = brut - g63; const olagan = faaliyet + g64 - g65 - g66; const donem = olagan + g67 - g68; const net = donem - g691;
    const acik = [g60, g61, g62, g63, g64, g65, g66, g67, g68, g691].some((x) => x !== 0); // sonuç hesapları henüz kapatılmamış
    if (net !== 0) P[2].gruplar.push({ kod: '', ad: 'Dönem sonucu (gelir tablosundan; kapanışta 590 / 591’e geçer)', k: net, hesaplanan: true });
    [...A, ...P].forEach((s) => { s.k = s.gruplar.reduce((t, x) => t + x.k, 0); }); const aktifTop = A.reduce((t, s) => t + s.k, 0); const pasifTop = P.reduce((t, s) => t + s.k, 0); const fark = aktifTop - pasifTop;
    // Fark ve nedenleri (kuruş). Hiçbiri tabloya yedirilmez
    const k69 = grup('69') - g691; const u7 = on('70', '71', '72', '73', '74'); const y79 = grup('79'); const dg = on('0', '8', '9');
    const nedenler = [[T, 'Mizan denk değil: toplam borç ile toplam alacak eşit değil'], [-u7, '70–74 hesaplarında yansıtılmamış üretim / hizmet maliyeti var (151, 152 ya da 62’ye devredilince kapanır)'], [-y79, '79 gider çeşitleri hesaplarında yansıtılmamış bakiye var'], [-k69, '690 / 692 kapanış hesaplarında bakiye var (kapanış kayıtları yarım)'], [-dg, '8 ve 9’lu (serbest / nazım) hesapların net bakiyesi sıfır değil']].filter((x) => x[0] !== 0).map(([k, ad]) => ({ ad, tutar: tl(k) }));
    if (nedenler.reduce((t, x) => t + kr(x.tutar), 0) !== fark || donem !== eksi(on('60', '61', '62', '63', '64', '65', '66', '67', '68') + on('75', '76', '77', '78'))) throw new Error('Mali tablo denetimi tutmadı; sonuç gösterilmedi.');
    const cevir = (l) => l.map((s) => ({ sinif: s.sinif, ad: s.ad, toplam: tl(s.k), gruplar: s.gruplar.map((x) => ({ kod: x.kod, ad: x.ad, tutar: tl(x.k), ...(x.tanimsiz ? { tanimsiz: true } : {}), ...(x.hesaplanan ? { hesaplanan: true } : {}) })) }));
    const gelir = [['60', 'Brüt Satışlar', g60, 'gelir'], ['61', 'Satış İndirimleri (-)', g61, 'gider'], ['', 'Net Satışlar', netSatis, 'ara'], ['62', 'Satışların Maliyeti (-)', g62, 'gider'], ['', 'Brüt Satış Kârı veya Zararı', brut, 'ara'], ['63', 'Faaliyet Giderleri (-)', g63, 'gider'], ['', 'Faaliyet Kârı veya Zararı', faaliyet, 'ara'],
      ['64', 'Diğer Faaliyetlerden Olağan Gelir ve Kârlar', g64, 'gelir'], ['65', 'Diğer Faaliyetlerden Olağan Gider ve Zararlar (-)', g65, 'gider'], ['66', 'Finansman Giderleri (-)', g66, 'gider'], ['', 'Olağan Kâr veya Zarar', olagan, 'ara'], ['67', 'Olağandışı Gelir ve Kârlar', g67, 'gelir'], ['68', 'Olağandışı Gider ve Zararlar (-)', g68, 'gider'], ['', 'Dönem Kârı veya Zararı', donem, 'ara'],
      ['691', 'Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları (-)', g691, 'gider'], ['', 'Dönem Net Kârı veya Zararı', net, 'ara']].map(([kod, ad, k, tur]) => ({ kod, ad, tutar: tl(k), tur }));
    // Beklenen yönün tersine bakiye veren bilanço hesapları (ana hesap düzeyi)
    const tersTum = [...m.values()].filter((e) => /^[1-5]/.test(e.kod) && e.bak !== 0).filter((e) => { const y = D.beklenenYon(e.kod); return y && (e.bak > 0 ? 'B' : 'A') !== y; }).sort((p, q) => Math.abs(q.bak) - Math.abs(p.bak) || (p.kod < q.kod ? -1 : 1));
    const ters = tersTum.slice(0, TERS_EN_COK).map((e) => ({ kod: e.kod, ad: e.ad, tutar: tl(Math.abs(e.bak)), yon: e.bak > 0 ? 'borç' : 'alacak' }));
    const uyari = [...new Set(veri.uyari || [])].slice(0, 6); if (T !== 0) uyari.push(`Mizan denk değil: toplam borç − toplam alacak = ${para(tl(T))} TL.`);
    if (y63) uyari.push(`75–77 hesaplarında yansıtılmamış ${para(tl(y63))} TL faaliyet giderlerine eklendi.`); if (y66) uyari.push(`78 hesabında yansıtılmamış ${para(tl(y66))} TL finansman giderlerine eklendi.`);
    if (!acik) uyari.push('Gelir tablosu hesaplarında bakiye yok: kapanış sonrası mizan olabilir. Gelir tablosu için 690 kapanışından önceki mizanı yükle.'); else if (!g691 && donem > 0) uyari.push('691 vergi karşılığı ayrılmamış: dönem net kârı vergi öncesi tutardır.');
    const tanimsiz = [...A, ...P].flatMap((s) => s.gruplar.filter((x) => x.tanimsiz).map((x) => x.kod)); if (tanimsiz.length) uyari.push(`Hesap planında tanımlı olmayan grup: ${tanimsiz.join(', ')}. Tutarı kendi sınıfında ayrı satırda gösterildi.`);
    if (tersTum.length) uyari.push(sinifla ? `${tersTum.length} ana hesap aktarımdan sonra da beklenen yönün tersine bakiye veriyor; bu hesaplar için aktarım kuralı yok. Alt hesap ayrıntısı için Mizan Sağlığı’na bak.` : `${tersTum.length} ana hesap beklenen yönün tersine bakiye veriyor; yeniden sınıflandırma yapılmadı. Alt hesap ayrıntısı için Mizan Sağlığı’na bak.`);
    if (aday.length) uyari.push(sinifla ? `${aday.length} ters bakiyeli kalem karşı hesapta gösterildi: toplam ${para(tl(adayTop))} TL. Aktif ve pasif toplamı bu tutar kadar arttı; mizan değişmedi.` : `${aday.length} ters bakiyeli kalem var (${[...new Set(aday.map((x) => x.kaynak))].sort().join(', ')} alt hesapları): toplam ${para(tl(adayTop))} TL karşı hesaba aktarılmadı. "Ters bakiyeli alt hesaplar" seçeneğiyle aktarılmış tabloyu görebilirsin.`);
    // Oranlar: finans.js şablonu (tek kaynak). Dönem sonu bakiyeleri ve dönemin gelir tablosu
    let oran = null; let oranHata = ''; const oranGirdi = { donen: tl(A[0].k), stok: tl(grup('15')), hazir: tl(grup('10')), kvyk: tl(P[0].k), aktif: tl(aktifTop), ozkaynak: tl(P[2].k), satis: tl(netSatis), smm: tl(g62), alacak: tl(grup('12')), fgider: tl(g66), fvok: tl(donem + g66), netkar: tl(net) };
    try { oran = FIN.calistir('oranlar', oranGirdi); } catch (e) { oranHata = String((e && e.message) || e); }
    // acik: false → hesaplar ADAYDIR (aktarılmadı) · true → aktarılanlar
    const sinif = { acik: !!sinifla, toplam: tl(adayTop), hesaplar: aday.map((x) => ({ kod: x.kod, ad: x.ad, tutar: tl(Math.abs(x.k)), yon: x.k > 0 ? 'borç' : 'alacak', kaynak: x.kaynak, hedef: x.hedef, hedefAd: O.hesapAdi(x.hedef) || '' })) };
    return { ad: String((veri && veri.ad) || 'Mizan').slice(0, 120), aktif: cevir(A), pasif: cevir(P), aktifToplam: tl(aktifTop), pasifToplam: tl(pasifTop), fark: tl(fark), nedenler, gelir, ters, sinif, oran, oranGirdi, oranHata, uyari,
      sonuc: { netSatis: tl(netSatis), brutKar: tl(brut), faaliyetKari: tl(faaliyet), olaganKar: tl(olagan), donemKari: tl(donem), vergiKarsiligi: tl(g691), netKar: tl(net), yabanci: tl(P[0].k + P[1].k), ozKaynak: tl(P[2].k), acik } };
  }
  const denk = (r) => kr(r.fark) === 0;
  const oranOzeti = (r) => (r.oran ? r.oran.ozet.map((x) => [x.ad, x.v === null || !Number.isFinite(x.v) ? 'Hesaplanamaz' : x.t === 'yuzde' ? `%${(Math.round(x.v * 1000) / 10).toLocaleString('tr-TR')}` : (Math.round(x.v * 100) / 100).toLocaleString('tr-TR')]) : []);

  /* ---------- İki dönem: o = önceki, c = cari (ikisi de kur() sonucu) ----------
   * → { onceAd, cariAd, aktif, pasif: [{ sinif, ad, once, cari, fark, yuzde, gruplar: [{ kod, ad, once, cari, fark, yuzde, tanimsiz?, hesaplanan? }] }],
   *     aktifToplam, pasifToplam: { once, cari, fark, yuzde }, gelir: [{ kod, ad, tur, once, cari, fark, yuzde }], oran: [{ ad, t, once, cari, fark }], oranNot }
   * yuzde: (cari − önceki) / |önceki|; önceki 0 ise null. Grup yalnız bir dönemde varsa öbür dönemde 0 sayılır */
  function karsilastir(o, c) {
    const ikili = (x, y) => { const a = kr(x); const b = kr(y); return { once: tl(a), cari: tl(b), fark: tl(b - a), yuzde: a === 0 ? null : (b - a) / Math.abs(a) }; };
    const taraf = (eski, yeni, tanim) => tanim.map(([sinif, ad, tanimli]) => {
      const sira = new Map(tanimli.map((x, i) => [x[0], i])); const a = eski.find((x) => x.sinif === sinif) || { toplam: 0, gruplar: [] }; const b = yeni.find((x) => x.sinif === sinif) || { toplam: 0, gruplar: [] };
      const anahtar = (g) => (g.hesaplanan ? '~' : g.kod); const yer = (g) => (g.hesaplanan ? 1e6 : sira.has(g.kod) ? sira.get(g.kod) : 1e3 + Number(g.kod)); const hepsi = new Map();
      [...a.gruplar, ...b.gruplar].forEach((g) => { if (!hepsi.has(anahtar(g))) hepsi.set(anahtar(g), g); }); const bul = (l, k) => { const g = l.gruplar.find((x) => anahtar(x) === k); return g ? g.tutar : 0; };
      const gruplar = [...hepsi.entries()].sort((p, q) => yer(p[1]) - yer(q[1])).map(([k, g]) => ({ kod: g.kod, ad: g.ad, ...ikili(bul(a, k), bul(b, k)), ...(g.tanimsiz ? { tanimsiz: true } : {}), ...(g.hesaplanan ? { hesaplanan: true } : {}) }));
      return { sinif, ad, ...ikili(a.toplam, b.toplam), gruplar };
    });
    const oranTablo = (r) => (r.oran ? r.oran.tablolar.find((x) => x.ad === 'Oranlar').satirlar : null); const eo = oranTablo(o); const yo = oranTablo(c);
    const sayi = (h) => (h && typeof h.v === 'number' && Number.isFinite(h.v) ? h.v : null);
    const tur = (h) => (h && typeof h === 'object' && h.t) || ''; // hesaplanamayan oran şablonda düz metindir
    const oran = (yo || eo || []).map((s, i) => { const x = eo ? sayi(eo[i][1]) : null; const y = yo ? sayi(yo[i][1]) : null; return { ad: s[0], t: tur(yo && yo[i][1]) || tur(eo && eo[i][1]) || 'sayi', once: x, cari: y, fark: x === null || y === null ? null : y - x }; });
    const oranNot = [!eo && o.oranHata ? `Önceki dönemin oranları hesaplanamadı: ${o.oranHata}` : '', !yo && c.oranHata ? `Cari dönemin oranları hesaplanamadı: ${c.oranHata}` : ''].filter(Boolean);
    return { onceAd: o.ad, cariAd: c.ad, aktif: taraf(o.aktif, c.aktif, AKTIF), pasif: taraf(o.pasif, c.pasif, PASIF), aktifToplam: ikili(o.aktifToplam, c.aktifToplam), pasifToplam: ikili(o.pasifToplam, c.pasifToplam),
      gelir: c.gelir.map((x, i) => ({ kod: x.kod, ad: x.ad, tur: x.tur, ...ikili(o.gelir[i].tutar, x.tutar) })), oran, oranNot };
  }
  const yuzdeMetni = MF.yuzdeMetni;

  /* ---------- Excel: Bilanço, Gelir Tablosu, (Girdiler, Oranlar), (Oran Karşılaştırma), (Sınıflandırma), Özet. Toplamlar, ara sonuçlar, fark ve değişim formüldür ---------- */
  const SUTUN3 = [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }];
  const SUTUN6 = [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Önceki dönem', tur: 'tl' }, { ad: 'Cari dönem', tur: 'tl' }, { ad: 'Fark', tur: 'tl' }, { ad: 'Değişim', tur: 'yuzde' }];
  // Karşılaştırmalı satır: C = önceki, D = cari; E ve F her satırda formüldür. f: (sütun harfi) → o sütunun formülü (toplam ve ara sonuç satırları)
  const ikiliSatir = (s, kod, ad, x, f) => { const i = s.length + 2; s.push([kod, ad, f ? { v: x.once, f: f('C') } : x.once, f ? { v: x.cari, f: f('D') } : x.cari, { v: x.fark, f: `D${i}-C${i}` }, { v: x.yuzde, f: `IF(C${i}=0,"",(D${i}-C${i})/ABS(C${i}))` }]); return i; };
  function bilancoSayfasi(r, k = null) {
    const s = [];
    if (k) {
      const baslik = (l) => l.map((x) => { const i = s.length + 2; ikiliSatir(s, x.sinif, x.ad.toLocaleUpperCase('tr'), x, x.gruplar.length ? (h) => `SUM(${h}${i + 1}:${h}${i + x.gruplar.length})` : null); x.gruplar.forEach((g) => ikiliSatir(s, g.kod, g.ad, g)); return i; });
      const a = baslik(k.aktif); const ai = ikiliSatir(s, '', 'AKTİF TOPLAMI', k.aktifToplam, (h) => a.map((i) => `${h}${i}`).join('+')); const p = baslik(k.pasif); const pi = ikiliSatir(s, '', 'PASİF TOPLAMI', k.pasifToplam, (h) => p.map((i) => `${h}${i}`).join('+'));
      ikiliSatir(s, '', 'Aktif − Pasif farkı', { once: tl(kr(k.aktifToplam.once) - kr(k.pasifToplam.once)), cari: r.fark, fark: tl(kr(r.fark) - (kr(k.aktifToplam.once) - kr(k.pasifToplam.once))), yuzde: null }, (h) => `${h}${ai}-${h}${pi}`);
      return { ad: 'Bilanço', sutunlar: SUTUN6, satirlar: s };
    }
    const baslik = (l) => l.map((x) => { const i = s.length + 2; s.push([x.sinif, x.ad.toLocaleUpperCase('tr'), x.gruplar.length ? { v: x.toplam, f: `SUM(C${i + 1}:C${i + x.gruplar.length})` } : 0]); x.gruplar.forEach((g) => s.push([g.kod, g.ad, g.tutar])); return i; });
    const a = baslik(r.aktif); const ai = s.length + 2; s.push(['', 'AKTİF TOPLAMI', { v: r.aktifToplam, f: a.map((i) => `C${i}`).join('+') }]);
    const p = baslik(r.pasif); const pi = s.length + 2; s.push(['', 'PASİF TOPLAMI', { v: r.pasifToplam, f: p.map((i) => `C${i}`).join('+') }]); s.push(['', 'Aktif − Pasif farkı', { v: r.fark, f: `C${ai}-C${pi}` }]);
    return { ad: 'Bilanço', sutunlar: SUTUN3, satirlar: s };
  }
  const GELIR_FORMUL = { 2: 'C2-C3', 4: 'C4-C5', 6: 'C6-C7', 10: 'C8+C9-C10-C11', 13: 'C12+C13-C14', 15: 'C15-C16' }; // satır sırası → ara sonuç formülü (C sütunu; karşılaştırmada D için harf değişir)
  function gelirSayfasi(r, k = null) {
    if (!k) return { ad: 'Gelir Tablosu', sutunlar: SUTUN3, satirlar: r.gelir.map((x, i) => [x.kod, x.ad, GELIR_FORMUL[i] ? { v: x.tutar, f: GELIR_FORMUL[i] } : x.tutar]) };
    const s = []; k.gelir.forEach((x, i) => ikiliSatir(s, x.kod, x.ad, x, GELIR_FORMUL[i] ? (h) => GELIR_FORMUL[i].replace(/C/g, h) : null)); return { ad: 'Gelir Tablosu', sutunlar: SUTUN6, satirlar: s };
  }
  const oranSayfasi = (k) => ({ ad: 'Oran Karşılaştırma', sutunlar: [{ ad: 'Oran', tur: 'metin' }, { ad: 'Önceki dönem', tur: 'sayi' }, { ad: 'Cari dönem', tur: 'sayi' }, { ad: 'Fark', tur: 'sayi' }],
    satirlar: k.oran.map((x, i) => [x.ad, x.once === null ? null : { v: x.once, t: x.t }, x.cari === null ? null : { v: x.cari, t: x.t }, x.fark === null ? null : { v: x.fark, f: `C${i + 2}-B${i + 2}`, t: x.t }]) });
  const sinifSayfasi = (r) => ({ ad: 'Sınıflandırma', sutunlar: [{ ad: 'Alt hesap', tur: 'metin' }, { ad: 'Ad', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }, { ad: 'Bakiye yönü', tur: 'metin' }, { ad: 'Kaynak hesap', tur: 'metin' }, { ad: 'Gösterildiği hesap', tur: 'metin' }],
    satirlar: r.sinif.hesaplar.map((x) => [x.kod, x.ad, x.tutar, x.yon, x.kaynak, `${x.hedef} ${x.hedefAd}`.trim()]), toplam: [2] });
  const sinifOzeti = (r) => (!r.sinif.hesaplar.length ? 'Ters bakiyeli kalem yok (120, 320, 102 alt hesapları)' : r.sinif.acik ? `Yapıldı: ${r.sinif.hesaplar.length} kalem, toplam ${para(r.sinif.toplam)} TL karşı hesapta gösterildi (yalnız sunum; mizan değişmedi)` : `Yapılmadı: ${r.sinif.hesaplar.length} ters bakiyeli kalem, toplam ${para(r.sinif.toplam)} TL`);
  // onceki: önceki dönemin kur() sonucu (isteğe bağlı) → karşılaştırmalı sayfalar
  function excelBelge(r, onceki = null) {
    const k = onceki ? karsilastir(onceki, r) : null;
    const ozet = [['Dosya', r.ad], ...(k ? [['Önceki dönem dosyası', k.onceAd]] : []), ['Tutarlar', 'TL; aktifte borç − alacak, pasifte alacak − borç (ana hesap net bakiyeleri)'], ['Yeniden sınıflandırma', sinifOzeti(r)], ['Aktif toplamı', `${para(r.aktifToplam)} TL`], ['Pasif toplamı', `${para(r.pasifToplam)} TL`], ['Denklik', denk(r) ? 'Aktif = Pasif' : `Aktif − Pasif farkı ${para(r.fark)} TL`], ...r.nedenler.map((n) => ['Fark nedeni', `${n.ad}: ${para(n.tutar)} TL`]),
      ...(onceki && !denk(onceki) ? [['Önceki dönem denkliği', `Aktif − Pasif farkı ${para(onceki.fark)} TL`]] : []), ...oranOzeti(r).map(([ad, v]) => [ad, v]), ...(r.oranHata ? [['Oranlar', `Hesaplanamadı: ${r.oranHata}`]] : []), ...(k ? k.oranNot.map((n) => ['Oran karşılaştırması', n]) : []),
      ...r.ters.map((t) => ['Ters bakiye', `${t.kod} ${t.ad}: ${para(t.tutar)} TL ${t.yon} bakiyesi`]), ...r.uyari.map((u) => ['Uyarı', u]), ...(onceki ? onceki.uyari.map((u) => ['Önceki dönem uyarısı', u]) : [])];
    return { ad: k ? 'Mali Tablolar Karşılaştırmalı' : 'Mali Tablolar', sayfalar: [bilancoSayfasi(r, k), gelirSayfasi(r, k), ...(r.oran ? r.oran.tablolar : []), ...(k && k.oran.length ? [oranSayfasi(k)] : []), ...(r.sinif.acik && r.sinif.hesaplar.length ? [sinifSayfasi(r)] : []), { ad: 'Özet', sutunlar: [{ ad: 'Gösterge', tur: 'metin' }, { ad: 'Değer', tur: 'metin' }], satirlar: ozet }] };
  }
  // Panoya kopyalanan kısa özet
  function metin(r, onceki = null) {
    const s = r.sonuc; const l = [`Mali tablo özeti — ${r.ad}`, `Aktif toplamı: ${para(r.aktifToplam)} TL · Yabancı kaynaklar: ${para(s.yabanci)} TL · Öz kaynaklar: ${para(s.ozKaynak)} TL`,
      `Net satışlar: ${para(s.netSatis)} TL · Brüt satış kârı: ${para(s.brutKar)} TL · Faaliyet kârı: ${para(s.faaliyetKari)} TL · Dönem kârı / zararı: ${para(s.donemKari)} TL · Dönem net kârı / zararı: ${para(s.netKar)} TL`];
    const o = oranOzeti(r); if (o.length) l.push(o.map(([ad, v]) => `${ad}: ${v}`).join(' · ')); else if (r.oranHata) l.push(`Oranlar hesaplanamadı: ${r.oranHata}`);
    if (onceki) { const e = onceki.sonuc; const d = (ad, x, y) => { const a = kr(x); const b = kr(y); return `${ad} ${para(x)} → ${para(y)} TL${a === 0 ? '' : ` (${yuzdeMetni((b - a) / Math.abs(a))})`}`; }; l.push(`Önceki döneme göre (${onceki.ad}): ${[d('Aktif toplamı', onceki.aktifToplam, r.aktifToplam), d('Öz kaynaklar', e.ozKaynak, s.ozKaynak), d('Net satışlar', e.netSatis, s.netSatis), d('Dönem net kârı / zararı', e.netKar, s.netKar)].join(' · ')}`); }
    if (r.sinif.acik && r.sinif.hesaplar.length) l.push(`Yeniden sınıflandırma: ${r.sinif.hesaplar.length} ters bakiyeli kalem karşı hesapta gösterildi, toplam ${para(r.sinif.toplam)} TL (yalnız sunum).`);
    l.push(denk(r) ? 'Denklik: Aktif = Pasif.' : `Denklik: Aktif − Pasif farkı ${para(r.fark)} TL. ${r.nedenler.map((n) => `${n.ad}: ${para(n.tutar)} TL`).join('; ')}`); return l.join('\r\n');
  }
  return { AKTIF, PASIF, TERS_EN_COK, SINIFLA, kur, karsilastir, denk, oranOzeti, yuzdeMetni, excelBelge, bilancoSayfasi, gelirSayfasi, metin };
}));

/* ============================================================ Arayüz ============================================================
 * Kayıt: store 'maliTabloAyar' → { sinifla } (yalnız görünüm tercihi; varsayılan kapalı). Mizanlar ve sonuç saklanmaz */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.MALITABLO && window.BEYANNAME && document.getElementById('beyanPanel')) (() => {
  const T = window.MALITABLO; const M = window.MODUL; const B = window.BEYANNAME; const DEN = window.DENETIM; const { el, dugme } = M; const para = window.FISORTAK.para; let kok = null; let veri = null; let once = null;
  const ayar = () => { const a = store.get('maliTabloAyar', null); return { sinifla: !!a && typeof a === 'object' && a.sinifla === true }; };
  // Dosya → Beyanname motorunun okuyucusu (aynı başlık tanıma, aynı güvenlik sınırları)
  async function dosyaOku(f) {
    if (f.size > 15 * 1024 * 1024) throw new Error('Dosya 15 MB sınırını aşıyor.'); const u = new Uint8Array(await f.arrayBuffer()); if (/\.(csv|txt|tsv)$/i.test(f.name)) return B.oku(B.metinOku(DEN.metinCoz(u)), f.name);
    const ss = await bridge.invoke('xlsx-read', u); const uy = ss.map((s) => ({ s, h: B.sutunBul(s.satirlar) })).filter((x) => x.h).sort((p, q) => q.h.p - p.h.p || q.s.satirlar.length - p.s.satirlar.length)[0];
    if (!uy) throw new Error('Hiçbir sayfada "Hesap Kodu, Borç, Alacak" başlıkları bulunamadı.'); if (uy.s.kesik) throw new Error('Sayfa 60.000 satırı aşıyor; dosyayı böl ya da .csv ver.'); return B.oku(uy.s.satirlar, f.name);
  }
  const yuklu = (v) => `Yüklü: ${v.ad} (${v.tur === 'muavin' ? `${v.hareketler.length} hareket` : `${v.hesaplar.length} hesap`})`;
  const S3 = [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }]; const S6 = [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Önceki dönem', tur: 'tl' }, { ad: 'Cari dönem', tur: 'tl' }, { ad: 'Fark', tur: 'tl' }, { ad: 'Değişim', tur: 'yuzde' }];
  const tarafTablosu = (ad, l, toplamAdi, toplam) => M.tabloCiz({ ad, sutunlar: S3, satirlar: [...l.flatMap((s) => [[s.sinif, s.ad.toLocaleUpperCase('tr'), s.toplam], ...s.gruplar.map((g) => [g.kod, g.ad, g.tutar])]), ['', toplamAdi, toplam]] });
  // İki dönem yan yana: önceki tutar 0 ise değişim yüzdesi boş kalır
  const ikili = (kod, ad, x) => [kod, ad, x.once, x.cari, x.fark, x.yuzde];
  const tarafIkili = (ad, l, toplamAdi, toplam) => M.tabloCiz({ ad, sutunlar: S6, satirlar: [...l.flatMap((s) => [ikili(s.sinif, s.ad.toLocaleUpperCase('tr'), s), ...s.gruplar.map((g) => ikili(g.kod, g.ad, g))]), ikili('', toplamAdi, toplam)] });
  function kapat(yalnizOnceki) { if (yalnizOnceki) { if (!once) return showToast('Yüklü önceki dönem mizanı yok.', 'info') && false; once = null; ciz(); return showToast('Önceki dönem kaldırıldı; tablolar tek dönem.', 'ok'); } veri = null; once = null; ciz(); return true; }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const a = ayar();
    kok.append(el('div', 'hint', 'Mizandan özet bilanço, gelir tablosu ve temel oranlar (Tekdüzen Hesap Planı grupları). Tutarlar ana hesap net bakiyesidir; vergi hesabı yapılmaz, fark varsa gizlenmez. İkinci mizanla iki dönem yan yana karşılaştırılır. Dosyalar bu cihazdan çıkmaz ve kaydedilmez.'));
    const d = el('div', 'cm-dosya');
    d.append(M.dosyaAlani({ metin: 'Mali Tablo İçin Mizan Seç', ipucu: veri ? yuklu(veri) : '.xlsx, .csv ya da .txt; mizan ya da muavin. Gelir tablosu için 690 kapanışından önceki mizanı ver.', kabul: '.xlsx,.csv,.txt,.tsv', kimlik: 'maliTabloDosya', is: async ([f]) => { veri = await dosyaOku(f); ciz(); return showToast(`${f.name} okundu.`, 'ok'); } }),
      M.dosyaAlani({ metin: 'Karşılaştırma İçin Önceki Dönem Mizanı Seç', ipucu: once ? yuklu(once) : 'İsteğe bağlı. Verilirse bilanço, gelir tablosu ve oranlar önceki dönemle yan yana, fark ve değişimle gösterilir.', kabul: '.xlsx,.csv,.txt,.tsv', kimlik: 'maliOncekiDosya', is: async ([f]) => { once = await dosyaOku(f); ciz(); return showToast(`${f.name} okundu (önceki dönem).`, 'ok'); } })); kok.append(d);
    const f = el('div', 'st-form'); const s = M.sec(f, `Ters bakiyeli alt hesaplar (${T.SINIFLA.map(([x, y]) => `${x} → ${y}`).join(', ')})`, [['', 'Olduğu gibi göster'], ['aktar', 'Karşı hesaba aktar']], a.sinifla ? 'aktar' : '', (v) => { store.set('maliTabloAyar', { sinifla: v === 'aktar' }); M.tazele(kok, ciz); }); s.id = 'maliSiniflaSec'; kok.append(f);
    if (a.sinifla) kok.append(el('div', 'hint', 'Aktarım yalnız bu tablonun sunumudur: mizana ve kayıtlara dokunmaz; aktif ve pasif aynı tutarda artar. Eşleme yaygın dönem sonu uygulamasıdır, mevzuat hükmü olarak sunulmaz; niteliği farklı bakiyeyi (ör. iade edilecek fazla tahsilat) kendi kaydınla düzelt.'));
    if (!veri) { kok.append(el('div', 'bos', once ? 'Önceki dönem yüklü. Tabloyu görmek için cari dönemin mizanını da seç.' : 'Henüz mizan yok. Muhasebe programından dönem mizanını Excel olarak al ve seç.')); if (once) kok.append(dugme('Önceki Dönemi Kaldır', '', () => kapat(true))); return; }
    const hataKutusu = (baslik, e) => { const u = el('div', 'fis-hata'); u.setAttribute('role', 'alert'); u.append(el('b', '', baslik), el('div', '', M.hataMetni(e))); kok.append(u); };
    let r; try { r = T.kur(veri, a); } catch (e) { hataKutusu('Mali tablo çıkarılamadı', e); return; }
    let ro = null; if (once) { try { ro = T.kur(once, a); } catch (e) { hataKutusu('Önceki dönemin mali tablosu çıkarılamadı; yalnız cari dönem gösteriliyor', e); } } const k = ro ? T.karsilastir(ro, r) : null;
    const so = r.sonuc; const iyi = T.denk(r);
    kok.append(M.ozet([['Aktif toplamı', r.aktifToplam, 'ms-net'], ['Yabancı kaynaklar', so.yabanci], ['Öz kaynaklar', so.ozKaynak, so.ozKaynak < 0 ? 'ms-kotu' : ''], ['Net satışlar', so.netSatis], ['Dönem kârı / zararı', so.donemKari, so.donemKari < 0 ? 'ms-kotu' : 'ms-iyi'], ['Denklik', iyi ? 'Aktif = Pasif' : `Fark ${para(r.fark)}`, iyi ? 'ms-iyi' : 'ms-kotu'],
      ...(k ? [['Aktif değişimi', T.yuzdeMetni(k.aktifToplam.yuzde), k.aktifToplam.fark < 0 ? 'ms-uyar' : ''], ['Net satış değişimi', T.yuzdeMetni(k.gelir[2].yuzde), k.gelir[2].fark < 0 ? 'ms-uyar' : '']] : [])]));
    if (!iyi) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'alert'); u.append(el('b', '', `Aktif − Pasif farkı: ${para(r.fark)} TL`)); r.nedenler.forEach((n) => u.append(el('div', '', `${n.ad}: ${para(n.tutar)} TL`))); u.append(el('div', 'hint', 'Fark tabloya yedirilmedi; nedeni giderip mizanı yeniden yükle.')); kok.append(u); }
    if (ro && !T.denk(ro)) kok.append(el('div', 'ms-ihlal', `Önceki dönem denk değil: Aktif − Pasif farkı ${para(ro.fark)} TL. Karşılaştırmayı buna göre yorumla.`));
    if (r.uyari.length || r.ters.length) { const u = el('div', 'ms-uyarilar'); r.uyari.forEach((x) => u.append(el('div', 'ms-ihlal', x))); r.ters.forEach((t) => u.append(el('div', 'ms-ihlal', `Ters bakiye: ${t.kod} ${t.ad} — ${para(t.tutar)} TL ${t.yon} bakiyesi`))); kok.append(u); }
    if (k) kok.append(tarafIkili(`Bilanço — Aktif (${k.onceAd} → ${k.cariAd})`, k.aktif, 'AKTİF TOPLAMI', k.aktifToplam), tarafIkili('Bilanço — Pasif', k.pasif, 'PASİF TOPLAMI', k.pasifToplam), M.tabloCiz({ ad: 'Gelir Tablosu', sutunlar: S6, satirlar: k.gelir.map((x) => ikili(x.kod, x.ad, x)) }));
    else kok.append(tarafTablosu('Bilanço — Aktif', r.aktif, 'AKTİF TOPLAMI', r.aktifToplam), tarafTablosu('Bilanço — Pasif', r.pasif, 'PASİF TOPLAMI', r.pasifToplam), M.tabloCiz({ ...T.gelirSayfasi(r), ad: 'Gelir Tablosu' }));
    const oranNotu = r.oran ? `${r.oran.notlar.join(' ')} Gün ve devir hızı oranları 12 aylık mizan varsayar; ara dönem mizanında yıllıklandırmadan yorumlama.` : '';
    if (k && k.oran.length) { const h = (v, t) => (v === null ? 'Hesaplanamaz' : { v, t }); kok.append(M.tabloCiz({ ad: 'Oranlar (önceki → cari; dönem sonu bakiyeleriyle)', sutunlar: [{ ad: 'Oran', tur: 'metin' }, { ad: 'Önceki dönem', tur: 'sayi' }, { ad: 'Cari dönem', tur: 'sayi' }, { ad: 'Fark', tur: 'sayi' }], satirlar: k.oran.map((x) => [x.ad, h(x.once, x.t), h(x.cari, x.t), x.fark === null ? '' : { v: x.fark, t: x.t }]) })); k.oranNot.forEach((n) => kok.append(el('div', 'hint', n))); if (oranNotu) kok.append(el('div', 'hint', `${oranNotu} Yüzde oranlarda fark, puan farkıdır.`)); }
    else if (r.oran) { const o = r.oran.tablolar.find((x) => x.ad === 'Oranlar'); kok.append(M.tabloCiz({ ...o, ad: 'Oranlar (dönem sonu bakiyeleriyle)' }), el('div', 'hint', oranNotu)); } else kok.append(el('div', 'hint', `Oranlar hesaplanamadı: ${r.oranHata}`));
    if (r.sinif.hesaplar.length) kok.append(M.tabloCiz({ ad: r.sinif.acik ? 'Karşı hesapta gösterilen ters bakiyeli alt hesaplar' : 'Ters bakiyeli alt hesaplar (aktarılmadı)', sutunlar: [{ ad: 'Alt hesap', tur: 'metin' }, { ad: 'Ad', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }, { ad: 'Bakiye yönü', tur: 'metin' }, { ad: r.sinif.acik ? 'Gösterildiği hesap' : 'Aktarılırsa', tur: 'metin' }], satirlar: r.sinif.hesaplar.map((x) => [x.kod, x.ad, x.tutar, x.yon, `${x.hedef} ${x.hedefAd}`.trim()]), toplam: [2] }));
    const hesapla = () => { const b = ayar(); const c = T.kur(veri, b); let e = null; if (once) { try { e = T.kur(once, b); } catch { e = null; } } return [c, e]; };
    const dg = el('div', 'row'); dg.append(dugme('Mali Tablolar (.xlsx)', 'teal', (e) => M.indir('xlsx-write', T.excelBelge(...hesapla()), e.currentTarget)), dugme('Mali Tablo Özetini Kopyala', '', () => M.kopyala(T.metin(...hesapla()), 'Mali tablo özeti panoya kopyalandı.')));
    if (once) dg.append(dugme('Önceki Dönemi Kaldır', '', () => kapat(true))); dg.append(dugme('Mali Tablo Mizanını Kapat', '', () => kapat(false))); kok.append(dg);
  }
  // Sesli komut (renderer/sesli_komut.js): "yeniden sınıflandır" seçimi değiştirir; yüklü mizan varsa tablo yeniden kurulur
  window.MALITABLO_DURUM = () => ({ dosya: veri ? veri.ad : '', onceki: once ? once.ad : '', sinifla: ayar().sinifla });
  M.altSekme('beyan', 'malitablo', 'Mali Tablolar', (k) => { kok = k; ciz(); }, ciz);
})();
