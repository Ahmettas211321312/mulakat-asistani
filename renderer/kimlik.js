'use strict';
/* ============================================================
 * Kişisel Gerçekler Kilidi + konuşma dili süzgeci (24.12.2026, gerçek görüşme kaydından) — saf mantık; DOM, ağ, depo YOK.
 *  - Biyografik soruya (staj, lise, ikamet, süre, program) modelden değil profilden, anında cevap verilir.
 *  - Modelin yazdığı her cevap ekrana gelmeden profile göre süzülür: çelişen cümle düşer, kayıtlı olmayan program adı silinir.
 *  - Profilde olmayan kişisel bilgi uydurulmaz; uyarı ve dürüst geçiş cümlesi döner.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KIMLIK = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const VARSAYILAN = {
    yil: '4',
    lise: 'düz lise (Uğur Okulları)',
    universite: 'Anadolu Üniversitesi Açıköğretim Fakültesi (AÖF) İşletme Yönetimi',
    ilce: 'Şişli',
    il: 'İstanbul',
    smmm: 'SMMM stajı henüz başlamadı; Staja Giriş Sınavı\'na (SGS) hazırlanıyor',
    sirketler: 'Crowe, KPMG, Borusan, Satguru',
    programlar: 'Logo Tiger, Orka, Excel',
    isler: 'fiş ve fatura kaydı, banka ve cari mutabakat, personel masrafları, kur değerlemesi, KDV mahsubu ve tahakkuku, rutin beyannameler, mizan kontrolü, ay sonu kapanış',
    ek: ''
  };
  const ALANLAR = Object.keys(VARSAYILAN);
  const SINIR = { ek: 600, isler: 400 };

  const fold = (t) => String(t || '').toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/[üû]/g, 'u').replace(/â/g, 'a').replace(/î/g, 'i').replace(/\u0307/g, '');
  const duz = (t) => ` ${fold(t).replace(/[’'`´]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

  // Boş alan "bilgi yok" demektir; alan hiç kaydedilmediyse varsayılan geçerlidir
  function profil(kayit) {
    const p = {};
    ALANLAR.forEach((k) => {
      const v = kayit && typeof kayit === 'object' && typeof kayit[k] === 'string' ? kayit[k] : VARSAYILAN[k];
      p[k] = String(v).replace(/\s+/g, ' ').trim().slice(0, SINIR[k] || 160);
    });
    return p;
  }

  /* ---------- Türkçe ek ve sayı yardımcıları ---------- */
  const SAYI = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'];
  const SAYI_EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const yilSayi = (p) => parseInt(p.yil, 10) || 0;
  const yaz = (n) => SAYI[n] || String(n);
  function bulunma(ad) { // Şişli → Şişli'de, Kadıköy → Kadıköy'de, Beşiktaş → Beşiktaş'ta
    const f = ad.toLocaleLowerCase('tr-TR');
    const u = (f.match(/[aıoueiöü]/g) || ['e']).pop();
    return `${ad}'${/[çfhkpsşt]$/.test(f) ? 't' : 'd'}${/[aıou]/.test(u) ? 'a' : 'e'}`;
  }
  const liste = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const say = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ve ${l[l.length - 1]}` : l[0] || '');

  /* ---------- Programlar ---------- */
  const PROGRAM = [
    ['SAP', 'sap(?: ?(?:fi\\/mm|fi|mm|co|s\\/4hana|s4hana|hana|ecc))?'], ['Logo Tiger', 'logo tiger|tiger'], ['Logo', 'logo'], ['Orka', 'orka'], ['Luca', 'luca'], ['Netsis', 'netsis'], ['Mikro', 'mikro (?:yazılım|yazilim|program|erp|jump|fly)'],
    ['Zirve', 'zirve (?:yazılım|yazilim|program|müşavir|musavir|ticari)'], ['Paraşüt', 'paraşüt|parasut'], ['Oracle', 'oracle'], ['NetSuite', 'netsuite'], ['Dynamics 365', '(?:microsoft )?(?:dynamics(?: 365)?|d365)'], ['Navision', 'navision'], ['Eta', 'eta (?:yazılım|yazilim|program|sql)']
  ];
  const H = 'a-zçğıöşüâîû0-9';
  const progRe = (kalip, b = 'gi') => new RegExp(`(^|[^${H}])(${kalip})(?:(['’])([a-zçğıöşü]+))?(?![${H}])`, b);
  // "Logo" kaydı "Logo Tiger"ı, "Logo Tiger" kaydı "Logo"yu kapsar
  const izinli = (ad, p) => { const l = fold(p.programlar); return l.includes(fold(ad)) || (/^Logo/.test(ad) && /logo|tiger/.test(l)); };
  const gecen = (t) => PROGRAM.filter(([, k]) => progRe(k, 'i').test(String(t || '')));
  const kayitsiz = (t, p) => gecen(t).filter(([ad]) => !izinli(ad, p)).map(([ad]) => ad);

  /* ---------- Biyografik konu algılama ---------- */
  const KULLANIM = / (kullandiniz|kullandin|kullaniyor musun\w*|biliyor musun\w*|bilginiz|bilgin|deneyim\w*|tecrube\w*|calistiniz|calistin|hakim misin\w*|used|worked with|experience with|familiar with|know) /;
  const TEKNIK = / (nasil|hangi (hesap|islem|rapor)\w*|kaydi|kaydeder\w*|muhasebelestir\w*|how|why|neden) /;
  // Profilde alanı olmayan sorular: [etiket, soruyu tanıyan kalıp, ek bilgi/CV'de aranacak kök]
  const DIGER = [
    ['askerlik durumu', / (askerlik\w*|askerliginizi|tecil\w*|military service) /, /askerlik|tecil|muaf/],
    ['medeni durum', / (evli mi\w*|evlisiniz|medeni (hal|durum)\w*|cocugunuz|nisanli|married) /, /evli|bekar|medeni|cocuk/],
    ['ehliyet', / (ehliyet\w*|surucu belge\w*|driving licen\w*) /, /ehliyet|surucu/],
    ['yabancı dil düzeyi', / ((ingilizce|yabanci dil)\w* (seviye\w*|duzey\w*|nasil|ne kadar|biliyor\w*|konus\w*)|english level) /, /ingilizce|yabanci dil|english|b1|b2|c1|a2/],
    ['işe başlama tarihi', / (ne zaman (baslayabilir\w*|baslarsiniz|ise basla\w*)|ihbar sureniz|when can you start|notice period) /, /basla|ihbar|hemen/],
    ['seyahat durumu', / (seyahat engel\w*|seyahat edebilir\w*|santrallere gidebilir\w*) /, /seyahat/],
    ['mezuniyet yılı veya ortalaması', / (not ortalama\w*|mezuniyet (yil|not|ortalama)\w*|kac(inci)? yilinda mezun|hangi yil mezun|gpa) /, /ortalama|mezuniyet|gpa/],
    ['doğum yeri', / (nerelisiniz|nerelisin|dogum yer\w*|memleket\w*) /, /dogum|memleket|nereli/],
    ['referans', / (referans (verebil\w*|olarak|gosterebil\w*|isim\w*)|referansiniz) /, /referans/],
    ['sertifika', / (sertifika\w* (var|neler|hangi)\w*|hangi sertifika\w*) /, /sertifika/]
  ];

  function konular(soru) {
    const n = duz(soru);
    const k = [];
    if ((/ staj\w* /.test(n) && !/ (stajyer\w*|staj program\w*|stajyerler\w*) /.test(n) && !/ staj(yer)? (ucret|maas|bordro|sgk|sigorta)\w* /.test(n)) || / (smmm (belge\w*|ruhsat\w*|mis\w*|sinav\w*)|mali musavir(lik)? (mis\w*|belge\w*|ruhsat\w*|sinav\w*)|yeterlilik sinav\w*|sgs|cpa) /.test(n)) k.push('staj');
    if (/ (lise|liseyi|liseniz|lisede|meslek lisesi|lisesi|high school|vocational) /.test(n)) k.push('lise');
    if (!k.includes('lise') && / (hangi universite\w*|universiteniz\w*|hangi bolum\w*|mezun(iyet)?(sunuz|iyetiniz)|nereden mezun\w*|egitim durum\w*|egitiminiz\w*|which university|your degree) /.test(n)) k.push('egitim');
    if (/ (nerede|nerde|hangi ilce\w*|hangi semt\w*) (oturuyor\w*|yasiyor\w*|ikamet\w*|kaliyor\w*)| (oturuyorsunuz|ikamet\w*|oturdugunuz|where do you live|commute) /.test(n)
      || (/ (lokasyon\w*|ulasim\w*|ofisimiz\w*|ofise) /.test(n) && / (baktiniz|bakti|uygun|sorun|zor|nasil gel\w*|gidip gel\w*|gelebilir\w*|uzak|yakin|siz) /.test(n))) k.push('ikamet');
    if (/ (tecrube\w*|deneyim\w*|experience|calisiyorsunuz|calistiniz) /.test(n) && / (kac (yil|sene)\w*|(4|5|bes|dort) yil\w*|toplam|yeterli|how many years|years of) /.test(n) && !gecen(soru).length && !/ (excel|program\w*|sakla\w*) /.test(n)) k.push('sure');
    const pr = gecen(soru);
    if ((pr.length && KULLANIM.test(n) && !TEKNIK.test(n)) || / (hangi (muhasebe |erp )?(program\w*|yazilim\w*|sistem\w*|erp\w*)|which (erp|accounting|software)\w*) /.test(n)) k.push('program');
    return k;
  }

  const istenen = (soru) => { const m = duz(soru).match(/ (\d{1,2}|bes|alti|yedi|sekiz|dokuz|on|five|six|seven|eight|ten) (yil|years?)/); return m ? Number(m[1]) || YAZIYLA[m[1]] || 0 : 0; };
  const sirketOzet = (p) => say(liste(p.sirketler).slice(0, 3));
  function gercek(konu, p, soru, en) {
    const n = yilSayi(p);
    const prog = liste(p.programlar);
    const erp = prog.filter((x) => !/excel|word|office/i.test(x));
    switch (konu) {
      case 'staj':
        if (!p.smmm) return '';
        if (/henüz başlamadı/i.test(p.smmm)) return en ? 'I have not started my CPA internship yet. I am preparing for the entrance exam.' : 'SMMM stajım henüz başlamadı. Şu an Staja Giriş Sınavı\'na hazırlanıyorum. Sınavı geçince stajımı başlatacağım.';
        return en ? '' : `${p.smmm.replace(/[.\s]+$/, '')}.`;
      case 'lise': {
        if (!p.lise) return '';
        const okul = (p.lise.match(/\(([^)]+)\)/) || [])[1] || '';
        const tur = p.lise.replace(/\s*\([^)]*\)/, '').trim();
        if (en) return /düz lise/i.test(tur) ? `I went to a regular high school${okul ? `, ${okul}` : ''}, not a vocational one.` : '';
        return `${/meslek|ticaret/.test(fold(soru)) && !/meslek/i.test(tur) ? 'Meslek lisesi değil, ' : ''}${tur} mezunuyum${okul ? `; ${okul}'nda okudum` : ''}.${p.universite ? ` Ardından ${uniKisa(p)} bölümünü çalışırken bitirdim.` : ''}`.replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'));
      }
      case 'egitim': return !p.universite ? '' : en ? 'I graduated from Anadolu University, Business Management. I completed it while working.' : `${uniKisa(p)} mezunuyum. Okulu çalışırken bitirdim.`;
      case 'ikamet': return !p.ilce ? '' : en ? `I live in ${p.ilce}, ${p.il || 'Istanbul'}. The commute works for me.` : `${bulunma(p.ilce)} oturuyorum. Ofisinize ulaşım benim için sorun olmaz.`;
      case 'sure': return !n ? '' : en ? `I have ${SAYI_EN[n] || n} years of experience in total${istenen(soru) > n ? ', slightly below what you asked for' : ''}, mainly at ${liste(p.sirketler).slice(0, 3).join(', ')}.` : `Toplam ${yaz(n)} yıl tecrübem var.${istenen(soru) > n ? ' İstediğiniz sürenin biraz altındayım.' : ''}${sirketOzet(p) ? ` Bu sürede ${sirketOzet(p)} tarafında çalıştım.` : ''} Kayıt, mutabakat ve beyanname işlerinin içindeydim.`;
      case 'program': {
        if (!erp.length) return '';
        const yok = kayitsiz(soru, p);
        if (en) return yok.length ? `I have not used ${yok.join(' or ')} directly. I worked with ${erp.join(' and ')}, so I know the logic and can adapt quickly.` : `I worked with ${erp.join(' and ')}, and I use Excel heavily for checks and matching.`;
        return yok.length ? `${say(yok)} programını doğrudan kullanmadım. ${say(erp)} kullandım. Fatura, onay ve mutabakat mantığı aynı, kısa sürede uyum sağlarım.`
          : `Günlük işte ${say(erp)} kullandım.${/excel/i.test(p.programlar) ? ' Kontrol ve eşleştirmede Excel\'i yoğun kullanıyorum.' : ''}`;
      }
      default: return '';
    }
  }
  const uniKisa = (p) => p.universite.replace(/\s*\(AÖF\)/, '').replace(/Açıköğretim Fakültesi /, '');

  /*
   * Tek konulu biyografik soru → { konu, cevap, uyari }. Birden çok konu sorulduysa null (modele kilitle birlikte gider).
   * Profilde/CV'de karşılığı olmayan kişisel soruda uyari dolu gelir.
   */
  function yanit(soru, kayit, { isEn = false, cv = '' } = {}) {
    const p = profil(kayit);
    const n = duz(soru);
    const k = konular(soru);
    if (k.length > 1 || n.trim().split(' ').length > 32) return null;
    if (k.length === 1) {
      const cevap = gercek(k[0], p, soru, isEn);
      return cevap ? { konu: k[0], cevap, uyari: '' } : eksik({ staj: 'SMMM staj durumu', lise: 'lise', egitim: 'eğitim', ikamet: 'ikamet', sure: 'tecrübe süresi', program: 'kullandığın programlar' }[k[0]], isEn);
    }
    const d = DIGER.find((x) => x[1].test(n));
    if (!d || d[2].test(fold(`${p.ek} ${cv}`))) return null; // bilgi kayıtlı: model oradan söyler
    return eksik(d[0], isEn);
  }
  const eksik = (etiket, en) => ({
    konu: 'eksik',
    cevap: en ? 'Let me give you the exact answer on that.' : 'Bu konuda net bilgiyi hemen kendim söyleyeyim.',
    uyari: `Profilinde bilgi yok: ${etiket}. Kendi doğru bilgini söyle; Ayarlar → Kişisel Gerçekler'e eklersen bir dahaki sefere hazır gelir.`
  });

  /* ---------- Kısa sohbet: iltifat ve süreç bilgisi ---------- */
  const SORU_EKI = /\?| (misiniz|musunuz|miydiniz|muydunuz|nasil|neden|hangi|kac|ne zaman|nedir|neler) /;
  function sohbet(soru, isEn = false) {
    const n = duz(soru);
    if (/ (cok|gayet|oldukca|epey) (hakimsiniz|bilgilisiniz|iyisiniz|donanimlisiniz)| (tebrik eder\w*|cok guzel anlatt\w*|cok iyi anlatt\w*|etkilendim|impressive|great answer) /.test(n) && !/ (misiniz|nasil|hangi) /.test(n)) {
      return { konu: 'iltifat', cevap: isEn ? 'Thank you, that is kind. I learned a lot from the managers I worked with.' : 'Teşekkür ederim, çok naziksiniz. Birlikte çalıştığım yöneticilerden çok şey öğrendim.' };
    }
    if (SORU_EKI.test(String(soru).includes('?') ? '?' : n)) return null;
    if (/ (gmy|direktor\w*|genel mudur\w*|yonetici\w*) /.test(n) && / (tanimaya|teknik anlamda|gorusecek\w*|katilacak\w*|gorusme\w*) /.test(n)) return { konu: 'surec', cevap: isEn ? 'Understood, I will come prepared. Thank you.' : 'Anladım, hazırlıklı gelirim. Teşekkür ederim.' };
    if (/ (degerlendirme surec\w*|donus (yapaca\w*|alacaks\w*|sagla\w*|yapar\w*)|(bir iki|1 2|iki) hafta\w*|sekilde donus|we will get back|get back to you) /.test(n)) return { konu: 'surec', cevap: isEn ? 'Thank you for letting me know. I look forward to hearing from you.' : 'Bilgi için teşekkür ederim. Dönüşünüzü bekliyorum.' };
    return null;
  }

  // "Sizin sormak istediğiniz bir şey var mı?" → görüşme hafızasından bir soru (renderer/sorularim.js)
  function kapanisSorusu(soru) {
    const n = duz(soru);
    if (/ (olursa|olur ise) /.test(n)) return false;
    return / (sormak istediginiz|sormak istedigin|bize sorunuz|bize sorulariniz|merak ettiginiz (bir sey|bir konu|konu|herhangi)|eklemek istediginiz (bir sey|soru)|sizin sorunuz|sizin sorulariniz|acmami istediginiz|aklina\w* (gelen|takilan) (bir|herhangi|acmami|soru|konu)\w*|(any|do you have) questions? (for (us|me)|you)|questions for us) /.test(n);
  }

  /* ---------- Konuşma dili ---------- */
  const DIL = [
    [/(süreçlerin(?:in|de)?|işlerin(?:in|de)?)?\s*tam merkezinde yer aldım/gi, (m, a) => (a ? ` ${a.replace(/inde$/i, 'inin').replace(/in$/i, (x) => x)} içinde çalıştım` : ' işin içindeydim')],
    [/belirlenen yetki matris(?:ine|leri) (?:göre|çerçevesinde)/gi, 'yetki sırasına göre'], [/yetki matris(?:ine|leri)/gi, 'yetki sırasına'], [/yetki matrisi/gi, 'yetki sırası'],
    [/çift kontrollü (?:bir )?(?:denetim|kontrol) mekanizmasıyla/gi, 'iki kişinin kontrolüyle'], [/çift kontrollü (?:bir )?(?:denetim|kontrol) mekanizması/gi, 'iki kişinin kontrolü'],
    [/raporlama hiyerarşisi/gi, 'raporlama düzeni'], [/neticelendiri(rim|yorum|yordum|yoruz)/gi, (m, e) => `kapat${{ rim: 'ırım', yorum: 'ıyorum', yordum: 'ıyordum', yoruz: 'ıyoruz' }[e.toLowerCase()]}`],
    [/hata payını sıfıra indiriyor(um|dum)?/gi, (m, e) => `hatayı azaltıyor${e || ''}`], [/hata payını en aza indir(?:erek|ip)/gi, 'hatayı azaltarak'],
    [/([a-zçğıöşü]+l([ae])r)[ıi]n virmanlarını gerçekleştir(dim|irim|iyorum|iyordum)/gi, (m, a, h, e) => `${a}${h === 'a' ? 'ı' : 'i'} aktar${{ dim: 'dım', irim: 'ırım', iyorum: 'ıyorum', iyordum: 'ıyordum' }[e.toLowerCase()]}`],
    [/virman(?:larını|ları|lar|ını|ı)?\s+gerçekleştir(dim|irim|iyorum|iyordum)/gi, (m, e) => `aktar${{ dim: 'dım', irim: 'ırım', iyorum: 'ıyorum', iyordum: 'ıyordum' }[e.toLowerCase()]}`],
    [/(kişisel )?yetkinliklerimi (?:hem de [^,.;]{0,40} )?(?:daha )?geniş bir perspektifle/gi, 'kendimi daha rahat'],
    [/(?:T\.?C\.? )?merkez bankası(?:nın)? (?:döviz )?(kurlarını|kurları|kurunu|kuruyla|kuruna|kuru)(?![a-zçğıöşü])/gi, (m, e) => `TCMB döviz alış ${e}`],
    [/uçtan uca yönet(tim|iyorum|iyordum)/gi, (m, e) => `baştan sona yap${{ tim: 'tım', iyorum: 'ıyorum', iyordum: 'ıyordum' }[e.toLowerCase()]}`]
  ];
  const ROBOTIK = /(tam merkezinde yer al|yetki matris|çift kontrollü|raporlama hiyerarşi|neticelendir|hata payını sıfıra|virmanlarını gerçekleştir|geniş bir perspektif|dijital dönüşüm hedef|dijitalleşme (?:ve|yaklaşım)|çok aydınlatıcı oldu|değer katan bir)/i;
  function dilDuzelt(t) {
    let s = String(t || '');
    DIL.forEach(([re, y]) => { s = s.replace(re, y); });
    return s.replace(/ {2,}/g, ' ');
  }
  const uzunCumle = (t, sinir = 15) => cumleler(t).filter((c) => c.trim().split(/\s+/).filter(Boolean).length > sinir);

  const DIL_KURALI = {
    tr: 'KONUŞMA DİLİ (KESİN): cümleler kısa, her biri en çok 15 kelime; sesli okurken takılmayan günlük profesyonel Türkçe. "253 hesaba virmanlarını gerçekleştirdim" değil "253\'e aktardım" de. YASAK kalıplar: tam merkezinde yer aldım, yetki matrisi, çift kontrollü mekanizma, raporlama hiyerarşisi, neticelendiririm, hata payını sıfıra indirmek, geniş bir perspektifle, dijital dönüşüm, çok aydınlatıcı oldu, değer katan yönetici. Döviz kuru denince her zaman "TCMB döviz alış kuru" de.',
    en: 'SPOKEN STYLE (HARD RULE): short sentences, max 15 words each, everyday professional English that is easy to read aloud. No corporate clichés ("at the very center of", "authorization matrix", "broader perspective", "digital transformation goals").'
  };

  /* ---------- İstem kilidi ---------- */
  function istem(kayit, isEn = false) {
    const p = profil(kayit);
    const s = (e, v) => (v ? `${e}: ${v}` : '');
    if (isEn) {
      return ['PERSONAL FACTS LOCK (overrides CV, notes, memory and earlier answers):', s('total experience', p.yil && `${p.yil} years (never more)`), s('high school', p.lise), s('university', p.universite), s('lives in', [p.ilce, p.il].filter(Boolean).join(', ')), s('CPA internship', p.smmm), s('employers ONLY', p.sirketler), s('software ONLY', p.programlar), s('work actually done', p.isler), s('other', p.ek)].filter(Boolean).join(' | ')
        + '\nNever invent a personal fact, employer, project, software or figure that is not here or in the CV. If asked whether the candidate did something not listed, do not claim it; say briefly how it is done ("the way I know it is ...").\n' + DIL_KURALI.en;
    }
    return ['KİŞİSEL GERÇEKLER KİLİDİ (CV, not, hafıza ve önceki cevapların üstündedir)', s('toplam tecrübe', p.yil && `${p.yil} yıl (asla daha fazla deme)`), s('lise', p.lise), s('üniversite', p.universite), s('ikamet', [p.ilce, p.il].filter(Boolean).join(', ')), s('SMMM', p.smmm), s('çalıştığı yerler YALNIZ', p.sirketler), s('kullandığı programlar YALNIZ', p.programlar), s('bizzat yaptığı işler', p.isler), s('diğer', p.ek)].filter(Boolean).join(' | ')
      + '\nBurada ya da CV\'de olmayan kişisel bilgi, şirket, proje, program ve rakam UYDURMA. "Yaptınız mı / kullandınız mı" sorusunda iş bu listede yoksa "yaptım, kullandım, rol aldım" DEME; "Kaydın mantığını şöyle bilirim" diye kısaca nasıl yapıldığını anlat.\n' + DIL_KURALI.tr;
  }

  // CV metninden kayıtlı olmayan program adlarını çıkarır (istem için; depodaki CV'ye dokunulmaz)
  function cvTemizle(cv, kayit) {
    const p = profil(kayit);
    let s = String(cv || '');
    PROGRAM.forEach(([ad, k]) => { if (!izinli(ad, p)) s = s.replace(progRe(k), '$1'); });
    return s.replace(/\(\s*[,/;\s]*\)/g, '').replace(/([,;:])(\s*[,;])+/g, '$1').replace(/([.:;])\s*,/g, '$1').replace(/,\s*([.;)])/g, '$1').replace(/ {2,}/g, ' ').trim();
  }

  /* ---------- Cevap süzgeci ---------- */
  function cumleler(t) {
    return String(t || '').match(/[^.!?…\n]+(?:\.(?=\d)[^.!?…\n]+|\.(?=(?:lu|si|sayılı)\b)[^.!?…\n]+)*[.!?…]*[\s]*|\n+/g) || [];
  }
  const YAZIYLA = { bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, five: 5, six: 6, seven: 7, eight: 8, ten: 10, uc: 3, dort: 4, three: 3, four: 4 };
  const IDDIA = /(kullandim|kullaniyor(um|dum)|kullanarak|calistim|deneyimim|tecrubem|gerceklestir(dim|iyordum)|yurut(tum|uyorum|uyordum)|hakimim|hakimiyet|yaptim|uzerinden|i used|i worked|my experience)/;
  const OLUMSUZ = /(kullanmadim|calismadim|degil|yok(tur)?\b|dogrudan|have not|haven t|never)/;

  function ihlal(cumle, p, soruProg) {
    const n = duz(cumle);
    const b = [];
    const y = yilSayi(p);
    if (y) {
      const m = n.match(/ (\d{1,2}|bes|alti|yedi|sekiz|dokuz|on|five|six|seven|eight|ten) (yil|years?)\w* /);
      const v = m ? Number(m[1]) || YAZIYLA[m[1]] : 0;
      if (v > y && / (tecrube\w*|deneyim\w*|calis\w*|is hayati\w*|meslek\w*|experience|askin) /.test(n) && !/ (ilan\w*|altinda\w*|icinde|sonra|hedef\w*|istiyor\w*|istediginiz|sakla\w*|less than|below) /.test(n)) b.push('sure');
    }
    if (!/meslek/i.test(p.lise) && / (meslek lise\w*|ticaret lise\w*|vocational)/.test(n) && !/ (degil\w*|olmasam|not) /.test(n)) b.push('lise');
    if (p.ilce && / (oturuyorum|ikamet ediyorum|ikamet ettigim|yasiyorum|oturdugum|i live in) /.test(n) && !n.includes(fold(p.ilce))) b.push('ikamet');
    if (/henuz baslamadi/.test(fold(p.smmm)) && ((/ staj\w* /.test(n) && / (bitti|bitirdim|tamamladim|tamamlandi|devam ediyor|yapiyorum|basladim|basladi|son (yil|donem)\w*|completed|finished) /.test(n) && !/ (baslamadi|baslamadim|sinavi gecince|gectigim zaman|not) /.test(n)) || / yeterlilik\w* (sinav\w*|belge\w*)/.test(n))) b.push('staj');
    // Soruda adı geçen, kayıtlı olmayan programı kullanmış gibi anlatmak
    if (soruProg.length && kayitsiz(cumle, p).length && IDDIA.test(n) && !OLUMSUZ.test(n)) b.push('program');
    return b;
  }

  // Kayıtlı olmayan program adı: listede varsa ad düşer; tek başınaysa "muhasebe programı" olur
  const EK = { de: 'nda', da: 'nda', te: 'nda', ta: 'nda', den: 'ndan', dan: 'ndan', ten: 'ndan', tan: 'ndan', in: 'nın', 'ın': 'nın', un: 'nın', 'ün': 'nın', nin: 'nın', 'nın': 'nın', ye: 'na', ya: 'na', e: 'na', a: 'na', yi: 'nı', 'yı': 'nı', yu: 'nı', i: 'nı', 'ı': 'nı', u: 'nı', 'yü': 'nı' };
  function programSil(t, p, soruProg, en) {
    let s = t;
    const kotu = PROGRAM.filter(([ad]) => !izinli(ad, p) && !soruProg.includes(ad));
    kotu.forEach(([, k]) => {
      s = s.replace(new RegExp(`(^|[^${H}])(?:${k})\\s*(?:,|ve|ile|and|\\/)\\s+(?=[A-ZÇĞİÖŞÜ])`, 'gi'), '$1');           // "SAP ve Logo" → "Logo"
      s = s.replace(new RegExp(`\\s*(?:,|\\sve|\\sile|\\sand)\\s+(?:${k})(?=[\\s.,;:!?)]|$)`, 'gi'), '');                  // "Logo ve Luca gibi" → "Logo gibi"
      s = s.replace(progRe(k), (m, on, ad, kesme, ek) => `${on}${en ? 'the accounting software' : `muhasebe programı${kesme ? (EK[ek.toLowerCase()] || '') : ''}`}`);
    });
    return s.replace(/muhasebe programı (sistem|program)(ler|lar)?(i|ı|lerinde|larında)?/gi, 'muhasebe programı').replace(/(muhasebe programı)(?:\s*(?:,|ve)\s*\1)+/g, '$1');
  }

  /*
   * Model cevabını süzer: { metin, ihlaller }. kismi=true (akış sürerken) düşen cümlenin yerine bir şey yazılmaz.
   * Teknik cümleler, tarihler ve hesap kodları değişmez.
   */
  function temizle(metin, kayit, { soru = '', isEn = false, kismi = false, teknik = false } = {}) {
    const p = profil(kayit);
    const sp = gecen(soru).map(([ad]) => ad);
    const ihlaller = [];
    let s = cumleler(isEn ? metin : dilDuzelt(metin)).filter((c) => {
      const i = ihlal(c, p, sp);
      i.forEach((x) => { if (!ihlaller.includes(x)) ihlaller.push(x); });
      return !i.length;
    }).join('');
    if (!(teknik && sp.length)) {
      const once = s;
      s = programSil(s, p, sp, isEn);
      if (s !== once && !ihlaller.includes('program')) ihlaller.push('program');
    }
    s = s.replace(/ {2,}/g, ' ').trim().replace(/(^|[.!?…]\s+)(yetki sırası|muhasebe programı|iki kişinin|hatayı|işin içindeydim)/g, (m, a, b) => a + b.charAt(0).toLocaleUpperCase('tr-TR') + b.slice(1));
    if (!kismi && ihlaller.length) {
      const sorulan = konular(soru);
      const ekle = ihlaller.filter((i) => sorulan.includes(i) || (i === 'program' && sp.length)).map((i) => gercek(i, p, soru, isEn)).filter((x) => x && !s.includes(x));
      s = [...ekle, s].filter(Boolean).join(' ').trim();
      if (!s) s = ihlaller.map((i) => gercek(i, p, soru, isEn)).filter(Boolean).join(' ') || eksik('', isEn).cevap;
    }
    return { metin: s, ihlaller };
  }
  const IHLAL_AD = { sure: 'tecrübe süresi', lise: 'lise', ikamet: 'ikamet', staj: 'SMMM staj durumu', program: 'kayıtlı olmayan program' };
  const ihlalMetni = (l) => (l && l.length ? `Kişisel kilit düzeltti: ${l.map((x) => IHLAL_AD[x] || x).join(', ')}.` : '');

  /*
   * "Hiç yaptınız mı, kullandınız mı" sorusu kayıtlı işlerde yoksa uyarı metni döner (kart altında).
   * kaynak: CV + STAR hikâyeleri + profil; baglam: soru öznesizse görüşmecinin önceki cümlesi.
   */
  const DENEYIM = / (yapmis miydiniz|yaptiniz mi|kullandiniz mi|kullanmis miydiniz|calistiniz mi|calismis miydiniz|bulundunuz mu|tuttunuz mu|hazirladiniz mi|gorev aldiniz mi|yapiyor muydunuz|yapiyordunuz|icerisinde miydiniz|have you (ever )?(done|used|worked|handled|prepared)|did you) /;
  const deneyimSorusu = (soru) => DENEYIM.test(duz(soru));
  const BOS = /^(yapmis|miydiniz|yaptiniz|kullan\w*|calis\w*|hesap\w*|muhasebe\w*|surec\w*|hangi|daha|once|hic|kurum\w*|sirket\w*|ogrenmek|isterim|sizin|bunu|onu|gibi|olarak|kayit\w*|islem\w*|yapiyor\w*|icerisinde|have|ever|done|used|with|your|accounts?)$/;
  function deneyimUyari(soru, kayit, kaynak = '', baglam = '') {
    if (!deneyimSorusu(soru)) return '';
    const p = profil(kayit);
    const kokler = (t) => duz(t).trim().split(' ').filter((w) => w.length >= 4 && !BOS.test(w)).map((w) => w.slice(0, 5));
    let konu = kokler(soru);
    if (!konu.length) konu = kokler(baglam);
    if (!konu.length) return '';
    const var_ = new Set(kokler(`${p.isler} ${p.ek} ${p.programlar} ${kaynak}`));
    return konu.filter((w) => var_.has(w)).length / konu.length >= 0.5 ? '' : 'Bu deneyim profilinde kayıtlı değil. Yaptıysan kendi örneğini söyle; yapmadıysan "yaptım" deme, nasıl yapıldığını anlat.';
  }

  /* ---------- Ses tanıma düzeltmeleri ---------- */
  function sttDuzelt(metin, kayit) {
    let s = String(metin || '');
    if (!s) return s;
    const p = profil(kayit);
    s = s.replace(/yeniden\s+(?:derle(me)(?![a-zçğıöşü])|derleme(leri|lerini|lerin|si|yi|nin))/gi, (m, a, b) => `yeniden değerleme${b || ''}`)
      .replace(/(^|[^a-zçğıöşü])(mi\s+zanı|mizahı|mizani|miza'nı)(?![a-zçğıöşü])/gi, '$1mizanı')
      .replace(/mua\s?fin(?![a-zçğıöşü])/gi, 'muavin').replace(/(^|\s)mua vin(?=\s|$|[.,?])/gi, '$1muavin')
      .replace(/te\s?dü\s?hepe|te\s?de\s?he\s?pe/gi, 'TDHP')
      .replace(/(^|\s)(?:e\s?piaş|epi\s?aş|epiyaş)(?![a-zçğıöşü])/gi, '$1EPİAŞ').replace(/(^|\s)yek\s?dem(?![a-zçğıöşü])/gi, '$1YEKDEM')
      .replace(/microsoft\s+(?:üç yüz altmış beş|365)\s+dynamics?|dynamics?\s+üç yüz altmış beş/gi, 'Dynamics 365');
    // "bir mal(larını)" yalnız hesap bağlamında virmandır; "bir mal aldık" ticari maldır
    if (/hesa[bp]|\d{3}|yüz\s+\S+|fiş|aktar/i.test(s)) s = s.replace(/(^|\s)bir\s+mal(larını|ları|lar|ını|ı|la)?(?=\s+(?:gerçekleştir|yap|kayd|kayıt|attı|atıyor|fiş|et))/gi, (m, a, b) => `${a}virman${b || ''}`);
    if (/gider|hesa[bp]|18[01]|280/i.test(s)) s = s.replace(/(^|\s)verim al(ıyordum|ıyorum|ırım|dım)(?![a-zçğıöşü])/gi, (m, a, b) => `${a}virmanlı${{ 'ıyordum': 'yordum', 'ıyorum': 'yorum', 'ırım': 'yorum', 'dım': 'yordum' }[b.toLowerCase()]}`);
    // Profildeki ilçe: "çiftlidesiniz", "sislide oturuyorsunuz"
    if (/^şişli$/i.test(p.ilce.toLocaleLowerCase('tr-TR'))) s = s.replace(/(^|\s)(?:çiftli|çişli|sisli|şişli|siş?li|şisli)['’]?(desiniz|desin|de(?=\s+(?:otur|ikamet|yaş|kal))|den(?=\s+(?:gel|ulaş)))(?![a-zçğıöşü])/gi, (m, a, b) => `${a}Şişli'${b}`);
    return s;
  }

  return { VARSAYILAN, ALANLAR, profil, bulunma, konular, yanit, sohbet, kapanisSorusu, istem, cvTemizle, temizle, ihlalMetni, dilDuzelt, uzunCumle, ROBOTIK, DIL_KURALI, deneyimSorusu, deneyimUyari, sttDuzelt, kayitsiz: (t, k) => kayitsiz(t, profil(k)), cumleler };
}));
