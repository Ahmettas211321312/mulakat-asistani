/* ============================================================
 * Copilot PRO — Aylık, 3 aylık ve yıllık kapanış kontrol listesi (Mevzuat → Kapanış Listesi)
 * Kayıt: store 'kapanisListesi' → { donem: { '2026-12' | '2026-Q4' | '2026': { maddeId: tiklandığı an } }, ozel: [{ id, tur, ad }] }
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
  const uyariMetni = (u) => `${u.kalan === 0 ? 'Ay bugün bitiyor' : `Ay bitimine ${u.kalan} gün kaldı`}: ${u.eksik.map((d) => `${TUR[d.tur].toLocaleLowerCase('tr-TR')} listede ${d.eksik.length} eksik`).join(', ')}.`;
  return { TUR, SABLON, donemId, donemAd, durum, isaretle, ekle, cikar, uyari, uyariMetni };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('mevzuatPanel')) (() => {
  const K = window.KAPANISLISTE; const M = window.MODUL; const { el, dugme } = M; let kok = null; let tur = 'ay'; let yer = null; const bugun = () => window.TAKVIM.bugun(Date.now()); const kayit = () => store.get('kapanisListesi', null); const yaz = (k) => { store.set('kapanisListesi', k); ciz(); rozet(); };
  const donem = () => { const [y, m] = (yer || bugun()).split('-').map(Number); return { y, m, id: K.donemId(tur, y, m) }; };
  const kaydir = (n) => { const { y, m } = donem(); const adim = { ay: 1, uc: 3, yil: 12 }[tur]; yer = new Date(Date.UTC(y, m - 1 + n * adim, 1)).toISOString().slice(0, 10); ciz(); return true; };
  const rozet = () => { const u = K.uyari(kayit(), bugun()); const b = $('alt_kapanis'); if (b) b.classList.toggle('uyarili', u.eksik.length > 0); return u; };
  function ciz() {
    if (!kok) return; kok.textContent = ''; const u = rozet(); if (u.eksik.length) { const h = el('div', 'fis-hata'); h.setAttribute('role', 'alert'); h.append(el('b', '', K.uyariMetni(u))); const l = el('ul'); u.eksik[0].eksik.slice(0, 5).forEach((x) => l.append(el('li', '', x.ad))); h.append(l); kok.append(h); }
    const f = el('div', 'st-form'); M.sec(f, 'Liste', Object.entries(K.TUR), tur, (v) => { tur = v; ciz(); }); kok.append(f); const d = K.durum(kayit(), tur, donem().id); const r = el('div', 'row kl-donem'); r.append(dugme('‹', 'mini', () => kaydir(-1)), el('b', 'esnek', d.ad), el('b', d.oran === 100 ? 'kl-tam' : '', `%${d.oran}`), dugme('›', 'mini', () => kaydir(1))); kok.append(r);
    const ray = el('div', 'ms-ray'); ray.setAttribute('role', 'progressbar'); ray.setAttribute('aria-valuenow', String(d.oran)); ray.setAttribute('aria-label', 'Tamamlanma'); const dolu = el('i'); dolu.style.width = `${d.oran}%`; ray.append(dolu); kok.append(ray, el('div', 'hint', `${d.tamam} / ${d.toplam} madde tamam`));
    const l = el('div', 'kl-liste'); d.maddeler.forEach((x) => { const s = el('div', 'row kl-madde'); const e = el('label', 'chk esnek'); const c = el('input'); c.type = 'checkbox'; c.checked = x.tamam; c.addEventListener('change', () => yaz(K.isaretle(kayit(), d.id, x.id, c.checked, Date.now()))); e.append(c, el('span', x.tamam ? 'kl-bitti' : '', x.ad)); s.append(e); if (x.ozel) s.append(dugme('Maddeyi Kaldır', 'mini', () => { yaz(K.cikar(kayit(), x.id)); return true; })); l.append(s); }); kok.append(l);
    const y = el('div', 'st-form'); const ad = M.girdi(y, 'Kendi maddeni ekle', '', { ipucu: `${K.TUR[tur]} listede her dönem görünür` }); kok.append(y, dugme('Maddeyi Ekle', '', () => { try { yaz(K.ekle(kayit(), tur, ad.value, M.kimlik('k'))); return true; } catch (e) { return showToast(e.message, 'err'); } }));
  }
  M.altSekme('mevzuat', 'kapanis', 'Kapanış Listesi', (k) => { kok = k; ciz(); }, ciz);
  // Ekrandaki uyarı günde bir kez; görüşme sürerken çıkmaz
  function hatirlat() { const u = rozet(); const b = bugun(); if (!u.eksik.length || isListening || isStarting || liveRequestPending() || store.get('kapanisUyariGun', '') === b) return false; store.set('kapanisUyariGun', b); return showToast(`Kapanış listesi — ${K.uyariMetni(u)} Mevzuat → Kapanış Listesi.`, 'info'); }
  window.KAPANIS_HATIRLAT = hatirlat; setTimeout(hatirlat, 20000); setInterval(hatirlat, 1800000);
})();
