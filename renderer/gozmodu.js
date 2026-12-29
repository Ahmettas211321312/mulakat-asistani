'use strict';
/* ============================================================
 * Canlı ekran yardımları (app.js'ten sonra yüklenir). İkisi de yereldir: ağ ya da model çağrısı yoktur.
 *  1) Kurtarma çubuğu: kurtarici.js'in bulduğu düzeltme cümlesini 8 sn gösterir, tek tıkla kapanır.
 *     Yalnız "Ses: Çift" modunda çalışır; tek mikrofonda konuşan ayrılamadığı için kapalıdır.
 *  2) Göz Teması şeridi: masaüstünde pencereyi ana süreç ekranın alt ortasına alır (goz-modu kanalı), burada yalnız görünüm değişir.
 *     Taşıma tutamacı index.html'deki .goz stilleriyle çalışır. window.electronAPI yoksa (PWA) pencere işlemi yapılmaz,
 *     yalnız altta kompakt şerit görünümü açılır.
 *  3) Akıllı sığdırma ve kaygan akış (goz_akis.js): cevap tek bakışta okunsun diye yazı 13–18 px arasında ayarlanır, gerekirse şerit
 *     yukarı doğru yükselir (masaüstü: goz-yukseklik kanalı, en çok 240 px; PWA: --goz-yuk, en çok 260 px). Yine sığmayan uzun cevap
 *     okuma hızında kendiliğinden akar; fare üstüne gelince, tekerlekte ve dokununca anında durur.
 *  4) Söz takibi (Ses: Çift): adayın mikrofonundaki söz cevabın kelimeleriyle hizalanır; şerit adayın okuduğu yere gelir, durunca bekler.
 *  5) Konuşma iskeleti (şeritteki düğme; varsayılan kapalı): cevap 3–4 anahtar ifade olarak görünür, cevaba tıklayınca tam metin açılır.
 *     İskelet yerel kuralla çıkarılır ve yalnız görünümdür (data-ozet + CSS): kartın metni, kopyalama ve kayıt değişmez.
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

  /* ---------- 3) Akıllı sığdırma + kaygan akış ---------- */
  const A = (typeof window !== 'undefined' && window.GOZ_AKIS) || null;
  const akisBtn = $('gozAkisBtn');
  const hizEtiket = $('gozHizEtiket');
  const HIZ_ANAHTAR = 'goz-akis-hiz';
  const OZET_ANAHTAR = 'goz-ozet';
  const ozetBtn = $('gozOzetBtn');
  const soz = A && typeof A.sozIzleyici === 'function' ? A.sozIzleyici() : null;
  let sozKart = null;      // söz takibi yapılan kart
  let ozet = false;        // konuşma iskeleti açık mı
  try { ozet = window.localStorage.getItem(OZET_ANAHTAR) === '1'; } catch { /* depo kapalıysa oturumluk */ }
  const acilan = typeof WeakSet === 'function' ? new WeakSet() : { has: () => false, add() {}, delete() {} }; // iskeletteyken tam metni açılan kartlar
  const OLCU = { masaustu: { taban: 120, tavan: 240 }, pwa: { taban: 204, tavan: 260 } }; // masaüstü değerleri index.js'teki GOZ_SIZE / GOZ_MAX_YUKSEKLIK ile aynıdır
  const olculur = () => !!A && typeof getComputedStyle === 'function' && typeof requestAnimationFrame === 'function' && typeof answerBox.getBoundingClientRect === 'function';
  let carpan = 1;
  try { if (A) carpan = A.gecerliHiz(window.localStorage.getItem(HIZ_ANAHTAR)); } catch { /* depo kapalıysa oturumluk kalır */ }
  let sigdirKare = null;   // bekleyen ölçüm
  let sonImza = '';        // aynı içerik yeniden ölçülmez
  let istenen = 0;         // şeridin son istenen yüksekliği (px)
  let akisKart = null;     // otomatik akışı kurulan kart
  let acilisKart = null;   // şerit açılırken ekranda olan kart: okunan yerden sürer, başa sarmaz
  let cerceveSabit = null; // şeridin kenar payı (px): şerit açılınca bir kez ölçülür
  let olculenKart = null;  // son ölçülen kart
  let kesirli = null;      // kesirli piksel kaydırması uygulanan kart
  let uzunBasisAt = 0;

  function kesirYaz(card, px) {
    if (kesirli && kesirli !== card) kesirli.style.transform = '';
    kesirli = px ? card : null;
    if (card) card.style.transform = px ? `translate3d(0, ${(-px).toFixed(3)}px, 0)` : '';
  }
  function dugmeYaz(d) {
    if (!akisBtn) return;
    const durdu = !!(d && (d.elleDurdu || d.bitti));
    const sozde = !!(d && d.mod === 'soz');
    akisBtn.title = `${durdu ? 'Akışı sürdür' : 'Akışı duraklat'} (Boşluk) · ${sozde ? 'Söz takibi: şerit okuduğun yeri izliyor' : `Hız ${A.hizEtiketi(carpan)}: sağ tık ya da uzun bas`}`;
    akisBtn.setAttribute('aria-label', durdu ? 'Otomatik kaydırmayı sürdür' : 'Otomatik kaydırmayı duraklat');
    akisBtn.setAttribute('aria-pressed', String(durdu));
    if (hizEtiket) hizEtiket.textContent = sozde ? 'söz' : A.hizEtiketi(carpan);
  }
  const kaydir = A && typeof A.kaydirici === 'function' ? A.kaydirici({
    simdi: () => performance.now(),
    kare: (f) => requestAnimationFrame(f),
    kareIptal: (k) => cancelAnimationFrame(k),
    oku: () => ({ ust: answerBox.scrollTop, yuk: answerBox.clientHeight, icerik: answerBox.scrollHeight }),
    // Tam piksel kaydırma çubuğuna yazılır; ekranın gerçekten uyguladığı değerle (Windows'ta %125 / %150 ölçekte kesirli ya da
    // yuvarlanmış olabilir) asıl konum arasındaki fark karta transform olarak verilir: görünen yer her karede tam olarak "konum"dur
    yaz: (konum) => {
      answerBox.scrollTop = Math.floor(konum);
      const gercek = answerBox.scrollTop;
      const fark = konum - gercek;
      kesirYaz(akisKart, Math.abs(fark) < 2 ? fark : 0);
      return gercek;
    },
    degisti: (d) => {
      kok.classList.toggle('goz-yukari', !!d.ust);
      kok.classList.toggle('goz-asagi', !!d.alt);
      kok.classList.toggle('goz-durdu', d.acik && (d.elleDurdu || d.bitti));
      kok.classList.toggle('goz-soz', d.acik && d.mod === 'soz');
      if (!d.oynuyor) kesirYaz(akisKart, 0);
      dugmeYaz(d);
    }
  }) : null;

  window.gozAkisDurum = () => (kaydir ? kaydir.ayrinti() : null); // tanılama: akış neden duruyor (fare, elle, söz takibi, bekleme)

  function akisDur() {
    if (kaydir) kaydir.dur();
    kesirYaz(null, 0);
    akisKart = null;
    kok.classList.remove('goz-akis', 'goz-yukari', 'goz-asagi', 'goz-durdu', 'goz-soz');
  }
  function yukseklikYaz(px) {
    if (px === istenen) return;
    istenen = px;
    if (masaustu) bridge.send('goz-yukseklik', px);
    else if (px) kok.style.setProperty('--goz-yuk', `${px}px`);
    else kok.style.setProperty('--goz-yuk', '');
  }
  function olcuTemizle() {
    kok.style.setProperty('--goz-font', '');
    kok.style.setProperty('--goz-satir', '');
    kok.style.setProperty('--goz-gorunen', '');
  }
  // Kartın cevap öğesi ve cümleleri: teleprompter açıksa satır satır (.tp-line), değilse tek blok
  function cumleler(card) {
    const a = card && typeof card.querySelector === 'function' ? card.querySelector('.qa-a') : null;
    if (!a) return { a: null, satirlar: [], l: [] };
    const satirlar = [...a.children].filter((x) => x.classList && x.classList.contains('tp-line'));
    if (satirlar.length) return { a, satirlar, l: satirlar.map((x) => x._sentence || x.textContent || '') };
    return { a, satirlar: [a], l: [(a.dataset && a.dataset.raw) || a.textContent || ''] };
  }
  // İskelet yalnız görünümdür: metin data-ozet niteliğine yazılır, CSS asıl satırları gizleyip onu gösterir
  function ozetYaz(card) {
    const c = cumleler(card);
    if (!c.a) return '';
    const l = ozet && !acilan.has(card) ? A.iskelet(c.l) : [];
    const metin = l.map((x) => `• ${x}`).join('\n');
    const tam = c.l.join(' ').length;
    if (metin && metin.length < tam * 0.8) { if (c.a.getAttribute('data-ozet') !== metin) c.a.setAttribute('data-ozet', metin); return metin; }
    if (c.a.hasAttribute('data-ozet')) c.a.removeAttribute('data-ozet'); // kısa cevabın iskeleti olmaz
    return '';
  }
  function ozetDugmeYaz() {
    kok.classList.toggle('goz-ozet', ozet);
    if (!ozetBtn) return;
    ozetBtn.setAttribute('aria-pressed', String(ozet));
    ozetBtn.title = ozet ? 'Konuşma iskeleti açık: tam metin için cevaba tıkla. Kapatmak için bu düğme' : 'Konuşma iskeleti: cevabı 3–4 anahtar ifade olarak göster';
  }
  function sigdirSimdi() {
    sigdirKare = null;
    if (!acik || !olculur()) return;
    const card = sonKart();
    const taban = masaustu ? OLCU.masaustu.taban : OLCU.pwa.taban;
    if (!card) { sonImza = ''; olculenKart = null; akisDur(); olcuTemizle(); yukseklikYaz(taban); return; }
    const ansFont = parseFloat(getComputedStyle(kok).getPropertyValue('--ans-font')) || 13;
    const ozetMetni = ozetYaz(card);
    const harf = ozetMetni ? ozetMetni.length : (card.textContent || '').length;
    const pencere = masaustu ? 0 : window.innerHeight;
    const imza = `${(card.textContent || '').length}|${ozetMetni.length}|${answerBox.clientWidth}|${ansFont}|${pencere}`;
    if (card === olculenKart && imza === sonImza) return;
    olculenKart = card; sonImza = imza;

    kok.style.setProperty('--goz-gorunen', ''); // çerçeve payı kısıtsız kutuyla ölçülür: yeniden ölçümde satır sayısı azalmasın
    const gecerli = masaustu ? window.innerHeight : (istenen || taban);
    // Çerçeve payı (kenar boşlukları) şerit açıkken sabittir: bir kez ölçülür. Kesirli ekran ölçeğinde her ölçüm 1 px oynayabilir;
    // yeniden ölçümde görünen satır sayısı bu yüzden değişmesin
    if (cerceveSabit === null) cerceveSabit = Math.max(0, Math.round(gecerli - answerBox.clientHeight));
    const cerceve = cerceveSabit;
    const tavan = masaustu ? OLCU.masaustu.tavan : Math.max(taban, Math.min(OLCU.pwa.tavan, Math.round(window.innerHeight * 0.6)));
    const r = A.sigdir({
      tercih: ansFont + (masaustu ? 4.5 : 3), oran: masaustu ? 1.28 : 1.45, cerceve, taban, tavan,
      olc: (font, satir) => {
        kok.style.setProperty('--goz-font', `${font}px`);
        kok.style.setProperty('--goz-satir', `${satir}px`);
        return card.getBoundingClientRect().height;
      }
    });
    kok.style.setProperty('--goz-font', `${r.font}px`);
    kok.style.setProperty('--goz-satir', `${r.satir}px`);
    kok.style.setProperty('--goz-gorunen', r.akis ? `${r.gorunen}px` : ''); // akarken cevap kutusu tam satır yüksekliğindedir
    yukseklikYaz(r.yukseklik);
    if (!r.akis || !kaydir) { if (akisKart) { akisDur(); answerBox.scrollTop = 0; } return; }
    kok.classList.add('goz-akis');
    const hiz = A.okumaHizi({ icerik: card.getBoundingClientRect().height, harf, carpan });
    if (card === akisKart) { kaydir.hizAyarla(hiz); return; }
    kesirYaz(null, 0);
    akisKart = card;
    kaydir.basla({ hiz, gecikme: Math.min(4000, A.BASLA_MS + (r.satir / hiz) * 1000), bastan: card !== acilisKart });
    acilisKart = null;
  }
  function sigdirPlanla() {
    if (!acik || sigdirKare !== null || !olculur()) return;
    sigdirKare = requestAnimationFrame(sigdirSimdi);
  }
  function hizDegistir() {
    if (!A) return;
    carpan = A.sonrakiHiz(carpan);
    try { window.localStorage.setItem(HIZ_ANAHTAR, String(carpan)); } catch { /* yalnız bu oturum */ }
    sonImza = ''; // hız yeniden hesaplanır
    dugmeYaz(kaydir && kaydir.durum());
    sigdirPlanla();
  }

  function uygula(v) {
    if (!!v === acik) return;
    acik = !!v;
    if (acik) closePanels();
    kok.classList.toggle('goz', acik);
    cubukSigdir();
    if (gozBtn) gozBtn.classList.toggle('auto-on', acik);
    const k = gorulenKart = sonKart();
    sonImza = ''; istenen = 0; cerceveSabit = null;
    if (acik) { answerBox.scrollTop = 0; acilisKart = cumleyeGit(k, false) ? k : null; sigdirPlanla(); } // okunan cümleden devam edilir
    else {
      akisDur(); olcuTemizle(); kok.style.setProperty('--goz-yuk', ''); acilisKart = null; sozKart = null;
      if (typeof answerBox.querySelectorAll === 'function') answerBox.querySelectorAll('.qa-a').forEach((x) => { if (x.hasAttribute('data-ozet')) x.removeAttribute('data-ozet'); });
      if (k) { gorulenKart = null; scrollCardIntoView(k, true); }
    }
  }
  const degistir = () => { if (masaustu) bridge.send('goz-modu'); else uygula(!acik); };

  // Yeni cevap şeride baştan yazılır; akış sürerken kaydırma yapılmaz ki okunan satır yerinde kalsın
  window.gozKart = (card) => {
    if (!acik) return false;
    if (card !== gorulenKart && card === sonKart()) { gorulenKart = card; answerBox.scrollTop = 0; }
    sigdirPlanla(); // yazı boyu ve şerit yüksekliği büyüyen cevaba uyar; taşarsa akış başlar
    return true;
  };
  // Aday cümleyi okuyunca (Ses: Çift) şerit sıradaki cümleye geçer
  window.gozAkis = (card) => {
    if (!acik || card !== sonKart()) return;
    if (kaydir && kaydir.durum().mod === 'soz') return; // kelime kelime söz takibi zaten izliyor
    if (cumleyeGit(card, true) && kaydir) kaydir.ara('konusma'); // cümle takibi varken otomatik akış bekler
  };
  // Adayın mikrofonundaki söz (ara ve kesin sonuçlar; Ses: Çift): şerit okunan kelimenin satırını görünen alanın üst üçte birinde tutar
  window.gozSoz = (metin, kesin) => {
    if (!acik || !soz || !kaydir || !olculur()) return;
    const card = sonKart();
    if (!card || card !== akisKart) return; // cevap tek ekrana sığıyorsa izlenecek bir şey yok
    const c = cumleler(card);
    if (!c.a || c.a.hasAttribute('data-ozet')) return;
    if (card !== sozKart) { soz.sifirla(); sozKart = card; }
    soz.guncelle(c.l);
    let t = String(metin || '');
    try { if (typeof trNumWordsToDigits === 'function') t = trNumWordsToDigits(t); } catch { /* sayı çevrilemezse söz olduğu gibi kalır */ }
    const r = soz.dinle(t, !!kesin);
    if (r.kayip) { kaydir.sozBirak(); return; }
    const satirEl = c.satirlar[r.cumle];
    if (!r.ilerledi || !satirEl) return;
    const kb = satirEl.getBoundingClientRect();
    const y = answerBox.scrollTop + kb.top - answerBox.getBoundingClientRect().top + kb.height * r.oran;
    const satir = parseFloat(getComputedStyle(kok).getPropertyValue('--goz-satir')) || 20;
    const hedef = y - satir - answerBox.clientHeight * 0.3;
    kaydir.sozHedef(Math.max(0, Math.floor(hedef / satir) * satir)); // tam satıra oturur: dururken satır kesilmez
  };
  // Ctrl+Shift+↑/↓: cümle cümle
  window.gozKaydir = (yon) => {
    if (!acik) return false;
    const k = sonKart();
    const satir = k ? [...k.querySelectorAll('.tp-line')] : [];
    const hedef = yon > 0 ? satir.find((s) => uzaklik(s) > 4) : satir.reverse().find((s) => uzaklik(s) < -4);
    if (kaydir) kaydir.ara('klavye');
    answerBox.scrollBy({ top: hedef ? uzaklik(hedef) : yon * 52, behavior: 'auto' });
    return true;
  };

  // Otomatik akış: fare üstündeyken, tekerlekte ve dokununca anında durur; bırakınca kısa süre sonra sürer
  if (kaydir && typeof answerBox.addEventListener === 'function') {
    const dinle = (ad, f) => answerBox.addEventListener(ad, f, { passive: true });
    // Yalnız gerçek fare: dokunmatik ekranda parmak kalkınca "üstünde" durumu takılı kalmasın.
    // Şerit duran imlecin altında açılır ya da yükselirse akış kilitlenmez: kullanıcı imleci oynatınca durur (ekran konumu ölçülür;
    // tek bir konum sıçraması sayılmaz, art arda hareket gerekir)
    const fare = A.fareIzleyici();
    const fareGor = (e) => { if (e.pointerType === 'mouse' && fare.gor(e.screenX, e.screenY, performance.now())) kaydir.tut('fare'); };
    dinle('pointerenter', fareGor);
    dinle('pointermove', fareGor);
    dinle('pointerleave', (e) => { if (e.pointerType === 'mouse') { fare.unut(); kaydir.birak('fare'); } });
    dinle('wheel', () => kaydir.ara('teker'));
    dinle('touchstart', () => kaydir.ara('dokun'));
    dinle('touchmove', () => kaydir.ara('dokun'));
    // Cevaba tıklamak / dokunmak: duraklat ↔ sürdür
    answerBox.addEventListener('click', (e) => {
      if (!acik) return;
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('button, a, input, textarea, select')) return;
      const k = sonKart(); const c = cumleler(k);
      if (c.a && c.a.hasAttribute('data-ozet')) { acilan.add(k); sonImza = ''; sigdirPlanla(); return; } // iskelette takıldın: tam metin açılır
      if (kaydir.durum().acik) kaydir.elle();
    });
    document.addEventListener('keydown', (e) => {
      if (!acik || e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey || !kaydir.durum().acik) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      kaydir.elle();
    });
    if (typeof window.addEventListener === 'function') window.addEventListener('resize', () => { if (!masaustu) cerceveSabit = null; sigdirPlanla(); }); // telefonda ekran dönerse pay yeniden ölçülür
    if (typeof MutationObserver === 'function') {
      new MutationObserver(sigdirPlanla).observe(answerBox, { childList: true, subtree: true, characterData: true });
      new MutationObserver(sigdirPlanla).observe(kok, { attributes: true, attributeFilter: ['style'] }); // yazı boyutu ayarı değişince
    }
  }
  if (ozetBtn && A) {
    ozetBtn.onclick = () => {
      ozet = !ozet;
      try { window.localStorage.setItem(OZET_ANAHTAR, ozet ? '1' : '0'); } catch { /* yalnız bu oturum */ }
      const k = sonKart(); if (k) acilan.delete(k);
      ozetDugmeYaz(); sonImza = ''; sigdirPlanla();
    };
  }
  ozetDugmeYaz();
  if (akisBtn && kaydir) {
    let basili = null;
    const uzunBas = () => { basili = null; uzunBasisAt = Date.now(); hizDegistir(); };
    akisBtn.onclick = () => { if (Date.now() - uzunBasisAt > 700) kaydir.elle(); }; // uzun basışın ardından gelen tıklama sayılmaz
    akisBtn.oncontextmenu = (e) => { if (e && e.preventDefault) e.preventDefault(); if (Date.now() - uzunBasisAt > 700) hizDegistir(); }; // Android'de uzun basış bu olayı da üretir: hız iki kez değişmesin
    akisBtn.onpointerdown = (e) => { if (e && e.pointerType === 'touch') { clearTimeout(basili); basili = setTimeout(uzunBas, 550); } };
    akisBtn.onpointerup = akisBtn.onpointercancel = akisBtn.onpointerleave = () => { clearTimeout(basili); basili = null; };
    dugmeYaz(null);
  }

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
