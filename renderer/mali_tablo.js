/* ============================================================
 * Copilot PRO — Mizandan mali tablo: bilanço, gelir tablosu ve oranlar (Beyan → Mali Tablolar; sesle: "mali tabloları aç")
 * TAMAMEN YEREL: mizan bu cihazdan çıkmaz ve kaydedilmez; ağ ve yapay zekâ yok.
 *  • Dosya Beyanname motorunun KENDİ okuyucusundan geçer (mizan ya da muavin); hesaplar ana hesaba toplanır (mizan_fark.js topla)
 *  • Bilanço: Tekdüzen Hesap Planı grupları (10–59). Aktifte tutar = borç − alacak, pasifte alacak − borç: düzenleyici (−) hesaplar
 *    (103, 257, 580...) kendi grubundan düşer. Yeniden sınıflandırma YAPILMAZ: beklenen yönün tersine bakiye veren hesap uyarı olarak
 *    listelenir (yön kuralı denetim.js beklenenYon: tek kaynak)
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

  /* veri: beyanname_motoru.js oku() sonucu (mizan ya da muavin) → mali tablo (tutarlar TL)
   * { ad, aktif, pasif: [{ sinif, ad, toplam, gruplar: [{ kod, ad, tutar, tanimsiz?, hesaplanan? }] }], aktifToplam, pasifToplam, fark, nedenler: [{ ad, tutar }],
   *   gelir: [{ kod, ad, tutar, tur: 'gelir' | 'gider' | 'ara' }], sonuc, ters, oran: finans şablonu sonucu | null, oranHata, uyari } */
  function kur(veri) {
    const m = MF.topla(veri, 'ana'); const g2 = new Map(); let T = 0; m.forEach((e) => { T += e.bak; const g = e.kod.slice(0, 2); g2.set(g, (g2.get(g) || 0) + e.bak); });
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
    if (tersTum.length) uyari.push(`${tersTum.length} ana hesap beklenen yönün tersine bakiye veriyor; yeniden sınıflandırma yapılmadı. Alt hesap ayrıntısı için Mizan Sağlığı’na bak.`);
    // Oranlar: finans.js şablonu (tek kaynak). Dönem sonu bakiyeleri ve dönemin gelir tablosu
    let oran = null; let oranHata = ''; const oranGirdi = { donen: tl(A[0].k), stok: tl(grup('15')), hazir: tl(grup('10')), kvyk: tl(P[0].k), aktif: tl(aktifTop), ozkaynak: tl(P[2].k), satis: tl(netSatis), smm: tl(g62), alacak: tl(grup('12')), fgider: tl(g66), fvok: tl(donem + g66), netkar: tl(net) };
    try { oran = FIN.calistir('oranlar', oranGirdi); } catch (e) { oranHata = String((e && e.message) || e); }
    return { ad: String((veri && veri.ad) || 'Mizan').slice(0, 120), aktif: cevir(A), pasif: cevir(P), aktifToplam: tl(aktifTop), pasifToplam: tl(pasifTop), fark: tl(fark), nedenler, gelir, ters, oran, oranGirdi, oranHata, uyari,
      sonuc: { netSatis: tl(netSatis), brutKar: tl(brut), faaliyetKari: tl(faaliyet), olaganKar: tl(olagan), donemKari: tl(donem), vergiKarsiligi: tl(g691), netKar: tl(net), yabanci: tl(P[0].k + P[1].k), ozKaynak: tl(P[2].k), acik } };
  }
  const denk = (r) => kr(r.fark) === 0;
  const oranOzeti = (r) => (r.oran ? r.oran.ozet.map((x) => [x.ad, x.v === null || !Number.isFinite(x.v) ? 'Hesaplanamaz' : x.t === 'yuzde' ? `%${(Math.round(x.v * 1000) / 10).toLocaleString('tr-TR')}` : (Math.round(x.v * 100) / 100).toLocaleString('tr-TR')]) : []);

  /* ---------- Excel: Bilanço, Gelir Tablosu, (Girdiler, Oranlar), Özet. Toplamlar ve ara sonuçlar formüldür ---------- */
  function bilancoSayfasi(r) {
    const s = []; const baslik = (l) => l.map((x) => { const i = s.length + 2; s.push([x.sinif, x.ad.toLocaleUpperCase('tr'), x.gruplar.length ? { v: x.toplam, f: `SUM(C${i + 1}:C${i + x.gruplar.length})` } : 0]); x.gruplar.forEach((g) => s.push([g.kod, g.ad, g.tutar])); return i; });
    const a = baslik(r.aktif); const ai = s.length + 2; s.push(['', 'AKTİF TOPLAMI', { v: r.aktifToplam, f: a.map((i) => `C${i}`).join('+') }]);
    const p = baslik(r.pasif); const pi = s.length + 2; s.push(['', 'PASİF TOPLAMI', { v: r.pasifToplam, f: p.map((i) => `C${i}`).join('+') }]); s.push(['', 'Aktif − Pasif farkı', { v: r.fark, f: `C${ai}-C${pi}` }]);
    return { ad: 'Bilanço', sutunlar: [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }], satirlar: s };
  }
  const GELIR_FORMUL = { 2: 'C2-C3', 4: 'C4-C5', 6: 'C6-C7', 10: 'C8+C9-C10-C11', 13: 'C12+C13-C14', 15: 'C15-C16' }; // satır sırası → ara sonuç formülü
  const gelirSayfasi = (r) => ({ ad: 'Gelir Tablosu', sutunlar: [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }], satirlar: r.gelir.map((x, i) => [x.kod, x.ad, GELIR_FORMUL[i] ? { v: x.tutar, f: GELIR_FORMUL[i] } : x.tutar]) });
  function excelBelge(r) {
    const ozet = [['Dosya', r.ad], ['Tutarlar', 'TL; aktifte borç − alacak, pasifte alacak − borç (ana hesap net bakiyeleri)'], ['Aktif toplamı', `${para(r.aktifToplam)} TL`], ['Pasif toplamı', `${para(r.pasifToplam)} TL`], ['Denklik', denk(r) ? 'Aktif = Pasif' : `Aktif − Pasif farkı ${para(r.fark)} TL`], ...r.nedenler.map((n) => ['Fark nedeni', `${n.ad}: ${para(n.tutar)} TL`]),
      ...oranOzeti(r).map(([ad, v]) => [ad, v]), ...(r.oranHata ? [['Oranlar', `Hesaplanamadı: ${r.oranHata}`]] : []), ...r.ters.map((t) => ['Ters bakiye', `${t.kod} ${t.ad}: ${para(t.tutar)} TL ${t.yon} bakiyesi`]), ...r.uyari.map((u) => ['Uyarı', u])];
    return { ad: 'Mali Tablolar', sayfalar: [bilancoSayfasi(r), gelirSayfasi(r), ...(r.oran ? r.oran.tablolar : []), { ad: 'Özet', sutunlar: [{ ad: 'Gösterge', tur: 'metin' }, { ad: 'Değer', tur: 'metin' }], satirlar: ozet }] };
  }
  // Panoya kopyalanan kısa özet
  function metin(r) {
    const s = r.sonuc; const l = [`Mali tablo özeti — ${r.ad}`, `Aktif toplamı: ${para(r.aktifToplam)} TL · Yabancı kaynaklar: ${para(s.yabanci)} TL · Öz kaynaklar: ${para(s.ozKaynak)} TL`,
      `Net satışlar: ${para(s.netSatis)} TL · Brüt satış kârı: ${para(s.brutKar)} TL · Faaliyet kârı: ${para(s.faaliyetKari)} TL · Dönem kârı / zararı: ${para(s.donemKari)} TL · Dönem net kârı / zararı: ${para(s.netKar)} TL`];
    const o = oranOzeti(r); if (o.length) l.push(o.map(([ad, v]) => `${ad}: ${v}`).join(' · ')); else if (r.oranHata) l.push(`Oranlar hesaplanamadı: ${r.oranHata}`);
    l.push(denk(r) ? 'Denklik: Aktif = Pasif.' : `Denklik: Aktif − Pasif farkı ${para(r.fark)} TL. ${r.nedenler.map((n) => `${n.ad}: ${para(n.tutar)} TL`).join('; ')}`); return l.join('\r\n');
  }
  return { AKTIF, PASIF, TERS_EN_COK, kur, denk, oranOzeti, excelBelge, bilancoSayfasi, gelirSayfasi, metin };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.MALITABLO && window.BEYANNAME && document.getElementById('beyanPanel')) (() => {
  const T = window.MALITABLO; const M = window.MODUL; const B = window.BEYANNAME; const DEN = window.DENETIM; const { el, dugme } = M; const para = window.FISORTAK.para; let kok = null; let veri = null;
  // Dosya → Beyanname motorunun okuyucusu (aynı başlık tanıma, aynı güvenlik sınırları)
  async function dosyaOku(f) {
    if (f.size > 15 * 1024 * 1024) throw new Error('Dosya 15 MB sınırını aşıyor.'); const u = new Uint8Array(await f.arrayBuffer()); if (/\.(csv|txt|tsv)$/i.test(f.name)) return B.oku(B.metinOku(DEN.metinCoz(u)), f.name);
    const ss = await bridge.invoke('xlsx-read', u); const uy = ss.map((s) => ({ s, h: B.sutunBul(s.satirlar) })).filter((x) => x.h).sort((p, q) => q.h.p - p.h.p || q.s.satirlar.length - p.s.satirlar.length)[0];
    if (!uy) throw new Error('Hiçbir sayfada "Hesap Kodu, Borç, Alacak" başlıkları bulunamadı.'); if (uy.s.kesik) throw new Error('Sayfa 60.000 satırı aşıyor; dosyayı böl ya da .csv ver.'); return B.oku(uy.s.satirlar, f.name);
  }
  const tarafTablosu = (ad, l, toplamAdi, toplam) => M.tabloCiz({ ad, sutunlar: [{ ad: 'Kod', tur: 'metin' }, { ad: 'Kalem', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }], satirlar: [...l.flatMap((s) => [[s.sinif, s.ad.toLocaleUpperCase('tr'), s.toplam], ...s.gruplar.map((g) => [g.kod, g.ad, g.tutar])]), ['', toplamAdi, toplam]] });
  function ciz() {
    if (!kok) return; kok.textContent = '';
    kok.append(el('div', 'hint', 'Mizandan özet bilanço, gelir tablosu ve temel oranlar (Tekdüzen Hesap Planı grupları). Tutarlar ana hesap net bakiyesidir; yeniden sınıflandırma ve vergi hesabı yapılmaz, fark varsa gizlenmez. Dosya bu cihazdan çıkmaz ve kaydedilmez.'));
    kok.append(M.dosyaAlani({ metin: 'Mali Tablo İçin Mizan Seç', ipucu: veri ? `Yüklü: ${veri.ad} (${veri.tur === 'muavin' ? `${veri.hareketler.length} hareket` : `${veri.hesaplar.length} hesap`})` : '.xlsx, .csv ya da .txt; mizan ya da muavin. Gelir tablosu için 690 kapanışından önceki mizanı ver.', kabul: '.xlsx,.csv,.txt,.tsv', is: async ([f]) => { veri = await dosyaOku(f); ciz(); return showToast(`${f.name} okundu.`, 'ok'); } }));
    if (!veri) { kok.append(el('div', 'bos', 'Henüz mizan yok. Muhasebe programından dönem mizanını Excel olarak al ve seç.')); return; }
    let r; try { r = T.kur(veri); } catch (e) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'alert'); u.append(el('b', '', 'Mali tablo çıkarılamadı'), el('div', '', M.hataMetni(e))); kok.append(u); return; }
    const s = r.sonuc; const iyi = T.denk(r);
    kok.append(M.ozet([['Aktif toplamı', r.aktifToplam, 'ms-net'], ['Yabancı kaynaklar', s.yabanci], ['Öz kaynaklar', s.ozKaynak, s.ozKaynak < 0 ? 'ms-kotu' : ''], ['Net satışlar', s.netSatis], ['Dönem kârı / zararı', s.donemKari, s.donemKari < 0 ? 'ms-kotu' : 'ms-iyi'], ['Denklik', iyi ? 'Aktif = Pasif' : `Fark ${para(r.fark)}`, iyi ? 'ms-iyi' : 'ms-kotu']]));
    if (!iyi) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'alert'); u.append(el('b', '', `Aktif − Pasif farkı: ${para(r.fark)} TL`)); r.nedenler.forEach((n) => u.append(el('div', '', `${n.ad}: ${para(n.tutar)} TL`))); u.append(el('div', 'hint', 'Fark tabloya yedirilmedi; nedeni giderip mizanı yeniden yükle.')); kok.append(u); }
    if (r.uyari.length || r.ters.length) { const u = el('div', 'ms-uyarilar'); r.uyari.forEach((x) => u.append(el('div', 'ms-ihlal', x))); r.ters.forEach((t) => u.append(el('div', 'ms-ihlal', `Ters bakiye: ${t.kod} ${t.ad} — ${para(t.tutar)} TL ${t.yon} bakiyesi`))); kok.append(u); }
    kok.append(tarafTablosu('Bilanço — Aktif', r.aktif, 'AKTİF TOPLAMI', r.aktifToplam), tarafTablosu('Bilanço — Pasif', r.pasif, 'PASİF TOPLAMI', r.pasifToplam), M.tabloCiz({ ...T.gelirSayfasi(r), ad: 'Gelir Tablosu' }));
    if (r.oran) { const o = r.oran.tablolar.find((x) => x.ad === 'Oranlar'); kok.append(M.tabloCiz({ ...o, ad: 'Oranlar (dönem sonu bakiyeleriyle)' }), el('div', 'hint', `${r.oran.notlar.join(' ')} Gün ve devir hızı oranları 12 aylık mizan varsayar; ara dönem mizanında yıllıklandırmadan yorumlama.`)); } else kok.append(el('div', 'hint', `Oranlar hesaplanamadı: ${r.oranHata}`));
    const d = el('div', 'row'); d.append(dugme('Mali Tablolar (.xlsx)', 'teal', (e) => M.indir('xlsx-write', T.excelBelge(T.kur(veri)), e.currentTarget)), dugme('Mali Tablo Özetini Kopyala', '', () => M.kopyala(T.metin(T.kur(veri)), 'Mali tablo özeti panoya kopyalandı.')), dugme('Mali Tablo Mizanını Kapat', '', () => { veri = null; ciz(); return true; })); kok.append(d);
  }
  M.altSekme('beyan', 'malitablo', 'Mali Tablolar', (k) => { kok = k; ciz(); }, ciz);
})();
