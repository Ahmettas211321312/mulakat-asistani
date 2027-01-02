/*
 * Türkiye 2026 Muhasebe Bilgi Motoru (Copilot PRO) — v2: 12 izole konu
 * ------------------------------------------------------------------
 * - Her blok tek bir konu içerir ve iki zorunlu alan taşır:
 *     codes → ZORUNLU TDHP KODLARI (veya e-Defter için ZORUNLU DOSYALAR)
 *     steps → ZORUNLU ADIMLAR (1-4, sırası ve ifadeleri birebir korunur)
 * - selectAccountingContext(soru) en fazla 2 bloğu döndürür; ikinci blok ancak kendi
 *   güçlü terimiyle eşleşirse eklenir (ilgisiz konu sızmaz). Şahıs–Limited karşılaştırması
 *   istisnadır: gelir_vergisi + kurumlar_vergisi (+ soruda defter/berat geçiyorsa edefter_etds).
 * - Karma blokta (diger_hesap_vergiler) yalnızca soruyla eşleşen alt maddeler eklenir.
 * - needsLiveCheck(soru): yalnızca değişebilen güncel had/oran/ceza sorularında true.
 * - Tarayıcıda window.TR_MUHASEBE_2026, Node'da module.exports (birim test için).
 * - İçerik 01.01.2027 itibarıyla doğrulanmıştır (2027 tarifesi ve hadleri: RG 25.12.2026 ve 31.12.2026/33477 5. Mük.); mevzuat değişirse ilgili bloğun
 *   codes/steps metnini güncellemek yeterlidir.
 */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports; const OVR = dugum ? require('./mevzuat_override.js') : root.MEVZUAT_OVERRIDE;
  const api = factory((tablo) => (OVR ? OVR.yukle(tablo, OVR.acilis(root)) : { hadler: tablo, var: false, hata: '', guncelleme: '', uygulanan: [], atlanan: [] }));
  if (dugum) module.exports = api;
  else root.TR_MUHASEBE_2026 = api;
}(typeof self !== 'undefined' ? self : this, function (onayliYukle) {
  'use strict';

  const VERSION = '2027.01-v21';
  const VERIFIED_AT = '2027-01-01';   // içeriğin son doğrulandığı gün

  /*
   * Süreli kurallar: bitiş tarihi geçince açılışta uyarı verilir, ilgili bloğa
   * "süresi doldu" notu eklenir ve o konudaki sorular Google ile doğrulanır.
   */
  const EXPIRING = [
    // key: onaylı bir düzeltme bu ifadeyi değiştirdiyse kural güncellenmiş sayılır ve uyarı kalkar
    { block: 'binek_gider_kisiti', until: '2027-12-31', label: 'Binek araç 2027 gider/amortisman tutarları (2028 tutarları GVK tebliğiyle)', key: '58.000' },
    { block: 'dis_ticaret', until: '2027-01-31', label: 'İBKB %35 zorunlu döviz satışı', part: 'ihracat', key: '31.01.2027' },
    { block: 'diger_hesap_vergiler', until: '2027-12-31', label: 'Konaklama Vergisi %1 indirimli oran', part: 'konaklama', key: '31.12.2027' },
    { block: 'bordro_detay', until: '2027-12-31', label: 'Ücret gelir vergisi tarifesi 2027 (2028 dilimleri GVK tebliğiyle)', part: 'brut_net', key: '240.000' },
    { block: 'bordro_detay', until: '2027-12-31', label: 'İmalatta 5 puan SGK indirimi (12145 sayılı CK)', part: 'brut_net', key: '31.12.2027' },
    { block: 'vergi_uygulama', until: '2027-12-31', label: 'TTK 376 kur farkı zararı istisnası', part: 'ttk376', key: '1.1.2028' },
    { block: 'kurumlar_vergisi', until: '2027-12-31', label: 'VUK enflasyon düzeltmesi ertelemesi (2025-2027)', note: 'enflasyon', key: '2027' },
    { block: 'enerji_uretim', until: '2030-12-31', label: 'YEKDEM\'e girecek santraller için işletmeye giriş son tarihi', part: 'yekdem', key: '31.12.2030' }
  ];

  /*
   * keys: [anahtar, ağırlık]. ASCII'ye katlanmış metinde kelime başından eşleşir (Türkçe ekler serbest).
   * Sonunda "$" olan anahtar kelime sonunda bitmek zorundadır (kdv 1$ ≠ kdv 10).
   * Ağırlık ≥ 5 → "güçlü" terim: bir blok ancak güçlü terimle ikinci blok olarak eklenebilir.
   */
  // Enerji bağlamı: "Neden enerji sektöründe çalışmak istiyorsunuz?" gibi kişisel sorular teknik bloğa düşmez
  const ENERJI_CTX = { test: (n) => / (enerji\w*|yenilenebilir|ruzgar\w*|gunes (enerji\w*|santral\w*|panel\w*)|res|ges|santral\w*|turbin\w*|elektrik (uret\w*|sat\w*|piyasa\w*|sirket\w*)|epias\w*|epdk\w*|yekdem\w*|teias\w*|wind|solar|renewable|energy|power plant) /.test(n) && !/ (calismak iste\w*|calisma istek\w*|neden (biz\w*|enerji\w*|bu|yenilenebilir)|basvur\w*|motivasyon\w*|ilginizi|ilgini|why|interested|kendiniz\w*|kariyer\w*) /.test(n) };

  // Damga TUTARI sorusu: beyanname, bildirge, bilanço, gelir tablosu ve kâğıt başına üst sınır. Ücret ve kıdem damgası ile "zaman damgası" buraya düşmez;
  // sözleşme, kira ve oran sorusu yalnız üst sınır sorulunca düşer (oranları damga_sozlesme maddesindedir)
  const DAMGA_TUTAR = { test: (n) => / (?<!zaman )(damga|stamp (tax|duty))/.test(n) && !/ (?<!asgari )(ucret|maas|bordro|kidem|ihbar|salar|wage|payroll|severance|when|deadline)/.test(n)
    && (/ (maktu|azami|tavan|en fazla|ust (sinir|limit)|ceiling|cap |maximum|upper limit)/.test(n)
      || (!/ (damga (vergisi\w* )?oran|binde|sozlesme|kontrat|kira|taahhut|ihracat|rate|contract|agreement|lease|rent|export)/.test(n)
        && (/ (ne kadar|kac (tl|lira|$)|tutar|how much|amount)/.test(n) || (/ 2027 /.test(n) && / (art(ti|is)|degis|belli|aciklan|guncel|zam |zamlan|sinir|nedir|neler)/.test(n))))) };

  const BLOCKS = [
    {
      id: 'kdv1',
      title: 'KDV-1',
      strip: '391 (B) / 191 + önceki 190 (A) → fark 190 (B) veya 360→102 (A) · Beyan & ödeme: 28\'i',
      mustCodes: ['191', '391', '190', '360'],
      codes: '191 İndirilecek KDV, 391 Hesaplanan KDV, 190 Devreden KDV, 360 Ödenecek Vergi ve Fonlar (ödemede 102 Bankalar)',
      steps: [
        'e-Fatura/e-Arşiv listeleri ile mizandaki 191 ve 391 bakiyelerinin mutabakatı yapılır.',
        'Mahsup kaydı ilgili ayın SON GÜNÜ yapılır: 391 (B) / 191 (A) + önceki dönem 190 (A); indirilecek toplam büyükse fark yeni 190 Devreden KDV (B), 391 büyükse fark 360 Ödenecek KDV (A).',
        'İzleyen ayın 28\'i KDV-1 beyanı verilir ve 360 (B) / 102 (A) ile aynı gün ödenir.',
        'Risk (KDVK md. 30/d): KKEG niteliğindeki giderlerin KDV\'si ve ödenmemiş KDV-2 191\'de indirim konusu yapılamaz.'
      ],
      forbid: [
        { label: 'KDV mahsup kaydı 28\'ine bağlanıyor (mahsup ayın son günü; 28\'i beyan ve ödeme)', re: /mahs[uü][bp]\S*[^.;,]{0,50}\b28'?\s?[’']?(?:ine|inde|sine|i)/i },
        { label: 'KKEG KDV\'si indirilebilir deniyor (KDVK md. 30/d hatası)', re: /(kkeg|kanunen kabul edilmeyen)[^.]{0,50}\b(indirilir|indirim konusu yapılır|191'?e alınır)\b/i },
        { label: 'KDV-1 beyan günü yanlış (24 veya 26)', re: /kdv-?1(?:(?!muhsgk|muhtasar|kdv-?2|damga|konaklama|28)[^.,;]){0,40}\b(24|26)'?s?[ıiuü]/i }
      ],
      keys: [
        ['kdv 1$', 8], ['kdv1$', 8], ['1 no lu', 7], ['1 numarali', 7], ['kdv', 3], ['katma deger', 3],
        ['indirilecek kdv', 6], ['hesaplanan kdv', 6], ['devreden kdv', 6], ['191$', 5], ['391$', 5], ['190$', 4],
        ['kdv mahsub', 6], ['kdv beyan', 4], ['kdv ode', 6], ['kdv ne zaman', 6], ['vat return', 7], ['vat$', 3], ['input vat', 6], ['output vat', 6],
        ['vat filing', 7], ['vat deadline', 7], ['vat declaration', 7], ['vat payable', 6], ['vat reconciliation', 7]
      ]
    },
    {
      id: 'kdv2_tevkifat',
      title: 'KDV-2 ve Tevkifat',
      strip: '770/740/153 + 191 (B) / 360 Sorumlu KDV + 320 (A) · 25\'i 360→102 öde → 28\'i indir',
      mustCodes: ['770|740|153', '191', '360', '320'], // 102 ödeme bacağı metinde var, zorunlu değil
      codes: '770/740/153 mal veya hizmet bedeli (B), 191 İndirilecek KDV (ödeme şartlı alt hesap) (B); 360 Sorumlu Sıfatıyla KDV, 320 Satıcılar, 102 Bankalar (A)',
      steps: [
        'KDVK md. 9 kapsamında kısmi ve tam tevkifatlı alışlar ile yurt dışı hizmet alımları ayrıştırılır (KDV-2 ikisini de kapsar); matrah 770/740/153 (B) kaydedilir.',
        'Yurt içi kısmi tevkifatta kesilen pay 360 Sorumlu Sıfatıyla KDV (A), kalan KDV + matrah 320 (A) olur; yurt dışı hizmet alımında satıcıya KDV ödenmez, KDV\'nin tamamı 360 (A), 320 yalnızca hizmet bedelidir.',
        'Tevkif edilen KDV fiilen ödenene kadar 192 Diğer KDV\'de ya da ödeme şartlı 191 alt hesabında (veya 198 takip hesabında) izlenir; İzleyen ayın 25\'i KDV-2 ile beyan edilip 360 (B) / 102 (A) ödenir.',
        'KRİTİK: Ödenmeyen KDV-2, KDV-1\'de 191 hesapta indirim konusu yapılamaz; 25\'inde ödenince indirilebilir 191 alt hesabına virmanlanarak ayın 28\'indeki KDV-1 beyannamesinde indirilir.'
      ],
      forbid: [
        { label: 'Ödenmeyen KDV-2 indirilebilir deniyor (hatalı)', re: /(ödenmeden|ödenmese bile|sadece tahakkukla)[^.]{0,45}\b(indirilir|indirim konusu yapılır)\b/i },
        { label: 'KDV-2 yalnız tam tevkifat sanılıyor', re: /^(?![\s\S]*kısmi)[\s\S]*\b(yalnızca|sadece) tam tevkifat/i },
        { label: 'Yurt dışı hizmette satıcıya KDV ödenir deniyor (hatalı)', re: /yurt ?dışı hizmet[^.]{0,60}satıcıya kdv ödenir/i }
      ],
      keys: [
        ['kdv 2$', 8], ['kdv2$', 8], ['2 no lu', 7], ['2 numarali', 7], ['tevkifat', 7], ['tevkif', 6],
        ['sorumlu sifat', 7], ['yurt disi hizmet', 7], ['yurtdisi hizmet', 7], ['reverse charge', 7], ['withholding vat', 7], ['withholding', 4]
      ]
    },
    {
      id: 'bordro_muhsgk',
      title: 'Bordro ve MUHSGK',
      strip: '770/720 (B) / 335 + 360 + 361 [avans: 196] (A) · 26\'sı MUHSGK/vergi · İzleyen ay sonu SGK→102',
      mustCodes: ['770|720|740|760', '335', '360', '361'],
      codes: '770/720 (veya 740/760) brüt ücret + SGK işveren payı gideri (B); 335 Personele Borçlar, 360 Ödenecek Vergi (GV ve damga stopajı), 361 Ödenecek SGK Kesintileri, varsa 196 Personel Avansları (A); ödemede 102 Bankalar (A)',
      steps: [
        'Puantaj, mesai, izin/rapor ve BES kontrol edilir; asgari ücret GV (GVK md. 23/18) ve damga vergisi (488 s.K. 2 sayılı tablo) istisnası ile SGK teşvikleri uygulanır.',
        'Tahakkukta brüt ücret + SGK ve işsizlik işveren payları 770/720 (B); net ücret 335, stopaj 360, işçi+işveren primleri 361, avans mahsubu 196 (A) kaydedilir.',
        'Ayın 26\'sı MUHSGK beyanı verilir ve stopaj vergileri (360 B / 102 A) aynı gün ödenir.',
        'SGK, işsizlik ve Bağ-Kur primleri (361 B / 102 A) izleyen ayın son günü ödenir; 10+ çalışanda İŞKUR aylık işgücü çizelgesi izleyen ay sonuna kadar girilir.'
      ],
      forbid: [
        { label: 'SGK primi 26\'sında ödenir deniyor (yanlış — izleyen ayın son günü)', re: /sgk prim(i|leri)?[^.]{0,35}\b26'?sında ödenir/i },
        { label: 'Asgari ücret vergi istisnası yok sanılıyor (GVK 23/18 hatası)', re: /asgari ücret[^.]{0,40}istisna(sı)? (yoktur|kaldırıldı)/i }
      ],
      keys: [
        ['bordro', 7], ['muhsgk', 8], ['muhtasar', 7], ['sgk', 5], ['puantaj', 7], ['fazla mesai', 6], ['stopaj', 6],
        ['ise giris', 5], ['isten cikis', 5], ['tesvik', 4], ['bes$', 2], ['avans', 2], ['iskur', 7], ['bag kur', 6], ['bagkur', 6],
        ['issizlik', 5], ['ucret tahakkuk', 7], ['maas', 2], ['ucret', 2], ['335$', 5], ['361$', 6], ['prim', 3],
        ['payroll', 7], ['social security', 6]
      ]
    },
    {
      id: 'gecici_vergi',
      title: 'Geçici Vergi',
      strip: '646/656 · 770/257 · 621/153 · 632 (B) / 771 (A), 771 (B) / 770 (A) · 193 (B) / 360 (A) [370-371 yok] · 17\'si beyan & ödeme',
      mustCodes: ['193', '360', '646|656', '770', '257', '621|620'],
      codes: '646/656 kur farkı, 770/257 amortisman, 621/153 veya 620/152 SMM, 770→771→632 yansıtma, 193 Peşin Ödenen Vergiler ve Fonlar, 360 Ödenecek Vergi ve Fonlar (ödemede 102 Bankalar)',
      steps: [
        'GVK mük. md. 120 ve KVK md. 32 uyarınca yılda 4 dönem beyan ve ödeme: 17 Mayıs, 17 Ağustos, 17 Kasım, 17 Şubat (KV oranı %25, finans %30).',
        'Dönem sonu TCMB döviz alış kuruyla kur değerlemesi (646/656), amortisman (770/257), SMM (621/153 veya 620/152) ve 700→600 yansıtma (770→771→632: 632 B / 771 A, kapanışta 771 B / 770 A) yapılır.',
        'Kümülatif ticari kâra KKEG (950/951) eklenip istisnalar ve geçmiş yıl zararları düşülerek mali kâr bulunur; önceki dönem hesaplanan en yüksek geçici vergi mahsup edilir.',
        'Tahakkuk SADECE 193 (B) / 360 (A) yapılır (370-371 asla 3 aylıkta kullanılmaz); yalnızca 360 (B) / 102 (A) ile fiilen ödenen 193 yıl sonunda 371\'e devredilebilir.'
      ],
      forbid: [
        { label: 'Geçici vergide 370/371 kullanımı (TDHP hatası)', re: /geçici vergi[^.]{0,60}\b(370|371)\b[^.]{0,30}\b(kullanılır|alacaklandırılır|borçlandırılır|kaydedilir)\b/i },
        { label: '4. dönem geçici vergi yok / 3 dönem deniyor (eski)', re: /(dördüncü|4\.?) (çeyrek|dönem)[^.]{0,50}(verilmez|kaldırıl|yoktur)|(?:^|[\s,(])(üç|3) dönem geçici vergi/i }
      ],
      keys: [
        ['gecici ve kurumlar vergi', 12], ['gecici vergi', 8], ['provisional tax', 8], ['advance tax', 7], ['193$', 5], ['kur degerleme', 3], ['3 aylik vergi', 7],
        ['17 subat', 6], ['17 mayis', 6], ['17 agustos', 6], ['17 kasim', 6], ['ceyreklik vergi', 7]
      ]
    },
    {
      id: 'kurumlar_vergisi',
      title: 'Kurumlar Vergisi',
      strip: '691 (B) / 370 (A) · 371 (B) / 193 (A) [193>370 farkı: 136] · Beyanda 370/371+360 · %25 · 1-30 Nisan',
      mustCodes: ['691', '370', '371', '193', '360'],
      codes: '691 Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları, 370 Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları, 371 Dönem Kârının Peşin Ödenen Vergi ve Diğer Yükümlülükleri (-), 193 Peşin Ödenen Vergiler ve Fonlar, 360 Ödenecek Vergi ve Fonlar (iade fazlada 136)',
      steps: [
        'Ticari kâr + KKEG (950/951) - istisnalar - geçmiş yıl zararları (son 5 yıl, KVK md. 9) - indirimler = mali kâr.',
        'KVK md. 32 genel oran %25, finans kuruluşlarında %30; KVK md. 32/C uyarınca vergi, indirim ve istisnalar öncesi kazancın %10 yurt içi asgari kurumlar vergisinden az olamaz.',
        '31 Aralık\'ta 691 (B) / 370 (A) vergi karşılığı ve fiilen ödenen ilk 3 dönem geçici verginin 370\'i aşmayan kısmı 371 (B) / 193 (A) virmanlanır (193 > 370 fazlalığı 136\'ya alınır); 17 Şubat\'ta ödenen 4. dönem dahil 4 dönem geçici vergi Nisan\'da mahsup edilir.',
        'Nisan ayı sonuna kadar beyan ve tek seferde ödeme; kapatma kaydı 370 (B) / 371 (A) / 360 (A) farkı.'
      ],
      forbid: [
        { label: '193 > 370 fazlalığı 371\'e yazılır deniyor (TDHP hatası — 136 olmalı)', re: /(aşan|fazla)[^.]{0,40}\b371'?e (yazılır|aktarılır|virmanlanır)\b/i },
        { label: 'Kurumlar vergisi taksitle ödenir deniyor (yanlış — tek seferde)', re: /kurumlar vergisi[^.]{0,50}(?:^|[\s,(])(2|3|iki|üç) (eşit )?taksit/i }
      ],
      keys: [
        ['kurumlar vergisi', 8], ['kurumlar', 4], ['corporate tax', 8], ['corporate income tax', 8], ['mali kar', 6],
        ['ticari kar', 5], ['mali kar ticari kar', 8], ['kkeg', 6], ['kanunen kabul edilmeyen', 6], ['gecmis yil zarar', 7], ['zarar mahsub', 6],
        ['vergi karsilig', 6], ['tax provision', 6], ['asgari kurumlar', 8], ['691$', 6], ['370$', 6], ['371$', 6], ['371 193', 7], ['691 370', 7]
      ],
      // Not: yalnızca enflasyon sorulursa bloğun kalanı (KV adımları) dolgu olmasın diye tek başına gider
      notes: [
        { id: 'enflasyon', title: 'VUK Enflasyon Düzeltmesi',
          strip: 'VUK Geçici md. 37 (7571 s.K.): 2025-2026-2027 enflasyon düzeltmesi ertelendi (altın/gümüş hariç)',
          text: '7571 sayılı Kanunla eklenen VUK Geçici md. 37 uyarınca VUK enflasyon düzeltmesi 2025, 2026 ve 2027 hesap dönemlerinde (geçici vergi dönemleri dahil) ertelendi; münhasıran sürekli işlenmiş altın/gümüş alım-satımı ve imali yapanlar (VUK mük. 298/A-9) hariç mali tablolar enflasyona göre düzeltilmez. Düzeltme yapılan yıllarda farklar 698 Enflasyon Düzeltme Hesabı\'nda toplandı: 31.12.2023 bilançosunda 570 (olumlu) veya 580 (olumsuz) hesabına, 2024\'te 648 (olumlu) veya 658 (olumsuz) hesabına aktarıldı. TMS 29 ayrı kuraldır: TFRS tablolarında VUK ertelemesi uygulanmaz.',
          forbid: [
            { label: '2026\'da genel VUK enflasyon düzeltmesi uygulanır deniyor (VUK Geçici 37 hatası)', re: /enflasyon[^.]{0,60}(2026|bu yıl)[^.]{0,40}(uygulanır|uygulanacak|zorunludur)|(2026|bu yıl)[^.]{0,40}enflasyon[^.]{0,40}(uygulanır|uygulanacak|zorunludur)/i } // yalnız enflasyon cümlesinde (KV oranı cümlesi yanlış alarm vermesin)
          ],
          keys: [['enflasyon', 8], ['inflation', 7]] },
        { id: 'indirimli', title: 'İndirimli Kurumlar Vergisi (KVK 32/7-8)',
          // "Üretimde kurumlar vergisi kaç?", "2027'de kurumlar vergisi oranı ne olacak?": yalnız genel oranı (%25) söylemek eksik kalır
          when: (n) => (/ (kurumlar|corporate) /.test(n) && !/ uretim\w* (maliyet|gider|hesap)/.test(n) && ((/ (uretim|uretic|imalat|sanayi|fabrika|manufactur|zirai|tarimsal)/.test(n) && / (oran|puan|indirim|avantaj|kac|yuzde|degis|rate|reduc|incentive)/.test(n)) || (/ 2027 /.test(n) && / (oran|yuzde|degis|yeni|rate|chang)/.test(n))) ? 8 : 0),
          strip: 'KVK 32/7 ihracat 5 puan (%20) · 32/8 üretim: 2026 1 puan, 2027+ %12,5 (zirai dahil, 7582) · aynı kazançta birleşmez',
          text: 'KVK md. 32/7 uyarınca münhasıran ihracat kazancına oran 5 puan indirimli (%20) uygulanır. KVK md. 32/8: sanayi sicil belgeli ve fiilen üretim yapan kurumların münhasıran üretim kazancına 2026\'da 1 puan indirim, 7582 sayılı Kanunla (md. 8) 2027 ve sonrası kazançlarda %12,5 oran uygulanır; zirai üretim yapan kurumun zirai üretim kazancı da kapsama girer. Aynı kazanç için ihracat indirimiyle birleşmez. 7599 sayılı Kanunla (md. 11, RG 10.12.2026) 2027\'den kıymetli maden ve petrol rafinerileri, tütün mamulleri ve alkollü içki üreticileri kapsam dışıdır, genel oran uygulanır.',
          forbid: [
            { label: 'Üretim kazancında %12,5 yanlış uygulanıyor (yalnız 2027 ve sonrası; rafineri, tütün ve alkollü içki üreticisi hariç: 7582, 7599)', re: /2026[^.]{0,30}(üretim|imalat)[^.]{0,40}%\s?12,5|(üretim|imalat)[^.]{0,40}%\s?12,5[^.]{0,30}2026 (yılında|kazanç)|(?:rafineri|tütün mamul|alkollü içki)[^.]{0,60}%\s?12,5[^.]{0,25}(?:uygulanır|yararlanır|vergilendirilir)/i },
            { label: 'İhracat ve üretim indirimi aynı kazançta birlikte uygulanır deniyor (KVK 32/8 hatası)', re: /(ihracat|5 puan)[^.]{0,50}(üretim|imalat|12,5)[^.]{0,40}(birlikte|ayrıca|toplam(da)?) uygulan(ır|abilir)/i }
          ],
          keys: [['indirimli kurumlar', 9], ['ihracat kazanc', 8], ['uretim kazanc', 8], ['imalat kazanc', 8], ['reduced corporate', 8], ['32 8$', 7], ['32 7$', 7], ['7582 sayili', 8], ['7599 sayili', 8]] }
      ]
    },
    {
      id: 'gelir_vergisi',
      title: 'Gelir Vergisi (Şahıs İşletmesi)',
      strip: 'GVK 103 (%15-%40) · Yıl sonu 131/570 (B) / 193 (A) [691-370 yok] · Mart beyan, Mart+Temmuz 2 taksit',
      mustCodes: ['193'],
      codes: '193 Peşin Ödenen Vergiler ve Fonlar (yıl sonunda 131/570 işletme sahibi cari hesabıyla kapatılır; 691/370 ayrılmaz, gelir vergisi KKEG)',
      steps: [
        'Şahıs işletmesinde ticari kâr + KKEG - istisnalar - geçmiş yıl zararları (son 5 yıl) = matrah (GVK md. 85).',
        'GVK md. 103 artan oranlı tarife (%15-%40) uygulanır; şahıs işletmesinde 691/370 vergi karşılığı ayrılmaz.',
        'Yıl içinde ödenen 4 dönem geçici vergi (193) beyannamede mahsup edilir; defterde 131/570 (B) / 193 (A) ile kapatılır.',
        '1-31 Mart (Mart ayında beyan, Mart ve Temmuz aylarında 2 eşit taksitte ödeme — GVK md. 92, 117).'
      ],
      forbid: [
        { label: "Mart'ta 2 taksit deniyor (yanlış — Mart ve Temmuz)", re: /mart'?ta (2|iki) (eşit )?taksit/i },
        { label: 'Şahıs işletmesinde 691/370 karşılığı ayrılır deniyor (TDHP hatası)', re: /şahıs işletme[^.]{0,60}\b(691|370)\b[^.]{0,25}(ayrılır|kullanılır|kaydedilir)/i }
      ],
      keys: [
        ['gelir vergisi', 8], ['yillik beyan', 6], ['yillik gelir', 6], ['artan oranli', 7], ['tarife', 4],
        ['sahis isletme', 6], ['taksit', 4], ['income tax', 4], ['personal income', 7], ['individual income', 7]
      ]
    },
    {
      id: 'kapanis_aylik_3aylik_yillik',
      title: 'Aylık, 3 Aylık ve Yıllık Kapanış',
      wide: true,   // kapsamı geniş: 95 kelimeye kadar izin
      strip: '120→340 · 320→159 · 180/380/381 · 391/191 · 646/656 · 770→771→632 · 193/360 · 691/370+371 → 690/692 → 590/591',
      mustCodes: ['120', '340', '320', '159', '180|380|381', '646|656', '193', '360', '691', '370', '690|692', '590|591'],
      codes: '120→340, 320→159 ters bakiye; 180→7xx, 380→6xx, 7xx/381; 391/191; 646/656; 770/257; 710-720-730→711/721/731→151→152→620; 770→771→632; 193/360; 691/370; 371/193; 690→691→692→590 (zararda 591)',
      steps: [
        'Aylık: banka/kasa/POS/cari mutabakat, ters bakiye 120→340, 320→159, dönemsellik 180→7xx, 380→6xx, 7xx/381, KDV mahsubu 391/191 (son gün); MUHSGK 26\'sı, KDV-1 28\'i.',
        '3 aylık: TCMB alış kuru 646/656, amortisman 770/257, 7/A üretim 711/721/731→151→152→620, GYG yansıtma 770→771→632, Geçici Vergi 193 (B) / 360 (A).',
        'Yıl sonu: 400→303, 691 (B) / 370 (A) karşılık, geçici vergi mahsubu 371 (B) / 193 (A).',
        'Kâr/zarar kapatma: 6xx→690→691→692→590 (zararda 591 B / 692 A).'
      ],
      forbid: [
        { label: 'KDV mahsup kaydı 28\'ine bağlanıyor (mahsup ayın son günü; 28\'i beyan ve ödeme)', re: /mahs[uü][bp]\S*[^.;,]{0,50}\b28'?\s?[’']?(?:ine|inde|sine|i)/i },
        { label: 'Kârda 591 / zararda 590 ters kullanımı (TDHP hatası)', re: /net k[aâ]r[^.]{0,25}\b591\b|net zarar[^.]{0,25}\b590\b/i },
        { label: '"Muhtasar" deniyor (doğru ad: MUHSGK — Muhtasar ve Prim Hizmet Beyannamesi)', re: /muhtasar(?!\s+ve\s+prim)/i }
      ],
      keys: [
        ['kapanis', 7], ['ay sonu', 4], ['yil sonu', 3], ['donem sonu', 4], ['3 aylik', 4], ['uc aylik', 4], ['ceyrek', 3],
        ['virman', 5], ['ters bakiye', 7], ['donemsellik', 7], ['degerleme', 2],
        ['amortisman', 2], ['smm$', 5], ['satilan malin maliyeti', 5], ['uretim maliyet', 6], ['uretim virman', 7],
        ['yansitma', 6], ['tdhp', 5], ['hesap plani', 5], ['mizan', 3], ['yevmiye kaydi', 3], ['hangi hesap', 3],
        ['180$', 4], ['380$', 4], ['381$', 5], ['690$', 6], ['692$', 6], ['590$', 6], ['771$', 5],
        ['month end', 7], ['closing', 5], ['close$', 4], ['year end', 4], ['accrual', 5], ['depreciation', 3], ['chart of accounts', 5]
      ],
      // Yalnızca kur değerlemesi / 7/A üretim yansıtması sorulursa kapanışın geri kalanı dolgu olmasın diye tek başına gider
      notes: [
        { id: 'uretim_7a', title: '7/A Üretim Maliyeti Yansıtma',
          strip: '7/A: 710/720/730 → 151 (B) / 711·721·731 (A) → 152/151 → satış 620/152 · 770→771→632 yalnız GYG',
          mustCodes: ['710|720|730', '711|721|731', '151', '152', '620'],
          text: '7/A (TDHP): dönem içinde 710 Direkt İlk Madde ve Malzeme, 720 Direkt İşçilik ve 730 Genel Üretim Giderleri (B) kaydedilir; dönem sonunda 151 Yarı Mamuller–Üretim (B) / 711, 721, 731 Yansıtma Hesapları (A) ile maliyete aktarılır, yansıtma hesapları 710/720/730 ile karşılıklı kapatılır. Tamamlanan üretim 152 Mamuller (B) / 151 (A), satışta 620 Satılan Mamuller Maliyeti (B) / 152 (A). Normal üretim firesi mamul maliyetine dahil edilir; normal üstü fire ve zayi, zayi mal kaydına tabidir. 770→771→632 yalnızca genel yönetim giderlerinin yansıtmasıdır; üretim maliyeti bu hesaplarla yansıtılmaz.',
          forbid: [
            { label: 'Üretim maliyeti 771/632 ile yansıtılır deniyor (7/A hatası — 711/721/731→151→152→620)', re: /üretim (maliyet\w*|gider\w*)[^.]{0,25}\b(771|632)\b/i }
          ],
          keys: [['7 a$', 7], ['7a$', 7], ['uretim yansitma', 7], ['yansitma hesap', 6], ['711$', 6], ['721$', 6], ['731$', 6], ['yari mamul', 6],
            ['151$', 5], ['152$', 5], ['620$', 5], ['normal fire', 6], ['maliyet hesaplari', 6], ['uretim maliyet', 5], ['direkt ilk madde', 7], ['direkt iscilik', 7], ['genel uretim gider', 7]] },
        { id: 'kur', title: 'Kur Değerlemesi',
          strip: 'VUK 280: 100 Efektif alış, 102/120/320 Döviz alış · Lehe: 646 (A) · Aleyhe: 656 (B)',
          mustCodes: ['646', '656'],
          text: 'VUK md. 280 uyarınca efektif döviz kasası (100) TCMB efektif alış kuruyla, dövizli banka, cari ve çek/senetler (102/120/320) ise TCMB döviz alış kuruyla değerlenir; lehe fark ilgili hesapla karşılıklı 646 Kambiyo Kârları (A), aleyhe fark 656 Kambiyo Zararları (B) kaydedilir. Değerleme geçici vergi dönem sonlarında ve yıl sonunda zorunludur, aylık yapılması yaygındır.',
          forbid: [
            { label: 'Kur değerlemesinde döviz satış kuru kullanılır deniyor (VUK 280 hatası)', re: /döviz satış kuru(yla| ile) değerlenir/i }
          ],
          keys: [['kur degerleme', 8], ['kur farki', 7], ['dovizli', 5], ['fx revaluation', 8], ['exchange rate difference', 7], ['646$', 5], ['656$', 5]] }
      ]
    },
    {
      id: 'yillara_sari_insaat',
      title: 'Yıllara Sari İnşaat ve Onarım (GVK 42–44)',
      strip: '170-177 maliyet · 120 (B) / 350-357 + 391 (A) · stopaj 295 (B) / 120 (A) · bitişte 622/170 ve 350/600 · 295→193→371',
      mustCodes: ['170', '350', '295', '193', '371', '622', '600'],
      codes: '170-177 Yıllara Yaygın İnşaat ve Onarım Maliyetleri, 350-357 Hakediş Bedelleri (178/358 enflasyon düzeltme), 295 Peşin Ödenen Vergi ve Fonlar, 193, 371, 622 Satılan Hizmet Maliyeti, 600 Yurt İçi Satışlar',
      steps: [
        'GVK md. 42–44: birden fazla takvim yılına yayılan inşaat/onarımda kâr işin bittiği (geçici kabul) yılda vergilendirilir; maliyetler 170-177 (B), hakediş faturası 120 (B) / 350-357 + 391 (A).',
        'Hakedişten %5 stopaj kesilir (raylı sistem, gemi ve 1.6.2026\'dan itibaren nükleer santral işlerinde %1); iş süresince 295 (B) / 120 (A) izlenir.',
        'İşin bittiği yılda 622 (B) / 170 (A) ve 350 (B) / 600 (A) ile hasılat ve maliyet aynı yılda sonuca alınır.',
        'Geçici kabul yılında 193 (B) / 295 (A) aktarılır ve yıl sonu kurumlar vergisinden 371 (B) / 193 (A) mahsup edilir.'
      ],
      forbid: [
        { label: 'Yıllara sari işte kâr her yıl hakedişe göre vergilendirilir deniyor (GVK 42 hatası — işin bittiği yıl)', re: /hakediş\w*[^.]{0,40}her yıl[^.]{0,30}(vergilendiril|beyan edil|gelir yazıl)/i },
        { label: 'Yıllara sari hakediş stopajı %3 deniyor (eski oran — genel %5)', re: /(hakediş|yıllara (sari|yaygın))[^.]{0,60}%\s?3\b(?![\d,.])(?![^.]{0,40}%\s?5\b)/i }
      ],
      keys: [
        ['yillara sari', 8], ['yillara yaygin', 8], ['hakedis', 7], ['gecici kabul', 7], ['kesin kabul', 6], ['taahhut', 5], ['santiye', 6],
        ['insaat', 4], ['170$', 6], ['350$', 6], ['295$', 6], ['622$', 4], ['construction contract', 8], ['progress billing', 7]
      ]
    },
    {
      id: 'edefter_etds',
      title: 'e-Defter ve ETDS',
      strip: 'GİB\'e 3 dosya (Yevmiye XML + 2 Berat) · Berat: 10\'u (GV) / 14\'ü (KV) · 2026+ ve TTK 333 ETDS',
      codesLabel: 'ZORUNLU DOSYALAR',
      codes: 'Yevmiye Defteri XML + Yevmiye Beratı + Kebir Beratı (GİB\'e birlikte yüklenir)',
      steps: [
        'Tüm bilanço mükelleflerinde Yevmiye/Kebir e-Defter zorunlu (noter tasdiki yok), Envanter ihtiyari; işletme esasındakiler Defter-Beyan Sistemi kullanır.',
        'GİB\'e yalnızca bu 3 dosya yüklenir; Kebir XML yüklenmez, 10 yıl saklanır; ayrı ikincil kopya kaldırıldı.',
        'Berat: aylık tercihte ilgili ayı izleyen 4. ayın 10\'u (GV) / 14\'ü (KV) (ör. Ocak → Mayıs); 3 aylık tercihte geçici vergi beyan ayını izleyen ayın 10/14\'ü (Ocak-Mart → Haziran, Nisan-Haziran → Eylül, Temmuz-Eylül → Aralık); Ekim-Aralık ve yıl sonu 10 Nisan / 14 Mayıs; son gün tatilse ilk iş günü.',
        '1 Ocak 2026 sonrası kurulan şirketler ile kuruluşu Ticaret Bakanlığı iznine tabi mevcut şirketlerde (holding, banka, sigorta vb.; TTK md. 333) Pay Defteri ile Genel Kurul Toplantı ve Müzakere Defteri ETDS üzerinden elektronik tutulur (diğer mevcut şirketlerde ve Yönetim Kurulu Karar Defterinde ihtiyari).'
      ],
      forbid: [
        { label: "Kebir XML GİB'e yüklenir deniyor (yanlış — yalnız berat yüklenir)", re: /kebir xml[^.]{0,35}(gib'?e |sisteme )?(yüklenir|gönderilir)/i },
        { label: 'İkincil kopya hâlâ zorunlu sanılıyor (kaldırıldı)', re: /ikincil kopya(sı|ları)?[^.]{0,30}(oluşturul(ur|malı)|yüklenir|saklanır|zorunlu)/i },
        { label: 'Yanlış defter adı (Genel Kurul Karar Defteri)', re: /genel kurul karar defter/i }
      ],
      keys: [
        ['e defter', 8], ['edefter', 8], ['berat', 7], ['defter', 4], ['yevmiye defteri', 6], ['kebir', 6], ['buyuk defter', 6],
        ['envanter defteri', 6], ['noter', 3], ['tasdik', 5], ['etds', 8], ['pay defteri', 8], ['genel kurul', 5],
        ['defter beyan', 7], ['ikincil kopya', 7], ['xml$', 3], ['e ledger', 8], ['electronic ledger', 8]
      ]
    },
    {
      id: 'aylik_4_hafta',
      title: '4 Haftalık Aylık İş Planı',
      strip: '1.Hf e-belge · 2.Hf 100/102/120/320/300-400 + 646/656 · 3.Hf 335/360/361 · 4.Hf 25 KDV-2, 26 MUHSGK, 28 KDV-1 (191/391)',
      mustCodes: ['102|100', '120|320', '300|400', '646|656', '335|361', '360', '191|391'],
      codes: '102/100 banka-kasa, 300-400 krediler, 120/320 cariler, 646/656 kur farkı, 335-360-361 bordro, 391/191 KDV',
      steps: [
        '1. Hafta (1-7): e-Fatura/e-Arşiv/e-İrsaliye/e-SMM tam aktarımı, Z raporu/fiş/gümrük belgeleri, 8 günlük KEP itiraz/reddiyat kontrolü.',
        '2. Hafta (8-15): banka/kasa (102/100), POS, kredi (300-400) ve cari (120/320) mutabakat, stok/fire/demirbaş kontrolü, kur değerlemesi (646/656).',
        '3. Hafta (16-22): bordro tahakkuku (335/360/361) ve teşvikler, KDV-2 hazırlığı, geçici mizan kontrolü.',
        '4. Hafta (23-son gün): 25\'i KDV-2, 26\'sı MUHSGK/Damga, 28\'i KDV-1 beyanı (önceki ay), son gün 391/191 mahsubu, ay sonu SGK ödemesi ve süresi içinde e-Defter berat yüklemesi.'
      ],
      keys: [
        ['4 haftalik', 9], ['dort haftalik', 9], ['haftalik', 5], ['hafta hafta', 7], ['is plani', 7], ['aylik plan', 7],
        ['aylik is', 6], ['aylik rutin', 7], ['aylik takvim', 7], ['aylik surec', 6], ['beyanname takvimi', 7], ['vergi takvimi', 7],
        ['gib takvim', 6], ['is akisi', 5], ['ay boyunca', 5], ['bir ayini', 5], ['hangi gun', 4],
        ['monthly routine', 7], ['monthly plan', 7], ['monthly workflow', 7], ['week by week', 7], ['tax calendar', 7]
      ]
    },
    {
      id: 'mutabakat_babs',
      title: 'Mutabakat ve BA-BS',
      strip: '565 VUK Tebliği: BA-BS kaldırıldı · Cari 120/320 + Banka 102 sürer · Ters: 120(B)/340(A), 159(B)/320(A)',
      mustCodes: ['120', '320', '102', '340', '159'],
      codes: '120 Alıcılar, 320 Satıcılar, 102 Bankalar; ters bakiye 120→340, 320→159',
      steps: [
        '565 Sıra No.lu VUK Genel Tebliği ile BA-BS formları Eylül 2024 döneminden itibaren tamamen kaldırıldı.',
        'İç denetim ve mizan doğruluğu için cari (120/320) mutabakat mektupları ve banka (102) ekstre mutabakatı düzenli sürdürülür.',
        'Ters bakiye virmanları: alacak bakiyesi veren müşteri 120→340 (120 B / 340 A), borç bakiyesi veren satıcı 320→159 (159 B / 320 A); dönem başında ters kayıtla kapatılır.',
        'Farklar fatura, kur farkı ve ödeme eşleştirmesiyle kapatılıp denetim izi için dosyalanır.'
      ],
      forbid: [
        { label: 'BA-BS hâlâ veriliyor veya 5.000 TL sınırı var deniyor (565 VUK Tebliği hatası)', re: /(ba-?bs|form ba|form bs)[^.]{0,60}\b(verilir|bildirilir|beyan edilir|gönderilir)\b|5\.?000\s*tl(?!(?:[^.\n]|\.(?=\d|lu)){0,90}(?:kaldırıl|yürürlükten|verilmiyor|sona er))/i }
      ],
      keys: [
        ['ba bs', 9], ['babs', 9], ['form ba', 9], ['form bs', 9], ['mutabakat', 6], ['cari mutabakat', 8], ['banka mutabakat', 7],
        ['mutabakat mektub', 8], ['ekstre', 4], ['120 alacak bakiye', 7], ['320 borc bakiye', 7], ['alacak bakiyesi ver', 6], ['borc bakiyesi ver', 6],
        ['reconciliation', 7]
      ]
    },
    {
      id: 'uclu_eslestirme',
      title: 'Satın Alma Kontrolü: Sipariş-İrsaliye-Fatura (3\'lü Eşleştirme)',
      strip: '3\'lü eşleştirme · fark varsa ödeme blokajı · yurt içi fiyat farkı/iade faturası 320/153 · ithalatta alacak/borç dekontu',
      mustCodes: ['153', '320', '191'],
      codes: '153 Ticari Mallar, 320 Satıcılar, 191 İndirilecek KDV; ithalatta 159',
      steps: [
        'Sipariş (fiyat, miktar), depo giriş irsaliyesi (teslim alınan miktar) ve fatura birebir eşleştirilir; tolerans dışı farkta fatura onaylanmaz, ödeme blokajı konur.',
        'Fark satın alma (sipariş fiyatı, iskonto) ve depo (teslim tutanağı) ile teyit edilir; eksik, hasarlı veya fazla mal tutanakla belgelenir, 153 yalnız teslim alınan miktarla kaydedilir.',
        'Yurt içinde lehimize fiyat farkında fiyat farkı faturası, iade edilen mal için iade faturası düzenlenip 320 (B) / 153 (A) ile borç ve stok düşülür, KDV düzeltilir; aleyhimize farkta satıcının ek faturası 153 + 191 (B) / 320 (A).',
        'İthalatta fark satıcının alacak dekontu (lehimize) veya borç dekontu (aleyhimize) ve tutanakla belgelenip 320 ve 159 ithalat dosyası düzeltilir; kıymet veya miktar değişiyorsa gümrük müşaviriyle gümrük beyannamesi düzeltilir.'
      ],
      forbid: [
        { label: 'Farklı fatura önce ödenip sonra düzeltilir deniyor (esas: ödeme blokajı)', re: /fark[^.]{0,60}(önce|hemen) öde(nir|rim|riz|yip)/i }
      ],
      keys: [
        ['siparis irsaliye', 9], ['irsaliye fatura', 8], ['irsaliye ve fatura', 8], ['irsaliye', 3], ['uclu eslestirme', 9], ['3 lu eslestirme', 9],
        ['uc lu eslestirme', 9], ['uc yonlu eslestirme', 9], ['three way match', 9], ['3 way match', 9], ['miktar farki', 7], ['fiyat farki', 3],
        ['muhasebe kontrol', 5], ['fatura kontrol', 6], ['odeme blokaj', 8], ['credit note', 7], ['debit note', 7], ['purchase order', 6], ['goods receipt', 6]
      ]
    },
    {
      id: 'dis_ticaret',
      title: 'Dış Ticaret ve KDV İadesi',
      strip: 'İhracat: 120(B)/601(A) GÇB intaç · %35 İBKB · İthalat: 159→153 + 191 · İhraç kayıtlı: 192/392 · İade: 136',
      codes: '',
      steps: [],
      // Konu parçaları: yalnızca sorulan parça eklenir; genel soruda hepsi
      defaultParts: 'all',
      parts: [
        { group: 'all', id: 'ithalat',
          strip: 'İthalat: maliyet/avans 159 (B) / 102-320 (A) → mal girişi 153 (B) / 159 (A) · Gümrük KDV: 191 (B) / 102 (A)',
          mustCodes: ['159', '153', '191', '102|320'],
          text: 'İthalat: mal bedeli ve ithalat masrafları 159 Verilen Sipariş Avansları (B) / 102 veya 320 (A) hesabında toplanır, gümrükte ödenen KDV 191 İndirilecek KDV (B) / 102 (A)\'ya alınır; mal millileşip depoya girince 153 Ticari Mallar (B) / 159 (A) devredilir.',
          keys: [['ithalat', 7], ['import', 7], ['159$', 5]] },
        { group: 'all', id: 'ihracat',
          strip: 'KDVK 11/1-a İhracat: GÇB intaç tarihinde 120 (B) / 601 (A) · 180 gün bedel + %35 İBKB satışı',
          mustCodes: ['120', '601'],
          text: 'Mal ihracatı (KDVK md. 11/1-a): KDV\'siz tam istisna faturası kesilir, hasılat fiili ihracat (GÇB kapanış/intaç) tarihindeki kurdan 120 (B) / 601 Yurt Dışı Satışlar (A) kaydedilir; bedel 180 gün içinde yurda getirilir, İBKB ile %35 zorunlu döviz satışı yapılır (31.01.2027\'ye kadar).',
          forbid: [
            { label: 'İhracat hasılatı GÇB kapanmadan fatura tarihinde yazılır deniyor (hatalı)', re: /gçb kapanmadan[^.]{0,30}(hasılat|601)[^.]{0,20}(yazılır|kaydedilir)/i }
          ],
          keys: [['ihracat', 7], ['export', 7], ['ibkb', 8], ['doviz bozdur', 6], ['doviz satis', 6], ['zorunlu satis', 6], ['180 gun', 5], ['601$', 5]] },
        { group: 'all', id: 'ihrac_kayitli',
          strip: 'KDVK 11/1-c: 120+192 (B) / 600+391 (A) → tecil 360 (B)/392 (A) → izleyen aybaşından 3 ay, GÇB: 392 (B)/192 (A)',
          mustCodes: ['120', '192', '391', '360', '392'],
          text: 'İhraç kayıtlı satış (KDVK md. 11/1-c): satışta 120 + 192 Tecil Edilebilir KDV (B) / 600 + 391 (A), beyanda tecil 360 (B) / 392 (A). İhracat, teslim tarihini takip eden ay başından itibaren 3 ay içinde GÇB ile gerçekleşince 392 (B) / 192 (A) ile terkin edilir; süre gün değil takvim ayı sayılır (24 Mayıs teslimi için son gün 31 Ağustos). Mücbir sebepte, süre dolduktan sonraki 15 gün içinde başvurulursa 3 aya kadar ek süre verilebilir.',
          forbid: [
            { label: 'İhraç kayıtlı satışta KDV\'siz fatura ya da 90 gün süresi deniyor (KDV hesaplanıp tecil edilir; süre teslimi izleyen ay başından 3 aydır)', re: /ihraç kayıtlı[^.]{0,45}kdv'?siz fatura|ihraç kayıtlı[^.]{0,90}\b(?:90|doksan) gün\b(?!\s*(?:değil|sayılmaz))/i }
          ],
          keys: [['ihrac kayitli', 9], ['terkin', 7], ['90 gun', 4]] },
        { group: 'all', id: 'kdv_iade',
          strip: 'KDV İadesi (KDVK 32): 136 KDV İade Alacağı (B) / 190 (A) · 191 + yüklenilen KDV + GÇB listeleri',
          mustCodes: ['191', '136', '190'],
          text: 'KDV iadesi (KDVK md. 32): indirilecek KDV (191), yüklenilen KDV, satış faturaları ve GÇB listeleri hazırlanır; iade talebi 136 Diğer Çeşitli Alacaklar (B) / 190 Devreden KDV (A) ile ayrılır, vergi/SGK mahsubunda 360/361 veya nakitte 102 (B) / 136 (A) kapatılır.',
          keys: [['kdv iade', 8], ['iade', 3], ['gcb', 7], ['yuklenilen kdv', 6], ['vat refund', 8]] }
      ],
      keys: [
        ['gumruk', 5], ['dis ticaret', 8], ['customs', 6]
      ]
    },
    {
      id: 'ithalat_detay',
      title: 'İthalat Muhasebesi (Maliyet, Gümrük KDV Matrahı, KKDF, Hizmet İthalatı, DİR)',
      strip: 'İthalat dosyası 159 (mal+navlun+sigorta+GV+KKDF+masraf) → 153 · Gümrük KDV 191 · Hizmet ithalatı KDV-2: 191/360',
      codes: '',
      steps: [],
      // Genel ithalat sorusunda maliyet + KDV matrahı/KKDF; diğer parçalar yalnızca sorulunca
      defaultParts: 'temel',
      parts: [
        { group: 'temel', id: 'maliyet',
          strip: 'İthalat dosyası: mal, navlun, sigorta, GV/İGV, KKDF, gümrük müşaviri, ardiye 159 (B) → depoya girişte 153 (B) / 159 (A)',
          mustCodes: ['159', '153', '191'],
          text: 'Her sevkiyat için 159 altında ithalat dosyası açılır: mal bedeli, navlun, sigorta, gümrük vergisi ve ilave gümrük vergisi, vadeli ithalatta KKDF, gümrük müşaviri, ardiye ve banka masrafları 159 (B) / 102-320 (A) ile toplanır; mal depoya girince toplam maliyetle 153 (B) / 159 (A) kapatılır. Gümrükte ödenen KDV maliyete girmez, 191 İndirilecek KDV (B) / 102 (A) ile indirilir.',
          forbid: [
            { label: 'İthalatta gümrükte ödenen KDV maliyete eklenir deniyor (yanlış — 191 ile indirilir)', re: /(ithalat|gümrük)\w*[^.]{0,25}kdv'?(si|yi)?[^.]{0,25}maliyete (eklenir|dahil edilir)/i }
          ],
          keys: [['ithalat maliyet', 8], ['ithalatta maliyet', 8], ['ithalatta navlun', 7], ['ithal maliyet', 8], ['ithalat dosya', 8], ['ithal edilen mal', 6], ['gumruk vergisi', 7], ['ilave gumruk', 7], ['ardiye', 6], ['gumruk musavir', 6], ['navlun', 3], ['import cost', 8], ['landed cost', 8], ['customs duty', 8], ['import duties', 8]] },
        { group: 'temel', id: 'matrah_kkdf',
          strip: 'KDVK 21: CIF + vergi/harç/fon (KKDF) + beyannameye kadar gider/kur farkı · KKDF %6: kabul kredili, vadeli akreditif, mal muk.',
          mustCodes: [],
          text: 'KDVK md. 21: ithalatta KDV matrahı gümrük vergisi matrahı (CIF değer) ile ithalatta ödenen vergi, resim, harç ve fonların (KKDF dahil) ve gümrük beyannamesine kadar yapılan diğer gider ve kur farklarının toplamıdır; sonraki kur farkları matraha girmez. KKDF (%6) kabul kredili, vadeli akreditif ve mal mukabili ithalatta alınır; bedeli beyanname tescilinden önce ödenen peşin, akreditifli ve vesaik mukabili ithalatta alınmaz.',
          forbid: [
            { label: 'Peşin veya vesaik mukabili ithalatta KKDF alınır deniyor (yanlış — vadeli ithalatta alınır)', re: /(peşin|vesaik mukabili)[^.]{0,40}kkdf[^.]{0,20}(alınır|kesilir|ödenir)/i }
          ],
          keys: [['kkdf', 8], ['ithalat kdv matrah', 9], ['ithalatta kdv', 7], ['kdvk 21', 8], ['cif$', 4], ['vadeli ithalat', 7], ['kaynak kullanimini destekleme', 8]] },
        { group: 'detay', id: 'odeme_sekli',
          strip: 'Peşin: 159/102 · Akreditif teminat+komisyon 159, açılanı nazım · Mal mukabili 320 · Kur farkı stoka girişe kadar maliyete',
          mustCodes: ['159', '320'],
          text: 'Ödeme şekilleri: peşin ödemede bedel 159 (B) / 102 (A) ile avans olarak izlenir; akreditifte bankaya yatırılan teminat ve komisyonlar ithalat dosyasında (159) toplanır, açılan akreditif nazım hesapta izlenir; mal mukabili ve vadeli ithalatta borç 320 Satıcılar\'da izlenir. Kur farkı 238 Sıra No.lu VUK Genel Tebliğine göre: stoka girişe kadar maliyete zorunlu, sonrası 646/656 (stokta kalana isabet eden kısım ihtiyari maliyete).',
          keys: [['akreditif', 8], ['letter of credit', 8], ['vesaik mukabili', 7], ['mal mukabili', 7], ['kabul kredili', 6], ['cash against documents', 8], ['odeme sekil', 6]] },
        { group: 'detay', id: 'kur_stok',
          strip: '238 S.No. VUK GT: stoka girişe kadar kur farkı maliyete zorunlu · sonrası 646/656, stokta kalana ihtiyari · TMS 2: 646/656',
          mustCodes: ['646', '656', '320'],
          text: 'Emtiada kur farkı (238 Sıra No.lu VUK Genel Tebliği, VUK md. 262): stoka girene kadar oluşan kur farkı maliyete eklenmek zorundadır. Stoka girişten sonra ödemede oluşan fark 646 Kambiyo Kârları / 656 Kambiyo Zararları\'na yazılır; dönem sonu stokta kalan emtiaya isabet eden kısmı VUK\'ta ihtiyari olarak maliyete eklenebilir, TMS 2/TMS 21\'de her zaman 646/656\'dır. Fark, 320\'deki borcun kayıtlı kuru (ithalat kaydı veya son değerleme kuru) ile ödeme günü kuru arasındadır.',
          forbid: [
            { label: 'VUK\'ta stok girişinden sonraki kur farkı maliyete eklenemez deniyor (238 S.No. VUK GT: stokta kalana isabet eden kısım ihtiyari eklenebilir)', re: /(vuk|238)[^.]{0,80}(stok\w*\s+giri\w*|stoka gir\w*|stoklara gir\w*)[^.]{0,40}sonra\w*[^.]{0,60}maliyete (eklenmez|eklenemez|ilave edilmez|dahil edilmez)/i },
            { label: 'Kur farkı ödeme kuru ile fatura tarihi arasında hesaplanır deniyor (esas: borcun kayıtlı/son değerleme kuru ile ödeme kuru)', re: /(ödeme|tahsil)\w*[^.]{0,30}kur\w*[^.]{0,20}(ile|ve) fatura tarih\w*[^.]{0,30}arasında|fatura tarih\w*[^.]{0,25}(ile|ve)[^.]{0,25}ödeme\w*[^.]{0,30}arasında/i }
          ],
          keys: [['stoka girdikten sonra', 8], ['stok girisinden sonra', 8], ['stoka giristen sonra', 8], ['stoklara girdikten sonra', 8], ['stoka girene kadar', 8],
            ['yabanci tedarikci', 5], ['ithalat kur fark', 8], ['238 sira', 8], ['238 seri', 8], ['vuk 238', 8], ['stok kur fark', 8]] },
        { group: 'detay', id: 'hizmet_ithalati',
          strip: 'Hizmet ithalatı (KDVK 9): sorumlu sıfatıyla 191 (B) / 360 (A) · KDV-2 ile 25\'i · ödenince KDV-1\'de indirim · KVK 30 stopajı',
          mustCodes: ['191', '360'],
          text: 'Hizmet ithalatı (KDVK md. 9): yurt dışından alınan hizmette KDV sorumlu sıfatıyla 191 (B) / 360 (A) ile hesaplanır, KDV-2 ile izleyen ayın 25\'inde beyan edilip ödenir, ödendikten sonra aynı dönemin KDV-1\'inde indirilir. Dar mükellef kuruma yapılan serbest meslek ve gayrimaddi hak (lisans, marka) ödemelerinde KVK md. 30 stopajı da kesilir; çifte vergilendirmeyi önleme anlaşması oranı saklıdır.',
          keys: [['hizmet ithalat', 9], ['yurt disindan alinan', 7], ['yurtdisindan alinan', 7], ['yurt disindan hizmet', 8], ['yurtdisindan hizmet', 8], ['royalty', 6], ['lisans bedeli', 5], ['service import', 8], ['kvk 30', 6]] },
        { group: 'detay', id: 'dir',
          strip: 'DİİB: şartlı muafiyetle GV+KDV teminatla ödenmez · teminat nazımda · yurt içi alım 11/1-c tecil-terkin (DİİB süresi)',
          mustCodes: [],
          text: 'Dahilde İşleme Rejimi (DİİB): ihraç edilecek ürünün girdisi şartlı muafiyet sistemiyle gümrük vergisi ve KDV ödenmeden, vergiler teminata bağlanarak ithal edilir; teminat mektupları nazım hesaplarda izlenir ve ihracat taahhüdü süresinde kapatılınca çözülür, kapatılmazsa teminattaki vergiler tahsil edilir. DİİB kapsamındaki yurt içi alımlar KDVK md. 11/1-c tecil-terkinle yapılır; ihracat süresi olarak DİİB süresi esas alınır.',
          keys: [['dahilde isleme', 9], ['diib', 9], ['sartli muafiyet', 8], ['inward processing', 8]] }
      ],
      keys: [['ithalat', 3], ['import', 3], ['ithalat muhasebe', 8], ['import accounting', 8]]
    },
    {
      id: 'ihracat_detay',
      title: 'İhracat Muhasebesi (Teslim Şekli, Avans ve Kur, Ödeme, Belgeler, Hizmet İhracatı)',
      strip: 'İhracat 120/601 fiili ihracat (GÇB) · Avans 340 (TFRS Yorum 22) · Navlun/sigorta 760 · Kur farkı 646/656 · e-Fatura ihracat',
      codes: '',
      steps: [],
      // Genel ihracat sorusunda teslim şekli + avans/kur; diğer parçalar yalnızca sorulunca
      defaultParts: 'temel',
      parts: [
        { group: 'temel', id: 'teslim',
          strip: 'EXW/FCA/FOB navlun alıcıda · CFR/CIF/DAP/DDP satıcıda (760) · TFRS 15 kontrol devri · VUK/KDV: fiili ihracat (GÇB)',
          mustCodes: ['760'],
          text: 'Teslim şekli giderleri ve hasılat zamanını belirler: EXW, FCA ve FOB\'da ana navlun alıcıda; CFR, CIF, DAP ve DDP\'de satıcıdadır ve 760 Pazarlama Satış ve Dağıtım Giderleri\'ne yazılır. TFRS 15\'te hasılat kontrolün devrinde (FOB/CIF yüklemede, DAP/DDP varışta teslimde) alınır; VUK ve KDV istisnasında esas fiili ihracat (GÇB kapanış) tarihidir, aradaki dönem farkı TFRS düzeltmesiyle giderilir.',
          keys: [['incoterms', 9], ['teslim sekli', 8], ['teslim sekil', 8], ['fob$', 7], ['exw$', 7], ['ddp$', 7], ['dap$', 6], ['cfr$', 6], ['fca$', 6], ['cif$', 5], ['navlun', 3], ['delivery terms', 8], ['navlun gider', 7], ['navlun kime', 7]] },
        { group: 'temel', id: 'avans_kur',
          strip: 'Döviz avans 102 (B) / 340 (A) · TFRS: avans değerlenmez (TFRS Yorum 22) · 120 alacak VUK 280 değerleme · tahsilde 646/656',
          mustCodes: ['340', '120', '646', '656'],
          text: 'İhracattan önce alınan döviz avans 102 (B) / 340 Alınan Sipariş Avansları (A) ile kaydedilir, ihracatta 340 kapatılır. TFRS\'de avans parasal olmayan kalemdir (TFRS Yorum 22): değerlenmez, hasılatın avansla karşılanan kısmı avans tarihindeki kurla ölçülür. 120 döviz alacağı dönem sonlarında TCMB döviz alış kuruyla değerlenir (VUK md. 280); tahsildeki kur farkı 646 Kambiyo Kârları (A) veya 656 Kambiyo Zararları (B)\'na yazılır.',
          keys: [['ihracat avans', 9], ['siparis avans', 6], ['alinan avans', 6], ['doviz avans', 7], ['ifric 22', 9], ['ihracat kur fark', 8], ['ihracat alacag', 6], ['340$', 5]] },
        { group: 'detay', id: 'odeme',
          strip: 'Peşin: avans 340 · Mal/vesaik mukabili: alacak 120 · Akreditif: vesaik ibrazıyla tahsil · banka masrafı 760 · 180 gün',
          mustCodes: ['340', '120'],
          text: 'Ödeme şekilleri: peşin ödemede bedel avans (340) olarak izlenir; mal mukabili ve vesaik mukabilinde alacak 120\'de izlenir, vesaik mukabilinde belgeler bedel ödenmeden alıcıya verilmez. Akreditifte şartlara uygun vesaik bankaya ibraz edilince tahsil banka güvencesine girer; banka masrafları 760\'a yazılır. Bedel fiili ihracattan itibaren 180 gün içinde yurda getirilir.',
          keys: [['akreditif', 8], ['letter of credit', 8], ['vesaik mukabili', 7], ['mal mukabili', 7], ['cash against documents', 8], ['odeme sekil', 6]] },
        { group: 'detay', id: 'belge',
          strip: 'e-Fatura ihracat senaryosu (GÇB eşleşmeli) · Mikro ihracat ETGB · İhracat kağıtları DVK ek 2 damga istisnası · Taşıma KDVK 14',
          mustCodes: [],
          text: 'Belgeler: e-Fatura mükellefi mal ihracatında faturayı e-Fatura ihracat senaryosuyla, GÇB ile eşleşecek şekilde düzenler; mikro ihracatta istisna ETGB ile tevsik edilir. İhracat ve ihracata ilişkin işlemlerle ilgili kağıtlar (gümrük beyannameleri dahil) Damga Vergisi Kanunu ek md. 2 ile damga vergisinden istisnadır; yurt dışına yapılan taşımacılık KDVK md. 14 ile KDV\'den istisnadır.',
          keys: [['ihracat fatura', 8], ['e fatura ihracat', 9], ['ihracat e fatura', 9], ['etgb', 9], ['mikro ihracat', 9], ['ihracat damga', 9], ['ihracatta damga', 9], ['ihracat islemlerinde damga', 9], ['doviz kazandirici', 7]] },
        // Dayanak: CK 11257 (RG 30.04.2026/33239) KVK 10/1-ğ %100 · 7582 s.K. md. 7 (RG 04.06.2026/33270) KVK 10/1-i %95; ikisi de 1.1.2026'dan
        { group: 'detay', id: 'hizmet_ihracati',
          strip: 'KDVK 11/1-a + 12/2 (yurt dışında yararlanma) · 601 · KVK 10/1-ğ: %100 indirim (11257 s. CK, RG 30.04.2026) · Transfer şart',
          mustCodes: ['601'],
          text: 'Hizmet ihracatı (KDVK md. 11/1-a, 12/2): yurt dışındaki müşteri için yapılır ve yurt dışında yararlanılırsa KDV\'siz istisna faturasıyla 601\'e yazılır. Yazılım, mühendislik, tasarım, çağrı merkezi gibi hizmetlerde kazancın %100\'ü KVK md. 10/1-ğ ile indirilir (11257 sayılı CK, RG 30.04.2026; 1.1.2026\'dan başlayan dönemler, 2025\'te %80). Şart: kazancın tamamı beyanname verme süresine kadar Türkiye\'ye transfer edilir.',
          keys: [['hizmet ihracat', 9], ['hizmet ihrac', 9], ['service export', 8], ['10 1 g', 7], ['yazilim ihrac', 10], ['yazilim hizmeti ihrac', 11], ['yurt disina yazilim', 10], ['yurt disina hizmet', 10], ['software export', 9]] },
        { group: 'detay', id: 'hizmet_transit',
          strip: 'Transit ticaret: KDV\'nin konusu dışı · 601/621 · KVK 10/1-i: kazancın %95\'i indirim (7582 md. 7, RG 4.6.2026) · Transfer şart',
          mustCodes: ['601'],
          text: 'Transit ticaret: mal Türkiye\'ye girmeden alınıp satılır, KDV\'nin konusuna girmez; satış 601 Yurt Dışı Satışlar\'a, maliyet 621\'e yazılır. Kazancın %95\'i KVK md. 10/1-i ile beyannamede indirilir (7582 sayılı Kanun md. 7, RG 04.06.2026; 1.1.2026\'dan başlayan dönemler), İstanbul Finans Merkezi katılımcısında %100\'dür. Şart: mal alım ve satımı yurt dışında olur, kazanç beyanname verme süresine kadar Türkiye\'ye transfer edilir.',
          keys: [['transit ticaret', 9], ['transit trade', 8], ['10 1 i$', 7]] }
      ],
      keys: [['ihracat', 3], ['export', 3], ['ihracat muhasebe', 8], ['export accounting', 8]]
    },
    {
      id: 'diger_hesap_vergiler',
      title: 'Diğer Hesaplar ve Vergiler',
      strip: 'Damga/Konaklama (%1): 26\'sı · GEKAP/Turizm/DHV: izleyen ay sonu · MTV: Oca-Tem · Emlak: May-Kas',
      codes: '',
      steps: [],
      defaultParts: 'vergi',
      // Karma blok: yalnızca soruyla eşleşen alt maddeler eklenir (Turizm Payı vb. dolgu girmez)
      parts: [
        { group: 'hesap', id: 'supheli',
          // "Küçük alacak" ad olarak geçince açılır; "küçük bir maaş alacaksınız", "alacağınız kararlar" gibi eylemlerde ve ücret/işveren/arkadaş bağlamında açılmaz
          when: (n) => {
            if (/ (isveren|isyeri|maas|ucret|prim|kidem|tazminat|arkadas|aile|kardes|komsu|sorumluluk|gorev|rol)\w* /.test(n)) return 0;
            if (/ kucuk (tutarli |meblagli |miktarli )?alacak(lar)?(i|in|a|ta|tan|da|dan|la|lari|larin|lara|larda|lardan|larla)? (?!verecek|mi[a-z]*niz |misin |miyi[mz] )/.test(n) || / small (trade )?receivables? /.test(n)) return 8;
            return / (kucuk (tutarli )?alacag(a|i|in|ini|inin|ina|imizi)|alacak\w* kucuk\w*) /.test(n) && / (dava|icra|karsilik|protesto|vuk|323)\w* /.test(n) ? 8 : 0;
          },
          strip: 'VUK 323: 120→128 (B) · 654 (B) / 129 (A) [dava/icra ya da küçük alacak] · Tahsil: 102/128 ve 129 (B)/644 (A)',
          mustCodes: ['120', '128', '654', '129', '644'],
          text: 'Şüpheli alacak (VUK md. 323): dava/icra aşamasındaki alacak 120→128 aktarılır ve davanın açıldığı hesap döneminde 654 Karşılık Giderleri (B) / 129 Şüpheli Ticari Alacaklar Karşılığı (A) ayrılır (sonraki yılda ayrılırsa KKEG; teminatlı kısma ayrılmaz, yıllık haddi aşmayan küçük alacakta protesto ya da birden fazla yazılı istem yeterlidir); tahsilde 102 (B) / 128 (A) ve 129 (B) / 644 Konusu Kalmayan Karşılıklar (A) kaydedilir.',
          forbid: [
            { label: 'Dava/icra olmadan şüpheli alacak karşılığı gider yazılır deniyor (VUK 323 hatası)', re: /(dava|icra) açılmadan[^.]{0,35}vergi matrahından indirilir/i }
          ],
          keys: [['supheli', 8], ['128$', 6], ['129$', 6], ['654$', 6], ['karsilik gider', 6], ['doubtful', 8], ['bad debt', 8]] },
        { group: 'hesap', id: 'reeskont',
          strip: 'VUK 281/285: Alacak 657(B)/122(A), Borç 322(B)/647(A) · Yeni yılda: 122(B)/647(A) ve 657(B)/322(A)',
          mustCodes: ['657', '122', '322', '647'],
          text: 'Reeskont (VUK md. 281, 285): vadeli senet ve çeklerde iç iskonto ve TCMB reeskont faiz oranıyla alacak senetlerinde 657 (B) / 122 (A), borç senetlerinde 322 (B) / 647 (A) ayrılır (alacağa yapan borca da yapmak zorundadır). TCMB oranları 17.12.2026\'dan beri reeskontta %36,75, avansta %37,75\'tir; değerleme günündeki oran teyit edilir. İzleyen dönem başında 122 (B) / 647 (A) ve 657 (B) / 322 (A) ile kapatılır.',
          forbid: [
            { label: 'Dönem başında 657 alacak / 647 borç çalıştırılır deniyor (TDHP 6xx hatası)', re: /122[^.]{0,25}657\s*\(?a|647\s*\(?b[^.]{0,25}322|657 alacaklandırıl|647 borçlandırıl/i }
          ],
          keys: [['reeskont', 8], ['122$', 6], ['322$', 6], ['647$', 6], ['657$', 6], ['senet', 4], ['rediscount', 8]] },
        { group: 'hesap', id: 'kredi',
          strip: 'Kısa vadeye inen: 400 (B) / 303 (A) · İşlemiş faiz tahakkuku: 780 (B) / 381 [ödemede 102] (A)',
          mustCodes: ['400', '303', '780', '381|102'],
          text: 'Banka kredileri: uzun vadeli kredinin vadesi 1 yılın altına inen anapara taksitleri 400 Banka Kredileri (B) / 303 Uzun Vadeli Kredilerin Anapara Taksitleri ve Faizleri (A) ile kısa vadeye virmanlanır; dönem sonu işlemiş faiz 780 Finansman Giderleri (B) / 381 Gider Tahakkukları (A) (ödemede 102 A) kaydedilir.',
          forbid: [
            { label: 'Kısa vadeye inen uzun vadeli kredi 300\'e virmanlanır deniyor (TDHP hatası — 303 olmalı)', re: /\b400\b[^.]{0,30}(?:→|->|\/)\s*300\b(?!\s+(?:değil|yerine|olmaz|hatalı|kullanılmaz))/i }
          ],
          keys: [['banka kredi', 7], ['kredi faiz', 7], ['uzun vadeli kredi', 8], ['kisa vadeye', 6], ['anapara taksit', 7], ['300$', 4], ['303$', 6], ['400$', 4], ['780$', 6], ['finansman gider', 7], ['bank loan', 7], ['current portion', 8]] },
        { group: 'hesap', id: 'kar_dagitimi',
          strip: 'Kâr Dağıtımı (9286 s. CK): 570 (B) / 540 + 331 (A) · Gerçek kişi %15 stopaj: 331/360+102 · Kuruma %0',
          mustCodes: ['570', '540', '331', '360'],
          text: 'Kâr dağıtımı (GVK md. 94/6-b, 9286 s. CK): TTK uyarınca 1. tertip (%5) yedek akçe 540 ayrılır, dağıtılacak kâr 570 (B) / 540 + 331 (A) kaydedilir; gerçek kişi ve dar mükellef ortaklara dağıtımda %15 stopaj kesilir (331 B / 360 + 102 A, izleyen ayın 26\'sı MUHSGK), tam mükellef kuruma dağıtımda %0 stopaj; gerçek kişide yarısı istisna (GVK 22/3).',
          forbid: [
            { label: 'Kâr dağıtımı (temettü) stopajı %10 deniyor (9286 s. CK ile %15)', re: /(k[aâ]r (payı|dağıtım\w*)|temettü)[^.]{0,55}%\s?10\b(?![^.]{0,40}%\s?15\b)/i }
          ],
          keys: [['kar dagitim', 9], ['temettu', 9], ['kar payi', 8], ['dividend', 8], ['570$', 5]] },
        { group: 'hesap', id: 'grup_ici',
          strip: 'Grup içi faiz: %20 KDV (642/391) · Banka kredisi aynen aktarılırsa KDV yok · Yansıtmada KDV oranı ilk faturayla aynı',
          mustCodes: ['642', '391'],
          text: 'Grup içi finansman ve masraf yansıtma: ilişkili şirkete kullandırılan özkaynak kaynaklı borcun faizi emsale uygun hesaplanır (KVK md. 13); idare bunu finansman hizmeti sayar ve %20 KDV\'li fatura ister: 136/132 (B) / 642 Faiz Gelirleri + 391 (A). Bankadan alınan kredi anapara, faiz ve masrafıyla hiçbir ekleme yapılmadan aktarılırsa GİB özelgelerine göre KDV hesaplanmaz. Ortak masraf yansıtmada bedel aynen aktarılıyorsa ilk faturadaki KDV oranı kullanılır, KDV\'siz masraf KDV\'siz yansıtılır; eklenen komisyon %20 KDV\'lidir. Yurt dışındaki ilişkili şirkete ödenen faizde %10 stopaj ve KDV-2 ile %20 KDV doğar.',
          when: (n) => (/ (grup|iliskili|kardes|bagli|holding\w*|istirak\w*|intercompany) /.test(n) && / (faiz\w*|borc ver\w*|kredi\w*|yansit\w*|recharge\w*|loans?) /.test(n) && !/ (ortulu sermaye|rapor\w*) /.test(n) ? 28 : 0),
          keys: [['masraf yansit', 14], ['yansitma fatura', 14], ['kopru kredi', 14], ['yonetim gideri yansit', 14], ['yonetim gideri fatura', 14]] },
        { group: 'hesap', id: 'ortaklar_adat',
          strip: 'Ortaklar Cari / Adat (131/331): 131→TCMB avans faizi + %20 KDV (131 B / 642+391 A) · 331→KVK 12 örtülü sermaye',
          mustCodes: ['131', '642', '391'],
          text: 'Ortaklardan alacaklar ve adat (KVK md. 13): 131 Ortaklardan Alacaklar yüksek/sürekli borç bakiyesi veriyorsa dönem sonunda TCMB avans faizi oranıyla adat faizi hesaplanıp %20 KDV ile fatura kesilir: 131 (B) / 642 Faiz Gelirleri + 391 Hesaplanan KDV (A); 331 Ortaklara Borçlar dönem başı öz sermayenin 3 katını aşarsa KVK md. 12 örtülü sermaye doğar.',
          forbid: [
            { label: 'Ortaklara adat faizinde KDV hesaplanmaz deniyor (KDVK — %20 KDV)', re: /adat faiz\w*[^.]{0,45}kdv (yoktur|hesaplanmaz|istisna)/i }
          ],
          keys: [['adat', 9], ['ortaklardan alacak', 8], ['ortaklara borc', 7], ['ortaklar cari', 8], ['131$', 6], ['331$', 5]] },
        { group: 'stopaj', id: 'kira_sm_stopaj',
          strip: 'GVK 94: brüt %20 · 770/740 (B) / 360 (A) + 320/102 (A) · izleyen ayın 26\'sı MUHSGK',
          mustCodes: ['770|740|760', '360', '320|102'],
          text: 'Kira (GVK 94/5-a) ve serbest meslek (94/2-b, noter hariç) ödemelerinde brüt bedel üzerinden %20 stopaj: gider 770/740/760 (B) / 360 Ödenecek Vergi ve Fonlar (A) + net tutar 320 ya da 102 (A); net anlaşılan bedel brüte iblağ edilir (net / 0,80). Kesinti izleyen ayın 26\'sında MUHSGK ile beyan edilip 360 (B) / 102 (A) ödenir.',
          forbid: [
            { label: 'Kira/SM stopajı net tutar üzerinden hesaplanır deniyor (GVK 94 hatası — brüt)', re: /(stopaj|%\s?20)[^.]{0,30}\bnet (tutar|bedel|kira|ücret)\w* üzerinden/i },
            { label: 'Kira/SM stopajı 28\'inde (KDV-1 ile) beyan edilir deniyor (MUHSGK — 26\'sı)', re: /stopaj\w*[^.]{0,40}\b28'?[iı]n/i }
          ],
          keys: [['kira stopaj', 8], ['serbest meslek', 7], ['serbest meslek makbuz', 8], ['isyeri kira', 7], ['kira odeme', 6], ['kira gider', 5],
            ['avukat', 5], ['gvk 94', 6], ['brute iblag', 7], ['rent withholding', 8]] },
        { group: 'hesap', id: 'amortisman',
          strip: 'VUK 313-320: 770 / 730 / 760 Gider (B) / 257 Birikmiş Amortismanlar (A) [normal veya %50 azalan]',
          mustCodes: ['770|730|760', '257'],
          text: 'Amortisman (VUK md. 313-320): GİB faydalı ömür listesine göre normal veya azalan bakiyeler (normalin 2 katı, üst sınır %50) yöntemiyle 770 (veya 730/760) (B) / 257 Birikmiş Amortismanlar (A) ayrılır.',
          keys: [['amortisman', 6], ['257$', 6], ['birikmis amortisman', 8], ['depreciation entry', 7], ['depreciation method', 8], ['fixed asset depreciation', 8], ['declining balance', 8], ['straight line', 7]] },
        { group: 'hesap', id: 'ortulu_sermaye',
          strip: 'KVK md. 12 Örtülü Sermaye: ilişkili borç > 3 × dönem başı öz sermaye · Aşan faiz/kur KKEG (950 B/951 A)',
          mustCodes: ['950', '951'],
          text: 'Örtülü sermaye (KVK md. 12): ortak veya ilişkili kişilerden temin edilip hesap dönemi içinde herhangi bir tarihte dönem başı öz sermayenin 3 katını aşan borç kısmı örtülü sermayedir; aşan kısma isabet eden faiz ve kur farkları KKEG olarak 950 (B) / 951 (A) nazım hesaplarda izlenir ve dönem sonu dağıtılmış kâr payı sayılır.',
          keys: [['ortulu sermaye', 9], ['thin capitalization', 9], ['oz sermayenin 3 kati', 8], ['ozsermayenin 3 kati', 8]] },
        { group: 'hesap', id: 'transfer_fiyat',
          strip: 'KVK md. 13 Transfer Fiyatlandırması: emsallere uygunluk · Emsali aşan örtülü kazanç KKEG (950 B/951 A)',
          mustCodes: ['950', '951'],
          text: 'Transfer fiyatlandırması (KVK md. 13): ilişkili kişilerle mal/hizmet/finansman işlemleri emsallere uygun fiyatla (karşılaştırılabilir fiyat, maliyet artı veya yeniden satış fiyatı yöntemi) yapılır; yıllık form KV beyannamesiyle verilir, emsali aşan örtülü kazanç KKEG olarak 950 (B) / 951 (A) nazım hesaplara alınıp dağıtılmış kâr payı sayılır.',
          keys: [['transfer fiyat', 9], ['transfer pricing', 9], ['ortulu kazanc', 9], ['emsallere uygun', 8], ['iliskili kisi', 7], ['arms length', 8]] },
        { group: 'vergi', id: 'damga', strip: 'Sürekli Damga Vergisi: izleyen ayın 26\'sı ayrı beyanname ve ödeme (MUHSGK ile aynı gün)', text: 'Sürekli Damga Vergisi izleyen ayın 26\'sı ayrı Damga Vergisi Beyannamesi ile beyan ve ödeme (MUHSGK ile aynı gün; MUHSGK içinde yalnız ücret damga vergisi bulunur).', keys: [['damga', 8], ['stamp duty', 8]] },
        { group: 'vergi', id: 'konaklama',
          strip: 'Konaklama Vergisi (12059 s. CK): %1 (31.12.2027) · 360 (A) [600 değil, KDV matrahı dışı] · 26\'sı beyan',
          mustCodes: ['360'],
          text: 'Konaklama Vergisi (6802 s.K. md. 34, 12059 sayılı CK): oran 31.12.2027\'ye kadar %1 olarak uygulanır; KDV matrahına dahil edilmez, hasılat sayılmaz ve 360 Ödenecek Vergi ve Fonlar (A) hesabında izlenir (120 B / 600 + 391 + 360 A), izleyen ayın 26\'sında beyan edilip 360 (B) / 102 (A) ödenir.',
          forbid: [
            { label: '2026 Konaklama Vergisi %2 uygulanır deniyor (12059 s. CK ile %1)', re: /konaklama vergisi[^.\n]{0,50}%\s?2\b(?!(?:[^.\n]|\.(?=\d)){0,95}%\s?1\b)/i },
            { label: 'Konaklama vergisi 600 hasılat hesabında izlenir deniyor (TDHP hatası — 360 olmalı)', re: /konaklama vergisi[a-zçğıöşü]*(?:[^.\n]|\.(?=\d)){0,160}\b600\b(?:'[ae])?(?:\s+(?:yurt içi satış[a-zçğıöşü]*|hasılat[a-zçğıöşü]*|hesap[a-zçğıöşü]*|hesab[a-zçğıöşü]*|altında)){0,4}\s*(?:takip ed(?:er|il)[a-zçğıöşü]*|izlen[a-zçğıöşü]*|izler[a-zçğıöşü]*|yazılır|yazarım|kaydedil[a-zçğıöşü]*|kaydeder[a-zçğıöşü]*|alınır|alırım|aktarılır|aktarırım)/i }
          ],
          keys: [['konaklama', 8]] },
        { group: 'vergi', id: 'gekap',
          strip: 'GEKAP: 3 aylık dönem (30 Nis, 31 Tem, 31 Eki, 31 Oca) — izleyen ay sonu beyan & ödeme',
          text: 'GEKAP (2872 s.K., 3 Sıra No.lu Tebliğ): 2021\'den beri 3 aylık dönemler hâlinde (Ocak-Mart 30 Nisan, Nisan-Haziran 31 Temmuz, Temmuz-Eylül 31 Ekim, Ekim-Aralık 31 Ocak) izleyen ayın son günü beyan ve ödeme (boş beyanname zorunlu; 6 aylık yalnız 2020\'deydi).',
          forbid: [
            { label: 'GEKAP 6 aylık deniyor (yalnız 2020\'deydi; 2021-2026 döneminde 3 aylık)', re: /gekap[^.]{0,55}\b(6|altı) aylık(?!\s+(?:yalnız|sadece)\s+2020)/i }
          ],
          keys: [['gekap', 8], ['geri kazanim', 7]] },
        { group: 'vergi', id: 'turizm', strip: 'Turizm Payı: kurumlar aylık, diğerleri 3 aylık — izleyen ay sonu', text: 'Turizm Payı (mükellefiyeti varsa): kurumlar aylık, diğerleri 3 aylık, izleyen ayın sonu.', keys: [['turizm payi', 8]] },
        { group: 'vergi', id: 'dijital', strip: 'Dijital Hizmet Vergisi: %5 (1.1.2027\'den %2,5) · izleyen ayın sonu beyan ve ödeme', text: 'Dijital Hizmet Vergisi (%5; 1.1.2027\'den %2,5) izleyen ayın sonu.', keys: [['dijital hizmet', 8], ['digital service', 8]] },
        { group: 'vergi', id: 'sanayi', strip: 'Sanayi Sicil Yıllık İşletme Cetveli: 30 Nisan', text: 'Sanayi Sicil 30 Nisan.', keys: [['sanayi sicil', 8]] },
        { group: 'vergi', id: 'mtv', strip: 'MTV: Ocak ve Temmuz (2 eşit taksit, binek araçta MTVK md. 14 KKEG)', text: 'MTV Ocak ve Temmuz (2 eşit taksit).', keys: [['mtv', 8], ['motorlu tasit', 8]] },
        { group: 'vergi', id: 'emlak', strip: 'Emlak Vergisi / ÇTV: Mayıs ve Kasım (2 taksit)', text: 'Emlak Vergisi/ÇTV Mayıs ve Kasım.', keys: [['emlak', 8], ['ctv', 8], ['cevre temizlik', 8], ['property tax', 8]] }
      ],
      keys: [['diger vergi', 7], ['yillik yukumluluk', 7], ['other taxes', 7]]
    },
    {
      id: 'ufrs_vuk',
      title: 'UFRS/TFRS ve VUK Farkları',
      strip: 'VUK: vergi matrahı · TFRS: gerçeğe uygun sunum (TFRS 16 kira, TMS 19 kıdem, TMS 12 ertelenmiş vergi)',
      codesLabel: 'ZORUNLU STANDARTLAR',
      codes: 'TFRS 16 Kiralamalar, TMS 19 Çalışanlara Sağlanan Faydalar, TMS 12 Gelir Vergileri, TFRS 9 Finansal Araçlar, TFRS 15 Hasılat, TMS 16 Maddi Duran Varlıklar',
      steps: [
        'VUK vergi matrahını esas alır (tarihi maliyet, VUK amortisman oranları); TFRS/UFRS gerçeğe uygun sunumu esas alır. Türkiye\'de TFRS\'yi KGK yayımlar; TFRS kapsamı dışındaki bağımsız denetime tabi işletmeler BOBİ FRS uygular.',
        'Başlıca düzeltmeler: kıdem tazminatı karşılığı (TMS 19), kullanım hakkı varlığı ve kira yükümlülüğü (TFRS 16), ertelenmiş vergi (TMS 12), beklenen kredi zararı (TFRS 9), faydalı ömre göre amortisman (TMS 16).',
        'Hasılat TFRS 15\'e göre 5 adımda: sözleşmenin belirlenmesi, edim yükümlülükleri, işlem bedeli, bedelin edimlere dağıtımı, edim yerine getirilince hasılat.',
        'Uygulamada VUK defterleri esas alınır; TFRS tabloları dönem sonunda düzeltme kayıtlarıyla hazırlanır ve kâr/özkaynak farkları VUK-TFRS mutabakatıyla açıklanır.'
      ],
      keys: [
        ['ufrs', 8], ['tfrs', 8], ['ifrs', 8], ['bobi', 8], ['uluslararasi finansal raporlama', 8], ['finansal raporlama standard', 7],
        ['hasilat', 6], ['kiralama', 6], ['kullanim hakki', 7], ['beklenen kredi zarari', 7], ['tms 16', 6], ['ias 16', 6],
        ['revenue recognition', 7], ['lease', 5], ['expected credit loss', 7]
      ]
    },
    {
      id: 'kidem_izin',
      title: 'Kıdem Tazminatı ve İzin Karşılığı',
      strip: '770/730/760 (B) / 472→372 + izin 379 (A) · VUK KKEG (950/951) · Ödeme: 372 (B) / 360 DV + 102 (A)',
      mustCodes: ['770|730|760', '472', '372', '379'],
      codes: '770/730/760 gider (B); 472 Kıdem Tazminatı Karşılığı (uzun vade), 372 (kısa vade), 379 Diğer Borç ve Gider Karşılıkları (izin) (A); KKEG nazım 950/951; ödemede damga 360 ve 102 Bankalar (A)',
      steps: [
        '1475 s. İş Kanunu md. 14 uyarınca en az 1 yıl çalışana her tam yıl için 30 günlük giydirilmiş brüt ücret ödenir; tutar dönemin tavanıyla sınırlıdır (güncel tavan doğrulanır).',
        'VUK\'ta karşılık ayrıldığı dönemde gider değildir (KKEG, 950/951 nazım); fiilen ödendiği yıl indirilir.',
        'Karşılık kaydı 770/730/760 (B) / 472 (A), 1 yıl içinde ödenecek kısım 472 → 372 virmanı; ödemede tavan dahilinde GV istisnadır (GVK md. 25/7), binde 7,59 damga vergisi kesilerek 472/372 (B) / 360 + 102 (A) yapılır.',
        'TFRS\'de TMS 19\'a göre aktüeryal yöntemle (iskonto, ücret artışı, ayrılma olasılığı) ölçülür, aktüeryal kazanç/kayıp diğer kapsamlı gelirde gösterilir; kullanılmayan izin karşılığı 770 (B) / 379 (A), VUK\'ta KKEG.'
      ],
      forbid: [
        { label: 'Kıdem karşılığı ayrıldığı yıl VUK matrahından indirilir deniyor (yanlış — KKEG)', re: /kıdem (tazminatı )?karşılığı[^.]{0,45}ayrıldığı (yıl|dönem)[^.]{0,30}(vergi matrahından indirilir|vergi gideridir)/i },
        { label: 'Kıdem tazminatında damga vergisi kesilmez deniyor (yanlış — binde 7,59 kesilir)', re: /kıdem tazminatı[^.]{0,45}damga vergisi(nden)? (istisna|kesilmez|yoktur)/i }
      ],
      keys: [
        ['kidem', 8], ['izin karsilig', 8], ['kullanilmayan izin', 8], ['tms 19', 7], ['ias 19', 7], ['aktuerya', 6],
        ['472$', 6], ['372$', 6], ['379$', 5], ['severance', 8], ['unused leave', 7]
      ]
    },
    {
      id: 'ertelenmis_vergi',
      title: 'Ertelenmiş Vergi (TMS 12)',
      strip: 'Geçici fark × %25 · İndirilebilir → varlık, vergilendirilebilir → yükümlülük · Kalıcı fark (KKEG) hariç · TFRS–VUK',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Ertelenmiş vergi varlığı ve ertelenmiş vergi yükümlülüğü (TFRS tablolarında; VUK/TDHP\'de tanınmaz)',
      steps: [
        'TFRS defter değeri ile vergi değeri arasındaki geçici farklar bulunur (zamanla kapanır); kalıcı farklar (ör. KKEG) ertelenmiş vergi doğurmaz.',
        'Varlık TFRS\'de daha düşük ya da borç daha yüksekse indirilebilir fark → ertelenmiş vergi varlığı; tersi vergilendirilebilir fark → yükümlülük. Varlık ve mali zarar, ancak yeterli kâr olasıysa yazılır.',
        'Tutar = fark × farkın kapanacağı dönemin oranı (genel oran %25; KVK 32/8 üretim kazancında 2027\'den %12,5). Örnek: kıdem karşılığı 400.000 × %25 = 100.000 TL varlık; amortisman farkı 200.000 × %25 = 50.000 TL yükümlülük; net 50.000 TL varlık.',
        'Açılış ile kapanış arasındaki değişim kâr veya zarara yazılır; kaynağı diğer kapsamlı gelirse (ör. TMS 19) oraya gider. Toplam vergi gideri = dönem vergisi + ertelenmiş vergi.'
      ],
      keys: [
        ['ertelenmis vergi', 9], ['tms 12', 8], ['ias 12', 8], ['deferred tax', 9], ['gecici fark', 7], ['temporary difference', 7]
      ]
    },
    {
      id: 'sap_fi',
      title: 'SAP FI İşlem Kodları',
      strip: 'MIGO (mal) → MIRO (fatura) → F110 (ödeme) · F.13 (mal/fatura ara hesabı) · FAGL_FCV (kur) · AFAB · OB52',
      codesLabel: 'ZORUNLU İŞLEM KODLARI',
      codes: 'F-02/FB50 genel kayıt, FB60 satıcı faturası, FB70 müşteri faturası, MIGO mal girişi, MIRO fatura doğrulama, F-53 giden ödeme, F-28 gelen ödeme, F110 otomatik ödeme, FBL1N/FBL3N/FBL5N kalem raporları, F.13 otomatik denkleştirme (mal/fatura ara hesabı), FAGL_FCV yabancı para değerleme (eski sürümde F.05), AFAB amortisman, OB52 dönem açma/kapama, FB08 kayıt ters çevirme',
      steps: [
        'Satın alma döngüsü: MIGO ile mal girişi (stok borç / ara hesap alacak), MIRO ile fatura doğrulama (ara hesap borç / satıcı alacak), F110 ile toplu ödeme; açık ara hesap kalemleri F.13 ile denkleştirilir.',
        'Satıcı ve müşteri: FB60/FB70 ile fatura, F-53/F-28 ile ödeme ve tahsilat, FBL1N/FBL5N ile açık kalem takibi ve cari mutabakat.',
        'Ay sonu: FAGL_FCV ile yabancı para değerleme, AFAB ile amortisman, FBL3N ve FS10N ile hesap kontrolü, OB52 ile dönem kapama.',
        'Hatalı kayıt FB08 ile ters çevrilir, düzeltme doğru dönemde F-02/FB50 ile yeniden kaydedilir.'
      ],
      keys: [
        ['sap$', 8], ['sap fi', 9], ['s 4hana', 8], ['s4hana', 8], ['islem kodu', 6], ['tcode', 7], ['t code', 7],
        ['f 02$', 8], ['fb50$', 8], ['fb60$', 8], ['fb70$', 8], ['f 53$', 8], ['f 28$', 8], ['f110$', 8], ['miro$', 8], ['migo$', 8],
        ['fbl1n$', 8], ['fbl3n$', 8], ['fbl5n$', 8], ['f 13$', 7], ['fagl fcv', 8], ['f 05$', 7], ['afab$', 8], ['ob52$', 8],
        ['fb08$', 8], ['fs10n$', 8], ['gr ir', 7]
      ]
    },
    {
      id: 'tfrs16',
      title: 'TFRS 16 Kiralamalar',
      strip: 'Kullanım Hakkı Varlığı (B) / Kira Yükümlülüğü [bugünkü değer] (A) → Amortisman + Faiz (FAVÖK artar)',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Kullanım hakkı varlığı, kira yükümlülüğü (bugünkü değer), amortisman + faiz gideri, 12 ay ve düşük değerli varlık muafiyeti',
      steps: [
        'Kiracı, 12 ay veya daha kısa ve düşük değerli kiralamalar dışında tüm kiralamaları bilançoya alır; kira yükümlülüğü = ödenmemiş kiraların zımni faiz oranıyla (yoksa alternatif borçlanma oranıyla) bugünkü değeri.',
        'Kullanım hakkı varlığı = kira yükümlülüğü + peşin ödemeler + doğrudan maliyetler − teşvikler + söküm tahmini; genellikle kira süresi ile faydalı ömrün kısa olanında doğrusal amortismana tabi tutulur.',
        'Yükümlülük etkin faizle artar, ödemelerle azalır; gelir tablosunda kira gideri yerine amortisman + faiz görülür, FAVÖK artar ve gider ilk yıllara yüklenir.',
        'VUK defterinde kira gider yazılır (ör. 770); TFRS 16 kaydı TFRS düzeltmesidir, geçici fark ertelenmiş vergi doğurur; endeksli kira değişince yükümlülük yeniden ölçülür.'
      ],
      keys: [
        ['tfrs 16', 9], ['ifrs 16', 9], ['ufrs 16', 9], ['tfrs16', 9], ['ifrs16', 9], ['ufrs16', 9], ['kullanim hakki', 8],
        ['kira yukumlulug', 8], ['kiralama', 6], ['lease liability', 8], ['right of use', 8], ['lease', 5], ['leasing', 6]
      ]
    },
    {
      id: 'tfrs15',
      title: 'TFRS 15 Müşteri Sözleşmelerinden Hasılat',
      strip: '5 adım → kontrol devrinde hasılat · Avans 340, süreye yayılan 380 · Teslim edilmiş faturasız: 181 (B) / 600 (A) · İade 610',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: '5 adım, edim yükümlülüğü, işlem bedeli, kontrolün devri, sözleşme varlığı/yükümlülüğü, iade yükümlülüğü',
      steps: [
        '5 adım: sözleşme, ayrı edim yükümlülükleri, işlem bedeli (değişken bedel dahil), tek başına satış fiyatıyla dağıtım, edim yerine getirilince hasılat. Ölçüt kontrolün devridir: teslimde ya da zamanla (hizmet, inşaat).',
        'Avans hasılat değildir: 102 (B) / 340 Alınan Sipariş Avansları (A); teslimde 340 + 120 (B) / 600 + 391 (A). Peşin alınan dönemsel hizmet 380 hesabından aydan aya 600\'e geçer.',
        'İade bekleniyorsa o kısım hasılat yazılmaz: TFRS\'de iade yükümlülüğü ve geri alınacak mal ayrılır. Fiilî iade 610 + 191 (B) / 120 (A); mal 153 (B) / 621 (A).',
        'Dönem kesimi: aralıkta teslim edilip faturası kesilmeyen satış 181 (B) / 600 (A) ile o yıla yazılır; faturası kesilip teslim edilmeyen sözleşme yükümlülüğüdür. VUK farkı TFRS düzeltmesidir.'
      ],
      keys: [
        ['tfrs 15', 9], ['ifrs 15', 9], ['ufrs 15', 9], ['tfrs15', 9], ['ifrs15', 9], ['ufrs15', 9], ['edim yukumlulug', 9],
        ['performance obligation', 9], ['revenue recognition', 8], ['hasilatin taninma', 8], ['hasilat tanima', 8], ['hasilat kayd', 7],
        ['hasilatin kayd', 7], ['5 adim', 7], ['bes adim', 7], ['islem bedeli', 7], ['sozlesme varlig', 7], ['sozlesme yukumlulug', 7],
        ['iade yukumlulug', 9], ['donem kesimi', 9], ['cut off', 8], ['refund liability', 9], ['hasilat', 5], ['revenue', 5]
      ]
    },
    {
      id: 'tms36',
      title: 'TMS 36 Varlıklarda Değer Düşüklüğü',
      strip: 'Defter Değeri > Geri Kazanılabilir Tutar [max(GUD−maliyet, Kullanım Değeri)] → NÜB/Şerefiye zararı',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Geri kazanılabilir tutar (gerçeğe uygun değer eksi elden çıkarma maliyeti ile kullanım değerinin yükseği), nakit üreten birim (NÜB), şerefiyede yıllık test',
      steps: [
        'Her dönem gösterge (piyasa değeri düşüşü, olumsuz ekonomik gelişme, fiziksel hasar, faiz artışı) aranır; şerefiye ve faydalı ömrü belirsiz maddi olmayan varlıklar yılda bir test edilir. Stoklar (TMS 2) ve finansal varlıklar (TFRS 9) kapsam dışıdır.',
        'Kullanım değeri gelecek nakit akışlarının vergi öncesi oranla bugünkü değeridir; defter değeri geri kazanılabilir tutarı aşarsa fark değer düşüklüğü zararıdır.',
        'Tek başına nakit üretmeyen varlıklar NÜB düzeyinde test edilir; NÜB zararı önce şerefiyeye, kalanı diğer varlıklara defter değerleriyle orantılı dağıtılır.',
        'Zarar kâr veya zarara yazılır, amortisman yeni defter değerinden sürer; şerefiye dışında zarar iptal edilebilir, şerefiye zararı iptal edilmez; VUK\'ta matrahtan indirilmez (KKEG).'
      ],
      forbid: [
        { label: 'Geri kazanılabilir tutarda düşük olan alınır veya şerefiye zararı iptal edilir deniyor (TMS 36 hatası)', re: /geri kazanılabilir tutar[^.]{0,70}(düşük|küçük) olan(ı|ıdır)|şerefiye (değer düşüklüğü )?zararı iptal edilebilir/i }
      ],
      keys: [
        ['tms 36', 9], ['ias 36', 9], ['tms36', 9], ['ias36', 9], ['geri kazanilabilir tutar', 9], ['nakit ureten birim', 9],
        ['kullanim degeri', 8], ['deger dusuklug', 7], ['impairment', 8], ['recoverable amount', 9], ['value in use', 8],
        ['cash generating unit', 9], ['serefiye', 6], ['goodwill', 6]
      ]
    },
    {
      id: 'excel',
      title: 'Excel Fonksiyonları ve Veri Analizi',
      noCheck: true, // mevzuat değil: Google aramalı mevzuat kontrolüne girmez
      strip: 'ÇAPRAZARA (her yöne) · DÜŞEYARA (sağa) · ÇOKETOPLA · EĞERHATA · Özet Tablo / Power Query',
      codesLabel: 'ZORUNLU FONKSİYONLAR',
      codes: 'ÇAPRAZARA, DÜŞEYARA, İNDİS/KAÇINCI, ÇOKETOPLA, EĞERHATA, Özet Tablo, Power Query',
      steps: [
        'ÇAPRAZARA her yöne arar, varsayılanı tam eşleşmedir, bulamazsa dönecek değer verilir; DÜŞEYARA yalnızca sağa bakar, son bağımsız değişken YANLIŞ/0 değilse yaklaşık eşleşir; eski sürümde İNDİS/KAÇINCI kullanılır.',
        'Mutabakatta ÇOKETOPLA ile hesap/ay kırılımlı toplam alınır, iki liste ÇAPRAZARA ile eşleştirilip fark sütunu açılır, EĞERHATA ile #YOK hatası yönetilir.',
        'Özet Tablo: veri Ctrl+T ile tabloya çevrilir, hesap/ay/masraf merkezi kırılımında özetlenir, dilimleyiciyle filtrelenir, kaynak değişince Yenile.',
        'Power Query: her ay gelen ekstre ve ERP dökümlerini ekleme, birleştirme ve temizleme adımları bir kez kaydedilir; sonraki ay yalnızca Yenile, elle kopyala-yapıştır hatası biter.'
      ],
      keys: [
        ['xlookup', 9], ['caprazara', 9], ['vlookup', 9], ['duseyara', 9], ['index match', 8], ['indis', 7], ['kacinci', 7],
        ['sumifs', 8], ['coketopla', 8], ['sumif', 7], ['etopla', 7], ['countifs', 7], ['cokegersay', 7], ['iferror', 7], ['egerhata', 7],
        ['pivot', 8], ['ozet tablo', 8], ['power query', 9], ['power pivot', 8], ['makro', 7], ['macro', 7], ['vba$', 7], ['excel', 6]
      ]
    },
    {
      id: 'stok_tms2',
      title: 'Stok Değerleme ve TMS 2',
      strip: 'SMM: 621(B)/153(A) · Düşüklük: 654(B)/158(A) · Sayım: 197/397 · Zayi KDV: 391/191 (LIFO yasak)',
      mustCodes: ['153', '158', '621', '654', '197|397', '391'],
      codes: '153 Ticari Mallar, 158 Stok Değer Düşüklüğü Karşılığı, 621 Satılan Ticari Mallar Maliyeti, 654 Karşılık Giderleri, 197/397 Sayım Noksanları/Fazlaları',
      steps: [
        'VUK md. 274 ve TMS 2\'de stok maliyeti alış ve dönüştürme maliyetlerinden oluşur; FIFO ve ağırlıklı ortalama kullanılır, LIFO ikisinde de yasaktır.',
        'TMS 2\'de stoklar maliyet ile net gerçekleşebilir değerin düşük olanıyla ölçülür, fark 654 (B) / 158 (A); VUK md. 278 takdir komisyonu kararı yoksa karşılık KKEG\'dir.',
        'Satışta 621 (B) / 153 (A); TMS 2\'de kur farkı/faiz maliyete girmez, VUK\'ta stoka girişe kadarki kur farkı maliyete eklenir, kredi faizi seçimliktir (maliyet ya da gider).',
        'Sayım fazlası 153 (B) / 397 (A), noksanı 197 (B) / 153 (A). Zayide 689 (B) / 153 + 391 İlave Edilecek KDV (A): Takdir Komisyonu/imha tutanağıyla belgeli zayide mal ve düzeltilen KDV gider (KDVK md. 58), çalınma/belgesiz zayide ikisi de KKEG (+ 950/951); deprem/sel/mücbir sebep yangında KDV düzeltilmez.'
      ],
      forbid: [
        { label: "VUK veya TMS 2'de LIFO serbesttir deniyor (yanlış — ikisinde de yasak)", re: /\blifo\b[^.]{0,40}(kullanılabilir|serbesttir|uygulanır|izin verilir)/i },
        { label: 'Takdir komisyonu olmadan stok karşılığı VUK matrahından indirilir deniyor (VUK 278 hatası)', re: /takdir komisyonu (kararı )?olmadan[^.]{0,40}vergi matrahından indirilir/i }
      ],
      keys: [
        ['stok degerleme', 9], ['stok deger dusuklug', 9], ['tms 2$', 9], ['ias 2$', 9], ['tms2$', 9], ['ias2$', 9],
        ['fifo', 8], ['lifo', 8], ['agirlikli ortalama', 8], ['net gerceklesebilir', 9], ['sayim noksan', 8], ['sayim fazla', 8],
        ['stok sayim', 8], ['envanter sayim', 7], ['zayi mal', 7], ['zayi$', 7], ['zayiat', 7], ['calinan mal', 7], ['hirsizlik', 6], ['imha tutanag', 7], ['158$', 6], ['197$', 6], ['397$', 6],
        ['inventory valuation', 9], ['weighted average', 7], ['net realizable value', 9],
        ['inventory write', 8], ['inventory count', 7], ['stock count', 7], ['obsolete inventory', 7]
      ]
    },
    {
      id: 'efatura_earsiv',
      title: 'e-Fatura, e-Arşiv ve e-İrsaliye',
      strip: 'VUK 231/5: 7 gün düzenleme (ay sarkmaz) · Ticari ret: 8 gün · Temelde KEP · e-Arşiv: işletme 2027\'de 5.000 TL üstü, 2028 tümü',
      codesLabel: 'ZORUNLU BELGE VE SÜRELER',
      codes: '7 gün fatura süresi (VUK md. 231/5), Temel / Ticari e-Fatura (8 gün sistem içi kabul/ret), GİB İptal/İtiraz Portalı ve KEP, 2026 bilanço usulünde tutarsız e-Arşiv, e-İrsaliye',
      steps: [
        'VUK md. 231/5: fatura, teslim veya hizmet ifasından itibaren azami 7 gün içinde düzenlenir (KDV teslim ayına aittir); sevkten önce e-İrsaliye düzenlenip fiili sevk zamanı yazılır.',
        'Temel e-Fatura teknik hata yoksa alıcıya ulaştığı an kabul edilmiş sayılır ve sistem içinden reddedilemez; itiraz 8 gün içinde KEP, noter veya GİB İptal/İtiraz Portalı ile yapılır.',
        'Ticari e-Faturada alıcının sistem üzerinden 8 gün içinde kabul veya ret hakkı vardır; yanıt verilmezse kabul edilmiş sayılır, sonrasında iade faturası kesilir.',
        'Bilanço esasında 1.1.2026\'dan tüm faturalar e-Fatura/e-Arşiv\'dir; basit usul/işletme hesabında 2027\'de vergiler dahil 5.000 TL\'yi aşan fatura e-Arşiv, 1.1.2028\'den tümü (603 sıra no.lu VUK GT); ihlalde VUK 353/1 özel usulsüzlük cezası.'
      ],
      forbid: [
        { label: 'Temel e-Fatura sistem içinden reddedilir deniyor (yanlış — yalnız Ticari reddedilir)', re: /temel (e-?)?fatura[^.]{0,45}sistem (üzerinden|içinden) reddedil(ir|ebilir)/i },
        { label: 'Fatura düzenleme süresi 10 gün deniyor (VUK 231/5 hatası — 7 gün)', re: /fatura düzenleme süresi[^.]{0,30}\b10 gün/i }
      ],
      keys: [
        ['e fatura', 8], ['efatura', 8], ['e arsiv', 8], ['earsiv', 8], ['e irsaliye', 8], ['eirsaliye', 8],
        ['temel fatura', 9], ['ticari fatura', 9], ['fatura iptal', 7], ['fatura itiraz', 7], ['fatura duzenleme suresi', 9],
        ['kagit fatura', 7], ['matbu fatura', 7], ['itiraz suresi', 7], ['iptal suresi', 7], ['iptal ve itiraz', 7], ['7 gun kural', 7],
        ['iade faturasi', 6], ['fatura duzenleme sinir', 9], ['fatura siniri', 8], ['fatura kesme sinir', 9], ['e invoice', 8], ['e archive', 8]
      ]
    },
    {
      id: 'binek_gider_kisiti',
      title: 'Binek Araç Gider ve KDV Kısıtlaması',
      strip: 'GVK 40/5: 770/760 %70+%30 KKEG · 191 yalnız %70, %30 KDV indirilmez (KDVK 30/d) · 950/951 · GVK 40/1 kira 58B',
      mustCodes: ['770|760', '191', '254', '257', '950|951'], // 320/102 karşı bacak metinde var, zorunlu değil
      codes: '770/760 (%70 + %30 KKEG alt hesabı) ve 191 (%70 KDV) (B), 320/102 (A); 254 Taşıtlar, 257 Birikmiş Amortismanlar, 950/951 KKEG nazım',
      steps: [
        'GVK md. 40/5 (serbest meslek 68/5): kiralama/işletme işi olmayanlarda yakıt, bakım, sigorta giderinin %70\'i indirilir; %30\'u 770/760 KKEG alt hesabına ve 950 (B) / 951 (A) nazıma yazılır.',
        'KDVK md. 30/d: %30 KKEG ve tavan aşımı KDV\'si 191\'de indirilmez (KKEG); MTV\'nin tamamı MTVK md. 14 gereği KKEG\'dir.',
        'GVK md. 40/1: 2027 aylık kira tavanı 58.000 TL (2026: 46.000 TL; KDV hariç, aşanı ve KDV\'si KKEG). Alışta KDV indirilmez (KDVK md. 30/b); ÖTV+KDV gider tavanı 1.500.000 TL (2026: 1.200.000 TL).',
        'Araç tam iktisap bedeliyle 254 Taşıtlar\'a (B) alınır; GVK md. 40/7 amortisman sınırı vergisiz 1.700.000, ÖTV+KDV dahil 3.300.000 TL (2026: 1.380.000 TL ve 2.600.000 TL; serbest meslek 68/4), aşan KKEG; VUK md. 320 kıst amortisman (770/760 B, 257 A) ayrılır, ilk yıl kalanı 5. yılda itfa edilir.'
      ],
      forbid: [
        { label: 'Binek araç kira tavanı VUK\'a dayandırılıyor (yanlış — GVK md. 40/1)', re: /vuk'?un belirlediği[^.]{0,25}kira tavan|vuk uyarınca[^.]{0,25}kira tavan/i },
        { label: 'Binek araç %30 olağan KKEG payında 689 kullanılıyor (faaliyet kârını bozar)', re: /\b689\b(?!(?:\s+[a-zçğıöşü]+){0,3}\s+(?:yerine|değil|kullanılmaz|kullanmam|yazılmaz|yazmam|alınmaz|almam|kaydedilmez|atılmaz|hatalı|bozar|olmaz))/i },
        { label: 'Binek araç MTV\'si veya %30 KKEG KDV\'si indirilir deniyor (KDVK 30/d & MTVK 14 hatası)', re: /binek (araç|otomobil)[^.]{0,45}mtv'?si gider yazılır|%\s?30'?luk[^.]{0,35}191'?de indirilir/i }
      ],
      keys: [
        ['binek arac', 9], ['binek oto', 9], ['gider kisitlama', 9], ['gider kisiti', 9], ['kist amortisman', 9],
        ['arac kiralama gider', 8], ['tasit gider kisit', 8], ['%70', 5], ['70 30', 6], ['company car expense', 8]
      ]
    },
    {
      id: 'sabit_kiymet_yenileme',
      title: 'Sabit Kıymet Satışı ve Yenileme Fonu',
      strip: 'VUK 328: 102/127 + 257 (B) / 254-255 + 391 (A) → Kâr: 679 veya 549 (izleyen 3. takvim yılı sonu) · Zarar: 689',
      mustCodes: ['102|127', '254|255', '257', '391', '549', '679|689'],
      codes: '102/127 (B), 257 Birikmiş Amortismanlar (B); 254 Taşıtlar / 255 Demirbaşlar (A), 391 Hesaplanan KDV (A), 679/689 olağandışı kâr/zarar, 549 Özel Fonlar',
      steps: [
        'Maddi duran varlık satışında aktif bedel 254/255 (A) ve birikmiş amortisman 257 (B) kapatılır; satış bedeli + KDV 102/127 (B) ve 391 (A) kaydedilir.',
        'Net defter değerini aşan satış farkı 679 Diğer Olağandışı Gelir ve Kârlar (A), altındaki fark 689 Diğer Olağandışı Gider ve Zararlar (B) hesabına alınır.',
        'VUK md. 328 (7338 s.K.) uyarınca yalnızca bilanço esası mükelleflerinde, yenileme zorunluysa ve karar alınırsa satış kârı 679 yerine satışın yapıldığı tarihi takip eden 3. takvim yılının sonuna kadar 549 Özel Fonlar\'da tutulabilir.',
        'Yeni alınan aynı/benzer kıymetin amortismanları 549 (B) / 257 (A) ile fondan mahsup edilir; takip eden 3. takvim yılı sonuna dek (3 yıl içinde) kullanılmayan 549 bakiyesi o yıl 549 (B) / 679 (A) ile vergi matrahına eklenir.'
      ],
      forbid: [
        { label: 'İşletme hesabı / serbest meslek yenileme fonu ayırabilir deniyor (VUK 328 hatası — yalnız bilanço)', re: /(işletme hesabı|serbest meslek)[^.]{0,45}yenileme fonu ayırabilir/i },
        { label: 'Yenileme fonu satış yılı dahil 3 yıl sanılıyor (7338 s.K. hatası — takip eden 3. takvim yılı sonu)', re: /satış(ın)? yapıldığı yıl dahil (3|üç) yıl/i }
      ],
      keys: [
        ['yenileme fonu', 9], ['549$', 8], ['ozel fonlar', 7], ['sabit kiymet satis', 9], ['duran varlik satis', 9],
        ['demirbas satis', 9], ['tasit satis', 8], ['arac satis', 8], ['binek arac satis', 9], ['254 ve 257', 7], ['maddi duran varlik satis', 9], ['255$', 5], ['679$', 6],
        ['fixed asset disposal', 8], ['replacement fund', 9]
      ]
    },
    {
      id: 'finansal_analiz',
      title: 'Finansal Tablo Analizi ve Nakit Akış',
      noCheck: true, // mevzuat değil: Google aramalı mevzuat kontrolüne girmez
      strip: 'Cari oran ~1,5-2 · Asit-test ~1 · Nakit dönüşüm = tahsil + stok − ödeme süresi · NAT: dolaylı yöntem · Bütçe-fiili sapma',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Cari oran, asit-test, borç/özkaynak, kâr ve FAVÖK marjı, alacak tahsil/stok devir/borç ödeme süresi, nakit dönüşüm süresi, nakit akış tablosu (TMS 7)',
      steps: [
        'Likidite: cari oran (dönen varlıklar / KVYK) genelde 1,5-2, asit-test (dönen varlıklar − stoklar) / KVYK 1 civarı aranır; oran sektör ve önceki dönemle kıyaslanır.',
        'Nakit dönüşüm süresi = alacak tahsil süresi + stok devir süresi − borç ödeme süresi; tahsil süresi = ticari alacak / net satış × 365, süre kısaldıkça işletme sermayesi ihtiyacı azalır.',
        'Kârlılık ve kaldıraç: brüt/net kâr ve FAVÖK marjı, borç/özkaynak, net borç/FAVÖK izlenir; kâr var nakit yoksa alacak ve stok şişmesine bakılır.',
        'Nakit akış tablosu (TMS 7) işletme, yatırım ve finansman faaliyetlerine ayrılır; işletme nakdi dolaylı yöntemle net kâr, amortisman, karşılık ve işletme sermayesi değişimiyle düzeltilir. Bütçe-fiili sapma fiyat ve miktar etkisine ayrılıp eşik üstü fark açıklanır.'
      ],
      keys: [
        ['cari oran', 9], ['asit test', 9], ['likidite oran', 9], ['finansal oran', 9], ['oran analizi', 9], ['rasyo', 8], ['nakit donusum', 9],
        ['nakit dongusu', 9], ['cash conversion', 9], ['alacak devir', 8], ['stok devir', 8], ['borc odeme suresi', 8], ['alacak tahsil suresi', 8],
        ['nakit akis tablosu', 9], ['nakit akim tablosu', 9], ['cash flow statement', 9], ['tms 7', 8], ['ias 7', 8], ['dolayli yontem', 7],
        ['butce sapma', 9], ['butce fiili', 9], ['butce ile fiili', 9], ['butce gerceklesen', 9], ['variance analysis', 9], ['budget variance', 9], ['finansal tablo analizi', 9],
        ['mali tablo analizi', 9], ['financial ratio', 9], ['current ratio', 9], ['quick ratio', 9], ['borc ozkaynak', 8], ['kar marji', 7],
        ['working capital', 6], ['isletme sermayesi', 6]
      ]
    },
    {
      id: 'ic_kontrol',
      title: 'İç Kontrol ve Görevler Ayrılığı',
      noCheck: true, // mevzuat değil: Google aramalı mevzuat kontrolüne girmez
      strip: 'Görevler ayrılığı · Tutar limitli onay matrisi · Dört göz ilkesi · Mutabakat · Rol bazlı erişim · COSO',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Görevler ayrılığı, onay/yetki matrisi, dört göz ilkesi, önleyici ve tespit edici kontroller, mutabakat, COSO',
      steps: [
        'Görevler ayrılığı: satın alma talebi, onay, mal kabul, kayıt ve ödeme farklı kişilerde olur; aynı kişi hem cari kart açıp hem ödeme yapamaz, kasa ile kayıt ayrılır.',
        'Önleyici kontroller: tutar limitli onay matrisi, dört göz ilkesi, sistemde rol bazlı erişim ve banka talimatında çift imza; tespit edici kontroller: banka, cari ve stok mutabakatı, yevmiye fişi onayı ve istisna raporları.',
        'COSO çerçevesi: kontrol ortamı, risk değerlendirmesi, kontrol faaliyetleri, bilgi-iletişim ve izleme; kontroller belgelenip periyodik test edilir, denetim izi saklanır.',
        'Eksiklik bulunursa etkisi değerlendirilir, telafi edici kontrol (ek gözden geçirme) konur, sorumlu ve tarih atanıp yönetime raporlanır.'
      ],
      keys: [
        ['gorevler ayriligi', 9], ['gorev ayriligi', 9], ['segregation of duties', 9], ['ic kontrol', 9], ['internal control', 9], ['dort goz', 8],
        ['four eyes', 8], ['yetki matrisi', 9], ['onay matrisi', 9], ['approval matrix', 8], ['coso', 9], ['kontrol ortami', 7], ['onleyici kontrol', 8],
        ['tespit edici kontrol', 8], ['preventive control', 8], ['detective control', 8], ['suiistimal', 6], ['sox', 7], ['kontrol zaafi', 7]
      ]
    },
    {
      // Yüksek öncelikli alt konu: SKT / miat / bozulma / imha / değeri düşen stok. Seçilince genel ithalat,
      // genel VUK-TFRS, TMS 36 ve genel stok şeritlerini bastırır (selectAccountingContext → DEGER_DUSEN_SUPPRESS)
      id: 'stok_deger_dusen',
      title: 'Değeri Düşen / SKT Stok (VUK 278, TMS 2)',
      strip: 'VUK 278: emsal bedel Takdir Kom. · 157 ayır · 654(B)/158(A), kararsız KKEG · TMS 2: maliyet/NGD düşüğü · TMS 12',
      mustCodes: ['157', '158', '654'],
      codes: '153 Ticari Mallar, 157 Diğer Stoklar, 158 Stok Değer Düşüklüğü Karşılığı, 654 Karşılık Giderleri, 689/391 (imha KDV), 950/951',
      steps: [
        'VUK md. 278: bozulma, çürüme, SKT dolması gibi nedenlerle değeri önemli düşen mal emsal bedelle değerlenir; emsal bedeli Takdir Komisyonu belirler, mal 157 Diğer Stoklar (B) / 153 (A) ile ayrılır.',
        'Komisyon kararıyla fark 654 Karşılık Giderleri (B) / 158 Stok Değer Düşüklüğü Karşılığı (A) yazılır; Takdir Komisyonu kararı olmadan ayrılan karşılık KKEG\'dir (950/951 nazım).',
        'İmha Takdir Komisyonu ya da ilgili Bakanlık/kurum komisyonu tutanağıyla yapılır (süreklilikte VUK md. 278/A oranı); imha edilen mal zayi sayılır, KDV KDVK md. 30/c ile düzeltilir (689 B / 391 A).',
        'TMS 2: stok maliyet ile net gerçekleşebilir değerin (NGD) düşüğüyle ölçülür; düşüş 654 (B) / 158 (A) ile dönem gideri olur, vergide kabul edilmeyen fark TMS 12 ertelenmiş vergi varlığı doğurur.'
      ],
      keys: [
        ['skt', 9], ['son kullanma', 10], ['son tuketim', 10], ['miat', 10], ['miad', 10], ['imha', 9], ['deger dusen', 10], ['degeri dusen', 10],
        ['kiymeti dusen', 10], ['vuk 278', 10], ['278$', 7], ['bozulan', 7], ['bozulma', 7], ['curume', 7], ['curuyen', 7], ['bozuk urun', 8],
        ['ngd', 6], ['expired', 9], ['expiry', 9], ['obsolete', 7], ['damaged stock', 8]
      ]
    },
    {
      // Yüksek öncelikli: şirket kredi kartı ekstresi, personel masraf formu, iş avansı (195), kart borcu (309), personel borcu (335)
      id: 'kredi_karti_masraf',
      title: 'Şirket Kredi Kartı ve Personel Masraf Mutabakatı',
      strip: 'Kart: gider+191 (B) / 309 (A) · Ekstre: 309 (B) / 102 (A) · Avans 195 · Personel 335 · Sarkan 381 · KKEG KDV 30/d',
      mustCodes: ['309', '195', '335', '191'],
      codes: '309 Diğer Mali Borçlar (kart borcu), 195 İş Avansları, 335 Personele Borçlar, 191 İndirilecek KDV, 770/760 gider, 381 Gider Tahakkukları, 102 Bankalar',
      steps: [
        'Şirket kartı harcaması belgeyle gider (770/760) + 191 (B) / 309 Diğer Mali Borçlar (A) kaydedilir (ya da 300/329 alt hesabı); ekstre ödemesinde 309 (B) / 102 (A).',
        'İş avansı 195 (B) / 102 (A) verilir; belgeler gelince gider + 191 (B) / 195 (A), artan 102 (B) / 195 (A); personel kendi ödediyse gider + 191 (B) / 335 Personele Borçlar (A), ödemede 335 (B) / 102 (A).',
        "Masraf formunda VUK md. 227 belge (fatura/ÖKC fişi) ve onay kontrol edilir; belgesiz veya işle ilgisiz harcama KKEG'dir (950/951), KKEG giderin KDV'si KDVK md. 30/d gereği 191'e alınmaz.",
        'Ay sonunda ekstre kalemleri eşleştirilip 309 bakiyesi ekstreyle mutabık kılınır; belgesi gelmemiş veya döneme ait sarkan harcama gider (B) / 381 Gider Tahakkukları (A) ile tahakkuk edilir.'
      ],
      keys: [
        ['kredi karti', 9], ['sirket karti', 10], ['sirket kredi', 10], ['kurumsal kart', 9], ['kart ekstre', 10], ['kredi karti ekstre', 10],
        ['personel masraf', 10], ['masraf formu', 10], ['masraf beyan', 9], ['harcama formu', 9], ['masraf mutabakat', 9], ['is avans', 10],
        ['195$', 7], ['309$', 7], ['335$', 6], ['expense report', 10], ['expense claim', 9], ['corporate card', 10], ['credit card statement', 10]
      ]
    },
    {
      id: 'ap_odeme',
      title: 'Tedarikçi Ödemeleri, Ödeme Listesi ve Satıcı Borçları Süreci',
      strip: "Alım faturası: 3'lü eşleştirme + e-Fatura/tevkifat · 320 yaşlandırma · Ödeme listesi → çift onay → 320 (B) / 102 (A)",
      mustCodes: ['320', '102', '191'],
      codes: '320 Satıcılar, 102 Bankalar, 153/7xx + 191 İndirilecek KDV (alım), 360 Ödenecek Vergi ve Fonlar (tevkifat KDV-2)',
      steps: [
        'Alım faturası sipariş-irsaliye-fatura üçlü eşleştirmesinden sonra 153/7xx + 191 (B) / 320 (A) kaydedilir; e-Fatura/e-Arşiv geçerliliği, VKN, tutar ve tevkifat (KDV-2, 360) kontrol edilir.',
        '320 cari yaşlandırma raporu (vade dilimleri) ve dönemsel cari mutabakatla açık kalemler, avanslar ve ters bakiyeler temizlenir.',
        'Ödeme listesi vadesi gelen ve onaylı faturalardan, nakit akışı ve banka bakiyesine göre önceliklendirilerek hazırlanır; tedarikçi IBAN değişikliği teyitsiz uygulanmaz.',
        'Çift onay (hazırlayan/onaylayan) sonrası banka talimatıyla 320 (B) / 102 (A) ödeme kaydedilir; banka hareketleri günlük olarak ekstreyle mutabık kılınır, eşleşmeyen kalem bekletilmez.'
      ],
      keys: [
        ['odeme listesi', 10], ['tedarikci odeme', 10], ['tedarikci banka', 9], ['satici odeme', 9], ['odeme plani', 7], ['odeme talimat', 7],
        ['alim fatura', 7], ['payment run', 10], ['payment proposal', 9], ['accounts payable', 9], ['ap sureci', 9], ['ap tarafi', 8], ['ap ekib', 8],
        ['cari yaslandirma', 9], ['yaslandirma', 7], ['vendor payment', 9], ['banka kayit', 8], ['3 way match', 7], ['three way match', 7]
      ]
    },
    {
      // ERP adı yalnız bu blok seçildiğinde (soru NetSuite/ERP geçişi sorduğunda) referansa girer
      id: 'netsuite_erp',
      title: 'NetSuite ERP ve Muhasebe Altyapısı Geçişi',
      strip: 'Hesap planı eşleştirme · ana veri temizliği · toplu aktarım · açılış mizanı devri · paralel çalışma · fark mutabakatı',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Grup şirket yapısı, TDHP–grup hesap planı eşleştirme, ana veri temizliği, toplu veri aktarımı, açılış mizanı devri, paralel çalışma, ay sonu kapanış kontrol listesi',
      steps: [
        'NetSuite deneyimi sorulursa doğrudan kullanmadığını dürüstçe söyle, ardından özel modül veya ekran adı ASLA sayma; profilinde kayıtlı programlardaki süreç bilgisiyle hızla adapte olacağını sade muhasebe diliyle anlat.',
        'Geçiş öncesi cari, sabit kıymet ve vergi kodu ana verisi temizlenir, TDHP hesapları grup hesap planıyla eşleştirilir, bağlı ortaklık yapısı tanımlanır.',
        'Toplu veri aktarımıyla açılış fişi ve açılış mizanı devredilir; eski sistemle paralel çalışılıp mizan, cari ve KDV farkları mutabık kılınır.',
        'Canlı kullanımda tedarikçi faturası ve ödeme akışı, personel masraf formu, sabit kıymet amortismanı, kur değerleme ve ay sonu kapanış kontrol listesi sınanır.'
      ],
      keys: [
        ['netsuite', 10], ['net suite', 10], ['oracle netsuite', 10], ['oneworld', 9], ['erp gecis', 10], ['erp degisik', 9], ['yeni erp', 8],
        ['sistem gecis', 8], ['altyapi kurulum', 9], ['muhasebe altyapi', 9], ['migration', 8], ['veri aktarim', 9], ['veri gecis', 9],
        ['paralel calisma', 9], ['hesap plani eslestir', 9], ['saved search', 9], ['csv import', 9], ['vendor bill', 8], ['bill payment', 8]
      ]
    },
    {
      // Mali müşavir taraması (22.12.2026): yalnızca soruyla eşleşen alt madde gider; oran ve hadler aynı gün doğrulandı
      id: 'vergi_uygulama',
      title: 'Vergi Uygulamaları, Cezalar ve Sermaye',
      strip: 'Finansman gideri %10 KKEG · Uzlaşma yalnız ceza · Tevsik 30.000 TL · İştirak hissesi %50 · TTK 376',
      codes: '',
      steps: [],
      defaultParts: 'ana',
      parts: [
        { group: 'ana', id: 'finansman_gider',
          strip: 'KVK 11/1-i: yabancı kaynak > özkaynak ise aşan kısma isabet eden finansman giderinin %10\'u KKEG (950/951)',
          mustCodes: ['950|951'],
          text: 'Finansman gider kısıtlaması (KVK md. 11/1-i, GVK md. 41/9): dönem sonunda yabancı kaynak özkaynağı aşıyorsa, aşan kısma isabet eden faiz, komisyon, vade farkı ve kur farkı giderinin %10\'u KKEG\'dir (950 B / 951 A nazım). Yatırımın maliyetine eklenen finansman gideri ile finans kuruluşları kapsam dışıdır; örtülü sermaye nedeniyle KKEG olan tutar önce ayrılır, kısıtlama her geçici vergi döneminde hesaplanır.',
          keys: [['finansman gider kisit', 14], ['finansman gideri kisit', 14], ['finansman gider', 7], ['financing expense restriction', 10], ['41 9$', 7]] },
        { group: 'detay', id: 'ceza',
          strip: 'Vergi ziyaı 1 kat (kaçakçılıkta 3 kat) · Pişmanlık VUK 371: 15 gün, ceza yok · İzaha davet %20 · Uzlaşma yalnız ceza',
          text: 'Vergi cezaları: vergi ziyaı cezası ziyaa uğratılan verginin 1 katıdır, VUK md. 359 kaçakçılık fiillerinde 3 kat (VUK md. 344); incelemeden önce kendiliğinden verilen kanuni süresinden sonraki beyanda %50 uygulanır. Pişmanlıkta (VUK md. 371) 15 gün içinde beyan ve ödeme yapılırsa vergi ziyaı cezası kesilmez, pişmanlık zammı ödenir. İzaha davette (VUK md. 370) ceza %20 oranındadır. 7524 sayılı Kanundan beri uzlaşma yalnızca cezayı kapsar, vergi aslı uzlaşma konusu değildir (dava süresi 30 gün); ödenen vergi cezası KKEG\'dir (689 ve 950/951).',
          keys: [['vergi ziyai', 10], ['usulsuzluk', 8], ['pismanlik', 10], ['izaha davet', 10], ['uzlasma', 9], ['vergi ceza', 9], ['duzeltme beyan', 9], ['tax penalt', 9], ['tax settlement', 8]] },
        { group: 'detay', id: 'gecikme',
          strip: 'Gecikme zammı/faizi aylık %3,2 · Tecil faizi yıllık %29 (27.11.2026\'dan) · KKEG: 689, 950/951',
          text: 'Gecikme zammı (6183 sayılı Kanun md. 51): 27.11.2026\'dan itibaren aylık %3,2\'dir (12028 sayılı CK, önceden %3,7); gecikme faizi ve pişmanlık zammı da bu orana bağlıdır. Tecil faizi yıllık %29\'dur (önceden %39). Eski borçta oran değişmeden önceki aylara eski oran uygulanır. Ödenen gecikme zammı KKEG\'dir: 689 (B) / 102 (A), nazımda 950/951. Oranlar yıl içinde değişebilir; ödeme günü GİB\'den teyit edilir.',
          keys: [['gecikme zammi', 12], ['gecikme faizi', 12], ['tecil faizi', 12], ['pismanlik zammi', 9]] },
        { group: 'detay', id: 'hadler',
          // 2027 haddi sorulunca (tarife, ceza, harç…) asıl konunun yanına bu madde de gelir: işlenen tutarlar burada yazar, işlenmeyenler için "tahminle kesin had gibi söylenmez"
          // kuralı. Tutarı kendi maddesinde yazanlar (asgari ücret, SGK, e-Arşiv, binek, damga) ve anahtarı zaten bu maddede olanlar hariç; damgayla birlikte harç ya da ceza da sorulursa gelir
          when: (n) => (/ 2027 /.test(n) && / (sinir|siniri\w*|sinirlar\w*|haddi\w*|hadler\w*|tavan\w*|dilim\w*|tarife\w*|harc|harci|harclar\w*|usulsuzluk) /.test(n) && !/ (sgk|prim|asgari ucret|kidem|e arsiv|binek|fatura|demirbas|dogrudan gider|gelir vergisi dilim|gelir vergisi tarife|maas|beklenti|butce|hedef|kariyer)/.test(n) && (!/ damga/.test(n) || / (harc|harci|harclar\w*|usulsuzluk) /.test(n)) ? 5 : 0),
          strip: '2027: fatura ve doğrudan gider sınırı 15.000 TL (2026: 12.000) · GV ilk dilim 240.000 · YDO %27,83',
          text: 'Yıllık hadler: fatura düzenleme (VUK md. 232) ve doğrudan gider yazma (VUK md. 313) sınırı 12.000 TL\'den 2027\'de 15.000 TL\'ye çıktı; şüpheli alacakta küçük alacak sınırı 31.000 TL, bilanço esası hadleri alış 3.100.000, satış 4.400.000, hizmet 1.500.000 TL\'dir (602 sıra no.lu VUK Tebliği). 2027 gelir vergisi dilimleri 240.000, 500.000, 1.270.000 (ücrette 1.900.000) ve 6.700.000 TL; günlük yemek istisnası 380 TL, ulaşım 200 TL, vergiye uyumlu mükellef indirimi üst sınırı 15.000.000 TL\'dir (337 seri no.lu GVK Tebliği). Hadler yeniden değerleme oranıyla (2026: %27,83) artar. Burada yazmayan 2027 tutarı (özel usulsüzlük cezası, harç) tahminle kesin had gibi söylenmez; tebliğden teyit edilir.',
          keys: [['vuk had', 10], ['yillik had', 10], ['fatura duzenleme sinir', 14], ['fatura duzenleme had', 14], ['fatura kesme sinir', 14], ['dogrudan gider', 8], ['demirbas sinir', 10], ['demirbas had', 10], ['yemek istisna', 12], ['yemek bedeli istisna', 12], ['ulasim istisna', 12], ['yol istisna', 12], ['bilanco esasi had', 12], ['defter tutma had', 12], ['gelir vergisi dilim', 6], ['gelir vergisi tarife', 6], ['uyumlu mukellef indirimi ust', 12]] },
        { group: 'detay', id: 'inceleme',
          strip: 'Defter ibrazı en az 15 gün · Tam inceleme 1 yıl, sınırlı 6 ay · Zamanaşımı 5 yıl (VUK 114) · TTK saklama 10 yıl',
          text: 'Vergi incelemesi: incelemeye başlama tutanağı düzenlenir, defter ve belge ibrazı için en az 15 gün süre verilir; tam inceleme 1 yıl, sınırlı inceleme 6 ay içinde bitirilir (VUK md. 140). Tarh zamanaşımı vergiyi doğuran olayı izleyen yıl başından 5 yıldır (VUK md. 114); belgeler VUK\'a göre 5, TTK md. 82\'ye göre 10 yıl saklanır. Hazırlıkta mizan, beyanname ve e-Defter uyumu kontrol edilir, istenen belge tek elden ve tutanakla verilir, itiraz tutanağa yazdırılır.',
          keys: [['vergi inceleme', 10], ['zamanasim', 9], ['tax inspection', 9], ['tax audit', 9], ['defter ibraz', 8], ['belge saklama', 8], ['saklama suresi', 8]] },
        { group: 'detay', id: 'tevsik',
          strip: 'VUK 459: 30.000 TL üstü tahsilat ve ödeme banka/finans kurumu üzerinden · Aynı gün aynı kişi toplamı · Ceza iki tarafa',
          text: 'Ödemelerin tevsiki (459 Sıra No.lu VUK Genel Tebliği, 575 ile değişik): 30.000 TL\'yi aşan tahsilat ve ödemeler banka, PTT veya ödeme kuruluşu üzerinden yapılır; aynı gün aynı kişiyle yapılan işlemlerin toplamı esas alınır, avans ve depozito dahildir. Uyulmazsa hem ödeyene hem tahsil edene VUK mük. md. 355 özel usulsüzlük cezası kesilir; bu yüzden kasadan büyük ödeme yapılmaz.',
          keys: [['tevsik', 10], ['30 000 tl', 8], ['30000 tl', 8], ['nakit odeme sinir', 10], ['nakit tahsilat sinir', 10], ['elden odeme', 8]] },
        { group: 'detay', id: 'istirak_tasinmaz',
          strip: 'KVK 5/1-a kâr payı istisna · İştirak hissesi %50 (2 tam yıl) · Taşınmaz: 15.7.2023 öncesi aktifte %25, sonrası yok · 549',
          mustCodes: ['549'],
          text: 'Kazanç istisnaları (KVK md. 5): tam mükellef kurumdan alınan kâr payı istisnadır (5/1-a). En az 2 tam yıl elde tutulan iştirak hissesinin satış kazancının %50\'si istisnadır (5/1-e, 9160 sayılı CK); taşınmazda yalnız 15.7.2023\'ten önce aktife girenler için %25 uygulanır, sonradan alınanda istisna yoktur. İstisna edilen kazanç 5 yıl 549 Özel Fonlar\'da tutulur, bedel satışı izleyen 2. takvim yılı sonuna kadar tahsil edilir; aksi halde vergi ziyaı doğar.',
          keys: [['istirak kazanc', 10], ['istirak hisse', 10], ['tasinmaz satis', 10], ['gayrimenkul satis', 9], ['satis kazanci istisna', 9], ['participation exemption', 9]] },
        { group: 'detay', id: 'bagis_arge',
          strip: 'Bağış KVK 10/1-c: kurum kazancının %5\'i, beyanname üzerinde · Ar-Ge 5746: harcamanın %100\'ü indirim · 263',
          text: 'Beyanname üzerindeki indirimler: kamuya ve vergi muafiyeti tanınan vakıflara makbuzlu bağış, kurum kazancının %5\'ine kadar indirilir (KVK md. 10/1-c); deftere gider yazılan bağış önce KKEG\'ye eklenir, zararlı yılda devretmez. Ar-Ge indirimi (5746 sayılı Kanun) kapsamdaki harcamanın %100\'üdür; kazanç yetersizse yeniden değerlenerek devreder, aktifleştirilen tutar 263 Araştırma ve Geliştirme Giderleri\'nde izlenir.',
          keys: [['bagis', 9], ['ar ge$', 9], ['arge$', 9], ['arastirma gelistirme', 8], ['donation', 8], ['r d incentive', 8]] },
        { group: 'detay', id: 'yeniden_degerleme',
          strip: 'VUK mük. 298/Ç: YDO ile (2026: %27,83), uzman raporu yok · Artış 522 · Uzman raporu TMS 16\'da, vergiyi etkilemez',
          mustCodes: ['522'],
          text: 'Yeniden değerleme (VUK mük. md. 298/Ç): yalnız enflasyon düzeltmesinin (298/A) uygulanmadığı dönemde isteğe bağlıdır; 2025-2027 böyledir (Geçici md. 37). Kıymetin değeri ve birikmiş amortismanı, Yİ-ÜFE\'ye dayanan yeniden değerleme ORANINDA artırılır (2025: %25,49; 2026: %27,83, 599 sıra no.lu Tebliğ); uzman raporu aranmaz. Net artış 522 M.D.V. Yeniden Değerleme Artışları\'na (A) alınır, amortisman yeni değerden ayrılır. Boş arsa, 258\'deki yatırım ve o yıl aktife giren kıymet kapsam dışıdır (537 sıra no.lu Tebliğ). TMS 16 yeniden değerleme modeli ayrıdır: uzman raporundaki gerçeğe uygun değer kullanılır, VUK matrahını ve vergi amortismanını değiştirmez, ertelenmiş vergi doğurur.',
          forbid: [{ label: 'VUK yeniden değerlemesi uzman raporuna dayandırılıyor (oran YDO; uzman raporu TMS 16\'da)', re: /(?:298|vuk|vergisel|522)[^.;]{0,90}(?:uzman|ekspertiz|değerleme) rapor(?!u (?:aranmaz|gerekmez|istenmez|yok))|(?:uzman|ekspertiz) rapor[^.;]{0,90}(?:\b522\b|vergi planlama|vergi avantaj)/i }],
          keys: [['yeniden degerleme', 9], ['298 c', 8], ['ydo$', 8], ['revaluation rate', 8]] },
        { group: 'detay', id: 'sermaye',
          strip: 'Taahhüt 501 (B) / 500 (A) · Ödeme 102 (B) / 501 (A) · Nakdi artırım KVK 10/1-ı: faizin %50\'si, 5 hesap dönemi',
          mustCodes: ['500', '501'],
          text: 'Sermaye artırımı: genel kurul kararı ve tescille taahhüt 501 Ödenmemiş Sermaye (B) / 500 Sermaye (A), ödeme 102 (B) / 501 (A) kaydedilir. Nakdi artırımda TCMB ticari kredi faiz oranıyla hesaplanan tutarın %50\'si (yurt dışından gelen nakitte %75) kurum kazancından indirilir (KVK md. 10/1-ı); hak, tescil edilen dönem dahil 5 hesap dönemidir. Ortağın şirkete cari borcu olduğu tutar kadar indirim yapılamaz.',
          keys: [['sermaye artir', 10], ['sermaye artis', 10], ['nakdi sermaye', 10], ['sermaye taahhu', 9], ['odenmemis sermaye', 9], ['501$', 6], ['500 sermaye', 7], ['capital increase', 9]] },
        { group: 'detay', id: 'ttk376',
          strip: 'TTK 376: 1/2 kayıp → genel kurul · 2/3 → azalt, tamamla, artır · Borca batıklık → ara bilanço, mahkeme',
          text: 'Sermaye kaybı (TTK md. 376): sermaye + kanuni yedek akçelerin yarısı zararla karşılıksız kalırsa genel kurul toplanıp iyileştirici önlem görüşülür; üçte ikisi kaybedilirse kalan sermayeyle yetinme, tamamlama veya artırma kararı alınır, alınmazsa şirket sona erer; borca batıklık şüphesinde ara bilanço çıkarılır, doğrulanırsa mahkemeye bildirilir. Ödenmemiş döviz borcunun kur farkı zararı 1.1.2028\'e kadar hesaplamada dikkate alınmayabilir.',
          keys: [['ttk 376', 12], ['376$', 8], ['teknik iflas', 11], ['sermaye kayb', 10], ['borca batik', 11], ['technical insolvency', 10]] },
        { group: 'detay', id: 'sorumluluk',
          strip: '6183 md. 35: limited ortağı sermaye payı oranında · Kanuni temsilci tüm malvarlığıyla (VUK 10, 6183 mük. 35)',
          text: 'Kamu borcundan sorumluluk: önce şirketin malvarlığına gidilir; tahsil edilemezse limited şirket ortağı sermaye payı oranında (6183 sayılı Kanun md. 35), müdür veya yönetim kurulu gibi kanuni temsilci ise tüm malvarlığıyla sorumlu olur (VUK md. 10, 6183 mük. md. 35). Anonim şirket ortağı yalnızca taahhüt ettiği sermaye ile sınırlıdır; pay devri öncesi vergi ve SGK borcu yoktur yazısı alınır.',
          keys: [['vergi borcundan sorumlu', 12], ['kamu borc', 9], ['ortagin sorumlulu', 9], ['ortak sorumlulu', 9], ['kanuni temsilci', 9], ['6183', 7]] },
        { group: 'detay', id: 'kdv_oran',
          strip: 'KDV: genel %20 · II sayılı liste %10 · I sayılı liste %1 (temel gıda) · Matrah KDVK 24-25',
          mustCodes: ['391'],
          text: 'KDV oranları: genel oran %20, II sayılı listedeki teslim ve hizmetlerde %10, I sayılı listede %1\'dir (ör. temel gıda). Oran teslim veya hizmetin yapıldığı tarihe göre uygulanır; vade farkı, kur farkı ve fiyat farkı ait olduğu işlemin oranına tabidir (KDVK md. 24). Fatura üzerinde gösterilen ticari iskonto matraha girmez (md. 25); hesaplanan vergi 391, indirilecek vergi 191\'de izlenir.',
          keys: [['kdv oran', 10], ['vat rate', 10], ['kdv yuzde kac', 10]] },
        { group: 'detay', id: 'kur_farki_kdv',
          strip: 'KDVK 24/c: kur, vade ve fiyat farkı matraha dahil · Aslın oranı · Lehine olan fatura keser · Değerlemede KDV yok',
          mustCodes: ['391'],
          text: 'Kur, vade ve fiyat farkı faturası (KDVK md. 24/c): yurt içi dövizli işlemde teslim ile tahsil arasındaki kur farkı ve vade farkı matraha dahildir, KDV asıl işlemin oranıyla hesaplanır. Fark satıcı lehineyse satıcı 120 (B) / 646 + 391 (A), alıcı lehineyse alıcı 320 (B) / 646 + 391 (A) kaydıyla fatura keser (vade farkında 642). Dönem sonu değerlemesinden doğan 646/656 kur farkında tahsilat olmadığından KDV doğmaz; ihracatta KDV hesaplanmaz.',
          keys: [['kur farki fatura', 14], ['kur farkinda kdv', 14], ['kur farki kdv', 14], ['kur farklari kdv', 14], ['vade farki fatura', 12], ['fiyat farki fatura', 9], ['kdv ye tabi mi', 5]] },
        { group: 'detay', id: 'damga_sozlesme',
          strip: 'Sözleşme binde 9,48 · Kira binde 1,89 (süre toplamı) · Ücret binde 7,59 · Tek nüsha · Taraflar birlikte sorumlu · 26\'sı',
          mustCodes: ['360'],
          text: 'Sözleşme damga vergisi (488 sayılı Kanun, 1 sayılı tablo): belirli para içeren sözleşme ve taahhütnamede binde 9,48, kira sözleşmesinde süreye göre toplam kira üzerinden binde 1,89, ücrette binde 7,59\'dur. Birden fazla nüsha düzenlense de tek nüsha vergilenir, imza atan taraflar müteselsilen sorumludur. Sürekli mükellef 770 (B) / 360 (A) kaydedip izleyen ayın 26\'sında beyan edip öder; imza öncesi istisna ve üst sınır kontrol edilir.',
          keys: [['damga vergisi oran', 14], ['sozlesmede damga', 14], ['sozlesme damga', 14], ['sozlesmenin damga', 14], ['sozlesmeden damga', 14], ['kontrat damga', 12], ['nusha', 8]] },
        { group: 'detay', id: 'damga_maktu',
          // Damga tutarı sorulunca ve konusu söylenmeyen "2027 hadleri" sorusunda gelir. Tutarlar had tablosundaki damga.* kalemleridir (test karşılaştırır)
          when: (n) => (DAMGA_TUTAR.test(n) ? 16 : / 2027 (?:(?:yil\w*|de|da|icin|hangi|yeni|guncel|gecerli|resmi|tum|butun|vergi|mali|sinir\w*|ve) )*hadler\w* /.test(n) ? 5 : 0),
          strip: '2027 damga: KDV ve geçici vergi 1.011,10 · MUHSGK 1.201,20 · GV 1.520,50 · KV 2.052,60 · Üst sınır 37.218.933 TL',
          text: 'Maktu damga vergisi, 2027 (72 seri no.lu Damga Vergisi Kanunu Genel Tebliği, RG 31.12.2026): KDV (1 ve 2 No.lu) ve geçici vergi beyannamesi 1.011,10 TL, muhtasar ve prim hizmet beyannamesi (MUHSGK) 1.201,20 TL, yıllık gelir vergisi beyannamesi 1.520,50 TL, kurumlar vergisi beyannamesi 2.052,60 TL, SGK aylık prim ve hizmet belgesi 752,60 TL, bilanço 787,80 TL, gelir tablosu 376,00 TL. Kâğıt başına damga vergisi üst sınırı 37.218.933,00 TL\'dir.',
          keys: [['maktu damga', 14]] },
        { group: 'detay', id: 'yatirim_tesvik',
          strip: 'KVK 32/A: belgeli yatırımda katkı tutarına kadar indirimli KV · KDV (13/d) ve gümrük istisnası · Tasdik zorunlu',
          text: 'Yatırım teşviki (KVK md. 32/A): yatırım teşvik belgeli yatırımda, devletin vazgeçtiği vergi hak kazanılan yatırıma katkı tutarına ulaşıncaya kadar kurumlar vergisi indirimli oranla uygulanır; katkı oranı ve vergi indirimi belgeden okunur. Belge kapsamındaki makine teslimi KDV\'den (KDVK md. 13/d) ve ithalinde gümrük vergisinden istisnadır. Harcamalar 258\'de belge bazında izlenir, tamamlama vizesi yapılır; indirimli vergi YMM tasdikine tabidir ve asgari kurumlar vergisi etkisi ayrıca hesaplanır.',
          keys: [['yatirim tesvik', 16], ['tesvik belge', 14], ['32 a$', 8], ['investment incentive', 12]] },
        { group: 'detay', id: 'dijital_reklam',
          strip: 'Yurt dışı platform reklamı: KDV-2 ile %20 + KVK 30 %15 stopaj (MUHSGK) · Yerli kurum %0 · 760',
          mustCodes: ['760', '360'],
          text: 'Yurt dışı platforma internet reklamı ödemesi: hizmetten Türkiye\'de yararlanıldığı için %20 KDV sorumlu sıfatıyla KDV-2 ile beyan edilir (191 B / 360 A) ve ödendikten sonra indirilir. Dar mükellef kuruma ödemede KVK md. 30 uyarınca %15 stopaj kesilip MUHSGK ile beyan edilir; net ödemede bedel brüte tamamlanır. Tam mükellef kuruma ödemede stopaj %0\'dır. Gider 760\'a yazılır; çifte vergilendirmeyi önleme anlaşması ayrıca kontrol edilir.',
          keys: [['dijital reklam', 12], ['internet reklam', 12], ['google reklam', 12], ['google meta', 12], ['meta reklam', 12], ['facebook reklam', 12], ['reklam stopaj', 11], ['digital advertising', 10]] }
      ],
      keys: []
    },
    {
      id: 'kayit_detay',
      title: 'Dönem İçi Kayıtlar ve Temel Kavramlar',
      strip: 'Çek 101/103 · Kasa 197/397 · Peşin gider 180/280 · İskonto 611 · Hata 671/681 · Finansal kiralama 260/301',
      codes: '',
      steps: [],
      defaultParts: 'ana',
      parts: [
        { group: 'detay', id: 'rutin_beyan',
          strip: "KDV-2 25 · MUHSGK ve damga 26 · KDV-1 28 · GEKAP çeyrek sonu · Geçici 17 · Kurumlar Nisan · Çapraz kontrol",
          text: 'Rutin beyannameler: ayın 25\'inde KDV-2, 26\'sında MUHSGK ve damga, 28\'inde KDV-1; dört dönem geçici vergi (17 Mayıs, 17 Ağustos, 17 Kasım, 17 Şubat) ve Nisan\'da kurumlar vergisi verilir, süre tatile denk gelirse izleyen iş gününe kayar. Kontrol: 191/391 e-Fatura listeleri ve defterle, 360/361 bordro ve kira listesiyle, KDV matrahı 600 grubuyla karşılaştırılır; önceki aya göre fark açıklanır, ikinci kişi onaylar. Onaydan sonra tahakkuk fişi 360 hesapla eşleştirilir, ödeme takibi yapılır.',
          keys: [['rutin beyan', 14], ['hangi beyanname', 12], ['beyannameler', 9], ['beyanname takvim', 12], ['beyanname kontrol', 12], ['tax calendar', 11], ['which tax returns', 12], ['routine tax', 12]] },
        { group: 'detay', id: 'belge_akisi',
          strip: 'e-Fatura gelir → sipariş/onay → 740-770 (B), 191 (B)/320 (A) · Red 8 gün · Masraf 195/335 · Ay sonu 381',
          mustCodes: ['320', '191'],
          text: 'Fatura ve masraf akışı: e-Fatura sisteme düşer, vergi no, tevkifat ve KDV oranı kontrol edilir; sipariş ve teslimle eşleşir, bütçe sahibinin onayından sonra ilgili gider (B), 191 İndirilecek KDV (B) / 320 Satıcılar (A) kaydedilir. Ticari faturaya itiraz 8 gün içinde yapılır. Personel masrafı fiş ve onaylı formla gelir, avans 195 hesabından kapatılır, kalan 335 Personele Borçlar hesabına yazılır. Ay sonunda faturası gelmeyen hizmet 381 Gider Tahakkukları (A) ile döneme alınır; onayda bekleyen belgeler listelenip takip edilir.',
          keys: [['masraf belge', 14], ['fatura ve masraf', 14], ['belge akis', 14], ['fatura akis', 14], ['fatura onay', 11], ['belgelerinin sistem', 12], ['invoice approval', 11], ['invoice workflow', 11]] },
        { group: 'detay', id: 'arsiv',
          strip: 'Saklama: VUK md. 253 5 yıl · TTK md. 82 10 yıl · e-Belge elektronik saklanır · Fiş no–belge eşleşmesi',
          text: 'Tasnif ve arşiv: belgeler dönem, belge türü ve fiş numarasına göre sıralanır; her fişin dayanağı (fatura, sözleşme, dekont, beyanname tahakkuku) ekinde bulunur. VUK md. 253\'e göre defter ve belgeler izleyen yılbaşından başlayarak 5 yıl, TTK md. 82\'ye göre 10 yıl saklanır; amortisman ve devreden zarar gibi sonraki yılları etkileyen belgeler daha uzun tutulur. e-Fatura ve e-Defter elektronik ortamda, yedekli saklanır; kâğıt çıktı tek başına yetmez. Eksik belge listesi ay sonunda kapatılır.',
          keys: [['arsivle', 11], ['belge arsiv', 11], ['muhasebe arsiv', 11], ['tasnif', 11], ['belgeleri kac yil', 13], ['kac yil sakla', 13], ['document retention', 11], ['filing and archiv', 11]] },
        { group: 'detay', id: 'yatirim_258',
          strip: 'Harcama 258+191 (B)/320 (A) · Avans 259 · Faiz/kur farkı aktifleştirme yılı sonuna kadar maliyet · 252-253 (B)/258 (A)',
          mustCodes: ['258', '252|253', '320'],
          text: '258 Yapılmakta Olan Yatırımlar: tamamlanmamış yatırımın malzeme, işçilik ve montaj faturası proje bazında 258 (B), 191 İndirilecek KDV (B) / 320 Satıcılar (A) kaydedilir; yatırım avansı 259 Verilen Avanslar (B) / 102 (A) ile izlenip faturada kapatılır. Yatırım kredisinin faizi ve kur farkı, aktifleştirildiği hesap döneminin sonuna kadar maliyete eklenir; sonrası gider yazılır ya da maliyete alınır (163 ve 334 sıra no.lu VUK Tebliğleri). Varlık kullanıma hazır olunca 252, 253 veya ilgili hesap (B) / 258 (A) yapılır ve amortisman bununla başlar. 258\'de bekleyen tutara amortisman ayrılmaz, yeniden değerleme yapılmaz.',
          keys: [['yapilmakta olan yatirim', 14], ['258$', 10], ['259$', 8], ['aktiflestir', 9], ['yatirim hesap', 10], ['yatirim kredi', 10], ['montaj', 6], ['construction in progress', 12], ['capitaliz', 8]] },
        { group: 'ana', id: 'mizan_temel',
          strip: 'Mizan: borç = alacak · Ters bakiye taraması · Alt hesap ayrıntısı · 12 temel kavram · Bilanço anlık, gelir tablosu dönemlik',
          text: 'Mizan kontrolü: borç ve alacak toplamı eşit olmalı, ters bakiyeler (ör. 100 alacak, 120 alacak, 320 borç veremez) taranır, 191/391/360 beyannameyle, 102 ekstreyle, 335-361 bordroyla, stok sayımla karşılaştırılır, önceki aya göre olağandışı değişim açıklanır; ardından geçici ve kesin mizan alınır. Bilanço (1-5. sınıf) belirli tarihteki varlık ve kaynakları, gelir tablosu (6. sınıf) dönemin gelir ve giderini gösterir.',
          keys: [['mizan', 8], ['trial balance', 8], ['bilanco ve gelir tablosu', 10], ['bilanco ile gelir tablosu', 10], ['balance sheet and income', 9]] },
        { group: 'detay', id: 'temel_kavram',
          strip: '12 temel kavram: süreklilik, dönemsellik, maliyet esası, tutarlılık, ihtiyatlılık, önemlilik, özün önceliği...',
          text: 'Muhasebenin 12 temel kavramı (1 Sıra No.lu Muhasebe Sistemi Uygulama Genel Tebliği): sosyal sorumluluk, kişilik, işletmenin sürekliliği, dönemsellik, parayla ölçülme, maliyet esası, tarafsızlık ve belgelendirme, tutarlılık, tam açıklama, ihtiyatlılık, önemlilik ve özün önceliği. Örnek: peşin ödenen sigorta 180\'e alınıp aylara dağıtılır (dönemsellik); şüpheli alacağa karşılık ayrılır (ihtiyatlılık).',
          keys: [['temel kavram', 10], ['muhasebe ilkeleri', 9], ['muhasebe kavram', 9], ['ihtiyatlilik', 9], ['ozun onceligi', 10], ['accounting principles', 9]] },
        { group: 'detay', id: 'cek_senet',
          strip: 'Alınan çek 101 (B) / 120 (A) · Ciro 320 (B) / 101 (A) · Verilen çek 320 (B) / 103 (A) · Ödeme 103 (B) / 102 (A)',
          mustCodes: ['101', '103'],
          text: 'Çek ve senet: müşteriden alınan çek 101 (B) / 120 (A), tahsilde 102 (B) / 101 (A), satıcıya ciro edilirse 320 (B) / 101 (A) olur; işletmenin kendi verdiği çek 320 (B) / 103 (A), bankadan ödenince 103 (B) / 102 (A) kapatılır. Senette alınan 121, verilen 321 kullanılır. Karşılıksız çıkan çek 101\'den çıkarılıp 120\'ye, dava veya icraya geçilince 128\'e alınır; dönem sonunda portföy fiilen sayılır.',
          keys: [['cek ve senet', 11], ['cek senet', 10], ['cek kayd', 9], ['cek kayit', 9], ['alinan cek', 9], ['verilen cek', 9], ['senet kayit', 9], ['senet kayd', 9], ['ciro edilen', 9], ['karsiliksiz cek', 10], ['101$', 6], ['103$', 6], ['121$', 6], ['321$', 6]] },
        { group: 'detay', id: 'kasa',
          strip: 'Fazla 100 (B) / 397 (A) → 679 · Noksan 197 (B) / 100 (A) → 135 veya 689 KKEG · Şişkin kasa: 131 ve adat',
          mustCodes: ['100', '197', '397'],
          text: 'Kasa sayımı: fazla çıkan tutar 100 (B) / 397 Sayım ve Tesellüm Fazlaları (A), nedeni bulunamazsa 397 (B) / 679 (A); noksan 197 Sayım ve Tesellüm Noksanları (B) / 100 (A), sorumludan alınacaksa 135 (B), bulunamazsa 689 (B) ve KKEG\'dir. Gerçekte olmayan yüksek kasa bakiyesi ortağa verilmiş para sayılır: 131\'e aktarılır, adat faizi ve KDV faturası düzenlenir. Kasa sayımı haberi verilmeden yapılıp tutanağa bağlanır.',
          keys: [['kasa fazla', 10], ['kasa noksan', 10], ['kasa acig', 10], ['kasa sayim', 10], ['kasa sayma', 9], ['kasa yuksek', 10], ['kasa siskin', 10], ['kasada fazla', 9], ['kasa bakiye', 8], ['cash count', 9]] },
        { group: 'detay', id: 'pesin_tahakkuk',
          strip: 'Peşin gider 180/280 (B) → aylık 770 (B) / 180 (A) · Peşin gelir 380/480 · Gelir tahakkuku 181 · Gider tahakkuku 381',
          mustCodes: ['180', '380'],
          text: 'İki ayrı iş vardır. PEŞİN ÖDENEN (para çıktı, dönemi gelmedi): kira veya sigorta 180 Gelecek Aylara Ait Giderler (1 yılı aşan kısım 280) (B) / 102 (A), her ay 770 (B) / 180 (A) ile gidere atılır. Peşin tahsil edilen gelir 102 (B) / 380 (uzun vade 480) (A), dönemi gelince 380 (B) / 600 (A). TAHAKKUK (dönemi geldi, fatura veya para yok): faturası gelmeyen gider 770 (B) / 381 (A), henüz tahsil edilmeyen işlemiş gelir 181 (B) / 642 (A) ile tahakkuk eder.',
          keys: [['gelecek aylara ait', 10], ['pesin odenen gider', 10], ['pesin gider', 9], ['pesin odenen sigorta', 10], ['pesin odenen kira', 10], ['gelir tahakkuk', 9], ['gider tahakkuk', 8], ['faturasi gelmeyen', 9], ['faturasi gelmemis', 9], ['180$', 6], ['280$', 6], ['380$', 6], ['181$', 6], ['prepaid expense', 10], ['deferred income', 9]] },
        { group: 'detay', id: 'iskonto_prim',
          strip: 'Fatura altı iskonto KDV matrahına girmez · Dönem sonu primi: satıcı 611 + 191 (B) / 120 (A), alıcı 320 (B) / 602 + 391',
          mustCodes: ['611'],
          text: 'İskonto ve ciro primi: faturada gösterilen ticari iskonto KDV matrahına girmez (KDVK md. 25), alıcı stoku net bedelle kaydeder. Ay veya yıl sonunda hesaplanan ciro primi için faturayı alıcı düzenler: satıcıda 611 Satış İskontoları + 191 (B) / 120 (A), alıcıda 320 (B) / 602 Diğer Gelirler (ya da maliyetten düşüm) + 391 (A). TFRS 15\'te satıcı primi değişken bedel sayıp hasılattan düşer.',
          keys: [['iskonto', 7], ['ciro prim', 11], ['satis prim', 8], ['yil sonu prim', 9], ['611$', 6], ['volume rebate', 9], ['discount', 5]] },
        { group: 'detay', id: 'hata_duzeltme',
          strip: 'VUK 217: ters kayıt, silme yok · Kapalı dönem: düzeltme beyannamesi + 671/681 (681 KKEG) · TMS 8: geriye dönük',
          mustCodes: ['671|681'],
          text: 'Hata düzeltme: yevmiye kaydı silinmez, ters kayıt veya fark kaydıyla düzeltilir (VUK md. 217). Hata kapanmış yıla aitse defter açılmaz; vergi etkisi ilgili yılın düzeltme beyannamesiyle giderilir, cari yılda 681 Önceki Dönem Gider ve Zararları (B, KKEG) veya 671 Önceki Dönem Gelir ve Kârları (A) kullanılır. TFRS\'de TMS 8 gereği önemli hata geriye dönük düzeltilip karşılaştırmalı tablo yeniden düzenlenir; neden ve onay belgelenir.',
          keys: [['hata duzelt', 10], ['hatali kayit', 9], ['hatali kayd', 9], ['yanlis kayit', 9], ['yanlis kayd', 9], ['kapanmis donem', 10], ['kapali donem', 9], ['gecmis donem hata', 10], ['tms 8$', 9], ['681$', 6], ['671$', 6], ['error correction', 9], ['prior period error', 10]] },
        { group: 'detay', id: 'gider_pusulasi',
          strip: 'VUK 234: vergiden muaf esnaf ve belge veremeyenden alım, tüketici iadesi · 7 gün · GVK 94/13 stopaj',
          text: 'Gider pusulası (VUK md. 234): vergiden muaf esnaftan ve belge düzenleme zorunluluğu olmayan kişilerden alımda ve nihai tüketicinin iadesinde alıcı işletme düzenler, karşı tarafa imzalatır, fatura yerine geçer ve 7 gün içinde kesilir. Esnaf muaflığından yararlanana ödemede GVK md. 94/13 stopajı kesilip MUHSGK ile beyan edilir. Karşı taraf mükellefse gider pusulası kullanılmaz, fatura istenir.',
          keys: [['gider pusula', 12], ['expense voucher', 9]] },
        { group: 'detay', id: 'ozkaynak',
          strip: '500 Sermaye · 540 Yasal yedek (%5, sermayenin %20\'sine kadar) · 570 / 580 geçmiş yıl kârı-zararı · 590 / 591',
          mustCodes: ['540', '570'],
          text: 'Özkaynak: 500 Sermaye, 501 Ödenmemiş Sermaye (-), 540 Yasal Yedekler, 549 Özel Fonlar, 570 Geçmiş Yıllar Kârları, 580 Geçmiş Yıllar Zararları (-), 590/591 dönem net kârı veya zararından oluşur. Yıl başında 590 (B) / 570 (A), zararda 580 (B) / 591 (A) devredilir. TTK md. 519: yıllık kârın %5\'i ödenmiş sermayenin %20\'sine ulaşana kadar yasal yedek ayrılır; %5 kâr payından sonra dağıtılan kısmın %10\'u da eklenir.',
          keys: [['ozkaynak kalem', 10], ['oz kaynak kalem', 10], ['yasal yedek', 10], ['yedek akce', 9], ['gecmis yil kar', 10], ['gecmis yillar kar', 10], ['540$', 6], ['570$', 6], ['580$', 6], ['legal reserve', 9]] },
        { group: 'detay', id: 'finansal_kiralama',
          strip: 'VUK mük. 290: 260 + 302 (B) / 301-401 (A) · Taksit 301 (B) / 102 (A) · Faiz 780 (B) / 302 (A) · Amortisman 268',
          mustCodes: ['260', '301'],
          text: 'Finansal kiralama (VUK mük. md. 290): kiracı kullanım hakkını 260 Haklar (B), ertelenmiş faizi 302 (uzun vade 402) (B), toplam borcu 301/401 Finansal Kiralama İşlemlerinden Borçlar (A) olarak kaydeder. Taksitte 301 (B) / 102 (A), işleyen faiz 780 (B) / 302 (A) olur; hak 268 ile amortismana tabidir. Faaliyet kiralamasında VUK\'ta kira doğrudan 770 gideridir.',
          keys: [['finansal kiralama', 9], ['leasing', 8], ['301$', 6], ['302$', 6]] }
      ],
      keys: []
    },
    {
      id: 'bordro_detay',
      title: 'Bordro Hesaplamaları ve İşçilik Hakları',
      strip: 'İşçi %14+%1 · İşveren %21,75+%2 · Tavan 9 kat · Fazla mesai ×1,5 · İhbar 2-4-6-8 hafta · İzin 14-20-26 gün',
      codes: '',
      steps: [],
      defaultParts: 'ana',
      parts: [
        { group: 'ana', id: 'brut_net',
          // "İmalatta SGK işveren teşviki kaç puan?": puanlar bu maddededir
          when: (n) => (/ (imalat|uretim|uretic|sanayi|manufactur)/.test(n) && / (sgk|prim|primi\w*|sigorta|social security) /.test(n) && / (tesvik|puan|indirim|destek|incentive|discount)/.test(n) ? 13 : 0),
          strip: 'Net = brüt − SGK %14 − işsizlik %1 − GV − damga ‰7,59 · İşveren %23,75; Hazine desteğiyle %21,75, imalatta %18,75',
          mustCodes: ['335', '360', '361'],
          text: 'Brütten nete: brüt ücretten SGK işçi payı %14 ve işsizlik %1 düşülür, kalan matraha artan oranlı gelir vergisi (GVK md. 103; 2027 ücret dilimleri 240.000, 500.000, 1.900.000 ve 6.700.000 TL; %15-%40), brüt ücrete binde 7,59 damga vergisi uygulanır; asgari ücrete isabet eden vergi istisnadır. İşveren payı %21,75 SGK + %2 işsizlik = %23,75\'tir (7566 sayılı Kanun, RG 19.12.2025). Hazine teşviki (5510 md. 81/ı): primini süresinde ödeyen özel sektörde 2 puan (yük %21,75), imalatta 31.12.2027\'ye kadar 5 puan (%18,75; 12145 sayılı CK, RG 24.12.2026). Prim tavanı asgari ücretin 9 katıdır: 2027\'de 386.694 TL (2026: 297.270 TL). Kayıt 770 (B) / 335 + 360 + 361 (A). Netten brüte aynı hesap tersine çözülür.',
          keys: [['brutten net', 11], ['netten brut', 11], ['brut net', 9], ['net maas', 9], ['sgk prim oran', 11], ['prim orani', 8], ['sgk tavan', 9], ['isveren maliyet', 9], ['isveren pay', 8], ['gross to net', 10], ['sgk tesvik', 9], ['prim tesvik', 13], ['prim indirim', 13], ['5 puan sgk', 13], ['5 puanlik sgk', 13]] },
        { group: 'detay', id: 'asgari_ucret',
          strip: 'Asgari ücret 2026: net 28.075,50 / brüt 33.030 · 2027: net 36.521,10 / brüt 42.966 (RG 25.12.2026) · tavan 9 kat',
          mustCodes: ['335', '361'],
          text: 'Asgari ücret: 2026\'da brüt 33.030 TL, net 28.075,50 TL. 1.1.2027\'den itibaren brüt 42.966 TL, net 36.521,10 TL\'dir (Asgari Ücret Tespit Komisyonu Kararı, RG 25.12.2026/33471); artış yaklaşık %30\'dur. Net = brüt − SGK işçi payı %14 − işsizlik %1; gelir ve damga vergisi istisnadır. 2027 işveren maliyeti teşviksiz %23,75 ile yaklaşık 53.170 TL, prim tavanı 9 katı olan 386.694 TL\'dir. İşverene 2.270 TL destek yalnızca Komisyonun önerisidir; yasal düzenlemeyle kesinleşir, o güne kadar maliyetten düşülmez. Kayıt 770/720 (B) / 335 + 361 (A).',
          keys: [['asgari ucret', 14], ['minimum wage', 14]] },
        { group: 'detay', id: 'fazla_mesai',
          strip: '45 saat üstü × 1,5 · Saat ücreti = brüt / 225 · Yılda en çok 270 saat, onay · Hafta tatili ve bayram ayrıca',
          mustCodes: ['770|720'],
          text: 'Fazla mesai (4857 sayılı İş Kanunu md. 41): haftalık 45 saati aşan çalışma, saat ücretinin %50 zamlısıyla ödenir. Saat ücreti aylık brüt / 225\'tir; 1 saat fazla mesai = brüt / 225 × 1,5. Yıllık üst sınır 270 saattir ve işçinin yazılı onayı alınır; ücret yerine 1 saat için 1,5 saat serbest zaman verilebilir. Tutar SGK primine, gelir vergisine ve damga vergisine tabidir, 770/720\'ye yazılır; bordro puantajla karşılaştırılır.',
          keys: [['fazla mesai', 11], ['fazla calisma', 10], ['overtime', 10]] },
        { group: 'detay', id: 'ihbar_cikis',
          strip: 'İhbar 2/4/6/8 hafta: GV + damga var, SGK yok · Kıdem: yalnız damga (tavana kadar) · Kullanılmayan izin: ücret gibi',
          mustCodes: ['335', '360'],
          text: 'İşten çıkış: ihbar süresi 6 aydan az kıdemde 2, 1,5 yıla kadar 4, 3 yıla kadar 6, 3 yıldan fazlada 8 haftadır (4857 md. 17); ihbar tazminatından gelir ve damga vergisi kesilir, SGK primi kesilmez. Kıdem tazminatında tavana kadar yalnız damga vergisi kesilir. Kullanılmayan izin ücreti primli ve vergilidir. Tahakkuk 770 (B) / 335 + 360 (A); SGK çıkışı 10 gün içinde bildirilir, çıkış kodu ile fesih nedeni uyumlu olmalıdır.',
          keys: [['ihbar taz', 11], ['ihbar sure', 10], ['isten cikis', 10], ['isten cikar', 9], ['isten ayrilan', 9], ['notice pay', 9], ['severance and notice', 9]] },
        { group: 'detay', id: 'yillik_izin',
          strip: 'İzin: 1-5 yıl 14, 5-15 yıl 20, 15+ yıl 26 gün · İzin ücreti prim ve vergiye tabi · Karşılık 379 (VUK\'ta KKEG)',
          mustCodes: ['379'],
          text: 'Yıllık izin (4857 md. 53): 1-5 yıl (5 dahil) 14, 5-15 yıl arası 20, 15 yıl ve üzeri 26 iş günüdür; 18 yaş altı ve 50 yaş üstünde en az 20 gündür. İzin ücreti normal ücret gibi SGK primine ve vergiye tabidir; kullanılmayan izin çıkışta son ücretten ödenir. Dönem sonunda günlük brüt × kalan gün ile 770 (B) / 379 (A) karşılık ayrılır, VUK\'ta fiilen ödenene kadar KKEG\'dir.',
          keys: [['yillik izin', 10], ['izin ucret', 10], ['izin gun', 9], ['annual leave', 10]] },
        { group: 'detay', id: 'huzur_hakki',
          strip: 'Huzur hakkı ücrettir (GVK 61): artan oranlı stopaj + damga binde 7,59 · 770 (B) / 336 + 360 (A) · 4/a primi yok',
          mustCodes: ['770', '360'],
          text: 'Huzur hakkı: yönetim kurulu üyesine veya müdüre genel kurul kararıyla ödenir ve ücret sayılır (GVK md. 61); artan oranlı gelir vergisi stopajı ve binde 7,59 damga vergisi kesilip MUHSGK ile beyan edilir. Kayıt 770 (B) / 336 veya 331 + 360 (A) olur, şirkette gider yazılır. Yalnızca huzur hakkı için 4/a primi doğmaz; tutar emsale göre aşırıysa transfer fiyatlandırması açısından eleştirilebilir.',
          keys: [['huzur hakki', 12], ['board fee', 9], ['attendance fee', 9]] }
      ],
      keys: []
    },
    {
      id: 'denetim_tfrs',
      title: 'Bağımsız Denetim ve TFRS Uygulamaları',
      strip: 'Denetim 2026: 500 mn / 1 mlr / 150 · Önemlilik BDS 320 · Karşılık TMS 37 · Beklenen zarar TFRS 9 · TFRS 10',
      codes: '',
      steps: [],
      defaultParts: 'ana',
      parts: [
        { group: 'ana', id: 'denetim_kapsam',
          strip: '2026 (11066 s. CK, RG 17.03.2026): aktif 500 mn · satış 1 mlr TL · 150 çalışan · en az ikisi, art arda 2 hesap dönemi',
          text: 'Bağımsız denetim kapsamı (TTK md. 397; 6434 sayılı CK, 11066 sayılı CK ile değişik, RG 17.03.2026): genel ölçütlere tabi şirket, aktif toplamı 500 milyon TL, yıllık net satış hasılatı 1 milyar TL ve 150 çalışan ölçütlerinden en az ikisini art arda iki hesap döneminde aşarsa izleyen dönemden itibaren denetime tabidir (1.1.2026 ve sonrası dönemler). Sermaye piyasası, banka ve sigorta gibi listedeki şirketlerde ayrı ölçüt vardır; bağlı ortaklık ve iştirak tutarları birlikte dikkate alınır.',
          keys: [['bagimsiz denetime tabi', 12], ['hangi sirketler tabi', 8], ['denetime hangi', 9], ['denetim esik', 9], ['denetim sinir', 9], ['bagimsiz denetim kapsam', 10]] },
        { group: 'detay', id: 'denetim_teknik',
          strip: 'BDS 320 önemlilik · BDS 500 kanıt: inceleme, doğrulama, yeniden hesaplama, analitik · BDS 240 hile: baskı, fırsat, gerekçe',
          text: 'Denetim yaklaşımı: önemlilik (BDS 320) vergi öncesi kâr, hasılat veya aktif gibi bir ölçütün belirli yüzdesiyle, performans önemliliği daha düşük belirlenir. Yeterli ve uygun kanıt (BDS 500) belge inceleme, fiziki sayım, dış doğrulama (BDS 505), yeniden hesaplama ve analitik incelemeyle toplanır; dış kaynaklı kanıt daha güvenilirdir. Hile riskinde (BDS 240) baskı, fırsat ve gerekçe aranır; manuel ve ay sonu yevmiye kayıtları, tahminler ve olağandışı işlemler test edilir.',
          keys: [['onemlilik', 8], ['denetim kanit', 11], ['hile', 8], ['hileli', 9], ['materiality', 8], ['audit evidence', 10], ['fraud', 9], ['bds ', 7], ['denetim yaklasim', 8]] },
        { group: 'detay', id: 'tms37',
          strip: 'TMS 37: geçmiş olay + çıkış muhtemel (> %50) + güvenilir ölçüm → 654 (B) / 379-479 (A) · VUK KKEG · Aksi: dipnot',
          mustCodes: ['654', '379|479'],
          text: 'Karşılıklar (TMS 37): geçmiş olaydan doğan mevcut yükümlülük varsa, kaynak çıkışı muhtemelse (%50\'den fazla) ve tutar güvenilir ölçülebiliyorsa karşılık ayrılır: 654 (B) / 379 veya 479 (A). Avukat görüşüyle kaybı muhtemel dava buna örnektir; olasılık düşükse şarta bağlı yükümlülük olarak dipnotta açıklanır. VUK\'ta dava karşılığı kesinleşip ödenene kadar KKEG\'dir (950/951), TFRS\'de ertelenmiş vergi varlığı doğurur.',
          keys: [['tms 37', 11], ['ias 37', 11], ['dava karsilig', 11], ['karsiliklar ne zaman', 9], ['sarta bagli', 10], ['contingent liab', 10], ['479$', 6]] },
        { group: 'detay', id: 'tfrs9',
          strip: 'TFRS 9: 12 aylık → ömür boyu, matris · VUK 323: dava, icra, küçük alacak, 128 · 654 (B) / 129 (A) · Fark: ertelenmiş vergi',
          mustCodes: ['128', '654', '129'],
          text: 'Beklenen kredi zararı (TFRS 9): zarar gerçekleşmeden karşılık ayrılır. Riski artmayan alacakta 12 aylık, riski önemli artan ve temerrütteki alacakta ömür boyu zarar hesaplanır; ticari alacakta yaşlandırma dilimi × zarar oranı matrisi kullanılır (1.000.000 TL × %2 = 20.000 TL). VUK md. 323 dava veya icra ister; protestoya ya da birden fazla yazılı isteğe rağmen ödenmeyen, yıllık haddi aşmayan küçük alacakta bu şart aranmaz. Alacak 128 Şüpheli Ticari Alacaklar\'a (B) alınır, şartın oluştuğu yılda 654 Karşılık Giderleri (B) / 129 Şüpheli Ticari Alacaklar Karşılığı (A) yazılır. TFRS karşılığının VUK\'u aşan kısmı KKEG\'dir (950/951) ve indirilebilir geçici farktır: 20.000 × %25 = 5.000 TL ertelenmiş vergi varlığı.',
          keys: [['tfrs 9$', 11], ['ifrs 9$', 11], ['ufrs 9$', 11], ['beklenen kredi', 12], ['beklenen zarar', 10], ['expected credit loss', 12], ['ecl$', 11], ['karsilik matris', 10]] },
        { group: 'detay', id: 'tfrs18',
          // "Yönetime finansal tablo sunumu yaptınız mı?" deneyim sorusudur; bu madde ancak standart ya da değişiklik sorulunca açılır
          when: (n) => (/ finansal tablo\w* sunum/.test(n) && / (tfrs|ufrs|ifrs|tms|standart\w*|degis\w*|2027) /.test(n) ? 12 : 0),
          strip: 'TFRS 18 (1.1.2027): esas faaliyet · yatırım · finansman bölümleri → esas faaliyet kârı, finansman ve vergi öncesi kâr',
          text: 'TFRS 18 (RG 08.05.2025; 1.1.2027 ve sonrasında başlayan dönemler) TMS 1\'in yerini alır: net kârı değil sunumunu değiştirir, önceki dönem de aynı düzenle verilir. Gelir ve giderler esas faaliyet, yatırım, finansman, vergi ve durdurulan faaliyet bölümlerine ayrılır; zorunlu iki yeni ara toplam esas faaliyet kârı ile finansman ve vergi öncesi kârdır. Mevduat faizi ve iştirak payı yatırıma, kredi faizi finansmana, diğer bölümlere girmeyen kalem esas faaliyete yazılır. Düzeltilmiş FAVÖK gibi yönetimin tanımladığı performans ölçütleri tek dipnotta hesabı, mutabakatı ve vergi etkisiyle açıklanır. TDHP kaydı değişmez: 642 Faiz Gelirleri ve 780 Finansman Giderleri gibi hesaplar bu bölümlere eşleştirilir.',
          keys: [['tfrs 18$', 12], ['ifrs 18$', 12], ['ufrs 18$', 12], ['tms 1$', 9], ['ias 1$', 9], ['yonetimin tanimladigi performans olcut', 11], ['esas faaliyet kari', 9], ['finansman ve vergi oncesi kar', 11], ['finansal tablolarin sunulus', 10], ['finansal tablolarda sunum', 10], ['management defined performance', 12], ['mpm$', 9], ['mpms$', 9], ['presentation of financial statement', 10]] },
        { group: 'detay', id: 'tms10',
          when: (n) => (/ (iflas|konkordato|yangin|dava)\w* /.test(n) && / (31 aralik|bilanco|donem sonu|yil sonu)/.test(n) && / (sonra|ocak|subat|duzelt)\w* /.test(n) ? 12 : 0),
          strip: 'TMS 10: durum 31 Aralık\'ta vardıysa kayda al (654/129, 379, 158) · Sonradan doğduysa yalnız dipnot · Kâr payı borç yazılmaz',
          mustCodes: ['654', '129'],
          text: 'Raporlama döneminden sonraki olaylar (TMS 10): bilanço tarihi ile tabloların yayım için onaylandığı gün arasındaki olaylar ikiye ayrılır. Düzeltme gerektiren olay 31 Aralık\'ta var olan durumu kanıtlar ve o yılın kaydına yansıtılır: müşterinin iflası (654 B / 129 A), sonuçlanan dava (654 B / 379 A), maliyetinin altında satılan stok (654 B / 158 A), bulunan hata. Düzeltme gerektirmeyen olay sonradan doğar: yangın, kur veya piyasa değeri düşüşü, sonradan ilan edilen kâr payı; kaydedilmez, önemliyse niteliği ve tahmini tutarı dipnotta açıklanır. Süreklilik varsayımı bozulduysa tablolar bu esasla hazırlanmaz. VUK\'ta karşılık yine kendi yılının şartına bağlıdır: ocakta açılan dava önceki yıla gider yazdırmaz.',
          keys: [['tms 10$', 12], ['ias 10$', 12], ['raporlama doneminden sonra', 12], ['raporlama tarihinden sonra', 12], ['bilanco tarihinden sonra', 12], ['bilanco gununden sonra', 11], ['duzeltme gerektiren olay', 12], ['duzeltme gerektirmeyen', 12], ['subsequent event', 12], ['events after the reporting', 12], ['after the balance sheet date', 11], ['adjusting event', 12]] },
        { group: 'detay', id: 'konsolidasyon',
          strip: 'TFRS 10 kontrol → tam konsolidasyon · Eliminasyon: 120/320, 600/620, stokta kalan kâr · TMS 28 özkaynak yöntemi',
          text: 'Konsolidasyon (TFRS 10): kontrol edilen bağlı ortaklık tam konsolide edilir; aynı politika ve tarihle hazırlanan tablolar satır satır toplanır. Yatırım tutarı ile özkaynak karşılıklı silinir, grup içi alacak-borç (120/320), satış-maliyet (600/620), kâr payı ve stokta kalan gerçekleşmemiş kâr elimine edilir; kontrol gücü olmayan pay ve şerefiye (TFRS 3) ayrıca gösterilir. Önemli etki (%20-50) varsa özkaynak yöntemi (TMS 28) uygulanır; grup içi bakiyeler kapanıştan önce mutabık kılınır.',
          keys: [['konsolid', 10], ['grup ici islem', 11], ['elimin', 10], ['consolidat', 10], ['intercompany', 10], ['tfrs 10$', 10], ['tms 28$', 10], ['ozkaynak yontemi', 10]] },
        { group: 'detay', id: 'tms21',
          strip: 'TMS 21: parasal kalem kapanış kuru → kâr/zarar · Parasal olmayan işlem kuru · Yabancı işletme çevrimi → özkaynakta',
          text: 'Kur etkileri (TMS 21): işlem, işlem günü kuruyla kaydedilir. Dönem sonunda parasal kalemler (banka, alacak, borç) kapanış kuruyla değerlenip fark kâr veya zarara yazılır; stok, sabit kıymet ve avans gibi parasal olmayan kalemler tarihi kurla kalır. Yabancı işletmenin tablosunda varlık ve borç kapanış, gelir ve gider ortalama kurla çevrilir, çevrim farkı diğer kapsamlı gelirde birikir. VUK\'ta TCMB kuru ve md. 280 uygulanır.',
          keys: [['tms 21', 12], ['ias 21', 12], ['parasal kalem', 9], ['parasal olmayan', 9], ['cevrim farki', 11], ['fonksiyonel para', 10], ['functional currency', 10]] }
      ],
      keys: []
    },
    {
      id: 'maliyet_butce',
      title: 'Maliyet Muhasebesi, Başabaş ve Bütçe',
      strip: 'Başabaş = sabit gider / (fiyat − birim değişken) · VUK 275 tam maliyet · Bütçe-fiili sapma · 13 haftalık nakit tahmini',
      codes: '',
      steps: [],
      defaultParts: 'ana',
      noCheck: true, // mevzuat değil: Google aramalı mevzuat kontrolüne girmez
      parts: [
        { group: 'ana', id: 'maliyet_yontem',
          strip: 'Tam / değişken / standart maliyet · Sipariş ve safha · VUK 275 ve TMS 2 tam maliyet ister · 7/A: 710-720-730 → 151',
          mustCodes: ['710', '720', '730'],
          text: 'Maliyet yöntemleri: kapsamına göre tam, normal ve değişken; zamanına göre fiili ve standart; üretim biçimine göre sipariş ve safha maliyetidir. VUK md. 275 ve TMS 2 dış raporlamada genel üretim giderinden pay verilen maliyeti ister; değişken maliyet yalnız iç karar içindir. 7/A\'da 710, 720 ve 730 toplanıp 151\'e aktarılır. Sabit gider üretimle değişmez (kira), değişken gider miktarla artar (hammadde); standart ile fiili fark fiyat ve miktar sapmasına ayrılır.',
          keys: [['maliyet yontem', 11], ['maliyetleme', 9], ['sabit maliyet', 10], ['degisken maliyet', 10], ['standart maliyet', 11], ['siparis maliyet', 10], ['safha maliyet', 10], ['cost accounting method', 9], ['variable cost', 9]] },
        { group: 'detay', id: 'basabas',
          strip: 'Başabaş miktarı = sabit gider / (fiyat − birim değişken gider) · Tutar = sabit gider / katkı payı oranı',
          text: 'Başabaş noktası: miktar = sabit gider / (birim satış fiyatı − birim değişken gider); tutar = sabit gider / katkı payı oranı. Örnek: sabit gider 100.000 TL, fiyat 50 TL, birim değişken gider 30 TL ise başabaş 100.000 / 20 = 5.000 adettir, 250.000 TL satış demektir. Hedef kâr eklenecekse paya yazılır; fiyat, hacim ve gider değişimi için duyarlılık analizi yapılır.',
          keys: [['basabas', 11], ['basa bas', 11], ['katki pay', 10], ['break even', 11], ['contribution margin', 10]] },
        { group: 'detay', id: 'butce',
          strip: 'Satış → üretim → satın alma → personel ve gider → yatırım → nakit bütçesi · Aylık bütçe-fiili sapma, eşik üstü açıklama',
          text: 'Bütçe hazırlama: hedef ve varsayımlar (kur, enflasyon, ücret artışı) belirlenir; satış bütçesinden üretim, satın alma, personel ve gider bütçeleri, ardından yatırım ve nakit bütçesi türetilir; proforma gelir tablosu ve bilanço çıkarılıp onaylanır. Her ay fiili ile karşılaştırılır, sapma fiyat ve miktar etkisine ayrılır, eşik üstü fark sorumlu birimle açıklanır ve yıl sonu tahmini güncellenir.',
          keys: [['butce hazirla', 11], ['butce sureci', 10], ['butceleme', 10], ['butce nasil', 9], ['budget prepar', 10], ['prepare a budget', 10], ['budgeting', 9]] },
        { group: 'detay', id: 'nakit_tahmin',
          strip: '13 haftalık nakit tahmini: açılış + tahsilat − ödeme · Vergi günleri 25-26-28 · Haftalık sapma · Alt sınır ve kredi planı',
          text: 'Nakit akış tahmini: açılış banka bakiyesine 120 yaşlandırmasından beklenen tahsilat eklenir; 320 vadeleri, bordro, SGK, kredi taksiti ve vergi günleri (25\'i KDV-2, 26\'sı MUHSGK, 28\'i KDV-1) düşülür. Genelde 13 haftalık kayan tablo kullanılır, her hafta fiili ile karşılaştırılıp güncellenir. Asgari nakit sınırının altına inilecek hafta önceden görülür; tahsilat hızlandırılır, ödeme vadesi veya kredi planlanır.',
          keys: [['nakit akis tahmin', 12], ['nakit tahmin', 12], ['nakit projeksiyon', 11], ['nakit planla', 10], ['nakit butce', 10], ['cash flow forecast', 12], ['cash forecast', 11]] }
      ],
      keys: []
    },
    {
      // Enerji üretimi (24.12.2026): RES/GES lisanslı üretim şirketi. Yalnız soruyla eşleşen alt madde gider (when: bağlam + konu birlikte aranır)
      id: 'enerji_uretim',
      title: 'Enerji Üretimi (RES/GES) Muhasebesi',
      strip: 'EPİAŞ satışı 181/600 → 120/391 · RES katkı payı 740/381 · Santral 258 → 253 · 10 yıl amortisman · ÖTV yok',
      codes: '',
      steps: [],
      defaultParts: 'ana',
      parts: [
        { group: 'ana', id: 'genel',
          strip: 'EPİAŞ satışı 181/600 → 120/391 · RES katkı payı 740/381 · Santral 258 → 253 · 10 yıl amortisman · ÖTV yok',
          mustCodes: ['600', '258'],
          text: 'Enerji üretim şirketinde muhasebenin farkı: satış saatlik ölçülür, aylık EPİAŞ uzlaştırmasıyla 600 Yurt İçi Satışlar (A) kaydına döner; YEKDEM fiyatı, dengesizlik ve TEİAŞ bedelleri geliri ve maliyeti değiştirir. Santral yatırımı 258 Yapılmakta Olan Yatırımlar (B) hesabında proje bazında izlenir, geçici kabulde aktifleştirilir. Her santral ayrı masraf merkezi olarak takip edilir; üretim (MWh), uzlaştırma bildirimi ve fatura her ay birbiriyle karşılaştırılır.',
          when: (n) => (ENERJI_CTX.test(n) && / (muhasebe\w*|finans\w*|maliyet\w*|mizan\w*|mutabakat\w*|kapanis\w*|accounting) /.test(n) ? 9 : 0), keys: [['enerji muhasebe', 9]] },
        { group: 'vergi', id: 'beyanname',
          strip: 'RES/GES: KDV-1 28 · KDV-2 25 · MUHSGK ve damga 26 · Geçici 17 · Kurumlar Nisan · ÖTV yok · Tüketim vergisi 20',
          text: 'Enerji üretim şirketinde beyannameler: her ay KDV-1 (28\'i), KDV-2 (25\'i), MUHSGK ve sürekli damga (26\'sı), dört dönem geçici vergi (17 Mayıs, 17 Ağustos, 17 Kasım, 17 Şubat) ve Nisan\'da kurumlar vergisi. ÖTV (I) sayılı liste akaryakıt ve doğal gaz içindir; rüzgâr ve güneş santrali elektrik satışı için ÖTV beyannamesi vermez. Elektrik ve Havagazı Tüketim Vergisi (2464 sayılı Kanun md. 34-39) yalnız son tüketiciye satan tedarikçide doğar: sanayide %1, diğerinde %5, tahsilatı izleyen ayın 20\'sine kadar belediyeye. Binde 15 lisans harcı yalnız hidrolik santraller içindir.',
          forbid: [{ label: 'Rüzgâr/güneş santrali elektrik satışı için ÖTV beyannamesi verir deniyor', re: /(rüzg[aâ]r|güneş|res|ges)[^.]{0,60}ötv beyannamesi (verir|verilir|vermek zorunda)/i }],
          when: (n) => (ENERJI_CTX.test(n) && / (beyan\w*|hangi vergi\w*|vergi takvim\w*|vergisel|otv|tuketim vergi\w*|tax return\w*) /.test(n) ? 18 : 0),
          keys: [['elektrik ve havagazi tuketim', 16], ['elektrik tuketim vergi', 16], ['uretim lisans harc', 14]] },
        { group: 'gelir', id: 'epias',
          strip: 'Ay sonu 181 (B)/600 (A) · Kesin uzlaştırmada 120 (B)/181 (A), 391 (A) %20 · Fatura 7 gün · Dengesizlik 740/191/320',
          mustCodes: ['600', '391', '120'],
          text: 'EPİAŞ\'a elektrik satışı: ay sonunda uzlaştırma verisiyle 181 Gelir Tahakkukları (B) / 600 Yurt İçi Satışlar (A); kesin uzlaştırmada 120 (B) / 181 (A) ve 391 Hesaplanan KDV (A) %20 ile fatura kesilir. GİB özelgesine göre KDV nihai bedelin belirlendiği tarihte doğar, fatura 7 gün içinde düzenlenir; kurumlar vergisinde de aynı tarih esas alındığından Aralık tahakkukunun vergi dönemi ayrıca kontrol edilir. Avans tahsilatı 102 (B) / 340 Alınan Sipariş Avansları (A) ile izlenip faturada kapatılır. EPİAŞ\'ın iade faturası 610 (B), dengesizlik ve piyasa işletim bedeli 740 (B), 191 (B) / 320 (A) kaydedilir.',
          when: (n) => (ENERJI_CTX.test(n) && / (uzlastirma\w*|dengesizlik\w*|satis\w*|sat[ai]\w*|gelir\w*|hasilat\w*|piyasa takas|ptf|gun oncesi|settlement|imbalance|revenue) /.test(n) ? 14 : 0),
          keys: [['epias', 10], ['dengesizlik', 10], ['piyasa takas', 9], ['ptf$', 9], ['gun oncesi piyasa', 10], ['elektrik sat', 9]] },
        { group: 'gelir', id: 'yekdem',
          strip: 'YEKDEM: işletmeye girişten itibaren 10 yıl · Fiyat her ay güncellenir · Destek dahil bedele %20 KDV · Gelir 600 (A)',
          mustCodes: ['600'],
          text: 'YEKDEM (5346 sayılı Kanun): 31.12.2030\'a kadar işletmeye giren lisanslı santral, giriş tarihinden itibaren 10 yıl destekli fiyattan yararlanır; yeni santrallerde fiyat TL olup her ay güncellenir, yerli aksam ilavesi 5 yıl sürer. Ertesi yıl için başvuru 30 Kasım\'a kadar yapılır. Destek dahil toplam bedel üzerinden %20 KDV hesaplanır (GİB özelgesi) ve gelir 600 Yurt İçi Satışlar (A) hesabında alt kırılımla izlenir. Süresi biten santral elektriğini piyasa takas fiyatından ya da ikili anlaşmayla satar; gelir bütçesi buna göre yenilenir.',
          keys: [['yekdem', 18], ['yek destek', 16], ['yerli aksam', 14], ['feed in tariff', 14]] },
        { group: 'gider', id: 'katki_payi',
          strip: 'RES katkı payı: dönem 740 (B)/381 (A) · Ocak TEİAŞ faturası 381 (B), 191 (B)/320 (A) · TÜFE ile güncellenir',
          mustCodes: ['740', '381'],
          text: 'RES katkı payı: kapasite yarışmasında kWh başına taahhüt edilen bedel TÜFE ile güncellenir, önceki yılın üretimi için Ocak ayında TEİAŞ tarafından faturalanır. Dönemsellik gereği her dönem üretim × birim bedel kadar 740 Hizmet Üretim Maliyeti (B) / 381 Gider Tahakkukları (A) kaydedilir; fatura gelince 381 (B), 191 (B) / 320 (A) ile kapatılır, fark 740\'a alınır. İletim sistem kullanım bedeli ve türbin bakım sözleşmesi de faturası gecikirse aynı yolla tahakkuk ettirilir.',
          when: (n) => (ENERJI_CTX.test(n) && / (katki pay\w*|sistem kullanim\w*|iletim bedel\w*|bakim sozlesme\w*|gider tahakkuk\w*) /.test(n) ? 16 : 0),
          keys: [['res katki pay', 18], ['teias', 9]] },
        { group: 'yatirim', id: 'santral',
          strip: '258 (B) proje bazında · Geçici kabulde 253 (B)/258 (A) · RES ve GES 10 yıl, %10 · 740 (B)/257 (A)',
          mustCodes: ['258', '253', '257'],
          text: 'Santral yatırımı: türbin, panel, trafo, kablo ve montaj 258 Yapılmakta Olan Yatırımlar (B) hesabında proje bazında toplanır; yatırım kredisinin faizi ve kur farkı aktifleştirildiği yılın sonuna kadar maliyete eklenir. Geçici kabulle 253 Tesis, Makine ve Cihazlar (B) / 258 (A) yapılır. VUK 333 sıra no.lu Tebliğ listesinde rüzgâr ve güneş santrali 10 yıl ve %10 oranla itfa edilir: 740 (B) / 257 Birikmiş Amortismanlar (A). TFRS\'de ise beklenen kullanım süresi esas alınır; süre farkı ertelenmiş vergi doğurur.',
          when: (n) => (ENERJI_CTX.test(n) && / (amortisman\w*|aktiflestir\w*|yatirim\w*|gecici kabul\w*|faydali omur\w*|sabit kiymet\w*|258|253|depreciation|capitali[sz]\w*|useful life) /.test(n) ? 18 : 0),
          keys: [['turbin', 8], ['gunes panel', 8]] },
        { group: 'yatirim', id: 'lisans',
          strip: 'Lisans alma bedeli 260 Haklar (B) · Yıllık lisans bedeli 740 (B): brüt üretim × 0,015 kuruş/kWh · İtfa 268 (A)',
          mustCodes: ['260', '268', '740'],
          text: 'Elektrik üretim lisansı: EPDK\'ya ödenen lisans alma bedeli birden çok yıla yarar sağladığı için 260 Haklar (B) / 102 (A) kaydedilir ve 740 (B) / 268 Birikmiş Amortismanlar (A) ile itfa edilir; süre VUK amortisman listesinden teyit edilir. Üretim lisansı en az 10, en çok 49 yıl için verilir. Yıllık lisans bedeli ise dönem gideridir: iç tüketim dahil brüt üretimin kWh\'ı başına 0,015 kuruş (2026) hesaplanır, dönem sonunda 740 (B) / 381 (A) tahakkuk ettirilir.',
          when: (n) => (/ ((uretim|elektrik|epdk\w*|santral\w*|res|ges|yillik) (on ?)?lisans\w*|on ?lisans bedel\w*) /.test(n) && / (bedel\w*|hesap\w*|hesab\w*|kayd\w*|kayit\w*|muhasebe\w*|gider\w*|amortisman\w*) /.test(n) && !/ (harc\w*|mezun\w*) /.test(n) ? 20 : 0), keys: [['epdk lisans', 14]] },
        { group: 'yatirim', id: 'tesvik_vergi',
          strip: 'KVK 32/A indirimli KV · KVK 32/8 1 puan: sanayi sicil şart · Finansman gideri %10 KKEG · Asgari KV %10',
          text: 'Enerji üretiminde kurumlar vergisi: yatırım teşvik belgeli santralde indirimli oran (KVK md. 32/A) yatırıma katkı tutarına kadar uygulanır, belge kapsamındaki makine KDV\'den istisnadır. Üretim kazancındaki 1 puan indirim (KVK md. 32/8) üretim lisansı, sanayi sicil belgesi ve fiilî üretim teyit edilerek kullanılır. Yabancı kaynak özkaynağı aşarsa aşan kısma düşen finansman giderinin %10\'u KKEG\'dir; santral maliyetine giren faiz hariçtir. %10 asgari kurumlar vergisi ayrıca hesaplanır. Damga istisnası iki dayanakla aranır: teşvik belgesi kapsamındaki kâğıtlar (488 sayılı Kanun, tablo 2, IV/43) ve lisanslı santralin yatırım dönemi kâğıtları (6446 geçici md. 4, süresi kontrol edilir).',
          when: (n) => (ENERJI_CTX.test(n) && / (tesvik\w*|kurumlar vergi\w*|indirimli\w*|istisna\w*|sanayi sicil|incentive\w*|corporate tax) /.test(n) && !/ (beyanname\w*) /.test(n) ? 18 : 0), keys: [['enerji yatirim tesvik', 14]] },
        { group: 'yatirim', id: 'saha',
          strip: 'Saha kirası 180/280 → 740 · Gerçek kişiye kirada %20 stopaj · TFRS 16 kullanım hakkı · Sökme karşılığı TMS 37',
          mustCodes: ['180|280', '740'],
          text: 'Santral sahası: peşin ödenen irtifak, orman izni ve arazi kirası 180 Gelecek Aylara Ait Giderler veya 280 Gelecek Yıllara Ait Giderler (B) hesabına alınır, dönemi geldikçe 740 (B) kaydıyla giderleştirilir; gerçek kişiye ödenen kirada %20 stopaj MUHSGK ile beyan edilir. TFRS 16\'da uzun süreli arazi kirası kullanım hakkı varlığı olur. Lisans sonunda sahayı eski hâline getirme yükümlülüğü TFRS\'de bugünkü değeriyle varlık maliyetine ve TMS 37 karşılığına yazılır; VUK\'ta bu karşılık gider kabul edilmez.',
          when: (n) => (ENERJI_CTX.test(n) && / (arazi\w*|saha\w*|irtifak\w*|orman\w*|kira\w*|sokum\w*|sokme\w*|decommission\w*) /.test(n) ? 16 : 0), keys: [['sokum maliyet', 9], ['sokme yukumlulug', 9]] }
      ],
      keys: []
    },
    {
      id: 'dynamics365',
      title: 'Microsoft Dynamics 365 ile Muhasebe',
      strip: 'Sipariş–giriş–fatura eşleştirme · Onay akışı · Banka mutabakatı · Kur değerleme · Amortisman önerisi · Dönem kapanışı',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Üçlü eşleştirme, onay iş akışı, finansal boyut, banka mutabakatı, dönem kapanışı çalışma alanı, alt defter–mizan kontrolü',
      noCheck: true, // mevzuat değil: Google aramalı mevzuat kontrolüne girmez
      steps: [
        'Dynamics 365 deneyimi CV\'de yoksa bunu açıkça söyle, deneyim veya ekran adı uydurma; ardından CV\'deki programlarda edindiği süreç bilgisiyle hızla adapte olacağını anlat.',
        'Fatura akışı: sipariş, mal girişi ve satıcı faturası üçlü eşleştirmeyle kontrol edilir, onay iş akışından geçince muhasebeleşir; masraf formları da aynı onay düzeniyle ilerler.',
        'Ay sonunda banka mutabakatı, döviz değerlemesi, amortisman önerisi, tahakkuklar ve KDV kapatması tamamlanır; görevler dönem kapanışı çalışma alanından izlenir ve dönem kilitlenir.',
        'Satıcı, müşteri, banka ve vergi alt defterleri mizanla karşılaştırılır; finansal boyutla santral veya masraf merkezi raporu alınır, Excel\'de incelenir.'
      ],
      keys: [['dynamics', 14], ['d365', 14], ['d 365', 12], ['navision', 12], ['axapta', 12], ['business central', 12]]
    }
  ];

  // Belirli bir standart (TFRS 15/16, TMS 36, TMS 2) sorulduğunda genel UFRS-VUK bloğu ikinci blok olarak cevabı
  // sulandırmasın; soru VUK karşılaştırması/fark içeriyorsa genel blok yine aday olur.
  const SPECIFIC_STD = ['tfrs16', 'tfrs15', 'tms36', 'stok_tms2', 'stok_deger_dusen'];
  // SKT/değeri düşen stok seçildiğinde bastırılan genel bloklar
  const FIXED_ASSET_CTX = / (sabit kiymet|demirbas|tasit|makine|duran varlik|fixed asset|arac)/;
  const GOODS_CTX = / (stok|emtia|urun|mal |mallar|gida|ilac|inventory|goods|ticari mal)/;
  const DEGER_DUSEN_SUPPRESS = ['ufrs_vuk', 'dis_ticaret', 'ithalat_detay', 'ihracat_detay', 'tms36', 'stok_tms2'];
  const VUK_CMP = / (vuk|vergi usul|fark|difference|bobi|karsilastir|kiyasla|compare)/;
  const STOCK_RE = / (stok|emtia|inventory|inventories)/;

  const MIN_SCORE = 5;        // birincil blok için en az bir güçlü terim (veya eşdeğer toplam)
  const STRONG = 5;           // ikinci blok kendi güçlü terimine sahip olmalı
  const SECOND_RATIO = 0.5;   // ve birincinin en az yarısı kadar puan almalı
  const MAX_BLOCKS = 2;

  /* ---------------- Normalizasyon ---------------- */
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };

  function norm(text) {
    return fixClosingTypos(' ' + String(text || '')
      .replace(/İ/g, 'i').replace(/I/g, 'ı')
      .toLowerCase()
      .replace(/[çğıöşüâîû]/g, (c) => FOLD[c])
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9%]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() + ' ');
  }

  /*
   * "Ay sonu kapnışı" gibi tek harf yazım/STT hatası: yalnızca ay/dönem/yıl sonu bağlamında, "kapanis" kökünden
   * 1 düzenleme uzaklığındaki ve "s" ile biten kök "kapanis" olarak düzeltilir ("kapanir" gibi fiiller ve İK soruları etkilenmez).
   */
  const CLOSE_CTX_FUZZY = / (ay|donem|yil|ceyrek) sonu| aysonu| yilsonu/;
  function lev1(a, b) {
    if (a === b) return true;
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0;
    while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  function fixClosingTypos(n) {
    if (!CLOSE_CTX_FUZZY.test(n)) return n;
    return n.replace(/ ([a-z]{5,})(?= )/g, (m, tok) => {
      if (tok.startsWith('kapanis')) return m;
      for (const L of [6, 7, 8]) {
        const pre = tok.slice(0, L);
        if (pre.length === L && pre.endsWith('s') && lev1(pre, 'kapanis')) return ' kapanis' + tok.slice(L);
      }
      return m;
    });
  }

  function compileKeys(keys) {
    return keys.map(([k, w]) => {
      const exact = k.endsWith('$');
      const body = norm(exact ? k.slice(0, -1) : k).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return { re: new RegExp(' ' + body + (exact ? ' ' : '')), w };
    });
  }

  function scoreRules(rules, n) {
    let score = 0;
    let strong = false;
    for (const r of rules) if (r.re.test(n)) { score += r.w; if (r.w >= STRONG) strong = true; }
    return { score, strong };
  }

  const COMPILED = BLOCKS.map((b) => ({
    block: b,
    rules: compileKeys(b.keys),
    parts: (b.parts || []).map((p) => ({ part: p, rules: compileKeys(p.keys), when: p.when })),
    notes: (b.notes || []).map((x) => ({ note: x, rules: compileKeys(x.keys), when: x.when }))
  }));

  // Aynı ara metin, kesin metin, tür tespiti ve referans seçimi ortak puanı kullanır.
  // Nihai seçimin tarih, düzeltme ve önceki konu bağımlılıkları bu önbelleğe girmez.
  const scores = new Map();
  function scoreBlocks(question) {
    const key = norm(question);
    if (!scores.has(key)) {
      if (scores.size >= 48) scores.delete(scores.keys().next().value);
      scores.set(key, computeScores(question));
    }
    return scores.get(key).slice();
  }
  function computeScores(question) {
    const n = norm(question);
    if (n.trim().length < 2) return [];
    return COMPILED.map(({ block, rules, parts, notes }) => {
      const own = scoreRules(rules, n);
      let score = own.score;
      let strong = own.strong;
      const hitParts = [];
      const hitNotes = [];
      const noteScores = {};
      for (const p of parts) {
        const s = scoreRules(p.rules, n);
        const ek = p.when ? p.when(n) : 0;
        if (ek) { s.score += ek; s.strong = true; }
        if (s.score > 0) { score += s.score; strong = strong || s.strong; hitParts.push(p.part); }
      }
      for (const x of notes) {
        const s = scoreRules(x.rules, n);
        const ek = x.when ? x.when(n) : 0;
        if (ek) { s.score += ek; s.strong = true; }
        if (s.score > 0) { score += s.score; strong = strong || s.strong; hitNotes.push(x.note); noteScores[x.note.id] = s; }
      }
      // Yalnızca not eşleştiyse (ör. sadece "enflasyon") bloğun ana içeriği eklenmez
      const noteOnly = hitNotes.length > 0 && own.score < MIN_SCORE && !hitParts.length;
      return { id: block.id, score, strong, hitParts, hitNotes, noteOnly, noteScores };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  }

  /* Şahıs ↔ Limited/Anonim karşılaştırması */
  const SOLE = / (sahis|gercek kisi|sole proprietor)/;
  const COMPANY = / (limited|ltd|anonim|sermaye sirket|kurum|limited company|joint stock|corporation)/;
  const LEDGER = / (e defter|edefter|defter|berat|etds|e ledger)/;

  function isSoleVsCompany(n) {
    return SOLE.test(n) && COMPANY.test(n);
  }

  function toTime(now) {
    const t = now instanceof Date ? now.getTime() : Number(now);
    return Number.isFinite(t) ? t : Date.now();
  }

  // Onaylı düzeltmeyle güncellenmiş süreli kural artık "süresi doldu" sayılmaz
  function isUpdatedByCorrection(rule) {
    // Uygulanamayan eski bir öneri süre uyarısını susturmamalı.
    if (!rule.key || !CORRECTIONS.some(c => c.block === rule.block && c.eski.includes(rule.key))) return false;
    const b = BLOCKS.find(x => x.id === rule.block);
    if (!b) return false;
    const sections = rule.part ? (b.parts || []).filter(p => p.id === rule.part).map(p => p.text)
      : rule.note ? (b.notes || []).filter(n => n.id === rule.note).map(n => n.text)
      : [b.codes, ...(b.steps || []), ...(b.parts || []).map(p => p.text)];
    return sections.some(t => t?.includes(rule.key) && !fix(b.id, t).includes(rule.key));
  }

  // Bitiş günü dahil geçerlidir (31.01.2027 gün sonuna kadar)
  function isExpired(rule, now) {
    if (isUpdatedByCorrection(rule)) return false;
    return toTime(now) > new Date(rule.until + 'T23:59:59.999+03:00').getTime();
  }

  /*
   * Onaylı düzeltmeler (Ayarlar > Mevzuatı Kontrol Et): { block, eski, yeni } çiftleri.
   * Yalnızca bloğun metninde BİREBİR geçen "eski" ifade "yeni" ile değiştirilir; kod dosyası değişmez,
   * düzeltmeler database.json → mevzuatDuzeltmeleri içinde tutulur ve tek tek kaldırılabilir.
   */
  let CORRECTIONS = [];

  function validCorrection(c) {
    return !!c && typeof c === 'object' && typeof c.block === 'string' && BLOCKS.some((b) => b.id === c.block) &&
      typeof c.eski === 'string' && c.eski.trim().length >= 3 && typeof c.yeni === 'string' && c.yeni.trim().length >= 1 &&
      c.eski !== c.yeni && c.yeni.length <= 600;
  }

  function setCorrections(list) {
    clearAnalysis();
    CORRECTIONS = Array.isArray(list) ? list.filter(validCorrection).map((c) => ({ block: c.block, eski: c.eski, yeni: c.yeni })) : [];
    return CORRECTIONS.length;
  }

  // Sert sınırlar: birbirini büyüten kurallar ("aaa" → "bbb bbb", "bbb" → "aaa aaa"…) metni katlayarak uzatamasın
  const FIX_MAX_CHARS = 4000; // düzeltilmiş bölümün en çok uzunluğu (en uzun özgün bölüm ~700 karakter)
  const FIX_BUDGET = 200000;  // bir bölüm için taranacak toplam karakter

  function fix(blockId, text) {
    let t = String(text || '');
    let budget = FIX_BUDGET;
    for (const c of CORRECTIONS) {
      if (c.block !== blockId) continue;
      budget -= t.length;
      if (budget < 0) break;
      let hits = 0;
      for (let i = t.indexOf(c.eski); i >= 0; i = t.indexOf(c.eski, i + c.eski.length)) hits++;
      const size = t.length + hits * (c.yeni.length - c.eski.length);
      if (!hits || (size > t.length && size > FIX_MAX_CHARS)) continue; // sınırı aşacak kural atlanır
      t = t.split(c.eski).join(c.yeni);
    }
    return t;
  }

  // Bloğun (düzeltmeler uygulanmış) tüm metni: kontrol ve doğrulama için.
  // Parçalar satır sonuyla ayrılır: bir düzeltme yalnızca TEK parça içinde uygulanabildiğinden
  // doğrulama da satır bazında yapılmalı (iki parçaya yayılan öneri sessizce etkisiz kalmasın).
  function blockFullText(id) {
    const b = BLOCKS.find((y) => y.id === id);
    if (!b) return '';
    const parts = [b.codes, ...(b.steps || []), ...(b.parts || []).map((p) => p.text), ...(b.notes || []).map((x) => x.text)];
    return parts.filter(Boolean).map((t) => fix(b.id, t)).join('\n');
  }

  function materialize(id, hitParts, now, hit = {}) {
    const b = BLOCKS.find((y) => y.id === id);
    if (hit.noteOnly && hit.hitNotes && hit.hitNotes.length) {
      const x = hit.hitNotes[0];
      const warnings = EXPIRING.filter((r) => r.block === b.id && r.note === x.id && isExpired(r, now))
        .map((r) => `DİKKAT: "${r.label}" kuralının süresi ${r.until.split('-').reverse().join('.')} tarihinde doldu; uzatılıp uzatılmadığını Google ile doğrula, doğrulayamazsan süresinin dolduğunu söyle.`);
      return {
        id: b.id, spec: `${b.id}:note:${x.id}`, title: x.title, strip: fix(b.id, x.strip || ''),
        codesLabel: '', codes: '', steps: [], parts: [fix(b.id, x.text)], warnings, expired: warnings.length > 0, note: x.id
      };
    }
    let partObjs = [];
    if (b.parts && b.parts.length) {
      const def = b.defaultParts === 'all' ? b.parts : b.parts.filter((p) => p.group === (b.defaultParts || 'vergi'));
      partObjs = hitParts && hitParts.length ? hitParts : def;
    }
    const parts = partObjs.map((p) => fix(b.id, p.text));
    const partIds = (hitParts && hitParts.length ? hitParts : []).map((p) => p.id).filter(Boolean);
    const spec = partIds.length ? `${b.id}:parts:${partIds.join(',')}` : b.id;
    const stripRaw = partObjs.length
      ? partObjs.map((p) => fix(b.id, p.strip || '')).filter(Boolean).slice(0, 2).join(' · ') || fix(b.id, b.strip || '')
      : fix(b.id, b.strip || '');
    // Tam blokla birlikte notu da sorulduysa (ör. "kurumlar vergisinde enflasyon düzeltmesi") not eklenir
    if (hit.hitNotes && hit.hitNotes.length) hit.hitNotes.forEach((x) => parts.push(`${x.title}: ${fix(b.id, x.text)}`));
    const hitNoteIds = (hit.hitNotes || []).map((x) => x.id);
    const expiredRules = EXPIRING.filter((r) => r.block === b.id && (!r.part || partObjs.some((p) => p.id === r.part)) && (!r.note || hitNoteIds.includes(r.note)) && isExpired(r, now));
    // Tam blokta notlar da (ör. enflasyon) ADIMLAR'ın içinde zaten yer alır
    const warnings = expiredRules.map((r) => `DİKKAT: "${r.label}" kuralının süresi ${r.until.split('-').reverse().join('.')} tarihinde doldu; uzatılıp uzatılmadığını Google ile doğrula, doğrulayamazsan süresinin dolduğunu söyle.`);
    return {
      id: b.id, spec, title: b.title, strip: stripRaw,
      codesLabel: b.codesLabel || 'ZORUNLU TDHP KODLARI', codes: fix(b.id, b.codes),
      steps: b.steps.map((t) => fix(b.id, t)), parts, warnings, expired: warnings.length > 0
    };
  }

  // Yapılandırılmış alt-bağlam ("diger_hesap_vergiler:parts:supheli", "kurumlar_vergisi:note:enflasyon") veya düz blok id'si
  function parseBlockSpec(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const [id, kind, rest] = s.split(':');
    const block = BLOCKS.find((b) => b.id === id);
    if (!block) return null;
    if (kind === 'note' && rest) {
      const note = (block.notes || []).find((n) => n.id === rest);
      if (note) return { block, hitParts: [], hit: { noteOnly: true, hitNotes: [note] } };
    }
    if (kind === 'parts' && rest) {
      const ids = rest.split(',').filter(Boolean);
      const hitParts = (block.parts || []).filter((p) => p.id && ids.includes(p.id));
      if (hitParts.length) return { block, hitParts, hit: {} };
    }
    return { block, hitParts: [], hit: {} };
  }

  /*
   * Takip sorusu ("Peki yıl sonu kaydını nasıl atarsın?", "Örnek verir misin?"):
   * kendi başına blok bulamayan kısa soru, muhasebe ipucu veya zamir içeriyorsa
   * önceki sorunun bloklarını devralır.
   */
  const FOLLOW_START = /^ (peki|ya |bunu|bunun|buna|onu|onun|o zaman|bu durumda|bu islem|bu kayit|tahsil|odeme|odenmezse|iptal|iade|ornek|mesela|detay|biraz|kaydi|kaydini|kayit|hangi hesap|and |so |what about|how would you|which account|can you give)/;
  const FOLLOW_CUE = / (kayit|kaydi|kaydini|hesap|hesabi|tutar|ne zaman|beyan|odeme|odenir|odenmezse|tahsil|oran|adim|ornek|mesela|detay|vade|son gun|tarih|bunu|bunun|buna|onu|onun|bu durumda|record|entry|account|deadline|example|when|it|that) /;

  function isAccountingFollowUp(n) {
    const words = n.trim().split(' ').filter(Boolean).length;
    return words > 0 && words <= 12 && FOLLOW_START.test(n) && FOLLOW_CUE.test(n);
  }

  /*
   * selectAccountingContext(question) → [{ id, title, codesLabel, codes, steps, parts, score }]
   * Varsayılan en fazla 2 blok; eşleşme yoksa [] (çağıran taraf hiçbir şey eklemez).
   */
  const PAYROLL_CTX = / (bordro|ucret|maas|muhsgk|muhtasar|sgk|puantaj|fazla mesai|ise giris|isten cikis|iskur|bag ?kur|issizlik|personel|calisan|isci|asgari ucret|prim|335 |361 |payroll|salary|wage|social security)/;
  const KIRA_SM_CTX = / (kira|serbest meslek|avukat|noter|makbuz|rent)/;
  const PAYROLL_STRICT = / (bordro|maas|sgk|puantaj|personel|calisan|isci|ucret tahakkuk|ucret bordro|payroll|salary)/;
  const CONSTRUCTION_CTX = / (yillara sari|yillara yaygin|insaat|hakedis|gecici kabul|kesin kabul|taahhut|santiye|construction)/;
  const PROD_COST_CTX = / (7 a |7a |uretim maliyet|maliyet hesaplari|uretim yansitma|yansitma hesap|yari mamul|711 |721 |731 |direkt ilk madde|direkt iscilik|genel uretim gider|production cost)/;
  const CLOSING_EXPLICIT = / (ay sonu|aylik|3 aylik|uc aylik|ceyrek|yil sonu|yillik|donem sonu) kapanis| month end| year end| closing entries/;

  const IMPORT_CTX = / (ithalat\w*|ithal\w*|import\w*|gumruk giris\w*|yurt ?disindan (alinan|hizmet)\w*) /;
  const EXPORT_CTX = / (ihracat\w*|ihrac\w*|export\w*|yurt ?disi satis\w*|hizmet ihracat\w*) /;

  // Şirket ya da ilan enerji ise "Hangi beyannameleri vereceksiniz?" gibi sektör adı geçmeyen soru da enerji maddesine gider.
  // Uygulama metni bir işlevle bağlar (app.js); bağlanmadıysa (testler, diğer şirketler) davranış değişmez.
  let sektorMetni = null;
  const setSektorKaynak = (fn) => { sektorMetni = typeof fn === 'function' ? fn : null; };
  const SEKTOR_SORU = / (hangi|rutin|which|routine|butun|tum) (\w+ )?(beyanname\w*|vergiler\w*|tax return\w*)| (sektorun\w*|sektorumuz\w*|sirketimiz\w*|our industry|our company) /;
  function sektorEki(question) {
    if (!sektorMetni) return question;
    try {
      const n = norm(question);
      if (!SEKTOR_SORU.test(n) || !/ (muhasebe\w*|beyan\w*|vergi\w*|amortisman\w*|gelir\w*|satis\w*|tax\w*|accounting) /.test(n)) return question;
      return / (enerji|energy|yekdem|epdk|ruzgar|gunes santral\w*) /.test(norm(sektorMetni())) ? `${question} (enerji üretimi)` : question;
    } catch { return question; }
  }

  /*
   * İngilizce soru köprüsü: "What is VAT 2?" gibi sorularda Türkçe anahtar bulunmadığından referans boş kalıyordu.
   * Terim Türkçe karşılığıyla yeniden aranır; yalnız ilk arama boşsa ya da VAT 1 / VAT 2 açıkça geçiyorsa devreye girer.
   */
  const EN_KOPRU = [
    [/ (vat|form) (return )?(no |number )?1 | vat one /, 'kdv 1'], [/ (vat|form) (return )?(no |number )?2 | vat two /, 'kdv 2'],
    [/ (vat withholding|withholding on vat|withheld vat|withhold vat) /, 'kdv tevkifat'],
    [/ (company|passenger) (car|vehicle)s? /, 'binek arac gider kisitlamasi'],
    [/ rent\w* /, 'kira stopaj', / (withholding|withhold|stopaj) /],
    [/ (withholding tax\w*|withholding return|withholding and (ssi|social)|wht) /, 'muhsgk muhtasar stopaj'],
    [/ stamp tax\w* /, 'sozlesmede damga', / (contract\w*|agreement\w*|rate|lease) /], [/ stamp tax\w* /, 'damga vergisi'],
    [/ (ssi|social security) (premium\w*|declaration\w*|return\w*|payment\w*|contribution\w*) /, 'sgk muhsgk'],
    [/ (statutory|tax|filing|monthly tax|legal) (deadline\w*|calendar|due dates?) | deadlines? for (tax|vat) /, 'hangi beyannameleri verirsiniz'],
    [/ (foreign currency|currency|fx|exchange rate|forex) (re)?valuation\w* | (re)?value (foreign currency|fx) /, 'kur degerleme'],
    [/ (invoice|invoicing) (limit|threshold)\w* | (direct expense|fixed asset|capitali[sz]ation) (limit|threshold)\w* /, 'fatura duzenleme sinir'],
    [/ fixed asset\w* (re)valuation | revaluation of (fixed )?assets? | revalue (fixed )?assets? /, 'yeniden degerleme'],
    [/ depreciat\w* /, 'amortisman'], [/ (hyperinflation\w*|inflation (accounting|adjustment)|ias 29) /, 'enflasyon duzeltmesi'],
    [/ (close|closing) (a|the|your|each|every) month | monthly clos\w* | month close /, 'ay sonu kapanis'],
    [/ (late payment|default|delay) (interest|surcharge|charge|penalt\w*)\w* /, 'gecikme zammi'],
    [/ (file|submit|filing|submitting) (\w+ ){0,4}late | late (filing|submission|return|declaration) | missed? a (tax )?deadline /, 'vergi ceza'],
    [/ non ?deductible | disallowed expense\w* /, 'kkeg']
  ];
  const EN_SORU = / (what|how|when|why|which|who|is|are|do|does|can|could|explain|describe|tell) /;
  // "Have you prepared...?" deneyim sorusudur: cevabı mevzuat değil, kişisel kilit verir
  const EN_DENEYIM = / (have you|did you|had you|your experience|are you familiar|tell (me|us) about|were you|a time) /;
  function ingilizceKarsilik(soru) {
    const n = norm(soru);
    if (!EN_SORU.test(n) || EN_DENEYIM.test(n)) return null;
    const l = [];
    for (const [re, tr, sart] of EN_KOPRU) {
      if (re.test(n) && (!sart || sart.test(n)) && !(tr === 'damga vergisi' && l.length) && !(tr === 'amortisman' && l.length) && !(tr.startsWith('muhsgk') && l.includes('kira stopaj'))) l.push(tr);
    }
    return l.length ? { tr: l.slice(0, 2).join(' '), zorla: / vat (return )?[12] | vat (one|two) /.test(n) } : null;
  }

  // Türkçe kısaltma ve günlük söyleyiş (renderer/kavram.js): "FGK", "teknokent", "indirimler tarafı" doğru bölüme gider; iki kavramda ikisi de gelir
  const kavramApi = () => { try { return (typeof window !== 'undefined' && window.KAVRAM) || (typeof require === 'function' ? require('./kavram.js') : null); } catch { return null; } };
  const selections = new Map();
  function clearAnalysis() {
    scores.clear();
    selections.clear();
  }
  function selectAccountingContext(soru, opts = {}) {
    if (opts.now != null) return selectFresh(soru, opts);
    const key = JSON.stringify([sektorEki(soru), opts.kopru !== false, opts.prevIds || [], Math.floor((Date.now() + 10800000) / 86400000)]);
    if (!selections.has(key)) {
      if (selections.size >= 32) selections.delete(selections.keys().next().value);
      selections.set(key, selectFresh(soru, opts));
    }
    return selections.get(key).slice();
  }
  function selectFresh(soru, opts = {}) {
    const ilk = terimSec(soru, opts);
    const K = kavramApi();
    const ara = K && opts.kopru !== false ? K.mevzuatAnahtari(soru).slice(0, 2) : [];
    if (!ara.length || (ara.length === 1 && ilk.length && !ilk.every((x) => x.followUp))) return ilk;
    const l = ilk.filter((x) => !x.followUp);
    ara.forEach((a) => { const b = baglamSec(a, { now: opts.now })[0]; if (b && l.length < 2 && !l.some((x) => x.spec === b.spec)) l.push(b); });
    return l.length ? l : ilk;
  }

  function terimSec(soru, opts = {}) {
    const en = opts.kopru === false ? null : ingilizceKarsilik(soru);
    if (en && en.zorla) { const r = baglamSec(en.tr, { now: opts.now }); if (r.length) return r; }
    const ilk = baglamSec(soru, opts);
    if (!en || (ilk.length && !ilk.every((x) => x.followUp))) return ilk;
    const r = baglamSec(en.tr, { now: opts.now });
    return r.length ? r : ilk;
  }

  function baglamSec(soru, opts = {}) {
    const now = opts.now;
    const question = sektorEki(soru);
    const n = norm(question);
    let ranked = scoreBlocks(question);
    if (ranked.some((x) => SPECIFIC_STD.includes(x.id) && x.score >= MIN_SCORE) && !VUK_CMP.test(n)) {
      ranked = ranked.filter((x) => x.id !== 'ufrs_vuk');
    }
    // SKT / değeri düşen / imha alt konusu: daha genel ithalat, VUK-TFRS, TMS 36 ve genel stok şeritlerini bastırır ve başa geçer
    // Sabit kıymet (demirbaş/taşıt/makine) imhası stok konusu değildir: stok/mal bağlamı yoksa blok açılmaz
    if (FIXED_ASSET_CTX.test(n) && !GOODS_CTX.test(n)) ranked = ranked.filter((x) => x.id !== 'stok_deger_dusen');
    if (ranked.some((x) => x.id === 'stok_deger_dusen' && x.score >= MIN_SCORE)) {
      ranked = ranked.filter((x) => !DEGER_DUSEN_SUPPRESS.includes(x.id));
      ranked = [...ranked.filter((x) => x.id === 'stok_deger_dusen'), ...ranked.filter((x) => x.id !== 'stok_deger_dusen')];
    }
    // Stok değer düşüklüğü TMS 2 (net gerçekleşebilir değer) konusudur, TMS 36 değil
    if (STOCK_RE.test(n) && !/ (tms ?36|ias ?36) /.test(n)) ranked = ranked.filter((x) => x.id !== 'tms36');
    // Kıst amortisman / sabit kıymet satışı zaten 257 amortisman kaydını içerir; genel amortisman alt maddesi tekrar eklenmez
    if (ranked.some((x) => (x.id === 'binek_gider_kisiti' || x.id === 'sabit_kiymet_yenileme') && x.score >= MIN_SCORE)) {
      ranked = ranked.filter((x) => !(x.id === 'diger_hesap_vergiler' && x.hitParts.length === 1 && x.hitParts[0].id === 'amortisman'));
    }
    // Kıdem/izin vergisi sorusunda gelir vergisi (şahıs) veya sürekli damga vergisi alakasızca araya sızmasın
    if (ranked.some((x) => x.id === 'kidem_izin' && x.score >= MIN_SCORE)) {
      if (!/ (yillik gelir|sahis isletme|artan oranli|tarife|taksit) /.test(n)) {
        ranked = ranked.filter((x) => x.id !== 'gelir_vergisi');
      }
      if (!/ (surekli damga|sozlesme damga) /.test(n)) {
        ranked = ranked.filter((x) => !(x.id === 'diger_hesap_vergiler' && x.hitParts.length === 1 && x.hitParts[0].id === 'damga'));
      }
    }
    // "Stopaj" tek başına bordro değildir (hakediş/kira/serbest meslek stopajı): bordro bağlamı yoksa bordro bloğu açılmaz
    if (!PAYROLL_CTX.test(n)) ranked = ranked.filter((x) => x.id !== 'bordro_muhsgk');
    // Kira/serbest meslek stopajı: "serbest meslek ücreti" / "muhtasar" bordro değildir → yalnız kesin bordro teriminde bordro açılır
    if (KIRA_SM_CTX.test(n) && !PAYROLL_STRICT.test(n)) {
      ranked = ranked.filter((x) => x.id !== 'bordro_muhsgk');
    }
    // "Geçici kabul kapanışı" / "dönem sonu yansıtma" ay-yıl sonu kapanışı değildir: açık kapanış ifadesi yoksa
    // inşaat/hakediş sorusunda kapanış bloğu açılmaz; 7/A üretim sorusunda yalnızca 7/A yansıtma notu gelir
    if (!CLOSING_EXPLICIT.test(n)) {
      const KAP = 'kapanis_aylik_3aylik_yillik';
      if (CONSTRUCTION_CTX.test(n)) ranked = ranked.filter((x) => x.id !== KAP);
      if (PROD_COST_CTX.test(n)) {
        ranked = ranked.map((x) => {
          if (x.id !== KAP) return x;
          const prod = x.hitNotes.filter((nt) => nt.id === 'uretim_7a');
          const ns = x.noteScores && x.noteScores.uretim_7a;
          // Puan yalnızca notun kendi eşleşmesi: "dönem sonu/yansıtma" genel kapanış puanı sonraki bloğu (ör. zayi) bastırmasın
          return prod.length && ns ? { ...x, noteOnly: true, hitNotes: prod, hitParts: [], score: ns.score, strong: ns.strong } : null;
        }).filter(Boolean).sort((a, b) => b.score - a.score);
      }
      // Kredi vade virmanı (400→303) sorusu: "virman" kelimesi tüm kapanış bloğunu açmasın
      if (ranked.some((x) => x.id === 'diger_hesap_vergiler' && x.hitParts.some((pt) => pt.id === 'kredi'))) ranked = ranked.filter((x) => x.id !== KAP);
    }
    // Dış ticaret yönü: yalnız ihracat soruluyorsa ithalat ayrıntı bloğu (DİİB hariç), yalnız ithalat soruluyorsa ihracat ayrıntı bloğu açılmaz
    {
      const imp = IMPORT_CTX.test(n);
      const exp = EXPORT_CTX.test(n);
      if (exp && !imp) ranked = ranked.filter((x) => x.id !== 'ithalat_detay' || x.hitParts.some((pt) => pt.id === 'dir'));
      if (imp && !exp) ranked = ranked.filter((x) => x.id !== 'ihracat_detay');
    }
    // İK sorusu bordro/ceza konusu değildir: "Fazla mesaiye kalır mısınız?", "İşten çıkış sebebiniz?", "Ekipte uzlaşmayı nasıl sağlarsın?"
    if (/ (kalir mi|kalabilir mi|kalmaya|calisir mi|calisabilir mi|calismaya|fazla mesai yap(?:ar|abilir) mi|work overtime|do you mind|uygun mu|sorun olur|esnek|sebeb\w*|sebep\w*|neden|nicin|cikarildi\w*|cikariliyor\w*|why|willing|are you)/.test(n) && !/ (hesapla|kayit|kaydi|vergi|prim|stopaj|tazminat|ucret|calculate|tax)/.test(n)) {
      ranked = ranked.filter((x) => x.id !== 'bordro_detay' && x.id !== 'bordro_muhsgk');
    }
    if (/ (ekip|takim|arkadas|meslektas|catisma|anlasmazlik|team|colleague|conflict)/.test(n) && !/ (vergi|ceza|tarhiyat|tax)/.test(n)) {
      ranked = ranked.filter((x) => x.id !== 'vergi_uygulama');
    }
    // Mali müşavir alt maddeleri: özgül konu, aynı kelimeyi taşıyan genel bloğu bastırır (ör. finansman gider kısıtlaması ≠ binek araç)
    {
      const hit = (id, pid) => ranked.some((x) => x.id === id && x.score >= MIN_SCORE && (!pid || x.hitParts.some((pt) => pt.id === pid)));
      const drop = (id, pid) => { ranked = ranked.filter((x) => !(x.id === id && (!pid || (x.hitParts.length === 1 && x.hitParts[0].id === pid)))); };
      if (hit('vergi_uygulama', 'finansman_gider')) {
        if (!/ (binek|arac|tasit|otomobil)/.test(n)) drop('binek_gider_kisiti');
        drop('diger_hesap_vergiler', 'kredi');
      }
      if (hit('vergi_uygulama', 'damga_sozlesme')) drop('diger_hesap_vergiler', 'damga');
      // "Kurumlar vergisi beyannamesinin damga vergisi kaç TL?" tutar sorusudur: beyannamenin kendi bloğu yalnız günü, hesabı ya da ayrı konu olarak ("kurumlar vergisi ve damga vergisi") sorulursa eklenir
      if (DAMGA_TUTAR.test(n) && !/ (ne zaman|hangi gun|son gun|vade|nasil|(ve|ile|and) (damga|stamp)|(damga vergisi|stamp (tax|duty)) (ve|ile|and) |how (do|to|is|are)|calculat)/.test(n)) {
        ranked = ranked.filter((x) => !['kdv1', 'kdv2_tevkifat', 'gecici_vergi', 'kurumlar_vergisi', 'gelir_vergisi', 'bordro_muhsgk'].includes(x.id));
        drop('diger_hesap_vergiler', 'damga'); drop('kayit_detay', 'rutin_beyan'); drop('kayit_detay', 'mizan_temel');
      }
      if (hit('vergi_uygulama', 'yatirim_tesvik')) drop('kurumlar_vergisi');
      // VUK finansal kiralama kaydı yalnız standart adı geçmiyorsa eklenir (TFRS 16 sorusu tek bloğunda kalır)
      if (/ (tfrs|ufrs|ifrs|tms|ias) /.test(n)) drop('kayit_detay', 'finansal_kiralama');
      if (hit('vergi_uygulama', 'kur_farki_kdv')) ranked = ranked.filter((x) => !(x.id === 'kapanis_aylik_3aylik_yillik' && x.noteOnly));
      if (hit('bordro_detay') && !/ (bordro|muhsgk|muhtasar|beyanname)/.test(n)) drop('bordro_muhsgk');
      if (hit('denetim_tfrs') && !VUK_CMP.test(n)) drop('ufrs_vuk');
      if (hit('denetim_tfrs', 'tms21')) ranked = ranked.filter((x) => !(x.id === 'kapanis_aylik_3aylik_yillik' && x.noteOnly));
    }
    // Enerji: özgül alt madde varken genel tanıtım maddesi eklenmez; en çok 2 alt madde gider. Dynamics sorusu tek bloğunda kalır
    {
      const e = ranked.find((x) => x.id === 'enerji_uretim');
      if (e && e.hitParts.length > 1) {
        // Tek blok 1000 karakteri aşmaz: en özgül madde önce, sığarsa ikincisi
        const SIRA = ['yekdem', 'tesvik_vergi', 'katki_payi', 'saha', 'beyanname', 'santral', 'epias'];
        const oz = e.hitParts.filter((p) => p.id !== 'genel').sort((a, b) => SIRA.indexOf(a.id) - SIRA.indexOf(b.id))
          .reduce((l, p) => (l.length < 2 && l.reduce((t, x) => t + x.text.length, p.text.length) <= 900 ? [...l, p] : l), []);
        ranked = ranked.map((x) => (x === e ? { ...e, hitParts: oz } : x));
      }
      if (e && e.score >= 14) {
        const p = e.hitParts.map((x) => x.id);
        ranked = ranked.filter((x) => x.id === 'enerji_uretim' || (!(x.id === 'diger_hesap_vergiler' && p.some((y) => ['santral', 'beyanname'].includes(y))) && !(p.includes('tesvik_vergi') && ['kurumlar_vergisi', 'vergi_uygulama'].includes(x.id)) && x.id !== 'aylik_4_hafta' && !(x.id === 'kayit_detay' && x.hitParts.length === 1 && ['rutin_beyan', 'yatirim_258'].includes(x.hitParts[0].id))));
      }
    }
    const byId = (id) => ranked.find((x) => x.id === id) || { id, score: 0, hitParts: [] };

    if (isSoleVsCompany(n)) {
      const ids = ['gelir_vergisi', 'kurumlar_vergisi'];
      if (LEDGER.test(n)) ids.push('edefter_etds');
      return ids.map((id) => ({ ...materialize(id, [], now), score: byId(id).score }));
    }

    if (!ranked.length || ranked[0].score < MIN_SCORE) {
      const prevParsed = Array.isArray(opts.prevIds) ? opts.prevIds.map(parseBlockSpec).filter(Boolean) : [];
      if (prevParsed.length && isAccountingFollowUp(n)) {
        return prevParsed.slice(0, 3).map((p) => ({ ...materialize(p.block.id, p.hitParts, now, p.hit), score: 0, followUp: true }));
      }
      return [];
    }
    const top = ranked[0];
    const picked = [top];
    for (const x of ranked.slice(1)) {
      if (picked.length >= MAX_BLOCKS) break;
      if (x.strong && x.score >= MIN_SCORE && x.score >= top.score * SECOND_RATIO) picked.push(x);
    }
    return picked.map((x) => ({ ...materialize(x.id, x.hitParts, now, x), score: x.score }));
  }

  /*
   * checkFreshness(now, warnDays) → { expired: [...], soon: [...], staleDays }
   * Açılışta çağrılır: süresi dolmuş / yaklaşan kurallar ve son doğrulamadan bu yana geçen gün.
   */
  function checkFreshness(now, warnDays = 45) {
    const t = toTime(now);
    const day = 86400000;
    const expired = [];
    const soon = [];
    for (const r of EXPIRING) {
      if (isUpdatedByCorrection(r)) continue;
      const end = new Date(r.until + 'T23:59:59.999+03:00').getTime();
      const daysLeft = Math.ceil((end - t) / day);
      const item = { ...r, daysLeft: Math.max(0, daysLeft) };
      if (t > end) expired.push(item);
      else if (daysLeft <= warnDays) soon.push(item);
    }
    const staleDays = Math.floor((t - new Date(VERIFIED_AT + 'T00:00:00+03:00').getTime()) / day);
    return { expired, soon, staleDays, verifiedAt: VERIFIED_AT };
  }

  /* Prompt'a eklenecek referans metni ('' → hiçbir şey eklenmez) */
  function formatReference(blocks) {
    if (!Array.isArray(blocks) || !blocks.length) return '';
    return blocks.map((b) => {
      const out = [`[${b.title}]`];
      if (b.codes) out.push(`${b.codesLabel}: ${b.codes}.`);
      if (b.steps && b.steps.length) out.push('ZORUNLU ADIMLAR: ' + b.steps.map((s, i) => `${i + 1}) ${s}`).join(' '));
      if (b.parts && b.parts.length) out.push(b.parts.join(' '));
      if (b.warnings && b.warnings.length) out.push(b.warnings.join(' '));
      return out.join(' ');
    }).join('\n');
  }

  /*
   * needsLiveCheck(question): yalnızca değişebilen güncel had/oran/ceza soruları.
   * Sabit kurallar (beyan günleri, hesap kodları, kapanış mantığı) için false.
   */
  const LIVE_DIRECT = / (ceza|cezasi|cezalari|usulsuzluk|ozel usulsuzluk|gecikme zammi|gecikme faizi|pismanlik zammi|haddi|had |hadler|esik|siniri|sinirlari|limiti|limitler|tavan|taban|asgari ucret|asgari gecim|yeniden degerleme orani|reeskont faiz|kidem tazminati tavan|kac tl|penalty|penalties|threshold|ceiling|minimum wage|interest rate)/;
  const LIVE_RATE = / (oran|orani|oranlari|yuzde|%|rate|rates) /;
  const LIVE_NOW = / (guncel|2026|2027|su an|simdi|bu yil|kac|ne kadar|current|now|this year)/;

  function needsLiveCheck(question) {
    const n = norm(question);
    if (LIVE_DIRECT.test(n)) return true;
    return LIVE_RATE.test(n.replace(/%(\S)/g, '% $1')) && LIVE_NOW.test(n);
  }

  /*
   * Mevzuat dışı teknik terimler (UFRS, finans, denetim, ERP, Excel): teknik banka kaldırıldığı için
   * cevap biçimini (65-85 kelime) ve havuzun eski teknik cevaplarını atlamayı bu belirler.
   */
  const TECH_TERMS = / (ufrs|ifrs|tfrs|tms ?\d|vuk|favok|ebitda|wacc|npv|irr|roe|roa|roic|dupont|nakit akis|cash flow|fcf|isletme sermayesi|working capital|likidite|kaldirac|rasyo|ratio|butce|budget|forecast|sapma|variance|basabas|konsolidasyon|consolidation|eliminasyon|ertelenmis vergi|deferred tax|kidem|karsilik|provision|stok degerleme|inventory valuation|aktiflestir|capitaliz|deger dusuklugu|impairment|kiralama|lease|hasilat|revenue recognition|onemlilik|materiality|denetim|audit|ic kontrol|internal control|gorevler ayriligi|segregation|uc yonlu|three way|transfer fiyat|ortulu sermaye|istirak|tahakkuk esas|accrual|amortisman|depreciation|reeskont|mizan|trial balance|sap|fb60|f110|miro|migo|fbl\dn|gr ?ir|xlookup|pivot|power query|makro|macro|vlookup|duseyara|caprazara|sumifs|coketopla|excel|serefiye|goodwill|edim yukumlulug|kullanim hakki) /;

  // Seçilen bloklar yalnızca not ise (ör. sadece enflasyon / sadece kur değerlemesi) kısa cevap biçimi
  function isShortReference(blocks) {
    return Array.isArray(blocks) && blocks.length > 0 && blocks.every((b) => !!b.note);
  }

  // Geniş referans: 2+ blok (karşılaştırma) ya da kapanış gibi geniş bir bloğun tamamı → 95 kelimeye kadar
  function isWideReference(blocks) {
    if (!Array.isArray(blocks) || !blocks.length || isShortReference(blocks)) return false;
    if (blocks.filter((b) => !b.note).length >= 2) return true;
    return blocks.some((b) => !b.note && (BLOCKS.find((x) => x.id === b.id) || {}).wide);
  }

  /*
   * Kapanış dolgusu filtresi: cevabın SON cümlesi hiç sayı/kod içermiyor ve tipik dolgu kalıbı
   * taşıyorsa ("süreci mevzuata uygun yönetirim", "yasal çerçevede doğru yönetirim" vb.) silinir.
   * En az 2 cümle kalır; sayı/kod içeren ya da dolgu kalıbı taşımayan son cümleye dokunulmaz.
   */
  const FILLER_TR = /(mevzuat|çerçeve|yasal|uyum süreç|eksiksiz|hatasız|titizlik|sorunsuz|doğru şekilde|doğru yönet|dengeyi sağla|güvence altına|süreci (yönet|tamamla|sonlandır|yürüt|kapat)|süreçleri (yönet|yürüt)|şeffaf|sağlıklı bir şekilde)/i;
  const FILLER_EN = /(regulat|legislation|compliance|legal framework|in line with|seamless|flawless|accurately manage|ensure (accuracy|compliance)|end-to-end|smoothly)/i;

  function splitSentences(text) {
    return String(text || '').trim().split(/(?<=[.!?…])\s+(?=[A-ZÇĞİÖŞÜ"“(])/u).filter(Boolean);
  }

  // Somut bilgi işareti: kısaltma (İŞKUR, KDV, TCMB…) ya da somut muhasebe terimi → cümleye dokunulmaz
  const ACRONYM = /(^|[^\p{L}])\p{Lu}{2,}(?=[^\p{L}]|$)/u;
  const SIGNAL_TR = /(geçici vergi|yıl sonu|ay sonu|defter|berat|beyanname|taksit|mahsup|virman|tahakkuk|tevkifat|ihracat|ithalat|iade|bordro|prim|amortisman|kur değerleme|kambiyo|karşılık ayır)/i;
  const SIGNAL_EN = /(provisional tax|year[- ]end|month[- ]end|ledger|return|instal?ment|offset|accrual|withholding|export|import|refund|payroll|depreciation|revaluation)/i;

  function stripTrailingFiller(text, isEn = false) {
    const t = String(text || '').trim();
    const parts = splitSentences(t);
    if (parts.length < 3) return t;
    const last = parts[parts.length - 1];
    if (/\d/.test(last) || ACRONYM.test(last)) return t;
    if ((isEn ? SIGNAL_EN : SIGNAL_TR).test(last)) return t;
    if (last.split(/\s+/).length < 5) return t;
    if (!(isEn ? FILLER_EN : FILLER_TR).test(last)) return t;
    return parts.slice(0, -1).join(' ');
  }

  /*
   * İngilizce mülakat sözlüğü: Türkçe referansta geçen terimlerin standart İngilizce karşılıkları.
   * Yalnızca referansta gerçekten geçen terimler eklenir (en çok 14).
   */
  const GLOSSARY = [
    [/uzlaştırma/i, 'uzlaştırma = market settlement'], [/dengesizlik/i, 'dengesizlik = imbalance'], [/YEKDEM/, 'YEKDEM = renewable feed-in support scheme'], [/RES katkı payı/i, 'RES katkı payı = wind contribution fee'],
    [/Yapılmakta Olan Yatırımlar/, 'Yapılmakta Olan Yatırımlar = construction in progress'], [/geçici kabul/i, 'geçici kabul = provisional acceptance'],
    [/ÇAPRAZARA/, 'ÇAPRAZARA = XLOOKUP'], [/DÜŞEYARA/, 'DÜŞEYARA = VLOOKUP'], [/İNDİS\/KAÇINCI/, 'İNDİS/KAÇINCI = INDEX/MATCH'],
    [/ÇOKETOPLA/, 'ÇOKETOPLA = SUMIFS'], [/EĞERHATA/, 'EĞERHATA = IFERROR'], [/Özet Tablo/, 'Özet Tablo = PivotTable'],
    [/mal\/fatura ara hesabı/i, 'mal/fatura ara hesabı = GR/IR clearing account'],
    [/üçlü eşleştirme|3'lü eşleştirme/i, 'üçlü eşleştirme = three-way match'], [/alacak dekontu/i, 'alacak dekontu = credit note'],
    [/borç dekontu/i, 'borç dekontu = debit note'], [/ödeme listesi/i, 'ödeme listesi = payment run'], [/yaşlandırma/i, 'yaşlandırma = aging report'],
    [/masraf form/i, 'masraf formu = expense report'], [/iş avansı/i, 'iş avansı = employee advance'],
    [/alacak tahsil süresi/i, 'alacak tahsil süresi = DSO'], [/stok devir süresi/i, 'stok devir süresi = DIO'], [/borç ödeme süresi/i, 'borç ödeme süresi = DPO'],
    [/grup hesap planı/i, 'grup hesap planı = group chart of accounts'], [/açılış mizanı/i, 'açılış mizanı = opening trial balance'],
    [/paralel çalış/i, 'paralel çalışma = parallel run'], [/ana veri/i, 'ana veri = master data'], [/kapanış kontrol listesi/i, 'kapanış kontrol listesi = close checklist'],
    [/teslim şekli/i, 'teslim şekli = Incoterms'], [/akreditif/i, 'akreditif = letter of credit'], [/TFRS Yorum 22/, 'TFRS Yorum 22 = IFRIC 22'],
    [/KDV-1/, 'KDV-1 = VAT return (Form KDV-1)'], [/KDV-2/, 'KDV-2 = withholding VAT return (Form KDV-2)'],
    [/İndirilecek KDV/i, 'İndirilecek KDV = input VAT'], [/Hesaplanan KDV/i, 'Hesaplanan KDV = output VAT'],
    [/Devreden KDV/i, 'Devreden KDV = VAT carried forward'], [/tevkifat/i, 'tevkifat = VAT withholding'],
    [/sorumlu sıfatıyla/i, 'sorumlu sıfatıyla = as the responsible party (reverse charge)'],
    [/Ödenecek Vergi ve Fonlar/i, 'Ödenecek Vergi ve Fonlar = taxes payable'],
    [/MUHSGK/, 'MUHSGK = combined withholding tax and social security return'], [/stopaj/i, 'stopaj = withholding tax'],
    [/Geçici Vergi/i, 'Geçici Vergi = provisional (advance) tax'], [/Peşin Ödenen Vergiler/i, 'Peşin Ödenen Vergiler = prepaid taxes'],
    [/Kurumlar Vergisi/i, 'Kurumlar Vergisi = corporate income tax'], [/KKEG/, 'KKEG = non-deductible expenses'],
    [/mali kâr/i, 'mali kâr = taxable profit'], [/ticari kâr/i, 'ticari kâr = accounting profit'],
    [/geçmiş yıl zararları/i, 'geçmiş yıl zararları = prior-year tax losses'], [/Gelir Vergisi/i, 'Gelir Vergisi = personal income tax'],
    [/e-Defter/i, 'e-Defter = e-ledger'], [/berat/i, 'berat = e-ledger approval receipt'], [/Yevmiye/i, 'Yevmiye = journal'],
    [/Kebir/i, 'Kebir = general ledger'], [/ETDS/, 'ETDS = electronic commercial ledger system'], [/Pay Defteri/i, 'Pay Defteri = share register'],
    [/ters bakiye/i, 'ters bakiye = reverse (contra) balance'], [/dönemsellik/i, 'dönemsellik = accrual / cut-off'],
    [/kur değerlemesi/i, 'kur değerlemesi = FX revaluation'], [/Kambiyo/i, 'Kambiyo Kârları/Zararları = FX gains/losses'],
    [/yansıtma/i, 'yansıtma = cost allocation to the income statement'], [/İBKB/, 'İBKB = export proceeds certificate'],
    [/GÇB/, 'GÇB = customs export declaration'], [/ihraç kayıtlı/i, 'ihraç kayıtlı satış = sale with export registration'],
    [/terkin/i, 'terkin = cancellation of deferred VAT'], [/Şüpheli/i, 'şüpheli alacak = doubtful receivable'],
    [/Reeskont/i, 'reeskont = discounting of notes'], [/Damga/i, 'Damga Vergisi = Stamp Tax (stamp duty)'],
    [/beklenen kredi zararı/i, 'beklenen kredi zararı = expected credit loss (ECL)'], [/esas faaliyet kârı/i, 'esas faaliyet kârı = operating profit'], [/yönetimin tanımladığı performans/i, 'yönetimin tanımladığı performans ölçütleri = management-defined performance measures (MPMs)'],
    [/raporlama döneminden sonraki/i, 'raporlama döneminden sonraki olaylar = events after the reporting period'], [/iade yükümlülüğü/i, 'iade yükümlülüğü = refund liability'], [/dönem kesimi/i, 'dönem kesimi = cut-off'],
    [/ertelenmiş vergi/i, 'ertelenmiş vergi varlığı / yükümlülüğü = deferred tax asset / liability'], [/geçici fark/i, 'geçici fark = temporary difference'],
    [/kıdem tazminatı/i, 'kıdem tazminatı = severance pay'], [/mutabakat/i, 'mutabakat = reconciliation'],
    [/Tek Düzen|TDHP/i, 'Tek Düzen Hesap Planı = Uniform Chart of Accounts'], [/mizan/i, 'mizan = trial balance'], [/tahakkuk/i, 'tahakkuk = accrual'],
    [/BA-BS/, 'BA-BS = Form Ba/Bs (abolished purchase/sales reporting)'], [/Defter-Beyan/i, 'Defter-Beyan Sistemi = Ledger-Declaration System']
  ];

  function glossaryFor(refText) {
    const t = String(refText || '');
    if (!t) return '';
    const hits = GLOSSARY.filter(([re]) => re.test(t)).map(([, en]) => en).slice(0, 14);
    return hits.length ? 'Terms (TR = EN): ' + hits.join('; ') : '';
  }

  /*
   * 0 ms Yevmiye / Anahtar Kural Başlık Şeridi (Ö2):
   * Soru tetiklendiği anda Gemini'yi beklemeden kartın tepesinde tek satırlık Borç/Alacak ve beyan özeti verir.
   */
  function quickJournalStrip(blocksOrQuestion, opts = {}) {
    const blocks = Array.isArray(blocksOrQuestion)
      ? blocksOrQuestion
      : selectAccountingContext(String(blocksOrQuestion || ''), opts);
    if (!blocks.length) return '';
    return blocks.map((b) => String(b && b.strip || '').trim()).filter(Boolean).slice(0, 2).join('  |  ');
  }

  // Metin içinden 3 haneli TDHP hesap kodlarını çıkarır (950/951 nazım hesaplar dahil; "180 gün", "365 gün" gibi süreleri dışlar)
  function extractTdhpCodes(text) {
    const out = [];
    const re = /\b([1-79]\d{2})\b(?!\s*(?:gün|yıl|ay|saat|kişi|adet)\b)/gi;
    let m;
    const s = String(text || '');
    while ((m = re.exec(s))) {
      if (!out.includes(m[1])) out.push(m[1]);
    }
    return out;
  }

  /*
   * Zorunlu kodların TEK kaynağı mustCodes'tur (blok, alt parça veya not). Her öğe bir kod grubudur:
   * "770|740|153" → alternatiflerden biri cevapta geçerse grup karşılanmış sayılır. Metinde geçen istisnai
   * iade/ödeme bacakları (ör. 136, 102) mustCodes'ta yoksa zorunlu sayılmaz. mustCodes tanımsızsa zorunlu kod yok
   * (madde numaraları — VUK 298, GVK 103 — kod sanılmasın diye metinden çıkarım YAPILMAZ).
   */
  function codeGroupsOf(item) {
    return Array.isArray(item && item.mustCodes) ? item.mustCodes.map((g) => String(g).trim()).filter(Boolean) : [];
  }

  const CODE_STATUTE_BEFORE_RE = /(?:(?:vuk|gvk|kvk|kdvk|ttk|mtvk|sgk)\s+(?:(?:m[üu]k\.?|ge[çc]ici)\s+)?(?:(?:md\.?|mad\.?|madde)\s+)?|(?:m[üu]k\.?\s*)?(?:md\.?|mad\.?|madde)\s+)(?:\d{1,3}(?:\/[a-z0-9]+)?(?:\s*[-–,]\s*|\s+ve\s+))*$/i;
  const CODE_SKIP_AFTER_RE = /^\s*(?:s[ıi]ra\s*no|say[ıi]l[ıi]|no\.?\s*lu|nolu|tl\b|usd\b|eur\b|gün\w*|yıl\w*|ay\w*)/i;

  function hasCode(text, code) {
    if (!/^\d{3}$/.test(code)) return false;
    const s = String(text || '');
    const re = new RegExp(`(^|\\D)(${code})(?=\\D|$)`, 'g');
    let m;
    while ((m = re.exec(s))) {
      const idx = m.index + m[1].length;
      const before = s.slice(0, idx);
      const after = s.slice(idx + code.length);
      if (/\d[.,]$/.test(before) || /^[.,]\d{3}(?=\D|$)/.test(after)) continue; // 1.380.000 TL gibi binlik ayraçlı sayılar
      if (CODE_STATUTE_BEFORE_RE.test(before)) continue;                         // VUK md. 320, GVK 103 gibi kanun maddeleri
      if (CODE_SKIP_AFTER_RE.test(after)) continue;                              // 360 TL, 180 gün vb.
      return true;
    }
    return false;
  }

  // "770|740|153" → cevapta en az biri var mı
  function codeGroupSatisfied(text, group) {
    return String(group || '').split('|').map((c) => c.trim()).filter(Boolean).some((c) => hasCode(text, c));
  }

  // Arayüz/rapor için okunur biçim: "770|740|153" → "770/740/153"
  function codeGroupLabel(group) {
    return String(group || '').split('|').map((c) => c.trim()).filter(Boolean).join('/');
  }

  function requiredCodesForSpec(rawSpec) {
    const parsed = parseBlockSpec(rawSpec);
    if (!parsed) return null;
    const { block, hitParts, hit } = parsed;
    let groups = [];
    let title = block.title;
    if (hit.noteOnly && hit.hitNotes && hit.hitNotes.length) {
      groups = codeGroupsOf(hit.hitNotes[0]);
      title = hit.hitNotes[0].title || title;
    } else if (hitParts.length) {
      for (const p of hitParts) for (const g of codeGroupsOf(p)) if (!groups.includes(g)) groups.push(g);
    } else if (!block.codesLabel) {
      groups = codeGroupsOf(block);
    }
    return groups.length ? { id: block.id, title, codes: groups } : null;
  }

  // Birden çok blok için tekrarsız zorunlu kod grupları (kalite.js puanlaması ve canlı rozet ortak kullanır)
  function requiredCodeGroups(blockSpecs) {
    const out = [];
    for (const raw of Array.isArray(blockSpecs) ? blockSpecs : []) {
      const req = requiredCodesForSpec(raw);
      if (req) for (const g of req.codes) if (!out.includes(g)) out.push(g);
    }
    return out;
  }

  /*
   * forbid: yasaklı yanlış mevzuat ifadeleri. Tam blokta blok + tüm alt parça/not kuralları; alt parça
   * seçiminde blok + yalnız o parçalar; tek notta yalnız o not. Eşleşme hem metnin kendisinde hem Türkçe
   * küçük harfe çevrilmiş hâlinde aranır (JS /i bayrağı "İ"yi "i" saymaz: "İhraç kayıtlı..." kaçmasın).
   */
  function forbidRulesFor(blockSpecs) {
    const out = [];
    const add = (id, list) => { for (const f of Array.isArray(list) ? list : []) if (f && f.re && !out.some((o) => o.rule === f)) out.push({ id, label: f.label, rule: f }); };
    for (const raw of Array.isArray(blockSpecs) ? blockSpecs : []) {
      const parsed = parseBlockSpec(raw);
      if (!parsed) continue;
      const { block, hitParts, hit } = parsed;
      if (hit.noteOnly && hit.hitNotes && hit.hitNotes.length) { add(block.id, hit.hitNotes[0].forbid); continue; }
      add(block.id, block.forbid);
      const parts = hitParts.length ? hitParts : (block.parts || []);
      for (const p of parts) add(block.id, p.forbid);
      if (!hitParts.length) for (const n of block.notes || []) add(block.id, n.forbid);
    }
    return out;
  }

  function forbidMatches(re, text) {
    const t = String(text || '');
    if (!t) return false;
    re.lastIndex = 0;
    if (re.test(t)) return true;
    re.lastIndex = 0;
    return re.test(t.toLocaleLowerCase('tr-TR'));
  }

  // Cevapta geçen yasaklı yanlış ifadeler: [{ id, label }]
  function findForbidden(text, blockSpecs) {
    return forbidRulesFor(blockSpecs).filter((f) => forbidMatches(f.rule.re, text)).map(({ id, label }) => ({ id, label }));
  }

  /*
   * Rapor için: cevapta geçmeyen ZORUNLU TDHP kodları (3 haneli). Yalnızca kodlar alanından (veya
   * yapılandırılmış alt-parça ":parts:..." belirtilmişse o parçadan) alınır; kod listesi olmayan bloklar atlanır.
   */
  function missingCodes(answer, blockIds) {
    const a = String(answer || '');
    const out = [];
    for (const raw of Array.isArray(blockIds) ? blockIds : []) {
      const req = requiredCodesForSpec(raw);
      if (!req) continue;
      const miss = req.codes.filter((g) => !codeGroupSatisfied(a, g));
      if (miss.length) out.push({ id: req.id, title: req.title, missing: miss });
    }
    return out;
  }

  // Canlı "Söylemediğin Zorunlu Kod" rozeti (Ö4): { required, said, missing } — öğeler kod GRUPLARIDIR ("770|720")
  function checkSpokenCodes(spokenDigitsText, blockSpecs) {
    const a = String(spokenDigitsText || '');
    const required = requiredCodeGroups(blockSpecs);
    const said = required.filter((g) => codeGroupSatisfied(a, g));
    const missing = required.filter((c) => !said.includes(c));
    return { required, said, missing };
  }

  function isTechnicalQuestion(question) {
    return TECH_TERMS.test(norm(question)) || selectAccountingContext(question).length > 0;
  }

  /* Sistem promptuna eklenen 4 kalite kuralı ve referans başlığı (app.js ve test/eval.js ortak kullanır) */
  /*
   * Genel dil saflığı kuralı (TEK kaynak): app.js bunu ana sistem istemine, aramalı isteme, Kısalt / + STAR/Rakam / Çevir
   * düğmelerine, ekran analizine ve soru önerisine ekler; test/eval.js aynı metni kullanır.
   * full: sistem istemi · short: yardımcı istemler · search: Google aramalı istem satırı
   */
  const LANG_RULES = {
    tr: {
      full: 'DİL SAFLIĞI (KESİN KURAL): Cevap %100 akıcı ve sade Türkçe muhasebe diliyle verilir. Soruda, CV\'de, ilanda, notlarda veya aramada İngilizce kelime geçse bile cevaba İngilizce menü, rapor, süreç ya da muhasebe terimi KARIŞTIRMA; her zaman Türkçe karşılığını söyle (payment run→ödeme listesi, 3-way match→üçlü eşleştirme, expense report→masraf formu, write-down→değer düşüklüğü, cutoff→dönemsellik, accrual→tahakkuk, reconciliation→mutabakat, aging→yaşlandırma, migration→veri geçişi, month-end close→ay sonu kapanış, CoA→hesap planı). Parantez içinde İngilizcesini de yazma. İZİNLİ İSTİSNA yalnızca özel adlar ve yerleşik kısaltmalar: ERP, SAP, NetSuite, Logo, Luca, VUK, TFRS, TMS, KDV, GVK, KVK, TDHP, KKEG, IBAN, FIFO, e-Fatura, e-Arşiv, Excel, CSV, şirket/kurum adları ve FOB, MIRO gibi resmî kodlar.',
      short: ' DİL SAFLIĞI: %100 sade Türkçe muhasebe dili; soruda veya cevapta İngilizce terim geçse bile Türkçe karşılığını yaz (payment run→ödeme listesi, 3-way match→üçlü eşleştirme, cutoff→dönemsellik, reconciliation→mutabakat). Yalnızca özel adlar ve yerleşik kısaltmalar (ERP, SAP, NetSuite, Logo, Luca, Excel, KDV, TFRS, TDHP, KKEG vb.) kalabilir.',
      search: 'Arama sonuçları İngilizce olsa bile DİL SAFLIĞI kuralı geçerlidir: cevap %100 Türkçe, İngilizce terim yok.\n'
    },
    en: {
      full: 'LANGUAGE PURITY (HARD RULE): answer in 100% fluent English. Never mix in Turkish words, even if the question, CV, notes, reference or search results contain them; always use the English accounting term. ONLY exception: proper names and abbreviations required when citing Turkish legislation (VUK, KDV, GVK, KVK, TDHP, MUHSGK, TFRS, TMS, e-Fatura, e-Arşiv). Never write KKEG: say "non-deductible expenses".',
      short: ' LANGUAGE PURITY: 100% English; no Turkish words except proper names and abbreviations required for Turkish legislation (VUK, KDV, TDHP, MUHSGK etc.); say "non-deductible expenses", never KKEG.',
      search: 'Even if search results are in Turkish, the LANGUAGE PURITY rule applies: 100% English answer.\n'
    }
  };

  const PROMPT_RULES = {
    lang: LANG_RULES,
    tr: [
      'TEKNİK SORU KALİTE KURALLARI (tüm muhasebe/vergi soruları):',
      '1) SOMUTLUK: "doğru hesap kodları", "gerekli virmanlar", "yasal mevzuat çerçevesinde" gibi yuvarlak/boş cümleler YASAK; referanstaki somut TDHP numaralarını (ör. 191/391, 691/370, 371/193, 646/656) ve teknik adımları (ör. geçmiş yıl zararları mahsubu, KKEG, 700->600 yansıtma) ZORUNLU ADIMLAR sırasıyla bizzat yaz. 4 cümle = 4 ZORUNLU ADIM: son cümle 4. adımın somut kodunu/tarihini/riskini yazar ve orada biter; uzun adımı iki kısa cümleye böl. "süreci mevzuata uygun yönetirim/tamamlarım", "güncel mevzuata göre yürütürüm", "hatasız kapatırım", "titizlikle uyarım" gibi kapanış dolgusu YASAK.',
      '2) SADECE KONUYA ODAKLAN: Referansta geçse bile sorulmayan yan konuları (ör. Kurumlar Vergisinde BA-BS, mükellefiyeti yoksa Turizm Payı) cevaba dolgu olarak asla sokma.',
      '3) BİREBİR SADAKAT: Tarih, oran, taksit ve dosya kurallarını çarpıtma veya kısaltarak anlamını bozma ("Mart ve Temmuz 2 taksit" asla "Mart\'ta 2 taksit" olmaz); referanstaki tarih listelerini (ör. 25\'i KDV-2, 26\'sı MUHSGK, 28\'i KDV-1) eksiksiz yaz, hiçbir maddeyi atlama; KDV mahsup kaydı ayın SON GÜNÜ yapılır, 28\'i yalnız beyan ve ödeme günüdür; resmi defter/beyanname adlarını referanstaki gibi yaz; kod, oran veya tarih uydurma; sorulmadıkça SAP/Logo/Orka gibi ERP adı verme.',
      '4) FORMAT: Markdown/madde işareti/giriş yok; 70-80 kelime hedefle, 85 kelimeyi ASLA aşma; birden fazla blok (karşılaştırma) veya kapanış bloğu geldiyse 95 kelimeye kadar çık ama hiçbir ZORUNLU kodu atlama; 4 adım 5-7 kısa cümleyle anlatılır, cümle başına en çok 15 kelime. Referans tek bir not ise (ZORUNLU ADIMLAR yoksa) 2-3 cümle, 35-55 kelime yeter; uzatmak için dolgu yazma.',
      '5) REFERANS KİLİDİ: Referans bloktaki kanun adı, oran, beyan günü ve Borç/Alacak kodlarının dışına çıkma; zorunlu kod listesindeki her kodu metinde doğal biçimde kullan ("770/740/153" gibi eğik çizgili gruplarda uygun olan biri yeterli).',
      '6) SES DÜZELTME VE TAHMİN YASAĞI: Ses tanımadaki bozuk terimleri (ör. "te de he pe"→TDHP, "te fe re se on beş"→TFRS 15, "muh sgk"→MUHSGK) cevaba yansıtmadan sessizce düzelt. Referansta veya aramada yer almayan güncel had, tavan, oran ya da tebliğ numarasını ezberden uydurma; emin değilsen doğal biçimde "güncel tutar/oran teyit edilmelidir" de.',
      `7) KONU ÖNCELİĞİ: Referans şeridi ve zorunlu kodlar yalnızca sorunun ana konusuna doğrudan uyuyorsa kullanılır. Soru daha spesifik bir alt konuyu soruyorsa (ör. soruda 'ithalat' veya 'VUK/TFRS' geçse bile asıl konu SKT/değeri düşen stok ise) genel şeridi ezberden okuma; doğrudan sorunun kendi mevzuatı ve hesap kodlarıyla cevap ver.`,
      '8) KESİNLEŞMEMİŞ HAD: Yeni yıl tutar/had sorularında (binek oto, fatura/amortisman sınırı vb.) ilgili yılın Resmî Gazete tebliği kesin olarak yayımlanmadıysa, YDO oranıyla hesaplanmış tahmini/küsuratlı rakamları ASLA kesinleşmiş kanuni had gibi sunma; son kesinleşmiş yılın tutarını ver ve yeni yıl hadlerinin Resmî Gazete tebliğiyle (GVK mükerrer md. 123 yuvarlaması) kesinleşeceğini belirt.'
    ],
    en: [
      'TECHNICAL QUALITY RULES (all accounting/tax questions):',
      '1) CONCRETENESS: vague filler like "the correct account codes", "the necessary reclassifications", "within the legal framework" is FORBIDDEN; state the reference\'s exact Turkish chart-of-accounts numbers (e.g. 191/391, 691/370, 371/193, 646/656) and steps (prior-year loss offset, non-deductible expenses, 700->600 reflection) yourself, following its ZORUNLU ADIMLAR order. 4 sentences = 4 ZORUNLU ADIMLAR: the last sentence states step 4\'s concrete code/date/risk and ends there. Closing filler like "I manage the process in line with regulations", "in line with current legislation", "I close it flawlessly" is FORBIDDEN.',
      '2) FOCUS: never pad with side topics that were not asked, even if they appear in the reference (e.g. BA-BS in a corporate tax answer, Tourism Share without liability).',
      '3) FIDELITY: never distort or shorten dates, rates, instalments or filing rules; list every date in a reference date list (e.g. 25th KDV-2, 26th MUHSGK, 28th KDV-1) without skipping any; use official ledger/return names exactly as in the reference; never invent codes, rates or dates; never name ERP/software (SAP, Logo, Orka) unless asked.',
      '4) FORMAT: no markdown, bullets or preamble; aim for 70-80 words and NEVER exceed 85; if several blocks (comparison) or the closing block are given, go up to 95 words but never drop a ZORUNLU code; cover the 4 steps in 5-7 short sentences, max 15 words each; the FIRST sentence answers directly. If the reference is a single note (no ZORUNLU ADIMLAR), 2-3 sentences / 35-55 words is enough; never pad to reach length.',
      '5) REFERENCE LOCK: never go beyond the law names, rates, filing days and debit/credit codes in the reference block; use every code in the mandatory code list naturally in the text (for slash groups such as "770/740/153" the fitting one is enough).',
      '6) STT CLEANUP & NO GUESSING: silently fix speech-recognition errors in accounting terms (e.g. "te de he pe"->TDHP, "TFRS 15", "MUHSGK") without mentioning them. Never invent current thresholds, ceilings, rates or communique numbers missing from the reference or search; if unsure, state naturally that the current figure should be verified.',
      "7) TOPIC PRIORITY: use the reference strip and mandatory codes only when they directly fit the question's main topic. If the question asks about a more specific sub-topic (e.g. it mentions 'import' or 'VUK/TFRS' but is really about expired/impaired inventory), do not recite the general strip; answer with that sub-topic's own rules and account codes.",
      "8) UNCONFIRMED THRESHOLDS: for new-year amounts/thresholds (company car limits, invoice/depreciation limits, etc.), if that year's Official Gazette communique has not been definitively published, NEVER present projected or decimal figures computed with the revaluation rate (YDO) as final legal thresholds; give the last confirmed year's amount and say the new-year figures become final with the Official Gazette communique (rounding under GVK repeated art. 123)."
    ],
    refHeader: {
      tr: 'MEVZUAT REFERANSI (Türkiye 2026, birebir sadık kal; ZORUNLU kodları ve adımları somut yaz, sorulmayan yan konuyu ekleme):',
      en: 'MEVZUAT REFERANSI (Turkey 2026, in Turkish; translate faithfully; write its ZORUNLU codes and steps concretely; skip unasked side topics):'
    }
  };

  /*
   * TDHP hesap kodu ↔ adı kontrolü (Ö1): "153 Satıcılar" gibi kodla adın uyuşmadığı ifadeleri yakalar.
   * Kesinlik öncelikli: yalnızca kodun hemen ardından gelen kelimeler BAŞKA bir hesabın adıyla (ilk 3 kelimeye kadar)
   * tam örtüşür ve kodun KENDİ adıyla örtüşmezse uyarır. Kanun/madde/tebliğ numaraları, büyük sayıların parçaları,
   * alt hesaplar (320.01) ve gider alt hesap adları ("770 taşıt giderleri") uyarı üretmez.
   */
  const TDHP_RAW = '100 Kasa|101 Alınan Çekler|102 Bankalar|103 Verilen Çekler ve Ödeme Emirleri|108 Diğer Hazır Değerler|110 Hisse Senetleri|' +
    '111 Özel Kesim Tahvil Senet ve Bonoları|112 Kamu Kesimi Tahvil Senet ve Bonoları|118 Diğer Menkul Kıymetler|119 Menkul Kıymetler Değer Düşüklüğü Karşılığı|' +
    '120 Alıcılar|121 Alacak Senetleri|122 Alacak Senetleri Reeskontu|126 Verilen Depozito ve Teminatlar|127 Diğer Ticari Alacaklar|128 Şüpheli Ticari Alacaklar|' +
    '129 Şüpheli Ticari Alacaklar Karşılığı|131 Ortaklardan Alacaklar|132 İştiraklerden Alacaklar|133 Bağlı Ortaklıklardan Alacaklar|135 Personelden Alacaklar|' +
    '136 Diğer Çeşitli Alacaklar|137 Diğer Alacak Senetleri Reeskontu|138 Şüpheli Diğer Alacaklar|139 Şüpheli Diğer Alacaklar Karşılığı|150 İlk Madde ve Malzeme|' +
    '151 Yarı Mamuller|152 Mamuller|153 Ticari Mallar|157 Diğer Stoklar|158 Stok Değer Düşüklüğü Karşılığı|159 Verilen Sipariş Avansları|' +
    '170 Yıllara Yaygın İnşaat ve Onarım Maliyetleri|179 Taşeronlara Verilen Avanslar|180 Gelecek Aylara Ait Giderler|181 Gelir Tahakkukları|190 Devreden KDV|' +
    '191 İndirilecek KDV|192 Diğer KDV|193 Peşin Ödenen Vergiler ve Fonlar|195 İş Avansları|196 Personel Avansları|197 Sayım ve Tesellüm Noksanları|' +
    '198 Diğer Çeşitli Dönen Varlıklar|199 Diğer Dönen Varlıklar Karşılığı|220 Alıcılar|221 Alacak Senetleri|222 Alacak Senetleri Reeskontu|' +
    '226 Verilen Depozito ve Teminatlar|231 Ortaklardan Alacaklar|235 Personelden Alacaklar|236 Diğer Çeşitli Alacaklar|240 Bağlı Menkul Kıymetler|242 İştirakler|' +
    '245 Bağlı Ortaklıklar|250 Arazi ve Arsalar|251 Yeraltı ve Yerüstü Düzenleri|252 Binalar|253 Tesis Makine ve Cihazlar|254 Taşıtlar|255 Demirbaşlar|' +
    '256 Diğer Maddi Duran Varlıklar|257 Birikmiş Amortismanlar|258 Yapılmakta Olan Yatırımlar|259 Verilen Avanslar|260 Haklar|261 Şerefiye|' +
    '262 Kuruluş ve Örgütlenme Giderleri|263 Araştırma ve Geliştirme Giderleri|264 Özel Maliyetler|267 Diğer Maddi Olmayan Duran Varlıklar|' +
    '268 Birikmiş Amortismanlar|269 Verilen Avanslar|280 Gelecek Yıllara Ait Giderler|281 Gelir Tahakkukları|291 Gelecek Yıllarda İndirilecek KDV|292 Diğer KDV|' +
    '293 Gelecek Yıllar İhtiyacı Stoklar|294 Elden Çıkarılacak Stoklar ve Maddi Duran Varlıklar|295 Peşin Ödenen Vergiler ve Fonlar|' +
    '297 Diğer Çeşitli Duran Varlıklar|300 Banka Kredileri|301 Finansal Kiralama İşlemlerinden Borçlar|302 Ertelenmiş Finansal Kiralama Borçlanma Maliyetleri|' +
    '303 Uzun Vadeli Kredilerin Anapara Taksitleri ve Faizleri|309 Diğer Mali Borçlar|320 Satıcılar|321 Borç Senetleri|322 Borç Senetleri Reeskontu|' +
    '326 Alınan Depozito ve Teminatlar|329 Diğer Ticari Borçlar|331 Ortaklara Borçlar|335 Personele Borçlar|336 Diğer Çeşitli Borçlar|' +
    '340 Alınan Sipariş Avansları|349 Alınan Diğer Avanslar|350 Yıllara Yaygın İnşaat ve Onarım Hakedişleri|360 Ödenecek Vergi ve Fonlar|' +
    '361 Ödenecek Sosyal Güvenlik Kesintileri|368 Vadesi Geçmiş Ertelenmiş veya Taksitlendirilmiş Vergi ve Diğer Yükümlülükler|369 Ödenecek Diğer Yükümlülükler|' +
    '370 Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları|371 Dönem Kârının Peşin Ödenen Vergi ve Diğer Yükümlülükleri|372 Kıdem Tazminatı Karşılığı|' +
    '373 Maliyet Giderleri Karşılığı|379 Diğer Borç ve Gider Karşılıkları|380 Gelecek Aylara Ait Gelirler|381 Gider Tahakkukları|391 Hesaplanan KDV|392 Diğer KDV|' +
    '393 Merkez ve Şubeler Cari Hesabı|397 Sayım ve Tesellüm Fazlaları|399 Diğer Çeşitli Yabancı Kaynaklar|400 Banka Kredileri|420 Satıcılar|421 Borç Senetleri|' +
    '426 Alınan Depozito ve Teminatlar|431 Ortaklara Borçlar|436 Diğer Çeşitli Borçlar|440 Alınan Sipariş Avansları|472 Kıdem Tazminatı Karşılığı|' +
    '479 Diğer Borç ve Gider Karşılıkları|480 Gelecek Yıllara Ait Gelirler|481 Gider Tahakkukları|500 Sermaye|501 Ödenmemiş Sermaye|' +
    '502 Sermaye Düzeltmesi Olumlu Farkları|503 Sermaye Düzeltmesi Olumsuz Farkları|520 Hisse Senedi İhraç Primleri|522 MDV Yeniden Değerleme Artışları|' +
    '540 Yasal Yedekler|541 Statü Yedekleri|542 Olağanüstü Yedekler|548 Diğer Kâr Yedekleri|549 Özel Fonlar|570 Geçmiş Yıllar Kârları|' +
    '580 Geçmiş Yıllar Zararları|590 Dönem Net Kârı|591 Dönem Net Zararı|600 Yurt İçi Satışlar|601 Yurt Dışı Satışlar|602 Diğer Gelirler|' +
    '610 Satıştan İadeler|611 Satış İskontoları|612 Diğer İndirimler|620 Satılan Mamuller Maliyeti|621 Satılan Ticari Mallar Maliyeti|' +
    '622 Satılan Hizmet Maliyeti|623 Diğer Satışların Maliyeti|630 Araştırma ve Geliştirme Giderleri|631 Pazarlama Satış ve Dağıtım Giderleri|' +
    '632 Genel Yönetim Giderleri|640 İştiraklerden Temettü Gelirleri|641 Bağlı Ortaklıklardan Temettü Gelirleri|642 Faiz Gelirleri|643 Komisyon Gelirleri|' +
    '644 Konusu Kalmayan Karşılıklar|645 Menkul Kıymet Satış Kârları|646 Kambiyo Kârları|647 Reeskont Faiz Gelirleri|648 Enflasyon Düzeltmesi Kârları|' +
    '649 Diğer Olağan Gelir ve Kârlar|653 Komisyon Giderleri|654 Karşılık Giderleri|655 Menkul Kıymet Satış Zararları|656 Kambiyo Zararları|' +
    '657 Reeskont Faiz Giderleri|658 Enflasyon Düzeltmesi Zararları|659 Diğer Olağan Gider ve Zararlar|660 Kısa Vadeli Borçlanma Giderleri|' +
    '661 Uzun Vadeli Borçlanma Giderleri|671 Önceki Dönem Gelir ve Kârları|679 Diğer Olağandışı Gelir ve Kârlar|680 Çalışmayan Kısım Gider ve Zararları|' +
    '681 Önceki Dönem Gider ve Zararları|689 Diğer Olağandışı Gider ve Zararlar|690 Dönem Kârı veya Zararı|' +
    '691 Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları|692 Dönem Net Kârı veya Zararı|698 Enflasyon Düzeltme Hesabı|' +
    '710 Direkt İlk Madde ve Malzeme Giderleri|720 Direkt İşçilik Giderleri|730 Genel Üretim Giderleri|740 Hizmet Üretim Maliyeti|' +
    '750 Araştırma ve Geliştirme Giderleri|760 Pazarlama Satış ve Dağıtım Giderleri|770 Genel Yönetim Giderleri|780 Finansman Giderleri';
  const TR_FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  function foldTr(s) { return String(s || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => TR_FOLD[c]); }
  function wordTokens(s) { return foldTr(s).split(/[^a-z0-9]+/).filter(Boolean); }
  const TDHP = {};
  TDHP_RAW.split('|').forEach((row) => {
    const m = /^(\d{3}) (.+)$/.exec(row);
    if (m) TDHP[m[1]] = { name: m[2], toks: wordTokens(m[2]) };
  });
  const TDHP_CODES = Object.keys(TDHP);
  // Kelime eşleşmesi: ad kelimesinin ilk 5 harfi (kısa kelimede tamamı) aynı olmalı — "satıcılara" ~ "satıcılar", "bin" ≁ "binalar"
  function tokMatch(t, n) { const k = Math.min(5, n.length); return t.length >= k && t.slice(0, k) === n.slice(0, k); }
  function toksMatch(text, name, need) {
    if (need <= 0 || text.length < need) return false;
    for (let i = 0; i < need; i++) if (!tokMatch(text[i], name[i])) return false;
    return true;
  }
  const CODE_LAW_BEFORE = /(?:vuk|kdvk|gvk|kvk|ggk|ötv|ötvk|aatuhk|sgk|tms|tfrs|ias|ifrs|md|mad|madde(?:si)?|sıra|sira|seri|no|nolu|no'lu|no\.lu|numaralı|tebliğ(?:i)?|teblig(?:i)?|sirküler(?:i)?|kanun(?:u)?|sayılı|sayili|karar(?:ı)?|bkk|cbk|rg)\s*[.:]?\s*$/i;
  const SUBACCOUNT_WORD = /^(gider|masra|amort|kira|bakim|sigor|yakit|onari|tamir|haber|elekt|akary|kirta|tems|temsi|seyah|danis|dava|nakli|aidat)/;
  const MAX_TEXT_TOKS = 4;

  // [{ code, said, correct, others: ['320','420'], label }]
  function findCodeNameMismatches(text) {
    const s = String(text || '');
    const out = [];
    const re = /(\d{3})(?![\d])/g;
    let m;
    while ((m = re.exec(s))) {
      const code = m[1];
      const own = TDHP[code];
      if (!own) continue;
      const before = s.slice(Math.max(0, m.index - 18), m.index);
      if (/[\d.,%/]$/.test(before) || /[\d][.,]?\s?$/.test(before)) continue; // daha büyük sayının parçası (1.200.000) veya 770/153 dizisi
      if (CODE_LAW_BEFORE.test(before)) continue; // VUK md. 274, 565 Sıra No, 213 sayılı …
      let after = s.slice(m.index + 3, m.index + 3 + 80);
      if (/^[.,]\d/.test(after)) continue; // alt hesap 320.01 / ondalık
      after = after.replace(/^['’][a-zçğıöşü]+/i, ''); // 191'e, 320'ye
      const seg = after.split(/[.,;:()/+\-–—\n\r\d%=|&→←]/)[0];
      const toks = wordTokens(seg).slice(0, MAX_TEXT_TOKS);
      if (!toks.length) continue;
      if (/^(nolu|numarali|kodlu|no|hesap|hesabi|hesabina|hesabindan|hesapta|hesabin|hesaba)$/.test(toks[0])) continue;
      const ownNeed = Math.min(2, own.toks.length, toks.length);
      if (toksMatch(toks, own.toks, ownNeed)) continue;
      const ownExpense = /^[67]/.test(code);
      const others = TDHP_CODES.filter((c) => {
        if (c === code) return false;
        const o = TDHP[c];
        if (o.name === own.name) return false;
        const need = Math.min(3, o.toks.length);
        if (!toksMatch(toks, o.toks, need)) return false;
        if (o.toks.length === 1 && (ownExpense || toks.slice(1).some((t) => SUBACCOUNT_WORD.test(t)))) return false;
        return true;
      });
      if (!others.length) continue;
      if (out.some((x) => x.code === code)) continue;
      const otherName = TDHP[others[0]].name;
      const said = seg.trim().split(/\s+/).slice(0, Math.max(1, Math.min(3, TDHP[others[0]].toks.length))).join(' ');
      out.push({ code, said, correct: own.name, others: others.slice(0, 2),
        label: `${code} = ${own.name}; "${said}" ${others.slice(0, 2).join('/')} (${otherName})` });
    }
    return out;
  }
  function tdhpName(code) { const r = TDHP[String(code)]; return r ? r.name : ''; }

  /*
   * Ö13: Gemini/ağ hatasında gösterilecek çevrimdışı referans kartı. Seçili blokların şeridi ve ilk 2 adımı/parçası;
   * yapay zekâ cevabı olmadığını açıkça belirtir. Toplam ≤ 900 karakter.
   */
  function clipText(s, n) { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; }
  function offlineFallback(blocks, isEn, extra) {
    const list = (Array.isArray(blocks) ? blocks : []).filter(Boolean).slice(0, 2);
    const ex = String(extra || '').trim();
    if (!list.length && !ex) return '';
    const out = [isEn ? 'OFFLINE REFERENCE (no AI answer — read the rule below):' : 'ÇEVRİMDIŞI REFERANS (yapay zekâ cevabı yok — kuralı buradan söyle):'];
    if (ex) out.push(clipText(ex, 260));
    for (const b of list) {
      const strip = String(b.strip || '').trim();
      if (strip) out.push(strip);
      const src = (Array.isArray(b.parts) && b.parts.length ? b.parts : (b.steps || []))
        .map((x) => (typeof x === 'string' ? x : (x && x.text) || '')).filter(Boolean);
      src.slice(0, 2).forEach((t, i) => out.push(`${i + 1}) ${clipText(t, 220)}`));
    }
    const txt = out.join('\n');
    return txt.length > 900 ? txt.slice(0, 899) + '…' : txt;
  }

  /*
   * Oran ve hadler: beyanname motoru, fatura fişi ve bordro hesabının tek kaynağı. Yukarıdaki bloklarla aynı kuralların sayısal hâlidir
   * (test metinle sayıyı karşılaştırır). İstemlere GİRMEZ (canlı cevaba token eklemez).
   * Her değer KENDİ geçerlilik aralığı ve kesinleşme durumuyla durur; "hangi yıl" diye tek bir bayrak yoktur:
   *   { deger, yil, baslangic, bitis, durum: 'kesin' | 'bekliyor', kaynak }
   *   - Değer, işlemin TARİHİNE göre hadBul(anahtar, tarih) ile seçilir. bitis null: değiştirilene kadar geçerli.
   *   - 'bekliyor': tutar bu tabloya işlenmedi (Resmî Gazete'de yayımlanmadı ya da yayımlandı ama resmî rakam buraya girilmedi).
   *     deger her zaman null'dır; yeniden değerleme oranıyla tahmin yazılmaz, o tutara bağlı fiş ve beyanname kilitli kalır.
   *   - Tebliğ çıkınca yalnız ilgili 'bekliyor' kaydına deger ve kaynak yazılır, durum 'kesin' olur; eski yılın kaydı silinmez.
   *   - Tablo 1.1.2026'dan başlar: daha eski tarih için kayıt yoktur, hadBul null döner.
   *   - Kullanıcının onayladığı güncellemeler (mevzuat-override.json) açılışta bu tablonun üzerine birleşir: aşağıda TABLO.
   */
  // 01.01.2027 kontrolü: 2027 gelir vergisi tarifesi, yemek/ulaşım istisnası, vergiye uyumlu mükellef indirimi ve binek araç sınırları (337 S.No. GVK GT),
  // VUK hadleri (602 S.No. VUK GT), e-Arşiv sınırı (603 S.No. VUK GT), maktu damga vergileri ve damga üst sınırı (72 Seri No.lu DVK GT) RG 31.12.2026/33477 5. Mükerrer'den işlendi.
  // Rakamı buraya girilmeyen 2027 tutarları (özel usulsüzlük cezası, harç tarifesi, KDV iade alt sınırı, değerli konut ve veraset
  // tarifeleri, asgari ücret desteği) 'bekliyor' kalır: yeniden değerleme oranıyla tahmin yazılmaz, resmî rakam girilince 'kesin' olur
  const HAD_KONTROL = '2027-01-01'; // tablonun Resmî Gazete ile son karşılaştırıldığı gün
  const dondur = (x) => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.values(x).forEach(dondur); Object.freeze(x); } return x; };
  const kesin = (deger, kaynak, baslangic, bitis = null) => ({ deger, yil: Number(baslangic.slice(0, 4)), baslangic, bitis, durum: 'kesin', kaynak });
  const surekli = (deger, kaynak) => kesin(deger, kaynak, '2026-01-01');
  const y26 = (deger, kaynak) => kesin(deger, kaynak, '2026-01-01', '2026-12-31');
  const y27 = (deger, kaynak) => kesin(deger, kaynak, '2027-01-01', '2027-12-31');
  const bekle27 = (kaynak, ek = {}) => ({ deger: null, yil: 2027, baslangic: '2027-01-01', bitis: '2027-12-31', durum: 'bekliyor', kaynak, ...ek });
  const had = (ad, birim, ...kayit) => ({ ad, birim, kayit });
  const HADLER = dondur({
    // Asgari ücret ve SGK
    'ucret.brut': had('Brüt asgari ücret (aylık)', 'TL', y26(33030, 'Asgari Ücret Tespit Komisyonu Kararı'), y27(42966, 'Asgari Ücret Tespit Komisyonu Kararı 2026/1 (RG 25.12.2026/33471)')),
    'ucret.net': had('Net asgari ücret (aylık)', 'TL', y26(28075.50, 'Asgari Ücret Tespit Komisyonu Kararı'), y27(36521.10, 'Asgari Ücret Tespit Komisyonu Kararı 2026/1 (RG 25.12.2026/33471)')),
    'ucret.gunluk': had('Brüt asgari ücret (günlük)', 'TL', y26(1101, 'Asgari Ücret Tespit Komisyonu Kararı'), y27(1432.20, 'Asgari Ücret Tespit Komisyonu Kararı 2026/1 (RG 25.12.2026/33471)')),
    'ucret.destek': had('Asgari ücret desteği', 'TL', bekle27('Komisyonun önerisi 2.270 TL; yasal düzenleme çıkmadan hesaba katılmaz', { oneri: 2270 })),
    'sgk.tavan': had('SGK prime esas kazanç tavanı (aylık)', 'TL', y26(297270, '5510 md. 82: asgari ücretin 9 katı'), y27(386694, '5510 md. 82: asgari ücretin 9 katı')),
    'sgk.taban': had('SGK prime esas kazanç tabanı (aylık)', 'TL', y26(33030, '5510 md. 82: brüt asgari ücret'), y27(42966, '5510 md. 82: brüt asgari ücret')),
    'sgk.imalatPuan': had('İmalatta SGK işveren indirimi', 'puan', kesin(5, '5510 geçici md. 108 (12145 s. CK, RG 24.12.2026/33470)', '2026-01-01', '2027-12-31')),
    'sgk.genelPuan': had('Diğer sektörlerde SGK işveren indirimi', 'puan', surekli(2, '5510 md. 81/ı')),
    // Gelir ve kurumlar vergisi
    'gv.tarife': had('Gelir vergisi tarifesi (ücret dışı)', 'dilim', y26([[0, 15], [190000, 20], [400000, 27], [1000000, 35], [5300000, 40]], 'GVK md. 103 (332 S.No. GVK GT)'), y27([[0, 15], [240000, 20], [500000, 27], [1270000, 35], [6700000, 40]], 'GVK md. 103 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'gv.tarifeUcret': had('Gelir vergisi tarifesi (ücret)', 'dilim', y26([[0, 15], [190000, 20], [400000, 27], [1500000, 35], [5300000, 40]], 'GVK md. 103 (332 S.No. GVK GT)'), y27([[0, 15], [240000, 20], [500000, 27], [1900000, 35], [6700000, 40]], 'GVK md. 103 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'gv.gecici': had('Geçici vergi (şahıs)', '%', surekli(15, 'GVK mük. md. 120')),
    'gv.uyumluUst': had('Vergiye uyumlu mükellef indirimi üst sınırı', 'TL', y27(15000000, 'GVK mük. md. 121 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'istisna.yemek': had('Günlük yemek bedeli istisnası', 'TL', y27(380, 'GVK md. 23/8 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'istisna.yol': had('Günlük ulaşım bedeli istisnası', 'TL', y27(200, 'GVK md. 23/10 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'kv.genel': had('Kurumlar vergisi, genel oran', '%', surekli(25, 'KVK md. 32')),
    'kv.finans': had('Kurumlar vergisi, finans kurumları', '%', surekli(30, 'KVK md. 32')),
    'kv.asgari': had('Yurt içi asgari kurumlar vergisi', '%', surekli(10, 'KVK md. 32/C')),
    'kv.ihracatPuan': had('İhracat kazancında indirim', 'puan', surekli(5, 'KVK md. 32/7')),
    'kv.uretim': had('Uygun üretim kazancında kurumlar vergisi', 'kural',
      y26({ puan: 1, zirai: false }, 'KVK md. 32/8: yalnız sanayi sicil belgeli üretimde 1 puan indirim'),
      kesin({ oran: 12.5, zirai: true, haric: ['kıymetli maden rafinerisi', 'petrol rafinerisi', 'tütün mamulü üreticisi', 'alkollü içki üreticisi'] }, 'KVK md. 32/8 (7582 md. 8; 7599 md. 11, RG 10.12.2026/33456)', '2027-01-01')),
    'kv.tamamlayici': had('Asgari tamamlayıcı kurumlar vergisi', '%', surekli(15, 'KVK ek md. 1-11')),
    'stopaj.kira': had('Kira stopajı', '%', surekli(20, 'GVK md. 94/5-a')),
    'stopaj.smk': had('Serbest meslek stopajı', '%', surekli(20, 'GVK md. 94/2-b')),
    'stopaj.yillaraSari': had('Yıllara sari işte stopaj', '%', surekli(5, 'GVK md. 94/3')),
    'stopaj.karPayi': had('Kâr payı stopajı', '%', surekli(15, 'GVK md. 94/6 (9286 s. CK)')),
    // Gider kısıtları
    'binek.kira': had('Binek araç aylık kira gider sınırı (KDV hariç)', 'TL', y26(46000, 'GVK md. 40/1 (332 S.No. GVK GT)'), y27(58000, 'GVK md. 40/1 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'binek.vergi': had('Binek araçta ÖTV + KDV gider sınırı', 'TL', y26(1200000, 'GVK md. 40/1 (332 S.No. GVK GT)'), y27(1500000, 'GVK md. 40/1 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'binek.amortisman': had('Binek araç amortisman sınırı (vergiler hariç)', 'TL', y26(1380000, 'GVK md. 40/7 (332 S.No. GVK GT)'), y27(1700000, 'GVK md. 40/7 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'binek.amortismanVergili': had('Binek araç amortisman sınırı (ÖTV + KDV dahil)', 'TL', y26(2600000, 'GVK md. 40/7 (332 S.No. GVK GT)'), y27(3300000, 'GVK md. 40/7 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'binek.kkeg': had('Binek araç giderinde KKEG payı', '%', surekli(30, 'GVK md. 40/5')),
    'kkeg.finansman': had('Finansman gider kısıtlaması', '%', surekli(10, 'KVK md. 11/1-i, GVK md. 41/9')),
    // VUK
    'vuk.fatura': had('Fatura düzenleme sınırı', 'TL', y26(12000, 'VUK md. 232 (588 S.No. VUK GT)'), y27(15000, 'VUK md. 232 (602 S.No. VUK GT, RG 31.12.2026/33477 5. Mük.)')),
    'vuk.demirbas': had('Demirbaşta doğrudan gider sınırı', 'TL', y26(12000, 'VUK md. 313 (588 S.No. VUK GT)'), y27(15000, 'VUK md. 313 (602 S.No. VUK GT, RG 31.12.2026/33477 5. Mük.)')),
    'vuk.supheli': had('Şüpheli alacakta küçük alacak sınırı', 'TL', y27(31000, 'VUK md. 323 (602 S.No. VUK GT, RG 31.12.2026/33477 5. Mük.)')),
    'vuk.bilanco': had('Bilanço esasına göre defter tutma hadleri', 'had', y27({ alis: 3100000, satis: 4400000, hizmet: 1500000 }, 'VUK md. 177 (602 S.No. VUK GT, RG 31.12.2026/33477 5. Mük.)')),
    'vuk.usulsuzluk': had('Faturada asgari özel usulsüzlük cezası', 'TL', y26(17000, 'VUK md. 353 (588 S.No. VUK GT)'), bekle27('Vergi Usul Kanunu Genel Tebliği')),
    'vuk.tevsik': had('Tahsilat ve ödemede banka zorunluluğu sınırı', 'TL', surekli(30000, '459 S.No. VUK GT (575 ile değişik)')),
    'vuk.earsiv': had('Basit usul ve işletme hesabında kâğıt fatura sınırı', 'TL', y26(3000, '589 S.No. VUK GT (RG 31.12.2025/33124 5. Mük.)'), y27(5000, '603 S.No. VUK GT (RG 31.12.2026/33477 5. Mük.): vergiler dahil 5.000 TL\'yi aşan fatura e-Arşiv'), kesin(0, '603 S.No. VUK GT: tutarına bakılmaksızın e-Arşiv', '2028-01-01')),
    'vuk.bilgiFisi': had('ÖKC bilgi fişi', 'kural', y26('düzenlenir', '509 S.No. VUK GT (Bilgi Fişi tanımı)'), kesin('kaldırıldı', '598 S.No. VUK GT (RG 24.11.2026/33440; 1.1.2027\'den itibaren)', '2027-01-01')),
    'vuk.enflasyon': had('VUK enflasyon düzeltmesi', 'kural', kesin('uygulanmıyor', 'VUK geçici md. 37 (7571 md. 34, RG 25.12.2025/33118); işlenmiş altın-gümüş ve TMS 29 ayrı', '2026-01-01', '2027-12-31')),
    'vuk.ydo': had('Yeniden değerleme oranı', '%', y26(27.83, '599 S.No. VUK GT (RG 24.11.2026/33440)')),
    'harc.tarife': had('Harç tarifeleri', 'tarife', y26('98 Seri No.lu tebliğ tarifesi', 'Harçlar Kanunu Genel Tebliği (Seri No: 98)'), bekle27('Harçlar Kanunu Genel Tebliği')),
    // KDV
    'kdv.oranlar': had('KDV oranları', '%', surekli([20, 10, 1], 'KDVK md. 28 (7346 s. CK)')),
    'kdv.sorumlu': had('Sorumlu sıfatıyla KDV, genel oran', '%', surekli(20, 'KDVK md. 9, 28')),
    'kdv.hasilat': had('Hasılat esaslı KDV, şehir içi yolcu taşıma', '%', surekli(1.5, 'KDVK md. 38 (718 s. CK)')),
    'kdv.tevkifatAlt': had('Kısmi KDV tevkifatı alt sınırı (KDV dahil)', 'TL', y26(12000, 'KDVGUT I/C-2.1.3 (VUK 232 haddi)'), y27(15000, 'KDVGUT I/C-2.1.3 (VUK 232 haddi: 602 S.No. VUK GT, RG 31.12.2026/33477 5. Mük.)')),
    'kdv.iadeAlt': had('İndirimli oranda KDV iadesi alt sınırı', 'TL', y26(164000, 'KDVK md. 29/2 (56 Seri No.lu KDVGUT değişikliği)'), bekle27('KDV Genel Uygulama Tebliği değişikliği (Seri No: 59)')),
    // Damga ve diğer vergiler
    'damga.sozlesme': had('Damga vergisi, sözleşme', 'binde', surekli(9.48, '488 s.K. (1) sayılı tablo I/A-1')),
    'damga.kira': had('Damga vergisi, kira sözleşmesi', 'binde', surekli(1.89, '488 s.K. (1) sayılı tablo I/A-2')),
    'damga.ucret': had('Damga vergisi, ücret', 'binde', surekli(7.59, '488 s.K. (1) sayılı tablo IV/1-b')),
    'damga.ust': had('Kâğıt başına damga vergisi üst sınırı', 'TL', y26(29115961.10, '488 s.K. md. 14 (71 Seri No.lu DVK GT)'), y27(37218933, '488 s.K. md. 14 (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.beyanKdv': had('Damga vergisi, KDV (1 ve 2 No.lu) ve geçici vergi beyannamesi', 'TL', y27(1011.10, '488 s.K. (1) sayılı tablo IV/2-bc, be (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.beyanMuhsgk': had('Damga vergisi, muhtasar ve prim hizmet beyannamesi', 'TL', y27(1201.20, '488 s.K. (1) sayılı tablo IV/2-f (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.beyanGelir': had('Damga vergisi, yıllık gelir vergisi beyannamesi', 'TL', y27(1520.50, '488 s.K. (1) sayılı tablo IV/2-ba (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.beyanKurumlar': had('Damga vergisi, kurumlar vergisi beyannamesi', 'TL', y27(2052.60, '488 s.K. (1) sayılı tablo IV/2-bb (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.sgkBelge': had('Damga vergisi, SGK aylık prim ve hizmet belgesi', 'TL', y27(752.60, '488 s.K. (1) sayılı tablo IV/2-e (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.bilanco': had('Damga vergisi, bilanço', 'TL', y27(787.80, '488 s.K. (1) sayılı tablo III/2-ba (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'damga.gelirTablosu': had('Damga vergisi, gelir tablosu', 'TL', y27(376, '488 s.K. (1) sayılı tablo III/2-bb (72 Seri No.lu DVK GT, RG 31.12.2026/33477 5. Mük.)')),
    'konaklama': had('Konaklama vergisi', '%', kesin(1, '6802 md. 34 (12059 s. CK)', '2026-01-01', '2027-12-31')),
    'dhv': had('Dijital hizmet vergisi', '%', y26(5, '7194 md. 5 (10767 s. CK, RG 25.12.2025/33118)'), kesin(2.5, '7194 md. 5 (10767 s. CK, RG 25.12.2025/33118)', '2027-01-01')),
    'turizm': had('Turizm payı', 'binde', surekli({ konaklama: 7.5, yeme: 7.5, deniz: 7.5, acente: 0.75 }, '7183 s.K. md. 6')),
    'bsmv': had('BSMV, genel oran', '%', surekli(5, '6802 md. 33')),
    'etv': had('Elektrik ve havagazı tüketim vergisi', '%', surekli({ sanayi: 1, diger: 5 }, '2464 md. 38')),
    'oiv': had('Özel iletişim vergisi', '%', surekli(10, '6802 md. 39')),
    'sov': had('Şans oyunları vergisi', '%', surekli({ bahis: 5, at: 7, diger: 10 }, '5602 md. 6 (8003 s. CK)')),
    'dkv': had('Değerli konut vergisi dilimleri', 'dilim', y26([[17711000, 3], [26567000, 6], [35425000, 10]], '1319 md. 42-49'), bekle27('Emlak Vergisi Kanunu Genel Tebliği')),
    'viv': had('Veraset ve intikal vergisi istisna ve dilimleri', 'dilim', y26({ dilim: [3000000, 7000000, 15000000, 30000000], veraset: [1, 3, 5, 7, 10], ivazsiz: [10, 15, 20, 25, 30], cocukEs: 2907136, tekEs: 5817845, ivazsizIstisna: 66935 }, '7338 s.K. (57 S.No. GT)'), bekle27('Veraset ve İntikal Vergisi Kanunu Genel Tebliği')),
    // Dış ticaret
    'ibkb.satis': had('İhracat bedelinin Merkez Bankası\'na satışı', '%', kesin(35, 'İhracat Genelgesi geçici md. 4 (31.01.2027 dahil)', '2026-01-01', '2027-01-31'))
  });
  /*
   * Yerleşik tablo (HADLER) + kullanıcının onayladığı güncellemeler = geçerli tablo (TABLO). Aşağıdaki bütün okumalar TABLO'dandır.
   * Dosya yoksa ya da tek kaydı bile geçersizse TABLO yerleşik tablonun kendisidir; nedeni ONAYLI.hata alanında durur (renderer/mevzuat_override.js).
   */
  const { hadler, ...ONAYLI } = onayliYukle(HADLER); const TABLO = dondur(hadler); dondur(ONAYLI);
  // Verilen günde (YYYY-AA-GG) geçerli kayıt. Tabloda o gün için kayıt yoksa null
  function hadBul(anahtar, tarih) {
    const h = TABLO[anahtar]; if (!h) throw new Error(`Tanımsız had: ${anahtar}`);
    const t = String(tarih || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
    const gun = new Date(t + 'T00:00:00Z');
    if (!Number.isFinite(gun.getTime()) || gun.toISOString().slice(0, 10) !== t) return null;
    const k = h.kayit.find((x) => t >= x.baslangic && (!x.bitis || t <= x.bitis)); return k ? { ...k, anahtar, ad: h.ad, birim: h.birim } : null;
  }
  // Yalnız kesinleşmiş değer; bekleyen ya da tanımsız dönemde null
  const hadDegeri = (anahtar, tarih) => { const h = hadBul(anahtar, tarih); return h && h.durum === 'kesin' ? h.deger : null; };
  /*
   * Bir yılın durumu (arayüz ve rapor): kesin → o yıla özgü kesinleşenler, suren → tarihi değişmeden sürenler, bekliyor → yayımlanmayanlar.
   * Yıl içinde biten kural (ör. İBKB 31.01.2027) bitis alanıyla gelir.
   */
  function hadDurumu(yil) {
    const bas = `${yil}-01-01`; const son = `${yil}-12-31`; const s = { yil: Number(yil), kesin: [], suren: [], bekliyor: [] };
    Object.entries(TABLO).forEach(([anahtar, h]) => h.kayit.filter((k) => k.baslangic <= son && (!k.bitis || k.bitis >= bas)).forEach((k) => {
      const x = { ...k, anahtar, ad: h.ad, birim: h.birim }; (k.durum !== 'kesin' ? s.bekliyor : k.baslangic >= bas || k.bitis ? s.kesin : s.suren).push(x);
    }));
    return s;
  }
  // Bir günün oranları tek nesnede (BEYAN biçimi). Kesinleşmemiş ya da kaydı olmayan değer null'dır; kullanan yer önce kilitler
  function oranSeti(tarih) {
    const d = (k) => hadDegeri(k, tarih); const u = d('kv.uretim') || {};
    return Object.freeze({
      tarih, kdvOran: d('kdv.oranlar'), sorumluKdv: d('kdv.sorumlu'), kdvHasilat: d('kdv.hasilat'),
      kv: d('kv.genel'), kvFinans: d('kv.finans'), kvAsgari: d('kv.asgari'), ihracatPuan: d('kv.ihracatPuan'), uretimPuan: u.puan || null, uretimOran: u.oran || null, uretimHaric: u.haric || null,
      geciciSahis: d('gv.gecici'), gvDiger: d('gv.tarife'), stopajKira: d('stopaj.kira'), stopajSmk: d('stopaj.smk'), yillaraSari: d('stopaj.yillaraSari'), stopajKar: d('stopaj.karPayi'),
      binekKkeg: d('binek.kkeg'), finansmanKkeg: d('kkeg.finansman'), damga: Object.freeze({ sozlesme: d('damga.sozlesme'), kira: d('damga.kira'), ucret: d('damga.ucret'), ust: d('damga.ust') }),
      konaklama: d('konaklama'), turizm: d('turizm'), bsmv: d('bsmv'), etv: d('etv'), atv: d('kv.tamamlayici'), dhv: d('dhv'), oiv: d('oiv'), sov: d('sov'), dkv: d('dkv'), viv: d('viv')
    });
  }
  // 2026 görünümü ve beyan günleri. Dönemi 2026 olmayan hesap bunu KULLANMAZ: oranSeti(tarih) ya da hadBul(anahtar, tarih) ile seçer
  const BEYAN = Object.freeze({
    ...oranSeti('2026-12-31'), yil: 2026, uretimOran2027: hadDegeri('kv.uretim', '2027-01-01').oran, konaklamaBitis: hadBul('konaklama', '2027-01-01').bitis,
    dhv: Object.freeze({ 2026: hadDegeri('dhv', '2026-01-01'), 2027: hadDegeri('dhv', '2027-01-01') }),
    gun: Object.freeze({ kdv1: 28, kdv2: 25, kdv3: 28, kdv4: 28, muhsgk: 26, damga: 26, konaklama: 26, gecici: 17, bsmv: 15, oiv: 15, kkdf: 15, otv: 15, otv1: [25, 10], sov: 20, etv: 20, dkv: 20, damgaMunferit: 15 })
  });

  return { VERSION, VERIFIED_AT, BLOCKS, EXPIRING, HADLER: TABLO, HAD_YERLESIK: HADLER, HAD_ONAYLI: ONAYLI, HAD_KONTROL, hadBul, hadDegeri, hadDurumu, oranSeti, BEYAN, MIN_SCORE, norm, scoreBlocks, clearAnalysis, setSektorKaynak, selectAccountingContext, formatReference,
    needsLiveCheck, checkFreshness, isAccountingFollowUp, isTechnicalQuestion, isShortReference, isWideReference, stripTrailingFiller, PROMPT_RULES,
    glossaryFor, missingCodes, checkSpokenCodes, quickJournalStrip, extractTdhpCodes, setCorrections, blockFullText,
    requiredCodeGroups, codeGroupSatisfied, codeGroupLabel, forbidRulesFor, findForbidden,
    findCodeNameMismatches, tdhpName, offlineFallback };
}));
