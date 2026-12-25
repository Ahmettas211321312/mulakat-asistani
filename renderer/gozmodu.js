'use strict';
/* ============================================================
 * Canlı ekran yardımları (app.js'ten sonra yüklenir). İkisi de yereldir: ağ ya da model çağrısı yoktur.
 *  1) Kurtarma çubuğu: kurtarici.js'in bulduğu düzeltme cümlesini 8 sn gösterir, tek tıkla kapanır.
 *     Yalnız "Ses: Çift" modunda çalışır; tek mikrofonda konuşan ayrılamadığı için kapalıdır.
 *  2) Göz Teması şeridi: masaüstünde pencereyi ana süreç ekranın alt ortasına alır (goz-modu kanalı), burada yalnız görünüm değişir.
 *     Taşıma tutamacı index.html'deki .goz stilleriyle çalışır. window.electronAPI yoksa (PWA) pencere işlemi yapılmaz,
 *     yalnız altta kompakt şerit görünümü açılır.
 * Dosya yüklenmezse app.js'teki isteğe bağlı çağrılar sessizce atlanır; canlı akış etkilenmez.
 * ============================================================ */
(() => {
  /* ---------- 1) Cümle Kurtarıcı çubuğu ---------- */
  const K = (typeof window !== 'undefined' && window.KURTARICI) || null;
  const cubuk = $('kurtarma');
  const izle = K && cubuk ? K.izleyici() : null;
  let cubukSaat = null;
  function cubukKapat() {
    clearTimeout(cubukSaat);
    cubukSaat = null;
    if (cubuk) cubuk.classList.remove('acik');
  }
  // Şeritte tek satırdır: dar gelirse kesilmek yerine yazı biraz küçülür
  function cubukSigdir() {
    if (!cubuk) return;
    cubuk.style.fontSize = '';
    if (acik && cubuk.scrollWidth > cubuk.clientWidth) cubuk.style.fontSize = `${Math.max(10.5, 13 * cubuk.clientWidth / cubuk.scrollWidth - 0.2).toFixed(1)}px`;
  }
  function cubukGoster(oneri) {
    cubuk.textContent = `Toparla: ${oneri}`;
    cubuk.classList.add('acik');
    cubukSigdir();
    clearTimeout(cubukSaat);
    cubukSaat = setTimeout(cubukKapat, K.GOSTER_MS);
  }
  if (cubuk) cubuk.onclick = cubukKapat;

  window.kurtariciDinle = (metin, kesin) => {
    if (!izle || audioSourceSelect.value !== 'both') return;
    try {
      const r = izle.aday(metin, kesin, {
        tur: KIM ? KIM.sirketTuru() : '', kayit: kimlikKayit(), simdi: Date.now(),
        soru: (spokenTarget && spokenTarget.q) || lastTriggeredQ || ''
      });
      if (r) cubukGoster(r.oneri);
    } catch (err) { console.warn('[Kurtarıcı]', err && err.message); }
  };
  window.kurtariciSifirla = () => { if (izle) izle.sifirla(); cubukKapat(); };
  window.kurtariciKayitlari = () => (izle ? izle.kayitlar() : []);

  /* ---------- 2) Göz Teması şeridi ---------- */
  const masaustu = !!window.electronAPI;
  const kok = document.documentElement;
  const gozBtn = $('gozBtn');
  const normalBtn = $('gozNormalBtn');
  const dinleBtn = $('gozDinleBtn');
  let acik = false;
  let gorulenKart = null;

  const sonKart = () => { const k = answerBox.lastElementChild; return k && k.classList.contains('qa-card') ? k : null; };
  const uzaklik = (el) => el.getBoundingClientRect().top - answerBox.getBoundingClientRect().top;
  function cumleyeGit(card, yumusak) {
    const s = card && card.querySelector('.tp-next');
    if (s) answerBox.scrollBy({ top: uzaklik(s), behavior: yumusak ? 'smooth' : 'auto' });
    return !!s;
  }

  function uygula(v) {
    if (!!v === acik) return;
    acik = !!v;
    if (acik) closePanels();
    kok.classList.toggle('goz', acik);
    cubukSigdir();
    if (gozBtn) gozBtn.classList.toggle('auto-on', acik);
    const k = gorulenKart = sonKart();
    if (acik) { answerBox.scrollTop = 0; cumleyeGit(k, false); } // okunan cümleden devam edilir
    else if (k) { gorulenKart = null; scrollCardIntoView(k, true); }
  }
  const degistir = () => { if (masaustu) bridge.send('goz-modu'); else uygula(!acik); };

  // Yeni cevap şeride baştan yazılır; akış sürerken kaydırma yapılmaz ki okunan satır yerinde kalsın
  window.gozKart = (card) => {
    if (!acik) return false;
    if (card !== gorulenKart && card === sonKart()) { gorulenKart = card; answerBox.scrollTop = 0; }
    return true;
  };
  // Aday cümleyi okuyunca (Ses: Çift) şerit sıradaki cümleye geçer
  window.gozAkis = (card) => { if (acik && card === sonKart()) cumleyeGit(card, true); };
  // Ctrl+Shift+↑/↓: cümle cümle
  window.gozKaydir = (yon) => {
    if (!acik) return false;
    const k = sonKart();
    const satir = k ? [...k.querySelectorAll('.tp-line')] : [];
    const hedef = yon > 0 ? satir.find((s) => uzaklik(s) > 4) : satir.reverse().find((s) => uzaklik(s) < -4);
    answerBox.scrollBy({ top: hedef ? uzaklik(hedef) : yon * 52, behavior: 'auto' });
    return true;
  };

  if (gozBtn) gozBtn.onclick = degistir;
  if (normalBtn) normalBtn.onclick = degistir;
  if (masaustu) bridge.on('goz-modu-changed', uygula);
  else document.addEventListener('keydown', (e) => { // masaüstünde kısayolu ana süreç dinler
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyG') { e.preventDefault(); degistir(); }
  });

  if (dinleBtn) {
    const esle = () => {
      const dinliyor = listenBtn.classList.contains('active');
      dinleBtn.classList.toggle('active', dinliyor);
      dinleBtn.disabled = listenBtn.disabled;
      dinleBtn.title = dinliyor ? 'Dinlemeyi durdur' : 'Dinle';
      dinleBtn.setAttribute('aria-label', dinleBtn.title);
    };
    dinleBtn.onclick = (e) => { if (!(e && e.detail > 1)) listenBtn.click(); }; // çift tıklama başlatıp hemen iptal etmesin
    if (typeof MutationObserver === 'function') new MutationObserver(esle).observe(listenBtn, { attributes: true, attributeFilter: ['class', 'disabled'] });
    esle();
  }
})();
