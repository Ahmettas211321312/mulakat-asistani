'use strict';
/* ============================================================
 * Göz Teması: akıllı sığdırma ve kaygan akış (28.12.2026). Saf mantık: DOM, ağ, depo YOK. Şeride gozmodu.js bağlar.
 *  sigdir({ olc, tercih, cerceve, taban, tavan, oran }) → { font, satir, yukseklik, gorunen, akis }
 *     Cevabın tamamı tek bakışta okunsun diye sırayla dener:
 *       1) taban yükseklikte, tercih edilen (ya da daha büyük) yazıyla sığıyor mu
 *       2) şerit tavana kadar yükselirse sığıyor mu (yazı aynı kalır)
 *       3) tavan yükseklikte yazı EN_KUCUK'e kadar küçülürse sığıyor mu
 *       4) hiçbiri olmazsa: tavan yükseklik, tam satıra oturan görünür alan ve otomatik kaydırma (akis: true)
 *     Satır yüksekliği tam pikseldir; kaydırmalı durumda görünen alan satırın tam katıdır: hiçbir satır yarım kesilmez.
 *  okumaHizi({ icerik, harf, carpan }) → saniyede piksel (sesli okuma temposu)
 *  kaydirici({ simdi, kare, kareIptal, oku, yaz, degisti }) → requestAnimationFrame ile çalışan durum makinesi.
 *     tut(neden) anında durdurur (fare üstünde); birak(neden, ms) gecikmeyle sürdürür; ara(neden, ms) süreli durdurur (tekerlek, dokunma).
 *     Fare, akış başlamadan önce şeridin üstündeyse de sayılır: tutmalar akış kapalıyken de kaydedilir.
 *  fareIzleyici() → fare gerçekten oynadı mı? Şerit duran imlecin altında açılır ya da büyürse (Windows bu durumda da fare olayı yollar)
 *     akış kilitlenmez; yalnız kullanıcının imleci birkaç piksel oynatması "üstüne geldi" sayılır.
 *     elle(v) kullanıcının kendi duraklatmasıdır, yeni cevaba kadar kalır.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GOZ_AKIS = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const EN_KUCUK = 13;        // px: bunun altı şeritte okunmaz
  const EN_BUYUK = 18;        // px
  const AKIS_FONT = 15;       // px: kaydırmalı uzun cevapta en çok bu boy (satır başına daha çok kelime)
  const ADIM = 0.5;
  const HARF_SN = 14;         // sesli okuma: saniyede yaklaşık 14 harf (dakikada ~130 kelime)
  const HIZLAR = [0.75, 1, 1.25, 1.5];
  const EN_YAVAS = 2;         // px/sn
  const EN_HIZLI = 70;
  const KARE_MAX_MS = 100;    // sekme uyuyup uyanınca metin sıçramasın
  const BASLA_MS = 900;       // cevap taştıktan sonra akış başlamadan önceki bekleme (+ ilk satırın okunma süresi)
  const BIRAK_MS = { fare: 450, teker: 2500, dokun: 2500, konusma: 4000, klavye: 4000 };

  const AKIS_PAY = 2;         // px: kaydırmalı durumda şerit bu kadar fazla istenir; ekran ölçeği (%125, %175) yuvarlaması satırı kırpmasın
  const FARE_ESIK = 3;        // px: imleç en az bu kadar oynarsa kullanıcı şeridin üstüne gelmiş sayılır (titreme sayılmaz)

  const sinirla = (v, a, b) => Math.min(b, Math.max(a, v));
  const sayi = (v, yoksa) => (Number.isFinite(Number(v)) ? Number(v) : yoksa);
  const satirYuksekligi = (font, oran) => Math.max(1, Math.round(font * oran));

  function sigdir({ olc, tercih, cerceve = 0, taban, tavan, oran = 1.28, enKucuk = EN_KUCUK, enBuyuk = EN_BUYUK }) {
    tavan = Math.max(taban, sayi(tavan, taban));
    const t = Math.round(sinirla(sayi(tercih, 16), enKucuk, enBuyuk) / ADIM) * ADIM;
    const sonuc = (font, yukseklik, akis) => {
      const satir = satirYuksekligi(font, oran);
      return { font, satir, yukseklik: Math.round(yukseklik), gorunen: Math.round(yukseklik - cerceve), akis };
    };
    const icerik = (font) => Math.ceil(sayi(olc(font, satirYuksekligi(font, oran)), 0));
    const tabanAlan = taban - cerceve;
    const tavanAlan = tavan - cerceve;

    // 1) Kısa cevap: taban yükseklikte en büyük okunur boy
    for (let f = enBuyuk; f >= t; f -= ADIM) if (icerik(f) <= tabanAlan) return sonuc(f, taban, false);
    // 2) Orta cevap: yazı küçülmeden şerit yükselir
    const h = icerik(t);
    if (h <= tavanAlan) return sonuc(t, Math.max(taban, h + cerceve), false);
    // 3) Tavanda yazı küçülür
    for (let f = t - ADIM; f >= enKucuk; f -= ADIM) if (icerik(f) <= tavanAlan) return sonuc(f, tavan, false);
    // 4) Uzun cevap: tam satıra oturan pencere + otomatik kaydırma
    const f = Math.min(t, Math.max(enKucuk, AKIS_FONT));
    const satir = satirYuksekligi(f, oran);
    const satirSayisi = Math.max(1, Math.floor((tavanAlan - AKIS_PAY) / satir));
    icerik(f); // ölçüm son boyda bırakılır
    // Görünen alan tam satırdır (cevap kutusuna en çok yükseklik olarak verilir); şerit AKIS_PAY kadar pay ile istenir
    return { ...sonuc(f, satirSayisi * satir + cerceve + AKIS_PAY, true), gorunen: satirSayisi * satir };
  }

  // Metin kaç saniyede okunur → içerik o sürede baştan sona akar
  function okumaHizi({ icerik, harf, carpan = 1 }) {
    const h = Math.max(1, sayi(harf, 1));
    return sinirla((sayi(icerik, 0) / h) * HARF_SN * sayi(carpan, 1), EN_YAVAS, EN_HIZLI);
  }
  const sonrakiHiz = (c) => HIZLAR[(HIZLAR.indexOf(c) + 1) % HIZLAR.length] || 1;
  const hizEtiketi = (c) => `${String(c).replace(/^0\./, '.')}×`;
  const gecerliHiz = (c) => (HIZLAR.includes(Number(c)) ? Number(c) : 1);

  /* oku() → { ust, yuk, icerik }: kaydırma konumu, görünen yükseklik, içerik yüksekliği
   * yaz(konum): kesirli konumu ekrana uygular · degisti(durum): düğme ve kenar geçişleri için */
  function kaydirici({ simdi, kare, kareIptal, oku, yaz, degisti = () => {} }) {
    let acik = false;       // bu cevap için akış kuruldu mu
    let elleDurdu = false;
    let hiz = 0;            // px/sn
    let konum = 0;
    let yazilan = 0;
    let baslaAt = 0;
    let sonKare = 0;
    let kareNo = null;
    let bitti = false;
    const tutma = new Map(); // neden → bırakılma anı (Infinity: hâlâ tutuluyor)
    const sureliSil = () => { for (const [n, at] of tutma) if (at !== Infinity) tutma.delete(n); };

    const oynuyor = () => acik && !elleDurdu && !bitti && tutma.size === 0 && simdi() >= baslaAt;
    const durum = () => ({ acik, elleDurdu, bitti, tutuluyor: tutma.size > 0, oynuyor: oynuyor(), konum, hiz });
    let sonBildirim = '';
    function bildir() {
      const d = durum();
      const o = oku();
      const ust = acik && o.ust > 1;
      const alt = acik && o.icerik - o.ust - o.yuk > 1;
      const imza = `${d.acik}|${d.elleDurdu}|${d.bitti}|${d.tutuluyor}|${d.oynuyor}|${ust}|${alt}`;
      if (imza === sonBildirim) return;
      sonBildirim = imza;
      degisti({ ...d, ust, alt });
    }
    function tik() {
      kareNo = null;
      if (!acik) return;
      const t = simdi();
      for (const [n, at] of tutma) if (at <= t) tutma.delete(n);
      const o = oku();
      const son = Math.max(0, o.icerik - o.yuk);
      // Kullanıcı (ya da cümle takibi) kaydırdıysa akış oradan sürer; geri sıçramaz.
      // Beklerken konum her karede ekrandakine eşitlenir: yavaş, yumuşak kaydırmalar (kare başına 1 px) da kaçmaz
      const oynar = oynuyor();
      if (oynar ? Math.abs(o.ust - yazilan) > 1.5 : Math.abs(o.ust - konum) >= 1) konum = o.ust;
      if (bitti && konum < son - 1) bitti = false; // akış sürerken cevap uzadı ya da kullanıcı geri sardı
      if (oynuyor()) {
        const dt = Math.min(KARE_MAX_MS, Math.max(0, t - sonKare)) / 1000;
        konum = Math.min(son, konum + hiz * dt);
        yazilan = yaz(konum);
        if (!Number.isFinite(yazilan)) yazilan = Math.floor(konum);
        if (konum >= son) bitti = true;
      } else yazilan = o.ust;
      sonKare = t;
      bildir();
      kareNo = kare(tik);
    }
    function calis() { if (acik && kareNo === null) { sonKare = simdi(); kareNo = kare(tik); } }

    return {
      durum,
      // Yeni taşan cevap: baştan, kısa bir beklemeden sonra
      basla({ hiz: h, gecikme = BASLA_MS, bastan = true } = {}) {
        hiz = sayi(h, hiz);
        if (acik && !bastan) { bildir(); return; }
        acik = true; bitti = false; elleDurdu = false; sureliSil(); // fare hâlâ üstündeyse tutma sürer
        const o = oku();
        konum = yazilan = bastan ? 0 : o.ust;
        if (bastan) yazilan = yaz(0) || 0;
        baslaAt = simdi() + gecikme;
        calis(); bildir();
      },
      hizAyarla(h) { hiz = sayi(h, hiz); },
      dur() {
        if (kareNo !== null) kareIptal(kareNo);
        kareNo = null; acik = false; bitti = false; elleDurdu = false; sureliSil();
        bildir();
      },
      tut(neden) { if (tutma.get(neden) === Infinity) return; tutma.set(neden, Infinity); if (acik) bildir(); },
      birak(neden, ms = BIRAK_MS[neden] || 0) { if (!tutma.has(neden)) return; if (!acik) { tutma.delete(neden); return; } tutma.set(neden, simdi() + ms); calis(); },
      // Kısa süreli tutma: tut + birak (tekerlek, cümle takibi, klavye)
      ara(neden, ms = BIRAK_MS[neden] || 0) { if (!acik || tutma.get(neden) === Infinity) return; tutma.set(neden, simdi() + ms); bildir(); calis(); },
      elle(v = !elleDurdu) {
        if (!acik) return false;
        elleDurdu = !!v;
        if (!elleDurdu) {
          sureliSil(); // süreli beklemeler (tekerlek, dokunma) kullanıcının "sürdür"üne engel olmaz
          baslaAt = Math.min(baslaAt, simdi());
          if (bitti) { bitti = false; konum = 0; yazilan = yaz(0) || 0; } // sondayken "sürdür" baştan başlatır
        }
        calis(); bildir();
        return elleDurdu;
      }
    };
  }

  // gor(x, y): ilk görülen yer çıpa olur (false); imleç çıpadan FARE_ESIK kadar uzaklaşınca true. unut(): imleç şeritten çıktı
  function fareIzleyici(esik = FARE_ESIK) {
    let cx = null; let cy = null;
    return {
      gor(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        if (cx === null) { cx = x; cy = y; return false; }
        if (Math.abs(x - cx) < esik && Math.abs(y - cy) < esik) return false;
        cx = x; cy = y;
        return true;
      },
      unut() { cx = cy = null; }
    };
  }

  return { sigdir, okumaHizi, kaydirici, fareIzleyici, satirYuksekligi, sonrakiHiz, hizEtiketi, gecerliHiz, HIZLAR, EN_KUCUK, EN_BUYUK, AKIS_FONT, HARF_SN, BASLA_MS, BIRAK_MS };
}));
