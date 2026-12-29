/* ============================================================
 * Copilot PRO — Çoklu mükellef / şirket beyan panosu (Mevzuat → Mükellefler)
 * TAMAMEN YEREL: ağ ve yapay zekâ yok. Bütün şirketlerin beyan ve berat son günleri tek ekranda; her kalem Bekliyor → Hazır → Verildi → Ödendi.
 *  • Son günler tek kaynaktan gelir: vergi_takvimi.js (kanuni gün, VUK md. 18 kaydırması, kayıtlı süre uzatımları). Burada tarih hesaplanmaz
 *  • Pencere: son 60 gün ile önümüzdeki 35 gün. Verilmiş kalem son gününden 10 gün sonra listeden düşer; verilmemiş kalem "gecikmiş" olarak kalır
 *  • Sıra: gecikmişi olan, sonra ≤3 günü kalan, sonra en yakın son günü olan mükellef başta
 *  • Takip başlangıcı (bas): son günü bu tarihten önce olan kalem gösterilmez; yeni eklenen mükellefte geçmiş dönemler "gecikmiş" görünmez
 * Kayıt: store 'mukellefler' → [{ id, ad, tur, berat, yuk[], vkn, bas, not, ts }] · 'mukellefDurum' → { "<mükellef>|<kalem>": { d, ts } }
 *        (hiç dokunulmamış kalem kayıt tutmaz; geri alınan kalem "bekliyor" olarak zamanıyla yazılır ki senkronda öbür cihazdaki eski durum geri gelmesin)
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./vergi_takvimi.js') : root.TAKVIM, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.MUKELLEF = api;
}(typeof self !== 'undefined' ? self : this, function (T, O) {
  'use strict';
  const EN_COK = 200; const EN_COK_DURUM = 6000; const GERI = 60; const ILERI = 35; const BITEN_GUN = 10; const YASAK = /^(?:__proto__|prototype|constructor)$/i;
  const TUR = Object.freeze({ kurum: 'Kurum (Ltd/A.Ş.)', sahis: 'Şahıs işletmesi' }); const BERAT = Object.freeze({ ay: 'Aylık yükleme', uc: 'Geçici vergi bazında', yok: 'e-Defter yok' });
  const YUK = Object.freeze({ kdv1: 'KDV-1', kdv2: 'KDV-2', muhsgk: 'MUHSGK', gecici: 'Geçici vergi', yillik: 'Yıllık beyanname' }); // yillik: kurumlar ya da gelir (mükellef türüne göre)
  const DURUM = Object.freeze({ bekliyor: 'Bekliyor', hazir: 'Hazır', verildi: 'Verildi', odendi: 'Ödendi' }); const SIRA = Object.keys(DURUM); const BITTI = new Set(['verildi', 'odendi']);
  const met = (x, n) => String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n); const yukAnahtari = (tur) => (tur === 'kurumlar' || tur === 'gelir' ? 'yillik' : tur);

  function temiz(x, an) {
    const o = x && typeof x === 'object' ? x : {}; const ad = met(o.ad, 80); if (!ad || YASAK.test(ad)) throw new Error('Mükellefin adını ya da unvanını yaz.');
    const vkn = met(o.vkn, 11); if (vkn && !/^\d{10,11}$/.test(vkn)) throw new Error('VKN 10, TCKN 11 haneli olmalı; bilmiyorsan boş bırak.');
    const yuk = (Array.isArray(o.yuk) ? o.yuk : Object.keys(YUK)).filter((k, i, l) => Object.hasOwn(YUK, k) && l.indexOf(k) === i);
    return { id: met(o.id, 40), ad, tur: Object.hasOwn(TUR, o.tur) ? o.tur : 'kurum', berat: Object.hasOwn(BERAT, o.berat) ? o.berat : 'ay', yuk, vkn, bas: /^\d{4}-\d{2}-\d{2}$/.test(o.bas || '') ? o.bas : '', not: met(o.not, 300), ts: Number(an) || Number(o.ts) || 0 };
  }
  function kaydet(liste, x, an) {
    const l = Array.isArray(liste) ? liste : []; const y = temiz(x, an); if (!y.id) throw new Error('Kayıt kimliği yok.'); const i = l.findIndex((z) => z.id === y.id);
    if (l.some((z) => z.id !== y.id && O.fold(z.ad) === O.fold(y.ad))) throw new Error(`"${y.ad}" adında bir mükellef zaten var.`);
    if (i < 0 && l.length >= EN_COK) throw new Error(`En çok ${EN_COK} mükellef tutulur.`); if (!y.bas) y.bas = i < 0 ? T.bugun(Number(an) || 0) : l[i].bas || ''; return i < 0 ? [...l, y] : l.map((z) => (z.id === y.id ? y : z));
  }
  const anahtar = (mId, kId) => `${mId}|${kId}`;
  const durumOku = (durumlar, mId, kId) => { const e = durumlar && durumlar[anahtar(mId, kId)]; return e && Object.hasOwn(DURUM, e.d) ? e.d : 'bekliyor'; };
  const sonraki = (d) => SIRA[(SIRA.indexOf(d) + 1) % SIRA.length];
  // Yeni harita döner. Sınır aşılırsa en eski değişenler düşer
  function durumKoy(durumlar, mId, kId, d, an) {
    const y = { ...(durumlar && typeof durumlar === 'object' ? durumlar : {}) }; const k = anahtar(mId, kId); if (!Object.hasOwn(DURUM, d)) throw new Error('Durum geçersiz.');
    y[k] = { d, ts: Number(an) || 0 }; const l = Object.entries(y); if (l.length <= EN_COK_DURUM) return y;
    return Object.fromEntries(l.sort((p, q) => (q[1].ts || 0) - (p[1].ts || 0)).slice(0, EN_COK_DURUM));
  }
  // Silinen mükellefin durum kayıtları da gider
  const buda = (durumlar, liste) => { const var_ = new Set((Array.isArray(liste) ? liste : []).map((m) => m.id)); return Object.fromEntries(Object.entries(durumlar && typeof durumlar === 'object' ? durumlar : {}).filter(([k]) => var_.has(k.slice(0, k.indexOf('|')))));
  };

  // Mükellefin penceredeki kalemleri: { ...takvim kalemi, durum, bitti, gecikti, acil }. Pencere verilmezse panonunkidir (son 60, önümüzdeki 35 gün);
  // Ajanda (renderer/ajanda.js) aynı süzgeci kendi ufkuyla kullanır: yükümlülük, berat ve takip başlangıcı kuralı tek yerdedir
  function kalemler(m, durumlar, an, uzatma, { geri = GERI, ileri = ILERI } = {}) {
    const yuk = Array.isArray(m.yuk) ? m.yuk : Object.keys(YUK); // alanı olmayan kayıtta bütün yükümlülükler
    return T.tumu(an, { mukellef: m.tur === 'sahis' ? 'sahis' : 'kurum', berat: m.berat === 'uc' ? 'uc' : 'ay' }, uzatma || {})
      .filter((k) => (k.tur === 'berat' ? m.berat !== 'yok' : yuk.includes(yukAnahtari(k.tur))) && k.kalan >= -geri && k.kalan <= ileri && (!m.bas || k.son >= m.bas))
      .map((k) => { const durum = durumOku(durumlar, m.id, k.id); const bitti = BITTI.has(durum); return { ...k, durum, bitti, gecikti: k.kalan < 0 && !bitti, acil: k.kalan >= 0 && k.kalan <= T.ACIL && !bitti }; })
      .filter((k) => !(k.bitti && k.kalan < -BITEN_GUN)).sort((a, b) => (a.son < b.son ? -1 : a.son > b.son ? 1 : a.ad.localeCompare(b.ad, 'tr')));
  }
  function pano(liste, durumlar, an, uzatma) {
    const l = (Array.isArray(liste) ? liste : []).map((m) => {
      const k = kalemler(m, durumlar, an, uzatma); const acik = k.filter((x) => !x.bitti); const say = { bekleyen: acik.length, acil: k.filter((x) => x.acil).length, gecikmis: k.filter((x) => x.gecikti).length, tamam: k.length - acik.length, hafta: acik.filter((x) => x.kalan >= 0 && x.kalan <= 7).length };
      return { m, kalemler: k, say, ilk: acik[0] || null, ilerleme: k.length ? Math.round(say.tamam * 100 / k.length) : 100 };
    }).sort((a, b) => b.say.gecikmis - a.say.gecikmis || b.say.acil - a.say.acil || ((a.ilk ? a.ilk.son : '9') < (b.ilk ? b.ilk.son : '9') ? -1 : (a.ilk ? a.ilk.son : '9') > (b.ilk ? b.ilk.son : '9') ? 1 : 0) || a.m.ad.localeCompare(b.m.ad, 'tr'));
    const top = (k) => l.reduce((s, x) => s + x.say[k], 0);
    const hafta = l.flatMap((x) => x.kalemler.filter((k) => !k.bitti && k.kalan <= 7).map((k) => ({ m: x.m, k }))).sort((a, b) => (a.k.son < b.k.son ? -1 : a.k.son > b.k.son ? 1 : a.m.ad.localeCompare(b.m.ad, 'tr')));
    return { mukellefler: l, hafta, ozet: { mukellef: l.length, bekleyen: top('bekleyen'), acil: top('acil'), gecikmis: top('gecikmis'), hafta: top('hafta'), riskli: l.filter((x) => x.say.gecikmis || x.say.acil).length } };
  }
  const suz = (p, s) => p.mukellefler.filter((x) => (s === 'gecikmis' ? x.say.gecikmis > 0 : s === 'acil' ? x.say.acil > 0 : s === 'hafta' ? x.say.hafta > 0 || x.say.gecikmis > 0 : true));
  const kalanMetin = (k) => (k.bitti ? DURUM[k.durum] : k.kalan < 0 ? `${-k.kalan} gün gecikti` : T.kalanMetin(k));
  function excelBelge(p, an) {
    const kol = (ad, tur = 'metin') => ({ ad, tur });
    return { ad: `Mükellef Panosu ${T.bugun(an)}`, sayfalar: [
      { ad: 'Yükümlülükler', sutunlar: [kol('Mükellef'), kol('VKN / TCKN'), kol('Tür'), kol('Yükümlülük'), kol('Dönem'), kol('Son gün', 'tarih'), kol('Kalan gün', 'tam'), kol('Durum'), kol('Not')], satirlar: p.mukellefler.flatMap((x) => x.kalemler.map((k) => [x.m.ad, x.m.vkn, TUR[x.m.tur], k.ad, k.donem, k.son, k.kalan, k.gecikti ? 'GECİKTİ' : DURUM[k.durum], k.uzatma ? `Uzatıldı: ${k.uzatma.not || 'elle girildi'}` : ''])) },
      { ad: 'Özet', sutunlar: [kol('Mükellef'), kol('Bekleyen', 'tam'), kol('≤3 gün', 'tam'), kol('Gecikmiş', 'tam'), kol('Tamamlanan', 'tam'), kol('İlerleme', 'yuzde')], satirlar: p.mukellefler.map((x) => [x.m.ad, x.say.bekleyen, x.say.acil, x.say.gecikmis, x.say.tamam, x.ilerleme / 100]), toplam: [1, 2, 3, 4] }] };
  }
  return { TUR, BERAT, YUK, DURUM, EN_COK, GERI, ILERI, temiz, kaydet, anahtar, durumOku, durumKoy, sonraki, buda, kalemler, pano, suz, kalanMetin, excelBelge };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.MUKELLEF && document.getElementById('mevzuatPanel')) (() => {
  const K = window.MUKELLEF; const M = window.MODUL; const { el, dugme } = M; const O = window.FISORTAK; let kok = null; let acik = ''; let suzgec = ''; const GOSTER = 6;
  const liste = () => { const l = store.get('mukellefler', null); return Array.isArray(l) ? l : []; }; const durumlar = () => { const d = store.get('mukellefDurum', null); return d && typeof d === 'object' ? d : {}; }; const uzatma = () => store.get('vergiUzatma', null) || {};
  const panoAl = () => K.pano(liste(), durumlar(), Date.now(), uzatma()); window.MUKELLEF_PANO = panoAl;

  function form(x) {
    const k = el('div', 'st-kart'); const f = el('div', 'st-form'); const ad = M.girdi(f, 'Ad / unvan', x.ad || ''); const vkn = M.girdi(f, 'VKN / TCKN (isteğe bağlı)', x.vkn || ''); vkn.inputMode = 'numeric'; vkn.maxLength = 11;
    const tur = M.sec(f, 'Mükellef türü', Object.entries(K.TUR), x.tur || 'kurum'); const berat = M.sec(f, 'e-Defter beratı', Object.entries(K.BERAT), x.berat || 'ay'); const bas = M.girdi(f, 'Takip başlangıcı', x.bas || window.TAKVIM.bugun(Date.now()), { tip: 'date', not: 'Son günü bu tarihten önce olan dönemler listeye girmez.' }); const not = M.girdi(f, 'Not', x.not || '', { tip: 'uzun' });
    const y = el('div', 'sn-bolum'); const kutu = {}; Object.entries(K.YUK).forEach(([a, etiket]) => { const l = el('label', 'chk'); const c = el('input'); c.type = 'checkbox'; c.checked = !x.yuk || x.yuk.includes(a); kutu[a] = c; l.append(c, ` ${etiket}`); y.append(l); });
    const r = el('div', 'row'); r.append(dugme('Mükellefi Kaydet', 'primary', () => { try { store.set('mukellefler', K.kaydet(liste(), { id: x.id || M.kimlik('m'), ad: ad.value, vkn: vkn.value.trim(), tur: tur.value, berat: berat.value, bas: bas.value, not: not.value, yuk: Object.keys(kutu).filter((a) => kutu[a].checked) }, Date.now())); } catch (e) { return showToast(e.message, 'err'); } acik = ''; ciz(); return showToast('Mükellef kaydedildi.', 'ok'); }), dugme('Kapat', '', () => { acik = ''; ciz(); return true; }));
    if (x.id) { const s = el('button', 'warn', 'Mükellefi Sil'); s.type = 'button'; armConfirm(s, 'Mükellefi Sil', () => { const l = liste().filter((z) => z.id !== x.id); store.merge({ mukellefler: l, mukellefDurum: K.buda(durumlar(), l) }); acik = ''; ciz(); }); r.append(s); }
    k.append(f, el('div', 'st-alt', 'Yükümlülükler'), y, r); return k;
  }
  function kalemSatiri(m, k) {
    const s = el('div', `mk-kalem${k.gecikti ? ' mk-gec' : k.acil ? ' mk-acil' : ''}`); const sol = el('div', 'mk-ad'); sol.append(el('b', '', k.ad), el('span', 'hint', ` ${k.donem}`)); const b = el('button', `ms-durum mk-${k.durum}`); b.type = 'button'; b.textContent = K.DURUM[k.durum]; b.title = 'Tıkla: Bekliyor → Hazır → Verildi → Ödendi';
    b.addEventListener('click', () => { store.set('mukellefDurum', K.durumKoy(durumlar(), m.id, k.id, K.sonraki(k.durum), Date.now())); ciz(); });
    s.append(sol, el('span', 'tk-tarih', O.gunTr(k.son)), el('span', 'mk-kalan', K.kalanMetin(k)), b); return s;
  }
  function kart(x) {
    const c = el('article', `tk-kalem${x.say.gecikmis ? ' tk-acil' : ''}`); const u = el('div', 'tk-ust'); u.append(el('b', '', x.m.ad), el('span', 'tk-kalan', x.say.gecikmis ? `${x.say.gecikmis} gecikmiş` : x.say.acil ? `${x.say.acil} acil` : x.ilk ? K.kalanMetin(x.ilk) : 'Tamam')); c.append(u);
    c.append(el('div', 'hint', [K.TUR[x.m.tur], x.m.vkn, `${x.say.tamam} / ${x.kalemler.length} tamam`].filter(Boolean).join(' · '))); if (x.m.not) c.append(el('div', 'bv-not', x.m.not.slice(0, 160)));
    const acikK = x.kalemler.filter((k) => !k.bitti); const biten = x.kalemler.filter((k) => k.bitti); [...acikK, ...biten].slice(0, GOSTER).forEach((k) => c.append(kalemSatiri(x.m, k))); const kalan = x.kalemler.length - GOSTER; if (kalan > 0) c.append(el('div', 'hint', `+${kalan} kalem daha: tamamı Excel dosyasında.`));
    if (!x.kalemler.length) c.append(el('div', 'hint', 'Bu pencerede yükümlülük yok.')); c.append(dugme('Mükellefi Düzenle', '', () => { acik = x.m.id; ciz(); return true; })); return c;
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const p = panoAl(); const o = p.ozet;
    kok.append(el('div', 'hint', 'Bütün şirketlerin beyan ve berat son günleri tek ekranda. Son günler Vergi Takvimi ile aynı motordan gelir (tatil kaydırması ve kayıtlı uzatmalar dahil). Durum düğmesine basarak ilerlet.'));
    if (o.mukellef) kok.append(M.ozet([['Mükellef', String(o.mukellef)], ['Bu hafta', String(o.hafta), o.hafta ? 'ms-uyar' : ''], [`Acil (≤${window.TAKVIM.ACIL} gün)`, String(o.acil), o.acil ? 'ms-uyar' : ''], ['Gecikmiş', String(o.gecikmis), o.gecikmis ? 'ms-kotu' : 'ms-iyi']]));
    const c = el('div', 'by-cip'); [['', 'Tümü'], ['gecikmis', `Gecikmiş ${o.gecikmis}`], ['acil', `Acil ${o.acil}`], ['hafta', `Bu hafta ${o.hafta}`]].forEach(([a, ad]) => { const b = el('button', '', ad); b.type = 'button'; b.setAttribute('aria-pressed', String(a === suzgec)); b.addEventListener('click', () => { suzgec = a; ciz(); }); c.append(b); });
    const r = el('div', 'row'); r.append(dugme('Yeni Mükellef', 'primary', () => { acik = 'yeni'; ciz(); return true; })); if (o.mukellef) r.append(dugme('Mükellef Panosu (.xlsx)', 'teal', (e) => M.indir('xlsx-write', K.excelBelge(panoAl(), Date.now()), e.currentTarget))); kok.append(c, r); if (acik === 'yeni') kok.append(form({}));
    const l = K.suz(p, suzgec); if (!l.length) kok.append(el('div', 'bos', o.mukellef ? 'Bu süzgece uyan mükellef yok.' : 'Henüz mükellef yok. "Yeni Mükellef" ile takip ettiğin şirketleri ekle.'));
    const g = el('div', 'tk-liste'); l.forEach((x) => g.append(acik === x.m.id ? form(x.m) : kart(x))); kok.append(g);
  }
  M.altSekme('mevzuat', 'mukellef', 'Mükellefler', (k) => { kok = k; ciz(); }, ciz);
})();
