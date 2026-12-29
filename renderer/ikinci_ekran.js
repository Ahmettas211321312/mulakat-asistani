'use strict';
/* ============================================================
 * Telefonu ikinci ekran yapma: Ayarlar'daki bölüm ve yayıncı (masaüstü; gozmodu.js'ten sonra yüklenir).
 * Sunucu ana süreçtedir (main/ikinci_ekran.js): kullanıcı buradan açmadıkça başlamaz, uygulama her açıldığında KAPALI gelir.
 *  1) Bölüm: aç / kapat, karekod (renderer/karekod.js), adres ve bağlı telefon sayısı.
 *  2) Yayıncı: açıkken ekrandaki SON cevabın cümlelerini, niyet etiketini, köprü ve kurtarma cümlesini ana sürece yollar; ana süreç şifreleyip
 *     telefona iletir. Geçmiş, soru metni, profil ve anahtarlar gönderilmez. Kapalıyken hiçbir şey toplanmaz ve gönderilmez.
 *  3) Söz takibi (Ses: Çift): adayın okuduğu cümle telefona da bildirilir; telefon o satıra gelir.
 * PWA'da (window.electronAPI yok) bölüm hiç görünmez: telefonun kendisi sunucu olamaz.
 * ============================================================ */
(() => {
  const kutu = $('ekran2Kutu');
  const K = (typeof window !== 'undefined' && window.KAREKOD) || null;
  const A = (typeof window !== 'undefined' && window.GOZ_AKIS) || null;
  if (!kutu || typeof window === 'undefined' || !window.electronAPI || typeof bridge === 'undefined' || !K) return;
  const SVG = 'http://www.w3.org/2000/svg';
  const YAYIN_MS = 120; // akan cevapta saniyede en çok ~8 güncelleme
  const el = (etiket, sinif, metin) => { const e = document.createElement(etiket); if (sinif) e.className = sinif; if (metin !== undefined) e.textContent = metin; return e; };

  let acik = false; let adresler = []; let secili = 0; let istemci = 0; let mesgul = false;

  /* ---------- 1) Bölüm ---------- */
  const satir = el('div', 'row'); satir.style.alignItems = 'center';
  const dugme = el('button', 'esnek', 'Telefonu İkinci Ekran Yap');
  dugme.type = 'button';
  dugme.title = 'Telefon kameranın yanına konur ve yalnız son cevabı gösterir. Açıkken bu bilgisayar yerel ağdan bağlantı kabul eder; uygulama kapanınca ya da buradan kapatınca durur';
  const durum = el('span', 'hint'); durum.setAttribute('role', 'status');
  satir.append(dugme, durum);
  const govde = el('div', 'ekran2-govde');
  const not = el('div', 'hint', 'Telefon ve bilgisayar aynı Wi-Fi ağında olmalı. Windows güvenlik duvarı sorarsa "Özel ağlar" için izin ver. Yalnız ekrandaki son cevap gönderilir ve uçtan uca şifrelenir; anahtar karekodun içindedir, karekodu yalnız kendi telefonuna göster. Güvenmediğin (ortak, misafir) ağlarda kullanma.');
  // Başlık da buradan eklenir: telefon sürümünde (bu bölüm yokken) Ayarlar'da boş bir başlık kalmasın
  kutu.append(el('div', 'ayar-bas', 'Telefonu ikinci ekran yap'), satir, govde, not);

  function karekodCiz(adres) {
    const m = K.matris(adres); const y = K.yol(m, 4);
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${y.boyut} ${y.boyut}`); svg.setAttribute('width', '168'); svg.setAttribute('height', '168');
    svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'İkinci ekran adresinin karekodu');
    const zemin = document.createElementNS(SVG, 'rect'); zemin.setAttribute('width', String(y.boyut)); zemin.setAttribute('height', String(y.boyut)); zemin.setAttribute('fill', '#fff');
    const yol = document.createElementNS(SVG, 'path'); yol.setAttribute('d', y.d); yol.setAttribute('fill', '#000');
    svg.append(zemin, yol);
    return svg;
  }
  function ciz() {
    dugme.textContent = acik ? 'İkinci Ekranı Kapat' : 'Telefonu İkinci Ekran Yap';
    dugme.classList.toggle('auto-on', acik);
    dugme.disabled = mesgul;
    durum.textContent = !acik ? 'Kapalı' : istemci ? `${istemci} telefon bağlı` : 'Açık: telefon bekleniyor';
    govde.textContent = '';
    if (!acik) return;
    if (!adresler.length) { govde.appendChild(el('div', 'hint', 'Yerel ağ adresi bulunamadı: bilgisayar bir Wi-Fi ya da kablolu ağa bağlı değil.')); return; }
    const adres = adresler[Math.min(secili, adresler.length - 1)];
    const kare = el('div', 'ekran2-kare');
    try { kare.appendChild(karekodCiz(adres)); } catch (err) { kare.textContent = 'Karekod çizilemedi; adresi telefona elle yaz.'; console.warn('[İkinci ekran]', err && err.message); }
    const yan = el('div', 'ekran2-yan');
    yan.appendChild(el('div', '', 'Telefonun kamerasıyla karekodu okut. Sayfa açılınca telefonu kameranın yanına koy.'));
    const adresEl = el('div', 'ekran2-adres', adres); adresEl.title = 'Adresin "#" sonrasındaki bölüm şifre anahtarıdır; kimseyle paylaşma';
    yan.appendChild(adresEl);
    if (adresler.length > 1) {
      const diger = el('div', 'row'); diger.style.flexWrap = 'wrap';
      diger.appendChild(el('span', 'hint', 'Bağlanamıyorsa başka ağ adresini dene:'));
      adresler.forEach((a, i) => {
        const b = el('button', i === secili ? 'auto-on' : '', (a.match(/^http:\/\/([^:/]+)/) || [])[1] || `adres ${i + 1}`);
        b.type = 'button'; b.onclick = () => { secili = i; ciz(); };
        diger.appendChild(b);
      });
      yan.appendChild(diger);
    }
    govde.append(kare, yan);
  }
  function uygula(b) {
    acik = !!(b && b.acik); adresler = acik && Array.isArray(b.adresler) ? b.adresler.filter((x) => typeof x === 'string') : []; istemci = acik ? Number(b.istemci) || 0 : 0;
    if (secili >= adresler.length) secili = 0;
    if (!acik) sonImza = '';
    gozle(acik);
    ciz();
    if (acik) yayinla(true);
  }
  dugme.onclick = async () => {
    if (mesgul) return false;
    mesgul = true; ciz();
    try { uygula(await bridge.invoke(acik ? 'ekran2-kapat' : 'ekran2-ac')); if (acik) showToast('İkinci ekran açık: karekodu telefonla okut.', 'ok'); }
    catch (err) { showToast(`İkinci ekran: ${err && err.message ? err.message : err}`, 'err'); }
    finally { mesgul = false; ciz(); }
    return acik;
  };
  bridge.on('ekran2-olay', (o) => { if (!o) return; if (o.acik === false && acik) { uygula({ acik: false }); return; } istemci = Number(o.istemci) || 0; ciz(); });
  // Arayüz yeniden yüklenirse (Ctrl+R) sunucu açık kalmış olabilir: gerçek durum ana süreçten okunur
  bridge.invoke('ekran2-bilgi').then(uygula).catch(() => ciz());

  /* ---------- 2) Yayıncı ---------- */
  let sonImza = ''; let zaman = null; let kartNo = 0; let sonKartEl = null; let ilerleme = null;
  const sonKart = () => { const k = answerBox.lastElementChild; return k && k.classList && k.classList.contains('qa-card') ? k : null; };
  function cumleler(card) {
    const a = card && typeof card.querySelector === 'function' ? card.querySelector('.qa-a') : null;
    if (!a) return [];
    const satirlar = [...a.children].filter((x) => x.classList && x.classList.contains('tp-line'));
    const l = satirlar.length ? satirlar.map((x) => x._sentence || x.textContent || '') : String((a.dataset && a.dataset.raw) || a.textContent || '').split(/\n+/);
    return l.map((x) => String(x).trim()).filter((x) => x && x !== '...');
  }
  function durumTopla() {
    const card = sonKart();
    if (card !== sonKartEl) { sonKartEl = card; kartNo++; ilerleme = null; if (soz) soz.sifirla(); }
    if (!card) return { k: kartNo, r: '', b: '', u: '', c: [], i: null };
    const metin = (secici) => { const e = card.querySelector(secici); return e ? String(e.textContent || '').trim() : ''; };
    const kur = $('kurtarma');
    const c = cumleler(card);
    return { k: kartNo, r: metin('.radar'), b: c.length ? '' : metin('.kopru'), u: kur && kur.classList.contains('acik') ? String(kur.textContent || '').replace(/^Toparla:\s*/, '') : '', c, i: ilerleme && ilerleme[0] < c.length ? ilerleme : null };
  }
  function yayinla(zorla = false) {
    clearTimeout(zaman); zaman = null;
    if (!acik) return;
    let d;
    try { d = durumTopla(); } catch (err) { console.warn('[İkinci ekran]', err && err.message); return; }
    const imza = JSON.stringify(d);
    if (!zorla && imza === sonImza) return;
    sonImza = imza;
    bridge.send('ekran2-durum', d);
  }
  const planla = () => { if (acik && zaman === null) zaman = setTimeout(yayinla, YAYIN_MS); };
  // Cevap akarken app.js her güncellemede gozKart'ı çağırır (kaydırma kancası): yayın da ona bağlanır. Dönüş değeri değişmez
  const eskiKart = window.gozKart;
  window.gozKart = (card) => { planla(); return typeof eskiKart === 'function' ? eskiKart(card) : false; };
  // Cevap alanı yalnız ikinci ekran AÇIKKEN izlenir: kapalıyken (varsayılan) canlı cevap akışına hiçbir gözlemci eklenmez
  let gozlemciler = [];
  function gozle(ac) {
    gozlemciler.forEach((g) => g.disconnect()); gozlemciler = [];
    if (!ac || typeof MutationObserver !== 'function') return;
    const cevap = new MutationObserver(planla); cevap.observe(answerBox, { childList: true, subtree: true, characterData: true }); gozlemciler.push(cevap);
    const kur = $('kurtarma');
    if (kur) { const k = new MutationObserver(planla); k.observe(kur, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true }); gozlemciler.push(k); }
  }

  /* ---------- 3) Söz takibi ---------- */
  const soz = A && typeof A.sozIzleyici === 'function' ? A.sozIzleyici() : null;
  const eskiSoz = window.gozSoz;
  window.gozSoz = (metin, kesin) => {
    if (typeof eskiSoz === 'function') eskiSoz(metin, kesin);
    if (!acik || !soz || !istemci) return;
    try {
      const card = sonKart(); const c = cumleler(card);
      if (!card || card !== sonKartEl || c.length < 2) return;
      soz.guncelle(c);
      let t = String(metin || '');
      try { if (typeof trNumWordsToDigits === 'function') t = trNumWordsToDigits(t); } catch { /* sayı çevrilemezse söz olduğu gibi kalır */ }
      const r = soz.dinle(t, !!kesin);
      if (r.kayip) { if (ilerleme) { ilerleme = null; planla(); } return; }
      if (r.ilerledi) { ilerleme = [r.cumle, Math.round(r.oran * 100) / 100]; planla(); }
    } catch (err) { console.warn('[İkinci ekran söz]', err && err.message); }
  };
  window.ekran2Durum = () => ({ acik, istemci, adres: adresler[secili] || '' });
  ciz();
})();
