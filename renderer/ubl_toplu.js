/* ============================================================
 * Copilot PRO — e-Fatura / e-Arşiv XML toplu okuyucu (Masraf → e-Fatura XML)
 * Okuma ubl.js, doğrulama ve fiş fatura.js'tedir; mükerrer kilidi, belge kaydı ve fiş kartı fatura_akis.js'tedir. Burada toplu özet, birleşik fiş ve aktarım vardır.
 * Bir belgenin fişi kilitliyse (tür belli değil, tutar tutmuyor) o belge birleşik fişe girmez ve nedeni listede yazar.
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.UBLTOPLU = api;
}(typeof self !== 'undefined' ? self : this, function (O) {
  'use strict';
  const { kr, tl } = O; const top = (l, f) => tl(l.reduce((t, x) => t + kr(f(x) || 0), 0));
  // Belgenin yazdığı değerler: oran bazında matrah ve KDV, tevkifat, iskonto
  function satir(u) { return { no: u.no, tarih: u.tarih, satici: u.satici, alici: u.alici, pb: u.pb, kdvler: u.kdv.map((x) => ({ oran: x.o, matrah: x.m, kdv: x.t })), matrah: top(u.kdv, (x) => x.m), kdv: u.kdvT, tevkifat: top(u.tevkifat, (x) => x.t), iskonto: u.toplam.iskonto || top(u.satirlar, (x) => x.iskonto), dahil: u.toplam.dahil, odenecek: u.toplam.odenecek }; }
  function ozet(l) { // yalnız TL belgeler toplanır; dövizli belge sayısı ayrıca söylenir
    const s = l.map((x) => satir(x.u)); const t = s.filter((x) => x.pb === 'TRY'); const m = new Map(); t.forEach((x) => x.kdvler.forEach((k) => { const y = m.get(k.oran) || { oran: k.oran, matrah: 0, kdv: 0 }; y.matrah += kr(k.matrah || 0); y.kdv += kr(k.kdv || 0); m.set(k.oran, y); }));
    return { belge: l.length, hazir: l.filter((x) => x.s && x.s.tamam).length, dovizli: s.length - t.length, matrah: top(t, (x) => x.matrah), kdv: top(t, (x) => x.kdv), tevkifat: top(t, (x) => x.tevkifat), iskonto: top(t, (x) => x.iskonto), odenecek: top(t, (x) => (x.odenecek === null ? x.dahil : x.odenecek)), oranlar: [...m.values()].map((y) => ({ oran: y.oran, matrah: tl(y.matrah), kdv: tl(y.kdv) })).sort((a, b) => (b.oran || 0) - (a.oran || 0)) };
  }
  // Her belge kendi fişinde kalır; hepsi tek yevmiyede birleşir ve kilitten geçer
  function topluFis(l) {
    const h = l.filter((x) => x.s && x.s.tamam); if (!h.length) throw new Error('Fişi hazır belge yok; türü belli olmayan belgelerin türünü seç.');
    return O.dogrula(h.flatMap((x, i) => x.s.satirlar.map((y) => ({ fis: `${i + 1}${y.fis === '1' ? '' : `-${y.fis}`}`, tarih: (x.s.fisTarih && x.s.fisTarih[y.fis]) || x.u.tarih, belgeNo: x.u.no, kod: y.kod, ad: y.ad, borc: y.borc, alacak: y.alacak, not: [x.u.no, (x.s.yon === 'satis' ? x.u.alici.ad : x.u.satici.ad), y.not].filter(Boolean).join(' · ').slice(0, 200) }))));
  }
  const S = (ad, tur = 'metin') => ({ ad, tur });
  const vergiSayfasi = (l) => ({ ad: 'KDV Dökümü', sutunlar: [S('Fatura No'), S('Tarih', 'tarih'), S('Satıcı'), S('Satıcı VKN'), S('Alıcı'), S('Alıcı VKN'), S('Para Birimi'), S('KDV Oranı (%)', 'tam'), S('Matrah', 'sayi'), S('KDV', 'sayi')], satirlar: l.map((x) => satir(x.u)).flatMap((x) => x.kdvler.map((k) => [x.no, x.tarih, x.satici.ad, x.satici.vkn, x.alici.ad, x.alici.vkn, x.pb, k.oran, k.matrah, k.kdv])), toplam: [8, 9] });
  return { satir, ozet, topluFis, vergiSayfasi };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.XML_FATURA && document.getElementById('masrafPanel')) (() => {
  const B = window.UBLTOPLU; const X = window.XML_FATURA; const M = window.MODUL; const { el, dugme } = M; let ic = null;
  function kur(kok) { kok.append(M.dosyaAlani({ metin: 'Toplu XML Seç', kimlik: 'topluXmlDosya', ipucu: 'e-Fatura, e-Arşiv ya da e-SMM .xml dosyalarını seç veya buraya sürükle. Dosyalar bu cihazda okunur; yapay zekâya gönderilmez.', kabul: '.xml,text/xml,application/xml', coklu: true, is: async (l) => { const y = l.filter((f) => /\.xml$/i.test(f.name)); if (!y.length) return showToast('Yalnız .xml dosyası okunur.', 'err'); return X.yukle(y); } })); ic = el('div', 'alt-ic'); kok.append(ic); ciz(); }
  function ciz() {
    if (!ic) return; ic.textContent = ''; const l = X.liste(); const red = X.olaylar(); if (!l.length && !red.length) { ic.append(el('div', 'bos', 'Henüz XML yok.')); return; } const o = B.ozet(l); const k = el('div', 'st-kart'); k.append(el('div', 'st-alt', `${o.belge} belge, ${o.hazir} fiş hazır`), M.ozet([['Matrah', o.matrah], ['KDV', o.kdv], ['Tevkifat', o.tevkifat], ['İskonto', o.iskonto], ['Ödenecek', o.odenecek]]));
    if (o.oranlar.length > 1) k.append(el('div', 'hint', o.oranlar.map((x) => `%${x.oran === null ? '?' : x.oran}: matrah ${M.goster(x.matrah, 'tl')}, KDV ${M.goster(x.kdv, 'tl')}`).join(' · '))); if (o.dovizli) k.append(el('div', 'hint', `${o.dovizli} dövizli belge bu toplamlara girmedi; fişi belgenin kuruyla kurulur.`)); red.slice(-5).forEach((x) => M.rozet(k, false, `${x.dosya}: ${x.mukerrer ? `mükerrer (${x.neden})` : x.hata}`)); ic.append(k);
    let fis = null; try { fis = B.topluFis(l); } catch (e) { ic.append(el('div', 'hint', e.message)); }
    const g = el('div', 'tk-liste'); l.slice(0, 100).forEach((x) => {
      const u = B.satir(x.u); const c = el('article', `tk-kalem${x.s.tamam ? '' : ' tk-bekle'}`); const us = el('div', 'tk-ust'); us.append(el('b', '', u.no || x.dosya), el('b', 'tk-kalan', `${M.goster(u.odenecek === null ? u.dahil : u.odenecek, 'tl')} ${u.pb === 'TRY' ? 'TL' : u.pb}`)); c.append(us, el('div', '', `${u.satici.ad || '-'} (${u.satici.vkn || 'VKN yok'}) → ${u.alici.ad || '-'} (${u.alici.vkn || 'VKN yok'})`), el('div', 'hint', [window.FISORTAK.gunTr(u.tarih), ...u.kdvler.map((z) => `%${z.oran === null ? '?' : z.oran} matrah ${M.goster(z.matrah, 'tl')} KDV ${M.goster(z.kdv, 'tl')}`), u.tevkifat ? `tevkifat ${M.goster(u.tevkifat, 'tl')}` : '', u.iskonto ? `iskonto ${M.goster(u.iskonto, 'tl')}` : ''].filter(Boolean).join(' · ')));
      const r = el('div', 'row'); const s = el('select', 'esnek'); s.setAttribute('aria-label', 'Kayıt türü'); if (!x.s.tur) { const b = el('option', '', 'Kayıt türünü seç...'); b.value = ''; s.append(b); } X.turler(s, x.s.tur); s.addEventListener('change', () => { if (s.value) X.turAta(x.id, s.value); }); r.append(s, dugme('Fişi Gör', 'mini', () => { M.ac('studyo', 'ana') || $('studyoBtn').click(); X.ac(x.id); return true; }), dugme('Çıkar', 'mini', () => { X.cikar(x.id); return true; })); c.append(r); if (!x.s.tamam) c.append(el('div', 'mv-uyari', x.s.hatalar.slice(0, 2).map((h) => h.mesaj).join(' ') || 'Kayıt türünü seç.')); g.append(c);
    }); ic.append(g); if (l.length > 100) ic.append(el('div', 'hint', `İlk 100 belge gösteriliyor; dosyada ${l.length} belgenin tamamı var.`));
    if (!fis) return; const f = el('div', 'st-kart'); f.append(M.fisTablo(`Birleşik yevmiye: ${o.hazir} belge`, fis.satirlar)); M.rozet(f, true, `Toplam Borç = Toplam Alacak: ${M.goster(fis.borc, 'tl')} TL`);
    f.append(dugme('Toplu Yevmiye (.xlsx)', 'primary', (e) => M.indir('xlsx-write', { ad: 'e-Fatura Toplu Yevmiye', sayfalar: [...window.UBL.topluSayfalar(X.liste().map((x) => ({ dosya: x.dosya, u: x.u, s: x.s, durum: x.s.tamam ? 'Fiş hazır' : x.s.hatalar.map((y) => y.mesaj).join(' ') })), window.XLSXYAZ), B.vergiSayfasi(X.liste())] }, e.currentTarget)), M.erpSatiri(() => ({ satirlar: B.topluFis(X.liste()).satirlar, ad: 'e-Fatura' }))); ic.append(f);
  }
  M.altSekme('masraf', 'xml', 'e-Fatura XML', kur, ciz); window.BELGELER.dinle(ciz);
})();
