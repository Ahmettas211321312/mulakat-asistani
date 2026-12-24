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
      cevap: 'Logo Tiger’ı Satguru’da bir buçuk yıl kullandım; fatura kayıtlarını, banka kontrollerini ve cari mutabakatları yürüttüm, sonra genel muhasebenin sorumluluğunu aldım. Crowe’da bir yıl Orka ve Luca ile müşteri firmaların muhasebesini, bordrosunu ve beyannamelerini hazırladım. Son işyerim KPMG’ydi; KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim. Haziran 2026’da ayrıldım, çünkü ücret ve zam politikası üstlendiğim sorumlulukla örtüşmedi. Sorumluluk ile karşılığın dengeli olduğu bir yapıda devam etmek istiyorum.',
      must: { 'Logo Tiger': /logo|tiger/i, 'Orka': /orka/i, 'Crowe, bir yıl': /crowe[\s\S]*(bir yıl|1 yıl)|(bir yıl|1 yıl)[\s\S]*crowe/i, 'cari mutabakat': /mutabakat/i, 'beyanname': /beyanname/i, 'KPMG ayrılma nedeni': /kpmg[\s\S]*(ücret|beklenti|denge)/i },
      match: (n) => / (logo|tiger|orka) /.test(n) || (/ kpmg/.test(n) && / (ayril|neden|niye|sebep|sebeb|birak|leave|left|leaving)/.test(n)) }
  ];

  // Fiba Yenilenebilir Enerji (24.12.2026): süre ve beyanname bilgisi adayın kendi beyanıdır; yalnız bu şirkette kullanılır
  const FIBA_KONU = 'Fiba Hazırlığı';
  const FIBA = [
    { id: 'hazir:fiba_tecrube', konu: FIBA_KONU, q: 'İlanda en az 5 yıl tecrübe istiyoruz, sizin toplam kaç yıl deneyiminiz var?',
      cevap: 'Toplam dört yıl muhasebe tecrübem var; ilandaki beş yılın biraz altındayım. Satguru’da bir buçuk yıl, Crowe’da bir yıl çalıştım. Son bir buçuk yılda KPMG üzerinden Borusan Holding ve grup şirketlerine hizmet verdim. Rutin beyannameleri, geçici ve kurumlar vergisi beyannamelerini hazırladım. 258 yatırımlarını ve yeniden değerlemeyi de orada yürüttüm. Hizmet verdiğim şirketlerden biri Borusan EnBW Enerji’ydi; EPİAŞ ve YEKDEM kayıtlarına ayrıca hazırlandım. Aradaki farkı hızlı öğrenerek ve terminlere bağlı çalışarak kapatırım.',
      must: { 'dört yıl': /dört yıl|4 yıl/i, 'beş yılın altında (dürüst)': /altında|beş yıl|5 yıl/i, 'Crowe / KPMG / Borusan': /crowe|kpmg|borusan/i, 'beyanname': /beyanname/i, 'enerji hazırlığı': /epiaş|yekdem|enerji/i },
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
  const isFiba = (company) => / fiba /.test(muhApi().norm(company || ''));

  const isDeliDeli = (company) => / deli ?deli /.test(muhApi().norm(company || ''));

  // Aktif şirket Deli Deli ya da Fiba değilse her zaman null: diğer görüşmelerde istem ve cevap yolu aynen kalır
  function forQuestion(question, company) {
    const liste = isDeliDeli(company) ? LIST : isFiba(company) ? FIBA : null;
    if (!question || !liste) return null;
    const n = muhApi().norm(question);
    return liste.find((x) => x.match(n)) || null;
  }

  function promptBlock(item, isEn) {
    if (!item) return '';
    return isEn
      ? `Candidate's own prepared answer (Turkish; say it in natural English, keep the same facts, use only the part that was asked, add nothing invented): ${item.cevap}\n`
      : `Adayın kendi hazırladığı cevap (aynı olguları ve sırayı kullan, yalnız sorulan kısmı söyle, uydurma ekleme): ${item.cevap}\n`;
  }

  return { KONU, LIST, FIBA_KONU, FIBA, isDeliDeli, isFiba, forQuestion, promptBlock };
}));
