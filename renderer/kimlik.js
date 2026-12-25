'use strict';
/* ============================================================
 * Kişisel Gerçekler Kilidi + konuşma dili süzgeci (24.12.2026, gerçek görüşme kaydından) — saf mantık; DOM, ağ, depo YOK.
 *  - Biyografik soruya (staj, lise, ikamet, süre, program) modelden değil profilden, anında cevap verilir.
 *  - Modelin yazdığı her cevap ekrana gelmeden profile göre süzülür: çelişen cümle düşer, kayıtlı olmayan program adı silinir.
 *  - Profilde olmayan kişisel bilgi uydurulmaz; uyarı ve dürüst geçiş cümlesi döner.
 * ============================================================ */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./hazir.js') : root.HAZIR);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KIMLIK = api;
}(typeof self !== 'undefined' ? self : this, (HAZIR) => {
  const VARSAYILAN = {
    yil: '4',
    lise: 'düz lise (Uğur Okulları)',
    universite: 'Anadolu Üniversitesi Açıköğretim Fakültesi (AÖF) İşletme Yönetimi (Lisans)',
    ilce: 'Şişli',
    il: 'İstanbul',
    smmm: 'SMMM stajı henüz başlamadı; Staja Giriş Sınavı\'na (SGS) hazırlanıyor',
    sirketler: 'KPMG (hizmet verdiği yer: Borusan Holding ve grup şirketleri), Crowe, Satguru, Asset GLİ',
    programlar: 'SAP, Logo Tiger, Orka, Luca, İleri Excel, Flovo',
    isler: 'fiş ve fatura kaydı, banka ve cari mutabakat, mizan kontrolü, ay sonu kapanış, personel masrafları, kur değerlemesi, KDV mahsubu ve tahakkuku, rutin beyannameler (KDV-1, KDV-2, MUHSGK, damga), gelir ve gider tahakkukları (181, 381, 180, 280), 258 yapılmakta olan yatırımlar ve aktifleştirme, duran varlık yeniden değerleme, enflasyon düzeltmesi (698), geçici ve kurumlar vergisi beyannameleri, KKEG hazırlığı, bordro',
    detay: 'KPMG (son işyeri, 1,5 yıl, Haziran 2026\'da ayrıldı; SAP FI, SAP MM, Flovo): bordrosu KPMG\'de, hizmeti Borusan Holding ve grup şirketlerine verdi; İKİSİ TEK İŞTİR. MIRO ile alış faturası, FI\'da satış faturası ve banka ekstresi, Flovo ile personel masrafı, cari mutabakat, rutin beyannameler, geçici ve kurumlar vergisi beyannameleri. DESTEK: transfer fiyatlandırması, e-Defter, ay sonu banka kur ve TFRS (IFRS) değerlemeleri. Ayrılma: ücret ve zam politikası. Crowe (1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri: 2 lojistik, turizm, otomotiv, inşaat, e-ticaret perakende, teknoloji): genel muhasebe, bordro ve SGK bildirgeleri (YALNIZ perakende müşterisi, 20-25 çalışan), 1 şirket kuruluşu, kapanış ve tasfiye, denetçiyle iç denetim çalışması, stok sayımı. Ayrılma: daha geniş sorumluluk. Satguru (1,5 yıl; Logo Tiger; turizm): ilk 6 ay ön muhasebe (fatura, banka kontrolü, cari mutabakat), sonra genel muhasebe sorumlusu (rutin beyannameler, gelir gider tabloları, acente komisyonu, dövizli fatura, konaklama vergisi). Ayrılma: sorumluluğunu büyütmek. Asset GLİ (2 ay; muhasebe dışı denizyolu lojistik operasyonu): gemi teslim tarihi, mal cinsi ve tonaj girişi. Ayrılma: şirket küçüldü',
    askerlik: 'Muaf',
    ingilizce: 'B1',
    baslama: 'Hemen',
    ek: 'Seyahat engeli yok; maaş beklentisi net 50-55 bin TL (brüt ~65 bin TL)'
  };
  /*
   * Enerji deneyimi (EPİAŞ, YEKDEM, enerji şirketi) yalnız enerji şirketi görüşmesinde söylenir (aday onayı, 25.12.2026 11:44).
   * Diğer görüşmelerde "Borusan Holding ve grup şirketleri" denir; istem, hazır cevap ve süzgeç buna uyar.
   */
  const ENERJI_CUMLE = ' Bu şirketlerden biri Borusan EnBW Enerji (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını bizzat yaptı.';
  const ENERJI = { isler: `${VARSAYILAN.isler}, EPİAŞ satış faturaları ve uzlaştırma tahakkukları, YEKDEM gelir/tahakkuk kayıtları`, detay: VARSAYILAN.detay.replace(' MIRO ile', `${ENERJI_CUMLE} MIRO ile`) };
  const ALANLAR = Object.keys(VARSAYILAN);
  const SINIR = { ek: 600, isler: 700, detay: 1800 };
  /*
   * İlk sürümün varsayılanları (24.12.2026 15:13). Ayarlar kaydedilince bütün alanlar yazıldığından, kullanıcının
   * hiç değiştirmediği eski varsayılan yeni kesinleşen bilgiyi gölgeler. Sürümsüz kayıtta yalnız birebir eski değer yenilenir;
   * kullanıcının kendi yazdığına dokunulmaz.
   */
  const SURUM = '12'; // 25.12.2026 11:44: enerji ifadeleri yalnız enerji şirketinde ·  24.12.2026 22:48: seyahat ve ücret beklentisi kesinleşti; boş "diğer bilgiler" alanı bununla dolar
  // 24.12.2026 21:25: Crowe'daki müşteri sayısı (7) eklendi
  // 24.12.2026 22:00: SGK bildirgelerini bizzat verdi, müşterinin 20-25 çalışanı vardı, bir şirket kuruluşu yaptı
  const ESKI_9 = { detay: 'KPMG (son işyeri, 1,5 yıl, Haziran 2026\'da ayrıldı; SAP FI, SAP MM, Flovo): bordrosu KPMG\'de, hizmeti Borusan Holding ve grup şirketlerine verdi; İKİSİ TEK İŞTİR. Bu şirketlerden biri Borusan EnBW Enerji (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını bizzat yaptı. MIRO ile alış faturası, FI\'da satış faturası ve banka ekstresi, Flovo ile personel masrafı, cari mutabakat, rutin beyannameler, geçici ve kurumlar vergisi beyannameleri. DESTEK: transfer fiyatlandırması, e-Defter, ay sonu banka kur ve TFRS (IFRS) değerlemeleri. Ayrılma: ücret ve zam politikası sorumluluğuyla örtüşmedi. Crowe (1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri: 2 lojistik, turizm, otomotiv, inşaat, e-ticaret perakende, teknoloji): genel muhasebe, bordro (YALNIZ perakende müşterisi), şirket kuruluşu, kapanış ve tasfiye, denetçiyle iç denetim çalışması, yıl sonu stok sayımı. Ayrılma: daha geniş sorumluluk. Satguru (1,5 yıl; Logo Tiger; turizm): ilk 6 ay ön muhasebe (fatura, banka kontrolü, cari mutabakat), sonra genel muhasebe sorumlusu (rutin beyannameler, gelir gider tabloları, acente komisyonu, dövizli fatura, konaklama vergisi). Ayrılma: sorumluluğunu büyütmek. Asset GLİ (2 ay; muhasebe dışı denizyolu lojistik operasyonu): gemi teslim tarihi, mal cinsi, adet ve tonaj girişi, günlük rapor. Ayrılma: şirket küçüldü' };
  // 24.12.2026 21:41: müşteri sektörleri ve bordronun yalnız bir müşteriye yapıldığı kesinleşti
  const DETAY_8 = 'KPMG (son işyeri, 1,5 yıl, Haziran 2026\'da ayrıldı; SAP FI, SAP MM, Flovo): bordrosu KPMG\'de, hizmeti Borusan Holding ve grup şirketlerine verdi; İKİSİ TEK İŞTİR. Bu şirketlerden biri Borusan EnBW Enerji (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını bizzat yaptı. MIRO ile alış faturası, FI\'da satış faturası ve banka ekstresi, Flovo ile personel masrafı, cari mutabakat, rutin beyannameler, geçici ve kurumlar vergisi beyannameleri, 258 yatırımlar, yeniden değerleme. DESTEK: transfer fiyatlandırması, e-Defter, ay sonu banka kur ve TFRS (IFRS) değerlemeleri. Ayrılma: ücret ve zam politikası sorumluluğuyla örtüşmedi. Crowe (1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri firmaya baktı): genel muhasebe, bordro, şirket kuruluşu, kapanış ve tasfiye, denetçiyle iç denetim çalışması, yıl sonu stok sayımı. Ayrılma: daha geniş sorumluluk. Satguru (1,5 yıl; Logo Tiger; turizm): ilk 6 ay ön muhasebe (fatura, banka kontrolü, cari mutabakat, arşiv), sonra genel muhasebe sorumlusu (rutin beyannameler, gelir gider tabloları, ek raporlar, acente komisyonu, dövizli fatura, konaklama vergisi). Ayrılma: sorumluluğunu büyütmek. Asset GLİ (2 ay; muhasebe dışı denizyolu lojistik operasyonu; YALNIZ SORULURSA söyle): gemi teslim tarihi, mal cinsi, adet ve tonaj girişi, günlük rapor. Ayrılma: şirket küçüldü';
  const ESKI_8 = { detay: DETAY_8 };
  const DETAY_7 = DETAY_8.replace('(1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri firmaya baktı)', '(1 yıl; Orka, Luca; müşteri firmalara hizmet veren mali müşavirlik ve denetim ofisi)');
  const ESKI_7 = { detay: DETAY_7 };
  // 24.12.2026 20:46: enerji şirketi adıyla ve yapılan işlerle kesinleşti (sürüm 5'te adsızdı, sürüm 4'te yoktu)
  const ENERJI_6 = ' Bu şirketlerden biri Borusan EnBW Enerji Yatırımları ve Üretim A.Ş. (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258 yatırımlar ve yeniden değerleme işlerini yaptı; EPİAŞ ve YEKDEM kaydına yalnız hazırlandı, yaptığını söyleme.';
  const ENERJI_5 = ' Hizmet verdiği grup şirketlerinden biri enerji şirketiydi (orada genel muhasebe hizmeti verdi; santral, EPİAŞ ya da YEKDEM işi yaptığını söyleme).';
  // 24.12.2026 20:51: EPİAŞ ve YEKDEM kayıtlarını bizzat yaptığı kesinleşti (sürüm 6'da "hazırlandı" yazıyordu)
  const ENERJI_7 = ENERJI_6.replace('258 yatırımlar ve yeniden değerleme işlerini yaptı; EPİAŞ ve YEKDEM kaydına yalnız hazırlandı, yaptığını söyleme.', '258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını bizzat yaptı.').replace(' Yatırımları ve Üretim A.Ş.', '');
  const ISLER_6 = VARSAYILAN.isler.replace(', EPİAŞ satış faturaları ve uzlaştırma tahakkukları, YEKDEM gelir/tahakkuk kayıtları', '');
  const ESKI_6 = { isler: ISLER_6, detay: DETAY_7.replace(ENERJI_7, ENERJI_6) };
  const ESKI_5 = { isler: ISLER_6, detay: DETAY_7.replace(ENERJI_7, ENERJI_5) };
  const ESKI_4 = { isler: ISLER_6, detay: DETAY_7.replace(ENERJI_7, '') };
  const ESKI_3 = {
    sirketler: 'Borusan, KPMG, Crowe, Satguru',
    programlar: 'SAP, Logo Tiger, Orka, İleri Excel, Flovo',
    isler: 'fiş ve fatura kaydı, banka ve cari mutabakat, mizan kontrolü, ay sonu kapanış, personel masrafları, kur değerlemesi, KDV mahsubu ve tahakkuku, rutin beyannameler (KDV-1, KDV-2, MUHSGK, damga), gelir ve gider tahakkukları (181, 381, 180, 280), 258 yapılmakta olan yatırımlar ve aktifleştirme, duran varlık yeniden değerleme, enflasyon düzeltmesi (698); kurumlar vergisi ve KKEG hazırlığına destek',
    detay: 'Borusan: SAP FI ve SAP MM (MIRO ile fatura kaydı). Alış ve satış faturalarının kaydı, cari hesap mutabakatı, personel masraflarının kaydı (Flovo masraf uygulaması), banka ekstresi kaydı ve banka kur değerlemesi. KDV, MUHSGK (muhtasar) ve damga vergisi beyannamelerini hazırladı. DESTEK verdiği işler: geçici ve kurumlar vergisi beyannameleri, transfer fiyatlandırması, e-Defter, ay sonu kapanış ve TFRS (IFRS) değerlemeleri'
  };
  const ESKI_2 = {
    sirketler: 'Borusan, KPMG, Crowe, Satguru',
    programlar: 'SAP, Logo Tiger, Orka, İleri Excel',
    isler: 'fiş ve fatura kaydı, banka ve cari mutabakat, mizan kontrolü, ay sonu kapanış, personel masrafları, kur değerlemesi, KDV mahsubu ve tahakkuku, rutin beyannameler (KDV-1, KDV-2, MUHSGK, damga), gelir ve gider tahakkukları (181, 381, 180, 280), 258 yapılmakta olan yatırımlar ve aktifleştirme, duran varlık yeniden değerleme, enflasyon düzeltmesi (698), kurumlar vergisi taslağı ve KKEG hazırlığı'
  };
  const ESKI = {
    universite: 'Anadolu Üniversitesi Açıköğretim Fakültesi (AÖF) İşletme Yönetimi',
    sirketler: 'Crowe, KPMG, Borusan, Satguru',
    programlar: 'Logo Tiger, Orka, Excel',
    isler: 'fiş ve fatura kaydı, banka ve cari mutabakat, personel masrafları, kur değerlemesi, KDV mahsubu ve tahakkuku, rutin beyannameler, mizan kontrolü, ay sonu kapanış'
  };

  const fold = (t) => String(t || '').toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/[üû]/g, 'u').replace(/â/g, 'a').replace(/î/g, 'i').replace(/\u0307/g, '');
  const duz = (t) => ` ${fold(t).replace(/[’'`´]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

  /* ---------- Görüşme bağlamı: seçili şirket ve ilan ---------- */
  let baglam = () => ({ ad: '', ilan: '' });
  const setBaglam = (f) => { if (typeof f === 'function') baglam = f; };
  const bag = () => { try { const b = baglam() || {}; const ad = String(b.ad || ''); return { ad: ad === 'Genel' ? '' : ad, ilan: String(b.ilan || '') }; } catch { return { ad: '', ilan: '' }; } };
  const ENERJI_RE = / (enerji\w*|energy|elektrik\w*|enbw|yekdem|epdk|ruzgar\w*|fiba\w*) /;
  const enerjiMi = () => { const b = bag(); return ENERJI_RE.test(duz(b.ad || b.ilan)); };
  const DANISMAN_RE = / (nazali\w*|kpmg|crowe\w*|deloitte|pwc|pricewaterhouse\w*|ey|ernst|grant thornton|bdo|mazars|forvis|rsm|danismanl\w*|musavir\w*|denetim\w*|ymm|smmm|outsourc\w*|mali hukuk\w*|advisory|consulting) /;
  // 'danisman' | 'reel' | '' (şirket seçilmedi ve ilandan anlaşılmıyor)
  function sirketTuru() {
    const b = bag();
    if (b.ad) return DANISMAN_RE.test(duz(b.ad)) ? 'danisman' : 'reel';
    return / (nazali\w*|mali musavirlik (ofis|firma|sirket)\w*|outsource (muhasebe|hizmet)\w*|ymm ofis\w*) /.test(duz(b.ilan)) ? 'danisman' : '';
  }
  const EK_GRUP = { ye: 'na', de: 'nda', den: 'ndan', nin: 'nun', yi: 'nu', '': '' };
  const enerjiAd = (t, en) => String(t || '').replace(/Borusan\s+EnBW(?:\s+(?:Enerji|Energy))?(?:\s+Yatırımları ve Üretim A\.Ş\.)?(?:['’]([a-zçğıöşü]+))?/gi, (m, e) => (en ? 'the Borusan group' : `Borusan grubu${EK_GRUP[(e || '').toLowerCase()] || ''}`));
  // Model cevabı ve eski kayıtlar: enerji ifadesi yalnız enerji şirketinde ya da görüşmeci adını andıysa kalır
  function enerjiSil(t, soru, en) {
    const s = String(t || '');
    if (enerjiMi() || !/enbw|ep[iİ]a[şs]|yekdem|enerji sektör/i.test(s)) return s;
    const y = enerjiAd(s, en).replace(/enerji sektöründeki (şirket|firma)ler(in|e|de)?/gi, 'grup şirketleri$2').replace(/grup şirketleriin/g, 'grup şirketlerinin').replace(/grup şirketlerie/g, 'grup şirketlerine').replace(/grup şirketleride/g, 'grup şirketlerinde');
    if (/ (epias|yekdem)\w* /.test(duz(soru))) return y;
    const k = cumleler(y).filter((c) => !/ (epias|yekdem)\w* /.test(duz(c))).join('');
    return k.trim() ? k : y.replace(/ep[iİ]a[şs]\S*(?:\s+(?:ve|and)\s+yekdem\S*)?|yekdem\S*/gi, en ? 'sales' : 'satış');
  }

  // Boş alan "bilgi yok" demektir; alan hiç kaydedilmediyse varsayılan geçerlidir
  function profil(kayit) {
    const p = {};
    ALANLAR.forEach((k) => {
      let v = kayit && typeof kayit === 'object' && typeof kayit[k] === 'string' ? kayit[k] : VARSAYILAN[k];
      if (k === 'ek' && kayit?.surum === SURUM && typeof kayit.ek !== 'string') v = '';
      const eski = kayit && (kayit.surum === '9' ? ESKI_9 : kayit.surum === '8' ? ESKI_8 : kayit.surum === '7' ? ESKI_7 : kayit.surum === '6' ? ESKI_6 : kayit.surum === '5' ? ESKI_5 : kayit.surum === '4' ? ESKI_4 : kayit.surum === '3' ? ESKI_3 : kayit.surum === '2' ? ESKI_2 : !kayit.surum ? ESKI : null);
      if (eski && eski[k] && v.trim() === eski[k]) v = VARSAYILAN[k];
      if (ENERJI[k] && (v.trim() === ENERJI[k] || v.trim() === VARSAYILAN[k])) v = enerjiMi() ? ENERJI[k] : VARSAYILAN[k];
      if (k === 'ek' && !v.trim() && kayit && /^([1-9]|10|11)$/.test(kayit.surum)) v = VARSAYILAN.ek;
      p[k] = String(v).replace(/\s+/g, ' ').trim().slice(0, SINIR[k] || 160);
    });
    // V10'un alanı yalnız serbest nottu. O sürümün ücret varsayımını sadece eski kayıt okunurken koru.
    if (kayit?.surum === '10' && !/maaş|ücret|beklenti/i.test(p.ek)) {
      Object.defineProperty(p, 'eskiUcret', { value: VARSAYILAN.ek });
    }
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
    ['SAP', 'sap(?: ?(?:fi\\/mm|fi|mm|co|s\\/4hana|s4hana|hana|ecc))?'], ['Logo Tiger', 'logo tiger|tiger'], ['Logo', 'logo'], ['Orka', 'orka'], ['Luca', 'luca'], ['Netsis', 'netsis'], ['Mikro', 'mikro(?! ?(?:işletme|isletme|ihracat|ölçek|olcek|kredi|düzey|duzey|iktisat|ekonomi|girişim))(?: (?:yazılım|yazilim|erp|jump|fly))?'],
    ['Zirve', 'zirve (?:yazılım|yazilim|program|müşavir|musavir|ticari)'], ['Paraşüt', 'paraşüt|parasut'], ['Oracle', 'oracle'], ['NetSuite', 'netsuite'], ['Dynamics 365', '(?:microsoft )?(?:dynamics(?: 365)?|d365)'], ['Navision', 'navision'], ['Eta', 'eta (?:yazılım|yazilim|program|sql)'], ['Flovo', 'flovo']
  ];
  const H = 'a-zçğıöşüâîû0-9';
  const progRe = (kalip, b = 'gi') => new RegExp(`(^|[^${H}])(${kalip})(?:(['’])([a-zçğıöşü]+))?(?![${H}])`, b);
  // "Logo" kaydı "Logo Tiger"ı, "Logo Tiger" kaydı "Logo"yu kapsar
  const izinli = (ad, p) => { const l = fold(p.programlar); return l.includes(fold(ad)) || (/^Logo/.test(ad) && /logo|tiger/.test(l)); };
  const gecen = (t) => PROGRAM.filter(([, k]) => progRe(k, 'i').test(String(t || '')));
  const kayitsiz = (t, p) => gecen(t).filter(([ad]) => !izinli(ad, p)).map(([ad]) => ad);

  /* ---------- Biyografik konu algılama ---------- */
  const KULLANIM = / (kullandiniz|kullandin|kullaniyor musun\w*|biliyor musun\w*|bilginiz|bilgin|deneyim\w*|tecrube\w*|calistiniz|calistin|hakim misin\w*|used|use|worked with|work with|experience|familiar with|comfortable with|know) /;
  const TEKNIK = / (nasil|hangi (hesap|islem|rapor)\w*|kaydi|kaydeder\w*|muhasebelestir\w*|how|why|neden) /;
  // Profilde alanı olmayan sorular: [etiket, soruyu tanıyan kalıp, ek bilgi/CV'de aranacak kök]
  const DIGER = [
    ['medeni durum', / (evli mi\w*|evlisiniz|medeni (hal|durum)\w*|cocugunuz|nisanli|married) /, /evli|bekar|medeni|cocuk/],
    ['ehliyet', / (ehliyet\w*|surucu belge\w*|driving licen\w*) /, /ehliyet|surucu/],
    ['mezuniyet yılı veya ortalaması', / (not ortalama\w*|mezuniyet (yil|not|ortalama)\w*|kac(inci)? yilinda mezun|hangi yil mezun|gpa) /, /ortalama|mezuniyet|gpa/],
    ['doğum yeri', / (nerelisiniz|nerelisin|dogum yer\w*|memleket\w*) /, /dogum|memleket|nereli/],
    ['referans', / (referans (verebil\w*|olarak|gosterebil\w*|isim\w*)|referansiniz) /, /referans/],
    ['sertifika', / (sertifika\w* (var|neler|hangi)\w*|hangi sertifika\w*) /, /sertifika/]
  ];

  function konular(soru) {
    const n = duz(soru);
    const k = [];
    if ((/ (seyahat engel\w*|seyahat edebilir\w*|santrallere gidebilir\w*) /.test(n) || (/ travel\w* /.test(n) && / (can you|able|willing|restriction\w*|obstacle\w*|problem|open to|comfortable|available|okay) /.test(n))) && !/ (expense\w*|masraf\w*|agency|company) /.test(n)) k.push('seyahat');
    if ((/ (maas|ucret|net|brut) beklenti\w* | (salary|compensation|pay|wage) (expectation|requirement)\w* | (expected|desired|target) (gross |net |monthly )*(salary|pay|compensation) | how much (do you|would you like to|would you) (want|expect|earn|ask)\w* | (ne kadar|kac) (\w+ ){0,2}(maas|ucret) (istiyor|bekliyor|dusunuyor)\w* | (maas|ucret) (olarak )?(ne|kac|ne kadar) (\w+ )?(istiyor|bekliyor|dusunuyor)\w* | expect\w* (\w+ ){0,3}salary /.test(n)) && !/ (neden|why|calisanlarin|employees|market) /.test(n)) k.push('ucret');
    if (!/ (kdv|fatura\w*|tevkifat\w*|kayd\w*|kayit\w*|gider\w*|invoice\w*|vat) /.test(n) && ((/ reel sektor\w* /.test(n) && / (mi|mu|yoksa|donus\w*|donmek|kalmak|devam|dusunuyor\w*|tercih\w*|basvur\w*|istiyor\w*|ister\w*) /.test(n)) || (/ (danismanlik\w*|dis kaynak|outsourc\w*) /.test(n) && / (yoksa|tercih\w*|kalmak|devam etmek) /.test(n) && / (mi|mu|misiniz|musunuz|isters\w*) /.test(n)) || (/ (consulting|advisory|outsourcing) /.test(n) && / (industry|in house|corporate side|private sector) /.test(n)))) k.push('kariyer');
    if (!/ (bordro\w*|musteri\w*|personel\w*|yonet\w*|payroll|client\w*) /.test(n) && ((/ kac kisi\w* /.test(n) && / (ekip\w*|ekib\w*|ofis\w*|burada|orada|burda|orda|crowe\w*|kpmg\w*|satguru\w*|kisiydiniz) /.test(n)) || / (how (big|large) was (your|the) team|how many people were (in|on) (your|the) team) /.test(n))) k.push('ekip');
    if (!/ (fatura\w*|kdv|ihracat\w*|istisna\w*|kayd\w*|kayit\w*|invoice\w*|vat) /.test(n) && (/ (ingilizcenizi aktif|speaking tarafi\w*|speaking) /.test(n) || (/ yabanci (musteri|ortak|sirket|firma|ekip)\w* /.test(n) && / (oldu mu|calistiniz|var mi|deneyim\w*|toplanti\w*|gorus\w*) /.test(n)) || (/ (foreign|international) (clients?|partners?|teams?) /.test(n) && / (have you|did you|experience) /.test(n)))) k.push('yabanci');
    if (/ (askerlik\w*|askerliginiz\w*|muafsiniz|military (service|status|duty|obligation\w*)) /.test(n) && !/ (askerlik borclanma\w*|personel\w*|iscinin|calisanin|tazminat\w*) /.test(n)) k.push('askerlik');
    if (!k.includes('yabanci') && / (ingilizce|yabanci dil)\w* ((ne |hangi )?(seviye|duzey)\w*|nasil|ne kadar|biliyor\w*|konus\w*|var mi|yeterli\w*|iyi mi\w*|ne durumda)| (yabanci dil\w* var|english level|how is your english|your english) /.test(n)) k.push('ingilizce');
    if (/ (ne zaman|hemen|hangi tarih\w*|ne kadar surede) (\w+ ){0,2}(baslayabilir\w*|baslarsiniz|baslamay\w*)| (ihbar sureniz\w*|when can you start|notice period|start immediately) /.test(n) && !/ (kapanis\w*|mutabakat\w*|sayim\w*|denetim\w*|beyan\w*|berat\w*|hazirli\w*|amortisman\w*|proje\w*|calisanin|iscinin) /.test(n)) k.push('baslama');
    if ((/ staj\w* /.test(n) && !/ (stajyer\w*|staj program\w*|stajyerler\w*) /.test(n) && !/ staj(yer)? (ucret|maas|bordro|sgk|sigorta)\w* /.test(n)) || / (internship|smmm (belge\w*|ruhsat\w*|mis\w*|sinav\w*)|mali musavir(lik)? (mis\w*|belge\w*|ruhsat\w*|sinav\w*)|yeterlilik sinav\w*|sgs|cpa) /.test(n)) k.push('staj');
    if (/ (lise|liseyi|liseniz|lisede|meslek lisesi|lisesi|high school|vocational) /.test(n)) k.push('lise');
    if (!k.includes('lise') && / (hangi universite\w*|universiteniz\w*|hangi bolum\w*|mezun(iyet)?(sunuz|iyetiniz)|nereden mezun\w*|egitim durum\w*|egitiminiz\w*|which university|your degree|degree in|what did you study|where did you (graduate|study)|your education\w*|educational background) /.test(n)) k.push('egitim');
    else if (!k.includes('lise') && / (lisans|onlisans|on lisans|acikogretim|aof) /.test(n) && !/ (yuksek lisans|doktora|harc\w*|yazilim\w*|santral\w*|lisans bedel\w*) /.test(n) && / (mezun\w*|misiniz|misin|musunuz|okudu\w*|bitirdi\w*|diploma\w*|universite\w*) /.test(n)) k.push('egitim');
    if (/ (nerede|nerde|hangi ilce\w*|hangi semt\w*) (oturuyor\w*|yasiyor\w*|ikamet\w*|kaliyor\w*)| (oturuyorsunuz|ikamet\w*|oturdugunuz|where do you live|commute) /.test(n)
      || (/ (lokasyon\w*|ulasim\w*|ofisimiz\w*|ofise) /.test(n) && / (baktiniz|bakti|uygun|sorun|zor|nasil gel\w*|gidip gel\w*|gelebilir\w*|uzak|yakin|siz) /.test(n))) k.push('ikamet');
    if (/ (tecrube\w*|deneyim\w*|experience|calisiyorsunuz|calistiniz) /.test(n) && / (kac (yil|sene)\w*|(4|5|bes|dort) yil\w*|toplam|yeterli|how many years|years of) /.test(n) && !gecen(soru).length && !/ (excel|program\w*|sakla\w*) /.test(n)) k.push('sure');
    else if ((/ (en uzun|en cok) /.test(n) && / (calistiniz|calistin|calistiginiz) /.test(n)) || (/ (ilan\w*|istiyoruz|ariyoruz|bekliyoruz) /.test(n) && / (\d{1,2}|uc|dort|bes|alti|yedi) yil\w* /.test(n) && / (siz|sizin|sizde|dort|4) /.test(n))) k.push('sure');
    const pr = gecen(soru);
    if (/ flovo (nedir|ne ise yarar) /.test(n) || (pr.length && (KULLANIM.test(n) || / (neler yaptiniz|hangi isleri yaptiniz|hangi modul\w*) /.test(n)) && !TEKNIK.test(n)) || / (hangi (muhasebe |erp )?(program\w*|yazilim\w*|sistem\w*|erp\w*)|which (erp|accounting|software)\w*) /.test(n)) k.push('program');
    return k;
  }

  /* ---------- İş geçmişi: şirket bazlı kısa hazır cevaplar (adayın kesin beyanı, 24.12.2026 16:27) ----------
   * Yalnız "Şirket ayrıntısı" alanı değiştirilmediyse kullanılır; aday metni değiştirirse model o metinden anlatır.
   * must: Prova ölçütleri. KPMG ile Borusan TEK iştir. Asset GLİ yalnız sorulursa anlatılır.
   */
  const GECMIS_KONU = 'İş Geçmişi';
  const GECMIS = [
    { id: 'gecmis:genel', q: 'Daha önce çalıştığınız yerlerde neler yaptınız?',
      cevap: 'Toplam dört yıl muhasebe tecrübem var. İlk olarak Satguru\'da bir buçuk yıl çalıştım. Ön muhasebeyle başladım, altı ay sonra genel muhasebenin sorumluluğunu aldım. Ardından Crowe\'da bir yıl yedi müşteri firmanın muhasebesini yürüttüm. Son olarak bir buçuk yıl KPMG\'de çalıştım. KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim. Orada SAP kullandım; beyannameleri, 258 yatırımlarını ve yeniden değerlemeyi yürüttüm.',
      must: { 'dört yıl': /dört yıl|4 yıl/i, 'Satguru': /satguru/i, 'Crowe': /crowe/i, 'KPMG üzerinden Borusan': /kpmg üzerinden borusan/i, 'SAP': /\bsap\b/i } },
    { id: 'gecmis:kpmg', q: 'KPMG\'de ne iş yaptınız, Borusan\'da hangi işlerden sorumluydunuz?',
      cevap: 'Son işyerim KPMG\'ydi, bordrom da oradaydı. KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim. Bir buçuk yıl SAP FI ve MM kullandım. MIRO\'da alış faturalarını, FI\'da satış faturalarını ve banka ekstrelerini işledim. Rutin beyannameler ile geçici ve kurumlar vergisi beyannamelerini hazırladım. 258 yatırımlarını ve yeniden değerlemeyi de yürüttüm. Transfer fiyatlandırması, e-Defter ve ay sonu değerlemelerine destek verdim.',
      must: { 'bordro KPMG': /bordro/i, 'KPMG üzerinden Borusan': /kpmg üzerinden borusan/i, 'SAP FI / MM': /\bFI\b[\s\S]*\bMM\b/, 'MIRO': /miro/i, 'beyannameler': /beyanname/i, '258 / yeniden değerleme': /258[\s\S]*yeniden değerleme/i, 'destek ayrımı': /destek/i } },
    { id: 'gecmis:kpmg_borusan', q: 'KPMG ve Borusan iki ayrı işyeri mi, bordronuz neredeydi?',
      cevap: 'KPMG ve Borusan tek bir iş, iki ayrı işyeri değil. Bordrom KPMG\'deydi. Hizmeti ise Borusan Holding ve grup şirketlerine veriyordum. Denetim değil, dış kaynak genel muhasebe hizmetiydi.',
      must: { 'tek iş': /tek bir iş|aynı iş/i, 'bordro KPMG': /bordro[\s\S]*kpmg/i, 'hizmet Borusan': /borusan/i } },
    { id: 'gecmis:kpmg_ayrilma', q: 'KPMG\'den neden ayrıldınız?',
      cevap: 'Haziran 2026\'da ayrıldım. Ücret ve zam politikası, üstlendiğim sorumlulukla örtüşmedi. Sorumlulukla karşılığın dengeli olduğu bir yerde devam etmek istiyorum.',
      must: { 'Haziran 2026': /haziran 2026/i, 'ücret ve zam politikası': /ücret|zam/i, 'sorumluluk': /sorumlulu/i } },
    { id: 'gecmis:crowe', q: 'Crowe\'da ne iş yaptınız?',
      cevap: 'Crowe\'da bir yıl çalıştım, Orka ve Luca kullandım. Orası bir mali müşavirlik ve denetim ofisiydi, yedi müşteri firmaya bakıyordum. Firmaların genel muhasebesini baştan sona yürüttüm. Bordroyu ise yalnız e-ticaret perakende müşterimize yaptım. Bir şirketin kuruluşunu yaptım, kapanış ve tasfiye işlemlerinde çalıştım. Denetçiyle birlikte iç denetim çalışmalarına ve yıl sonu stok sayımlarına katıldım.',
      must: { 'bir yıl': /bir yıl|1 yıl/i, 'Orka ve Luca': /orka[\s\S]*luca|luca[\s\S]*orka/i, 'genel muhasebe / bordro': /bordro/i, 'kuruluş / tasfiye': /kuruluş|tasfiye/i, 'iç denetim / sayım': /iç denetim|sayım/i } },
    { id: 'gecmis:crowe_ayrilma', q: 'Crowe\'dan neden ayrıldınız?',
      cevap: 'Daha geniş sorumluluk almak ve mesleki olarak gelişmek istedim. Crowe\'dan bu nedenle ayrıldım.',
      must: { 'daha geniş sorumluluk': /sorumluluk/i, 'mesleki gelişim': /geliş/i } },
    { id: 'gecmis:satguru', q: 'Satguru\'da ne iş yaptınız?',
      cevap: 'Satguru\'da bir buçuk yıl çalıştım, Logo Tiger kullandım. İlk altı ay fatura kayıtları, banka kontrolleri, cari mutabakat ve arşivle ilgilendim. Altıncı aydan sonra genel muhasebenin sorumlusu oldum. Rutin beyannameleri, gelir gider tablolarını ve istenen ek raporları hazırladım. Turizm tarafında acente komisyonu, dövizli fatura ve konaklama vergisi kayıtlarını yaptım.',
      must: { 'bir buçuk yıl': /bir buçuk yıl|1,5 yıl/i, 'Logo Tiger': /logo tiger/i, 'ilk altı ay ön muhasebe': /altı ay/i, 'genel muhasebe sorumlusu': /genel muhasebe/i, 'turizm muhasebesi': /acente|konaklama/i } },
    { id: 'gecmis:satguru_ayrilma', q: 'Satguru\'dan neden ayrıldınız?',
      cevap: 'Sorumluluk alanımı büyütmek ve kariyerimi geliştirmek istedim. Orada ön muhasebeden genel muhasebe sorumluluğuna kadar gelmiştim.',
      must: { 'sorumluluğu büyütmek': /sorumluluk/i, 'kariyer gelişimi': /kariyer|geliş/i } },
    { id: 'gecmis:asset', q: 'CV\'nizdeki Asset GLİ dönemini ve kısa boşluğu anlatır mısınız?',
      cevap: 'Asset GLİ\'de iki ay, denizyolu lojistik operasyonunda çalıştım. Gemilerin teslim tarihi, mal cinsi, adet ve tonaj bilgilerini sisteme giriyordum. Yöneticiye günlük rapor veriyordum. Şirket ticari kararla küçülmeye gitti, ben de asıl alanım olan muhasebeye döndüm.',
      must: { 'iki ay': /iki ay|2 ay/i, 'denizyolu lojistik': /denizyolu|lojistik/i, 'küçülme': /küçül/i, 'muhasebeye dönüş': /muhasebeye dön/i } },
    { id: 'gecmis:simdi', q: 'Şu an çalışıyor musunuz, Haziran\'dan beri ne yapıyorsunuz?',
      cevap: 'Şu an çalışmıyorum, Haziran 2026\'da KPMG\'den ayrıldım. SMMM Staja Giriş Sınavı\'na hazırlanıyorum. Hemen başlayabilirim.',
      must: { 'Haziran 2026': /haziran 2026/i, 'sınav hazırlığı': /staja giriş/i, 'hemen başlar': /hemen/i } },
    { id: 'gecmis:sira', q: 'Satguru\'dan sonra nerelerde çalıştınız?',
      cevap: 'Satguru\'dan sonra iki ay Asset GLİ\'de, lojistik operasyonunda çalıştım. Ardından muhasebeye döndüm ve Crowe\'a geçtim. Crowe\'dan sonra KPMG\'ye geçtim. KPMG üzerinden Borusan Holding ve grup şirketlerine hizmet verdim.',
      must: { 'Asset GLİ kısa dönem': /asset/i, 'Crowe': /crowe/i, 'KPMG üzerinden Borusan': /kpmg üzerinden borusan/i } },
    { id: 'gecmis:sik_degisim', q: 'Neden bu kadar sık iş değiştirdiniz?',
      cevap: 'Her geçişte sorumluluğum arttı. Satguru\'da ön muhasebeden genel muhasebe sorumluluğuna geldim. Crowe\'da yedi müşteri firmanın muhasebesini yürüttüm. KPMG üzerinden Borusan Holding\'e SAP ile hizmet verdim. Şimdi uzun süre çalışacağım bir şirket arıyorum.',
      must: { 'artan sorumluluk': /sorumlulu/i, 'Satguru': /satguru/i, 'Crowe': /crowe/i, 'KPMG üzerinden Borusan': /kpmg üzerinden borusan/i, 'uzun süreli hedef': /uzun süre/i } },
    { id: 'gecmis:enerji', q: 'Enerji sektöründe deneyiminiz var mı?',
      cevap: 'Evet, var. KPMG üzerinden Borusan EnBW Enerji\'ye genel muhasebe hizmeti verdim. Şirket elektrik üretimi ve satışı yapıyor. Fatura ve banka kayıtlarını, cari mutabakatları ve beyannameleri yürüttüm. 258 yatırımlarını ve yeniden değerlemeyi de orada yaptım. EPİAŞ satış faturalarını ve YEKDEM gelir tahakkuklarını bizzat kaydettim.',
      must: { 'Borusan EnBW Enerji': /enbw/i, 'fatura / banka / mutabakat': /mutabakat/i, 'KPMG üzerinden': /kpmg üzerinden/i, '258 / aktifleştirme': /258|aktifleştir/i, 'EPİAŞ ve YEKDEM kaydı': /EPİAŞ[\s\S]*YEKDEM/i } },
    { id: 'gecmis:epias', q: 'EPİAŞ ve YEKDEM kayıtlarını bizzat yaptınız mı?',
      cevap: 'Evet, Borusan EnBW Enerji\'de bizzat yaptım. EPİAŞ satış faturalarını ve uzlaştırma tahakkuklarını kaydettim. YEKDEM gelirini ve tahakkuklarını da ben işledim. Ay sonunda uzlaştırma verisiyle 181 borç, 600 alacak çalışır. Kesin faturada 181 kapanır, 391\'e KDV yazılır.',
      must: { 'bizzat yaptım': /bizzat/i, 'Borusan EnBW Enerji': /enbw/i, 'EPİAŞ faturası': /EPİAŞ/i, 'YEKDEM geliri': /yekdem/i, '181 / 600 tahakkuku': /\b181\b[\s\S]*\b600\b/ } },
    { id: 'gecmis:bordro_calisan', q: 'Bordrosunu yaptığınız müşterinin kaç çalışanı vardı?',
      cevap: 'Yaklaşık 20-25 çalışanı vardı. Bordroyu her ay ben hazırladım, SGK bildirgelerini de ben verdim. Tek müşteriydi ama bütün süreci kendim yürüttüm.', cevapEn: 'They had around 20 to 25 employees. I prepared the payroll and submitted the SSI declarations. It was one client, but I handled the full process myself every month.',
      must: { '20-25 çalışan': /20[- ](to )?25/i, 'SGK bildirgeleri': /sgk|ssi/i, 'bütün süreç': /bütün süre|full process/i } },
    { id: 'gecmis:kurulus', q: 'Crowe\'da kaç şirketin kuruluşunu yaptınız?',
      cevap: 'Crowe\'da bir şirketin kuruluşunu yaptım. Kapanış ve tasfiye işlemlerinde de çalıştım.', cevapEn: 'I set up one company at Crowe. I also worked on closing and liquidation.',
      must: { 'bir şirket': /bir şirketin|one company/i, 'kapanış / tasfiye': /tasfiye|liquidation/i } },
    // Adayın sabit İngilizce tanıtımı (hazir.js): NAZALI dışındaki görüşmelerde genel kapanışla
    { id: 'gecmis:tanitim', uzun: true, q: 'Could you briefly introduce yourself?', cevap: HAZIR ? HAZIR.tanitimMetni(false) : '',
      must: { 'four years': /four years/i, 'degree': /degree/i, 'Satguru / Logo Tiger': /satguru[\s\S]*logo tiger/i, 'Crowe, seven clients': /crowe[\s\S]*seven clients/i, 'KPMG payroll, Borusan service': /kpmg[\s\S]*borusan/i, 'June 2026': /june 2026/i, 'entrance exam / start': /entrance exam[\s\S]*immediately/i, 'closing': /long-term role/i } },
    { id: 'gecmis:tanitim_tr', uzun: true, q: 'Kendinizden bahseder misiniz?', cevap: HAZIR ? HAZIR.tanitimMetniTr(false) : '', cevapEn: HAZIR ? HAZIR.tanitimMetni(false) : '',
      must: { 'dört yıl': /dört yıl/i, 'lisans': /lisans/i, 'Satguru / Logo Tiger': /satguru[\s\S]*logo tiger/i, 'Crowe, yedi müşteri': /crowe[\s\S]*yedi müşteri/i, 'KPMG bordro, Borusan hizmet': /bordrom kpmg[\s\S]*borusan/i, 'Haziran 2026': /haziran 2026/i, 'sınav / hemen başlar': /giriş sınavı[\s\S]*hemen/i, 'kapanış': /uzun vadeli/i } }
  ].map((x) => ({ konu: GECMIS_KONU, allowErp: true, ...x }));

  // İngilizce karşılıklar: aynı gerçekler, B1 düzeyinde kısa cümleler
  const GECMIS_EN = {
    genel: 'I have four years of accounting experience in total. I started at Satguru and worked there for a year and a half. Then I worked at Crowe for a year. My last job was at KPMG, for a year and a half. Through KPMG, I provided general accounting services to Borusan Holding and its group companies.',
    kpmg: 'KPMG was my last employer, and I was on their payroll. Through KPMG, I provided general accounting services to Borusan Holding and its group companies. I used SAP FI and MM for a year and a half. I posted invoices and bank statements, and I prepared tax returns. I also worked on construction in progress and asset revaluation.',
    kpmg_borusan: 'KPMG and Borusan were one job, not two. I was on KPMG payroll. I provided outsourced accounting services to Borusan Holding. It was general accounting, not audit.',
    kpmg_ayrilma: 'I left KPMG in June 2026. The salary policy did not match my responsibilities. I am looking for a better balance now.',
    crowe: 'I worked at Crowe for a year, and I used Orka and Luca. I handled general accounting for seven client companies. I did payroll for one of them, an e-commerce retailer. I set up one company, and worked on closing and liquidation. I joined internal audit work and year-end stock counts.',
    crowe_ayrilma: 'I left Crowe because I wanted broader responsibility. I also wanted to grow professionally.',
    satguru: 'I worked at Satguru for a year and a half, and I used Logo Tiger. For the first six months, I handled invoices, bank checks and account reconciliations. After that, I became responsible for general accounting. I prepared monthly tax returns and income and expense reports.',
    satguru_ayrilma: 'I left Satguru because I wanted more responsibility. I had already moved from basic bookkeeping to general accounting there.',
    asset: 'I worked at Asset GLI for two months, in sea freight operations. I entered delivery dates, cargo type and tonnage. The company downsized, so I went back to accounting.',
    simdi: 'I am not working at the moment. I left KPMG in June 2026. I am preparing for the CPA internship entrance exam. I can start immediately.',
    sira: 'After Satguru, I worked at Asset GLI for two months, in logistics operations. Then I went back to accounting and joined Crowe. After Crowe, I moved to KPMG. Through KPMG, I served Borusan Holding.',
    sik_degisim: 'I took on more responsibility with each move. At Satguru, I moved from basic bookkeeping to general accounting. At Crowe, I handled accounting for seven client companies. Through KPMG, I served Borusan Holding with SAP. Now I want to stay with one company for a long time.',
    enerji: 'Yes, I do. Through KPMG, I provided general accounting services to Borusan EnBW Energy. The company produces and sells electricity. I handled invoices, bank records, reconciliations and tax returns. I also worked on construction in progress and asset revaluation there. I booked EPIAS sales invoices and YEKDEM income accruals myself.',
    epias: 'Yes, I did it myself at Borusan EnBW Energy. I booked EPIAS sales invoices and settlement accruals. I also recorded YEKDEM income and its accruals. At month-end, we debit 181 and credit 600 with settlement data. The final invoice closes 181 and adds VAT.'
  };
  GECMIS.forEach((x) => { x.cevapEn = GECMIS_EN[x.id.slice(7)] || x.cevapEn || x.cevap; });
  const KPMG_TR = GECMIS.find((x) => x.id === 'gecmis:kpmg');
  const ENERJI_GECMIS = { kpmg: {
    cevap: KPMG_TR.cevap.replace(' Bir buçuk yıl SAP', ' Borusan EnBW Enerji\'de EPİAŞ satış faturalarını ve YEKDEM tahakkuklarını kaydettim. Bir buçuk yıl SAP'),
    cevapEn: KPMG_TR.cevapEn.replace(' I posted invoices', ' At Borusan EnBW Energy, I booked EPIAS sales invoices and YEKDEM accruals. I posted invoices') } };
  // Enerji şirketi dışındaki görüşmede doğrudan sorulursa: aynı gerçek, şirket ve piyasa adı verilmeden
  const ENERJI_GENEL = { cevap: 'Evet, KPMG üzerinden hizmet verdiğim grup şirketlerinden biri bu alandaydı. Orada fatura, banka, mutabakat ve beyannameleri yürüttüm. Satış faturalarını ve gelir tahakkuklarını da ben kaydettim.', cevapEn: 'Yes. Through KPMG, one of the Borusan group companies I served was in that sector. I handled invoices, bank records, reconciliations and tax returns there.' };
  const GENEL_GECMIS = { enerji: ENERJI_GENEL, epias: ENERJI_GENEL };
  // Prova kartları: enerji kalemleri yalnız enerji şirketinde
  const provaGecmis = () => (enerjiMi() ? GECMIS.map((x) => (ENERJI_GECMIS[x.id.slice(7)] ? { ...x, ...ENERJI_GECMIS[x.id.slice(7)] } : x)) : GECMIS.filter((x) => !['gecmis:enerji', 'gecmis:epias'].includes(x.id)));
  // "Tell me about yourself" / "Kendinizden bahseder misiniz?": sabit metin. Aday iş geçmişini değiştirdiyse kullanılmaz
  const tanitim = (soru, kayit = null, isEn = true) => (HAZIR && HAZIR.tanitimMi(soru) && varsayilanGecmis(profil(kayit)) ? GECMIS.find((x) => x.id === (isEn ? 'gecmis:tanitim' : 'gecmis:tanitim_tr')) : null);

  const AYRILMA = / (ayrildiniz|ayrildin|ayrilma (neden|sebeb|sebep)\w*|ayrilmak istediniz|ayrilis\w*|biraktiniz|biraktin|ciktiniz|did you leave|you left|reason for leaving) /;
  const NE_IS_EN = / (did you do|were you doing|your (role|job|duties|tasks|responsibilit\w*)|responsible for|tell me about your (time|work|job|role)|what was your) /;
  const NE_IS = / (neler|ne is|ne yap\w*|hangi is\w*|gorev\w*|sorumlu\w*|anlat\w*|bahse\w*|calistiniz|calistin|calismissiniz|kac (yil|ay)\w*|ne kadar (sure|calis)\w*|deneyim\w*|tecrube\w*) /;
  // Şirket geçmişi sorusu → GECMIS kalemi; teknik=true ise yalnız adı geçen şirket ve ayrılma soruları
  function gecmis(soru, kayit = null, teknik = false) {
    if (!varsayilanGecmis(profil(kayit)) || gecen(soru).length) return null;
    const n = duz(soru);
    const al = (id) => { const x = GECMIS.find((y) => y.id === `gecmis:${id}`); const d = (enerjiMi() ? ENERJI_GECMIS : GENEL_GECMIS)[id]; return x && d ? { ...x, ...d } : x; };
    const s = / satguru\w* /.test(n); const c = / crowe\w* /.test(n); const k = / kpmg\w* /.test(n); const b = / borusan\w* /.test(n);
    if (/ is(ler)? degistir(mek|me|iyor\w*) (ist\w*|neden\w*|sebeb\w*|sebep\w*) /.test(n) || / want to (change|switch) (jobs?|companies) /.test(n)) return al('kpmg_ayrilma');
    if ((/ how many (employees|people|staff|workers) /.test(n) && / (client|they|company|payroll|retailer|there|it) /.test(n) || / kac (calisan\w*|kisi\w*|personel\w*|isci\w*) /.test(n) && / (vardi|bordro\w*|musteri\w*) /.test(n)) && !/ (team|manage\w*|work with|your company|we|ekip\w*|ekibi\w*|yonet\w*|kpmg\w*|borusan\w*|satguru\w*|nasil|how do) /.test(n)) return al('bordro_calisan');
    if ((/ how many (company setups|setups|company formations|companies did you (set up|establish|form)) /.test(n) || / kac (tane )?(sirket|firma)\w* kurulus\w* /.test(n)) && !/ (gun|days|cost|ucret) /.test(n)) return al('kurulus');
    if (/ (neden|niye|nicin|why) /.test(n) && (/ is(ler)? degistir\w* /.test(n) || / kisa sure\w* calis\w* /.test(n) || / (change|changed|changing|switch\w*) (jobs?|companies)/.test(n))) return al('sik_degisim');
    if (/ (epias\w*|yekdem\w*) /.test(n) && / (yaptiniz mi|yapmis miydiniz|yapiyor muydunuz|kaydettiniz mi|kestiniz mi|islediniz mi|bizzat|calistiniz mi|deneyim\w*|tecrube\w*|have you|did you|experience) /.test(n) && !/ (nasil|neden|how|why) /.test(n)) return al('epias');
    if (/ (enerji\w*|energy) /.test(n) && !/ (neden|niye|nicin|nasil|hangi|why|how|what|which|vergi\w*|beyan\w*|kayd\w*|kayit\w*|epias\w*|yekdem\w*|kimlik\w*) /.test(n) && / (deneyim\w*|tecrube\w*|calistiniz|calistin|experience|worked) /.test(n)) return al('enerji');
    if (/ (hangi enerji (sirket|firma)\w*|which energy company) /.test(n) || (/ enbw\w* /.test(n) && (NE_IS.test(n) || NE_IS_EN.test(n)) && !AYRILMA.test(n) && !TEKNIK.test(n) && !/ (beyanname\w*|kdv|258|degerleme\w*|hata\w*|zorlan\w*|ornek\w*) /.test(n))) return al('enerji');
    if (s + c + (k || b) > 1) return null; // birden çok şirket: model hepsini sırayla anlatır
    if (/ (asset gli\w*|assetgli\w*|gli|asset(te|ten|de|den)) /.test(n) || (/ (cv\w*|ozgecmis\w*|kariyer\w*|arada|calisma) /.test(n) && / (bosluk\w*|bosluga|boslugu) /.test(n) && !/ haziran\w* /.test(n))) return al('asset');
    if (/ (su an\w*|suan|halen|hala) (calisiyor\w*|bir yerde calis\w*|nerede calis\w*)/.test(n) || (/ (haziran\w*|alti aydir|son alti ay\w*) /.test(n) && / (beri|neden calismi\w*|ne yap\w*|neler yap\w*|calismi\w*) /.test(n))) return al('simdi');
    // "Satguru'dan sonra ne yaptınız?" o şirketin kendisi değil, sıralamadır
    if (/ (satgurudan|crowedan|crowedan|kpmgden|borusandan) (sonra|once) /.test(n) && !AYRILMA.test(n)) return / (kpmgden|borusandan) sonra /.test(n) ? al('simdi') : / (kpmgden|borusandan) once /.test(n) ? al('crowe') : al('sira');
    if (/ (after|before) (satguru|crowe) /.test(n) && !/ why /.test(n)) return al('sira');
    if (AYRILMA.test(n)) return s ? al('satguru_ayrilma') : c ? al('crowe_ayrilma') : k || b || / (neden|niye|nicin|sebeb\w*|sebep\w*|why|reason) /.test(n) ? al('kpmg_ayrilma') : null;
    if ((k || b) && (/ (bordro\w*|sigorta\w*|ayri|ayni|hangisi\w*|dis kaynak|outsource\w*|kadro\w*|payroll) /.test(n) || (k && b && / or /.test(n)) || (k && b && / m[iu] /.test(n)) || (k && / (denetci\w*|denetim\w*) /.test(n) && / m[iu]\w* /.test(n)))) return al('kpmg_borusan');
    if ((s || c || k || b) && NE_IS_EN.test(n) && !/ (tax return\w*|vat|mistake\w*|difficult\w*|challeng\w*|example) /.test(n)) return s ? al('satguru') : c ? al('crowe') : al('kpmg');
    if (/ what are you doing (now|these days|at the moment|currently) /.test(n)) return al('simdi');
    if (/ (are you|you) (currently |still )?(working|employed)( now| currently| at the moment)? /.test(n) && !/ (with|on|under|years?|how|overtime|remote\w*) /.test(n)) return al('simdi');
    if ((s || c || k || b) && NE_IS.test(n) && !TEKNIK.test(n) && !/ (beyanname\w*|kdv|258|degerleme\w*|mutabakat\w*|hata\w*|zorlan\w*|durum\w*|ornek\w*) /.test(n)) return s ? al('satguru') : c ? al('crowe') : al('kpmg');
    if (!teknik && !/ (hedef\w*|gelecek\w*|beyanname\w*) /.test(n) && / (daha once|onceki|bugune kadar|gecmis\w*|is deneyim\w*|tecrubeleriniz\w*|calistiginiz (yer|kurum|sirket|firma|is)\w*) /.test(n) && / (neler yap\w*|ne yaptiniz|ne is yap\w*|neler vardi|gorev\w*|anlat\w*|bahse\w*) /.test(n)) return al('genel');
    return null;
  }

  const istenen = (soru) => { const m = duz(soru).match(/ (\d{1,2}|bes|alti|yedi|sekiz|dokuz|on|five|six|seven|eight|ten) (yil|years?)/); return m ? Number(m[1]) || YAZIYLA[m[1]] || 0 : 0; };
  const sayEn = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] || '');
  const varsayilanGecmis = (p) => ['detay', 'sirketler', 'isler', 'yil', 'programlar'].every(k =>
    p[k] === VARSAYILAN[k] || (ENERJI[k] && p[k] === ENERJI[k]));
  const sabitUygun = kayit => {
    const p = profil(kayit);
    return varsayilanGecmis(p) && ALANLAR.every(k => k === 'ek' || p[k] === VARSAYILAN[k] || p[k] === ENERJI[k]);
  };
  const sirketOzet = (p) => say(liste(p.sirketler).slice(0, 3).map((x) => x.replace(/\s*\([^)]*\)/, '')));
  function gercek(konu, p, soru, en) {
    const n = yilSayi(p);
    const prog = liste(p.programlar);
    const erp = prog.filter((x) => !/excel|word|office|flovo/i.test(x));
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
        return `${/meslek|ticaret/.test(fold(soru)) && !/meslek/i.test(tur) ? 'Meslek lisesi değil, ' : ''}${tur} mezunuyum${okul ? `; ${okul}'nda okudum` : ''}.${p.universite ? ` Ardından ${uniKisa(p)} ${lisansMi(p) ? 'lisansını' : 'bölümünü'} çalışırken bitirdim.` : ''}`.replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'));
      }
      case 'egitim': return !p.universite || (en && p.universite !== VARSAYILAN.universite) ? '' : en ? `I hold ${lisansMi(p) ? 'a bachelor\'s' : 'a'} degree in Business Administration from Anadolu University. I completed it while working.` : `${uniKisa(p)} ${lisansMi(p) ? 'lisans ' : ''}mezunuyum. Okulu çalışırken bitirdim.`;
      case 'askerlik': return !p.askerlik ? '' : /muaf/i.test(p.askerlik) ? (en ? 'I am exempt from military service.' : 'Askerlikten muafım.') : en ? '' : `Askerlik durumum: ${p.askerlik.replace(/[.\s]+$/, '')}.`;
      case 'ingilizce': return !p.ingilizce ? '' : en ? `My English is at ${p.ingilizce} level.` : `İngilizcem ${p.ingilizce} düzeyinde.`;
      case 'kariyer': {
        if (!varsayilanGecmis(p)) return '';
        const t = sirketTuru();
        if (t === 'danisman') return en ? 'I want to stay in outsourcing and advisory. I got used to this way of working at Crowe and KPMG. Working with many clients helps me grow. I want to specialise in tax and legislation.' : 'Danışmanlık ve dış kaynak tarafında kalmak istiyorum. Crowe ve KPMG\'de bu çalışma düzenine alıştım. Birden fazla müşteriyle çalışmak beni geliştiriyor. Vergi ve mevzuat tarafında uzmanlaşmak istiyorum.';
        return t !== 'reel' ? '' : en ? 'I want to do end-to-end accounting inside one company. My outsourcing years gave me a strong base. Now I want to own the process from booking to closing and tax returns.' : 'Şirket içinde, uçtan uca muhasebe yapmak istiyorum. Dış kaynak tarafında farklı firmalar gördüm, temelim oradan geliyor. Artık kayıttan kapanışa ve beyannameye kadar tek şirketin sürecini üstlenmek istiyorum.';
      }
      case 'ekip': return !varsayilanGecmis(p) || / (kpmg|borusan|satguru)\w* /.test(duz(soru)) ? '' : en ? 'At Crowe, we were around fifty people.' : 'Crowe\'da yaklaşık elli kişiydik.';
      case 'yabanci': return !p.ingilizce ? '' : en ? 'I know the accounting terms in English. I keep practising my speaking.' : 'Muhasebe terimlerini İngilizce biliyorum. Konuşma pratiğimi de geliştiriyorum.';
      case 'olay': return !varsayilanGecmis(p) ? '' : en ? 'At KPMG, serving Borusan, I found a difference in a month-end account reconciliation. I checked the SAP FI and MM records and found the cause. With my manager\'s approval, I corrected it before closing.' : 'KPMG üzerinden Borusan\'da ay sonu cari mutabakatında bir fark gördüm. SAP FI ve MM kayıtlarını karşılaştırıp nedenini buldum. Kapanıştan önce yönetici onayıyla düzelttim.';
      case 'seyahat': return !/seyahat engel\w* yok/.test(ekBilgi(p, 'seyahat')) ? '' : en ? 'I have no travel restrictions. I can travel for work.' : 'Seyahat engelim yok. İş için seyahat edebilirim.';
      case 'ucret': {
        const m = ucretBilgi(p);
        if (!m) return '';
        return en ? `My expectation is ${m[0]} to ${m[1]} thousand liras net per month.${m[2] ? ` That is about ${m[2]} thousand liras gross.` : ''} I'm open to discussing it based on the role.` : `Beklentim aylık net ${m[0]}-${m[1]} bin TL aralığında.${m[2] ? ` Bu, brüt yaklaşık ${m[2]} bin TL eder.` : ''} Görevin kapsamına göre konuşabiliriz.`;
      }
      case 'edefter': return !varsayilanGecmis(p) ? '' : en ? 'I supported the e-Ledger process for Borusan, through KPMG. I did not run it on my own.' : 'e-Defter sürecine KPMG üzerinden Borusan\'da destek verdim. Süreci tek başıma yürütmedim.';
      case 'baslama': return !p.baslama ? '' : /hemen/i.test(p.baslama) ? (en ? 'I can start immediately.' : 'Hemen başlayabilirim.') : en ? '' : `İşe başlama durumum: ${p.baslama.replace(/[.\s]+$/, '')}.`;
      case 'ikamet': return !p.ilce ? '' : en ? `I live in ${p.ilce}, ${p.il || 'Istanbul'}. The commute works for me.` : `${bulunma(p.ilce)} oturuyorum. Ofisinize ulaşım benim için sorun olmaz.`;
      case 'sure': return !n ? '' : en ? `I have ${SAYI_EN[n] || n} years of experience in total${istenen(soru) > n ? ', slightly below what you asked for' : ''}, mainly at ${sayEn(liste(p.sirketler).slice(0, 3).map((x) => x.replace(/\s*\([^)]*\)/, '')))}.` : varsayilanGecmis(p) ? `Toplam ${yaz(n)} yıl muhasebe tecrübem var.${istenen(soru) > n ? ' İstediğiniz sürenin biraz altındayım.' : ''} Satguru'da bir buçuk, Crowe'da bir, KPMG'de bir buçuk yıl çalıştım. KPMG'deyken Borusan Holding ve grup şirketlerine hizmet verdim.` : `Toplam ${yaz(n)} yıl tecrübem var.${istenen(soru) > n ? ' İstediğiniz sürenin biraz altındayım.' : ''}${sirketOzet(p) ? ` Bu sürede ${sirketOzet(p)} tarafında çalıştım.` : ''} Kayıt, mutabakat ve beyanname işlerinin içindeydim.`;
      case 'program': {
        if (!erp.length) return '';
        // "Crowe'da hangi programı kullandınız?": yalnız o işyerindeki program söylenir
        if (varsayilanGecmis(p) && !gecen(soru).length) {
          const q = duz(soru);
          const yer = [[/ satguru\w* /, 'Satguru\'da Logo Tiger kullandım.', 'I used Logo Tiger at Satguru.'], [/ crowe\w* /, 'Crowe\'da Orka ve Luca kullandım.', 'I used Orka and Luca at Crowe.'], [/ (kpmg|borusan)\w* /, 'KPMG üzerinden Borusan\'da SAP FI ve MM kullandım. Personel masraflarında Flovo vardı.', 'I used SAP FI and MM for Borusan, through KPMG. I used Flovo for employee expenses.']].filter((x) => x[0].test(q));
          if (yer.length) return yer.map((x) => x[en ? 2 : 1]).join(' ');
        }
        if (/ flovo (nedir|ne ise yarar) /.test(duz(soru)) && varsayilanGecmis(p)) return 'Flovo, personel masraf uygulaması. Borusan\'ın personel masraflarını oradan kontrol edip kaydettim.';
        const yok = kayitsiz(soru, p);
        const var_ = gecen(soru).map(([ad]) => ad).filter((ad, i, l) => izinli(ad, p) && !(ad === 'Logo' && l.includes('Logo Tiger')));
        // Borusan'daki SAP deneyimi (adayın beyanı): modül ve iş adıyla somut cevap
        if (!yok.length && var_.length === 1 && var_[0] === 'SAP' && varsayilanGecmis(p)) {
          return en ? 'Yes, I used SAP FI and MM for a year and a half. I was employed by KPMG and served Borusan Holding. I posted purchase invoices with MIRO, and sales invoices and bank statements in FI.'
            : 'Evet, SAP\'yi bir buçuk yıl kullandım. KPMG üzerinden Borusan\'a hizmet verirken FI ve MM tarafındaydım. MIRO ile alış faturalarını, FI\'da satış faturalarını ve banka ekstrelerini işledim.';
        }
        const YER = { 'Logo Tiger': ['Logo Tiger\'ı Satguru\'da bir buçuk yıl', 'Logo Tiger at Satguru for a year and a half'], Logo: ['Logo Tiger\'ı Satguru\'da bir buçuk yıl', 'Logo Tiger at Satguru for a year and a half'], Orka: ['Orka\'yı Crowe\'da bir yıl', 'Orka at Crowe for a year'], Luca: ['Luca\'yı Crowe\'da bir yıl', 'Luca at Crowe for a year'], Flovo: ['Flovo\'yu Borusan\'ın personel masrafları için bir buçuk yıl', 'Flovo for Borusan expense claims'] };
        if (!yok.length && var_.length === 1 && YER[var_[0]] && varsayilanGecmis(p)) return en ? `Yes, I used ${YER[var_[0]][1]}.` : `Evet, ${YER[var_[0]][0]} kullandım.`;
        if (!yok.length && var_.length) {
          const diger = erp.filter((x) => !var_.some((v) => fold(x).includes(fold(v))));
          return en ? `Yes, I have used ${sayEn(var_)}.${diger.length ? ` I have also worked with ${sayEn(diger)}.` : ''}` : `Evet, ${say(var_)} kullandım.${diger.length ? ` Ayrıca ${say(diger)} ile de çalıştım.` : ''}`;
        }
        if (yok.length && var_.length) {
          return en ? `I have used ${sayEn(var_)}, but not ${yok.join(' or ')}. The accounting logic is similar, so I can adapt quickly.`
            : `${say(var_)} kullandım. ${say(yok)} programını doğrudan kullanmadım. Muhasebe mantığı aynı, kısa sürede uyum sağlarım.`;
        }
        if (en) return yok.length ? `I have not used ${yok.join(' or ')} directly. I worked with ${sayEn(erp)}. The accounting logic is similar, so I can adapt quickly.` : `I worked with ${sayEn(erp)}, and I use Excel heavily for checks and matching.`;
        return yok.length ? `${say(yok)} programını doğrudan kullanmadım. ${say(erp)} kullandım. Fatura, onay ve mutabakat mantığı aynı, kısa sürede uyum sağlarım.`
          : `Günlük işte ${say(erp)} kullandım.${/excel/i.test(p.programlar) ? (/ileri/.test(fold(p.programlar)) ? ' Excel\'i de ileri düzeyde kullanıyorum.' : ' Kontrol ve eşleştirmede Excel\'i yoğun kullanıyorum.') : ''}`;
      }
      case 'degerleme': return en ? 'For tax purposes I used the PPI-based revaluation rate, not an appraisal report. Appraisal reports belong to IAS 16.' : `VUK'ta Yİ-ÜFE'ye dayanan yeniden değerleme ${/değerleme/i.test(p.isler) ? 'oranını kullandım' : 'oranı kullanılır'}, artış 522 hesaba alınır. Uzman raporu yalnız TMS 16'dadır, vergi matrahını değiştirmez.`;
      case 'bildirim': return en ? 'I have not prepared TURKSTAT or CBRT reports, or tax cross-checks, myself. But I understand the logic of legal reporting and can adapt quickly.' : 'TÜİK, TCMB bildirimi ve karşıt incelemeyi bizzat yapmadım. Ama yasal bildirim ve belge toplama mantığına hâkimim, hızlı uyum sağlarım.';
      case 'bordro': return en ? 'I handled payroll for one Crowe client, an e-commerce retail company.' : 'Crowe\'da bordroyu yalnız bir müşteriye, e-ticaret perakende şirketine yaptım.';
      case 'kpmg': return en ? 'I was on KPMG payroll and provided outsourced general accounting to Borusan Holding and its group companies.' : 'KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim.';
      case 'isyeri': return en ? 'I used Logo Tiger at Satguru, Orka and Luca at Crowe, and SAP at KPMG for Borusan.' : 'Satguru\'da Logo Tiger, Crowe\'da Orka ve Luca kullandım. KPMG üzerinden Borusan\'da SAP ile çalıştım.';
      default: return '';
    }
  }
  // "net 50-55 bin TL (brüt ~65 bin TL)" → [50, 55, 65]; aday "diğer bilgiler" alanından değiştirebilir
  // Alanda bu konu yazmıyorsa adayın kesinleşen bilgisi geçerlidir; kendi yazdığı her zaman önceliklidir
  const ekBilgi = (p, kok) => (fold(p.ek).includes(kok) ? fold(p.ek) : kok === 'beklenti' && p.eskiUcret ? fold(p.eskiUcret) : '');
  const ucretBilgi = (p) => { const m = ekBilgi(p, 'beklenti').match(/maas beklenti\w*[^.;]*?(\d{2,3}) ?- ?(\d{2,3}) bin(?:[^.;]*?brut\D*(\d{2,3}) ?bin)?/); return m ? [m[1], m[2], m[3] || ''] : null; };
  /* Kısa ve kesin iki bilgi: işyeri süresi, e-Defter rolü (varsayılan iş geçmişi değişmediyse) */
  function kisaGercek(n, p, en) {
    if (!varsayilanGecmis(p) || n.trim().split(' ').length > 14) return null;
    const S = [[/ satguru\w* /, 'I worked at Satguru for one and a half years, using Logo Tiger.', 'Satguru\'da bir buçuk yıl çalıştım, Logo Tiger kullandım.'], [/ crowe\w* /, 'I worked at Crowe for one year, using Orka and Luca.', 'Crowe\'da bir yıl çalıştım, Orka ve Luca kullandım.'], [/ (kpmg|borusan)\w* /, 'I worked at KPMG for one and a half years, serving Borusan Holding and its group companies.', 'KPMG\'de bir buçuk yıl çalıştım. Borusan Holding ve grup şirketlerine hizmet verdim.']];
    if (/ how long (did|have|were) you | how many years (did|have) you (work|spend|been) | (ne kadar|kac yil|kac sene) (sure )?(calis\w*|kaldin\w*) /.test(n)) {
      const x = S.filter((y) => y[0].test(n));
      if (x.length === 1) return { konu: 'gecmis', cevap: x[0][en ? 1 : 2], uyari: '' };
    }
    if (/ (e ledger|e defter\w*|edefter\w*) /.test(n) && / (have you|did you|do you have|experience|hazirladiniz mi|yaptiniz mi|yuklediniz mi|yuruttunuz mu|deneyim\w*|tecrube\w*) /.test(n) && !/ (how|what|when|nasil|ne zaman|nedir|vat|kdv|muhsgk|and|ve|there|orada) /.test(n)) return { konu: 'edefter', cevap: gercek('edefter', p, '', en), uyari: '' };
    if (/ did you work (at|for|in) borusan /.test(n)) return { konu: 'kpmg', cevap: gercek('kpmg', p, '', en), uyari: '' };
    return null;
  }
  const lisansMi = (p) => /(^|[^a-zçğıöşü])lisans/i.test(p.universite) && !/ön ?lisans/i.test(p.universite);
  const uniKisa = (p) => p.universite.replace(/\s*\((?:AÖF|(?:Ön ?)?Lisans)\)/gi, '').replace(/Açıköğretim Fakültesi /, '');

  /*
   * Tek konulu biyografik soru → { konu, cevap, uyari }. Birden çok konu sorulduysa null (modele kilitle birlikte gider).
   * Profilde/CV'de karşılığı olmayan kişisel soruda uyari dolu gelir.
   */
  function yanit(soru, kayit, { isEn = false, cv = '', teknik = false } = {}) {
    const p = profil(kayit);
    const n = duz(soru);
    const t = tanitim(soru, kayit, isEn);
    if (t) return { konu: 'gecmis', cevap: t.cevap, uyari: '' };
    const g = gecmis(soru, kayit, teknik);
    if (g) return { konu: 'gecmis', cevap: isEn ? g.cevapEn : g.cevap, uyari: '' };
    const kg = kisaGercek(n, p, isEn);
    if (kg) return kg;
    const k = konular(soru);
    // "Burada hangi programı kullandınız?": hangi işyeri olduğu önceki konuşmadadır, model bağlamdan söyler
    if (k.length === 1 && k[0] === 'program' && varsayilanGecmis(p) && !gecen(soru).length && / (burada|burda|orada|orda) /.test(n) && !/ (satguru|crowe|kpmg|borusan)\w* /.test(n)) return null;
    if (k.length > 1 || n.trim().split(' ').length > 32) return null;
    if (k.length === 1) {
      const cevap = gercek(k[0], p, soru, isEn);
      if (!cevap && ['ucret', 'seyahat', 'kariyer'].includes(k[0])) return null; // aday farklı biçimde yazmış: model oradan söyler
      const sureSor = k[0] === 'program' && / (kac (yil|ay|sene)\w*|ne kadar (sure|zaman)\w*|how long) /.test(n);
      return cevap ? { konu: k[0], cevap, uyari: sureSor && !varsayilanGecmis(p) ? 'Profilinde bu programın kullanım süresi yok: süreyi kendin ekle.' : KONU_NOT[k[0]] || '' } : eksik({ staj: 'SMMM staj durumu', lise: 'lise', egitim: 'eğitim', ikamet: 'ikamet', sure: 'tecrübe süresi', program: 'kullandığın programlar', askerlik: 'askerlik durumu', ingilizce: 'İngilizce düzeyi', baslama: 'işe başlama tarihi', ekip: 'ekip büyüklüğü', yabanci: 'yabancı müşteri deneyimi' }[k[0]], isEn);
    }
    if (bildirimMi(n) && !bildirimKayitli(p) && (/ (deneyim\w*|tecrube\w*|bilginiz|biliyor musun\w*|experience|familiar)/.test(n) || DENEYIM.test(n) || / hazirladiniz | verdiniz /.test(n)) && !/ (nasil|what is|what are|nedir) /.test(n)) return { konu: 'bildirim', cevap: gercek('bildirim', p, soru, isEn), uyari: BILDIRIM_UYARI };
    const d = DIGER.find((x) => x[1].test(n));
    if (!d || d[2].test(fold(`${p.ek} ${cv}`))) return null; // bilgi kayıtlı: model oradan söyler
    return eksik(d[0], isEn);
  }
  const KONU_NOT = { ekip: 'Bu sayı 25.12 görüşmesinde söylediğin rakam. Başka işyeri ya da yalnız muhasebe ekibi soruluyorsa kendi rakamını söyle.', yabanci: 'Toplantı ya da yazışma deneyimin varsa kendi gerçek örneğini ekle; kayıtta yok, uygulama uydurmaz.' };
  const BILDIRIM_UYARI = 'TÜİK, TCMB bildirimi ve karşıt incelemeyi bizzat yapmadın. "Yaptım" deme; mantığını bildiğini söyle.';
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
    // Oranla çarpmak artış tutarını verir; yeni değer için doğru ifade "oranında artırmak"
    [/yeniden değerleme oranı(?:yla| ile) çarp(arım|arız|arak|ıp|tım|ıyorum|ıyordum|ılır)/gi, (m, e) => `yeniden değerleme oranında ${e.toLowerCase() === 'ılır' ? 'artırılır' : 'artır' + { arım: 'ırım', arız: 'ırız', arak: 'arak', 'ıp': 'ıp', 'tım': 'dım', 'ıyorum': 'ıyorum', 'ıyordum': 'ıyordum' }[e.toLowerCase()]}`],
    // KPMG ile Borusan tek iştir: "KPMG ve Borusan'da" → "KPMG üzerinden Borusan'da"
    [/(?:KPMG ve Borusan|Borusan ve KPMG)(?: Holding)?(?: gibi (?:kurumsal )?(?:yapı|şirket|firma|yer|kurum)lar(?:da|ında)|['’]?[dt]a)(?![a-zçğıöşü])/g, 'KPMG üzerinden Borusan\'da'],
    [/(?:KPMG, Borusan(?: Holding)?|Borusan(?: Holding)?, KPMG)(?=,| ve )/g, 'KPMG'],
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
    en: 'SPOKEN STYLE (HARD RULE): max 15 words per sentence, max 7 sentences, max 85 words. Plain B1-B2 English with common accounting words, easy to read aloud; no rare or academic words. Talk, do not write an e-mail: use contractions (I\'m, didn\'t, don\'t, can\'t, it\'s); never use furthermore, moreover, additionally, consequently, nevertheless, in conclusion or "ensure compliance with"; say also, so, still, follow. No corporate clichés ("at the very center of", "authorization matrix", "broader perspective", "digital transformation goals").'
  };

  /* ---------- İstem kilidi ---------- */
  const DEGERLEME = 'YENİDEN DEĞERLEME AYRIMI: VUK mük. 298/Ç\'de Yİ-ÜFE\'ye dayanan yeniden değerleme oranı kullanılır, uzman raporu yoktur; yalnız enflasyon düzeltmesi uygulanmayan dönemde isteğe bağlıdır. Değer "oranla çarpılmaz", "oranında artırılır". Uzman raporu yalnız TMS 16\'dadır ve vergi matrahını değiştirmez.';
  // kisa: teknik soruda iş geçmişi ayrıntısı gönderilmez (ilk token süresi)
  function istem(kayit, isEn = false, { kisa = false } = {}) {
    const p = profil(kayit);
    const preset = sabitUygun(kayit) && !bildirimKayitli(p);
    if (p.sirketler !== VARSAYILAN.sirketler || p.programlar !== VARSAYILAN.programlar || p.yil !== VARSAYILAN.yil) {
      if (p.detay === VARSAYILAN.detay || p.detay === ENERJI.detay) p.detay = '';
      if (p.isler === VARSAYILAN.isler || p.isler === ENERJI.isler) p.isler = '';
    }
    if (kisa) { p.detay = ''; p.ek = p.ek === VARSAYILAN.ek ? '' : p.ek; }
    if (!enerjiMi()) ['isler', 'detay', 'ek'].forEach((k) => { p[k] = enerjiKelime(p[k]); });
    const hedef = { danisman: ['KARİYER HEDEFİ: danışmanlık/dış kaynak tarafında kalmak, çok müşteriyle çalışıp vergide uzmanlaşmak. "Reel sektör istiyorum" DEME.\n', 'CAREER GOAL: stay in outsourcing/advisory, work with many clients and specialise in tax. Never say the candidate wants to move to industry.\n'], reel: ['KARİYER HEDEFİ: şirket içinde uçtan uca muhasebe.\n', 'CAREER GOAL: end-to-end accounting inside one company.\n'] }[sirketTuru()] || ['', ''];
    const tekIs = /kpmg/i.test(p.sirketler) && /borusan/i.test(p.sirketler);
    const s = (e, v) => (v ? `${e}: ${v}` : '');
    if (isEn) {
      const facts = ['PERSONAL FACTS LOCK (overrides CV, notes, memory and earlier answers):', s('total experience', p.yil && `${p.yil} years (never more)`), s('high school', p.lise), s('university', p.universite), s('lives in', [p.ilce, p.il].filter(Boolean).join(', ')), s('CPA internship', p.smmm), s('employers ONLY', p.sirketler), s('software ONLY', p.programlar), s('work actually done (may say "I did")', p.isler), s('by employer', p.detay), s('military service', p.askerlik), s('English', p.ingilizce), s('can start', p.baslama), s('other', p.ek)].filter(Boolean).join(' | ')
      if (!preset) return facts + '\nUse only the supplied facts. Never invent employers, dates, achievements, software or amounts. If absent, say the fact is unknown.\n' + DIL_KURALI.en;
      return facts + '\nNever invent a personal fact, employer, project, software or figure that is not here or in the CV. For tasks marked DESTEK say "I supported", never "I prepared". If asked whether the candidate did something not listed, do not claim it; say briefly how it is done ("the way I know it is ...").\n' + (tekIs ? 'KPMG and Borusan are ONE job: payroll at KPMG, outsourced general accounting for Borusan Holding group companies. Never present them as two employers and never call it audit work. Mention Asset GLI only if asked.\n' : '') + 'The CPA (SMMM) internship has NOT started: never say it is in progress or completed. TURKSTAT reports, CBRT reports and tax cross-checks were NOT done personally: say so honestly, then say you understand the logic and adapt quickly. Never give client data, amounts or contract details; for health or military details say only "I am exempt from military service." Payroll and SSI: ONLY for one Crowe retail client, never at KPMG/Borusan. Never invent team size, meetings, correspondence or past incidents.\n' + hedef[1] + DIL_KURALI.en;
    }
    const facts = ['KİŞİSEL GERÇEKLER KİLİDİ (CV, not ve hafızadan üstündür)', s('toplam tecrübe', p.yil && `${p.yil} yıl (asla daha fazla deme)`), s('lise', p.lise), s('üniversite', p.universite), s('ikamet', [p.ilce, p.il].filter(Boolean).join(', ')), s('SMMM', p.smmm), s('çalıştığı yerler YALNIZ', p.sirketler), s('kullandığı programlar YALNIZ', p.programlar), s('bizzat yaptığı işler ("yaptım" denebilir)', p.isler), s('şirket ayrıntısı', p.detay), s('askerlik', p.askerlik && `${p.askerlik} (başka ayrıntı verme)`), s('İngilizce', p.ingilizce), s('işe başlama', p.baslama), s('diğer', p.ek)].filter(Boolean).join(' | ')
    if (!preset) return facts + '\nYalnız kayıtlı gerçekleri kullan. Şirket, tarih, olay, program ya da tutar uydurma. Kayıt yoksa belirt.\n' + DIL_KURALI.tr;
    return facts + '\nBurada ya da CV\'de olmayan kişisel bilgi, şirket, proje, program ve rakam UYDURMA. DESTEK yazan işlerde "destek verdim" de, "ben hazırladım" deme. ' + (enerjiMi() ? '258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını KPMG üzerinden Borusan EnBW Enerji\'de yaptı. ' : '258 ve yeniden değerlemeyi KPMG üzerinden Borusan grubunda yaptı. ') + 'Bordro/SGK YALNIZ Crowe\'da bir perakende müşterisine; KPMG/Borusan\'da bordro yapmadı. Ekip sayısı, toplantı, yazışma ve yaşanmış olay UYDURMA. Tutar/varlık örneği uydurma; kuralı referanstan anlat. "Yaptınız mı / kullandınız mı" sorusunda iş bu listede yoksa "yaptım, kullandım, rol aldım" DEME; "Kaydın mantığını şöyle bilirim" diye kısaca nasıl yapıldığını anlat.\n' + (tekIs ? 'KPMG VE BORUSAN TEK İŞTİR: bordro KPMG\'de, dış kaynak hizmet Borusan grubuna. "KPMG üzerinden Borusan\'da" de; iki ayrı işyeri gibi sayma, KPMG için "denetim yaptım" deme. Asset GLİ\'yi yalnız sorulursa söyle.\n' : '') + (/değerleme/i.test(p.isler) ? `${DEGERLEME}\n` : '') + hedef[0] + DIL_KURALI.tr;
  }

  // CV metninden kayıtlı olmayan program adlarını çıkarır (istem için; depodaki CV'ye dokunulmaz)
  const enerjiKelime = (t) => (enerjiMi() ? String(t || '') : enerjiAd(String(t || '').replace(/;?\s*Borusan EnBW Enerji dahil(?::\s*EPİAŞ,\s*YEKDEM)?/g, '')).replace(/[,;]?\s*(?:ve\s+|and\s+)?(?:EP[İI]A[ŞS]|YEKDEM)(?:['’]?[a-zçğıöşü]*)?(?:\s+(?:satış faturaları|uzlaştırma\S*|gelir\S*|tahakkuk\S*|kayıt\S*|kayd\S*))*/gi, ''));
  function cvTemizle(cv, kayit) {
    const p = profil(kayit);
    let s = enerjiKelime(cv);
    PROGRAM.forEach(([ad, k]) => { if (!izinli(ad, p)) s = s.replace(progRe(k), '$1'); });
    return s.replace(/\(\s*[,/;\s]*\)/g, '').replace(/([,;:])(\s*[,;])+/g, '$1').replace(/([.:;])\s*,/g, '$1').replace(/,\s*([.;)])/g, '$1').replace(/ {2,}/g, ' ').trim();
  }

  /* ---------- Cevap süzgeci ---------- */
  function cumleler(t) {
    return String(t || '').match(/[^.!?…\n]+(?:\.(?=\d)[^.!?…\n]+|\.(?=(?:lu|si|sayılı)\b)[^.!?…\n]+)*[.!?…]*[\s]*|\n+/g) || [];
  }
  const YAZIYLA = { bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, five: 5, six: 6, seven: 7, eight: 8, ten: 10, uc: 3, dort: 4, three: 3, four: 4 };
  const IDDIA = /(kullandim|kullaniyor(um|dum)|kullanarak|calistim|deneyimim|tecrubem|gerceklestir(dim|iyordum)|yurut(tum|uyorum|uyordum)|hakimim|hakimiyet|yaptim|uzerinden|i (have |ve |also |have also |had )?(used|worked|use|work|know)|using|my experience|experience (with|in))/;
  const OLUMSUZ = /(kullanmadim|calismadim|degil|yok(tur)?\b|dogrudan|have not|haven t|havent|did not|didn t|didnt|do not|don t|dont|never)/;

  const BILDIRIM = / (turkstat|tuik\w*|cbrt|tcmb\w*|merkez bankasi\w*|central bank|cross ?check\w*|karsit inceleme\w*) /;
  const bildirimMi = (n) => BILDIRIM.test(n) && !/ (kur|kuru\w*|kurlar\w*|doviz\w*|exchange|rates?|faiz\w*|currency) /.test(n);
  // Aday "Diğer bilgiler" ya da işler alanına kendisi yazarsa kilit kalkar
  const bildirimKayitli = (p) => BILDIRIM.test(duz(`${p.isler} ${p.ek}`));

  // "1,5 yıl" / "1.5 years" → "1 bucuk yil" (sadeleştirilmiş metin); ondalık yoksa verilen metin aynen döner
  const ONDALIK_YIL = /(\d)\s?[.,]\s?5(?=\s*(?:yıl|yil|sene|years?))/gi;
  const ondalikYil = (ham, n) => (/\d\s?[.,]\s?5\s*(?:yıl|yil|sene|year)/i.test(String(ham || '')) ? duz(String(ham).replace(ONDALIK_YIL, '$1 bucuk')) : n);

  function ihlal(cumle, p, soruProg, soruMetni = '') {
    // Kısaltmalar açılır ("haven't" → "have not"): dürüst olumsuz cümle iddia sanılmasın, "I've used" da kaçmasın
    const n = duz(cumle).replace(/ (have|has|had|did|do|does|is|are|was|were|would|could|should)nt(?= )/g, ' $1 not').replace(/ cant(?= )/g, ' can not').replace(/ wont(?= )/g, ' will not').replace(/ ive(?= )/g, ' i have').replace(/ im(?= )/g, ' i am');
    const b = [];
    if (!varsayilanGecmis(p) && / (i|my|we|\w+(?:dim|tim|dum|tum|yorum)) /.test(n)) {
      for (const ad of ['kpmg', 'crowe', 'satguru', 'borusan']) {
        if (n.includes(` ${ad}`) && !fold(p.sirketler).includes(ad)) b.push('sirket');
      }
    }
    const y = yilSayi(p);
    if (y) {
      // "1,5 yıl" noktalama silinince "5 yıl" sanılmasın: ondalık yıl "bir buçuk" olarak okunur
      const m = ondalikYil(cumle, n).match(/ (\d{1,2}|bes|alti|yedi|sekiz|dokuz|on|five|six|seven|eight|ten)( bucuk)? (yil|years?)\w* /);
      const v = m ? (Number(m[1]) || YAZIYLA[m[1]]) + (m[2] ? 0.5 : 0) : 0;
      if (v > y && / (tecrube\w*|deneyim\w*|calis\w*|is hayati\w*|meslek\w*|experience|askin) /.test(n) && !/ (ilan\w*|altinda\w*|icinde|sonra|hedef\w*|istiyor\w*|istediginiz|sakla\w*|less than|below) /.test(n)) b.push('sure');
    }
    if (!/meslek/i.test(p.lise) && / (meslek lise\w*|ticaret lise\w*|vocational)/.test(n) && !/ (degil\w*|olmasam|not) /.test(n)) b.push('lise');
    if (p.ilce && / (oturuyorum|ikamet ediyorum|ikamet ettigim|yasiyorum|oturdugum|i live in) /.test(n) && !n.includes(fold(p.ilce))) b.push('ikamet');
    if (/henuz baslamadi/.test(fold(p.smmm)) && ((/ staj\w* /.test(n) && / (bitti|bitirdim|tamamladim|tamamlandi|devam ediyor|yapiyorum|basladim|basladi|son (yil|donem)\w*|completed|finished) /.test(n) && !/ (baslamadi|baslamadim|sinavi gecince|gectigim zaman|not) /.test(n)) || / yeterlilik\w* (sinav\w*|belge\w*)/.test(n))) b.push('staj');
    if (/muaf/i.test(p.askerlik) && / askerli\w* /.test(n) && !/ muaf\w* /.test(n) && / (yaptim|tamamladim|bitirdim|tecil\w*|yapacagim|completed) /.test(n)) b.push('askerlik');
    if (/^[abc][12]$/i.test(p.ingilizce) && / (ingilizce\w*|english) /.test(n)) {
      const d = n.match(/ ([abc][12]) /);
      if ((d && d[1] !== p.ingilizce.toLowerCase()) || (/^[ab][12]$/i.test(p.ingilizce) && / (ileri|akici|anadil\w*|cok iyi|mukemmel|fluent|advanced|native) /.test(n) && !/ (excel|degil\w*|not) /.test(n))) b.push('ingilizce');
    }
    if (/hemen/i.test(p.baslama) && / (basla\w*|start) /.test(n) && !/ (hemen|immediately) /.test(n) && / (ihbar\w*|(bir|iki|uc|dort|\d+) (hafta|ay)\w* (sonra|icinde)|notice) /.test(n)) b.push('baslama');
    if (lisansMi(p) && / (on ?lisans)\w* /.test(n) && / (mezunuyum|bitirdim|okudum) /.test(n) && !/ degil /.test(n)) b.push('egitim');
    // İngilizce karşılıklar: süren/biten staj, yapılmış askerlik
    if (/henuz baslamadi/.test(fold(p.smmm)) && / (internship|cpa training|smmm training) /.test(n) && / (doing|completed|finished|started|ongoing|in progress|currently|continuing) /.test(n) && !/ (not|yet|after|will|before|once|exam) /.test(n)) b.push('staj');
    if (/muaf/i.test(p.askerlik) && / military /.test(n) && !/ exempt /.test(n) && / (completed|finished|did|done|served|postponed) /.test(n)) b.push('askerlik');
    if (!b.includes('askerlik') && / (exempt|muaf\w*) /.test(n) && / (health|medical|illness|disease|saglik|hastalik|rapor\w*) /.test(n) && / (military|askerli\w*|exempt) /.test(n)) b.push('askerlik');
    // TÜİK / TCMB bildirimi ve karşıt inceleme bizzat yapılmadı (adayın beyanı, 24.12.2026)
    if (bildirimMi(n) && !bildirimKayitli(p) && / (i|we) (\w+ ){0,2}(prepared|submitted|handled|completed|filed|sent|managed|did|made|reported|performed|carried out)| (hazirladim|hazirliyordum|verdim|gonderdim|yaptim|yapiyordum|yurutuyordum|yuruttum|tamamladim|ilgilendim) /.test(n) && !/ (not|never|myself either|bizzat (hazirlamadim|yurutmedim)|degil\w*) /.test(n)) b.push('bildirim');
    // Ücret beklentisi yalnız kayıtlı aralıkla söylenir
    const uc = ucretBilgi(p);
    if (!uc && / (maas beklenti\w*|salary expectation\w*|i expect) /.test(n) && /\d{2}/.test(n)) b.push('ucret');
    if (!/seyahat engel\w* yok/.test(ekBilgi(p, 'seyahat')) && / (seyahat engelim yok|i have no travel restrictions|i can travel) /.test(n)) b.push('seyahat');
    if (uc && / (beklenti\w*|expect\w*|looking for|istiyorum|dusunuyorum) /.test(n) && / (maas\w*|ucret\w*|salary|net|brut|gross|lira\w*|tl) /.test(n)) {
      const r = (cumle.match(/\d{2,3}(?:[.,]\d{3})?/g) || []).map((x) => Number(x.replace(/[.,]\d{3}$/, '')));
      if (r.length && r.some((x) => !uc.includes(String(x)))) b.push('ucret');
    }
    // Danışmanlık/outsource görüşmesinde "reel sektör istiyorum" denmez
    if (sirketTuru() === 'danisman' && !/ (degil|istemiyorum|not) /.test(n) && ((/ (reel sektor\w*|sirketin mutfa\w*|mutfagi olan|sirket ici\w*|sirketin icinde|industry|in house) /.test(n) && / (istiyorum|hedefliyorum|hedefim\w*|isterim|planliyorum|tercih\w*|odakli|yapiyorum|dogru buluyorum|want|prefer|plan|looking) /.test(n)) || / danismanlik (yerine|tarafindan cikmak) /.test(n) || / (enerji|uretim) (\w+ ){0,5}(firma|sirket)\w* (\w+ ){0,2}istiyorum /.test(n) || / basvuru\w* (\w+ ){0,3}(sirketlerin|reel) /.test(n))) b.push('kariyer');
    if (varsayilanGecmis(p)) {
      const ben = / (i|we|\w+(dim|dum|tim|tum|dik|duk|tik|tuk|yorum|yordum|yorduk|misti|mustu)|vardi|oldu) /.test(n);
      // Bordro KPMG/Borusan işinde yapılmadı ("KPMG bordrosundaydım" istihdam bilgisidir, serbesttir)
      if (/ (kpmg|borusan)\w* /.test(n) && !/ (crowe\w*|not|yapmadim|degildi) /.test(n) && (/ bordro(lar\w*|su(nu|nun)?|yu|ya|yla)? (\w+ )?(surec\w*|islem\w*|hesap\w*|tahakkuk\w*|hazirla\w*|destek|yaptim|yuruttum|ilgilen\w*|baktim)/.test(n) || / (handled|did|supported|prepared|managed|ran|processed|helped with) (\w+ ){0,3}payroll /.test(n)) || / sadece bordro degil /.test(n)) b.push('bordro');
      // Kayıtta olmayan ekip sayısı ("yaklaşık on kişilik ekiptik")
      if (/ (\d+|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kirk|altmis|yuz|two|three|four|five|six|seven|eight|ten|twenty|thirty) (bes |iki |uc |dort )?(kisi\w*|people|members|person) /.test(n) && / (ekip\w*|ekib\w*|kisiydik|kisilik\w*|team|we were) /.test(n) && !/ (elli|50|fifty|bordro\w*|calisan\w*|personel\w*|payroll|employees|musteri\w*) /.test(n)) b.push('ekip');
      // Kayıtta olmayan yabancı ortaklı toplantı / İngilizce yazışma
      if (ben && !/ yabanci (musteri|ortak|toplanti)/.test(duz(`${p.ek} ${p.isler}`)) && !/ (olmadi|degil|not|never|currency|doviz\w*) /.test(n) && (/ yabanci ortakli /.test(n) || (/ (yabanci\w*|ingilizce\w*|uluslararasi|english|foreign|international) /.test(n) && / (toplanti\w*|yazisma\w*|raporlama\w*|sunum\w*|meetings?|calls?|correspondence|emails?|reports?|presentations?) /.test(n) && / (katildim|katiliyordum|kullandim|kullaniyordum|yaptim|yapiyordum|sundum|konustum|yazdim|yuruttum|vardi|oldu|joined|attended|used|wrote|presented|led|had) /.test(n)) || / (sozlu|konusma) (\w+ ){0,6}firsatim oldu /.test(n))) b.push('yabanci');
      // Kayıtta olmayan "bir müşterimin ... uyuşmamıştı" türü olay
      if ((/ (bir (musterim|musterimiz|firmam|firmamiz)\w*|bir keresinde|bir seferinde) /.test(n) && / (\w+(misti|mustu|mamisti|memisti)|hata\w*|uyusm\w*|yanlis\w*|eksik cikti|fark cikti) /.test(n)) || (/ (one of my clients|one client|once|one time) /.test(n) && / (did not match|had an? (\w+ )?(error|mistake|problem|issue|difference)|was wrong|were wrong|found an? (\w+ )?(error|mistake)|missed) /.test(n) && !/ (payroll|retail\w*) /.test(n))) b.push('olay');
      // e-Defter: destek verdi, bizzat yürütmedi
      if (/ (e ledgers?|e defter\w*|edefter\w*) /.test(n) && (/ i (\w+ ){0,2}(prepared|submitted|uploaded|handled|managed|completed|ran|filed|created) /.test(n) || / (hazirladim|yukledim|yuruttum|hazirliyordum|yukluyordum|yurutuyordum) /.test(n)) && !/ (support\w*|help\w*|assist\w*|destek\w*|yardim\w*|not|never) /.test(n)) b.push('edefter');
      // Bordro yalnız bir Crowe müşterisine yapıldı: "bütün müşterilerin bordrosu" denmesin
      if (/ (payroll|bordro\w*) /.test(n) && / (seven|7|all|clients|client companies|companies|multiple|several|yedi|hepsi\w*|tum|butun|musterilerin\w*|musteri firmalar\w*|firmalarin|sirketlerin) /.test(n) && / (i|we|yaptim|yuruttum|hazirladim|yapiyordum|yurutuyordum|yonettim|bakiyordum) /.test(n) && !/ (one|single|only|not|retail\w*|yalniz|sadece|tek|birer|bir musteri\w*|birine|birinin|perakende\w*|kpmg\w*|borusan\w*) /.test(n)) b.push('bordro');
      if (/ (borusan payroll|employed by borusan|joined borusan|moved to borusan|left kpmg (for|to join) borusan|hired by borusan) /.test(n) && !/ not /.test(n)) b.push('kpmg');
      if (/ kpmg\w* /.test(n) && / (denetci\w*|bagimsiz denetim\w*|denetim (disiplin|ekib|ekip|tecrube|deneyim|yaptim|surec)\w*|audit\w*) /.test(n) && !/ (degil\w*|crowe\w*|not) /.test(n)) b.push('kpmg');
      if (/ (kpmg\w*(dan|den) sonra borusan\w*|borusan\w*(dan|den) sonra kpmg\w*|borusan\w* gectim|kpmg ve borusan iki|borusan ve kpmg iki) /.test(n) && !/ degil\w* /.test(n)) b.push('kpmg');
      // Program yanlış işyerine yazılmasın (cümlede tek işyeri geçiyorsa)
      const yer = [/ satguru\w* /.test(n) && 'satguru', / crowe\w* /.test(n) && 'crowe', / (kpmg|borusan)\w* /.test(n) && 'kpmg'].filter(Boolean);
      const YERINDE = { satguru: ['Logo', 'Logo Tiger'], crowe: ['Orka', 'Luca'], kpmg: ['SAP', 'Flovo'] };
      if (yer.length === 1 && !OLUMSUZ.test(n) && gecen(cumle).some(([ad]) => izinli(ad, p) && !YERINDE[yer[0]].includes(ad))) b.push('isyeri');
      if (/ asset (gli|glide|gli de)\w* /.test(n) && !/ (asset|gli|bosluk\w*|boslug\w*|lojistik\w*|satgurudan sonra|crowedan once|after satguru|before crowe) /.test(duz(soruMetni))) b.push('asset');
    }
    // VUK yeniden değerlemesi uzman raporuna bağlanamaz (rapor TMS 16'dadır)
    if (/ (uzman|ekspertiz|degerleme) rapor\w* /.test(n) && / (vuk|298|522|vergi (planlama|avantaj|matrah)\w*) /.test(n) && !/ (tms|tfrs|aranmaz|gerekmez|yok\w*|degil|istenmez|degistirmez|kullanmadim|kullanilmaz) /.test(n)) b.push('degerleme');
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
    // "at KPMG and Borusan": iki işyeri gibi sayılmasın
    metin = enerjiSil(metin, soru, isEn);
    const ham = isEn && varsayilanGecmis(p) ? String(metin || '').replace(/\b(at|for|with) (?:both )?(?:KPMG and Borusan(?: Holding)?|Borusan(?: Holding)? and KPMG)\b/g, '$1 KPMG, serving Borusan') : metin;
    let kes = false; // uydurma olay anlatımı: devamındaki cümleler de o olaya aittir
    let s = cumleler(isEn ? ham : dilDuzelt(metin)).map((c) => {
      if (kes) return '';
      const i = ihlal(c, p, sp, soru);
      const yerine = ['degerleme', 'ucret', 'edefter', 'kariyer', 'yabanci', 'ekip', 'olay'].find((x) => i.includes(x) && !ihlaller.includes(x) && (!['kariyer', 'yabanci', 'ekip'].includes(x) || konular(soru).includes(x))); // sorulmayan bilgi eklenmez, yanlış cümle yalnız düşer
      i.forEach((x) => { if (!ihlaller.includes(x)) ihlaller.push(x); });
      if (i.includes('olay')) kes = true;
      if (yerine && !kismi) return `${gercek(yerine, p, soru, isEn)} `; // yanlış cümlenin yerine doğrusu, aynı sırada
      return i.length ? '' : c;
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
  const IHLAL_AD = { sirket: 'kayıtsız şirket', seyahat: 'seyahat', kariyer: 'kariyer hedefi (danışmanlık)', ekip: 'kayıtta olmayan ekip sayısı', yabanci: 'kayıtta olmayan toplantı/yazışma', olay: 'kayıtta olmayan olay', sure: 'tecrübe süresi', lise: 'lise', ikamet: 'ikamet', staj: 'SMMM staj durumu', program: 'kayıtlı olmayan program', askerlik: 'askerlik', ingilizce: 'İngilizce düzeyi', baslama: 'işe başlama', egitim: 'eğitim', kpmg: 'KPMG–Borusan tek iş', ucret: 'ücret beklentisi', edefter: 'e-Defter rolü (destek)', seyahat: 'seyahat durumu', isyeri: 'program ve işyeri eşleşmesi', asset: 'Asset GLİ yalnız sorulursa', degerleme: 'VUK / TMS 16 yeniden değerleme ayrımı', bildirim: 'TÜİK / TCMB / karşıt inceleme bizzat yapılmadı', bordro: 'bordro yalnız Crowe\'da bir müşteriye yapıldı' };
  const ihlalMetni = (l) => (l && l.length ? `Kişisel kilit düzeltti: ${l.map((x) => IHLAL_AD[x] || x).join(', ')}.` : '');

  /*
   * "Hiç yaptınız mı, kullandınız mı" sorusu kayıtlı işlerde yoksa uyarı metni döner (kart altında).
   * kaynak: CV + STAR hikâyeleri + profil; baglam: soru öznesizse görüşmecinin önceki cümlesi.
   */
  const DENEYIM = / (yapmis miydiniz|yaptiniz mi|kullandiniz mi|kullanmis miydiniz|calistiniz mi|calismis miydiniz|bulundunuz mu|tuttunuz mu|hazirladiniz mi|gorev aldiniz mi|yapiyor muydunuz|yapiyordunuz|icerisinde miydiniz|have you (\w+ )?(done|used|worked|handled|prepared|filed|submitted|recorded|managed)|did you) /;
  // Kayıtlı işlerin İngilizce karşılığı: "Have you prepared VAT returns?" boşuna uyarı vermesin
  const ISLER_EN = 'vat withholding stamp provisional corporate taxes returns declarations payroll social security reconciliation reconcile bank customer supplier vendor invoices accruals closing month period trial balance revaluation foreign currency inventory stock count expenses fixed assets construction progress inflation adjustment ledger liquidation formation establishment registration clients excel purchase sales entries accounting accounts 2nd';
  const deneyimSorusu = (soru) => DENEYIM.test(duz(soru));
  const BOS = /^(yapmis|miydiniz|yaptiniz|kullan\w*|calis\w*|hesap\w*|muhasebe\w*|surec\w*|hangi|daha|once|hic|kurum\w*|sirket\w*|handled|handle|there|that|those|these|this|them|also|then|what|about|doing|currently|before|prepared|prepare|filed|submitted|recorded|managed|worked|before|yourself|personally|experience|company|companies|reports?|ogrenmek|isterim|sizin|bunu|onu|gibi|olarak|kayit\w*|islem\w*|yapiyor\w*|icerisinde|have|ever|done|used|with|your|accounts?)$/;
  function deneyimUyari(soru, kayit, kaynak = '', baglam = '') {
    if (!deneyimSorusu(soru)) return '';
    const p = profil(kayit);
    const kokler = (t) => duz(t).trim().split(' ').filter((w) => (w.length >= 4 || /^\d{3}$/.test(w)) && !BOS.test(w)).map((w) => w.slice(0, 5));
    let konu = kokler(soru);
    if (!konu.length) konu = kokler(baglam);
    if (!konu.length) return '';
    const var_ = new Set(kokler(`${p.isler} ${p.detay} ${p.ek} ${p.programlar} ${kaynak} ${varsayilanGecmis(p) ? ISLER_EN : ''}`));
    if (bildirimMi(duz(soru)) && !bildirimKayitli(p)) return BILDIRIM_UYARI;
    return konu.filter((w) => var_.has(w)).length / konu.length >= 0.5 ? '' : 'Bu deneyim profilinde kayıtlı değil. Yaptıysan kendi örneğini söyle; yapmadıysan "yaptım" deme, nasıl yapıldığını anlat.';
  }

  /* ---------- Adayın canlı sözü ↔ kilit (Cümle Kurtarıcı: renderer/kurtarici.js) ----------
   * Adayın KENDİ ağzından çıkan cümle kayıtla kesin çelişiyorsa { id, tr, en } (tek cümlelik düzeltme) döner; yoksa null.
   * Konuşma metni noktasız ve uzun akar; bu yüzden ihlal()'den dardır: fiil, program, süre ve işyeri aynı cümlecikte aranır.
   * Kayıtta olmayan yeni bir anı ya da ayrıntı çelişki sayılmaz: aday kendi hayatını bilir.
   */
  const SOZ_EK = '(?:y?[iu]n?|y?[ea]|[dt][ae]n?|n[iu]n|y?l[ae]|[iu]n[iu])?';
  const SOZ_PROG = PROGRAM.map(([ad, k]) => [ad, new RegExp(`(?<= )(?:${k})${SOZ_EK}(?= )`, 'g')]);
  const SOZ_SAYI = { bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const SAYI_K = `\\d{1,2}|${Object.keys(SOZ_SAYI).join('|')}`;
  // Süre: [1] sayı, [2] buçuk, [3] ek. "a year and a half", "one and a half years" da aynı biçime çevrilir
  const SURE_K = `(${SAYI_K})( bucuk)? (?:yil|sene|years?)(lik|dir|a|i)?`;
  const SOZ_ISYERI = [[/ satguru\w* /, 'satguru', 1.5, 'Satguru\'da bir buçuk yıl çalıştım.', 'I worked at Satguru for a year and a half.'], [/ crowe\w* /, 'crowe', 1, 'Crowe\'da bir yıl çalıştım.', 'I worked at Crowe for one year.'], [/ (?:kpmg|borusan)\w* /, 'kpmg', 1.5, 'KPMG\'de bir buçuk yıl çalıştım.', 'I worked at KPMG for a year and a half.']];
  const SOZ_YER = { 'Logo Tiger': ['satguru', 'Logo Tiger\'ı Satguru\'da kullandım.', 'I used Logo Tiger at Satguru.'], Logo: ['satguru', 'Logo Tiger\'ı Satguru\'da kullandım.', 'I used Logo Tiger at Satguru.'], Orka: ['crowe', 'Orka\'yı Crowe\'da kullandım.', 'I used Orka at Crowe.'], Luca: ['crowe', 'Luca\'yı Crowe\'da kullandım.', 'I used Luca at Crowe.'], SAP: ['kpmg', 'SAP\'yi KPMG üzerinden Borusan\'da kullandım.', 'I used SAP at KPMG, for Borusan.'], Flovo: ['kpmg', 'Flovo\'yu KPMG üzerinden Borusan\'da kullandım.', 'I used Flovo at KPMG, for Borusan.'] };
  const SOZ_KULLAN = '(?:kullandim|kullaniyordum|kullaniyorum|kullandik|kullaniyorduk|kullanmistim|calistim|calisiyordum|calistik|calisiyorduk|(?:deneyimim|tecrubem) (?:var|oldu|mevcut)|hakimim)';
  const SOZ_GERI = '(?! (?:mi|mu|diyemem|diyemeyecegim|demiyorum|demedim|degil|denemez|desem|dersem))'; // "kullandım diyemem"
  const PROG_KAYITSIZ = [
    new RegExp(` pgy(\\d+)(?: (?:ve|ile|veya|ya|hem|de|da|gibi|program\\w*|pg[vy]\\d+))*(?: (?!pg[vy]|kullanan|musteri|firma|sirket|degil|yerine|yok|hic|dogrudan)\\w+){0,4} ${SOZ_KULLAN}${SOZ_GERI}(?= )`),
    / i (?:(?!not|never|did|could|can|will|would|want)\w+ ){0,3}(?:used|use|worked (?:with|on|in)|work with)(?: (?!not|never|but|pgy|similar|like)\w+){0,4} pgy(\d+) /,
    /(?<! no)(?<! not have)(?<! not have any)(?<! without) experience (?:with|in|on|using)(?: (?!not|but|pgy)\w+){0,3} pgy(\d+) /
  ];
  const isyeriOf = (c) => SOZ_ISYERI.filter(([re]) => re.test(c));

  function sozSure(n, p) {
    if (/ (once|onceki|sonraki|ilk|ago|later|ayrilali|gecti) /.test(n)) return null;
    const olay = [...n.matchAll(new RegExp(`(?<= )(?:(satguru|crowe|kpmg|borusan)\\w*|${SURE_K})(?= )`, 'g'))]
      .map((m) => ({ yer: m[1] ? (m[1] === 'borusan' ? 'kpmg' : m[1]) : '', v: m[2] ? (Number(m[2]) || SOZ_SAYI[m[2]] || 0) + (m[3] ? 0.5 : 0) : 0, ek: m[4] || '', bas: m.index, son: m.index + m[0].length }))
      .filter((x, i, l) => !(x.yer && i && l[i - 1].yer === x.yer)); // "KPMG üzerinden Borusan'a": tek iş
    const yerler = olay.filter((x) => x.yer); const sureler = olay.filter((x) => !x.yer);
    const yakin = / (yaklasik|asagi yukari|neredeyse|civari\w*|kusur|yakin|around|about|almost|nearly) /.test(n);
    // İşyeri ↔ süre: tek çift ya da düzgün sıralı liste ("Satguru'da bir buçuk yıl, Crowe'da bir yıl")
    if (yerler.length && yerler.length === sureler.length && olay.every((x, i) => !i || !!x.yer !== !!olay[i - 1].yer) && varsayilanGecmis(p)) {
      for (let i = 0; i < olay.length; i += 2) {
        const [ilk, ikinci] = [olay[i], olay[i + 1]];
        const s = ilk.yer ? ikinci : ilk; const y = SOZ_ISYERI.find((x) => x[1] === (ilk.yer || ikinci.yer));
        const ara = ` ${n.slice(ilk.son, ikinci.bas).trim()} `;
        if (ara.trim().split(' ').filter(Boolean).length > 5 || / (toplam\w*|tecrube\w*|deneyim\w*|var|and i|\w+(?:yorum|dim|dum|tim|tum)) /.test(ara)) continue;
        const sonrasi = n.slice(s.son);
        if (s.ek === 'lik' && !/^ (deneyim|tecrube|calisma|surec|is )/.test(sonrasi)) continue;
        if (!/ (calis\w*|gorev\w*|bulundum|kaldim|hizmet\w*|deneyim\w*|tecrube\w*|yaptim|yapiyordum|kullandim|surdu|worked|work|working|stayed|spent|served|experience) /.test(n) && olay.length < 4) continue;
        const fark = Math.abs(s.v - y[2]);
        if (s.v && fark >= (yakin ? 1 : 0.5)) return { id: `sure:${y[1]}`, tr: y[3], en: y[4] };
      }
      return null;
    }
    // Toplam tecrübe
    const top = yilSayi(p);
    if (!top || yerler.length || sureler.length !== 1) return null;
    const s = sureler[0]; const once = n.slice(0, s.bas); const sonra = n.slice(s.son);
    if (/ (hedef\w*|istiyor\w*|istediginiz|ilan\w*|dusunuyor\w*|planl\w*|icinde|altinda|boyunca|sakla\w*|zamanasimi|want|plan|next|sizde|musteri\w*) /.test(n)) return null;
    const iddia = sonra.match(/^((?: \w+){0,4}) (?:tecrubem|deneyimim|tecrubeye|deneyime|tecrubeliyim|deneyimliyim|experience)(?= )/) || sonra.match(/^((?: \w+){0,3}) (?:calisiyorum|yapiyorum|sektordeyim|muhasebeciyim|calismaktayim)(?= )/);
    if (!iddia) return null;
    const genel = / toplam\w* (?:\w+ ){0,2}$/.test(once) || iddia[1].trim().split(' ').filter(Boolean).every((w) => /^(muhasebe\w*|genel|is|mesleki|profesyonel|finans|toplam|bir|bu|isi|sektorde|alaninda|bu alanda|alanda|of|in|total|accounting|general|professional|work|working|the|finance)$/.test(w));
    if (s.v > top || (genel && top - s.v >= 1)) return { id: 'sure:toplam', tr: `Toplam ${yaz(top)} yıl muhasebe tecrübem var.`, en: `I have ${SAYI_EN[top] || top} years of accounting experience in total.` };
    return null;
  }

  function sozCeliskisi(cumle, kayit, { soru = '' } = {}) {
    const p = profil(kayit);
    let n = ondalikYil(cumle, duz(cumle)).replace(/ (?:a|one) year and a half(?= )/g, ' bir bucuk yil').replace(/ (\w+) and a half years?(?= )/g, ' $1 bucuk yil').replace(/ (did|do|have|was|were)nt(?= )/g, ' $1 not').replace(/ ive(?= )/g, ' i have');
    SOZ_PROG.forEach(([ad, re], i) => { n = n.replace(re, `${izinli(ad, p) ? 'pgv' : 'pgy'}${i}`); });
    const bilinen = varsayilanGecmis(p);
    // 1) Kayıtlı olmayan programı kullandım demek
    if (n.includes(' pgy')) {
      const m = PROG_KAYITSIZ.map((re) => n.match(re)).find(Boolean);
      if (m) {
        const yok = [...new Set([...n.matchAll(/ pgy(\d+)(?= )/g)].map((x) => PROGRAM[Number(x[1])][0]))].slice(0, 2);
        const erp = liste(p.programlar).filter((x) => !/excel|word|office|flovo/i.test(x)).slice(0, yok.length > 1 ? 3 : 4);
        return { id: `program:${yok.join('+')}`, tr: `${say(yok)} kullanmadım${erp.length ? `; ${say(erp)} kullandım` : ''}, hızla uyum sağlarım.`, en: `I haven't used ${yok.join(' or ')}${erp.length ? `; I used ${sayEn(erp)}` : ''}, so I can adapt fast.` };
      }
    }
    // 2) TÜİK / TCMB bildirimi, karşıt inceleme bizzat yapılmadı
    if (bildirimMi(n) && !bildirimKayitli(p) && !/ (not|never|degil\w*|destek\w*|\w+m[ae]dim|\w+m[iu]yordum) /.test(n) && (/ (hazirladim|hazirliyordum|verdim|veriyordum|gonderdim|gonderiyordum|yaptim|yapiyordum|yuruttum|yurutuyordum|tamamladim|ilgilendim) /.test(n) || / i (?:\w+ ){0,2}(?:prepared|submitted|handled|completed|filed|sent|managed|did) /.test(n))) {
      return / (karsit inceleme\w*|cross ?check\w*) /.test(n) ? { id: 'bildirim:karsit', tr: 'Karşıt incelemeyi bizzat yürütmedim; belge ve kayıt tarafını biliyorum.', en: 'I haven\'t handled a cross-check myself, but I know the documents behind it.' }
        : { id: 'bildirim', tr: 'TÜİK ve TCMB bildirimini bizzat yapmadım; mantığını biliyorum, hızla uyum sağlarım.', en: 'I haven\'t prepared those reports myself, but I know the logic and adapt fast.' };
    }
    // 3) SMMM stajı
    if (/henuz baslamadi/.test(fold(p.smmm)) && !/ (universite\w*|okul\w*|lise\w*|zorunlu|stajyer\w*|not|yet|after|will|before|once) /.test(n) && (/ (?:smmm\w*|musavirlik|stajim\w*|stajimi) (?:\w+ ){0,4}(?:bitti|bitirdim|tamamladim|tamamlandi|devam ediyor|yapiyorum|basladim|basladi) /.test(n) || / i (?:am doing|completed|finished|started|have (?:completed|finished|started)) (?:my )?(?:smmm|cpa) /.test(n))) {
      return { id: 'staj', tr: 'SMMM stajım henüz başlamadı; Staja Giriş Sınavı\'na hazırlanıyorum.', en: 'I haven\'t started my SMMM internship yet; I\'m preparing for the entrance exam.' };
    }
    if (bilinen) {
      const olumsuz = / (not|never|degil\w*|yapmadim|yapmiyordum|yoktu|yok) /.test(n);
      const yerler = isyeriOf(n);
      const tekKpmg = yerler.length === 1 && yerler[0][1] === 'kpmg';
      // 4) Bordro: yalnız Crowe'da bir müşteriye ("KPMG bordrosundaydım" istihdam bilgisidir)
      const bordroIsi = / bordro(?!sund|suna|lu)\w*(?: (?!degil)\w+){0,4} (?:yaptim|yapiyordum|yapiyorduk|yaptik|hazirladim|hazirliyordum|yuruttum|yurutuyordum|baktim|bakiyordum|ilgilendim|ilgileniyordum|cikardim|cikariyordum|tuttum|vardi|destek verdim) /.test(n) || / (?:handled|did|supported|prepared|managed|ran|processed)(?: \w+){0,3} payroll /.test(n);
      if (bordroIsi && !olumsuz && tekKpmg) return { id: 'bordro:kpmg', tr: 'Bordroyu KPMG\'de değil, Crowe\'da bir e-ticaret perakende müşterisine yaptım.', en: 'I did payroll at Crowe, not KPMG, for one e-commerce retail client.' };
      if (bordroIsi && !olumsuz && / (tum|butun|hepsi\w*|yedi|7|all|seven) (?:\w+ ){0,3}(?:musteri\w*|firma\w*|sirket\w*|clients?|companies) /.test(n) && !/ (tek|yalniz\w*|sadece|birinin|birine|only|one) /.test(n)) return { id: 'bordro:tek', tr: 'Bordroyu Crowe\'da yalnız bir müşteriye, e-ticaret perakende şirketine yaptım.', en: 'I did payroll for only one Crowe client, an e-commerce retailer.' };
      // 5) KPMG ile Borusan tek iştir; KPMG'de denetçi değildi
      if (/ (?:kpmg(?:den|dan) sonra borusan\w*|borusan(?:dan|den) sonra kpmg\w*|kpmg(?:den|dan) (?:\w+ ){0,3}borusan[ae] gectim|(?:moved|went) (?:from kpmg )?to borusan|joined borusan|employed by borusan) /.test(n) && !/ degil\w* /.test(n)) return { id: 'kpmg:borusan', tr: 'KPMG bordrosundaydım; hizmeti Borusan Holding ve grup şirketlerine verdim.', en: 'I was on KPMG payroll and served Borusan Holding and its group companies.' };
      if (tekKpmg && !olumsuz && / (denetciydim|denetci olarak|denetim (?:yaptim|yapiyordum|ekibindeydim|ekibinde calis\w*|departmanindaydim|tarafindaydim)|as an auditor|was an auditor|did audits?|audit team) /.test(n)) return { id: 'kpmg:denetim', tr: 'KPMG\'de denetimde değil, dış kaynak genel muhasebe tarafındaydım.', en: 'At KPMG I was in outsourced accounting, not in audit.' };
      // 6) Program ↔ işyeri: her "kullandım" kendi cümleciğinde değerlendirilir
      const ing = / i (?:\w+ ){0,2}(?:used|worked) /.test(n);
      for (const c of ing ? [n] : n.split(/(?<= (?:kullandim|kullaniyordum|kullandik|kullaniyorduk|calistim|calisiyordum) )/)) {
        const y = isyeriOf(` ${c.trim()} `);
        if (y.length !== 1 || !/ (?:kullandim|kullaniyordum|kullandik|kullaniyorduk|calistim|calisiyordum|used|worked) /.test(` ${c.trim()} `) || / (sonra\w*|once\w*|gecince|gectim|gectigim\w*|ayril\w*|degil|not|never|before|after|then|later|moved|other|diger\w*) /.test(` ${c.trim()} `)) continue;
        const ters = [...c.matchAll(/(?<= )pgv(\d+)(?= |$)/g)].map((x) => PROGRAM[Number(x[1])][0]).find((ad) => SOZ_YER[ad] && SOZ_YER[ad][0] !== y[0][1]);
        if (ters) return { id: `isyeri:${ters}`, tr: SOZ_YER[ters][1], en: SOZ_YER[ters][2] };
      }
      // 7) e-Defter: destek verdi
      if (/ (?:e defter\w*|edefter\w*|e ledgers?)(?: \w+){0,3} (?:hazirladim|hazirliyordum|yukledim|yukluyordum|yuruttum|yurutuyordum|gonderdim|gonderiyordum) /.test(n) && !/ (destek\w*|yardim\w*|not|never) /.test(n) || / i (?:\w+ ){0,2}(?:prepared|submitted|uploaded|managed|ran|filed) (?:\w+ ){0,2}e ledgers? /.test(n) && !/ (not|never|helped|supported) /.test(n)) return { id: 'edefter', tr: 'e-Defter sürecinde destek verdim, tek başıma yürütmedim.', en: 'I supported the e-Ledger process; I didn\'t run it on my own.' };
      // 8) Ekip sayısı: kayıtta yalnız Crowe'un ofis büyüklüğü var; başka işyeri ya da yalnız muhasebe ekibi konuşuluyorsa aday kendi rakamını söyler
      const sq = duz(soru);
      const baskaYer = / (kpmg|borusan|satguru)\w* /;
      const altEkip = / (?:muhasebe|outsource|dis kaynak|benim|kendi|bizim) (?:\w+ )?(?:ekib|ekip|taraf|departman|birim|bolum)\w* | (?:accounting|outsourcing|my) team /;
      const kisi = n.match(/ (\d{1,3}|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kirk|altmis|yetmis|seksen|yuz|two|three|four|five|six|seven|eight|ten|twenty|thirty) (?:(?:bes|iki|uc|dort) )?(?:kisi\w*|people) /);
      if (kisi && !/ (elli|50|fifty) /.test(n) && !altEkip.test(n) && !altEkip.test(sq) && !(baskaYer.test(n) || (baskaYer.test(sq) && !/ crowe\w* /.test(sq + n))) && / (kisiydik|kisiydi|ekiptik|ekipteydim|ekipte calis\w*|ekipti|vardik|calisiyorduk|we were|our team (?:was|had)|a team of) /.test(n) && !/ (musteri\w*|calisani\w*|personel\w*|bordro\w*|employees|clients?|yonet\w*|sizin|sizde) /.test(n)) return { id: 'ekip', tr: 'Crowe\'da yaklaşık elli kişiydik.', en: 'At Crowe, we were around fifty people.' };
    }
    // 9) Süre
    return sozSure(n, p);
  }

  /* ---------- Ses tanıma düzeltmeleri ---------- */
  function sttDuzelt(metin, kayit) {
    let s = String(metin || '');
    if (!s) return s;
    const p = profil(kayit);
    s = s.replace(/yeniden\s+(?:derle(me)(?![a-zçğıöşü])|derleme(leri|lerini|lerin|si|yi|nin))/gi, (m, a, b) => `yeniden değerleme${b || ''}`)
      .replace(/(^|[^a-zçğıöşü])(mi\s+zanı|mizahı|mizani|miza'nı)(?![a-zçğıöşü])/gi, '$1mizanı')
      .replace(/mua\s?fin(?![a-zçğıöşü])/gi, 'muavin').replace(/(^|\s)mua vin(?=\s|$|[.,?])/gi, '$1muavin')
      .replace(/te\s?dü\s?hepe|te\s?de\s?he\s?pe/gi, 'TDHP').replace(/borusan\s+(?:en\s?b\s?w|en\s?be\s?(?:ve|dabılyu|dablyu|dabliyu))(?![a-zçğıöşü])/gi, 'Borusan EnBW')
      .replace(/(^|\s)(?:e\s?piaş|epi\s?aş|epiyaş)(?![a-zçğıöşü])/gi, '$1EPİAŞ').replace(/(^|\s)yek\s?dem(?![a-zçğıöşü])/gi, '$1YEKDEM')
      .replace(/(^|[^a-zçğıöşü])(?:nazal[ıi]|nazall[ıi]|nasali|nazaly|na\s?zal[ıi])(?=$|[^a-zçğıöşü])/gi, '$1NAZALI')
      .replace(/uniform(?:ed)? (?:charts?|charter) of accounts?/gi, 'Uniform Chart of Accounts').replace(/(^|[^a-z])vat (?:number )?(?:one|won)(?![a-z])/gi, '$1VAT 1').replace(/(^|[^a-z])vat (?:number )?(?:two|too)(?![a-z])/gi, '$1VAT 2').replace(/(VAT 1,? (?:and|or) )two(?![a-z])/g, '$1VAT 2')
      .replace(/with[\s-]?holding tax/gi, 'Withholding Tax').replace(/(^|[^a-z])s\.?\s?s\.?\s?i\.?(?=$|[^a-zçğıöşü])/gi, '$1SSI').replace(/(^|[^a-z])s\.?\s?g\.?\s?k\.?(?=$|[^a-zçğıöşü])/gi, '$1SGK').replace(/(^|[^a-z])c\.?\s?b\.?\s?r\.?\s?t\.?(?=$|[^a-zçğıöşü])/gi, '$1CBRT')
      .replace(/(^|[^a-z])e[\s-]?ledger/gi, '$1e-Ledger').replace(/(^|[^a-zçğıöşü])(?:turk|türk|turkey|turkish)[\s-]?stat(?![a-zçğıöşü])/gi, '$1TURKSTAT').replace(/tax cross[\s-]?check/gi, 'tax cross-check').replace(/trade registr(?:y|ation office)/gi, 'Trade Registry')
      .replace(/(^|[^a-zçğıöşü])net\s?(?:sis|cis|sys)(?![a-zçğıöşü])/gi, '$1Netsis').replace(/(^|[^a-zçğıöşü])micro(?=(?:,| or| and| ve| veya)\s+(?:netsis|logo|orka|luca)|\s+(?:software|accounting|erp|programı))/gi, '$1Mikro').replace(/((?:netsis|logo|logo tiger|orka|luca|used|use|know)(?:,| or| and| ve)?\s+)micro(?![a-zçğıöşü])/gi, '$1Mikro')
      .replace(/(^|[^a-zçğıöşü])(?:lo\s?go|logo) (?:tigers?|taiger)(?![a-zçğıöşü])/gi, '$1Logo Tiger').replace(/(^|[^a-zçğıöşü])orca(?![a-zçğıöşü])/gi, '$1Orka').replace(/(^|[^a-zçğıöşü])luka(?=(?:,| or| and| ve)\s|\s+(?:software|programı))/gi, '$1Luca').replace(/(orka(?:,| or| and| ve)\s+)luka(?![a-zçğıöşü])/gi, '$1Luca')
      .replace(/(^|[^a-z])k\.?\s?p\.?\s?m\.?\s?g\.?(?=$|[^a-zçğıöşü])/gi, '$1KPMG').replace(/(^|[^a-zçğıöşü])(?:boru\s?san|boro\s?san|borussan)(?![a-zçğıöşü])/gi, '$1Borusan').replace(/((?:at|from|leave|left|join) )crow(?![a-z])/gi, '$1Crowe')
      .replace(/microsoft\s+(?:üç yüz altmış beş|365)\s+dynamics?|dynamics?\s+üç yüz altmış beş/gi, 'Dynamics 365');
    const KV = (typeof window !== 'undefined' && window.KAVRAM) || (typeof require === 'function' ? require('./kavram.js') : null);
    if (KV) s = KV.sttTerim(s);
    // "bir mal(larını)" yalnız hesap bağlamında virmandır; "bir mal aldık" ticari maldır
    if (/hesa[bp]|\d{3}|yüz\s+\S+|fiş|aktar/i.test(s)) s = s.replace(/(^|\s)bir\s+mal(larını|ları|lar|ını|ı|la)?(?=\s+(?:gerçekleştir|yap|kayd|kayıt|attı|atıyor|fiş|et))/gi, (m, a, b) => `${a}virman${b || ''}`);
    if (/gider|hesa[bp]|18[01]|280/i.test(s)) s = s.replace(/(^|\s)verim al(ıyordum|ıyorum|ırım|dım)(?![a-zçğıöşü])/gi, (m, a, b) => `${a}virmanlı${{ 'ıyordum': 'yordum', 'ıyorum': 'yorum', 'ırım': 'yorum', 'dım': 'yordum' }[b.toLowerCase()]}`);
    // Profildeki ilçe: "çiftlidesiniz", "sislide oturuyorsunuz"
    if (/^şişli$/i.test(p.ilce.toLocaleLowerCase('tr-TR'))) s = s.replace(/(^|\s)(?:çiftli|çişli|sisli|şişli|siş?li|şisli)['’]?(desiniz|desin|de(?=\s+(?:otur|ikamet|yaş|kal))|den(?=\s+(?:gel|ulaş)))(?![a-zçğıöşü])/gi, (m, a, b) => `${a}Şişli'${b}`);
    return s;
  }

  return { sabitUygun, ENERJI, ENERJI_GECMIS, provaGecmis, setBaglam, enerjiMi, sirketTuru, VARSAYILAN, ALANLAR, SURUM, GECMIS, GECMIS_KONU, gecmis, tanitim, profil, bulunma, konular, yanit, sohbet, kapanisSorusu, istem, cvTemizle, temizle, ihlalMetni, dilDuzelt, uzunCumle, ROBOTIK, DIL_KURALI, deneyimSorusu, deneyimUyari, sozCeliskisi, sttDuzelt, kayitsiz: (t, k) => kayitsiz(t, profil(k)), cumleler };
}));
