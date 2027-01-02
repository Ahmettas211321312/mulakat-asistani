/* ============================================================
 * Copilot PRO — Cari ve ekstre mutabakatı (Beyan → Ekstre Mutabakatı)
 * Bizim muavin/ekstre ile karşı tarafın ekstresini belge no, tutar ve tarihle eşleştirir. Dosyalar bu cihazdan çıkmaz, kaydedilmez.
 * Karşı tarafın defteri bizimkinin aynasıdır: bizim borcumuz onun alacağıdır. Dosya bizim yönümüzle yazılmışsa kendiliğinden anlaşılır.
 * Denetim: iki net bakiye arasındaki fark, listelenen farkların toplamına kuruşu kuruşuna eşit olmak zorundadır.
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./denetim.js') : root.DENETIM, d ? require('./finans.js') : root.FINANS, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.CARIMUT = api;
}(typeof self !== 'undefined' ? self : this, function (DEN, FIN, O) {
  'use strict';
  const { kr, tl, fold, para, gunTr } = O; const bos = (v) => v === null || v === undefined || String(v).trim() === ''; const EN_COK = 20000;
  const KUR = /kur farki|kur degerleme|\b(?:usd|eur|euro|gbp|chf|dolar|sterlin)\b|[$€£]/; const DEVIR = /\bdevir\b|devreden|acilis (?:bakiye|fis|kayd)|onceki donem bakiye/;
  const belgeSade = (s) => { const x = fold(s).toUpperCase().replace(/[^A-Z0-9]/g, ''); const m = /^([A-Z]*)(\d+)$/.exec(x); return m ? m[1] + m[2].replace(/^0+(?=\d)/, '') : x; };
  const belgeKisa = (s) => { const m = /(\d{4,})$/.exec(belgeSade(s)); return m ? m[1].slice(-6).replace(/^0+(?=\d)/, '') : ''; }; // ABC2026000000123 ile "123": seri yazılmamış ekstre
  const acikBelge = (s) => { const m = /\b([A-ZÇĞİÖŞÜ0-9]{3}20\d{2}\d{9})\b/.exec(String(s || '').toLocaleUpperCase('tr-TR')); return m ? m[1] : ''; }; // belge sütunu boşsa açıklamadaki e-Fatura numarası

  // Ekstre tarihi: FINANS.tarih biçimleri (gg.aa.yyyy, g/a/yyyy, yyyy-aa-gg) ve kısa yazımlar "1.3.26", "01.03.26", "1/3/26", "1-3-2026".
  // İki haneli yıl 00-69 → 20xx, 70-99 → 19xx. Tireyle iki haneli yıl okunmaz ("26-03-01" yıl mı gün mü belli değildir). Takvimde olmayan gün (30.02) tarih sayılmaz
  function ekstreTarihi(s) {
    const t = String(s === null || s === undefined ? '' : s).trim(); const d = FIN.tarih(t); if (d) return d;
    const m = /^(\d{1,2})([./-])(\d{1,2})\2(\d{2}|\d{4})$/.exec(t); if (!m || (m[2] === '-' && m[4].length === 2)) return null;
    const g = Number(m[1]); const a = Number(m[3]); const y = m[4].length === 2 ? (Number(m[4]) < 70 ? 2000 : 1900) + Number(m[4]) : Number(m[4]); const x = new Date(Date.UTC(y, a - 1, g));
    return y >= 1900 && x.getUTCFullYear() === y && x.getUTCMonth() === a - 1 && x.getUTCDate() === g ? x : null;
  }
  // Satırlar → { hareketler, hesaplar, bakiyeler }. Toplam ve ara toplam satırları alınmaz
  function oku(satirlar, ad = '') {
    const l = (satirlar || []).filter((r) => Array.isArray(r) && r.some((x) => !bos(x))); const b = DEN.basliklar(l); if (!b) throw new Error(`${ad}: başlık satırı bulunamadı (Tarih, Belge No, Borç, Alacak ya da Tutar).`); const m = b.m; const ba = m.borc !== undefined && m.alacak !== undefined; if (!ba && m.tutar === undefined) throw new Error(`${ad}: Borç/Alacak ya da Tutar sütunu yok.`);
    const bas = l[b.i].map((x) => fold(x)); const pbS = bas.findIndex((x) => /^(?:doviz(?: cinsi| turu| kodu)?|para birimi|pb|kur cinsi)$/.test(x)); const dvS = bas.findIndex((x) => /doviz.*tutar|islem doviz|fx/.test(x)); if (l.length - b.i - 1 > EN_COK) throw new Error(`${ad}: en çok ${EN_COK.toLocaleString('tr-TR')} satır karşılaştırılır.`);
    const h = []; const uyari = []; let okunamayan = 0; const v = (r, k) => (m[k] === undefined ? null : r[m[k]]);
    l.slice(b.i + 1).forEach((r, i) => {
      if (r.some((x) => /^(?:genel |ara |yekun )?(?:toplam|yekun|nakli)/.test(fold(x)) && fold(x).length < 25)) return; const say = (k) => { const x = v(r, k); if (bos(x)) return 0; const n = FIN.sayi(x); if (Number.isNaN(n)) { okunamayan++; return 0; } return n; };
      let bo; let al; if (ba) { bo = say('borc'); al = say('alacak'); if (bo < 0) { al -= bo; bo = 0; } if (al < 0) { bo -= al; al = 0; } } else { const t = say('tutar'); bo = Math.max(0, t); al = Math.max(0, -t); }
      const net = kr(bo) - kr(al); if (!net) return; const td = v(r, 'tarih'); const tm = td instanceof Date || bos(td) ? '' : String(td).trim(); const d = td instanceof Date ? td : ekstreTarihi(tm.split(/[ T]/)[0]); const ac = String(v(r, 'aciklama') || '').trim(); const belge = String(v(r, 'fis') === null || v(r, 'fis') === undefined ? '' : v(r, 'fis')).trim(); const devir = DEVIR.test(fold(`${ac} ${belge}`));
      h.push({ no: i + 1, tarih: d && !Number.isNaN(d.getTime()) ? FIN.iso(d) : '', tarihMetin: d && !Number.isNaN(d.getTime()) ? '' : tm.slice(0, 40), belge, anahtar: devir ? 'DEVIR' : belgeSade(belge || acikBelge(ac)), kisa: devir ? '' : belgeKisa(belge || acikBelge(ac)), aciklama: ac, kod: String(v(r, 'kod') || '').trim(), net, bakiye: bos(v(r, 'bakiye')) ? null : FIN.sayi(v(r, 'bakiye')), kur: KUR.test(fold(ac)) || (pbS >= 0 && !bos(r[pbS]) && !/^(?:tl|try|trl|turk lirasi)$/.test(fold(r[pbS]).trim())), doviz: dvS >= 0 && !bos(r[dvS]) ? Math.abs(FIN.sayi(r[dvS])) || null : null, devir });
    });
    if (!h.length) throw new Error(`${ad}: tutarı olan satır bulunamadı.`); if (okunamayan) uyari.push(`${ad}: ${okunamayan} hücrede tutar okunamadı; o tutarlar karşılaştırmaya girmedi.`);
    const hesaplar = [...new Set(h.map((x) => x.kod).filter(Boolean))]; return { ad, hareketler: h, hesaplar, uyari, ba };
  }
  const gunFark = (a, b) => (a && b ? Math.abs((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000) : 999);

  function eslestir(A, B, { gun = 5 } = {}) { // A: bizim, B: aynalanmış karşı taraf (net aynı yönde)
    const eslesen = []; const fark = []; const a = new Set(A); const b = new Set(B); const topla = (l) => l.reduce((t, x) => t + x.net, 0);
    const kapat = (x, y, neden) => { x.forEach((z) => a.delete(z)); y.forEach((z) => b.delete(z)); const f = topla(x) - topla(y); if (!f) { eslesen.push({ biz: x, karsi: y, neden }); return; } const kur = [...x, ...y].some((z) => z.kur) || x.some((p) => p.doviz && y.some((q) => q.doviz && Math.abs(p.doviz - q.doviz) < 0.005)); fark.push({ biz: x, karsi: y, fark: f, tur: kur ? 'kur' : 'tutar', neden }); };
    const grup = (kume, k) => { const m = new Map(); kume.forEach((x) => { if (x[k]) { const l = m.get(x[k]) || []; l.push(x); m.set(x[k], l); } }); return m; };
    // 1) Aynı belge no, aynı tutar · 2) Aynı belge no: satırların toplamı (tutmuyorsa fark)
    { const gb = grup(b, 'anahtar'); [...a].filter((x) => x.anahtar && !x.devir).forEach((x) => { const y = (gb.get(x.anahtar) || []).find((z) => b.has(z) && z.net === x.net); if (y) kapat([x], [y], 'Belge no ve tutar'); }); }
    { const ga = grup(a, 'anahtar'); const gb = grup(b, 'anahtar'); ga.forEach((x, k) => { const y = gb.get(k); if (y) kapat(x, y, k === 'DEVIR' ? 'Devir bakiyesi' : 'Belge no'); }); }
    // 3) Seri yazılmamış belge no: yalnız tutar da aynıysa
    { const gb = grup(b, 'kisa'); [...a].filter((x) => x.kisa).forEach((x) => { const y = (gb.get(x.kisa) || []).filter((z) => b.has(z) && z.net === x.net); if (y.length === 1) kapat([x], y, 'Belge sıra no ve tutar'); }); }
    // 4) Tutar aynı, tarih yakın: en yakın tarih önce
    { const m = new Map(); b.forEach((y) => { const l = m.get(y.net) || []; l.push(y); m.set(y.net, l); }); const cift = []; a.forEach((x) => (m.get(x.net) || []).forEach((y) => { const g = gunFark(x.tarih, y.tarih); if (g <= gun) cift.push([g, x, y]); })); cift.sort((p, q) => p[0] - q[0]).forEach(([g, x, y]) => { if (a.has(x) && b.has(y)) kapat([x], [y], g ? `Tutar ve ${g} gün farkla tarih` : 'Tutar ve tarih'); }); }
    // 5) Dövizli hareket: aynı yön, yakın tarih, TL tutarı en çok %15 farklı
    [...a].filter((x) => x.kur && !x.devir).forEach((x) => { const y = [...b].filter((z) => (z.kur || x.doviz) && !z.devir && Math.sign(z.net) === Math.sign(x.net) && gunFark(x.tarih, z.tarih) <= gun && Math.abs(z.net - x.net) <= Math.abs(x.net) * 0.15).sort((p, q) => Math.abs(p.net - x.net) - Math.abs(q.net - x.net))[0]; if (y) kapat([x], [y], 'Dövizli işlem, tarih'); });
    return { eslesen, farklar: fark, yalnizBiz: [...a], yalnizKarsi: [...b] };
  }
  function mutabakat(biz, karsi, o = {}) {
    const A = o.hesap ? biz.hareketler.filter((x) => x.kod === o.hesap) : biz.hareketler; const ayna = karsi.hareketler.map((x) => ({ ...x, net: -x.net })); let yon = o.yon || ''; let s;
    if (yon) s = eslestir(A, yon === 'ayna' ? ayna : karsi.hareketler, o); else { const p = eslestir(A, ayna, o); const q = eslestir(A, karsi.hareketler, o); const n = (x) => x.eslesen.length + x.farklar.length * 0.5; yon = n(q) > n(p) ? 'duz' : 'ayna'; s = yon === 'duz' ? q : p; } // karşı dosya bizim yönümüzle mi yazılmış
    const top = (l) => l.reduce((t, x) => t + x.net, 0); const B = yon === 'ayna' ? ayna : karsi.hareketler; const bizNet = top(A); const karsiNet = top(B); const farkT = (t) => s.farklar.filter((x) => x.tur === t).reduce((n, x) => n + x.fark, 0); const kalem = { tutar: farkT('tutar'), kur: farkT('kur'), biz: top(s.yalnizBiz), karsi: -top(s.yalnizKarsi) };
    if (bizNet - karsiNet !== kalem.tutar + kalem.kur + kalem.biz + kalem.karsi) throw new Error('Mutabakat denetimi tutmadı; sonuç gösterilmedi.');
    return { ...s, yon, hesap: o.hesap || '', biz: tl(bizNet), karsi: tl(karsiNet), fark: tl(bizNet - karsiNet), kalem: Object.fromEntries(Object.entries(kalem).map(([k, x]) => [k, tl(x)])), tamam: bizNet === karsiNet && !s.farklar.length && !s.yalnizBiz.length && !s.yalnizKarsi.length, uyari: [...biz.uyari, ...karsi.uyari], son: [...A, ...B].map((x) => x.tarih).filter(Boolean).sort().pop() || '' };
  }
  const yonlu = (x) => `${para(Math.abs(x))} TL ${x > 0 ? 'borç' : x < 0 ? 'alacak' : ''}`.trim(); const S = (ad, tur = 'metin') => ({ ad, tur }); const ilk = (l, k) => [...new Set(l.map((x) => x[k]).filter(Boolean))].join(', ').slice(0, 200); const tpl = (l) => tl(l.reduce((t, x) => t + x.net, 0));
  function sayfalar(s) {
    const tek = (l) => l.map((x) => [x.tarih, x.belge, x.aciklama, x.net > 0 ? tl(x.net) : null, x.net < 0 ? tl(-x.net) : null]); const cift = (l) => l.map((x) => [ilk(x.biz, 'tarih').slice(0, 10), ilk(x.biz, 'belge') || ilk(x.karsi, 'belge'), ilk(x.biz, 'aciklama') || ilk(x.karsi, 'aciklama'), tpl(x.biz), tpl(x.karsi), x.fark === undefined ? 0 : tl(x.fark), x.neden]);
    const TEK = [S('Tarih', 'tarih'), S('Belge No'), S('Açıklama'), S('Borç', 'tl'), S('Alacak', 'tl')]; const CIFT = [S('Tarih', 'tarih'), S('Belge No'), S('Açıklama'), S('Bizde (borç +)', 'tl'), S('Karşıda (bizim yönümüzle)', 'tl'), S('Fark', 'tl'), S('Eşleşme')]; const E = (ad, sutunlar, satirlar, toplam) => (satirlar.length ? [{ ad, sutunlar, satirlar, toplam }] : []);
    return [{ ad: 'Özet', sutunlar: [S('Kalem'), S('Tutar', 'tl')], satirlar: [['Bizim bakiyemiz (borç +)', s.biz], ['Karşı tarafın bakiyesi (bizim yönümüzle)', s.karsi], ['Fark', { v: s.fark, f: 'ROUND(B2-B3,2)', t: 'tl' }], ['  Tutar farkları', s.kalem.tutar], ['  Olası kur farkları', s.kalem.kur], ['  Yalnız bizde olanlar', s.kalem.biz], ['  Yalnız karşıda olanlar', s.kalem.karsi], ['Açıklanan toplam', { v: s.fark, f: 'ROUND(SUM(B5:B8),2)', t: 'tl' }]] },
      ...E('Tutar Farkları', CIFT, cift(s.farklar.filter((x) => x.tur === 'tutar')), [3, 4, 5]), ...E('Olası Kur Farkları', CIFT, cift(s.farklar.filter((x) => x.tur === 'kur')), [3, 4, 5]), ...E('Bizde Var Karşıda Yok', TEK, tek(s.yalnizBiz), [3, 4]), ...E('Karşıda Var Bizde Yok', TEK, tek(s.yalnizKarsi), [3, 4]), ...E('Eşleşenler', CIFT, cift(s.eslesen), [3, 4, 5])];
  }
  function eposta(s, { biz = '', karsi = '', tarih = '' } = {}) {
    const t = gunTr(tarih || s.son) || '…/…/……'; const f = (x) => `- ${[gunTr(x.tarih), x.belge, x.aciklama].filter(Boolean).join(' · ') || 'Belgesiz'}: ${yonlu(tl(x.net))}`; const kes = (l, g) => [...l.slice(0, 10).map(g), ...(l.length > 10 ? [`- … ve ${l.length - 10} kalem daha (ekteki listede)`] : [])];
    const bolum = (b, l) => (l.length ? ['', b, ...l] : []); const kime = karsi ? `${karsi} Muhasebe Departmanına,` : 'Sayın İlgili,'; const son = ['', 'Saygılarımızla,', biz || '[Şirket unvanı]', '[Ad Soyad / Unvan / Telefon]'];
    const giris = ['', `${t} tarihi itibarıyla cari hesap mutabakatı kapsamında kayıtlarımızı ekstrenizle karşılaştırdık.`]; if (s.tamam) return [`Konu: Cari hesap mutabakatı — ${t}`, '', kime, ...giris, `İki tarafın bakiyesi ${yonlu(s.biz)} olarak birbirini tutmaktadır. Mutabık olduğunuzu bu e-postayı yanıtlayarak teyit etmenizi rica ederiz.`, ...son].join('\n');
    return [`Konu: Cari hesap mutabakatı — ${t} — ${para(Math.abs(s.fark))} TL fark`, '', kime, ...giris, '', `Kayıtlarımıza göre bakiye: ${yonlu(s.biz)}`, `Ekstrenize göre bakiye (kayıtlarımızın yönüyle): ${yonlu(s.karsi)}`, `Fark: ${para(Math.abs(s.fark))} TL`,
      ...bolum('Kayıtlarımızda olup ekstrenizde göremediğimiz işlemler:', kes(s.yalnizBiz, f)), ...bolum('Ekstrenizde olup kayıtlarımızda bulunmayan işlemler:', kes(s.yalnizKarsi, f)),
      ...bolum('Tutarı farklı kayıtlar:', kes(s.farklar, (x) => `- ${ilk(x.biz, 'belge') || ilk(x.karsi, 'belge') || ilk(x.biz, 'tarih')}: bizde ${yonlu(tpl(x.biz))}, sizde ${yonlu(tpl(x.karsi))}, fark ${para(Math.abs(tl(x.fark)))} TL${x.tur === 'kur' ? ' (kur farkı olabilir)' : ''}`)),
      '', 'İlgili belgelerin suretlerini iletmenizi ya da kayıtlarınızı kontrol ederek 7 gün içinde dönüş yapmanızı rica ederiz. Ayrıntılı fark listesi ektedir.', ...son].join('\n');
  }
  return { oku, eslestir, mutabakat, sayfalar, eposta, yonlu };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('beyanPanel')) (() => {
  const C = window.CARIMUT; const M = window.MODUL; const { el, dugme } = M; let biz = null; let karsi = null; let sonuc = null; let durum = {}; const o = { hesap: '', yon: '', gun: '5', bizAd: '', karsiAd: '' };
  function kur(kok) {
    kok.append(el('div', 'hint', 'Kendi muavinini ve karşı tarafın ekstresini yükle. Dosyalar bu cihazdan çıkmaz ve kaydedilmez.')); const g = el('div', 'cm-dosya'); durum = { biz: el('div', 'hint', 'Henüz yüklenmedi'), karsi: el('div', 'hint', 'Henüz yüklenmedi') }; const out = el('div', 'alt-ic');
    const oku = (k) => async ([f]) => { const v = C.oku(await M.dosyaSatirlari(f), f.name); if (k === 'biz') { biz = v; o.hesap = v.hesaplar.length > 1 ? v.hesaplar[0] : ''; } else karsi = v; durum[k].textContent = `${f.name} · ${v.hareketler.length} hareket`; ciz(out); return true; };
    [['biz', 'Bizim Muavin / Ekstre', 'mutabakatBizDosya'], ['karsi', 'Karşı Tarafın Ekstresi', 'mutabakatKarsiDosya']].forEach(([k, ad, kimlik]) => { const c = el('div', 'st-kart'); c.append(M.dosyaAlani({ metin: ad, kimlik, ipucu: '.xlsx ya da .csv seç veya buraya sürükle', kabul: '.xlsx,.csv,.txt,.tsv', is: oku(k) }), durum[k]); g.append(c); }); kok.append(g, out);
  }
  function ciz(out) {
    out.textContent = ''; if (!biz || !karsi) return; const f = el('div', 'st-form'); const deg = (k) => (v) => { o[k] = v; ciz(out); }; if (biz.hesaplar.length > 1) M.sec(f, 'Bizdeki cari hesap', biz.hesaplar.slice(0, 500).map((x) => [x, x]), o.hesap, deg('hesap')); M.sec(f, 'Karşı ekstrenin yönü', [['', 'Kendiliğinden bul'], ['ayna', 'Kendi defterinden (ters yön)'], ['duz', 'Bizim yönümüzle yazılmış']], o.yon, deg('yon')); M.sec(f, 'Tarih toleransı', ['0', '3', '5', '10', '30'].map((x) => [x, `${x} gün`]), o.gun, deg('gun')); out.append(f);
    try { sonuc = C.mutabakat(biz, karsi, { hesap: o.hesap, yon: o.yon, gun: Number(o.gun) }); } catch (e) { sonuc = null; out.append(el('div', 'fis-hata', e.message)); return; }
    if (window.KAPANIS_OTO) window.KAPANIS_OTO.mutabakat(sonuc, { hesap: o.hesap || (biz.hesaplar.length === 1 ? biz.hesaplar[0] : ''), karsi: karsi.ad, kaynak: karsi }); // Kapanış Listesi: banka ve cari maddesi
    const s = sonuc; const k = el('div', 'st-kart'); k.append(el('div', 'st-alt', 'Mutabakat sonucu'), M.ozet([['Bizim bakiye', C.yonlu(s.biz)], ['Karşı bakiye', C.yonlu(s.karsi)], ['Fark', s.fark, s.fark ? 'ms-kotu' : 'ms-iyi'], ['Eşleşen', String(s.eslesen.length)]])); s.uyari.forEach((x) => M.rozet(k, false, x));
    M.rozet(k, s.tamam, s.tamam ? 'Bütün hareketler eşleşti' : `Fark tamamen açıklandı: ${[['tutar farkı', s.kalem.tutar], ['olası kur farkı', s.kalem.kur], ['yalnız bizde', s.kalem.biz], ['yalnız karşıda', s.kalem.karsi]].filter((x) => x[1]).map(([a, v]) => `${a} ${M.goster(v, 'tl')}`).join(' · ')}`); out.append(k);
    const r = el('div', 'row'); r.append(dugme('Fark Raporu (.xlsx)', 'primary', (e) => M.indir('xlsx-write', { ad: `Cari Mutabakat ${o.karsiAd || karsi.ad.replace(/\.\w+$/, '')}`.slice(0, 55), sayfalar: C.sayfalar(s) }, e.currentTarget)), dugme('Mutabakat E-postasını Kopyala', '', () => M.kopyala(C.eposta(s, { biz: o.bizAd, karsi: o.karsiAd }), 'E-posta metni kopyalandı.'))); const n = el('div', 'st-form'); M.girdi(n, 'Bizim unvanımız', o.bizAd, { degisti: (v) => { o.bizAd = v.trim(); } }); M.girdi(n, 'Karşı tarafın unvanı', o.karsiAd, { degisti: (v) => { o.karsiAd = v.trim(); } }); out.append(n, r);
    C.sayfalar(s).slice(1).forEach((x) => { const d = el('details'); d.open = x.ad !== 'Eşleşenler'; d.append(el('summary', '', `${x.ad} (${x.satirlar.length})`), M.tabloCiz(x)); out.append(d); });
  }
  M.altSekme('beyan', 'mutabakat', 'Ekstre Mutabakatı', kur);
})();
