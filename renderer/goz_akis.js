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
 *  sozIzleyici() → adayın mikrofonundaki sözü (ara ve kesin sonuçlar) cevabın kelimeleriyle sırayla hizalar: guncelle(cumleler), dinle(metin, kesin)
 *     → { ilerledi, cumle, oran, kayip }. Asla geri gitmez; tek kelimelik rastlantıyla ilerlemez. kaydirici.sozHedef(px) ile şerit adayın
 *     okuduğu yere yumuşakça gelir, aday durunca bekler; söz cevaptan koparsa (kayip) süreli akışa döner.
 *  iskelet(cumleler) → cevabın konuşma iskeleti: en çok 4 kısa ifade + varsa rakam. Yerel ve kuralla çalışır; model çağrısı yoktur.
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

  const SOZ_YUMUSAMA_SN = 0.4; // söz takibinde şerit hedefe bu zaman sabitiyle yaklaşır (ani sıçrama yok)
  const SOZ_EN_HIZLI = 420;   // px/sn
  const SOZ_KUYRUK = 8;       // hizalamada sözün son bu kadar kelimesine bakılır
  const SOZ_PENCERE = 32;     // cevapta imleçten en çok bu kadar kelime ileriye bakılır
  const SOZ_KAYIP = 30;       // bu kadar kelime eşleşmeden geçerse aday cevaptan kopmuştur: süreli akışa dönülür
  const AKIS_PAY = 2;         // px: kaydırmalı durumda şerit bu kadar fazla istenir; ekran ölçeği (%125, %175) yuvarlaması satırı kırpmasın
  const FARE_ARDISIK_MS = 400; // bu süre içinde art arda iki yer değiştirme: imleç gerçekten oynuyor
  const FARE_ESIK = 3;        // px: imleç en az bu kadar oynarsa kullanıcı şeridin üstüne gelmiş sayılır (titreme sayılmaz)

  const sinirla = (v, a, b) => Math.min(b, Math.max(a, v));
  const sayi = (v, yoksa) => (Number.isFinite(Number(v)) ? Number(v) : yoksa);
  const satirYuksekligi = (font, oran) => Math.max(1, Math.round(font * oran));

  function sigdir({ olc, tercih, cerceve = 0, taban, tavan, oran = 1.28, enKucuk = EN_KUCUK, enBuyuk = EN_BUYUK, akisFont = AKIS_FONT }) {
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
    const f = Math.min(t, Math.max(enKucuk, sayi(akisFont, AKIS_FONT))); // telefon (ikinci ekran) kendi yazı boyunu verir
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
    let mod = 'sure';       // 'sure': okuma hızında akar · 'soz': adayın okuduğu yeri izler
    let hedef = 0;          // söz takibinde gidilecek konum (px)
    const tutma = new Map(); // neden → bırakılma anı (Infinity: hâlâ tutuluyor)
    const sureliSil = () => { for (const [n, at] of tutma) if (at !== Infinity) tutma.delete(n); };

    const oynuyor = () => acik && !elleDurdu && !bitti && tutma.size === 0 && (mod === 'soz' || simdi() >= baslaAt);
    const durum = () => ({ acik, elleDurdu, bitti, tutuluyor: tutma.size > 0, oynuyor: oynuyor(), konum, hiz, mod });
    let sonBildirim = '';
    function bildir() {
      const d = durum();
      const o = oku();
      const ust = acik && o.ust > 1;
      const alt = acik && o.icerik - o.ust - o.yuk > 1;
      const imza = `${d.acik}|${d.elleDurdu}|${d.bitti}|${d.tutuluyor}|${d.oynuyor}|${ust}|${alt}|${mod}`;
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
        // Söz takibi: hedefe üstel yaklaşır (aday durunca şerit de durur), asla geri gitmez
        const adim = mod === 'soz' ? Math.min(SOZ_EN_HIZLI * dt, Math.max(0, hedef - konum) * (1 - Math.exp(-dt / SOZ_YUMUSAMA_SN))) : hiz * dt;
        konum = Math.min(son, konum + adim);
        yazilan = yaz(konum);
        if (!Number.isFinite(yazilan)) yazilan = Math.floor(konum);
        if (konum >= son && (mod !== 'soz' || hedef >= son)) bitti = true;
      } else yazilan = o.ust;
      sonKare = t;
      bildir();
      kareNo = kare(tik);
    }
    function calis() { if (acik && kareNo === null) { sonKare = simdi(); kareNo = kare(tik); } }

    return {
      durum,
      // Tanılama: akış neden ilerlemiyor? Konsolda gozAkisDurum() ile, pencere testlerinde hata iletisinde görünür
      ayrinti() {
        const t = simdi();
        const neden = !acik ? 'akış yok (cevap sığıyor ya da şerit kapalı)' : elleDurdu ? 'elle duraklatıldı' : bitti ? 'sona geldi'
          : tutma.size ? `tutuluyor: ${[...tutma.keys()].join(', ')}` : mod !== 'soz' && t < baslaAt ? 'başlama bekleniyor' : mod === 'soz' ? 'söz takibi' : 'akıyor';
        return { neden, acik, mod, elleDurdu, bitti, tutma: [...tutma].map(([n, at]) => (at === Infinity ? n : `${n} (${Math.max(0, Math.round(at - t))} ms)`)),
          baslamaya: acik ? Math.max(0, Math.round(baslaAt - t)) : 0, konum: Math.round(konum * 100) / 100, hiz: Math.round(hiz * 100) / 100 };
      },
      // Yeni taşan cevap: baştan, kısa bir beklemeden sonra
      basla({ hiz: h, gecikme = BASLA_MS, bastan = true } = {}) {
        hiz = sayi(h, hiz);
        if (acik && !bastan) { bildir(); return; }
        acik = true; bitti = false; elleDurdu = false; mod = 'sure'; hedef = 0; sureliSil(); // fare hâlâ üstündeyse tutma sürer
        const o = oku();
        konum = yazilan = bastan ? 0 : o.ust;
        if (bastan) yazilan = yaz(0) || 0;
        baslaAt = simdi() + gecikme;
        calis(); bildir();
      },
      hizAyarla(h) { hiz = sayi(h, hiz); },
      dur() {
        if (kareNo !== null) kareIptal(kareNo);
        kareNo = null; acik = false; bitti = false; elleDurdu = false; mod = 'sure'; hedef = 0; sureliSil();
        bildir();
      },
      // Aday cevabın bu noktasını okuyor: px, o satırı görünen alanın üst üçte birine getiren kaydırma konumudur
      sozHedef(px) {
        if (!acik || !Number.isFinite(px)) return;
        mod = 'soz'; hedef = Math.max(hedef, konum, px); bitti = false;
        calis(); bildir();
      },
      // Söz cevaptan koptu: bulunduğu yerden okuma hızında sürer
      sozBirak() { if (mod !== 'soz') return; mod = 'sure'; baslaAt = Math.min(baslaAt, simdi()); calis(); bildir(); },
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

  /* ---------- Söz takibi ---------- */
  const kucuk = (s) => String(s || '').toLocaleLowerCase('tr-TR');
  // "12.000" ve "12,5" tek kelimedir; noktalama ayırır. Uzun kelimeler ilk 5 harfiyle karşılaştırılır (Türkçe ekler: kontrol / kontrolünü)
  const kelimeler = (s) => kucuk(s).replace(/(\d)[.,](?=\d)/g, '$1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const govde = (k) => (/^\d+$/.test(k) ? k : k.slice(0, 5));
  const anlamli = (k) => k.length >= 3 || /^\d+$/.test(k);

  function sozIzleyici() {
    let cevap = [];        // [{ g: gövde, cumle, sira, adet }]
    let imlec = -1;        // cevapta eşleşen son kelime
    let eslesmeyen = 0;    // son eşleşmeden beri duyulan kelime
    let bolumAdet = 0;     // süren ara sonucun o ana kadarki kelime sayısı (ara sonuçlar birikimlidir)
    const yer = () => {
      if (imlec < 0) return { cumle: 0, oran: 0 };
      const k = cevap[imlec];
      return { cumle: k.cumle, oran: (k.sira + 1) / k.adet };
    };
    // Sözün son kelimelerini cevapta imleçten sonraki pencereyle sırayla eşler; bulunan son kelimenin yerini (yoksa -1) verir
    function hizala(kuyruk, pencere, enAz) {
      const bas = imlec + 1;
      const son = Math.min(cevap.length, bas + pencere);
      // zincir[j] = j'de biten en uzun sıralı eşleşme (ardışık eşleşmeler cevapta en çok 6 kelime arayla)
      const zincir = new Array(Math.max(0, son - bas)).fill(0);
      const ilk = new Array(Math.max(0, son - bas)).fill(0);
      for (const g of kuyruk) {
        for (let j = son - 1; j >= bas; j--) { // sondan başa: aynı söz kelimesi bir zincirde iki kez sayılmaz
          if (cevap[j].g !== g || !anlamli(cevap[j].tam)) continue;
          let en = 0; let basi = j;
          for (let o = Math.max(bas, j - 6); o < j; o++) if (zincir[o - bas] > en) { en = zincir[o - bas]; basi = ilk[o - bas]; }
          if (en + 1 > zincir[j - bas]) { zincir[j - bas] = en + 1; ilk[j - bas] = basi; }
        }
      }
      // En uzun zincir; eşitlikte en yakını. İmleçten 12 kelimeden uzağa atlamak için en az 3 kelime gerekir
      let secilen = -1; let uzun = enAz - 1;
      for (let j = bas; j < son; j++) {
        const z = zincir[j - bas];
        if (z > uzun && (ilk[j - bas] - bas <= 12 || z >= 3)) { uzun = z; secilen = j; }
      }
      return secilen;
    }
    return {
      // Cevap akarken uzar: baştaki kelimeler aynı kaldıkça imleç korunur
      guncelle(cumleler) {
        const yeni = [];
        (Array.isArray(cumleler) ? cumleler : [cumleler]).forEach((c, cumle) => {
          const l = kelimeler(c);
          l.forEach((k, sira) => yeni.push({ g: govde(k), tam: k, cumle, sira, adet: l.length }));
        });
        if (imlec >= yeni.length || (imlec >= 0 && yeni[imlec].g !== cevap[imlec].g)) { imlec = -1; eslesmeyen = 0; }
        cevap = yeni;
      },
      sifirla() { imlec = -1; eslesmeyen = 0; bolumAdet = 0; },
      durum: () => ({ imlec, eslesmeyen, kelime: cevap.length, ...yer() }),
      dinle(metin, kesin) {
        const soz = kelimeler(metin);
        const yeniAdet = Math.max(0, soz.length - bolumAdet);
        bolumAdet = kesin ? 0 : soz.length;
        const kuyruk = soz.slice(-SOZ_KUYRUK).filter(anlamli).map(govde);
        // Yakın pencere: 2 kelimelik sıralı eşleşme yeter. Aday uzağa atladıysa (paragraf geçti) geniş pencerede en az 4 kelime aranır
        let secilen = hizala(kuyruk, SOZ_PENCERE, 2);
        if (secilen < 0) secilen = hizala(kuyruk, SOZ_PENCERE * 4, 4);
        if (secilen < 0) {
          eslesmeyen += yeniAdet;
          return { ilerledi: false, kayip: eslesmeyen >= SOZ_KAYIP, ...yer() };
        }
        imlec = secilen; eslesmeyen = 0;
        return { ilerledi: true, kayip: false, bitti: imlec >= cevap.length - 2, ...yer() };
      }
    };
  }

  /* ---------- Konuşma iskeleti ---------- */
  const DOLGU = new Set(['öncelikle', 'ayrıca', 'yani', 'bence', 'aslında', 'açıkçası', 'genel', 'olarak', 'tabii', 'tabi', 'şöyle', 'evet', 'peki', 'özetle', 'kısacası', 'bununla', 'birlikte', 'bunun', 'yanında', 'sonrasında', 'ardından', 've', 'ama', 'first', 'firstly', 'also', 'well', 'so', 'basically', 'actually', 'then']);
  const DOLGU_OBEK = /^(?:son olarak|ilk olarak|bunun yanında|bununla birlikte|genel olarak|buna ek olarak|bir de|first of all|in addition|last(?:ly)?)[,\s]+/iu;
  const BIRIM = 'lira|tl|bin|milyon|milyar|yıl|yıllık|ay|aylık|gün|günlük|hafta|saat|dakika|kişi|kişilik|adet|euro|dolar|usd|eur|puan|kat|years?|months?|days?|hours?|people|percent';
  const RAKAM = new RegExp(`(?:yüzde\\s\\d[\\d.,]*|%\\s?\\d[\\d.,]*|\\d[\\d.,]*\\s?%|\\d[\\d.,]*(?:\\s(?:${BIRIM})(?![\\p{L}]))?)`, 'iu');
  function iskelet(cumleler, { enCok = 4, kelime = 7 } = {}) {
    const l = (Array.isArray(cumleler) ? cumleler : [cumleler]).map((c) => String(c || '').replace(/\s+/g, ' ').trim()).filter((c) => kelimeler(c).length >= 2);
    if (!l.length) return [];
    // Sıra: ilk cümle, rakam içerenler, son cümle, kalanlar. İlk enCok tanesi, cevaptaki sırasıyla
    const oncelik = [0, ...l.map((c, i) => (/\d/.test(c) ? i : -1)).filter((i) => i > 0), l.length - 1, ...l.map((_, i) => i)];
    const secili = [...new Set(oncelik)].slice(0, enCok).sort((a, b) => a - b);
    return secili.map((i) => {
      const c = l[i].replace(/[.!?…]+$/u, '');
      // İlk anlam öbeği: virgül ya da bağlaca kadar (çok kısaysa bir sonraki öbek de alınır)
      const obek = c.split(/\s*[,;:–—]\s+|\s+(?:ama|ancak|çünkü|böylece|because|but|so that)\s+/u);
      let parca = obek[0];
      for (let k = 1; k < obek.length && parca.split(' ').length < 3; k++) parca += `, ${obek[k]}`;
      let soz = parca.replace(DOLGU_OBEK, '').split(' ');
      while (soz.length > 2 && DOLGU.has(kucuk(soz[0]).replace(/[^\p{L}]/gu, ''))) soz.shift();
      const kesik = soz.length > kelime;
      let cikti = soz.slice(0, kelime).join(' ').replace(/[,;:]+$/, '');
      if (kesik) cikti += '…';
      const rakam = (c.match(RAKAM) || [''])[0].trim();
      if (rakam && !cikti.includes(rakam)) cikti += ` · ${rakam.replace(/^yüzde\s/i, '%')}`;
      return cikti.charAt(0).toLocaleUpperCase('tr-TR') + cikti.slice(1);
    });
  }

  // gor(x, y, t): ilk görülen yer çıpa olur (false). İmleç çıpadan FARE_ESIK kadar uzaklaşınca yer değiştirmiş sayılır; FARE_ARDISIK_MS içinde
  // art arda iki yer değiştirme "kullanıcı imleci oynatıyor" demektir (true). Tek bir sıçrama sayılmaz: Windows pencere boyutu değişince
  // duran imleç için de fare olayı yollar, ekran ölçeği ya da başka bir kaynak (uzak masaüstü, test sürücüsü) konumu bir kez değiştirebilir.
  // unut(): imleç şeritten çıktı
  function fareIzleyici(esik = FARE_ESIK, ardisikMs = FARE_ARDISIK_MS) {
    let cx = null; let cy = null; let sonAt = -Infinity;
    return {
      gor(x, y, t = 0) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        if (cx === null) { cx = x; cy = y; return false; }
        if (Math.abs(x - cx) < esik && Math.abs(y - cy) < esik) return false;
        cx = x; cy = y;
        const surekli = t - sonAt <= ardisikMs;
        sonAt = t;
        return surekli;
      },
      unut() { cx = cy = null; sonAt = -Infinity; }
    };
  }

  return { sigdir, okumaHizi, kaydirici, fareIzleyici, sozIzleyici, iskelet, satirYuksekligi, sonrakiHiz, hizEtiketi, gecerliHiz, HIZLAR, EN_KUCUK, EN_BUYUK, AKIS_FONT, HARF_SN, BASLA_MS, BIRAK_MS };
}));
