'use strict';
/* ============================================================
 * Gecikme eğilimi (29.12.2026) — canlı cevap sürelerinin gün gün özeti.
 * Gecikme panosu (ozellikler.js) yalnız açık oturumu gösterir ve diske yazmaz. Burada her cevabın YALNIZ süreleri 100 ms'lik kovalara
 * sayılır: soru, cevap, şirket ya da model adı saklanmaz; 60 günden eski günler silinir. Ayar değişikliğinin (hız, model, ses kaynağı)
 * gerçekten işe yarayıp yaramadığı günler arasında karşılaştırılabilsin diye vardır. Ağ ve model çağrısı yoktur.
 *  ekle(gunluk, kayit) → yeni günlük tablo (kayit: ozellikler.js recordLatency girdisi)
 *  ozet(gunluk, { gun }) → gün gün [{ gun, n, hata, ilk, ilkP90, stt, model, spec }] (süreler ms; medyanlar kova ortası, ilkP90 kovanın ÜST sınırı:
 *    "10 cevaptan 9'u şunun altında" demek doğru olsun diye; spec: ön-hazır yüzdesi)
 *  toplam(gunluk, { gun }) → son N günün tek satırlık toplamı · satir(gunluk) → Ayarlar'daki özet cümlesi · grafik(gunluk) → grafik.js verisi
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GECIKME = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const KOVA_MS = 100;   // kova genişliği
  const KOVA = 60;       // 0–5,9 sn; son kova "5,9 sn ve üstü"
  const GUN_MAX = 60;
  const GUN = 86400000;
  const iki = (n) => String(n).padStart(2, '0');
  // Kullanıcının yerel günü: gece yarısını geçen görüşme iki güne bölünür
  const gunAnahtari = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`; };
  const tam = (v) => (Number.isInteger(v) && v >= 0 && v <= 1e6 ? v : 0);
  const kova = (a) => (Array.isArray(a) ? a.slice(0, KOVA).map(tam) : []);
  const nesne = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

  function temizle(gunluk) {
    const out = {};
    Object.keys(nesne(gunluk) ? gunluk : {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && nesne(gunluk[k])).sort().slice(-GUN_MAX)
      .forEach((k) => { const y = gunluk[k]; out[k] = { n: tam(y.n), hata: tam(y.hata), spec: tam(y.spec), ilk: kova(y.ilk), stt: kova(y.stt), model: kova(y.model) }; });
    return out;
  }
  function say(dizi, ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    const i = Math.min(KOVA - 1, Math.floor(ms / KOVA_MS));
    while (dizi.length <= i) dizi.push(0);
    dizi[i]++;
  }
  function ekle(gunluk, kayit, simdi = Date.now()) {
    const g = temizle(gunluk);
    if (!nesne(kayit)) return g;
    const k = gunAnahtari(Number.isFinite(kayit.ts) ? kayit.ts : simdi);
    const r = g[k] || { n: 0, hata: 0, spec: 0, ilk: [], stt: [], model: [] };
    r.n++;
    if (kayit.failed) r.hata++;
    else {
      if (kayit.spec) r.spec++;
      say(r.ilk, kayit.first); say(r.stt, kayit.stt); say(r.model, kayit.modelTTFT);
    }
    g[k] = r;
    const sinir = gunAnahtari(simdi - GUN_MAX * GUN);
    Object.keys(g).forEach((x) => { if (x < sinir) delete g[x]; });
    return g;
  }
  // Kovalardan yüzdelik. ust: false → kovanın ortası (en iyi tahmin, ±50 ms); true → kovanın üst sınırı ("şunun altında" demek için)
  function yuzdelik(dizi, p, ust = false) {
    const n = dizi.reduce((a, b) => a + b, 0);
    if (!n) return null;
    const hedef = Math.max(1, Math.ceil(p / 100 * n));
    let s = 0;
    for (let i = 0; i < dizi.length; i++) { s += dizi[i]; if (s >= hedef) return i * KOVA_MS + (ust ? KOVA_MS : KOVA_MS / 2); }
    return null;
  }
  const birlestir = (a, b) => { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) out.push((a[i] || 0) + (b[i] || 0)); return out; };
  const satirOf = (gun, r) => {
    const basarili = Math.max(0, r.n - r.hata);
    return { gun, n: r.n, hata: r.hata, ilk: yuzdelik(r.ilk, 50), ilkP90: yuzdelik(r.ilk, 90, true), stt: yuzdelik(r.stt, 50), model: yuzdelik(r.model, 50), spec: basarili ? Math.round(r.spec / basarili * 100) : 0 };
  };
  function ozet(gunluk, { gun = 14, simdi = Date.now() } = {}) {
    const g = temizle(gunluk);
    const sinir = gunAnahtari(simdi - (gun - 1) * GUN);
    return Object.keys(g).filter((k) => k >= sinir && g[k].n > 0).sort().map((k) => satirOf(k, g[k]));
  }
  function toplam(gunluk, { gun = 7, simdi = Date.now() } = {}) {
    const g = temizle(gunluk);
    const sinir = gunAnahtari(simdi - (gun - 1) * GUN);
    const t = { n: 0, hata: 0, spec: 0, ilk: [], stt: [], model: [] };
    Object.keys(g).filter((k) => k >= sinir).forEach((k) => { const r = g[k]; t.n += r.n; t.hata += r.hata; t.spec += r.spec; t.ilk = birlestir(t.ilk, r.ilk); t.stt = birlestir(t.stt, r.stt); t.model = birlestir(t.model, r.model); });
    return satirOf(`son ${gun} gün`, t);
  }
  // Yuvarlama tam sayı üzerinden yapılır: 1450 ms her zaman "1,5 sn" (1.45.toFixed(1) kayan nokta yüzünden "1.4" verir)
  const ms = (v) => (v === null || v === undefined ? '–' : v >= 1000 ? `${(Math.round(v / 100) / 10).toFixed(1).replace('.', ',')} sn` : `${Math.round(v)} ms`);
  // Son kova "5,9 sn ve üstü"nü tutar: oraya düşen değerin gerçeği bilinmez, alt sınırı söylenir
  const SON = (KOVA - 1) * KOVA_MS;
  const sure = (v) => (v !== null && v !== undefined && v >= SON ? `${ms(SON)} üstü` : ms(v));
  function satir(gunluk, simdi = Date.now()) {
    const bugun = ozet(gunluk, { gun: 1, simdi })[0];
    const hafta = toplam(gunluk, { gun: 7, simdi });
    if (!hafta.n) return 'Gecikme: henüz ölçüm yok. Canlı cevaplar geldikçe gün gün birikir (yalnız süreler saklanır).';
    const parca = [];
    if (hafta.ilk === null) return `Gecikme: son 7 günde ${hafta.n} cevabın hiçbiri tamamlanmadı (${hafta.hata} hata).`;
    if (bugun) parca.push(`bugün ${sure(bugun.ilk)} (${bugun.n} cevap)`);
    parca.push(`son 7 gün ${sure(hafta.ilk)}, ${hafta.ilkP90 > SON ? `10 cevaptan en az 1'i ${ms(SON)}'den uzun` : `10 cevaptan 9'u ${ms(hafta.ilkP90)} altında`}`);
    return `İlk görünüm (medyan): ${parca.join(' · ')} · ön-hazır %${hafta.spec}${hafta.hata ? ` · ${hafta.hata} hata` : ''}`;
  }
  function grafik(gunluk, { gun = 14, simdi = Date.now() } = {}) {
    const l = ozet(gunluk, { gun, simdi }).filter((x) => x.ilk !== null);
    if (l.length < 2) return null;
    return { tur: 'cizgi', baslik: `İlk görünüme kadar geçen süre (ms) · son ${l.length} gün`, etiketler: l.map((x) => `${x.gun.slice(8)}.${x.gun.slice(5, 7)}`),
      seriler: [{ ad: 'Medyan', degerler: l.map((x) => x.ilk) }, { ad: '10 cevaptan 9’u', degerler: l.map((x) => x.ilkP90) }, { ad: 'Ses algılama (STT)', degerler: l.map((x) => x.stt) }] };
  }

  return { ekle, ozet, toplam, satir, grafik, temizle, yuzdelik, gunAnahtari, ms, KOVA_MS, KOVA, GUN_MAX };
}));

/* ---------- Arayüz: Ayarlar'daki özet ve gecikme panosundaki eğilim (app.js ve ozellikler.js'ten sonra) ---------- */
(() => {
  if (typeof document === 'undefined' || typeof $ !== 'function' || typeof store === 'undefined' || typeof window === 'undefined' || !window.GECIKME) return;
  const G = window.GECIKME;
  const ANAHTAR = 'gecikmeGunluk';
  const ozetEl = $('gecikmeOzet'); const grafikEl = $('gecikmeGrafik'); const panoEl = $('latGecmis'); const silBtn = $('gecikmeSilBtn');
  const gorunur = (id) => { const e = $(id); return !!e && e.style.display === 'flex'; };
  function grafikYaz(kutu, veri) {
    if (!kutu) return;
    kutu.textContent = '';
    const g = veri && window.GRAFIK ? window.GRAFIK.ciz(veri) : null;
    if (g) kutu.appendChild(g);
  }
  function ciz() {
    const gunluk = store.get(ANAHTAR, {});
    if (ozetEl) ozetEl.textContent = G.satir(gunluk);
    if (silBtn) silBtn.disabled = !G.toplam(gunluk, { gun: G.GUN_MAX }).n;
    if (gorunur('settings')) grafikYaz(grafikEl, G.grafik(gunluk));
    if (panoEl && gorunur('latPanel')) {
      panoEl.textContent = '';
      const l = G.ozet(gunluk, { gun: 14 });
      if (l.length) {
        const bas = document.createElement('div'); bas.className = 'hint'; bas.textContent = `Önceki günlerle karşılaştırma (yalnız süreler saklanır): ${G.satir(gunluk)}`;
        panoEl.appendChild(bas);
        const g = G.grafik(gunluk); const svg = g && window.GRAFIK ? window.GRAFIK.ciz(g) : null;
        if (svg) panoEl.appendChild(svg);
      }
    }
  }
  // ozellikler.js recordLatency her canlı cevaptan sonra çağırır (cevap ekrana geldikten sonra; canlı akışı bekletmez)
  window.gecikmeKaydi = (kayit) => {
    try { store.set(ANAHTAR, G.ekle(store.get(ANAHTAR, {}), kayit)); ciz(); } catch (err) { console.warn('[Gecikme eğilimi]', err && err.message); }
  };
  if (silBtn) silBtn.onclick = () => { store.set(ANAHTAR, {}); ciz(); showToast('Gecikme geçmişi silindi.', 'info'); };
  for (const id of ['settingsBtn', 'latStatus']) { const e = $(id); if (e && typeof e.addEventListener === 'function') e.addEventListener('click', () => setTimeout(ciz, 0)); }

  ciz();
})();
