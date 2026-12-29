/* ============================================================
 * Copilot PRO — Mizan karşılaştırma: dönemler arası değişim analizi (Beyan → Mizan Farkı; sesle: "mizan farkını aç")
 * TAMAMEN YEREL: iki mizan bu cihazdan çıkmaz ve kaydedilmez; ağ ve yapay zekâ yok.
 *  • İki dosya (önceki dönem, cari dönem) Beyanname motorunun KENDİ okuyucusundan geçer (beyanname_motoru.js oku): mizan ya da muavin; ikinci bir
 *    ayrıştırıcı yoktur. Karşılaştırma ana hesap (ilk 3 hane) ya da dosyadaki en alt hesap düzeyinde yapılır
 *  • Her hesapta: önceki ve cari net bakiye (borç − alacak), fark (TL) ve değişim (%). Önceki bakiye sıfırsa yüzde yazılmaz (uydurulmaz)
 *  • İşaretler: yeni hesap · kapanan hesap · yön değiştiren bakiye (borç bakiyesi ↔ alacak bakiyesi) · eşiği aşan değişim.
 *    Eşik: |fark| ≥ TL eşiği VE (|%| ≥ yüzde eşiği ya da önceki bakiye sıfır). İkisi de 0 ise değişen her hesap listelenir
 *  • Hesap sınıfı özeti (TDHP 1–9) ve denetim kilidi: hesap farklarının toplamı = sınıf farklarının toplamı = cari net toplam − önceki net toplam (kuruş)
 *  • Neden üretmez: tablo sayıları ve işaretleri verir; "Açıklama" sütunu Excel'de boş gelir, nedenini kullanıcı yazar
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.MIZANFARK = api;
}(typeof self !== 'undefined' ? self : this, function (O) {
  'use strict';
  const { kr, tl, para } = O; const EN_COK_TL = 1e11;
  const SINIF = Object.freeze({ 1: 'Dönen Varlıklar', 2: 'Duran Varlıklar', 3: 'Kısa Vadeli Yabancı Kaynaklar', 4: 'Uzun Vadeli Yabancı Kaynaklar', 5: 'Öz Kaynaklar', 6: 'Gelir Tablosu Hesapları', 7: 'Maliyet Hesapları', 8: 'Serbest Hesaplar', 9: 'Nazım Hesaplar' });
  const DUZEY = Object.freeze({ ana: 'Ana hesap (ilk 3 hane)', alt: 'Alt hesap (dosyadaki en alt düzey)' });
  const ISARET = Object.freeze({ yeni: 'Yeni hesap', kapanan: 'Kapanan hesap', yon: 'Yön değiştirdi', onemli: 'Eşiği aştı' });
  const SUZGEC = Object.freeze({ '': 'Değişenler', onemli: 'Eşiği aşan', yeni: 'Yeni', kapanan: 'Kapanan', yon: 'Yön değiştiren' });
  // oku() sonucu (mizan: hesaplar · muavin: hareketler) → Map(kod → { kod, ad, bak: kuruş })
  function topla(veri, duzey) {
    const m = new Map(); const ana = duzey !== 'alt'; const ekle = (kod, ad, bak) => { const k = ana ? String(kod).slice(0, 3) : String(kod); if (!/^\d{3}/.test(k)) return; const e = m.get(k) || { kod: k, ad: '', bak: 0 }; e.bak += bak; if (!e.ad && !ana && ad) e.ad = String(ad).trim().slice(0, 80); m.set(k, e); };
    if (veri && veri.tur === 'muavin') (veri.hareketler || []).forEach((x) => ekle(x.kod, x.ad, kr(x.b) - kr(x.a))); else if (veri && Array.isArray(veri.hesaplar)) veri.hesaplar.forEach((x) => ekle(x.kod, x.ad, kr(x.bak)));
    if (!m.size) throw new Error(`${(veri && veri.ad) || 'Dosya'}: karşılaştırılacak hesap bulunamadı.`);
    m.forEach((e) => { if (!e.ad || ana) e.ad = O.hesapAdi(e.kod) || e.ad || ''; }); return m;
  }
  const sayiOku = (x, ust) => { const v = typeof x === 'number' ? x : Number(String(x === null || x === undefined ? '' : x).trim().replace(/\./g, '').replace(',', '.')); return Number.isFinite(v) && v >= 0 && v <= ust ? v : null; };

  /* once, simdi: beyanname_motoru.js oku() sonuçları → { satirlar, siniflar, ozet, uyari } (tutarlar TL)
   * satır: { kod, ad, sinif, once, simdi, fark, yuzde (oran; önceki 0 ise null), isaret: [yeni | kapanan | yon | onemli] }, |fark| büyükten küçüğe */
  function karsilastir(once, simdi, { duzey = 'ana', esikTl = 0, esikYuzde = 0 } = {}) {
    if (!Object.hasOwn(DUZEY, duzey)) throw new Error('Karşılaştırma düzeyi geçersiz.'); const eT = sayiOku(esikTl, EN_COK_TL); const eY = sayiOku(esikYuzde, 100000); if (eT === null) throw new Error('TL eşiği sıfır ya da pozitif bir tutar olmalı.'); if (eY === null) throw new Error('Yüzde eşiği sıfır ya da pozitif bir sayı olmalı.');
    const A = topla(once, duzey); const B = topla(simdi, duzey); const kodlar = [...new Set([...A.keys(), ...B.keys()])].sort(); const esik = kr(eT); const satirlar = []; const sm = new Map(); let topA = 0; let topB = 0;
    kodlar.forEach((kod) => {
      const a = A.get(kod); const b = B.get(kod); const x = a ? a.bak : 0; const y = b ? b.bak : 0; const fark = y - x; topA += x; topB += y; const sinif = kod[0];
      const s = sm.get(sinif) || { sinif, ad: SINIF[sinif] || 'Diğer', once: 0, simdi: 0, hesap: 0 }; s.once += x; s.simdi += y; s.hesap++; sm.set(sinif, s);
      const yuzde = x !== 0 ? fark / Math.abs(x) : null; const isaret = [];
      if (!a && y !== 0) isaret.push('yeni'); if (a && x !== 0 && y === 0) isaret.push('kapanan'); if (x !== 0 && y !== 0 && Math.sign(x) !== Math.sign(y)) isaret.push('yon');
      if (fark !== 0 && Math.abs(fark) >= esik && (yuzde === null || Math.abs(yuzde) * 100 >= eY)) isaret.push('onemli');
      satirlar.push({ kod, ad: (b && b.ad) || (a && a.ad) || '', sinif, once: tl(x), simdi: tl(y), fark: tl(fark), yuzde, isaret });
    });
    const siniflar = [...sm.values()].sort((p, q) => (p.sinif < q.sinif ? -1 : 1)).map((s) => ({ sinif: s.sinif, ad: s.ad, hesap: s.hesap, once: tl(s.once), simdi: tl(s.simdi), fark: tl(s.simdi - s.once), yuzde: s.once !== 0 ? (s.simdi - s.once) / Math.abs(s.once) : null }));
    // Denetim kilidi (kuruş)
    const farkTop = satirlar.reduce((t, r) => t + kr(r.fark), 0); const sinifTop = siniflar.reduce((t, s) => t + kr(s.fark), 0); if (farkTop !== topB - topA || sinifTop !== farkTop) throw new Error('Karşılaştırma denetimi tutmadı; sonuç gösterilmedi.');
    satirlar.sort((p, q) => Math.abs(kr(q.fark)) - Math.abs(kr(p.fark)) || (p.kod < q.kod ? -1 : 1));
    const say = (k) => satirlar.filter((r) => r.isaret.includes(k)).length; const uyari = [...new Set([...(once.uyari || []).map((u) => `Önceki dönem: ${u}`), ...(simdi.uyari || []).map((u) => `Cari dönem: ${u}`)])].slice(0, 8);
    if (topA !== 0) uyari.push(`Önceki dönem mizanının net toplamı sıfır değil (${para(tl(topA))} TL): borç ve alacak eşit değil ya da eksik hesap var.`); if (topB !== 0) uyari.push(`Cari dönem mizanının net toplamı sıfır değil (${para(tl(topB))} TL): borç ve alacak eşit değil ya da eksik hesap var.`);
    return { duzey, esikTl: eT, esikYuzde: eY, onceAd: once.ad || 'Önceki dönem', simdiAd: simdi.ad || 'Cari dönem', satirlar, siniflar, uyari,
      ozet: { hesap: satirlar.length, degisen: satirlar.filter((r) => kr(r.fark) !== 0).length, onemli: say('onemli'), yeni: say('yeni'), kapanan: say('kapanan'), yon: say('yon'), onceNet: tl(topA), simdiNet: tl(topB) } };
  }
  const suz = (r, s) => r.satirlar.filter((x) => (s ? x.isaret.includes(s) : kr(x.fark) !== 0));
  const isaretMetni = (x) => x.isaret.map((k) => ISARET[k]).join(', ');
  const yuzdeMetni = (y) => (y === null ? '—' : `${y < 0 ? '−' : ''}%${(Math.round(Math.abs(y) * 1000) / 10).toLocaleString('tr-TR')}`);
  function excelBelge(r) {
    const kol = (ad, tur = 'tl') => ({ ad, tur });
    return { ad: `Mizan Farkı ${r.duzey === 'ana' ? 'Ana Hesap' : 'Alt Hesap'}`, sayfalar: [
      { ad: 'Hesap Farkları', sutunlar: [kol('Hesap kodu', 'metin'), kol('Hesap adı', 'metin'), kol('Önceki dönem'), kol('Cari dönem'), kol('Fark'), kol('Değişim', 'yuzde'), kol('İşaret', 'metin'), kol('Açıklama', 'metin')],
        satirlar: r.satirlar.map((x, i) => { const s = i + 2; return [x.kod, x.ad, x.once, x.simdi, { v: x.fark, f: `D${s}-C${s}` }, x.yuzde === null ? null : { v: x.yuzde, f: `IF(C${s}=0,"",(D${s}-C${s})/ABS(C${s}))` }, isaretMetni(x), '']; }), toplam: [2, 3, 4] },
      { ad: 'Sınıf Özeti', sutunlar: [kol('Sınıf', 'metin'), kol('Ad', 'metin'), kol('Hesap sayısı', 'tam'), kol('Önceki dönem'), kol('Cari dönem'), kol('Fark'), kol('Değişim', 'yuzde')], satirlar: r.siniflar.map((x, i) => { const s = i + 2; return [x.sinif, x.ad, x.hesap, x.once, x.simdi, { v: x.fark, f: `E${s}-D${s}` }, x.yuzde]; }), toplam: [2, 3, 4, 5] },
      { ad: 'Özet', sutunlar: [kol('Gösterge', 'metin'), kol('Değer', 'metin')], satirlar: [['Önceki dönem dosyası', r.onceAd], ['Cari dönem dosyası', r.simdiAd], ['Düzey', DUZEY[r.duzey]], ['Tutarlar', 'Net bakiye (borç − alacak); eksi tutar alacak bakiyesidir'], ['Eşik', `${para(r.esikTl)} TL ve %${r.esikYuzde.toLocaleString('tr-TR')}`], ['Karşılaştırılan hesap', String(r.ozet.hesap)], ['Değişen hesap', String(r.ozet.degisen)], ['Eşiği aşan', String(r.ozet.onemli)], ['Yeni hesap', String(r.ozet.yeni)], ['Kapanan hesap', String(r.ozet.kapanan)], ['Yön değiştiren', String(r.ozet.yon)], ...r.uyari.map((u) => ['Uyarı', u])] }] };
  }
  // Panoya kopyalanan özet: en büyük 8 değişim (eşiği aşan varsa onlar)
  function metin(r) {
    const l = (r.ozet.onemli ? suz(r, 'onemli') : suz(r, '')).slice(0, 8); const s = [`Mizan farkı (${DUZEY[r.duzey]}): ${r.ozet.degisen} hesap değişti, ${r.ozet.onemli} hesap eşiği aştı, ${r.ozet.yeni} yeni, ${r.ozet.kapanan} kapanan, ${r.ozet.yon} yön değiştiren.`];
    l.forEach((x) => s.push(`${x.kod} ${x.ad}: ${para(x.once)} → ${para(x.simdi)} TL (fark ${para(x.fark)} TL${x.yuzde === null ? '' : `, ${yuzdeMetni(x.yuzde)}`})${x.isaret.filter((k) => k !== 'onemli').length ? ` [${x.isaret.filter((k) => k !== 'onemli').map((k) => ISARET[k]).join(', ')}]` : ''}`)); return s.join('\r\n');
  }
  return { SINIF, DUZEY, ISARET, SUZGEC, topla, karsilastir, suz, isaretMetni, yuzdeMetni, excelBelge, metin };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.MIZANFARK && window.BEYANNAME && document.getElementById('beyanPanel')) (() => {
  const F = window.MIZANFARK; const M = window.MODUL; const B = window.BEYANNAME; const DEN = window.DENETIM; const { el, dugme } = M; const O = window.FISORTAK; const para = O.para; let kok = null; let once = null; let simdi = null; let suzgec = '';
  const ayar = () => { const a = store.get('mizanFarkAyar', null); const o = a && typeof a === 'object' ? a : {}; return { duzey: Object.hasOwn(F.DUZEY, o.duzey) ? o.duzey : 'ana', esikTl: typeof o.esikTl === 'number' && o.esikTl >= 0 ? o.esikTl : 10000, esikYuzde: typeof o.esikYuzde === 'number' && o.esikYuzde >= 0 ? o.esikYuzde : 10 }; };
  const ayarYaz = (ek) => store.set('mizanFarkAyar', { ...ayar(), ...ek });
  // Dosya → Beyanname motorunun okuyucusu (aynı başlık tanıma, aynı güvenlik sınırları)
  async function dosyaOku(f) {
    if (f.size > 15 * 1024 * 1024) throw new Error('Dosya 15 MB sınırını aşıyor.'); const u = new Uint8Array(await f.arrayBuffer()); if (/\.(csv|txt|tsv)$/i.test(f.name)) return B.oku(B.metinOku(DEN.metinCoz(u)), f.name);
    const ss = await bridge.invoke('xlsx-read', u); const uy = ss.map((s) => ({ s, h: B.sutunBul(s.satirlar) })).filter((x) => x.h).sort((p, q) => q.h.p - p.h.p || q.s.satirlar.length - p.s.satirlar.length)[0];
    if (!uy) throw new Error('Hiçbir sayfada "Hesap Kodu, Borç, Alacak" başlıkları bulunamadı.'); if (uy.s.kesik) throw new Error('Sayfa 60.000 satırı aşıyor; dosyayı böl ya da .csv ver.'); return B.oku(uy.s.satirlar, f.name);
  }
  const hesap = () => { const a = ayar(); return F.karsilastir(once, simdi, a); };
  const sayiAl = (v, ust) => { const n = window.FINANS.sayi(String(v).trim() === '' ? '0' : String(v)); return Number.isFinite(n) && n >= 0 && n <= ust ? n : null; };
  function ciz() {
    if (!kok) return; kok.textContent = ''; const a = ayar();
    kok.append(el('div', 'hint', 'İki dönemin mizanını hesap hesap karşılaştırır: fark, değişim yüzdesi, yeni ve kapanan hesaplar, yön değiştiren bakiyeler. Tutarlar net bakiyedir (borç − alacak): eksi tutar alacak bakiyesidir. Dosyalar bu cihazdan çıkmaz ve kaydedilmez. Tablo neden yazmaz; açıklamayı sen eklersin.'));
    const d = el('div', 'cm-dosya');
    const alan = (baslik, kimlik, mevcut, koy) => { const w = M.dosyaAlani({ metin: baslik, kimlik, ipucu: mevcut ? `Yüklü: ${mevcut.ad} (${mevcut.tur === 'muavin' ? `${mevcut.hareketler.length} hareket` : `${mevcut.hesaplar.length} hesap`})` : '.xlsx, .csv ya da .txt; mizan ya da muavin.', kabul: '.xlsx,.csv,.txt,.tsv', is: async ([f]) => { koy(await dosyaOku(f)); ciz(); return showToast(`${f.name} okundu.`, 'ok'); } }); return w; };
    d.append(alan('Önceki Dönem Mizanını Seç', 'mizanOncekiDosya', once, (v) => { once = v; }), alan('Cari Dönem Mizanını Seç', 'mizanCariDosya', simdi, (v) => { simdi = v; })); kok.append(d);
    const f = el('div', 'st-form'); M.sec(f, 'Düzey', Object.entries(F.DUZEY), a.duzey, (v) => { ayarYaz({ duzey: v }); M.tazele(kok, ciz); });
    M.girdi(f, 'TL eşiği', para(a.esikTl).replace(/,00$/, ''), { sayi: true, not: 'Farkın mutlak değeri en az bu kadar olmalı.', degisti: (v) => { const n = sayiAl(v, 1e11); if (n === null) showToast('TL eşiği sıfır ya da pozitif bir tutar olmalı.', 'err'); else ayarYaz({ esikTl: n }); M.tazele(kok, ciz); } });
    M.girdi(f, 'Yüzde eşiği', String(a.esikYuzde).replace('.', ','), { sayi: true, not: 'Değişim en az bu yüzde olmalı (önceki bakiye sıfırsa aranmaz).', degisti: (v) => { const n = sayiAl(v, 100000); if (n === null) showToast('Yüzde eşiği sıfır ya da pozitif bir sayı olmalı.', 'err'); else ayarYaz({ esikYuzde: n }); M.tazele(kok, ciz); } }); kok.append(f);
    if (!once || !simdi) { kok.append(el('div', 'bos', once || simdi ? 'Karşılaştırma için öbür dönemin mizanını da seç.' : 'İki dönemin mizanını seç: önce eski dönem, sonra yeni dönem. Aynı hesap planından alınmış olmaları yeterli.')); return; }
    let r; try { r = hesap(); } catch (e) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'alert'); u.append(el('b', '', 'Karşılaştırma yapılamadı'), el('div', '', M.hataMetni(e))); kok.append(u); return; }
    const o = r.ozet; kok.append(M.ozet([['Karşılaştırılan hesap', String(o.hesap)], ['Değişen', String(o.degisen)], ['Eşiği aşan', String(o.onemli), o.onemli ? 'ms-uyar' : 'ms-iyi'], ['Yeni hesap', String(o.yeni)], ['Kapanan hesap', String(o.kapanan)], ['Yön değiştiren', String(o.yon), o.yon ? 'ms-kotu' : '']]));
    if (r.uyari.length) { const u = el('div', 'ms-uyarilar'); r.uyari.forEach((x) => u.append(el('div', 'ms-ihlal', x))); kok.append(u); }
    const b = F.excelBelge(r); kok.append(M.tabloCiz({ ...b.sayfalar[1], ad: 'Hesap sınıfı özeti' }));
    const c = el('div', 'by-cip'); Object.entries(F.SUZGEC).forEach(([k, ad]) => { const etiket = `${ad} ${F.suz(r, k).length}`; const t = el('button', '', etiket); t.type = 'button'; t.setAttribute('aria-pressed', String(k === suzgec)); t.addEventListener('click', () => { suzgec = k; ciz(); }); c.append(t); }); kok.append(c);
    const l = F.suz(r, suzgec); if (!l.length) kok.append(el('div', 'bos', suzgec ? 'Bu süzgece uyan hesap yok.' : 'İki dönem arasında değişen hesap yok.'));
    else kok.append(M.tabloCiz({ ad: `${F.SUZGEC[suzgec]}: farkı en büyük olandan`, sutunlar: b.sayfalar[0].sutunlar.slice(0, 7), satirlar: l.map((x) => [x.kod, x.ad, x.once, x.simdi, x.fark, x.yuzde, F.isaretMetni(x)]) }));
    const s = el('div', 'row'); s.append(dugme('Mizan Farkı (.xlsx)', 'teal', (e) => M.indir('xlsx-write', F.excelBelge(hesap()), e.currentTarget)), dugme('Değişim Özetini Kopyala', '', () => M.kopyala(F.metin(hesap()), 'Değişim özeti panoya kopyalandı.')), dugme('Mizanları Kapat', '', () => { once = null; simdi = null; suzgec = ''; ciz(); return true; })); kok.append(s);
  }
  M.altSekme('beyan', 'mizanfark', 'Mizan Farkı', (k) => { kok = k; ciz(); }, ciz);
})();
