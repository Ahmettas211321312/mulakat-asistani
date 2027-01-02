/* ============================================================
 * Copilot PRO — Aylık, 3 aylık ve yıllık kapanış kontrol listesi (Mevzuat → Kapanış Listesi)
 * Kayıt: store 'kapanisListesi' → { donem: { '2026-12' | '2026-Q4' | '2026': { maddeId: tiklandığı an } }, ozel: [{ id, tur, ad }] }
 *        store 'kapanisOto' → { '2026-12': { maddeId: 1 | 2 } }. 1: tiki otomatik denetim koydu · 2: denetim "Tamam" dediği hâlde kullanıcı kaldırdı
 * Aylık listenin denetimi kapanis_denetim.js'tedir (Beyan grubuyla yüklenir); sonucu, rozeti ve yükleme alanlarını window.KAPANIS_OTO verir
 * ============================================================ */
(function (root, factory) {
  const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.KAPANISLISTE = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TUR = Object.freeze({ ay: 'Aylık', uc: '3 aylık', yil: 'Yıllık' }); const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const SABLON = Object.freeze({
    ay: [['banka', 'Banka ve kasa mutabakatı (100, 102)'], ['cari', 'Cari hesap mutabakatları (120, 320)'], ['kur', 'Kur değerlemesi (646 / 656)'], ['amortisman', 'Amortisman kaydı (257, 268)'], ['stok', 'Stok sayımı ve maliyet kaydı (153, 621)'], ['donemsel', 'Gelir ve gider dönemselliği (180, 280, 380, 381, 181)'], ['kdvliste', 'KDV listeleri ile e-Fatura karşılaştırması (191, 391)'], ['kdvmahsup', 'KDV mahsup kaydı (391 → 191, 190, 360)'], ['bordro', 'Bordro ve MUHSGK (335, 360, 361)'], ['adat', 'Ortaklar cari ve adat hesabı (131, 331)'], ['berat', 'e-Defter ve berat yüklemesi'], ['mizan', 'Mizanda ters bakiye kontrolü']],
    uc: [['gecici', 'Geçici vergi matrahı ve beyannamesi (193)'], ['reeskont', 'Senet reeskontu (122, 322)'], ['supheli', 'Şüpheli alacak ve karşılık (128, 129)'], ['kkeg', 'KKEG listesi ve nazım hesaplar (950, 951)'], ['finansman', 'Finansman gider kısıtlaması'], ['yansitma', '7’li hesapların yansıtılması']],
    yil: [['envanter', 'Fiilî envanter ve sayım tutanakları'], ['kidem', 'Kıdem ve izin karşılıkları (372, 472)'], ['degerleme', 'Yıl sonu değerlemesi (VUK ve TFRS farkı)'], ['kvkarsilik', 'Kurumlar vergisi karşılığı (370, 371, 691)'], ['kapanis', 'Kapanış fişi ve 690, 692 kayıtları'], ['defter', 'Kapanış tasdiki ve gelecek yıl açılışı'], ['bagimsiz', 'Banka, avukat ve cari teyit mektupları']]
  });
  const donemId = (tur, y, m) => (tur === 'yil' ? String(y) : tur === 'uc' ? `${y}-Q${Math.ceil(m / 3)}` : `${y}-${String(m).padStart(2, '0')}`);
  const donemAd = (id) => { const q = /^(\d{4})-Q(\d)$/.exec(id); if (q) return `${q[1]} ${q[2]}. dönem`; const a = /^(\d{4})-(\d{2})$/.exec(id); return a ? `${AY[Number(a[2]) - 1]} ${a[1]}` : `${id} yılı`; };
  const kayitAl = (k) => ({ donem: k && k.donem && typeof k.donem === 'object' ? k.donem : {}, ozel: k && Array.isArray(k.ozel) ? k.ozel : [] });
  function durum(kayit, tur, id) {
    const k = kayitAl(kayit); const t = k.donem[id] || {}; const maddeler = [...SABLON[tur].map(([i, ad]) => ({ id: i, ad, ozel: false })), ...k.ozel.filter((x) => x.tur === tur).map((x) => ({ id: x.id, ad: x.ad, ozel: true }))].map((x) => ({ ...x, tamam: !!t[x.id] })); const n = maddeler.filter((x) => x.tamam).length;
    return { id, tur, ad: donemAd(id), maddeler, tamam: n, toplam: maddeler.length, oran: maddeler.length ? Math.round(n / maddeler.length * 100) : 100, eksik: maddeler.filter((x) => !x.tamam) };
  }
  function isaretle(kayit, id, madde, tamam, an) { const k = kayitAl(kayit); const d = { ...(k.donem[id] || {}) }; if (tamam) d[madde] = an; else delete d[madde]; return { ...k, donem: { ...k.donem, [id]: d } }; }
  function ekle(kayit, tur, ad, id) { const k = kayitAl(kayit); const m = String(ad || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!m) throw new Error('Madde boş olamaz.'); if (!TUR[tur]) throw new Error('Dönem türü geçersiz.'); if (k.ozel.length >= 200) throw new Error('En çok 200 özel madde eklenir.'); if (k.ozel.some((x) => x.tur === tur && x.ad.toLocaleLowerCase('tr-TR') === m.toLocaleLowerCase('tr-TR'))) throw new Error('Bu madde zaten listede.'); return { ...k, ozel: [...k.ozel, { id, tur, ad: m }] }; }
  const cikar = (kayit, id) => { const k = kayitAl(kayit); return { ...k, ozel: k.ozel.filter((x) => x.id !== id) }; };
  // Ay bitimine en çok 3 gün kala eksiği olan dönemler; çeyrek ve yıl sonunda onların listesi de
  function uyari(kayit, bugun) {
    const [y, m, g] = bugun.split('-').map(Number); const kalan = new Date(Date.UTC(y, m, 0)).getUTCDate() - g; if (kalan > 3) return { kalan, eksik: [] };
    return { kalan, eksik: ['ay', ...(m % 3 === 0 ? ['uc'] : []), ...(m === 12 ? ['yil'] : [])].map((t) => durum(kayit, t, donemId(t, y, m))).filter((d) => d.eksik.length) };
  }
  /* ---------- Otomatik tik ----------
   * sonuc: { madde: { durum: 'tamam' | 'fark' | 'bekliyor' } }. Elle konan ya da elle kaldırılan tike hiç dokunulmaz: "tamam" yalnız boş maddeyi tikler, "fark" yalnız denetimin
   * koyduğu tiki kaldırır, "bekliyor" hiçbir şeyi değiştirmez (bos: yüklü defterde hiç kayıt yoksa denetimin kendi tiki yine kalkar). degisen: [{ madde, tik, an }], otoGeri ile geri alınabilir */
  const otoAl = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}); const otoYaz = (o, id, d) => { const y = { ...otoAl(o), [id]: d }; if (!Object.keys(d).length) delete y[id]; return y; };
  function otoUygula(kayit, oto, id, sonuc, an) {
    let k = kayitAl(kayit); const f = { ...(otoAl(oto)[id] || {}) }; const degisen = [];
    Object.entries(sonuc).forEach(([madde, s]) => {
      const t = (k.donem[id] || {})[madde]; if (s.durum === 'tamam' && !t && f[madde] !== 2) { k = isaretle(k, id, madde, true, an); f[madde] = 1; degisen.push({ madde, tik: true, an }); } else if ((s.durum === 'fark' || s.bos) && t && f[madde] === 1) { k = isaretle(k, id, madde, false); delete f[madde]; degisen.push({ madde, tik: false, an: t }); }
    });
    return { kayit: k, oto: otoYaz(oto, id, f), degisen };
  }
  // Denetimin değiştirdiği tikleri eski hâline getirir; arada elle değiştirilen madde olduğu gibi kalır
  function otoGeri(kayit, oto, id, degisen) {
    let k = kayitAl(kayit); const f = { ...(otoAl(oto)[id] || {}) };
    [...degisen].reverse().forEach((x) => { const t = (k.donem[id] || {})[x.madde]; if (x.tik && t && f[x.madde] === 1) { k = isaretle(k, id, x.madde, false); delete f[x.madde]; } else if (!x.tik && !t && f[x.madde] !== 2) { k = isaretle(k, id, x.madde, true, x.an); f[x.madde] = 1; } });
    return { kayit: k, oto: otoYaz(oto, id, f) };
  }
  // Kullanıcının kendi tıklaması. durumu: denetimin o maddeye son verdiği durum
  function elle(kayit, oto, id, madde, tamam, an, durumu = '') { const f = { ...(otoAl(oto)[id] || {}) }; const o = f[madde]; delete f[madde]; if (!tamam && (o === 1 || durumu === 'tamam')) f[madde] = 2; return { kayit: isaretle(kayit, id, madde, tamam, an), oto: otoYaz(oto, id, f) }; }
  const uyariMetni = (u) => `${u.kalan === 0 ? 'Ay bugün bitiyor' : `Ay bitimine ${u.kalan} gün kaldı`}: ${u.eksik.map((d) => `${TUR[d.tur].toLocaleLowerCase('tr-TR')} listede ${d.eksik.length} eksik`).join(', ')}.`;
  return { TUR, SABLON, donemId, donemAd, durum, isaretle, ekle, cikar, otoUygula, otoGeri, elle, uyari, uyariMetni };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('mevzuatPanel')) (() => {
  const K = window.KAPANISLISTE; const M = window.MODUL; const { el, dugme } = M; let kok = null; let tur = 'ay'; let yer = null; let yeniMadde = ''; let yukleme = ''; const bugun = () => window.TAKVIM.bugun(Date.now()); const kayit = () => store.get('kapanisListesi', null); const oto = () => store.get('kapanisOto', null); const sakla = (k, o) => { store.set('kapanisListesi', k); store.set('kapanisOto', o); }; const yaz = (k) => { store.set('kapanisListesi', k); ciz(); rozet(); };
  const donem = () => { const [y, m] = (yer || bugun()).split('-').map(Number); return { y, m, id: K.donemId(tur, y, m) }; };
  const kaydir = (n) => { const { y, m } = donem(); const adim = { ay: 1, uc: 3, yil: 12 }[tur]; yer = new Date(Date.UTC(y, m - 1 + n * adim, 1)).toISOString().slice(0, 10); ciz(); return true; };
  const rozet = () => { const u = K.uyari(kayit(), bugun()); const b = $('alt_kapanis'); if (b) b.classList.toggle('uyarili', u.eksik.length > 0); return u; };
  // Tıklanınca ilgili araca giden maddeler; tik kutusu ayrıdır
  const beyanda = (f) => window.TEMBEL.yukle('beyan').then(f); const ekstre = (madde) => beyanda(() => { window.KAPANIS_OTO.hedefSec(madde); return M.ac('beyan', 'mutabakat'); }); const ARAC = {
    banka: ['Ekstre Mutabakatı', () => ekstre('banka')], cari: ['Ekstre Mutabakatı', () => ekstre('cari')],
    kdvliste: ['e-Fatura XML', () => window.TEMBEL.altIcin('xml').then(() => M.ac('masraf', 'xml'))], donemsel: ['Kapanış yardımcısı', () => beyanda(() => M.ac('beyan', 'ana') && window.DONEM_SONU.ac())]
  };
  const araca = (f) => f().catch((e) => showToast(`Bölüm yüklenemedi: ${M.hataMetni(e)} Uygulamayı yeniden aç.`, 'err'));
  // Denetim, Beyan grubuyla gelir: liste hemen çizilir, grup yüklenince rozet ve yükleme alanları eklenir
  function denetimYukle() { if (window.KAPANIS_OTO || yukleme || !window.TEMBEL) return; yukleme = 'sürüyor'; window.TEMBEL.yukle('beyan').then(() => { yukleme = 'bitti'; ciz(); }, (e) => { yukleme = ''; showToast(`Kapanış denetimi yüklenemedi: ${M.hataMetni(e)}`, 'err'); }); }
  function maddeCiz(x, id, r) {
    const A = window.KAPANIS_OTO; const arac = tur === 'ay' && ARAC[x.id]; const m = el('div', 'kl-madde'); const s = el('div', 'row'); const e = el(arac ? 'div' : 'label', 'chk esnek'); const c = el('input'); c.type = 'checkbox'; c.checked = x.tamam;
    c.addEventListener('change', () => { const y = K.elle(kayit(), oto(), id, x.id, c.checked, Date.now(), r ? r.durum : ''); sakla(y.kayit, y.oto); ciz(); rozet(); }); e.append(c); m.append(s); s.append(e);
    if (arac) { c.setAttribute('aria-label', x.ad); const b = dugme(x.ad, 'kl-git', () => araca(arac[1])); b.classList.toggle('kl-bitti', x.tamam); b.title = `${arac[0]} ekranını aç`; e.append(b); } else e.append(el('span', x.tamam ? 'kl-bitti' : '', x.ad));
    if (r) s.append(el('span', `kl-rozet ${r.durum}`, window.KAPANISDENETIM.DURUM[r.durum])); if (x.ozel) s.append(dugme('Maddeyi Kaldır', 'mini', () => { yaz(K.cikar(kayit(), x.id)); return true; }));
    if (r && !r.ortak) { if (r.mesaj) m.append(el('div', 'kl-not', r.mesaj)); if (r.not) m.append(el('div', 'kl-not ek', r.not)); } const ek = tur === 'ay' && A && A.ek(x.id, r); if (ek) m.append(ek); return m;
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const u = rozet(); if (u.eksik.length) { const h = el('div', 'fis-hata'); h.setAttribute('role', 'alert'); h.append(el('b', '', K.uyariMetni(u))); const l = el('ul'); u.eksik[0].eksik.slice(0, 5).forEach((x) => l.append(el('li', '', x.ad))); h.append(l); kok.append(h); }
    const f = el('div', 'st-form'); M.sec(f, 'Liste', Object.entries(K.TUR), tur, (v) => { tur = v; ciz(); }); kok.append(f); const d = K.durum(kayit(), tur, donem().id); const r = el('div', 'row kl-donem'); r.append(dugme('‹', 'mini', () => kaydir(-1)), el('b', 'esnek', d.ad), el('b', d.oran === 100 ? 'kl-tam' : '', `%${d.oran}`), dugme('›', 'mini', () => kaydir(1))); kok.append(r);
    const ray = el('div', 'ms-ray'); ray.setAttribute('role', 'progressbar'); ray.setAttribute('aria-valuenow', String(d.oran)); ray.setAttribute('aria-label', 'Tamamlanma'); const dolu = el('i'); dolu.style.width = `${d.oran}%`; ray.append(dolu); kok.append(ray, el('div', 'hint', `${d.tamam} / ${d.toplam} madde tamam`)); const A = window.KAPANIS_OTO; let sonuc = {};
    if (tur === 'ay') { denetimYukle(); if (A) { const { y, m } = donem(); sonuc = A.sonuc(d.id) || {}; const k = el('div', 'kl-denet'); k.append(dugme('Kapanışı Denetle', 'primary', () => A.denetle())); A.durum(k, y, m); kok.append(k); } }
    const l = el('div', 'kl-liste'); d.maddeler.forEach((x) => l.append(maddeCiz(x, d.id, sonuc[x.id] || null))); kok.append(l);
    const y = el('div', 'st-form'); const ad = M.girdi(y, 'Kendi maddeni ekle', yeniMadde, { ipucu: `${K.TUR[tur]} listede her dönem görünür` }); ad.addEventListener('input', () => { yeniMadde = ad.value; }); kok.append(y, dugme('Maddeyi Ekle', '', () => { try { const k = K.ekle(kayit(), tur, ad.value, M.kimlik('k')); yeniMadde = ''; yaz(k); return true; } catch (e) { return showToast(e.message, 'err'); } }));
  }
  // kapanis_denetim.js'in kullandığı ekran: seçili ay, aya git, kayıtlar
  window.KAPANIS_EKRAN = { donem, git: (y, m) => { tur = 'ay'; yer = `${K.donemId('ay', y, m)}-01`; }, ciz, kayit, oto, yaz: (k, o) => { sakla(k, o); rozet(); } };
  M.altSekme('mevzuat', 'kapanis', 'Kapanış Listesi', (k) => { kok = k; ciz(); }, ciz);
  // Ekrandaki uyarı günde bir kez; görüşme sürerken çıkmaz
  function hatirlat() { const u = rozet(); const b = bugun(); if (!u.eksik.length || isListening || isStarting || liveRequestPending() || store.get('kapanisUyariGun', '') === b) return false; store.set('kapanisUyariGun', b); return showToast(`Kapanış listesi — ${K.uyariMetni(u)} Mevzuat → Kapanış Listesi.`, 'info'); }
  window.KAPANIS_HATIRLAT = hatirlat; setTimeout(hatirlat, 20000); setInterval(hatirlat, 1800000);
})();
