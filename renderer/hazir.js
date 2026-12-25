'use strict';
/* ============================================================
 * Deli Deli hazırlığı — adayın kendi hazırladığı 5 soru-cevap (saf veri + eşleştirici; DOM/ağ yok)
 * 1) Prova modunda "Deli Deli Hazırlığı" konusu: must ölçütleriyle puanlanır, Referansı Göster bu cevabı açar.
 * 2) Aktif şirket Deli Deli iken canlı soruda eşleşen cevap modele "adayın hazırladığı cevap" olarak verilir.
 * Mevzuat blokları (tr_muhasebe_2026.js) ve altın sorular (kalite.js) değişmez.
 * Cevap metinleri Türkçedir; İngilizce terimler yalnızca eşleştirme kalıplarında ve puanlama ölçütlerinde durur.
 * ============================================================ */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? () => require('./tr_muhasebe_2026.js') : () => root.TR_MUHASEBE_2026);
  if (isNode) module.exports = api;
  else root.HAZIR = api;
}(typeof self !== 'undefined' ? self : this, (muhApi) => {
  const KONU = 'Deli Deli Hazırlığı';
  const LIST = [
    { id: 'hazir:kapanis', konu: KONU, q: 'Ay sonu kapanışında bizzat hangi işleri yaptınız?',
      cevap: 'Ay sonu kapanışında önce banka ekstrelerini işleyip 102 hesaplarını ekstreyle eşitliyor, ardından 120 ve 320 cari mutabakatlarını tamamlıyordum. Personel masraf formlarını belgeleriyle kontrol edip 195 ve 335 hesaplarını kapatıyor, dövizli hesapların kur değerlemesini 646 ve 656 ile kaydediyordum. KDV tarafında 391 ile 191 ve 190 hesaplarını mahsup edip ödenecek vergiyi 360 hesabına tahakkuk ettiriyordum. Son adımda beyanname öncesi mizanı ters bakiye ve eksik kayıt açısından kontrol edip kapanış kayıtlarını tamamlıyordum.',
      must: { 'banka ekstresi': /ekstre|banka mutabakat/i, 'cari mutabakat': /cari|mutabakat/i, 'personel masrafı': /masraf|harcama form/i, 'kur değerleme': /kur değerle|kur fark/i, 'KDV mahsup / tahakkuk': /(kdv|391|191)[\s\S]{0,120}(mahsup|tahakkuk)|(mahsup|tahakkuk)[\s\S]{0,120}(kdv|391|191)/i, 'beyanname öncesi mizan': /mizan/i },
      match: (n) => / (kapanis|ay sonu|month end|closing)/.test(n) && / (siz|sen|bizzat|kendiniz|yaptiniz|yaptin|yapiyordunuz|yapiyordun|yapiyorsunuz|yapiyorsun|neler yap|hangi isler|rolunuz|gorevini|sorumlulug|sorumluydun|you|your)/.test(n) },
    { id: 'hazir:banka_farki', konu: KONU, q: 'Banka ekstresi ile 102 muavini tutmazsa farkı nasıl bulursunuz?',
      cevap: 'Önce dönem başı ve dönem sonu bakiyelerini karşılaştırıp farkın hangi aralıkta doğduğunu bulurum. Ekstre ile 102 muavinini Excel’de tarih ve tutara göre eşleştirir, valör farkını, eksik ve mükerrer kayıtları ayırırım. Eşleşmeyen küçük tutarlarda banka ve POS komisyonuna, BSMV kesintisine bakarım. Fark ikiye bölününce kayıtlı bir tutarı veriyorsa ters kayıt, dokuza bölünüyorsa rakam yer değiştirmesi ararım. Nedeni belgeyle doğrulayıp düzeltme kaydını yapar, sıfır farkla kapanan mutabakatı onaya sunarım.',
      must: { 'dönem başı/sonu bakiye': /(dönem başı|açılış|dönem sonu|kapanış)[\s\S]{0,40}bakiye/i, 'valör / tarih farkı': /valör|tarih fark/i, 'Excel eşleştirme': /excel/i, 'eksik / mükerrer kayıt': /mükerrer|çift kayıt|eksik/i, 'komisyon ve BSMV': /komisyon|bsmv/i, 'ters kayıt / rakam yer değiştirme': /ters kay|yer değiş|dokuza|9.a böl/i },
      match: (n) => / (banka|ekstre|102|muavin|bank)/.test(n) && / (fark|tutma|tutmu|uyusma|uyusmu|eslesme|eslesmi|difference|discrepanc|mismatch)/.test(n) && !/ kur fark/.test(n) },
    { id: 'hazir:sube_tahsilat', konu: KONU, q: 'Çok şubeli yapıda aylık isim hakkı ve reklam katılım bedeli tahsilatını nasıl takip edersiniz?',
      cevap: 'Her şubeyi 120 altında ayrı alt hesapta izlerim. Ay sonunda şubenin satış cirosunu POS ve kasa raporlarıyla teyit eder, sözleşmedeki oranla isim hakkı ve reklam katılım bedelini hesaplayıp faturalarım; fatura gecikirse tahakkuk kaydını ayırırım. Haftalık yaşlandırma tablosunda vadesi geçen şubeleri gecikme gününe göre gruplayıp öncelik sırasıyla gösteririm. Geciken şubeyle yazılı mutabakat yapar, ödeme tarihini teyit alır ve riskli bakiyeleri yönetim ile operasyon ekibine düzenli olarak bildiririm.',
      must: { 'şube bazlı 120 alt hesabı': /\b120\b|alt hesap/i, 'POS / ciro teyidi': /pos|ciro/i, 'sözleşme oranı': /sözleşme/i, 'faturalama / tahakkuk': /fatura|tahakkuk/i, 'haftalık yaşlandırma': /yaşlandırma/i, 'yazılı mutabakat': /mutabakat/i, 'yönetim / operasyon bilgisi': /yönetim|operasyon/i },
      match: (n) => / (royalty|royalti|isim hakki|reklam katilim|reklam payi|marketing fee|franchise fee)/.test(n) || (/ (sube|franchise|bayi|branch)/.test(n) && / (tahsil|alacak|cari|odeme takib|odemeleri|collect|receivable)/.test(n)) },
    { id: 'hazir:excel', konu: KONU, q: 'Excel’de hangi fonksiyonları kullanıyorsunuz, hazırladığınız bir raporu anlatır mısınız?',
      cevap: 'Excel’de en çok ÇAPRAZARA ve DÜŞEYARA ile liste eşleştirme, ÇOKETOPLA ve ÇOKEĞERSAY ile koşullu toplam ve sayım, EĞER ve ÇOKEĞER ile kontrol sütunu, Özet Tablo ile de özet rapor kullanıyorum. Örneğin şube bazında gelir ve giderleri bütçeyle karşılaştıran sapma analizini Özet Tabloya bağlar, sapan kalemleri ayrı gösteririm. Aynı yöntemle banka ekstresini muavinle eşleştirir, cari hesapları vade gruplarına ayırıp yaşlandırma tablosu çıkarırım. Böylece fark ve gecikmeyi kapanıştan önce görürüm.',
      must: { 'ÇAPRAZARA / DÜŞEYARA': /çaprazara|düşeyara|[xv]lookup/i, 'ÇOKETOPLA / ÇOKEĞERSAY': /çoketopla|çokeğersay|sumifs?|countifs?/i, 'EĞER / ÇOKEĞER': /(^|[^a-zçğıöşü])(çok)?eğer(?![a-zçğıöşü])|\bifs?\b/i, 'Özet Tablo': /özet tablo|pivot/i, 'rapor örneği (sapma analizi)': /sapma|gelir[\s\S]{0,12}gider/i, 'eşleştirme / yaşlandırma': /eşleştir|yaşlandırma/i },
      match: (n) => / (excel|xlookup|vlookup|sumifs?|countifs?|caprazara|duseyara|coketopla|pivot|ozet tablo)/.test(n) },
    { id: 'hazir:program_kpmg', konu: KONU, allowErp: true, q: 'Logo Tiger ve Orka deneyiminiz nedir, KPMG’den neden ayrıldınız?',
      cevap: 'Logo Tiger’ı Satguru’da bir buçuk yıl kullandım; fatura kayıtlarını, banka kontrollerini ve cari mutabakatları yürüttüm, sonra genel muhasebenin sorumluluğunu aldım. Crowe’da bir yıl Orka ve Luca ile müşteri firmaların muhasebesini yürüttüm, beyannamelerini hazırladım. Son işyerim KPMG’ydi; KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim. Haziran 2026’da ayrıldım, çünkü ücret ve zam politikası üstlendiğim sorumlulukla örtüşmedi. Sorumluluk ile karşılığın dengeli olduğu bir yapıda devam etmek istiyorum.',
      must: { 'Logo Tiger': /logo|tiger/i, 'Orka': /orka/i, 'Crowe, bir yıl': /crowe[\s\S]*(bir yıl|1 yıl)|(bir yıl|1 yıl)[\s\S]*crowe/i, 'cari mutabakat': /mutabakat/i, 'beyanname': /beyanname/i, 'KPMG ayrılma nedeni': /kpmg[\s\S]*(ücret|beklenti|denge)/i },
      match: (n) => / (logo|tiger|orka) /.test(n) || (/ kpmg/.test(n) && / (ayril|neden|niye|sebep|sebeb|birak|leave|left|leaving)/.test(n)) }
  ];

  // Fiba Yenilenebilir Enerji (24.12.2026): süre ve beyanname bilgisi adayın kendi beyanıdır; yalnız bu şirkette kullanılır
  const FIBA_KONU = 'Fiba Hazırlığı';
  const FIBA = [
    { id: 'hazir:fiba_tecrube', konu: FIBA_KONU, q: 'İlanda en az 5 yıl tecrübe istiyoruz, sizin toplam kaç yıl deneyiminiz var?',
      cevap: 'Toplam dört yıl muhasebe tecrübem var; ilandaki beş yılın biraz altındayım. Satguru’da bir buçuk yıl, Crowe’da bir yıl çalıştım. Son bir buçuk yılda KPMG üzerinden Borusan Holding ve grup şirketlerine hizmet verdim. Rutin beyannameleri, geçici ve kurumlar vergisi beyannamelerini hazırladım. 258 yatırımlarını ve yeniden değerlemeyi de orada yürüttüm. Borusan EnBW Enerji’de EPİAŞ satış faturalarını ve YEKDEM gelirini bizzat kaydettim. Aradaki farkı hızlı öğrenerek ve terminlere bağlı çalışarak kapatırım.',
      must: { 'dört yıl': /dört yıl|4 yıl/i, 'beş yılın altında (dürüst)': /altında|beş yıl|5 yıl/i, 'Crowe / KPMG / Borusan': /crowe|kpmg|borusan/i, 'beyanname': /beyanname/i, 'enerji deneyimi': /epiaş|yekdem|enerji/i },
      match: (n) => / (tecrube\w*|deneyim\w*|experience|calistiniz|calisiyorsunuz) /.test(n) && / (kac yil\w*|kac sene\w*|4 yil\w*|5 yil\w*|bes yil\w*|dort yil\w*|toplam|yeterli|az|how many|years) /.test(n) && !/ (dynamics|d365|sap|logo|orka|luca|netsuite|excel|program\w*) /.test(n) },
    { id: 'hazir:fiba_beyanname', konu: FIBA_KONU, q: 'Bugüne kadar hangi beyannameleri bizzat hazırladınız?',
      cevap: 'Dört yılda rutin beyannamelerin hemen hepsini hazırladım. Önce mizanı ters bakiye ve eksik kayıt açısından tek tek kontrol ediyordum. Sonra ayın son günü 391’i 191 ve 190 ile mahsup edip vergiyi 360’a alıyordum. Burada da aynı düzeni aynen sürdürürüm. KDV-2 her ayın 25’inde, MUHSGK ve damga 26’sında, KDV-1 28’inde verilir. Geçici vergi ve kurumlar vergisi beyannamelerini de hazırladım. Rüzgâr ve güneş santralinde ÖTV beyannamesi çıkmaz.',
      must: { 'rutin beyannameler': /beyanname/i, 'mizan kontrolü': /mizan/i, 'KDV tahakkuku': /391|191|360/, 'takvim': /25|26|28/, 'geçici / kurumlar': /geçici|kurumlar/i },
      match: (n) => / (beyanname\w*|tax returns?) /.test(n) && / (hazirladiniz|hazirladin|verdiniz|verdin|duzenlediniz|duzenledin|yaptiniz|yaptin|bizzat|kendiniz|deneyim\w*|tecrube\w*|have you|did you) /.test(n) },
    { id: 'hazir:fiba_sap', konu: FIBA_KONU, allowErp: true, q: 'SAP deneyiminiz nedir, hangi işleri yaptınız?',
      cevap: 'SAP’yi bir buçuk yıl, FI ve MM tarafında kullandım. KPMG bordrosundaydım, Borusan Holding ve grup şirketlerine genel muhasebe hizmeti veriyordum. MM’de MIRO ile alış faturalarını kontrol edip kaydettim. FI tarafında satış faturalarını ve banka ekstrelerini işledim, cari mutabakatları yaptım. Personel masraflarını Flovo’dan kontrol edip kayda aldım. Rutin beyannameler ile geçici ve kurumlar vergisi beyannamelerini hazırladım. Ay sonu kur ve TFRS değerlemelerine, e-Defter ve transfer fiyatlandırmasına destek verdim.',
      must: { 'Borusan': /borusan/i, 'FI ve MM': /\bFI\b[\s\S]*\bMM\b|\bMM\b[\s\S]*\bFI\b/, 'MIRO': /miro/i, 'banka / kur': /ekstre|kur değerle/i, 'cari mutabakat': /mutabakat/i, 'destek ayrımı': /destek/i },
      match: (n) => / sap /.test(n) && / (kullandiniz|kullandin|deneyim\w*|tecrube\w*|neler yaptiniz|hangi (is|modul)\w*|have you used|experience) /.test(n) && !/ (kac (yil|ay|sene)\w*|ne kadar sure\w*|hangi islem kod\w*|dynamics|d365|luca|logo) /.test(n) },
    { id: 'hazir:fiba_258', konu: FIBA_KONU, q: '258 Yapılmakta Olan Yatırımlar hesabını nasıl kullandınız?',
      cevap: '258’i KPMG üzerinden Borusan EnBW Enerji’ye hizmet verirken kullandım. Tamamlanmamış yatırım harcamalarını bu hesapta proje bazında tek tek izledim. Yatırım faturası gelince 258 ve 191 borç, 320 alacak çalışır. Peşin verilen yatırım avansı 259 hesapta durur, faturayla kapanır. Kredi faizi ve kur farkı, aktifleştirilen yılın sonuna kadar maliyete eklenir. Varlık kullanıma hazır olunca 252 veya 253’e aktarılır, amortisman bununla başlar. Rüzgâr ve güneş santralinde bu tarih geçici kabuldür.',
      must: { '258': /\b258\b/, '191 / 320': /\b191\b[\s\S]*\b320\b/, '259 avans': /\b259\b/, 'faiz ve kur farkı': /faiz[\s\S]{0,60}(yılın|dönem)/i, '252 / 253': /\b25[23]\b/, 'amortisman başlangıcı': /amortisman/i, 'geçici kabul': /geçici kabul/i },
      match: (n) => / (258|yapilmakta olan|aktiflestir\w*|yatirim hesap\w*) /.test(n) },
    { id: 'hazir:fiba_degerleme', konu: FIBA_KONU, q: 'Duran varlıkların yeniden değerlemesini nasıl yaptınız?',
      cevap: 'Bunu KPMG üzerinden Borusan EnBW Enerji’ye hizmet verirken yaptım. VUK mükerrer 298/Ç’ye göre isteğe bağlıdır, enflasyon düzeltmesi uygulanmayan dönemde yapılır. Varlığın değerini ve birikmiş amortismanını yeniden değerleme oranında artırdım. Oran Yİ-ÜFE’ye dayanır ve her yıl Resmî Gazete’de ilan edilir. Net artışı 522 hesaba alır, amortismanı yeni değerden ayırırım. Boş arsa, 258’deki yatırım ve o yıl alınan varlık kapsam dışıdır. Uzman raporu ise TMS 16 içindir, vergi matrahını değiştirmez.',
      must: { 'VUK 298/Ç': /298/, 'şart: enflasyon düzeltmesi yok': /enflasyon düzeltmesi/i, 'oranında artırma': /oranında artır/i, 'Yİ-ÜFE oranı': /Yİ-ÜFE|27,83/, 'birikmiş amortisman': /birikmiş amortisman/i, '522': /\b522\b/, 'kapsam dışı': /kapsam dışı/i, 'TMS 16 ayrımı': /TMS 16/ },
      match: (n) => / yeniden (degerle\w*) /.test(n) }
  ];
  /*
   * NAZALI Tax & Legal Services (25.12.2026): görüşme İngilizce ağırlıklı. cevap = Prova ve İngilizce soru, cevapTr = Türkçe soru.
   * Olgular adayın kendi beyanıdır. aninda: canlıda modele gitmeden aynen gösterilir (prova edilen metinle birebir, uydurma riski yok).
   */
  const NAZALI_KONU = 'NAZALI Hazırlığı (EN)';
  /*
   * İngilizce kendini tanıtma: adayın SABİT metni (24.12.2026 21:49). Model yeniden yazmaz, aynen gösterilir.
   * Son cümle NAZALI'de şirkete özel, diğer görüşmelerde geneldir. Bordro cümlesi kilide uygundur: yedi müşteri; bordro ve şirket kuruluşu yalnız birer müşteriye.
   */
  const TANITIM_GOVDE = 'Hi, I\'m Ahmet. I have four years of general accounting experience, mainly in outsourcing. I earned my Business Administration degree from Anadolu University while working. I started at Satguru for one and a half years using Logo Tiger. I began in pre-accounting, then moved to general accounting and routine tax returns. I left to take on more responsibility and grow my career. Next, I spent a year at Crowe, an accounting and audit firm. Using Orka and Luca, I handled seven clients\' accounting, one payroll and one company setup. I also joined internal audits and year-end inventory counts there. I moved on to step into a larger corporate environment. Most recently, I worked at KPMG for one and a half years. My payroll was at KPMG, serving Borusan Holding and its group companies. I used SAP FI, MM, and Flovo for invoices, taxes, and month-end closings. I left in June 2026 because the salary policy didn\'t match my workload. Right now, I\'m studying for the SMMM entrance exam and can start immediately.';
  const tanitimMetni = (nazali) => `${TANITIM_GOVDE} ${nazali ? 'NAZALI\'s international outsourcing team feels like a natural next step for me.' : 'I\'m now looking for a long-term role where I can keep growing in accounting.'}`;
  // Türkçe sabit metin (24.12.2026 21:53)
  const TANITIM_GOVDE_TR = 'Merhaba, ben Ahmet. Ağırlıklı olarak outsource tarafında dört yıllık genel muhasebe deneyimim var. Anadolu Üniversitesi İşletme Yönetimi lisansımı çalışırken tamamladım. Kariyerime Satguru\'da başladım ve bir buçuk yıl Logo Tiger kullandım. İlk altı ay ön muhasebe, ardından genel muhasebe ve rutin beyannameleri yürüttüm. Daha fazla sorumluluk alıp gelişmek için ayrıldım. Sonrasında mali müşavirlik ve denetim ofisi olan Crowe\'da bir yıl çalıştım. Orka ve Luca ile yedi müşterinin muhasebesini, birer müşterinin de bordro ve kuruluşunu yönettim. Ayrıca iç denetimlere ve yıl sonu stok sayımlarına katıldım. Daha kurumsal bir yapıya geçmek için ayrıldım. En son KPMG\'de bir buçuk yıl görev yaptım. Bordrom KPMG\'ye bağlı olarak Borusan Holding ve grup şirketlerine outsource hizmet verdim. SAP FI, MM ve Flovo ile fatura, vergi ve kapanış süreçlerini yürüttüm. Ücret politikası sorumluluklarımla örtüşmediği için Haziran 2026\'da ayrıldım. Şu an SMMM Staja Giriş Sınavı\'na hazırlanıyorum ve hemen başlayabilirim.';
  const tanitimMetniTr = (nazali) => `${TANITIM_GOVDE_TR} ${nazali ? 'NAZALI\'nin uluslararası outsource ekibi benim için çok doğal bir sonraki adım.' : 'Şu an muhasebe alanında uzun vadeli büyüyebileceğim kurumsal bir rol arıyorum.'}`;
  const TANIT_RE = / (?:(?:tell|talk to) (?:me|us)(?: (?:a )?(?:little|bit|more|something|briefly))*(?: bit)? about (?:yourself|your (?:professional |work |career )?(?:background|experience|career))|talk about yourself|introduce yourself|(?:walk|take|run|talk) (?:me|us) through your (?:professional |work |career )?(?:resume|cv|background|experience|career|history)|tell (?:me|us) who you are|describe yourself)(?= )/g;
  const TANIT_DOLGU = /^(so|okay|ok|well|hi|hello|good|morning|afternoon|evening|ahmet|bey|mr|tas|please|could|can|would|will|you|your|let|lets|us|me|we|start|begin|first|firstly|with|to|by|and|also|maybe|just|quickly|briefly|shortly|short|brief|in|english|for|a|an|the|few|minutes|sentences|career|background|education|experience|accounting|professional|now|then|today|welcome|thank|thanks|great|nice|meeting|like|want|d|i|kindly|again|once|more|bit|little)$/;
  const TR_KONU = / (kendinizden|kendinden|kendinizi|kendini|(is |calisma )?gecmisinizden|(is )?gecmisinizi|kariyerinizden|kariyerinizi|cv ?nizden|cv ?nizi|ozgecmisinizden|ozgecmisinizi|sizi (biraz |kisaca |daha yakindan )*taniya\w*) /;
  const TR_EYLEM = / (bahse\w*|tanit\w*|anlat\w*|taniya\w*|soz ed\w*|ozetle\w*) /;
  const TR_DOLGU = /^(kendi\w*|is|isleriniz\w*|calisma|gecmis\w*|kariyer\w*|cv|cvniz\w*|niz\w*|ozgecmis\w*|egitim\w*|tecrube\w*|deneyim\w*|mesleki|muhasebe|bahse\w*|tanit\w*|anlat\w*|taniya\w*|soz|ed\w*|ozetle\w*|m[iu]s[iu]n[iu]z|m[iu]s[iu]n|m[iu]y[iu]z|lutfen|bize|bana|biraz|kisaca|oncelikle|once|ilk|olarak|siz|sizi|seni|sizden|daha|yakindan|merhaba\w*|selam|hos|geldiniz|gunaydin|iyi|gunler|ahmet|emre|bey|peki|tamam|simdi|evet|hemen|baslayalim|baslamak|ister\w*|istiyor\w*|isterim|rica|edecegim|ve|de|da|bir|birkac|cumleyle|cumle|ile|kadar|bugune|genel|hatlariyla|acaba|tesekkurler|tesekkur|ederim|ederiz|memnun|oldum|oldu\w*|eder)$/;
  const tanitimTrMi = (n) => TR_KONU.test(n) && TR_EYLEM.test(n) && n.trim().split(/\s+/).every((w) => TR_DOLGU.test(w));
  // Soru yalnız kendini tanıtma mı? Başka konu eklendiyse ("... at KPMG", "... and your salary expectation") false
  // "Yapımızdan bahsettim. Sizleri dinlemek isteriz. Kendinizden, geçmiş kariyerinizden ... bahsedebilir misiniz?": sohbet cümleleri ayıklanır
  const TR_DOLGU_GENIS = /^(su|an|anda|suan|gecmis\w*|neler|yaptig\w*|yapiyor\w*|yaptiniz|ettiginiz\w*|mevcut|halen|bugun\w*|kariyer\w*|yolculug\w*|bahsed\w*|dinle\w*|sizleri|sizin|once|hakkinizda|detayli|ayrintili)$/;
  const tanitCumle = (n) => TR_KONU.test(n) && TR_EYLEM.test(n) && n.trim().split(/\s+/).every((w) => TR_DOLGU.test(w) || TR_DOLGU_GENIS.test(w));
  const TANIT_YAN = / (sizi|sizleri|seni) (\w+ ){0,3}(dinle\w*|taniya\w*)| (siz )?(neler|ne) yap(tiniz|iyorsunuz) $/;
  function tanitimSohbetli(soru) {
    const norm = muhApi().norm;
    const c = (String(soru || '').match(/[^.!?…\n]+[.!?…]*/g) || []).map((x) => ({ n: ` ${norm(x).trim()} `, q: x.includes('?') })).filter((x) => x.n.trim());
    if (c.length < 2 || c.length > 8 || !c.some((x) => tanitCumle(x.n))) return false;
    return c.every((x) => tanitCumle(x.n) || TANIT_YAN.test(x.n) || (!x.q && !/ (nedir|neden|hangi|kac|misiniz|musunuz|miydiniz|muydunuz|mi|mu|nasil|beklentiniz\w*|anlatin|aciklayin) /.test(x.n)));
  }
  function tanitimMi(soru) {
    if (tanitimSohbetli(soru)) return true;
    const n = muhApi().norm(soru);
    if (tanitimTrMi(n)) return true;
    if (!n.match(TANIT_RE)) return false;
    return n.replace(TANIT_RE, ' ').trim().split(/\s+/).filter(Boolean).every((w) => TANIT_DOLGU.test(w));
  }
  const SEN = / (you|your|siz\w*|yaptin\w*|yapiyor\w*|calistin\w*|hazirladin\w*|kullandin\w*|ilgilendin\w*|deneyim\w*|tecrube\w*|experience\w*|familiar|biliyor musunuz|hakim misiniz) /;
  const BILDIRIM = / (turkstat|tuik\w*|cbrt|tcmb\w*|merkez bankasi\w*|central bank|cross ?check\w*|karsit inceleme\w*) /;
  const KUR = / (kur\w*|doviz\w*|exchange|rates?|faiz\w*|currency) /;
  const ESKI_IS = / (crowe\w*|satguru\w*|asset gli\w*) /;
  const NAZALI = [
    { id: 'hazir:nazali_intro', allowErp: true, aninda: true, sabit: true, uzun: true, q: 'Could you tell me about yourself and your career background?',
      cevap: tanitimMetni(true),
      cevapTr: tanitimMetniTr(true),
      must: { 'four years': /four years|dört yıl/i, 'outsourcing': /outsourc|dış kaynak/i, 'Satguru / Logo Tiger': /satguru/i, 'Crowe clients': /crowe/i, 'KPMG payroll, Borusan service': /kpmg[\s\S]*borusan/i, 'degree': /degree|lisans/i },
      match: (n) => tanitimMi(n) },
    { id: 'hazir:nazali_why', aninda: true, q: 'Why NAZALI, and why Outsourcing Services?',
      cevap: 'NAZALI brings tax, legal and accounting services together under one roof. You also have offices abroad and work with international clients. I already know outsourcing from my work at Crowe and KPMG. I want to build on that experience in your Outsourcing team. Your motto is about growing with knowledge, and I share that idea. I am also preparing for the SMMM entrance exam. So this role fits my career plan very well.',
      cevapTr: 'NAZALI vergi, hukuk ve muhasebeyi tek çatı altında topluyor. Yurt dışında da ofisleriniz var ve uluslararası müşterilerle çalışıyorsunuz. Dış kaynak hizmetini Crowe ve KPMG\'deki işlerimden biliyorum. Bu tecrübeyi sizin ekibinizde büyütmek istiyorum. Bilgiyle büyüme anlayışınız bana da uyuyor. Ayrıca SMMM Staja Giriş Sınavı\'na hazırlanıyorum. Bu görev kariyer planıma çok uygun.',
      must: { 'tax + legal + accounting': /tax[\s\S]*legal|vergi[\s\S]*hukuk/i, 'international': /international|abroad|uluslararası/i, 'outsourcing experience': /crowe|kpmg/i, 'growing with knowledge': /knowledge|bilgi/i, 'career fit': /career|exam|kariyer|sınav/i },
      match: (n) => (/ (why|neden|nicin|niye) /.test(n) && / (nazali\w*|us|our (firm|company|team)|outsourc\w*|bizi|bizimle|burayi|burada|dis kaynak|this (role|position|job|company|firm)|bu (pozisyon\w*|gorev\w*|ilan\w*|sirket\w*)) /.test(n) && !/ (leave|left|leaving|ayril\w*|hire|choose you|secmeli\w*|ise alalim|tercih etmeli\w*) /.test(n)) || / (what do you know about (us|nazali|our)|nazali hakkinda ne|bizi taniyor|interested in (nazali|this|our)) /.test(n) },
    { id: 'hazir:nazali_leave', kisa: true, aninda: true, q: 'Why did you leave KPMG?',
      cevap: 'I left KPMG in June 2026. The salary and raise policy did not match my responsibilities. It was a professional decision, and I learned a lot there. Now I want to work long term with a fair balance.',
      cevapTr: 'KPMG\'den Haziran 2026\'da ayrıldım. Ücret ve zam politikası üstlendiğim sorumlulukla örtüşmedi. Profesyonel bir karardı, orada çok şey öğrendim. Şimdi dengeli bir yapıda uzun süre çalışmak istiyorum.',
      must: { 'June 2026': /june 2026|haziran 2026/i, 'salary policy': /salary|raise|ücret/i, 'professional tone': /professional|learned|profesyonel|öğrendim/i },
      match: (n) => / (why|reason|neden|niye|nicin|sebeb\w*|sebep\w*) /.test(n) && / (leave|left|leaving|ayrildiniz|ayrilma\w*|ayrildin) /.test(n) && !ESKI_IS.test(n) && !/ (personel\w*|employee|staff) /.test(n) },
    { id: 'hazir:nazali_turkstat', kisa: true, aninda: true, uyari: 'TÜİK, TCMB bildirimi ve karşıt incelemeyi bizzat yapmadın. "Yaptım" deme; mantığını bildiğini söyle.', q: 'Do you have experience with TURKSTAT or CBRT reports, or tax cross-checks?',
      cevap: 'I have not prepared TURKSTAT or CBRT reports myself. I have not handled a tax cross-check myself either. But I understand the logic of legal reporting and document collection. These reports use the same accounting records I work with. I can learn your process and adapt quickly.',
      cevapTr: 'TÜİK ve TCMB bildirimlerini bizzat hazırlamadım. Karşıt incelemeyi de bizzat yürütmedim. Ama yasal bildirim ve belge toplama mantığına hâkimim. Bu bildirimler zaten çalıştığım muhasebe kayıtlarından çıkıyor. Sürecinizi öğrenip hızlı uyum sağlarım.',
      must: { 'honest: not myself': /not (prepared|handled)|have not|bizzat (hazırlamadım|yürütmedim)/i, 'legal reporting logic': /legal reporting|document|yasal bildirim|belge/i, 'adapt quickly': /adapt|learn|uyum/i },
      match: (n) => BILDIRIM.test(n) && !KUR.test(n) && SEN.test(n) },
    { id: 'hazir:nazali_software', allowErp: true, aninda: true, q: 'Which accounting software have you used? Do you know Logo, Mikro or Netsis?',
      cevap: 'I used Logo Tiger at Satguru for a year and a half. At Crowe, I used Orka and Luca for client companies. At KPMG, I used SAP FI and MM for Borusan. I also use Excel at an advanced level. I have not used Mikro or Netsis directly. But the accounting logic is similar in these programs. With my Logo, Orka, Luca and SAP experience, I can adapt quickly.',
      cevapTr: 'Satguru\'da bir buçuk yıl Logo Tiger kullandım. Crowe\'da müşteri firmalar için Orka ve Luca kullandım. KPMG üzerinden Borusan\'da SAP FI ve MM ile çalıştım. Excel\'i de ileri düzeyde kullanıyorum. Mikro ve Netsis\'i doğrudan kullanmadım. Ama muhasebe mantığı bu programlarda benzer. Logo, Orka, Luca ve SAP tecrübemle hızlı uyum sağlarım.',
      must: { 'Logo Tiger': /logo tiger/i, 'Orka and Luca': /orka[\s\S]*luca/i, 'SAP FI / MM': /\bsap\b/i, 'honest: no Mikro / Netsis': /not used mikro|mikro ve netsis[^.]*kullanmadım/i, 'adapt quickly': /adapt|uyum/i },
      match: (n) => { const ad = ['logo', 'mikro', 'netsis', 'orka', 'luca', 'sap'].filter((x) => new RegExp(` ${x}\\w* `).test(n)); return !ESKI_IS.test(n) && !/ (kpmg|borusan|how do|nasil|islem kod\w*|t ?codes?) /.test(n) && ((/ (which|what|hangi) /.test(n) && / (software|programs?|programlar\w*|programi|systems?|erp|yazilim\w*) /.test(n) && SEN.test(n)) || (ad.length > 1 && (SEN.test(n) || / (know|use|used) /.test(n)))); } },
    { id: 'hazir:nazali_smmm', kisa: true, aninda: true, q: 'What is your SMMM status, English level and availability?',
      cevap: 'I have not started my SMMM internship yet. I am preparing for the SMMM entrance exam, called SGS. After I pass it, I will start the internship. My English is at B1+ level. I can start immediately.',
      cevapTr: 'SMMM stajım henüz başlamadı. Şu an Staja Giriş Sınavı\'na hazırlanıyorum. Sınavı geçince stajımı başlatacağım. İngilizcem B1+ düzeyinde. Hemen işe başlayabilirim.',
      must: { 'internship not started': /not started|henüz başlamadı/i, 'entrance exam': /entrance exam|giriş sınavı/i, 'English B1+': /B1/, 'immediate start': /immediately|hemen/i },
      match: (n) => (/ (smmm\w*|cpa|sgs|mali musavir\w*) /.test(n) && / (you|your|siz\w*|staj\w*|belge\w*|var mi|durum\w*|status|sinav\w*) /.test(n) && !/ (stajyer\w*|clients?|musteri\w*) /.test(n)) || (/ (english|ingilizce\w*) /.test(n) && / (start|available|availability|basla\w*) /.test(n)) },
    { id: 'hazir:nazali_payroll', aninda: true, q: 'Do you have experience with payroll, SSI and public authorities?',
      cevap: 'Yes, I did payroll at Crowe for one client, an e-commerce retailer. They had around 20 to 25 employees. I also prepared and submitted their SSI declarations, called SGK in Turkey. It was one client, but I handled the full process myself every month. I also worked on company formation, closing and liquidation. For these processes, I followed the tax office and Trade Registry procedures. I can use this experience in your team.',
      cevapTr: 'Evet, Crowe\'da bir müşterimizin, e-ticaret perakende şirketinin bordrosunu yaptım. Yaklaşık 20-25 çalışanı vardı. SGK bildirgelerini de bizzat ben verdim. Tek müşteriydi ama bütün süreci her ay kendim yürüttüm. Şirket kuruluşu, kapanış ve tasfiye işlemlerinde de çalıştım. Bu işlerde vergi dairesi ve ticaret sicili süreçlerini takip ettim.',
      must: { 'Crowe clients': /crowe/i, 'payroll': /payroll|bordro/i, 'SSI declarations': /ssi|sgk/i, 'formation / liquidation': /formation|liquidation|kuruluş|tasfiye/i, 'tax office / Trade Registry': /tax office|trade registry|vergi dairesi|ticaret sicil/i },
      match: (n) => / (payroll|ssi|sgk\w*|social security|bordro\w*|trade registry|ticaret sicil\w*|public authorit\w*|tax office|vergi dairesi\w*|kamu kurum\w*|company (formation|establishment|liquidation)|sirket kurulus\w*|tasfiye\w*) /.test(n) && SEN.test(n) && !/ (kpmg\w*|borusan\w*|how do|how is|how much|rates?|nasil|kac|orani|ucret beklenti\w*|bordronuz) /.test(n) },
    { id: 'hazir:nazali_multi', aninda: true, q: 'How do you manage multiple clients and deadlines at the same time?',
      cevap: 'At Crowe, I worked for seven client companies at the same time. At KPMG, I served Borusan Holding and its group companies. At the start of each month, I list all deadlines in a calendar. I put tax and SSI deadlines first, because they carry penalties. I ask clients for missing documents early. If I see a risk of delay, I inform my manager immediately. This way, I finish the work on time.',
      cevapTr: 'Crowe\'da aynı anda yedi müşteri firmaya baktım. KPMG üzerinden Borusan Holding ve grup şirketlerine hizmet verdim. Ay başında bütün son tarihleri tek takvimde listelerim. Cezası olduğu için vergi ve SGK tarihlerini öne alırım. Eksik belgeyi müşteriden erken isterim. Gecikme riski görürsem yöneticime hemen haber veririm. Böylece işi zamanında bitiririm.',
      must: { 'seven clients (Crowe)': /crowe[\s\S]*(seven|yedi|7)|(seven|yedi|7)[\s\S]*crowe/i, 'group companies (KPMG)': /kpmg/i, 'deadline calendar': /calendar|list|takvim/i, 'priority: tax and SSI': /tax|ssi|vergi|sgk/i, 'early documents': /documents|belge/i, 'inform manager': /manager|yönetici/i },
      match: (n) => !/ (what is|what are|when is|when are|ne zaman|nedir|how many (employees|people|staff|workers)|set up|setups) /.test(n) && !(/ (tell|describe|share|give) (me |us )?(about )?(a|an) | (a|the) (tight|difficult|missed) | (under )?pressure | tight deadlines? /.test(n) && !/ (multiple|several|many|clients|companies|seven) /.test(n)) && ((/ (multi\w*|multiple|several|many|different|(two|three|2|3) (clients|companies)|iki (musteri|firma)\w*|birden (cok|fazla)|coklu|ayni anda|same time) /.test(n) && / (clients?|compan(y|ies)|deadlines?|tasks?|musteri\w*|firma\w*|sirket\w*) /.test(n)) || (/ (deadlines?|prioriti[sz]e|priorities|manage your time|time management|termin\w*|onceliklendir\w*|zaman yonetim\w*) /.test(n) && / (you|your|siz\w*|nasil) /.test(n))) },
    { id: 'hazir:nazali_routine', aninda: (n) => !/ (which|what|hangi) .*(returns?|declarations?|beyanname\w*) /.test(n), q: 'Can you describe your monthly accounting and tax routine?',
      cevap: 'I record purchase, sales, bank and expense entries under the Uniform Chart of Accounts. Then I reconcile bank and customer accounts and check the trial balance. Every month, I prepare VAT 1, VAT 2, Withholding Tax and Stamp Tax returns. I have also prepared provisional and corporate tax returns. For e-Ledger, I supported the process at KPMG. At period-end, I book accruals and exchange differences. I check everything before the deadline.',
      cevapTr: 'Alış, satış, banka ve masraf kayıtlarını Tek Düzen Hesap Planı\'na göre işlerim. Sonra banka ve cari mutabakatlarını yapar, mizanı kontrol ederim. Her ay KDV-1, KDV-2, muhtasar ve damga vergisi beyannamelerini hazırlarım. Geçici ve kurumlar vergisi beyannamelerini de hazırladım. e-Defter sürecine KPMG\'de destek verdim. Dönem sonunda tahakkukları ve kur farklarını kaydederim. Son tarihten önce hepsini kontrol ederim.',
      must: { 'Uniform Chart of Accounts': /uniform chart|tek düzen/i, 'reconciliation': /reconcil|mutabakat/i, 'VAT 1 and VAT 2': /vat 1[\s\S]*vat 2|kdv-1[\s\S]*kdv-2/i, 'Withholding / Stamp Tax': /withholding[\s\S]*stamp|muhtasar[\s\S]*damga/i, 'provisional / corporate tax': /provisional|corporate|geçici|kurumlar/i, 'e-Ledger: supported': /e-ledger[^.]*support|e-defter[^.]*destek/i, 'period-end': /period-end|month-end|dönem sonu/i },
      match: (n) => !/ (kpmg\w*|crowe\w*|satguru\w*|how do you (record|book)|when) /.test(n) && ((/ (routine|monthly (accounting|tasks?|work|tax|duties|process\w*)|daily (tasks?|work|duties)|typical (month|day)|your (daily|monthly|main) (tasks?|duties|responsibilities|work)|aylik (is\w*|rutin\w*|muhasebe\w*)|rutin\w*|gunluk is\w*) /.test(n) && !/ (rutin (beyanname\w*) (ne|hangi)) /.test(n)) || (/ (which|what|hangi) /.test(n) && / (tax )?(returns?|declarations?|beyanname\w*) /.test(n) && / (have you|did you|can you|hazirladiniz|verdiniz) /.test(n))) },
    { id: 'hazir:nazali_closing', kisa: true, aninda: true, q: 'Do you have any questions for us?',
      cevap: 'Yes, thank you. I have two short questions. How many clients does one specialist usually handle in your team? Which accounting software does the team use most? I would also like to hear about the next steps.',
      cevapTr: 'Evet, teşekkür ederim. İki kısa sorum var. Ekibinizde bir uzman genelde kaç müşteriye bakıyor? Ekip en çok hangi muhasebe programını kullanıyor? Bir de sürecin devamını öğrenmek isterim.',
      must: { 'number of clients': /how many clients|kaç müşteri/i, 'main software': /which accounting software|hangi muhasebe program/i },
      match: (n) => !/ (olursa|olur ise) /.test(n) && / ((any|do you have|have you got) (\w+ )?questions?|questions? (for|to) (us|me)|(anything|something) (\w+ ){0,5}(ask|know)|sormak istedi\w*|sizin (bir )?sorunuz\w*|bize sorunuz\w*|merak ettiginiz) /.test(n) }
  ].map((x) => ({ konu: NAZALI_KONU, en: true, ...x }));
  // Yalnız canlıda: tek başına sorulan İngilizce düzeyi (ilan için B1+ beyanı)
  const NAZALI_EK = [
    // Bordro kapsamı ve sektörler adayın beyanıdır (24.12.2026 21:41): 7 müşteri, bordro yalnız birine
    { id: 'hazir:nazali_payroll_all', konu: NAZALI_KONU, en: true, kisa: true, aninda: true, cevap: 'Not all seven. I handled payroll and SSI declarations for one client, an e-commerce retail company. For all seven, I handled general accounting.', cevapTr: 'Hepsine değil. Bordroyu ve SGK bildirgelerini bir müşteriye, e-ticaret perakende şirketine yaptım. Yedi firmanın da genel muhasebesine baktım.',
      match: (n) => / (payroll|bordro\w*|ssi|sgk) /.test(n) && / (how many clients|multiple clients|several clients|more than one|different clients|birden (cok|fazla)|kac musteri\w*|kac firma\w*|all (of )?(seven|7|them|the clients|clients|your clients|these)|each client|yedi\w*|hepsi\w*|tum musteri\w*|butun musteri\w*) /.test(n) },
    { id: 'hazir:nazali_sectors', konu: NAZALI_KONU, en: true, kisa: true, aninda: true, cevap: 'Due to confidentiality, I cannot share client names. Two of them were logistics companies. The others were in tourism, automotive, construction, e-commerce retail and technology.', cevapTr: 'Gizlilik nedeniyle müşteri adı paylaşamam. İkisi lojistik şirketiydi. Diğerleri turizm, otomotiv, inşaat, e-ticaret perakende ve teknoloji alanındaydı.',
      match: (n) => / ((what|which) (kinds?|types?|sorts?|sectors?|industr\w*|clients)|who were (your|the|those)|hangi (sektor\w*|musteri\w*)|ne tur (firma|sirket|musteri)\w*) /.test(n) && / (clients?|companies|sectors?|industr\w*|musteri\w*|firma\w*|sirket\w*|sektor\w*) /.test(n) && / (were|did|they|those|had|your clients|calistiniz|baktiniz|bakiyordunuz|musterileriniz\w*|vardi|hizmet\w*) /.test(n) && !/ (looking|prefer|want|nazali|we|tax|returns?|software|programs?|do for|istersiniz) /.test(n) },
    { id: 'hazir:nazali_seven', konu: NAZALI_KONU, en: true, kisa: true, aninda: true, cevap: 'I tracked all tax and SSI deadlines on a monthly calendar. I requested missing invoices early. If a client delayed documents, I informed my manager right away.', cevapTr: 'Bütün vergi ve SGK tarihlerini aylık takvimde takip ettim. Eksik faturaları erkenden istedim. Müşteri belgeyi geciktirirse yöneticime hemen haber verdim.',
      match: (n) => (/ how (did|do|could|were) you /.test(n) && / (manage|handle|follow|serve|deal with|keep up) /.test(n) && / (seven|7) (clients?|companies|different) /.test(n)) || (/ (yedi|7) (musteri\w*|firma\w*) /.test(n) && / nasil /.test(n)) },
    { id: 'hazir:nazali_english', konu: NAZALI_KONU, en: true, kisa: true, aninda: true, cevap: 'My English is at B1+ level.', cevapTr: 'İngilizcem B1+ düzeyinde.',
    match: (n) => / (english level|level of english|your english|ingilizce\w* (seviye|duzey|nasil|ne)\w*|ingilizceniz) /.test(n) && !/ (start|availab\w*|basla\w*|smmm\w*|cpa) /.test(n) },
    { id: 'hazir:nazali_clients', konu: NAZALI_KONU, en: true, kisa: true, aninda: true, cevap: 'At Crowe, I handled seven client companies. At KPMG, I served Borusan Holding and its group companies.', cevapTr: 'Crowe\'da yedi müşteri firmaya baktım. KPMG üzerinden Borusan Holding ve grup şirketlerine hizmet verdim.',
      match: (n) => (/ how many (different )?(clients?|compan(y|ies)|customers?) /.test(n) || / kac (tane |farkli )?(musteri\w*|firma\w*|mukellef\w*) /.test(n)) && / (you|your|baktiniz|bakiyordunuz|ilgilendiniz|calistiniz|yurutuyordunuz|hizmet\w*|crowe\w*) /.test(n) && !/ (set up|setups?|establish|form|kurulus\w*) /.test(n) }];

  // Adayın prova mülakatındaki üç cevap (24.12.2026 23:33); uzun cümleler 15 kelime sınırına göre bölündü, olgular aynı
  const VERGI_AD = [/ (reverse charge|vat 2|kdv 2|vat) /, / (withholding|muhsgk|muhtasar) /, / (provisional|gecici vergi) /];
  const NAZALI_PROVA = [
    { id: 'hazir:nazali_kapanis', q: 'Can you walk me through your month-end closing routine?',
      cevap: 'Sure. First, I record all invoices, expenses and bank entries completely. Next, I post monthly accruals and finish bank and current account reconciliations. Before statutory deadlines, I review the trial balance. I also check receivable and payable balances and support e-Ledger controls.',
      cevapTr: 'Önce bütün fatura, masraf ve banka kayıtlarını eksiksiz işlerim. Sonra aylık tahakkukları kaydeder, banka ve cari mutabakatlarını bitiririm. Yasal süre dolmadan mizanı kontrol ederim. Alacak ve borç bakiyelerine de bakar, e-Defter kontrollerine destek veririm.',
      must: { 'records first': /invoices|fatura/i, 'accruals': /accrual|tahakkuk/i, 'reconciliations': /reconcil|mutabakat/i, 'trial balance': /trial balance|mizan/i, 'e-Ledger: support': /support|destek/i },
      match: (n) => / (month end|monthly|period end|ay sonu) /.test(n) && / (clos\w*|kapanis\w*) /.test(n) && / (your|you|siz\w*|kapanisi\w*|misiniz) /.test(n) && / (routine|walk (me|us)|trial balance|accruals?|rutin\w*|anlat\w*|mizan\w*) /.test(n) && !/ (kpmg\w*|crowe\w*|borusan\w*|satguru\w*|sap|time|mistake|hata\w*|durum\w*) /.test(n) },
    { id: 'hazir:nazali_uyum', q: 'How do you ensure tax compliance for reverse-charge VAT, withholding tax and provisional tax?',
      cevap: 'I always follow Turkish tax legislation closely. For reverse-charge VAT, I check foreign service and partial withholding invoices. Then I match the deduction in VAT 1. For withholding tax, I compare payroll with accounts 335, 360 and 361. For provisional tax, I check depreciation, FX revaluation and journal entries.',
      cevapTr: 'Türk vergi mevzuatını yakından takip ederim. KDV-2\'de yurt dışı hizmet ve kısmi tevkifatlı faturaları kontrol ederim. Sonra KDV-1\'deki indirimle eşleştiririm. Muhtasarda bordroyu 335, 360 ve 361 hesaplarla karşılaştırırım. Geçici vergide amortismanı, kur değerlemesini ve yevmiye kayıtlarını kontrol ederim.',
      must: { 'legislation': /legislation|mevzuat/i, 'VAT 2 → VAT 1 deduction': /vat 1|kdv-1/i, '335 / 360 / 361': /335[\s\S]*360[\s\S]*361/, 'provisional tax checks': /depreciation|amortisman/i, 'FX revaluation': /fx revaluation|kur değerleme/i },
      match: (n) => !/ (what is|what are|when|nedir|ne zaman|difference|fark\w*|rates?|orani) /.test(n) && ((/ (ensure|comply|compliance|compliant|uyum\w*) /.test(n) && / (tax\w*|vergi\w*|vat) /.test(n)) || (/ (how do you|nasil) /.test(n) && VERGI_AD.filter((r) => r.test(n)).length === 3)) },
    { id: 'hazir:nazali_grup', q: 'Did you handle inventory counts, Trade Registry setups or liquidation processes?',
      cevap: 'Yes. At KPMG, I served Borusan Holding and its subsidiaries using SAP FI and MM. Earlier at Crowe, I handled general accounting for seven clients. I did full payroll for one e-commerce client with 20 to 25 employees. I also completed one Trade Registry company setup and supported liquidation processes. I joined year-end inventory counts too.',
      cevapTr: 'Evet. KPMG üzerinden Borusan Holding ve grup şirketlerine SAP FI ve MM ile hizmet verdim. Öncesinde Crowe\'da yedi müşterinin genel muhasebesine baktım. 20-25 çalışanlı bir e-ticaret müşterisinin bordrosunu yaptım. Ticaret sicilinde bir şirket kuruluşu tamamladım, tasfiye süreçlerine destek verdim. Yıl sonu stok sayımlarına da katıldım.',
      must: { 'KPMG → Borusan': /kpmg[\s\S]*borusan/i, 'seven clients': /seven clients|yedi müşteri/i, 'one payroll client': /one e-commerce|bir e-ticaret/i, 'one setup': /one trade registry|bir şirket kuruluşu/i, 'inventory counts': /inventory count|stok sayım/i },
      match: (n) => / (did you|have you|were you|do you have|your|yaptiniz\w*|katildiniz\w*|calistiniz\w*) /.test(n) && !/ (how many|how do|nasil|kac) /.test(n) && [/ (inventory|stock) counts?\w* | stok sayim\w* /, / (trade registry|company (setups?|formations?)|registry setups?|ticaret sicil\w*|sirket kurulus\w*) /, / (liquidat\w*|tasfiye\w*) /].filter((r) => r.test(n)).length >= 2 }
  ].map((x) => ({ konu: NAZALI_KONU, en: true, aninda: true, ...x }));

  // İlan metni NAZALI ise şirket seçilmemiş (Genel) olsa da hazırlık devrededir
  let ilan = () => '';
  const setIlan = (f) => { if (typeof f === 'function') ilan = f; };
  function isNazali(company) {
    if (/ nazali /.test(muhApi().norm(company || ''))) return true;
    if (company && company !== 'Genel') return false;
    let t = ''; try { t = String(ilan() || ''); } catch { t = ''; }
    return /nazal[iıİI]/i.test(t);
  }
  const anindaMi = (item, soru) => !!item && (typeof item.aninda === 'function' ? item.aninda(muhApi().norm(soru)) : !!item.aninda);
  // Soru dilindeki hazır metin
  const metin = (item, isEn) => (item && item.en ? (isEn ? item.cevap : item.cevapTr) : item ? item.cevap : '');

  const isFiba = (company) => / fiba /.test(muhApi().norm(company || ''));

  const isDeliDeli = (company) => / deli ?deli /.test(muhApi().norm(company || ''));

  // Aktif şirket Deli Deli ya da Fiba değilse her zaman null: diğer görüşmelerde istem ve cevap yolu aynen kalır
  function forQuestion(question, company) {
    const liste = isDeliDeli(company) ? LIST : isFiba(company) ? FIBA : isNazali(company) ? [...NAZALI_PROVA, ...NAZALI_EK, ...NAZALI] : null;
    if (!question || !liste) return null;
    if (liste !== LIST && liste !== FIBA && tanitimSohbetli(question)) return NAZALI[0];
    const n = muhApi().norm(question);
    return liste.find((x) => x.match(n)) || null;
  }

  function promptBlock(item, isEn) {
    if (!item) return '';
    if (item.en) {
      return isEn
        ? `Candidate's own prepared answer (keep the same facts and simple B1-B2 wording, use only the part that was asked, add nothing invented): ${item.cevap}\n`
        : `Adayın kendi hazırladığı cevap (aynı olguları kullan, yalnız sorulan kısmı söyle, uydurma ekleme): ${item.cevapTr}\n`;
    }
    return isEn
      ? `Candidate's own prepared answer (Turkish; say it in natural English, keep the same facts, use only the part that was asked, add nothing invented): ${item.cevap}\n`
      : `Adayın kendi hazırladığı cevap (aynı olguları ve sırayı kullan, yalnız sorulan kısmı söyle, uydurma ekleme): ${item.cevap}\n`;
  }

  return { KONU, LIST, FIBA_KONU, FIBA, NAZALI_KONU, NAZALI, NAZALI_EK, NAZALI_PROVA, tanitimMi, tanitimMetni, tanitimMetniTr, isDeliDeli, isFiba, isNazali, setIlan, anindaMi, metin, forQuestion, promptBlock };
}));
