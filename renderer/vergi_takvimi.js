/* ============================================================
 * Copilot PRO — Vergi takvimi ve geri sayım (Mevzuat → Vergi Takvimi)
 *  • Kanuni gün: tr_muhasebe_2026.js BEYAN.gun · Kaydırma (hafta sonu, resmî tatil; VUK md. 18): yalnız hesap.js nextBusinessDay
 *  • e-Defter beratı (1 Sıra No.lu Tebliğ 4.3.4; 5 Sıra No.lu Tebliğ ile 1.1.2025'ten beri): aylıkta izleyen 4. ayın, geçici vergi bazında beyan ayını
 *    izleyen ayın 10'u (gelir vergisi mükellefi) ya da 14'ü (kurum); hesap döneminin son ayında yıllık beyan ayını izleyen ayın aynı günü
 *  • Süre uzatımı yalnız resmî bağlantılı ve yürürlükteki duyurudan ya da elle girilir; notuyla birlikte saklanır, geri alınabilir
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(dugum ? require('./hesap.js') : root.HESAP, dugum ? require('./tr_muhasebe_2026.js') : root.TR_MUHASEBE_2026, dugum ? require('./fis_ortak.js') : root.FISORTAK);
  if (dugum) module.exports = api; else root.TAKVIM = api;
}(typeof self !== 'undefined' ? self : this, function (HES, MUH, O) {
  'use strict';
  const GUN = 86400000; const G = MUH.BEYAN.gun; const ACIL = 3;
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']; const HAFTA = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const iso = (d) => d.toISOString().slice(0, 10); const gun = (s) => new Date(`${s}T00:00:00Z`); const ek = (s, n) => iso(new Date(gun(s).getTime() + n * GUN)); const iki = (n) => String(n).padStart(2, '0');
  const bugun = (an) => iso(new Date(an + 3 * 3600000)); // Türkiye saati
  const kaydir = (s) => iso(HES.nextBusinessDay(gun(s))); // tek kaynak: hesap.js
  const tarih = (y, m, g) => iso(new Date(Date.UTC(y, m - 1, Math.min(g, new Date(Date.UTC(y, m, 0)).getUTCDate())))); // ay sonunu aşan gün ayın son günüdür; taşan ay yılı ilerletir
  const TUR = Object.freeze({ kdv1: 'KDV-1', kdv2: 'KDV-2', muhsgk: 'MUHSGK', berat: 'e-Defter beratı', gecici: 'Geçici vergi', kurumlar: 'Kurumlar vergisi', gelir: 'Gelir vergisi' });

  function donemler(b, o) { // bugünden geriye 9 ay, ileriye 5 ay
    const [y, m] = b.split('-').map(Number); const l = []; const sahis = o.mukellef === 'sahis'; const bg = sahis ? 10 : 14;
    const ekle = (tur, id, donem, yasal) => l.push({ id: `${tur}:${id}`, tur, ad: TUR[tur], donem, yasal });
    for (let i = -9; i <= 5; i++) {
      const d = new Date(Date.UTC(y, m - 1 + i, 1)); const Y = d.getUTCFullYear(); const M = d.getUTCMonth() + 1; const id = `${Y}-${iki(M)}`; const ad = `${AY[M - 1]} ${Y}`; const c = Math.ceil(M / 3);
      ['kdv2', 'muhsgk', 'kdv1'].forEach((t) => ekle(t, id, ad, tarih(Y, M + 1, G[t])));
      if (o.berat !== 'uc') ekle('berat', id, ad, M === 12 ? tarih(Y + 1, sahis ? 4 : 5, bg) : tarih(Y, M + 4, bg));
      if (M % 3 === 0) {
        ekle('gecici', `${Y}-${c}`, `${Y} ${c}. dönem`, tarih(Y, M + 2, G.gecici));
        if (o.berat === 'uc') ekle('berat', `${Y}-c${c}`, `${Y} ${c}. dönem`, c === 4 ? tarih(Y + 1, sahis ? 4 : 5, bg) : tarih(Y, M + 3, bg));
      }
    }
    [y - 1, y].forEach((Y) => (sahis ? ekle('gelir', String(Y), `${Y} yılı`, tarih(Y + 1, 3, 31)) : ekle('kurumlar', String(Y), `${Y} yılı`, tarih(Y + 1, 4, 30)))); return l;
  }
  const gecerliUzatma = (u) => !!u && typeof u === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(u.tarih || '');
  function tamamla(k, uzatma, b) {
    const hesap = kaydir(k.yasal); const u = gecerliUzatma(uzatma && uzatma[k.id]) && uzatma[k.id].tarih > hesap ? uzatma[k.id] : null; const son = u ? kaydir(u.tarih) : hesap; const kalan = Math.round((gun(son) - gun(b)) / GUN);
    return { ...k, hesap, son, gunAd: HAFTA[gun(son).getUTCDay()], kalan, acil: kalan >= 0 && kalan <= ACIL, kaydi: hesap !== k.yasal, uzatma: u, planlama: Number(son.slice(0, 4)) >= 2027, tatilBilinir: Number(son.slice(0, 4)) <= 2027, yarimGun: HES.HALF_DAYS.has(son) };
  }
  const ADET = { kdv1: 2, kdv2: 2, muhsgk: 2, berat: 2, gecici: 1, kurumlar: 1, gelir: 1 };
  // Yaklaşan son günler, en yakını başta
  function liste(an, o = {}, uzatma = {}) {
    const b = bugun(an); const say = {}; return donemler(b, o).map((k) => tamamla(k, uzatma, b)).filter((k) => k.kalan >= 0).sort((x, y) => (x.son < y.son ? -1 : x.son > y.son ? 1 : x.ad.localeCompare(y.ad, 'tr'))).filter((k) => { say[k.tur] = (say[k.tur] || 0) + 1; return say[k.tur] <= ADET[k.tur] || k.uzatma; });
  }
  // Uzatma için aday: süresi son 10 günde dolmuş kalemler de alınır (sirküler çoğu kez son gün ya da ertesinde çıkar)
  const adaylar = (an, o, uzatma) => { const b = bugun(an); return donemler(b, o || {}).map((k) => tamamla(k, uzatma, b)).filter((k) => k.kalan >= -10); };
  // Bütün dönemler (geçmiş 9 ay, gelecek 5 ay), süzülmeden: mükellef panosu ve nakit projeksiyonu kendi penceresini seçer
  const tumu = (an, o, uzatma) => { const b = bugun(an); return donemler(b, o || {}).map((k) => tamamla(k, uzatma, b)); };
  const kalanMetin = (k) => (k.kalan === 0 ? 'Bugün son gün' : k.kalan === 1 ? 'Yarın son gün' : `${k.kalan} gün kaldı`);

  /* ---------- Mevzuat duyurusundan süre uzatımı ---------- */
  const DESEN = [['berat', /berat|e[- ]?defter|elektronik defter/], ['gecici', /gecici vergi/], ['kurumlar', /kurumlar vergisi/], ['gelir', /yillik gelir vergisi/], ['muhsgk', /muhtasar|muhsgk|prim hizmet/], ['kdv2', /kdv[- ]?2|2 (?:no|numara)|sorumlu sifat/], ['kdv1', /kdv[- ]?1|katma deger|\bkdv\b(?![- ]?2)/]];
  const trTarih = (s) => { const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(String(s || '')); if (!m) return ''; const t = `${m[3]}-${iki(m[2])}-${iki(m[1])}`; return iso(gun(t)) === t ? t : ''; };
  const uzatimMi = (m) => !!m && !!trTarih(m.son) && /uzat|ertele/.test(O.fold(`${m.baslik} ${m.ozet}`)) && !/(?:beyanname|berat|odeme)[^.]{0,40}uzatilma(?:di|mis|yacak)/.test(O.fold(m.ozet));
  /* madde → { uygun, neden, tarih, kalemler }. Taslak, statüsü belirsiz ya da resmî bağlantısı olmayan duyuru takvimi değiştiremez */
  function uzatmaBul(m, aday) {
    if (!uzatimMi(m)) return null; const t = trTarih(m.son); const metin = O.fold(`${m.baslik} ${m.ozet}`); const turler = DESEN.filter(([, re]) => re.test(metin)).map((x) => x[0]);
    const aylar = AY.map((a, i) => [O.fold(a), i + 1]).filter(([a]) => new RegExp(`\\b${a}\\b`).test(metin)).map((x) => x[1]);
    const kalemler = turler.flatMap((tur) => {
      const l = aday.filter((k) => k.tur === tur && k.hesap < t && gun(t) - gun(k.hesap) <= 75 * GUN); if (!l.length) return [];
      const d = l.filter((k) => /^\w+:\d{4}-\d{2}$/.test(k.id) && aylar.includes(Number(k.id.slice(-2)))); if (d.length) return d; return [l.sort((x, y) => (x.hesap < y.hesap ? 1 : -1))[0]]; // dönem yazmıyorsa yeni tarihten önceki son dönem
    });
    const neden = m.statu !== 'yururlukte' ? 'Duyuru yürürlükte görünmüyor; takvim değiştirilmez.' : !m.link ? 'Resmî bağlantı yok; önce resmî sayfadan doğrula.' : !kalemler.length ? 'Bu duyuruya uyan takvim satırı bulunamadı; tarihi elle gir.' : '';
    return { uygun: !neden, neden, tarih: t, kalemler };
  }
  const uzatmaKoy = (uzatma, kalemler, { tarih: t, not, link = '', an }) => { const y = { ...uzatma }; kalemler.forEach((k) => { if (t > k.hesap) y[k.id] = { tarih: t, not: String(not || '').slice(0, 240), link: String(link).slice(0, 500), ts: an }; }); return y; };
  // Günde bir kez: bugün için daha önce uyarı verilmediyse ≤3 gün kalanlar
  const bildirimGerek = (l, b, sonGun) => (sonGun === b ? [] : l.filter((k) => k.acil));
  const bildirimMetni = (l) => l.slice(0, 4).map((k) => `${k.ad} (${k.donem}): ${O.gunTr(k.son)}, ${kalanMetin(k).toLocaleLowerCase('tr-TR')}`).join(' · ') + (l.length > 4 ? ` (+${l.length - 4})` : '');
  return { TUR, ACIL, bugun, liste, adaylar, tumu, kalanMetin, uzatimMi, uzatmaBul, uzatmaKoy, bildirimGerek, bildirimMetni, trTarih, ek };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('mevzuatPanel')) (() => {
  const T = window.TAKVIM; const M = window.MODUL; const { el, dugme } = M; let kok = null;
  const ayar = () => ({ mukellef: 'kurum', berat: 'ay', ...(store.get('takvimAyar', null) || {}) }); const uzatma = () => store.get('vergiUzatma', null) || {}; const nesne = (k) => { const v = store.get(k, null); return v && typeof v === 'object' ? v : {}; };
  const duyurular = () => { const d = nesne('mevzuatTakip'); return ['kritik', 'haftalik'].flatMap((t) => ((d[t] && !d[t].aramasiz && d[t].maddeler) || [])).filter(T.uzatimMi); };

  function uygula(m) {
    const s = T.uzatmaBul(m, T.adaylar(Date.now(), ayar(), uzatma())); if (!s || !s.uygun) return showToast(s ? s.neden : 'Bu duyuruda süre uzatımı bulunamadı.', 'err');
    store.set('vergiUzatma', T.uzatmaKoy(uzatma(), s.kalemler, { tarih: s.tarih, not: m.baslik, link: m.link, an: Date.now() })); ciz();
    return showToast(`Takvim güncellendi: ${s.kalemler.map((k) => `${k.ad} ${k.donem}`).join(', ')} → ${window.FISORTAK.gunTr(s.tarih)}.`, 'ok');
  }
  // mevzuat.js duyuru kartının altına koyar
  window.TAKVIM_UZATMA = { dugme(m) { if (!T.uzatimMi(m)) return null; const s = T.uzatmaBul(m, T.adaylar(Date.now(), ayar(), uzatma())); const r = el('div', 'row'); if (s.uygun) r.append(dugme('Takvimi Güncelle', 'primary', () => uygula(m)), el('span', 'hint', s.kalemler.map((k) => `${k.ad} ${k.donem}`).join(', '))); else r.append(el('span', 'hint', `Takvim: ${s.neden}`)); return r; } };

  function kart(k) {
    const c = el('article', `tk-kalem${k.acil ? ' tk-acil' : ''}`); const u = el('div', 'tk-ust'); const sol = el('div'); sol.append(el('b', '', k.ad), el('span', 'hint', ` ${k.donem}`)); u.append(sol, el('b', 'tk-kalan', T.kalanMetin(k))); c.append(u);
    c.append(el('div', 'tk-tarih', `${window.FISORTAK.gunTr(k.son)} ${k.gunAd}`)); if (k.kaydi && !k.uzatma) c.append(el('div', 'hint', `Kanuni gün ${window.FISORTAK.gunTr(k.yasal)}; tatil nedeniyle kaydı (VUK md. 18).`));
    if (k.uzatma) { const r = el('div', 'row'); r.append(el('span', 'st-rozet bad esnek', `Uzatıldı (önceki ${window.FISORTAK.gunTr(k.hesap)}): ${k.uzatma.not || 'elle girildi'}`), dugme('Uzatmayı Kaldır', 'mini', () => { const y = { ...uzatma() }; delete y[k.id]; store.set('vergiUzatma', y); ciz(); return true; })); c.append(r); }
    if (k.yarimGun) c.append(el('div', 'hint', 'O gün öğleden sonra resmî tatil; öğleden önce ver.')); if (!k.tatilBilinir) c.append(el('div', 'hint', 'Bu yılın tatil listesi uygulamada yok; yalnız hafta sonu dikkate alındı.')); return c;
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const a = ayar(); const l = T.liste(Date.now(), a, uzatma()); const f = el('div', 'st-form');
    const deg = (k) => (v) => { store.set('takvimAyar', { ...ayar(), [k]: v }); ciz(); }; M.sec(f, 'Mükellef', [['kurum', 'Kurum (Ltd/A.Ş.)'], ['sahis', 'Şahıs işletmesi']], a.mukellef, deg('mukellef')); M.sec(f, 'e-Defter beratı', [['ay', 'Aylık yükleme'], ['uc', 'Geçici vergi bazında']], a.berat, deg('berat')); kok.append(f);
    const acil = l.filter((k) => k.acil); if (acil.length) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'status'); u.append(el('b', '', `Son ${T.ACIL} gün: ${acil.length} yükümlülük`)); kok.append(u); }
    duyurular().forEach((m) => { const s = T.uzatmaBul(m, T.adaylar(Date.now(), a, uzatma())); if (!s || (s.uygun && s.kalemler.every((k) => uzatma()[k.id] && uzatma()[k.id].tarih === s.tarih))) return; const c = el('div', 'st-kart'); c.append(el('div', 'st-alt', 'Mevzuatta süre uzatımı bulundu'), el('div', '', m.baslik), window.TAKVIM_UZATMA.dugme(m)); kok.append(c); });
    const g = el('div', 'tk-liste'); l.forEach((k) => g.append(kart(k))); kok.append(g);
    const d = el('details'); d.append(el('summary', '', 'Uzatmayı elle gir')); const df = el('div', 'st-form'); const aday = T.adaylar(Date.now(), a, uzatma()); let sec = aday[0] ? aday[0].id : ''; M.sec(df, 'Yükümlülük', aday.map((k) => [k.id, `${k.ad} · ${k.donem}`]), sec, (v) => { sec = v; }); const t = M.girdi(df, 'Yeni son gün', '', { tip: 'date' }); const n = M.girdi(df, 'Dayanak / not', '', { ipucu: 'Sirküler numarası' });
    d.append(df, dugme('Uzatmayı Kaydet', '', () => { const k = aday.find((x) => x.id === sec); if (!k || !t.value || t.value <= k.hesap) return showToast('Hesaplanan son günden sonraki bir tarih seç.', 'err'); store.set('vergiUzatma', T.uzatmaKoy(uzatma(), [k], { tarih: t.value, not: n.value.trim(), an: Date.now() })); ciz(); return showToast('Uzatma takvime işlendi.', 'ok'); })); kok.append(d);
    kok.append(el('div', 'hint', 'Son günler VUK md. 18’e göre hesaplanır. 1–20 Temmuz mali tatili ve GİB’in özel uzatmalarını ayrıca doğrula. Bilgisayarda "Duyurular" sekmesindeki bildirim açıksa ≤3 gün kala günde bir kez uyarı gelir; dinleme sürerken gelmez.'));
  }
  M.altSekme('mevzuat', 'takvim', 'Vergi Takvimi', (k) => { kok = k; ciz(); }, ciz);

  /* ---------- Masaüstü uyarısı: günde bir kez, dinleme sürerken asla (ana süreç de ayrıca denetler) ---------- */
  let gonderiliyor = false; let sonBildirim = 0;
  async function uyar() {
    if (gonderiliyor || !window.electronAPI || isListening || isStarting || liveRequestPending() || !nesne('mevzuatTakip').bildirim) return false; const b = T.bugun(Date.now()); const l = T.bildirimGerek(T.liste(Date.now(), ayar(), uzatma()), b, store.get('takvimBildirimGun', '')); if (!l.length) return false; gonderiliyor = true;
    try { const oldu = await bridge.invoke('bildirim-gonder', { baslik: `Vergi takvimi: ${l.length} yükümlülüğün süresi doluyor`, metin: T.bildirimMetni(l) }).catch(() => false); if (oldu) { store.set('takvimBildirimGun', b); sonBildirim = Date.now(); } return !!oldu; } finally { gonderiliyor = false; }
  }
  window.TAKVIM_UYAR = uyar; setInterval(uyar, 600000); setTimeout(uyar, 45000);
  bridge.on('mevzuat-ac', () => { if (Date.now() - sonBildirim < 6 * 3600000 && sonBildirim) { sonBildirim = 0; M.ac('mevzuat', 'takvim'); } }); // takvim bildirimine tıklandı
})();
