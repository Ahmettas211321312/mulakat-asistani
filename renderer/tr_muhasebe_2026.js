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
 * - İçerik 12.12.2026 itibarıyla doğrulanmıştır; mevzuat değişirse ilgili bloğun
 *   codes/steps metnini güncellemek yeterlidir.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TR_MUHASEBE_2026 = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '2026.12-v11';
  const VERIFIED_AT = '2026-12-12';   // içeriğin son doğrulandığı gün

  /*
   * Süreli kurallar: bitiş tarihi geçince açılışta uyarı verilir, ilgili bloğa
   * "süresi doldu" notu eklenir ve o konudaki sorular Google ile doğrulanır.
   */
  const EXPIRING = [
    // key: onaylı bir düzeltme bu ifadeyi değiştirdiyse kural güncellenmiş sayılır ve uyarı kalkar
    { block: 'dis_ticaret', until: '2027-01-31', label: 'İBKB %35 zorunlu döviz satışı', part: 'ihracat', key: '31.01.2027' },
    { block: 'diger_hesap_vergiler', until: '2027-12-31', label: 'Konaklama Vergisi %1 indirimli oran', part: 'konaklama', key: '31.12.2027' },
    { block: 'kurumlar_vergisi', until: '2027-12-31', label: 'VUK enflasyon düzeltmesi ertelemesi (2025-2027)', note: 'enflasyon', key: '2027' }
  ];

  /*
   * keys: [anahtar, ağırlık]. ASCII'ye katlanmış metinde kelime başından eşleşir (Türkçe ekler serbest).
   * Sonunda "$" olan anahtar kelime sonunda bitmek zorundadır (kdv 1$ ≠ kdv 10).
   * Ağırlık ≥ 5 → "güçlü" terim: bir blok ancak güçlü terimle ikinci blok olarak eklenebilir.
   */
  const BLOCKS = [
    {
      id: 'kdv1',
      title: 'KDV-1',
      codes: '191 İndirilecek KDV, 391 Hesaplanan KDV, 190 Devreden KDV, 360 Ödenecek Vergi ve Fonlar',
      steps: [
        'e-Fatura/e-Arşiv listeleri ile mizandaki 191 ve 391 bakiyelerinin mutabakatı.',
        'Ay sonu mahsubu 391 (B) / 191 (A); 191 büyükse fark 190 Devreden KDV (B), 391 büyükse fark 360 Ödenecek KDV (A).',
        'İzleyen ayın 28\'i KDV-1 beyanı ve ödemesi.',
        'Risk: KKEG niteliğindeki giderlerin KDV\'si ve ödenmemiş KDV-2 191\'de indirim konusu yapılamaz.'
      ],
      keys: [
        ['kdv 1$', 8], ['kdv1$', 8], ['1 no lu', 7], ['1 numarali', 7], ['kdv', 3], ['katma deger', 3],
        ['indirilecek kdv', 6], ['hesaplanan kdv', 6], ['devreden kdv', 6], ['191$', 5], ['391$', 5], ['190$', 4],
        ['kdv mahsub', 6], ['kdv beyan', 4], ['vat return', 7], ['vat$', 3], ['input vat', 6], ['output vat', 6]
      ]
    },
    {
      id: 'kdv2_tevkifat',
      title: 'KDV-2 ve Tevkifat',
      codes: '360 Ödenecek Vergi ve Fonlar (sorumlu sıfatıyla KDV), 191 İndirilecek KDV, 320 Satıcılar',
      steps: [
        'Kısmi ve tam tevkifatlı alışlar ile yurt dışı hizmet alımları ayrıştırılır (KDV-2 ikisini de kapsar).',
        'KDV\'nin tamamı 191 (B); tevkif edilen KDV 360 Sorumlu Sıfatıyla KDV (A), tevkif dışı kısım 320 ile satıcıya ödenir.',
        'İzleyen ayın 25\'i KDV-2 beyanı ve ödemesi.',
        'KRİTİK: Ödenmeyen KDV-2, KDV-1\'de 191 hesapta indirim konusu yapılamaz.'
      ],
      keys: [
        ['kdv 2$', 8], ['kdv2$', 8], ['2 no lu', 7], ['2 numarali', 7], ['tevkifat', 7], ['tevkif', 6],
        ['sorumlu sifat', 7], ['yurt disi hizmet', 7], ['yurtdisi hizmet', 7], ['reverse charge', 7], ['withholding vat', 7], ['withholding', 4]
      ]
    },
    {
      id: 'bordro_muhsgk',
      title: 'Bordro ve MUHSGK',
      codes: '770/720 ücret gideri (B); 335 Personele Borçlar, 360 Ödenecek Vergi ve Fonlar (GV ve damga stopajı), 361 Ödenecek SGK Kesintileri (A)',
      steps: [
        'Puantaj, fazla mesai, izin/rapor, avans ve BES kesintileri; SGK işe giriş-çıkış bildirgeleri ve teşvik kontrolü.',
        'Ücret tahakkuku 770/720 (B); 335, 360, 361 (A).',
        'Ayın 26\'sı MUHSGK beyanı ve stopaj ödemesi.',
        'Ay sonu SGK, işsizlik ve Bağ-Kur primi ödemesi; 10+ çalışanda İŞKUR aylık işgücü çizelgesi.'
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
      codes: '646/656 kur farkı, 770/257 amortisman, 621/153 veya 620/152 SMM, 770→771→632 yansıtma, 193 Peşin Ödenen Vergiler ve Fonlar, 360 Ödenecek Vergi ve Fonlar',
      steps: [
        'Yılda 4 dönem: 17 Mayıs, 17 Ağustos, 17 Kasım, 17 Şubat.',
        'Dönem sonu TCMB kuruyla kur değerlemesi (646/656), amortisman (770/257), SMM (621/153 veya 620/152) ve 700→600 yansıtma (770→771→632).',
        'Ticari kâra KKEG eklenip istisnalar düşülerek mali kâr bulunur.',
        'Tahakkuk SADECE 193 (B) / 360 (A) yapılır; 370-371 asla 3 aylıkta kullanılmaz.'
      ],
      keys: [
        ['gecici vergi', 8], ['provisional tax', 8], ['advance tax', 7], ['193$', 5], ['kur degerleme', 3], ['3 aylik vergi', 7],
        ['17 subat', 6], ['17 mayis', 6], ['17 agustos', 6], ['17 kasim', 6], ['ceyreklik vergi', 7]
      ]
    },
    {
      id: 'kurumlar_vergisi',
      title: 'Kurumlar Vergisi',
      codes: '691 Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları, 370 Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları, 371 Dönem Kârının Peşin Ödenen Vergi ve Diğer Yükümlülükleri (-), 193 Peşin Ödenen Vergiler ve Fonlar, 360 Ödenecek Vergi ve Fonlar',
      steps: [
        'Ticari kâr + KKEG - istisnalar - geçmiş yıl zararları (son 5 yıl) = mali kâr.',
        'Genel oran %25, finans kuruluşlarında %30.',
        '31 Aralık yıl sonunda 691 (B) / 370 (A) vergi karşılığı ve yıl içinde ödenen 4 dönem geçici verginin 371 (B) / 193 (A) virmanı.',
        'Nisan ayı sonuna kadar beyan ve tek seferde ödeme; kapatma kaydı 370 (B) / 371 (A) / 360 (A) farkı.'
      ],
      keys: [
        ['kurumlar vergisi', 8], ['kurumlar', 4], ['corporate tax', 8], ['corporate income tax', 8], ['mali kar', 6],
        ['ticari kar', 4], ['kkeg', 6], ['kanunen kabul edilmeyen', 6], ['gecmis yil zarar', 7], ['zarar mahsub', 6],
        ['vergi karsilig', 6], ['tax provision', 6], ['691$', 6], ['370$', 6], ['371$', 6]
      ],
      // Not: yalnızca enflasyon sorulursa bloğun kalanı (KV adımları) dolgu olmasın diye tek başına gider
      notes: [
        { id: 'enflasyon', title: 'VUK Enflasyon Düzeltmesi',
          text: 'VUK enflasyon düzeltmesi 2025, 2026 ve 2027 hesap dönemlerinde (geçici vergi dönemleri dahil) ertelendi; bu dönemlerde mali tablolar vergi açısından enflasyona göre düzeltilmez.',
          keys: [['enflasyon', 8], ['inflation', 7]] }
      ]
    },
    {
      id: 'gelir_vergisi',
      title: 'Gelir Vergisi (Şahıs İşletmesi)',
      codes: '193 Peşin Ödenen Vergiler ve Fonlar (yıl içi geçici vergiler); yıllık gelir vergisi işletmeye gider yazılamaz (KKEG)',
      steps: [
        'Şahıs işletmesinde ticari kâr + KKEG - istisnalar - geçmiş yıl zararları (son 5 yıl) = matrah.',
        'Artan oranlı tarife (%15-%40) uygulanır.',
        'Yıl içinde ödenen 4 dönem geçici vergi (193) hesaplanan gelir vergisinden mahsup edilir.',
        'Mart ayında beyan, Mart ve Temmuz aylarında 2 eşit taksitte ödeme.'
      ],
      keys: [
        ['gelir vergisi', 8], ['yillik beyan', 6], ['yillik gelir', 6], ['artan oranli', 7], ['tarife', 4],
        ['sahis isletme', 6], ['taksit', 4], ['income tax', 7], ['personal income', 7]
      ]
    },
    {
      id: 'kapanis_aylik_3aylik_yillik',
      title: 'Aylık, 3 Aylık ve Yıllık Kapanış',
      wide: true,   // kapsamı geniş: 95 kelimeye kadar izin
      codes: '120→340, 320→159 ters bakiye; 180→7xx, 380→6xx, 381; 391/191; 646/656; 770/257; 150-710-720-730-151-152; 770→771→632; 193/360; 691/370; 371/193; 690→691→692→590 (zararda 591)',
      steps: [
        'Aylık: banka/kasa/POS/cari mutabakat, ters bakiye 120→340 ve 320→159, dönemsellik 180→7xx, 380→6xx, 381, KDV mahsubu 391/191.',
        '3 aylık ek: işlem anı ve dönem sonu TCMB kuruyla kur değerlemesi 646/656, amortisman 770/257, üretim virmanı 150→710-720-730→151→152 ve SMM, yansıtma 770→771→632, Geçici Vergi 193 (B) / 360 (A).',
        'Yıl sonu vergi: 691 (B) / 370 (A) karşılık, 371 (B) / 193 (A) virmanı.',
        'Kâr/zarar kapatma: 6xx→690→691→692→590 (zararda 591).'
      ],
      keys: [
        ['kapanis', 7], ['ay sonu', 4], ['yil sonu', 3], ['donem sonu', 4], ['3 aylik', 4], ['uc aylik', 4], ['ceyrek', 3],
        ['virman', 5], ['ters bakiye', 7], ['donemsellik', 7], ['degerleme', 3],
        ['amortisman', 4], ['smm$', 5], ['satilan malin maliyeti', 5], ['uretim maliyet', 6], ['uretim virman', 7],
        ['yansitma', 6], ['tdhp', 5], ['hesap plani', 5], ['mizan', 3], ['yevmiye kaydi', 3], ['hangi hesap', 3],
        ['180$', 4], ['380$', 4], ['381$', 5], ['690$', 6], ['692$', 6], ['590$', 6], ['771$', 5],
        ['month end', 7], ['closing', 5], ['close$', 4], ['year end', 4], ['accrual', 5], ['depreciation', 5], ['chart of accounts', 5]
      ],
      // Yalnızca kur değerlemesi sorulursa kapanışın geri kalanı dolgu olmasın diye tek başına gider
      notes: [
        { id: 'kur', title: 'Kur Değerlemesi',
          text: 'Dövizli kasa, banka, alacak, borç ve çek/senetler işlem anında o günün, dönem sonunda değerleme gününün TCMB döviz alış kuruyla TL\'ye çevrilir; lehe fark 646 Kambiyo Kârları, aleyhe fark 656 Kambiyo Zararları. Değerleme geçici vergi dönem sonlarında ve yıl sonunda zorunludur, aylık yapılması yaygındır.',
          keys: [['kur degerleme', 8], ['kur farki', 7], ['dovizli', 5], ['fx revaluation', 8], ['exchange rate difference', 7], ['646$', 5], ['656$', 5]] }
      ]
    },
    {
      id: 'edefter_etds',
      title: 'e-Defter ve ETDS',
      codesLabel: 'ZORUNLU DOSYALAR',
      codes: 'Yevmiye Defteri XML + Yevmiye Beratı + Kebir Beratı (GİB\'e birlikte yüklenir)',
      steps: [
        'Tüm bilanço mükelleflerinde Yevmiye/Kebir e-Defter zorunlu (kâğıt noter tasdiki yok), Envanter ihtiyari; işletme esasındaki şahıslar Defter-Beyan Sistemi kullanır.',
        'GİB\'e yalnızca bu 3 dosya yüklenir; Kebir XML yüklenmez, 10 yıl saklanır; ayrı ikincil kopya kaldırıldı.',
        'Berat: aylık tercihte ilgili ayı izleyen 4. ayın 10\'u (GV) / 14\'ü (KV) (ör. Ocak → Mayıs); 3 aylık tercihte geçici vergi beyan ayını izleyen ayın 10/14\'ü (Ocak-Mart → Haziran, Nisan-Haziran → Eylül, Temmuz-Eylül → Aralık); Ekim-Aralık ve yıl sonu 10 Nisan / 14 Mayıs; son gün tatile denk gelirse ilk iş günü.',
        '1 Ocak 2026 sonrası kurulan şirketlerde Pay Defteri ile Genel Kurul Toplantı ve Müzakere Defteri ETDS üzerinden elektronik tutulur (öncesinde kurulanlarda ihtiyari).'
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
      codes: '102/100 banka-kasa, 300-400 krediler, 120/320 cariler, 646/656, 335-360-361 bordro, 391/191 KDV',
      steps: [
        '1. Hafta (1-7): e-Fatura/e-Arşiv/e-İrsaliye/e-SMM tam aktarımı, Z raporu/fiş/gümrük belgeleri, KEP itiraz/reddiyat.',
        '2. Hafta (8-15): banka/kasa/POS/kredi (300-400)/cari mutabakat, stok/fire/demirbaş kontrolü, kur değerlemesi.',
        '3. Hafta (16-22): bordro ve teşvikler, KDV-2 hazırlığı, geçici mizan.',
        '4. Hafta (23-son gün): 25\'i KDV-2, 26\'sı MUHSGK/Damga, 28\'i KDV-1, ay sonu SGK ödemesi ve süresi içinde e-Defter berat yüklemesi.'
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
      codes: '120 Alıcılar, 320 Satıcılar, 102 Bankalar; ters bakiye 120→340, 320→159',
      steps: [
        'BA-BS formları Eylül 2024 döneminden itibaren tamamen kaldırıldı.',
        'İç denetim ve mizan doğruluğu için cari (120/320) mutabakat mektupları ve banka (102) ekstre mutabakatı düzenli sürdürülür.',
        'Ters bakiye virmanları: alacak veren 120→340, borç veren 320→159.',
        'Farklar fatura ve ödeme eşleştirmesiyle kapatılıp denetim için dosyalanır.'
      ],
      keys: [
        ['ba bs', 9], ['babs', 9], ['form ba', 9], ['form bs', 9], ['mutabakat', 6], ['cari mutabakat', 8], ['banka mutabakat', 7],
        ['mutabakat mektub', 8], ['ekstre', 4], ['reconciliation', 7]
      ]
    },
    {
      id: 'dis_ticaret',
      title: 'Dış Ticaret ve KDV İadesi',
      codes: '',
      steps: [],
      // Konu parçaları: yalnızca sorulan parça eklenir; genel soruda hepsi
      defaultParts: 'all',
      parts: [
        { group: 'all', id: 'ithalat', text: 'İthalat: gümrükte ödenen KDV 191 İndirilecek KDV\'ye alınır, ithalat masrafları 159 Verilen Sipariş Avansları\'nda toplanıp mal gelince 153 Ticari Mallar\'a aktarılır.',
          keys: [['ithalat', 7], ['import', 7], ['159$', 5]] },
        { group: 'all', id: 'ihracat', text: 'Mal ihracatı: KDV\'siz (istisna) fatura, satış 601 Yurt Dışı Satışlar\'a; bedel 180 gün içinde yurda getirilir, İBKB ile %35 zorunlu döviz satışı (31.01.2027\'ye kadar).',
          keys: [['ihracat', 7], ['export', 7], ['ibkb', 8], ['doviz bozdur', 6], ['doviz satis', 6], ['zorunlu satis', 6], ['180 gun', 5], ['601$', 5]] },
        { group: 'all', id: 'ihrac_kayitli', text: 'İhraç kayıtlı satış: 90 gün içinde GÇB ile ihracat ve terkin.',
          keys: [['ihrac kayitli', 9], ['terkin', 7], ['90 gun', 4]] },
        { group: 'all', id: 'kdv_iade', text: 'KDV iadesi: indirilecek KDV (191), yüklenilen KDV, satış faturaları ve GÇB listeleri hazırlanır.',
          keys: [['kdv iade', 8], ['iade', 3], ['gcb', 7], ['yuklenilen kdv', 6], ['vat refund', 8]] }
      ],
      keys: [
        ['gumruk', 5], ['dis ticaret', 8], ['customs', 6]
      ]
    },
    {
      id: 'diger_hesap_vergiler',
      title: 'Diğer Hesaplar ve Vergiler',
      codes: '',
      steps: [],
      defaultParts: 'vergi',
      // Karma blok: yalnızca soruyla eşleşen alt maddeler eklenir (Turizm Payı vb. dolgu girmez)
      parts: [
        { group: 'hesap', text: 'Şüpheli alacak: dava/icra aşamasındaki alacak 120→128 aktarılır, 654 Karşılık Giderleri (B) / 129 Şüpheli Ticari Alacaklar Karşılığı (A); tahsilde 129 (B) / 644 Konusu Kalmayan Karşılıklar (A).',
          keys: [['supheli', 8], ['128$', 6], ['129$', 6], ['654$', 6], ['karsilik gider', 6], ['doubtful', 8], ['bad debt', 8]] },
        { group: 'hesap', text: 'Reeskont: alacak senetlerinde 657 (B) / 122 (A), borç senetlerinde 322 (B) / 647 (A); dönem başında ters kayıtla iptal.',
          keys: [['reeskont', 8], ['122$', 6], ['322$', 6], ['647$', 6], ['657$', 6], ['senet', 4], ['rediscount', 8]] },
        { group: 'hesap', text: 'Banka kredileri: vadesi 1 yılın altına inen kısım 400→300 virmanı, faiz 780 Finansman Giderleri (B).',
          keys: [['banka kredi', 7], ['kredi faiz', 7], ['300$', 4], ['400$', 4], ['780$', 6], ['finansman gider', 7], ['bank loan', 7]] },
        { group: 'hesap', text: 'Amortisman: 770 (veya 730/760) (B) / 257 Birikmiş Amortismanlar (A).',
          keys: [['amortisman', 6], ['257$', 6], ['birikmis amortisman', 8], ['depreciation entry', 7]] },
        { group: 'vergi', text: 'Sürekli Damga Vergisi ayın 26\'sı (MUHSGK ile).', keys: [['damga', 8], ['stamp duty', 8]] },
        { group: 'vergi', id: 'konaklama', text: 'Konaklama Vergisi ayın 26\'sı; %1 indirimli oran 31.12.2027\'ye kadar.', keys: [['konaklama', 8]] },
        { group: 'vergi', text: 'GEKAP 3 aylık dönemi izleyen ayın sonu.', keys: [['gekap', 8], ['geri kazanim', 7]] },
        { group: 'vergi', text: 'Turizm Payı (mükellefiyeti varsa): kurumlar aylık, diğerleri 3 aylık, izleyen ayın sonu.', keys: [['turizm payi', 8]] },
        { group: 'vergi', text: 'Dijital Hizmet Vergisi izleyen ayın sonu.', keys: [['dijital hizmet', 8], ['digital service', 8]] },
        { group: 'vergi', text: 'Sanayi Sicil 30 Nisan.', keys: [['sanayi sicil', 8]] },
        { group: 'vergi', text: 'MTV Ocak ve Temmuz.', keys: [['mtv', 8], ['motorlu tasit', 8]] },
        { group: 'vergi', text: 'Emlak Vergisi/ÇTV Mayıs ve Kasım.', keys: [['emlak', 8], ['ctv', 8], ['cevre temizlik', 8], ['property tax', 8]] }
      ],
      keys: [['diger vergi', 7], ['yillik yukumluluk', 7], ['other taxes', 7]]
    },
    {
      id: 'ufrs_vuk',
      title: 'UFRS/TFRS ve VUK Farkları',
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
      codes: '770/730/760 gider (B); 472 Kıdem Tazminatı Karşılığı (uzun vadeli), 372 Kıdem Tazminatı Karşılığı (kısa vadeli), 379 Diğer Borç ve Gider Karşılıkları (izin karşılığı) (A)',
      steps: [
        'Kıdem tazminatı: en az 1 yıl çalışmış işçiye her tam yıl için 30 günlük giydirilmiş brüt ücret ödenir; tutar dönemin kıdem tazminatı tavanıyla sınırlıdır (tavan güncel değerden doğrulanır).',
        'VUK\'ta karşılık ayrılabilir ama gider kabul edilmez (KKEG); vergi açısından tazminat fiilen ödendiği dönemde gider olur.',
        'Karşılık = hizmet yılı × 30 günlük giydirilmiş brüt ücret (tavanla sınırlı); kayıt 770/730 (B) / 472 (A); 1 yıl içinde ödenecek kısım 472 → 372 virmanı; ödemede 472/372 (B) / 102 Bankalar (A).',
        'TFRS\'de TMS 19\'a göre aktüeryal yöntemle (iskonto, ücret artışı, ayrılma olasılığı) ölçülür, aktüeryal kazanç/kayıp diğer kapsamlı gelirde gösterilir; kullanılmayan izin karşılığı 770 (B) / 379 (A), VUK\'ta KKEG.'
      ],
      keys: [
        ['kidem', 8], ['izin karsilig', 8], ['kullanilmayan izin', 8], ['tms 19', 7], ['ias 19', 7], ['aktuerya', 6],
        ['472$', 6], ['372$', 6], ['379$', 5], ['severance', 8], ['unused leave', 7]
      ]
    },
    {
      id: 'ertelenmis_vergi',
      title: 'Ertelenmiş Vergi (TMS 12)',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Ertelenmiş vergi varlığı ve ertelenmiş vergi yükümlülüğü (TFRS tablolarında; VUK/TDHP\'de tanınmaz)',
      steps: [
        'Varlık ve yükümlülüklerin TFRS defter değeri ile vergi değeri arasındaki geçici farklar belirlenir; kalıcı farklar (ör. KKEG) ertelenmiş vergi doğurmaz.',
        'Vergilendirilebilir geçici fark ertelenmiş vergi yükümlülüğü; indirilebilir geçici fark ve kullanılabilir mali zararlar ertelenmiş vergi varlığı doğurur; varlık ancak yeterli vergilendirilebilir kâr olasıysa kaydedilir.',
        'Hesaplama, farkın kapanacağı dönemde geçerli olacak oranla yapılır (genel kurumlar vergisi oranı %25); örnek: kıdem tazminatı karşılığı indirilebilir geçici farktır, VUK ile TFRS amortisman farkı da geçici farktır.',
        'Ertelenmiş vergi gideri/geliri kâr veya zararda, ilgili kalem diğer kapsamlı gelirdeyse (ör. TMS 19 aktüeryal kayıp) orada gösterilir; toplam vergi gideri = dönem vergisi + ertelenmiş vergi.'
      ],
      keys: [
        ['ertelenmis vergi', 9], ['tms 12', 8], ['ias 12', 8], ['deferred tax', 9], ['gecici fark', 7], ['temporary difference', 7]
      ]
    },
    {
      id: 'sap_fi',
      title: 'SAP FI İşlem Kodları',
      codesLabel: 'ZORUNLU İŞLEM KODLARI',
      codes: 'F-02/FB50 genel kayıt, FB60 satıcı faturası, FB70 müşteri faturası, MIGO mal girişi, MIRO fatura doğrulama, F-53 giden ödeme, F-28 gelen ödeme, F110 otomatik ödeme, FBL1N/FBL3N/FBL5N kalem raporları, F.13 otomatik denkleştirme (GR/IR), FAGL_FCV yabancı para değerleme (ECC\'de F.05), AFAB amortisman, OB52 dönem açma/kapama, FB08 kayıt ters çevirme',
      steps: [
        'Satın alma döngüsü: MIGO ile mal girişi (stok borç / GR-IR alacak), MIRO ile fatura doğrulama (GR-IR borç / satıcı alacak), F110 ile toplu ödeme; açık GR/IR kalemleri F.13 ile denkleştirilir.',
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
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: '5 adımlı model, edim yükümlülüğü, işlem bedeli, kontrolün devri, sözleşme varlığı/yükümlülüğü',
      steps: [
        '5 adım: sözleşmeyi belirle, ayrı edim yükümlülüklerini belirle, işlem bedelini belirle (değişken bedel, finansman bileşeni), bedeli tek başına satış fiyatlarına göre edimlere dağıt, edim yerine getirildikçe hasılatı kaydet.',
        'Hasılat kontrol müşteriye geçince kaydedilir: zamanın belirli bir noktasında (teslimde) ya da zamanla (uzun süreli hizmet, inşaat; tamamlanma derecesine göre).',
        'Değişken bedel (iade, prim, ciro indirimi) önemli bir iptal yaşanmaması yüksek olasılıklıysa dahil edilir; ürün + bakım paketinde bedel dağıtılır, bakım süreye yayılır.',
        'Faturalanıp edimi yerine getirilmeyen tutar sözleşme yükümlülüğü (VUK\'ta 340 Alınan Sipariş Avansları / 380 Gelecek Aylara Ait Gelirler), yerine getirilip faturalanmayan tutar sözleşme varlığıdır; VUK farkı TFRS düzeltmesiyle giderilir.'
      ],
      keys: [
        ['tfrs 15', 9], ['ifrs 15', 9], ['ufrs 15', 9], ['tfrs15', 9], ['ifrs15', 9], ['ufrs15', 9], ['edim yukumlulug', 9],
        ['performance obligation', 9], ['revenue recognition', 8], ['hasilatin taninma', 8], ['hasilat tanima', 8], ['hasilat kayd', 7],
        ['hasilatin kayd', 7], ['5 adim', 7], ['bes adim', 7], ['islem bedeli', 7], ['sozlesme varlig', 7], ['sozlesme yukumlulug', 7],
        ['hasilat', 5], ['revenue', 5]
      ]
    },
    {
      id: 'tms36',
      title: 'TMS 36 Varlıklarda Değer Düşüklüğü',
      codesLabel: 'ZORUNLU KAVRAMLAR',
      codes: 'Geri kazanılabilir tutar (gerçeğe uygun değer eksi elden çıkarma maliyeti ile kullanım değerinin yükseği), nakit üreten birim (NÜB), şerefiyede yıllık test',
      steps: [
        'Her dönem gösterge (piyasa değeri düşüşü, olumsuz ekonomik gelişme, fiziksel hasar, faiz artışı) aranır; şerefiye ve faydalı ömrü belirsiz maddi olmayan varlıklar yılda bir test edilir. Stoklar (TMS 2) ve finansal varlıklar (TFRS 9) kapsam dışıdır.',
        'Kullanım değeri gelecek nakit akışlarının vergi öncesi oranla bugünkü değeridir; defter değeri geri kazanılabilir tutarı aşarsa fark değer düşüklüğü zararıdır.',
        'Tek başına nakit üretmeyen varlıklar NÜB düzeyinde test edilir; NÜB zararı önce şerefiyeye, kalanı diğer varlıklara defter değerleriyle orantılı dağıtılır.',
        'Zarar kâr veya zarara yazılır, amortisman yeni defter değerinden sürer; şerefiye dışında zarar iptal edilebilir, şerefiye zararı iptal edilmez; VUK\'ta matrahtan indirilmez (KKEG).'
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
      codesLabel: 'ZORUNLU FONKSİYONLAR',
      codes: 'XLOOKUP (ÇAPRAZARA), VLOOKUP (DÜŞEYARA), INDEX/MATCH (İNDİS/KAÇINCI), SUMIFS (ÇOKETOPLA), IFERROR (EĞERHATA), Pivot Table (Özet Tablo), Power Query',
      steps: [
        'XLOOKUP (ÇAPRAZARA) her yöne arar, varsayılanı tam eşleşmedir, bulamazsa dönecek değer verilir; VLOOKUP (DÜŞEYARA) yalnızca sağa bakar, son bağımsız değişken YANLIŞ/0 değilse yaklaşık eşleşir; eski sürümde INDEX/MATCH (İNDİS/KAÇINCI).',
        'Mutabakatta SUMIFS (ÇOKETOPLA) ile hesap/ay kırılımlı toplam alınır, iki liste XLOOKUP ile eşleştirilip fark sütunu açılır, IFERROR (EĞERHATA) ile #YOK hatası yönetilir.',
        'Pivot Table (Özet Tablo): veri Ctrl+T ile tabloya çevrilir, hesap/ay/masraf merkezi kırılımında özetlenir, dilimleyiciyle filtrelenir, kaynak değişince Yenile.',
        'Power Query: her ay gelen ekstre ve ERP dökümlerini ekleme (Append), birleştirme (Merge) ve temizleme adımları bir kez kaydedilir; sonraki ay yalnızca Yenile, elle kopyala-yapıştır hatası biter.'
      ],
      keys: [
        ['xlookup', 9], ['caprazara', 9], ['vlookup', 9], ['duseyara', 9], ['index match', 8], ['indis', 7], ['kacinci', 7],
        ['sumifs', 8], ['coketopla', 8], ['sumif', 7], ['etopla', 7], ['countifs', 7], ['cokegersay', 7], ['iferror', 7], ['egerhata', 7],
        ['pivot', 8], ['ozet tablo', 8], ['power query', 9], ['power pivot', 8], ['makro', 7], ['macro', 7], ['vba$', 7], ['excel', 6]
      ]
    }
  ];

  // Belirli bir standart (TFRS 15/16, TMS 36) sorulduğunda genel UFRS-VUK bloğu ikinci blok olarak cevabı
  // sulandırmasın; soru VUK karşılaştırması/fark içeriyorsa genel blok yine aday olur.
  const SPECIFIC_STD = ['tfrs16', 'tfrs15', 'tms36'];
  const VUK_CMP = / (vuk|vergi usul|fark|difference|bobi|karsilastir|kiyasla|compare)/;
  const STOCK_RE = / (stok|emtia|inventory|inventories)/;

  const MIN_SCORE = 5;        // birincil blok için en az bir güçlü terim (veya eşdeğer toplam)
  const STRONG = 5;           // ikinci blok kendi güçlü terimine sahip olmalı
  const SECOND_RATIO = 0.5;   // ve birincinin en az yarısı kadar puan almalı
  const MAX_BLOCKS = 2;

  /* ---------------- Normalizasyon ---------------- */
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };

  function norm(text) {
    return ' ' + String(text || '')
      .replace(/İ/g, 'i').replace(/I/g, 'ı')
      .toLowerCase()
      .replace(/[çğıöşüâîû]/g, (c) => FOLD[c])
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9%]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() + ' ';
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
    parts: (b.parts || []).map((p) => ({ part: p, rules: compileKeys(p.keys) })),
    notes: (b.notes || []).map((x) => ({ note: x, rules: compileKeys(x.keys) }))
  }));

  function scoreBlocks(question) {
    const n = norm(question);
    if (n.trim().length < 2) return [];
    return COMPILED.map(({ block, rules, parts, notes }) => {
      const own = scoreRules(rules, n);
      let score = own.score;
      let strong = own.strong;
      const hitParts = [];
      const hitNotes = [];
      for (const p of parts) {
        const s = scoreRules(p.rules, n);
        if (s.score > 0) { score += s.score; strong = strong || s.strong; hitParts.push(p.part); }
      }
      for (const x of notes) {
        const s = scoreRules(x.rules, n);
        if (s.score > 0) { score += s.score; strong = strong || s.strong; hitNotes.push(x.note); }
      }
      // Yalnızca not eşleştiyse (ör. sadece "enflasyon") bloğun ana içeriği eklenmez
      const noteOnly = hitNotes.length > 0 && own.score < MIN_SCORE && !hitParts.length;
      return { id: block.id, score, strong, hitParts, hitNotes, noteOnly };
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
    return CORRECTIONS.some((c) => c.block === rule.block && rule.key && c.eski.includes(rule.key));
  }

  // Bitiş günü dahil geçerlidir (31.01.2027 gün sonuna kadar)
  function isExpired(rule, now) {
    if (isUpdatedByCorrection(rule)) return false;
    return toTime(now) > new Date(rule.until + 'T23:59:59+03:00').getTime();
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
    CORRECTIONS = Array.isArray(list) ? list.filter(validCorrection).map((c) => ({ block: c.block, eski: c.eski, yeni: c.yeni })) : [];
    return CORRECTIONS.length;
  }

  function fix(blockId, text) {
    let t = String(text || '');
    for (const c of CORRECTIONS) if (c.block === blockId && t.includes(c.eski)) t = t.split(c.eski).join(c.yeni);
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
      return { id: b.id, title: x.title, codesLabel: '', codes: '', steps: [], parts: [fix(b.id, x.text)], warnings, expired: warnings.length > 0, note: x.id };
    }
    let partObjs = [];
    if (b.parts && b.parts.length) {
      const def = b.defaultParts === 'all' ? b.parts : b.parts.filter((p) => p.group === (b.defaultParts || 'vergi'));
      partObjs = hitParts && hitParts.length ? hitParts : def;
    }
    const parts = partObjs.map((p) => fix(b.id, p.text));
    // Tam blokla birlikte notu da sorulduysa (ör. "kurumlar vergisinde enflasyon düzeltmesi") not eklenir
    if (hit.hitNotes && hit.hitNotes.length) hit.hitNotes.forEach((x) => parts.push(`${x.title}: ${fix(b.id, x.text)}`));
    const hitNoteIds = (hit.hitNotes || []).map((x) => x.id);
    const expiredRules = EXPIRING.filter((r) => r.block === b.id && (!r.part || partObjs.some((p) => p.id === r.part)) && (!r.note || hitNoteIds.includes(r.note)) && isExpired(r, now));
    // Tam blokta notlar da (ör. enflasyon) ADIMLAR'ın içinde zaten yer alır
    const warnings = expiredRules.map((r) => `DİKKAT: "${r.label}" kuralının süresi ${r.until.split('-').reverse().join('.')} tarihinde doldu; uzatılıp uzatılmadığını Google ile doğrula, doğrulayamazsan süresinin dolduğunu söyle.`);
    return { id: b.id, title: b.title, codesLabel: b.codesLabel || 'ZORUNLU TDHP KODLARI', codes: fix(b.id, b.codes), steps: b.steps.map((t) => fix(b.id, t)), parts, warnings, expired: warnings.length > 0 };
  }

  /*
   * Takip sorusu ("Peki yıl sonu kaydını nasıl atarsın?", "Örnek verir misin?"):
   * kendi başına blok bulamayan kısa soru, muhasebe ipucu veya zamir içeriyorsa
   * önceki sorunun bloklarını devralır.
   */
  const FOLLOW_START = /^ (peki|ya |bunu|bunun|buna|onu|onun|o zaman|bu durumda|bu islem|bu kayit|ornek|mesela|detay|biraz|kaydi|kaydini|kayit|hangi hesap|and |so |what about|how would you|which account|can you give)/;
  const FOLLOW_CUE = / (kayit|kaydi|kaydini|hesap|hesabi|tutar|ne zaman|beyan|odeme|odenir|oran|adim|ornek|mesela|detay|vade|son gun|tarih|bunu|bunun|buna|onu|onun|bu durumda|record|entry|account|deadline|example|when|it|that) /;

  function isAccountingFollowUp(n) {
    const words = n.trim().split(' ').filter(Boolean).length;
    return words > 0 && words <= 12 && FOLLOW_START.test(n) && FOLLOW_CUE.test(n);
  }

  /*
   * selectAccountingContext(question) → [{ id, title, codesLabel, codes, steps, parts, score }]
   * Varsayılan en fazla 2 blok; eşleşme yoksa [] (çağıran taraf hiçbir şey eklemez).
   */
  function selectAccountingContext(question, opts = {}) {
    const now = opts.now;
    const n = norm(question);
    let ranked = scoreBlocks(question);
    if (ranked.some((x) => SPECIFIC_STD.includes(x.id) && x.score >= MIN_SCORE) && !VUK_CMP.test(n)) {
      ranked = ranked.filter((x) => x.id !== 'ufrs_vuk');
    }
    // Stok değer düşüklüğü TMS 2 (net gerçekleşebilir değer) konusudur, TMS 36 değil
    if (STOCK_RE.test(n) && !/ (tms ?36|ias ?36) /.test(n)) ranked = ranked.filter((x) => x.id !== 'tms36');
    const byId = (id) => ranked.find((x) => x.id === id) || { id, score: 0, hitParts: [] };

    if (isSoleVsCompany(n)) {
      const ids = ['gelir_vergisi', 'kurumlar_vergisi'];
      if (LEDGER.test(n)) ids.push('edefter_etds');
      return ids.map((id) => ({ ...materialize(id, [], now), score: byId(id).score }));
    }

    if (!ranked.length || ranked[0].score < MIN_SCORE) {
      const prev = Array.isArray(opts.prevIds) ? opts.prevIds.filter((id) => BLOCKS.some((b) => b.id === id)) : [];
      if (prev.length && isAccountingFollowUp(n)) {
        return prev.slice(0, 3).map((id) => ({ ...materialize(id, [], now), score: 0, followUp: true }));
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
      const end = new Date(r.until + 'T23:59:59+03:00').getTime();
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
    [/Reeskont/i, 'reeskont = discounting of notes'], [/Damga/i, 'Damga Vergisi = stamp duty'],
    [/kıdem tazminatı/i, 'kıdem tazminatı = severance pay'], [/mutabakat/i, 'mutabakat = reconciliation'],
    [/BA-BS/, 'BA-BS = Form Ba/Bs (abolished purchase/sales reporting)'], [/Defter-Beyan/i, 'Defter-Beyan Sistemi = Ledger-Declaration System']
  ];

  function glossaryFor(refText) {
    const t = String(refText || '');
    if (!t) return '';
    const hits = GLOSSARY.filter(([re]) => re.test(t)).map(([, en]) => en).slice(0, 14);
    return hits.length ? 'Terms (TR = EN): ' + hits.join('; ') : '';
  }

  /*
   * Rapor için: cevapta geçmeyen ZORUNLU TDHP kodları (3 haneli). Yalnızca kodlar alanından alınır;
   * kod listesi olmayan bloklar (ör. e-Defter dosyaları) atlanır.
   */
  function missingCodes(answer, blockIds) {
    const a = String(answer || '');
    const out = [];
    for (const id of Array.isArray(blockIds) ? blockIds : []) {
      const b = BLOCKS.find((x) => x.id === id);
      if (!b || !b.codes || b.codesLabel) continue;
      const codes = Array.from(new Set((fix(b.id, b.codes).match(/\b\d{3}\b/g) || [])));
      const miss = codes.filter((c) => !new RegExp(`(^|\\D)${c}(\\D|$)`).test(a));
      if (miss.length) out.push({ id: b.id, title: b.title, missing: miss });
    }
    return out;
  }

  function isTechnicalQuestion(question) {
    return TECH_TERMS.test(norm(question)) || selectAccountingContext(question).length > 0;
  }

  /* Sistem promptuna eklenen 4 kalite kuralı ve referans başlığı (app.js ve test/eval.js ortak kullanır) */
  const PROMPT_RULES = {
    tr: [
      'TEKNİK SORU KALİTE KURALLARI (tüm muhasebe/vergi soruları):',
      '1) SOMUTLUK: "doğru hesap kodları", "gerekli virmanlar", "yasal mevzuat çerçevesinde" gibi yuvarlak/boş cümleler YASAK; referanstaki somut TDHP numaralarını (ör. 191/391, 691/370, 371/193, 646/656) ve teknik adımları (ör. geçmiş yıl zararları mahsubu, KKEG, 700->600 yansıtma) ZORUNLU ADIMLAR sırasıyla bizzat yaz. 4 cümle = 4 ZORUNLU ADIM: son cümle 4. adımın somut kodunu/tarihini/riskini yazar ve orada biter. "süreci mevzuata uygun yönetirim/tamamlarım", "güncel mevzuata göre yürütürüm", "hatasız kapatırım", "titizlikle uyarım" gibi kapanış dolgusu YASAK.',
      '2) SADECE KONUYA ODAKLAN: Referansta geçse bile sorulmayan yan konuları (ör. Kurumlar Vergisinde BA-BS, mükellefiyeti yoksa Turizm Payı) cevaba dolgu olarak asla sokma.',
      '3) BİREBİR SADAKAT: Tarih, oran, taksit ve dosya kurallarını çarpıtma veya kısaltarak anlamını bozma ("Mart ve Temmuz 2 taksit" asla "Mart\'ta 2 taksit" olmaz); referanstaki tarih listelerini (ör. 25\'i KDV-2, 26\'sı MUHSGK, 28\'i KDV-1) eksiksiz yaz, hiçbir maddeyi atlama; resmi defter/beyanname adlarını referanstaki gibi yaz; kod, oran veya tarih uydurma; sorulmadıkça SAP/Logo/Orka gibi ERP adı verme.',
      '4) FORMAT: Markdown/madde işareti/giriş yok; 70-80 kelime hedefle, 85 kelimeyi ASLA aşma; birden fazla blok (karşılaştırma) veya kapanış bloğu geldiyse 95 kelimeye kadar çık ama hiçbir ZORUNLU kodu atlama; 4 vurucu ve tek ekrana sığan uzman cümlesi. Referans tek bir not ise (ZORUNLU ADIMLAR yoksa) 2-3 cümle, 35-55 kelime yeter; uzatmak için dolgu yazma.'
    ],
    en: [
      'TECHNICAL QUALITY RULES (all accounting/tax questions):',
      '1) CONCRETENESS: vague filler like "the correct account codes", "the necessary reclassifications", "within the legal framework" is FORBIDDEN; state the reference\'s exact Turkish chart-of-accounts numbers (e.g. 191/391, 691/370, 371/193, 646/656) and steps (prior-year loss offset, non-deductibles/KKEG, 700->600 reflection) yourself, following its ZORUNLU ADIMLAR order. 4 sentences = 4 ZORUNLU ADIMLAR: the last sentence states step 4\'s concrete code/date/risk and ends there. Closing filler like "I manage the process in line with regulations", "in line with current legislation", "I close it flawlessly" is FORBIDDEN.',
      '2) FOCUS: never pad with side topics that were not asked, even if they appear in the reference (e.g. BA-BS in a corporate tax answer, Tourism Share without liability).',
      '3) FIDELITY: never distort or shorten dates, rates, instalments or filing rules; list every date in a reference date list (e.g. 25th KDV-2, 26th MUHSGK, 28th KDV-1) without skipping any; use official ledger/return names exactly as in the reference; never invent codes, rates or dates; never name ERP/software (SAP, Logo, Orka) unless asked.',
      '4) FORMAT: no markdown, bullets or preamble; aim for 70-80 words and NEVER exceed 85; if several blocks (comparison) or the closing block are given, go up to 95 words but never drop a ZORUNLU code; 4 punchy expert sentences that fit one screen; the FIRST sentence answers directly. If the reference is a single note (no ZORUNLU ADIMLAR), 2-3 sentences / 35-55 words is enough; never pad to reach length.'
    ],
    refHeader: {
      tr: 'MEVZUAT REFERANSI (Türkiye 2026, birebir sadık kal; ZORUNLU kodları ve adımları somut yaz, sorulmayan yan konuyu ekleme):',
      en: 'MEVZUAT REFERANSI (Turkey 2026, in Turkish; translate faithfully; write its ZORUNLU codes and steps concretely; skip unasked side topics):'
    }
  };

  return { VERSION, VERIFIED_AT, BLOCKS, EXPIRING, MIN_SCORE, norm, scoreBlocks, selectAccountingContext, formatReference,
    needsLiveCheck, checkFreshness, isAccountingFollowUp, isTechnicalQuestion, isShortReference, isWideReference, stripTrailingFiller, PROMPT_RULES,
    glossaryFor, missingCodes, setCorrections, blockFullText };
}));
