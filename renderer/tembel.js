'use strict';
/* ============================================================
 * Copilot PRO — Tembel yükleme: açılışta gerekmeyen ağır modüller ilk kullanımda yüklenir
 *  • Liste index.html'dedir: <template class="tembel" data-grup="beyan"><script src="renderer/x.js"></script></template>. Şablonun içindeki
 *    betik tarayıcıda çalışmaz ve indirilmez; dosya, grubu ilk kez gerektiğinde burada gerçek bir <script> olarak eklenir (CSP: script-src 'self').
 *    Sıra index.html'deki sıradır. Testler ve telefon derlemesi (scripts/build-pwa.js) aynı etiketleri okur: dosya listesi tek yerdedir.
 *  • Gruplar: beyan (Beyanname/Mizan motoru, KDV-2, kapanış, VUK-TFRS, dönem sonu, Ekstre Mutabakatı, Mizan Farkı, Mali Tablolar,
 *    amortisman, berat ve Kapanış Listesi denetimi) ve
 *    masraf (masraf motoru ve ekranı, toplu e-Fatura XML, Banka Fişleme). Ortak dosya (cari_mutabakat.js) bir kez yüklenir.
 *  • Tetikleyiciler: sekme düğmesine ilk basış (burada yakalanır, yükleme bitince basış yinelenir), sesli komut (renderer/sesli_komut.js,
 *    pwa/mobil.js), Mevzuat → Kapanış Listesi'nin aylık görünümü (renderer/kapanis_liste.js; liste hemen çizilir, grup arkadan gelir). Canlı görüşme hattı bu modüllerin hiçbirini kullanmaz; yükleme yalnız kullanıcı o bölümü açınca olur.
 *  • Telefon sürümünde dosyalar service worker kabuğundadır: çevrimdışıyken de yüklenir.
 * ============================================================ */
(function (root) {
  if (typeof document === 'undefined' || root.TEMBEL) return;
  const PANEL = { beyan: 'beyanBtn', masraf: 'masrafBtn' }; // grup → panelini açan düğme
  const ALT = { mutabakat: 'beyan', mizanfark: 'beyan', malitablo: 'beyan', xml: 'masraf', banka: 'masraf', telefon: 'masraf' }; // alt sekme (modul_arayuz.js) → grup. telefon (telefon_belge.js) açılışta yüklenir ama paneli Masraf grubuyla açılır
  const dosyalar = [];
  try {
    document.querySelectorAll('template.tembel').forEach((t) => {
      const gruplar = String(t.getAttribute('data-grup') || '').split(/\s+/).filter(Boolean); const ic = t.content && typeof t.content.querySelectorAll === 'function' ? [...t.content.querySelectorAll('script[src]')] : [];
      ic.forEach((e) => { const src = String(e.getAttribute('src') || ''); if (/^renderer\/[\w.-]+\.js$/.test(src) && gruplar.length) dosyalar.push({ src, gruplar, tamam: false, soz: null }); });
    });
  } catch { /* şablon okunamıyorsa hiçbir şey tembel değildir: betikler zaten yüklenmiştir */ }
  const grupDosya = (g) => dosyalar.filter((d) => d.gruplar.includes(g));
  const hazir = (g) => grupDosya(g).every((d) => d.tamam);
  function betikYukle(src) {
    return new Promise((coz, red) => { const s = document.createElement('script'); s.src = src; s.async = false; s.onload = () => coz(); s.onerror = () => { s.remove(); red(new Error(`${src} yüklenemedi.`)); }; document.head.appendChild(s); });
  }
  const suren = new Map(); // grup → süren yükleme (aynı anda ikinci istek aynı sözü bekler)
  function yukle(g) {
    if (hazir(g)) return Promise.resolve(true); if (suren.has(g)) return suren.get(g);
    const p = (async () => {
      for (const d of grupDosya(g)) { // sırayla: sonraki dosya öncekinin tanımlarına dayanır
        if (d.tamam) continue; if (!d.soz) d.soz = api.betikYukle(d.src).then(() => { d.tamam = true; }, (e) => { d.soz = null; throw e; }); // hata kalıcı değildir: sonraki istek yeniden dener
        await d.soz;
      }
      return true;
    })(); suren.set(g, p); const birak = () => { if (suren.get(g) === p) suren.delete(g); }; p.then(birak, birak); return p;
  }
  const api = { PANEL, ALT, yukle, hazir, betikYukle, altHazir: (id) => !Object.hasOwn(ALT, id) || hazir(ALT[id]), altIcin: (id) => (Object.hasOwn(ALT, id) ? yukle(ALT[id]) : Promise.resolve(true)), dosyalar: () => dosyalar.map((d) => ({ src: d.src, gruplar: [...d.gruplar], tamam: d.tamam })) };
  root.TEMBEL = api;
  // Sekme düğmesine ilk basış: modül henüz yoksa basış durdurulur, grup yüklenir, sonra aynı basış yinelenir (panelin kendi dinleyicisi artık bağlıdır)
  Object.entries(PANEL).forEach(([g, id]) => {
    const b = document.getElementById(id); if (!b || !grupDosya(g).length) return;
    b.addEventListener('click', (e) => {
      if (hazir(g)) return; e.stopImmediatePropagation(); e.preventDefault();
      yukle(g).then(() => b.click(), (err) => { if (typeof showToast === 'function') showToast(`Bölüm yüklenemedi: ${err.message} Uygulamayı yeniden aç.`, 'err'); });
    }, true);
  });
})(typeof window !== 'undefined' ? window : globalThis);
