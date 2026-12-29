/* ============================================================
 * Copilot PRO — Banka ekstresinden yevmiye fişi (Masraf → Banka Fişleme)
 *  • Kurallar sırayla denenir; ilk uyan kazanır. Kullanıcı kuralları ve hesap kodlarını düzenler, kaydeder (store 'bankaKurallari')
 *  • Yön: ekstrede yürüyen bakiye varsa ondan bulunur (bakiye artıyorsa giriş); yoksa banka düzeni (Borç = çıkış) alınır, elle değiştirilebilir
 *  • Sınıflandırılamayan hareket için hesap uydurulmaz: fiş çıkmaz, listede hesabı sorulur
 *  • Kredi taksitinde anapara ve faiz açıklamada yazıyorsa ayrılır; yazmıyorsa 300'e yazılır ve "ayır" uyarısı verilir
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./cari_mutabakat.js') : root.CARIMUT, d ? require('./finans.js') : root.FINANS, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.BANKA = api;
}(typeof self !== 'undefined' ? self : this, function (C, FIN, O) {
  'use strict';
  const { kr, tl, fold } = O; const YON = Object.freeze({ cikis: 'Çıkış', giris: 'Giriş', her: 'Her ikisi' }); const K = (id, ad, kelime, yon, hesap) => ({ id, ad, kelime, yon, hesap });
  const VARSAYILAN = Object.freeze([
    K('sgk', 'SGK ödemesi', 'sgk, sosyal güvenlik, prim tahsilat', 'cikis', '361'), K('stopaj', 'Faiz stopajı', 'stopaj, gelir vergisi kesinti', 'cikis', '193'), K('vergi', 'Vergi ödemesi', 'vergi, gib, muhtasar, kdv tahsilat, mtv, damga vergisi', 'cikis', '360'),
    K('kkarti', 'Kredi kartı ödemesi', 'kredi kart, kart borcu, kk ödeme', 'cikis', '309'), K('krfaiz', 'Kredi faizi, BSMV, KKDF', 'kredi faiz, faiz tahsil, faiz öde, kredi bsmv, kkdf', 'cikis', '780'), K('kranapara', 'Kredi anapara / taksit', 'kredi taksit, kredi anapara, taksit, kredi geri öde, kredi tahsil', 'cikis', '300'), K('krkul', 'Kredi kullanımı', 'kredi kullan', 'giris', '300'),
    K('poskom', 'POS komisyonu', 'pos komisyon, üye işyeri komisyon, pos kesinti, işyeri kesinti, pos ücret', 'cikis', '653'), K('pos', 'POS tahsilatı', 'pos, üye işyeri, gün sonu', 'giris', '108'), K('maas', 'Maaş ödemesi', 'maaş, personel öde, ücret öde', 'cikis', '335'),
    K('masraf', 'Banka masrafı', 'eft ücret, havale ücret, fast ücret, işlem ücret, masraf, komisyon, bsmv, hesap işletim, ücret', 'cikis', '770'), K('faizgel', 'Faiz geliri', 'faiz, mevduat getiri', 'giris', '642'), K('nakit', 'Nakit çekme / yatırma', 'atm, nakit, para çekme, para yatırma', 'her', '100'),
    K('gonderilen', 'Gönderilen EFT / havale', 'eft, havale, fast, giden, para transfer, gönderilen', 'cikis', '320'), K('gelen', 'Gelen EFT / havale', 'eft, havale, fast, gelen, para transfer', 'giris', '120')
  ]);
  const kelimeler = (k) => String(k || '').split(/[,;\n]/).map((x) => fold(x).trim()).filter(Boolean);
  // Kullanıcı kuralı denetimi: kelimesiz kural her satıra uyacağı için kabul edilmez
  function kuralTemiz(l) { return (Array.isArray(l) ? l : []).filter((x) => x && typeof x === 'object').slice(0, 200).map((x) => ({ id: String(x.id || '').slice(0, 40), ad: String(x.ad || '').trim().slice(0, 60), kelime: String(x.kelime || '').slice(0, 300), yon: YON[x.yon] ? x.yon : 'her', hesap: String(x.hesap || '').trim().slice(0, 24) })).filter((x) => x.ad && kelimeler(x.kelime).length && O.hesapGecerli(x.hesap)); }
  const sozcukle = (s) => ` ${fold(s).replace(/[^a-z0-9]+/g, ' ').trim()} `; const uyar_ = (metin, k) => kelimeler(k.kelime).some((w) => metin.includes(` ${w.replace(/[^a-z0-9]+/g, ' ').trim()}`)); // sözcük başından eşleşir: "pos" ≠ "depos"

  /* Elle hesap verilen hareketten kural önerisi ("bu açıklamayı hep 770'e yaz"). Kural kelimesi açıklamadaki rakamsız, ardışık en uzun sözcük
   * dizisidir (en çok 5 sözcük): tarih, tutar ve dekont numarası kurala girmez, yoksa bir sonraki ekstrede uymazdı. Uygun söz yoksa öneri çıkmaz */
  function kuralOner(aciklama, giris, hesap) {
    if (!O.hesapGecerli(hesap)) return null; let en = []; let c = [];
    fold(aciklama).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').forEach((w) => { if (!w || /\d/.test(w) || w.length < 2) { c = []; return; } c.push(w); if (c.length > en.length) en = [...c]; });
    const kelime = en.slice(0, 5).join(' '); if (kelime.length < 3) return null; return { ad: `Öğrenilen: ${kelime}`.slice(0, 60), kelime, yon: giris ? 'giris' : 'cikis', hesap: String(hesap).trim() };
  }
  // Hareketin gerçek yönü: yürüyen bakiye dört olasılıkla (eski→yeni / yeni→eski × işaret) sınanır
  function yonBul(l, ba) {
    const say = { '1,1': 0, '1,-1': 0, '-1,1': 0, '-1,-1': 0 }; for (let i = 1; i < l.length; i++) { const p = l[i - 1]; const q = l[i]; if (!Number.isFinite(p.bakiye) || !Number.isFinite(q.bakiye) || p.bakiye === null || q.bakiye === null) continue; const d = kr(q.bakiye) - kr(p.bakiye); for (const s of [1, -1]) { if (d === s * q.net) say[`1,${s}`]++; if (-d === s * p.net) say[`-1,${s}`]++; } }
    const [k, n] = Object.entries(say).sort((a, b) => b[1] - a[1])[0]; if (n) return { isaret: Number(k.split(',')[1]), kaynak: 'bakiye', tutan: n }; return { isaret: ba ? -1 : 1, kaynak: 'varsayim', tutan: 0 }; // banka düzeni: Borç = çıkış; tek Tutar sütununda artı = giriş
  }
  function taksitAyir(aciklama, tutar) { // "ANAPARA 8.000,00 FAİZ 1.500,00 BSMV 75,00": toplam satır tutarını vermiyorsa kullanılmaz
    const s = fold(aciklama); const al = (ad) => { const m = new RegExp(`\\b${ad}[^0-9]{0,8}(\\d[\\d.,]*\\d)`).exec(s); const v = m ? FIN.sayi(m[1]) : 0; return Number.isFinite(v) ? kr(v) : 0; }; const a = al('ana ?para'); const f = al('faiz') + al('bsmv') + al('kkdf'); return a > 0 && f > 0 && a + f === tutar ? { anapara: a, gider: f } : null;
  }
  /* veri: CARIMUT.oku çıktısı · o: { kurallar, banka: '102', yon: '' | 'banka' | 'defter', kur: 1, secim: { [satırNo]: { hesap, faiz } } } */
  function isle(veri, o = {}) {
    const kurallar = o.kurallar && o.kurallar.length ? o.kurallar : VARSAYILAN; const banka = String(o.banka || '102').trim(); if (!O.hesapGecerli(banka) || !banka.startsWith('102')) throw new Error('Banka hesabı 102 ile başlamalı (ör. 102.01).'); const kur = Number(o.kur) || 1; if (!(kur > 0)) throw new Error('Kur sıfırdan büyük olmalı.');
    const y = o.yon ? { isaret: o.yon === 'banka' ? (veri.ba ? -1 : 1) : (veri.ba ? 1 : -1), kaynak: 'elle' } : yonBul(veri.hareketler, veri.ba); const satirlar = []; let no = 0; const uyari = [...veri.uyari];
    const l = veri.hareketler.filter((x) => !x.devir).map((x) => {
      const net = x.net * y.isaret; const giris = net > 0; const tutar = Math.round(Math.abs(net) * kur); const metin = sozcukle(`${x.aciklama} ${x.belge}`); const sec = (o.secim && o.secim[x.no]) || {}; const k = kurallar.find((r) => (r.yon === 'her' || r.yon === (giris ? 'giris' : 'cikis')) && uyar_(metin, r)); const h = { no: x.no, tarih: x.tarih, belge: x.belge, aciklama: x.aciklama, giris, tutar: tl(tutar), kural: k ? k.ad : '', kuralHesap: k ? k.hesap : '', elle: !!sec.hesap, hesap: sec.hesap || (k ? k.hesap : ''), dikkat: '', durum: 'hazir', faiz: 0 };
      if (sec.hesap && !O.hesapGecerli(sec.hesap)) return { ...h, durum: 'hesap', dikkat: `${sec.hesap} Tek Düzen Hesap Planında yok.` }; if (!h.hesap) return { ...h, durum: 'hesap', dikkat: 'Kurala uymadı: karşı hesabı seç.' }; if (!x.tarih) return { ...h, durum: 'tarih', dikkat: x.tarihMetin ? `Tarih okunamadı: "${x.tarihMetin}" takvimde yok ya da biçimi tanınmıyor.` : 'Tarih okunamadı.' }; if (h.hesap === banka) return { ...h, durum: 'hesap', dikkat: 'Virmanda karşı banka hesabının kodunu yaz (ör. 102.02).' }; if (!tutar) return { ...h, durum: 'hesap', dikkat: 'Tutar sıfır.' };
      const kredi = !giris && h.hesap.startsWith('300'); let ayir = kredi && kur === 1 ? taksitAyir(x.aciklama, tutar) : null; if (kredi && sec.faiz > 0) { const f = kr(sec.faiz); if (f < tutar) ayir = { anapara: tutar - f, gider: f }; else return { ...h, durum: 'hesap', dikkat: 'Faiz kısmı taksit tutarından küçük olmalı.' }; }
      no++; const ek = { fis: String(no), tarih: x.tarih, belgeNo: x.belge, not: [O.gunTr(x.tarih), x.aciklama].filter(Boolean).join(' · ').slice(0, 200) }; const t = tl(tutar);
      if (ayir) { h.faiz = tl(ayir.gider); satirlar.push(O.satir('B', h.hesap, tl(ayir.anapara), ek), O.satir('B', '780', tl(ayir.gider), ek), O.satir('A', banka, t, ek)); } else { satirlar.push(O.satir('B', giris ? banka : h.hesap, t, ek), O.satir('A', giris ? h.hesap : banka, t, ek)); if (kredi && /taksit|tahsil/.test(metin)) h.dikkat = 'Anapara ve faiz ayrılmadı: faiz + BSMV kısmını yaz.'; } return { ...h, fis: no };
    });
    const devir = veri.hareketler.length - l.length; if (devir) uyari.push(`${devir} devir satırı fişe alınmadı.`); if (y.kaynak === 'varsayim') uyari.push('Ekstrede yürüyen bakiye yok; giriş ve çıkış yönünü kontrol et.');
    const f = satirlar.length ? O.dogrula(satirlar) : null; const top = (g) => tl(l.filter((x) => x.giris === g).reduce((t, x) => t + kr(x.tutar), 0)); return { hareketler: l, satirlar, fis: f, yon: y, giris: top(true), cikis: top(false), bekleyen: l.filter((x) => x.durum !== 'hazir').length, dikkat: l.filter((x) => x.durum === 'hazir' && x.dikkat).length, uyari, banka };
  }
  const S = (ad, tur = 'metin') => ({ ad, tur });
  const sayfalar = (s, XY) => [...XY.yevmiyeSayfalari(s.satirlar.map((x) => ({ ...x })), 'Yevmiye'), { ad: 'Sınıflandırma', sutunlar: [S('Fiş'), S('Tarih', 'tarih'), S('Açıklama'), S('Giriş', 'tl'), S('Çıkış', 'tl'), S('Sınıf'), S('Karşı Hesap'), S('Kontrol')], satirlar: s.hareketler.map((x) => [x.fis ? String(x.fis) : '-', x.tarih, x.aciklama, x.giris ? x.tutar : null, x.giris ? null : x.tutar, x.kural || 'Sınıflandırılmadı', x.hesap, x.durum === 'hazir' ? x.dikkat : `FİŞ YOK: ${x.dikkat}`]), toplam: [3, 4] }];
  return { YON, VARSAYILAN, kuralTemiz, kelimeler, yonBul, taksitAyir, kuralOner, isle, sayfalar, oku: C.oku };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('masrafPanel')) (() => {
  const B = window.BANKA; const M = window.MODUL; const { el, dugme } = M; let veri = null; let secim = {}; let out = null; let kural = null; const o = { banka: '102', yon: '', kur: '1' };
  const kurallar = () => { const l = B.kuralTemiz(store.get('bankaKurallari', null)); return l.length ? l : [...B.VARSAYILAN]; };
  function kur(kok) {
    kok.append(M.dosyaAlani({ metin: 'Banka Ekstresi Seç', kimlik: 'bankaEkstreDosya', ipucu: '.xlsx ya da .csv seç veya buraya sürükle. Dosya bu cihazdan çıkmaz ve kaydedilmez.', kabul: '.xlsx,.csv,.txt,.tsv', is: async ([f]) => { veri = B.oku(await M.dosyaSatirlari(f), f.name); secim = {}; ciz(); return true; } })); const f = el('div', 'st-form'); const d = (k) => (v) => { o[k] = v; ciz(); };
    M.girdi(f, 'Banka hesabı', o.banka, { ipucu: '102.01', degisti: (v) => d('banka')(v.trim() || '102') }); M.sec(f, 'Ekstrenin yönü', [['', 'Kendiliğinden bul'], ['banka', 'Bankanın düzeni (Borç = çıkış)'], ['defter', 'Bizim defter (Borç = giriş)']], '', d('yon')); M.girdi(f, 'Kur (döviz hesabında)', '1', { sayi: true, degisti: (v) => d('kur')(String(window.FINANS.sayi(v) || 1)) }); kok.append(f); out = el('div', 'alt-ic'); kok.append(out); const k = el('details'); k.append(el('summary', '', 'Kurallar ve hesap kodları')); kural = el('div'); k.append(kural); kok.append(k); kuralCiz(kurallar());
  }
  /* Çizim iki katmandır: ciz() her şeyi kurar (dosya, ayar ya da kural değişince); guncelle(no) yalnız o hareketin satırını, özeti ve yevmiyeyi tazeler.
   * Hesap kodu yazılırken liste yeniden kurulmaz: yazı kutuları yerinde kalır, odak ve sıra kaybolmaz */
  let satirlar = new Map(); let ustYer = null; let altYer = null; let yevmiyeAcik = false;
  const hesapla = () => B.isle(veri, { ...o, kur: Number(o.kur), kurallar: kurallar(), secim });
  function ustCiz(s) {
    ustYer.textContent = ''; const k = el('div', 'st-kart'); k.append(el('div', 'st-alt', veri.ad), M.ozet([['Giriş', s.giris], ['Çıkış', s.cikis], ['Fiş', String(s.fis ? s.fis.fisler.length : 0)], ['Hesap bekleyen', String(s.bekleyen), s.bekleyen ? 'ms-uyar' : '']])); s.uyari.forEach((x) => M.rozet(k, false, x)); if (s.fis) M.rozet(k, true, `Toplam Borç = Toplam Alacak: ${M.goster(s.fis.borc, 'tl')} TL`); if (s.bekleyen) M.rozet(k, false, `${s.bekleyen} hareket için fiş çıkmadı: karşı hesabı yaz.`); ustYer.append(k);
  }
  function altCiz(s) {
    const eski = altYer.querySelector('details'); if (eski) yevmiyeAcik = eski.open; altYer.textContent = ''; if (!s.fis) return;
    const f = el('details'); f.open = yevmiyeAcik; f.append(el('summary', '', 'Yevmiye'), M.fisTablo('Banka yevmiyesi', s.satirlar)); altYer.append(f, dugme('Banka Fişleri (.xlsx)', 'primary', (e) => M.indir('xlsx-write', { ad: `Banka Fişleri ${veri.ad.replace(/\.\w+$/, '')}`.slice(0, 55), sayfalar: B.sayfalar(hesapla(), window.XLSXYAZ) }, e.currentTarget)), M.erpSatiri(() => ({ satirlar: hesapla().satirlar, ad: 'Banka' })));
  }
  function kuralOgren(x) {
    const k = B.kuralOner(x.aciklama || x.belge, x.giris, x.hesap); if (!k) return showToast('Bu açıklamadan kural çıkarılamadı; kuralı aşağıdan elle ekle.', 'err'); const once = hesapla().bekleyen;
    store.set('bankaKurallari', B.kuralTemiz([{ id: M.kimlik('b'), ...k }, ...kurallar()])); kuralCiz(kurallar()); ciz(); const kalan = hesapla().bekleyen;
    return showToast(`Kural eklendi: "${k.kelime}" → ${k.hesap}.${once > kalan ? ` ${once - kalan} hareket daha sınıflandı.` : ''}`, 'ok');
  }
  function satirKur(x) {
    const c = el('article'); const u = el('div', 'tk-ust'); u.append(el('span', 'bf-aciklama', x.aciklama || x.belge || 'Açıklamasız'), el('b', 'tk-kalan', `${x.giris ? '+' : '−'}${M.goster(x.tutar, 'tl')}`)); const r = el('div', 'row'); const ipucu = el('span', 'hint esnek'); const uyari = el('div', 'mv-uyari'); const oneri = el('div', 'row bf-oneri'); let faiz = null; let son = x;
    const kutu = (ad, yaz) => { const i = el('input', 'bf-kod'); i.placeholder = ad; i.setAttribute('aria-label', ad); i.addEventListener('change', () => { secim[son.no] = { ...(secim[son.no] || {}), ...yaz(i.value.trim()) }; guncelle(son.no); }); return i; };
    const hesap = kutu('Karşı hesap', (v) => ({ hesap: v })); r.append(ipucu, hesap); c.append(u, r, uyari, oneri);
    const yaz = (y) => {
      son = y; c.className = `tk-kalem${y.durum !== 'hazir' || y.dikkat ? ' tk-bekle' : ''}`; ipucu.textContent = `${window.FISORTAK.gunTr(y.tarih)} · ${y.kural || (y.elle && y.hesap ? 'Elle kodlandı' : 'Sınıflandırılmadı')}`; if (document.activeElement !== hesap) hesap.value = y.hesap;
      const kredi = !y.giris && y.hesap.startsWith('300'); if (kredi && !faiz) { faiz = kutu('Faiz + BSMV', (v) => ({ faiz: window.FINANS.sayi(v) || 0 })); r.insertBefore(faiz, hesap); } else if (!kredi && faiz) { faiz.remove(); faiz = null; } if (faiz && document.activeElement !== faiz) faiz.value = y.faiz ? M.goster(y.faiz, 'tl') : '';
      uyari.textContent = y.dikkat; uyari.hidden = !y.dikkat; oneri.textContent = ''; const ogren = y.elle && y.durum === 'hazir' && y.kuralHesap !== y.hesap && B.kuralOner(y.aciklama || y.belge, y.giris, y.hesap);
      oneri.hidden = !ogren; if (ogren) { const d = dugme(`Bu açıklamayı hep ${y.hesap} hesabına yaz`, 'mini', () => kuralOgren(son)); d.title = `Kural kelimesi: "${ogren.kelime}" · ${B.YON[ogren.yon]}`; oneri.append(d); }
    };
    yaz(x); return { c, yaz };
  }
  function ciz() {
    if (!out) return; out.textContent = ''; satirlar = new Map(); if (!veri) return; let s; try { s = hesapla(); } catch (e) { out.append(el('div', 'fis-hata', M.hataMetni(e))); return; }
    ustYer = el('div'); altYer = el('div', 'alt-ic'); const g = el('div', 'tk-liste'); const sira = (x) => (x.durum !== 'hazir' ? 0 : x.dikkat ? 1 : 2);
    [...s.hareketler].sort((a, b) => sira(a) - sira(b) || a.no - b.no).slice(0, 150).forEach((x) => { const r = satirKur(x); satirlar.set(x.no, r); g.append(r.c); });
    ustCiz(s); out.append(ustYer, g); if (s.hareketler.length > 150) out.append(el('div', 'hint', `İlk 150 hareket gösteriliyor; dosyada ${s.hareketler.length} hareketin tamamı var.`)); out.append(altYer); altCiz(s);
  }
  function guncelle(no) {
    let s; try { s = hesapla(); } catch { return ciz(); } const x = s.hareketler.find((h) => h.no === no); const r = satirlar.get(no); if (!x || !r || !ustYer) return ciz(); r.yaz(x); ustCiz(s); altCiz(s); return true;
  }
  function kuralCiz(l) {
    kural.textContent = ''; kural.append(el('div', 'hint', 'Yukarıdan aşağıya denenir, ilk uyan kural kazanır. Kelimeleri virgülle ayır.')); const s = l.map((x) => { const r = el('div', 'bf-kural'); const i = (v, ad) => { const e = el('input'); e.value = v; e.setAttribute('aria-label', ad); e.placeholder = ad; r.append(e); return e; }; const ad = i(x.ad, 'Kural adı'); const h = i(x.hesap, 'Hesap'); const y = el('select'); y.setAttribute('aria-label', 'Yön'); Object.entries(B.YON).forEach(([v, m]) => { const z = el('option', '', m); z.value = v; y.append(z); }); y.value = x.yon; r.append(y); const sil = dugme('Kuralı Sil', 'mini', () => { kuralCiz(al().filter((z) => z.id !== x.id)); return true; }); r.append(sil); const k = i(x.kelime, 'Kelimeler'); k.className = 'bf-kelime'; kural.append(r); return () => ({ id: x.id, ad: ad.value, hesap: h.value, yon: y.value, kelime: k.value }); }); const al = () => s.map((f) => f());
    const r = el('div', 'row'); r.append(dugme('Kural Ekle', '', () => { kuralCiz([{ id: M.kimlik('b'), ad: '', kelime: '', yon: 'cikis', hesap: '' }, ...al()]); return true; }), dugme('Kuralları Kaydet', 'primary', () => { const ham = al(); const t = B.kuralTemiz(ham); if (t.length !== ham.length) return showToast('Her kuralın adı, en az bir kelimesi ve geçerli bir hesap kodu olmalı.', 'err'); store.set('bankaKurallari', t); ciz(); return showToast('Kurallar kaydedildi.', 'ok'); }), dugme('Varsayılana Dön', '', () => { store.set('bankaKurallari', []); kuralCiz([...B.VARSAYILAN]); ciz(); return true; })); kural.append(r);
  }
  M.altSekme('masraf', 'banka', 'Banka Fişleme', kur, ciz);
})();
