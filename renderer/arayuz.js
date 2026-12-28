'use strict';
/* ============================================================
 * Copilot PRO — Üst başlık: mod seçici, pencere düğmeleri ve alt şerit
 *  • Açık olan ekran tek yerde yazar: <html data-mod="canli | prova | studyo | beyan | masraf | mevzuat">. Araç çubuğu ve yerleşim buna göre CSS ile değişir.
 *  • Panelleri açıp kapatan kod kendi dosyalarındadır; burada yalnız sonucu (style.display) okunur, hiçbir panelin davranışı değişmez.
 *  • Pencere düğmeleri yalnız masaüstündedir: istek preload.js listesinden geçer, ana süreç ana pencereyi ve ana çerçeveyi ayrıca doğrular.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof closePanels === 'function' && document.getElementById('canliBtn')) (() => {
  const html = document.documentElement;
  const MOD = { prova: ['provaPanel', 'provaBtn'], studyo: ['studyoPanel', 'studyoBtn'], beyan: ['beyanPanel', 'beyanBtn'], masraf: ['masrafPanel', 'masrafBtn'], mevzuat: ['mevzuatPanel', 'mevzuatBtn'] };
  const PANELLER = [...Object.values(MOD).map((x) => x[0]), 'settings', 'notesPanel', 'latPanel', 'komutPanel'];
  const acikMi = (id) => { const e = $(id); return !!e && e.style.display === 'flex'; };

  /* ---------- Mod ---------- */
  let mod = '';
  function esitle() {
    const yeni = Object.keys(MOD).find((m) => acikMi(MOD[m][0])) || 'canli';
    html.classList.toggle('panelli', PANELLER.some(acikMi));
    html.classList.toggle('ayarli', acikMi('settings')); $('settingsBtn').setAttribute('aria-expanded', String(acikMi('settings')));
    if (yeni === mod) return;
    mod = yeni; html.dataset.mod = mod;
    $('canliBtn').setAttribute('aria-pressed', String(mod === 'canli'));
    Object.entries(MOD).forEach(([m, [, dugme]]) => $(dugme).setAttribute('aria-pressed', String(m === mod)));
    seritCiz();
  }
  ['canliBtn', 'anaMenuBtn'].forEach((id) => { $(id).onclick = () => { closePanels(); esitle(); }; });

  /* ---------- Alt şerit: canlı ses ve cevap alanı ----------
   * Stüdyo, Beyan, Masraf ve Mevzuat'ta kapalı başlar (tek satır kalır), Prova'da açık. Seçim uygulama açık kaldıkça durur.
   * Kapalıyken gelen cevap kaybolmaz: düğme kaç yeni cevap olduğunu yazar, açılınca son cevap görünür */
  const serit = $('altSeritBtn'); const acik = { prova: true };
  const kartSay = () => answerBox.querySelectorAll('.qa-card').length;
  let kapali = false; let gorulen = 0;
  function seritYaz() {
    const yeni = kapali ? Math.max(0, kartSay() - gorulen) : 0;
    serit.textContent = yeni ? `Cevaplar (${yeni} yeni)` : 'Cevaplar';
    serit.classList.toggle('yeni', yeni > 0);
  }
  function seritCiz() {
    const olacak = mod !== 'canli' && !acik[mod]; const acildi = kapali && !olacak;
    if (olacak && !kapali) gorulen = kartSay();
    kapali = olacak;
    html.classList.toggle('serit-kapali', kapali);
    serit.hidden = mod === 'canli';
    serit.setAttribute('aria-expanded', String(!kapali));
    seritYaz();
    if (acildi && kartSay() > gorulen && !hasFrozenCard()) scrollCardIntoView(answerBox.lastElementChild, true); // dondurulan kart yerinde kalır
  }
  serit.onclick = () => { acik[mod] = !acik[mod]; seritCiz(); };

  if (typeof MutationObserver === 'function') {
    const izle = new MutationObserver(esitle);
    PANELLER.forEach((id) => { if ($(id)) izle.observe($(id), { attributes: true, attributeFilter: ['style'] }); });
    new MutationObserver(() => { if (kapali) seritYaz(); }).observe(answerBox, { childList: true }); // yalnız kart eklenip silinince; akan yazı izlenmez
  }

  /* ---------- Opaklık kutusu ----------
   * Yalnız düğmesine tıklayınca açılır ve kapanır; ayrıca kutunun ve düğmenin dışına basmak ve Esc kapatır. Başka hiçbir şey kapatmaz:
   * farenin ayrılması, odağın gitmesi ve kaydırıcının değişmesi dinlenmez. Dışarısı "click" ile değil "pointerdown" ile anlaşılır,
   * çünkü tutamacı kutunun dışına sürükleyip bırakmak da bir "click" üretir ama basış içeride başlamıştır */
  const opBtn = $('opaklikBtn'); const opKutu = $('opaklikKutu');
  function opYaz() {
    const { value, min, max } = opacitySlider; const yuzde = `%${Math.round(Number(value) * 100)}`;
    $('opaklikDeger').textContent = yuzde; opacitySlider.setAttribute('aria-valuetext', yuzde);
    opacitySlider.style.setProperty('--dolu', `${((value - min) / (max - min)) * 100}%`); // çubuğun dolu kısmı
  }
  function opAc(ac) {
    opKutu.hidden = !ac; opBtn.setAttribute('aria-expanded', String(ac));
    html.classList.toggle('opaklik-acik', ac); // açıkken başlık sürüklemez: Windows sürükleme alanındaki basışı sayfaya iletmez
    if (ac) { opYaz(); opacitySlider.focus(); }
  }
  opBtn.onclick = () => opAc(opKutu.hidden);
  opacitySlider.addEventListener('input', opYaz); // sesli komut da bu olayı üretir
  document.addEventListener('pointerdown', (e) => { if (!opKutu.hidden && !opKutu.contains(e.target) && !opBtn.contains(e.target)) opAc(false); }, true);
  document.addEventListener('keydown', (e) => { // Esc önce kutuyu kapatır, altındaki panel açık kalır. Göz Teması şeridinde kutu görünmez (offsetParent yok), tuş ona gitmez
    if (e.key !== 'Escape' || opKutu.hidden || !opKutu.offsetParent) return;
    e.stopImmediatePropagation(); opAc(false); opBtn.focus();
  }, true);
  opYaz();

  /* ---------- Pencere düğmeleri ---------- */
  const buyut = $('buyutBtn');
  if (window.electronAPI) {
    $('kucultBtn').onclick = () => bridge.send('pencere-kucult');
    buyut.onclick = () => bridge.send('pencere-buyut');
    bridge.on('pencere-buyuk-changed', (buyuk) => { // büyüt / eski boyut simgesi pencerenin gerçek durumunu gösterir
      html.classList.toggle('buyuk', !!buyuk);
      buyut.title = buyuk ? 'Eski boyuta dön' : 'Büyüt';
      buyut.setAttribute('aria-label', buyut.title);
    });
  } else ['kucultBtn', 'buyutBtn', 'hideBtn'].forEach((id) => { $(id).hidden = true; }); // PWA: yalnız = kalır

  esitle();
  window.ARAYUZ = { esitle, mod: () => mod };
})();
