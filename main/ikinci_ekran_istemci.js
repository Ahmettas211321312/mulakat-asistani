'use strict';
/* ============================================================
 * İkinci ekran: TELEFONDA çalışan sayfa betiği (29.12.2026). Ana süreç (main/ikinci_ekran.js) bu dosyayı olduğu gibi sunar;
 * uygulamanın kendi penceresinde yüklenmez. Gelen metin hiçbir zaman işaretleme ya da kod olarak yorumlanmaz: yalnız textContent ile yazılır.
 *  Akışı (EventSource) dinler, her iletiyi açar (main/ikinci_ekran_sifre.js; anahtar adresin "#" sonrasındadır, tarayıcı onu ağa
 *  hiç göndermez), cevabı ekrana sığdırır; sığmayan cevap okuma hızında akar (renderer/goz_akis.js'in aynısı).
 * ============================================================ */
(function (root) {
  if (typeof document === 'undefined') return;
  const $ = (id) => document.getElementById(id);
  const A = root.GOZ_AKIS;
  const SIFRE = root.EKRAN2_SIFRE;
  const kutu = $('kutu'); const kart = $('kart'); const cevap = $('cevap'); const kopru = $('kopru'); const rozet = $('rozet'); const uyari = $('uyari');
  const bos = $('bos'); const baglanti = $('baglanti'); const durBtn = $('durBtn'); const hizBtn = $('hizBtn');
  const kok = document.documentElement;
  const depo = { al(k, yoksa) { try { const v = root.localStorage.getItem(k); return v === null ? yoksa : v; } catch (e) { return yoksa; } }, yaz(k, v) { try { root.localStorage.setItem(k, String(v)); } catch (e) { /* gizli sekme: yalnız bu oturum */ } } };
  const durumYaz = (metin, sinif) => { baglanti.textContent = metin; baglanti.className = sinif || ''; };
  const bosYaz = (metin) => { bos.textContent = metin; };

  if (typeof BigInt !== 'function' || typeof EventSource !== 'function' || typeof TextDecoder !== 'function' || !A || !SIFRE) {
    bosYaz('Bu tarayıcı desteklenmiyor. Telefonun tarayıcısını güncelleyip karekodu yeniden okut.'); durumYaz('Desteklenmiyor', 'hata'); return;
  }
  let anahtar = null;
  try { anahtar = SIFRE.b64(root.location.hash.slice(1)); } catch (e) { anahtar = null; }
  if (!anahtar || anahtar.length !== 32) { bosYaz('Adres eksik: bilgisayardaki karekodu yeniden okut.'); durumYaz('Anahtar yok', 'hata'); return; }

  let boy = Math.min(40, Math.max(16, parseInt(depo.al('ekran2-boy', '24'), 10) || 24));   // kullanıcının seçtiği yazı boyu (px)
  let carpan = A.gecerliHiz(depo.al('ekran2-hiz', '1'));
  let kartNo = -1; let akisKart = -1; let harf = 0; let sigdirKare = null; let ilerleme = null; let sonImza = '';

  const kaydir = A.kaydirici({
    simdi: () => performance.now(),
    kare: (f) => requestAnimationFrame(f),
    kareIptal: (k) => cancelAnimationFrame(k),
    oku: () => ({ ust: kutu.scrollTop, yuk: kutu.clientHeight, icerik: kutu.scrollHeight }),
    yaz: (konum) => {
      kutu.scrollTop = Math.floor(konum);
      const gercek = kutu.scrollTop; const fark = konum - gercek;
      kart.style.transform = fark && Math.abs(fark) < 2 ? 'translate3d(0,' + (-fark).toFixed(3) + 'px,0)' : '';
      return gercek;
    },
    degisti: (d) => {
      kok.classList.toggle('yukari', !!d.ust); kok.classList.toggle('asagi', !!d.alt); kok.classList.toggle('akis', !!d.acik);
      if (!d.oynuyor) kart.style.transform = '';
      const durdu = d.acik && (d.elleDurdu || d.bitti);
      durBtn.textContent = durdu ? 'Sürdür' : 'Duraklat'; durBtn.setAttribute('aria-pressed', String(!!durdu)); durBtn.disabled = !d.acik;
      hizBtn.textContent = d.mod === 'soz' ? 'Söz takibi' : 'Hız ' + A.hizEtiketi(carpan);
    }
  });

  function sigdir() {
    sigdirKare = null;
    kok.style.setProperty('--gorunen', '');
    const yuk = kutu.clientHeight;
    const imza = kartNo + '|' + harf + '|' + yuk + '|' + kutu.clientWidth + '|' + boy;
    if (imza === sonImza) return;
    sonImza = imza;
    if (!harf) { kaydir.dur(); akisKart = -1; kok.style.setProperty('--boy', boy + 'px'); kok.style.setProperty('--satir', A.satirYuksekligi(boy, 1.38) + 'px'); return; }
    const r = A.sigdir({
      tercih: boy, enKucuk: Math.max(15, boy - 6), enBuyuk: boy + 6, akisFont: boy, cerceve: 0, taban: yuk, tavan: yuk, oran: 1.38,
      olc: (font, satir) => { kok.style.setProperty('--boy', font + 'px'); kok.style.setProperty('--satir', satir + 'px'); return kart.getBoundingClientRect().height; }
    });
    kok.style.setProperty('--boy', r.font + 'px'); kok.style.setProperty('--satir', r.satir + 'px');
    kok.style.setProperty('--gorunen', r.akis ? r.gorunen + 'px' : '');
    if (!r.akis) { if (akisKart !== -1) { kaydir.dur(); akisKart = -1; kutu.scrollTop = 0; } return; }
    const hiz = A.okumaHizi({ icerik: kart.getBoundingClientRect().height, harf: harf, carpan: carpan });
    if (akisKart === kartNo) { kaydir.hizAyarla(hiz); return; }
    akisKart = kartNo;
    kaydir.basla({ hiz: hiz, gecikme: Math.min(4000, A.BASLA_MS + (r.satir / hiz) * 1000) });
  }
  const sigdirPlanla = () => { if (sigdirKare === null) sigdirKare = requestAnimationFrame(() => { sigdir(); sozUygula(); }); };

  // Bilgisayar, adayın okuduğu cümleyi bildirir (Ses: Çift): o satır görünen alanın üst üçte birine gelir
  function sozUygula() {
    if (akisKart !== kartNo) return;
    if (!ilerleme) { kaydir.sozBirak(); return; }
    const satirEl = cevap.children[ilerleme[0]];
    if (!satirEl) return;
    const kb = satirEl.getBoundingClientRect();
    const satir = parseFloat(getComputedStyle(kok).getPropertyValue('--satir')) || 30;
    const y = kutu.scrollTop + kb.top - kutu.getBoundingClientRect().top + kb.height * ilerleme[1];
    kaydir.sozHedef(Math.max(0, Math.floor((y - satir - kutu.clientHeight * 0.3) / satir) * satir));
  }

  function uygula(d) {
    const cumleler = Array.isArray(d.c) ? d.c : [];
    if (d.k !== kartNo) { kartNo = d.k; kaydir.dur(); akisKart = -1; kutu.scrollTop = 0; ilerleme = null; sonImza = ''; }
    rozet.textContent = d.r || '';
    kopru.textContent = d.b || '';
    uyari.textContent = d.u ? 'Toparla: ' + d.u : '';
    uyari.hidden = !d.u;
    cumleler.forEach((metin, i) => {
      let satirEl = cevap.children[i];
      if (!satirEl) { satirEl = document.createElement('div'); cevap.appendChild(satirEl); }
      satirEl.className = i === 0 ? 'satir bas' : 'satir';
      if (satirEl.textContent !== metin) satirEl.textContent = metin;
    });
    while (cevap.children.length > cumleler.length) cevap.removeChild(cevap.lastChild);
    harf = cumleler.join(' ').length + (d.b ? d.b.length : 0);
    bos.hidden = harf > 0;
    ilerleme = Array.isArray(d.i) ? d.i : null;
    sigdirPlanla();
  }

  const cozucu = new TextDecoder();
  const akis = new EventSource('akis');
  akis.onopen = () => durumYaz('Bağlı', 'iyi');
  akis.onerror = () => durumYaz('Bağlantı koptu, yeniden deneniyor…', 'hata');
  akis.onmessage = (olay) => {
    let acik = null;
    try { acik = SIFRE.coz(anahtar, SIFRE.b64(olay.data), SIFRE.EK); } catch (e) { acik = null; }
    if (!acik) { durumYaz('Şifre çözülemedi: karekodu yeniden okut', 'hata'); return; }
    try { uygula(JSON.parse(cozucu.decode(acik))); durumYaz('Bağlı', 'iyi'); } catch (e) { durumYaz('Veri okunamadı', 'hata'); }
  };

  // Dokununca akış bekler; metne dokunup bırakmak (kaydırmadan) duraklatır / sürdürür
  kutu.addEventListener('touchstart', () => kaydir.ara('dokun'), { passive: true });
  kutu.addEventListener('touchmove', () => kaydir.ara('dokun'), { passive: true });
  kutu.addEventListener('click', () => { if (kaydir.durum().acik) kaydir.elle(); });
  durBtn.addEventListener('click', () => kaydir.elle());
  hizBtn.addEventListener('click', () => { carpan = A.sonrakiHiz(carpan); depo.yaz('ekran2-hiz', carpan); sonImza = ''; hizBtn.textContent = 'Hız ' + A.hizEtiketi(carpan); sigdirPlanla(); });
  const boyDegis = (fark) => { boy = Math.min(40, Math.max(16, boy + fark)); depo.yaz('ekran2-boy', boy); sonImza = ''; sigdirPlanla(); };
  $('kucukBtn').addEventListener('click', () => boyDegis(-2));
  $('buyukBtn').addEventListener('click', () => boyDegis(2));
  root.addEventListener('resize', () => { sonImza = ''; sigdirPlanla(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { sonImza = ''; sigdirPlanla(); } });

  // Ekranı açık tutma: yalnız güvenli bağlamda (https) vardır; yerel ağda http ile açılan sayfada yoktur. Varsa ilk dokunuşta istenir
  let kilit = null;
  const uyanikTut = () => {
    if (kilit || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
    navigator.wakeLock.request('screen').then((k) => { kilit = k; k.addEventListener('release', () => { kilit = null; }); }).catch(() => { /* izin yok: kullanıcı ekran süresini kendisi uzatır */ });
  };
  document.addEventListener('click', uyanikTut);
  hizBtn.textContent = 'Hız ' + A.hizEtiketi(carpan);
  durBtn.disabled = true;
  sigdirPlanla();
}(typeof self !== 'undefined' ? self : this));
