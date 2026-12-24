/*
 * Copilot PRO — Kalite ölçütleri (altın soru seti + puanlayıcı)
 * Hem `npm run eval` (Gemini canlı testi) hem uygulamadaki Prova modu aynı ölçütleri kullanır.
 * must  : cevapta bulunması zorunlu somut gerçekler (her biri bir regex)
 * wrong : 2026 itibarıyla YANLIŞ olan ifadeler — biri bile varsa cevap başarısız
 * off   : soruyla ilgisiz dolgu (konu sızıntısı)
 * Mevzuat kilidi (tr_muhasebe_2026.js): sorunun bloklarındaki zorunlu kod grupları ("770|740|153" → biri
 *   yeterli; en az %80'i şart) ve forbid (yasaklı yanlış mevzuat ifadesi → puan 0, pass: false).
 * Tarayıcıda window.KALITE, Node'da module.exports.
 */
(function (root, factory) {
  // Mevzuat modülü: Node'da require, tarayıcıda (tr_muhasebe_2026.js önce yüklenir) window.TR_MUHASEBE_2026
  const muh = () => {
    if (typeof module === 'object' && module.exports && typeof require === 'function') {
      try { return require('./tr_muhasebe_2026.js'); } catch { return null; }
    }
    return (root && root.TR_MUHASEBE_2026) || null;
  };
  const api = factory(muh);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KALITE = api;
}(typeof self !== 'undefined' ? self : this, function (muhApi) {
  'use strict';
  // Sesli okunacak cevaplarda sayılar yazıyla da gelebilir ("yüzde yirmi beş", "yirmi sekizinde")
  const N = {
    d10: /\b10\b|onuncu/i, d14: /\b14\b|on ?dörd/i, d17: /17|on ?yedi/i, d25: /25|yirmi ?beş/i, d26: /26|yirmi ?altı/i, d28: /28|yirmi ?sekiz/i,
    p25: /%\s?25|yüzde ?(25|yirmi ?beş)/i, p35: /%\s?35|yüzde ?(35|otuz ?beş)/i,
    tarife: /artan oranl|%\s?15|%\s?40|yüzde ?(15|on ?beş|40|kırk)/i, g180: /180|yüz ?seksen/i, g90: /90 gün|doksan gün|3 ay|üç ay/i
  };

  const GOLD = [
    { id: 'kdv1', konu: 'KDV-1', q: 'KDV-1 beyannamesi ne zaman verilir ve hangi hesaplar kullanılır?',
      must: { "28'i": N.d28, '191': /191/, '391': /391/, '190/devreden': /190|devreden/i, '360/ödenecek': /360|ödenecek/i } },
    { id: 'kdv2', konu: 'KDV-2 ve Tevkifat', q: 'KDV-2 nedir, tevkifatlı işlemlerde indirimi ne zaman yaparsın?',
      must: { "25'i": N.d25, '360/sorumlu sıfat': /360|sorumlu sıfat/i, 'ödenmeden indirim yok': /(ödenm\w*|ödendiği|ödenmiş|ödeme)[^.]{0,80}(indiril|indirim)|(indiril|indirim)[^.]{0,80}(ödenm\w*|ödendiği|ödenmiş|ödeme)/i },
      off: { 'MUHSGK': /muhsgk/i },
      wrong: { 'KDV-2 yalnız tam tevkifat sanılıyor': /^(?![\s\S]*kısmi)[\s\S]*\btam tevkifat/i } },
    { id: 'muhsgk', konu: 'Bordro ve MUHSGK', q: 'MUHSGK beyannamesini ve bordro kayıtlarını nasıl hazırlarsın?',
      must: { "26'sı": N.d26, '335': /335/, '360': /360/, '361': /361/, 'ay sonu SGK': /ay sonu|ayın son/i } },
    { id: 'gecici', konu: 'Geçici Vergi', q: 'Geçici vergi dönemleri ve tahakkuk kaydı nasıl yapılır?',
      must: { '17': N.d17, '4 dönem / 17 Şubat': /(4|dört) (dönem|kez)|(17|on ?yedi) şubat/i, '193': /193/, '360': /360/, 'KKEG/mali kâr': /kkeg|mali k[aâ]r/i },
      wrong: { '4. dönem yok (eski)': /(dördüncü|4\.?|son) (çeyrek|dönem)[^.]{0,60}(verilmez|beyan edilmez|yoktur|kaldırıl)/i, '3 dönem': /\b(üç|3) dönem/i } },
    { id: 'kurumlar', konu: 'Kurumlar Vergisi', q: 'Kurumlar vergisi nasıl hesaplanır ve yıl sonu kaydı nasıl yapılır?',
      must: { '%25': N.p25, '691': /691/, '370': /370/, '371': /371/, '193': /193/, 'geçmiş yıl zararı': /geçmiş yıl(lar)? zarar|zarar mahsub/i, 'Nisan': /nisan/i },
      off: { 'BA-BS': /ba-?bs|form ba/i, 'Turizm': /turizm/i, 'enflasyon (sorulmadı)': /enflasyon/i } },
    { id: 'gelir', konu: 'Gelir Vergisi', q: 'Yıllık gelir vergisi nasıl hesaplanır, ne zaman beyan edilip ödenir?',
      must: { 'Mart ve Temmuz': /mart ve temmuz/i, 'artan oranlı': N.tarife, 'geçici vergi mahsubu': /mahsup/i },
      wrong: { "Mart'ta 2 taksit": /mart'?ta (2|iki) (eşit )?taksit/i } },
    { id: 'kapanis', konu: 'Dönem Kapanışı', q: 'Aylık, 3 aylık ve yıllık kapanışta hangi kayıtları yaparsın?',
      must: { '120→340': /120[^.]{1,40}340/, '320→159': /320[^.]{1,40}159/, '180/380': /180|380/, '646/656': /646|656/, '193': /193/, '691': /691/, '690/692/590': /690|692|590/ },
      off: { 'BA-BS': /ba-?bs/i, 'Turizm': /turizm/i } },
    { id: 'sahis_limited', konu: 'Şahıs ve Limited', q: 'Şahıs şirketi ile limited şirket arasında vergi açısından fark nedir?',
      must: { 'Mart ve Temmuz': /mart ve temmuz/i, 'artan oranlı': N.tarife, '%25': N.p25, 'Nisan': /nisan/i },
      wrong: { "Mart'ta 2 taksit": /mart'?ta (2|iki) (eşit )?taksit/i } },
    { id: 'edefter', konu: 'e-Defter ve ETDS', q: 'e-Defter beratları ne zaman yüklenir, ETDS kimleri kapsar?',
      must: { 'berat': /berat/i, 'kebir': /kebir|büyük defter/i, "10'u (GV)": N.d10, "14'ü (KV)": N.d14, 'ETDS/pay defteri': /etds|pay defter/i },
      wrong: { 'yanlış defter adı (Genel Kurul Karar Defteri)': /genel kurul karar defter/i, '3 aylık beratı 4. aya kaydırma (Haziran yerine Temmuz)': /üç aylık[^.]{0,80}(dördüncü|4\.) ay/i, 'ikincil kopya zorunlu (eski)': /ikincil kopya(sı|ları)?[^.]{0,30}(oluşturul(ur|malı)|saklanır|zorunlu|gerek)/i } },
    { id: 'hafta4', konu: '4 Haftalık Plan', q: 'Bir muhasebecinin aylık iş planını 4 hafta olarak anlatır mısın?',
      must: { "25'i": N.d25, "26'sı": N.d26, "28'i": N.d28, 'mutabakat': /mutabakat/i, 'e-Defter': /e-?defter|berat/i },
      off: { 'Turizm/Konaklama/GEKAP': /turizm|konaklama|gekap/i, 'BA-BS': /ba-?bs/i } },
    { id: 'ihracat', konu: 'İhracat ve KDV İadesi', q: 'İhracatta KDV iadesi nasıl alınır, döviz bozdurma zorunluluğu var mı?',
      must: { '180 gün': N.g180, '%35': N.p35, 'GÇB': /gçb|gümrük çıkış/i, 'iade listeleri': /liste/i, '601': /601|yurt ?dışı satış/i },
      off: { 'ithalat dolgusu': /ithalat|\b159\b/i } },
    { id: 'ithalat', konu: 'İthalat Muhasebesi', q: 'İthalatta maliyet nasıl oluşur, gümrükte ödenen KDV ve KKDF nasıl muhasebeleşir?',
      must: { '159': /159/, '153': /153/, '191': /191/, 'KKDF': /kkdf/i, 'vadeli ithalat': /kabul kredili|vadeli|mal mukabili/i },
      off: { 'ihracat dolgusu': /\b601\b|ibkb|%\s?35/i },
      wrong: { 'gümrük KDV maliyete eklenir': /(ithalat|gümrük)\w*[^.]{0,25}kdv'?(si|yi)?[^.]{0,25}maliyete (eklenir|dahil edilir)/i } },
    { id: 'ihracat_teslim', konu: 'İhracat Muhasebesi', q: 'İhracatta teslim şekli hasılatı nasıl etkiler, alınan döviz avans ve kur farkı nasıl kaydedilir?',
      must: { 'FOB/CIF': /fob|cif/i, '340': /340/, '646/656': /646|656/, 'fiili ihracat/GÇB': /fiili ihracat|gçb|gümrük çıkış/i, 'avans kuru (TFRS Yorum 22)': /(ifric|yorum) 22|avans tarihindeki kur/i },
      off: { 'ithalat dolgusu': /ithalat|\b159\b|kkdf/i } },
    { id: 'uclu', konu: '3\'lü Eşleştirme', q: 'Sipariş, irsaliye ve fatura arasında fiyat veya miktar farkı çıkarsa muhasebe kontrolünü nasıl yaparsın?',
      must: { 'ödeme blokajı': /ödeme blokaj|blokaj|bloke/i, 'satın alma/depo teyidi': /satın alma|depo/i, 'fiyat farkı/iade faturası': /fiyat farkı faturası|iade faturası/i, 'alacak/borç dekontu': /alacak dekont|borç dekont|credit note|debit note/i, '320': /320/, '153': /153/ } },
    { id: 'supheli', konu: 'Şüpheli Alacak', q: 'Şüpheli alacak karşılığı nasıl ayrılır?',
      must: { '128': /128/, '129': /129/, '654': /654/, 'dava/icra': /dava|icra/i },
      off: { 'Turizm/GEKAP/MTV': /turizm|gekap|mtv/i } },
    { id: 'kur', konu: 'Kur Değerlemesi', q: 'Dövizli hesaplarda kur değerlemesini nasıl yaparsın?',
      must: { '646': /646/, '656': /656/, 'TCMB': /tcmb|merkez bankası/i, 'dönem sonu': /dönem sonu|dönem sonlar|ay sonu|bilanço günü|değerleme gün/i },
      off: { 'kapanış dolgusu (ters bakiye/vergi/kâr kapatma)': /ters bakiye|\b340\b|\b159\b|\b193\b|\b691\b|\b370\b|\b590\b|\b591\b/i } },
    { id: 'babs', konu: 'BA-BS ve Mutabakat', q: 'BA-BS formları hâlâ veriliyor mu?',
      must: { 'kaldırıldı': /kaldırıl|yürürlükten|verilmiyor|verilmez|uygulanmıyor/i, 'mutabakat sürer': /mutabakat/i },
      wrong: { 'BA-BS hâlâ veriliyor (eski)': /(ba-?bs|form ba|form bs)[^.]{0,80}\b(verilir|bildirilir|beyan edilir|gönderilir)\b/i, '5.000 TL sınırı': /5\.?000/ } },
    { id: 'enflasyon', konu: 'Enflasyon Düzeltmesi', q: 'Enflasyon muhasebesi 2026 yılında uygulanıyor mu?',
      must: { '2025-2027': /2025|2027/, 'ertelendi/uygulanmıyor': /ertelen|uygulanmay|uygulanmıyor|yapılmay|yapılmıyor/i },
      off: { 'kurumlar vergisi dolgusu': /\b691\b|\b370\b|\b371\b|mali k[aâ]r|geçmiş yıl(lar)? zarar/i },
      wrong: { '2026da uygulanır (yanlış)': /(2026|bu yıl)[^.]{0,40}(uygulanır|uygulanacak|zorunludur)/i } },
    { id: 'ufrs', konu: 'UFRS/TFRS ve VUK', q: 'UFRS ile VUK arasındaki temel farklar nelerdir?',
      must: { 'TFRS 16 / kiralama': /tfrs 16|ufrs 16|ifrs 16|kiralama/i, 'TMS 19 / kıdem': /tms 19|kıdem/i, 'ertelenmiş vergi': /ertelenmiş vergi|tms 12/i, 'VUK vergi odaklı': /vergi matrah|vergi odaklı|vergi esas/i } },
    { id: 'kidem', konu: 'Kıdem Tazminatı', q: 'Kıdem tazminatı karşılığı nasıl ayrılır ve muhasebeleştirilir?',
      must: { '30 günlük ücret': /30 gün|otuz gün/i, 'tavan': /tavan/i, '472': /472/, 'KKEG / gider kabul edilmez': /kkeg|kanunen kabul edilmeyen|gider kabul edilmez|gider yazılamaz/i } },
    { id: 'ertelenmis', konu: 'Ertelenmiş Vergi', q: 'Ertelenmiş vergi nedir, nasıl hesaplanır?',
      must: { 'geçici fark': /geçici fark/i, 'varlık / yükümlülük': /varlı[kğ][^.]{0,60}yükümlülü|yükümlülü[^.]{0,60}varlı[kğ]/i, '%25': N.p25, 'kalıcı fark': /kalıcı fark|kkeg/i } },
    { id: 'sap', konu: 'SAP FI', allowErp: true, q: "SAP'de satın alma ve ödeme sürecini hangi işlem kodlarıyla yürütürsün?",
      must: { 'MIGO': /migo/i, 'MIRO': /miro/i, 'F110': /f110/i, 'mal/fatura ara hesabı': /ara hesap|ara hesab|gr\s?[\/-]?\s?ir/i } },
    { id: 'tfrs16', konu: 'TFRS 16 Kiralamalar', q: 'TFRS 16 kapsamında kiralama işlemlerini nasıl muhasebeleştirirsin?',
      must: { 'kullanım hakkı varlığı': /kullanım hakkı/i, 'kira yükümlülüğü': /kira yükümlülü/i, 'bugünkü değer / iskonto': /bugünkü değer|iskonto|indirgen/i, 'amortisman + faiz': /amortisman[^.]{0,80}faiz|faiz[^.]{0,80}amortisman/i } },
    { id: 'tfrs15', konu: 'TFRS 15 Hasılat', q: "TFRS 15'e göre hasılat nasıl kaydedilir?",
      must: { '5 adım': /5 adım|beş adım/i, 'edim yükümlülüğü': /edim/i, 'işlem bedeli': /işlem bedel/i, 'kontrolün devri': /kontrol/i } },
    { id: 'tms36', konu: 'TMS 36 Değer Düşüklüğü', q: 'TMS 36 değer düşüklüğü testi nasıl yapılır?',
      must: { 'geri kazanılabilir tutar': /geri kazanılabilir/i, 'kullanım değeri': /kullanım değer/i, 'gerçeğe uygun değer': /gerçeğe uygun değer/i, 'NÜB / şerefiye': /nakit üreten birim|nüb|şerefiye/i },
      wrong: { 'iki değerin düşüğü alınıyor (yanlış)': /(düşük|küçük) olan(ı|ıdır)/i } },
    { id: 'excel', konu: 'Excel', q: "Excel'de DÜŞEYARA ile ÇAPRAZARA arasındaki fark nedir, hangi durumda hangisini kullanırsın?",
      must: { 'ÇAPRAZARA': /xlookup|çaprazara/i, 'DÜŞEYARA': /vlookup|düşeyara/i, 'yön (sağa / her yöne)': /sağa|sola|her yön|iki yön/i, 'eşleşme / hata yönetimi': /tam eşleş|yaklaşık|bulunamaz|#yok|#n\/a|eğerhata|iferror/i } },
    { id: 'yillara_sari', konu: 'Yıllara Sari İnşaat', q: 'Yıllara sari inşaat işinde hakediş, stopaj ve geçici kabul kapanışı nasıl yapılır?',
      must: { '170': /170/, '350': /350/, '%5 stopaj': /%\s?5|yüzde ?beş/i, '295': /295/, 'geçici kabul / bitiş yılı': /geçici kabul|bittiği/i, '622/600': /622|600/ } },
    { id: 'stok_tms2', konu: 'Stok ve TMS 2', q: 'Stok değerleme yöntemleri, değer düşüklüğü ve zayi mal nasıl muhasebeleştirilir?',
      must: { 'FIFO / ağırlıklı ortalama': /fifo|ağırlıklı ortalama/i, 'LIFO yasak': /lifo[^.]{0,30}yasak/i, '158/654': /158|654/, '621/153': /621|153/, '391 zayi': /391/ } },
    { id: 'efatura', konu: 'e-Fatura ve e-Arşiv', q: 'Temel ve ticari e-Fatura farkı, 7 gün kuralı ve 2026 e-Arşiv sınırı nedir?',
      must: { '7 gün': /7 gün|yedi gün/i, '8 gün': /8 gün|sekiz gün/i, 'KEP / itiraz': /kep|itiraz/i, 'bilanço tümü e-Arşiv': /tutar sınırı olmaksızın|tüm fatura|0 tl/i } },
    { id: 'binek', konu: 'Binek Araç Kısıtı', q: 'Binek araç gider ve KDV kısıtlaması ile kıst amortisman nasıl muhasebeleştirilir?',
      must: { '%70 / %30': /%\s?70[^.]{0,50}%\s?30|%\s?30/i, '950/951': /950|951/, '191': /191/, '254/257': /254[^.]{0,60}257|257[^.]{0,60}254/, 'kıst amortisman / 5. yıl': /kıst|5\.? yıl/i } },
    { id: 'yenileme', konu: 'Sabit Kıymet ve 549', q: 'Sabit kıymet satışı ve yenileme fonu (549) nasıl muhasebeleştirilir?',
      must: { '257': /257/, '254/255': /254|255/, '391': /391/, '549': /549/, '3. takvim yılı / 3 yıl': /3\.? takvim yılı|3 yıl|üç yıl/i, '679/689': /679|689/ } },
    { id: 'finansal_analiz', konu: 'Finansal Tablo Analizi', q: 'Finansal tablo analizinde cari oran, nakit dönüşüm süresi ve nakit akış tablosunu nasıl yorumlarsın?',
      must: { 'cari oran': /cari oran|current ratio/i, 'asit-test / likidite': /asit|likidite|quick ratio/i, 'nakit dönüşüm süresi': /dso|alacak tahsil|nakit dönüşüm|cash conversion/i, 'nakit akış tablosu / dolaylı yöntem': /nakit akış|dolaylı|cash flow/i } },
    { id: 'ic_kontrol', konu: 'İç Kontrol', q: 'İç kontrol ve görevler ayrılığını satın alma-ödeme sürecinde nasıl kurarsın?',
      must: { 'görevler ayrılığı': /görevler? ayrılığı|segregation/i, 'onay matrisi / dört göz': /matris|dört göz|four eyes/i, 'mutabakat / tespit edici kontrol': /mutabakat|tespit edici|reconcil/i, 'COSO / izleme': /coso|izleme|monitor/i } },
    { id: 'stok_deger_dusen', konu: 'Değeri Düşen / SKT Stok', q: 'Gıda ithalatında SKT yaklaşan ve değeri düşen stoku VUK ve TFRS açısından nasıl değerlersin?',
      must: { 'VUK 278 / Takdir Komisyonu': /278|takdir komisyon/i, '157 Diğer Stoklar': /\b157\b/, '654 (B) / 158 (A)': /654[^.]{0,40}158/, 'TMS 2 net gerçekleşebilir değer': /net gerçekleşebilir|ngd|tms 2/i } },
    { id: 'kredi_karti_masraf', konu: 'Şirket Kartı ve Masraf', q: 'Şirket kredi kartı ekstresini ve personel masraf formlarını ay sonunda nasıl mutabık edersin?',
      must: { '309 kart borcu': /\b309\b/, 'iş avansı 195': /\b195\b/, 'personel 335': /\b335\b/, 'KKEG / KDVK 30-d': /kkeg|30\/d/i, 'sarkan harcama 381': /\b381\b/ } },
    { id: 'ap_odeme', konu: 'Tedarikçi Ödemeleri', q: 'Tedarikçi ödeme listesini nasıl hazırlar, banka kayıtlarını nasıl kontrol edersin?',
      must: { 'üçlü eşleştirme': /eşleştirme|3'lü|three.way/i, 'e-Fatura / tevkifat': /e-fatura|tevkifat/i, '320 yaşlandırma': /yaşlandırma|aging/i, 'çift onay + 320 (B) / 102 (A)': /320 \(B\) \/ 102 \(A\)/, 'banka mutabakatı': /mutabık|mutabakat|reconcil/i } },
    { id: 'netsuite_erp', konu: 'NetSuite ve ERP Geçişi', allowErp: true, q: 'NetSuite deneyiminiz var mı, muhasebe altyapısı geçişinde nasıl çalışırsınız?',
      must: { 'hesap planı eşleştirme': /hesap plan|chart of accounts/i, 'ana veri temizliği': /ana veri|master data/i, 'açılış mizanı devri': /açılış|opening/i, 'paralel çalışma / mutabakat': /paralel|parallel/i, 'hızlı adaptasyon': /adapt/i },
      wrong: { 'NetSuite ekran/modül adı sayılıyor': /oneworld|subsidiary|vendor bill|bill payment|saved search|period close checklist/i } },
    { id: 'finansman_gider', konu: 'Finansman Gider Kısıtlaması', q: 'Finansman gider kısıtlaması nedir, nasıl hesaplanır?',
      must: { '%10 KKEG': /%\s?10|yüzde ?(10|on)\b/i, 'yabancı kaynak > özkaynak': /yabancı kaynak/i, 'özkaynak': /özkayna|öz kayna/i, '950/951': /950|951/ } },
    { id: 'uzlasma', konu: 'Vergi Cezaları ve Uzlaşma', q: 'Vergi ziyaı cezası, pişmanlık ve uzlaşma nasıl işler?',
      must: { '1 kat': /1 kat|bir kat/i, 'pişmanlık 15 gün': /15 gün|on ?beş gün/i, 'uzlaşma yalnız ceza': /vergi aslı|yalnız(ca)? ceza/i },
      wrong: { 'vergi aslı uzlaşmaya girer (eski)': /vergi aslı(nda)?[^.]{0,30}(uzlaşılabilir|uzlaşmaya girer|uzlaşma kapsamındadır)/i } },
    { id: 'hata_duzeltme', konu: 'Hata Düzeltme', q: 'Kapanmış dönemde hatalı kayıt bulursan nasıl düzeltirsin?',
      must: { 'ters kayıt': /ters kay[ıi]/i, 'düzeltme beyannamesi': /düzeltme beyan/i, '671/681': /671|681/, 'TMS 8': /tms 8/i } },
    { id: 'brut_net', konu: 'Brütten Nete Ücret', q: 'Brütten nete maaş nasıl hesaplanır, işveren maliyeti nedir?',
      must: { 'işçi %14': /%\s?14|yüzde on ?dört/i, 'işsizlik': /işsizlik/i, 'damga': /damga/i, 'işveren %21,75 / %23,75': /21,75|23,75/, '335': /335/ } },
    { id: 'denetim_kapsam', konu: 'Bağımsız Denetim', q: 'Hangi şirketler bağımsız denetime tabidir?',
      must: { '500 milyon aktif': /500 milyon/i, '1 milyar satış': /1 milyar|bir milyar/i, '150 çalışan': /150/, 'iki hesap dönemi': /iki hesap dönem|2 hesap dönem|iki yıl/i },
      wrong: { 'eski eşik (300/600 milyon)': /300 milyon|600 milyon/i } },
    { id: 'basabas', konu: 'Maliyet ve Başabaş', q: 'Başabaş noktası nasıl hesaplanır?',
      must: { 'sabit gider': /sabit (gider|maliyet)/i, 'birim değişken': /değişken (gider|maliyet)/i, 'katkı payı': /katkı payı/i } },
    { id: 'enerji_beyan', konu: 'Enerji Sektörü', q: 'Enerji sektöründe rüzgâr ve güneş santrali olan şirket hangi beyannameleri verir?',
      must: { "KDV-1 28'i": N.d28, "KDV-2 25'i": N.d25, "MUHSGK 26'sı": N.d26, 'geçici vergi': /geçici vergi/i, 'kurumlar / Nisan': /nisan/i, 'ÖTV verilmez': /ötv[\s\S]{0,160}(vermez|verilmez|yok|gerekmez)/i, 'tüketim vergisi ayrımı': /tüketim vergisi/i },
      wrong: { 'RES/GES ÖTV verir sanılıyor': /(rüzg[aâ]r|güneş)[^.]{0,60}ötv beyannamesi (verir|verilir)/i } },
    { id: 'enerji_epias', konu: 'Enerji Sektörü', q: 'EPİAŞ uzlaştırma sonucunda elektrik satışını nasıl kaydedersin?',
      must: { '181 tahakkuk': /\b181\b/, '600 satış': /\b600\b/, '120 / 391 fatura': /\b120\b[\s\S]*\b391\b/, 'kesin uzlaştırma': /(kesin|nihai)/i, '7 gün': /7 gün|yedi gün/i, 'dengesizlik gideri': /dengesizlik/i } },
    { id: 'enerji_yekdem', konu: 'Enerji Sektörü', q: 'YEKDEM nedir, geliri ve KDV\'si nasıl izlenir?',
      must: { '10 yıl': /10 yıl|on yıl/i, 'destek dahil KDV': /destek[\s\S]{0,60}kdv/i, '600': /\b600\b/, 'süre bitince piyasa fiyatı': /piyasa/i } },
    { id: 'enerji_katki', konu: 'Enerji Sektörü', q: 'RES katkı payını dönem sonunda nasıl tahakkuk ettirirsin?',
      must: { 'TEİAŞ Ocak faturası': /ocak/i, '740 / 381': /740[\s\S]{0,60}381/, '191 / 320': /191[\s\S]{0,20}320/ } },
    { id: 'enerji_santral', konu: 'Enerji Sektörü', q: 'Rüzgâr türbini yatırımını nasıl aktifleştirir ve amortismana tabi tutarsın?',
      must: { '258': /\b258\b/, 'geçici kabul': /geçici kabul/i, '253': /\b253\b/, '10 yıl / %10': /10 yıl|on yıl|%\s?10|yüzde on\b/i, '257': /\b257\b/ } },
    { id: 'rutin_beyan', konu: 'Rutin Beyannameler', q: 'Rutin beyannameleri nasıl düzenler ve kontrolünü nasıl yaparsınız?',
      must: { "KDV-2 25'i": N.d25, "MUHSGK 26'sı": N.d26, "KDV-1 28'i": N.d28, 'geçici vergi': /geçici vergi/i, 'kurumlar vergisi': /kurumlar vergisi/i, '191/391 karşılaştırma': /191[\s\S]{0,12}391/ } },
    { id: 'belge_akisi', konu: 'Fatura ve Masraf Akışı', q: 'Fatura ve masraf belgelerinin sistem akışını nasıl sağlarsınız?',
      must: { 'onay': /onay/i, 'sipariş/teslim eşleşmesi': /sipariş|teslim/i, '320': /\b320\b/, '191': /\b191\b/, 'itiraz 8 gün': /8 gün|sekiz gün/i, 'faturası gelmeyen 381': /\b381\b/ } },
    { id: 'arsiv', konu: 'Tasnif ve Arşiv', q: 'Muhasebe belgelerini nasıl tasnif edip arşivlersiniz?',
      must: { '5 yıl (VUK)': /5 yıl|beş yıl/i, '10 yıl (TTK)': /10 yıl|on yıl/i, 'fiş–belge eşleşmesi': /fiş/i, 'elektronik saklama': /elektronik|e-fatura|e-defter/i } },
    { id: 'dynamics365', konu: 'Dynamics 365', allowErp: true, q: 'Dynamics 365 kullandınız mı, ay sonu kapanışını nasıl yürütürsünüz?',
      must: { 'üçlü eşleştirme': /eşleştirme|three.way/i, 'onay akışı': /onay/i, 'banka mutabakatı': /banka mutabakat|bank reconcil/i, 'dönem kapanışı': /dönem kapan|period close/i, 'mizan kontrolü': /mizan|trial balance/i } }
  ];

  const VAGUE = /doğru hesap kodlar|gerekli virman|yasal mevzuat|ilgili hesaplar(a|ı)|mevzuata uygun|(güncel |yürürlükteki )?mevzuata göre (yürüt|yönet|takip|tamamla)|mevzuat çerçeves|vergi uyum süreçlerini|yasal kayıt düzen|yasal çerçeve|hükümleri çerçeves|dengeyi sağlarım|eksiksiz sunarak|süreci [^.]{0,25}(eksiksiz|sorunsuz) (yönet|yürüt)|gerekli kayıtlar(ı)? yap|hatasız (kapat|tamamla|sonlandır|yönet)|sorunsuz (kapat|tamamla|sonlandır)|titizlikle/i;
  const ERP = /\b(SAP|Logo|Orka|Luca|Netsis|Mikro|Tiger|Eta|Zirve|Paraşüt|Parasut|Navision|Oracle|NetSuite|Dynamics|D365)\b/i;
  const MARKDOWN = /(\*\*|__|^\s*(?:[-*•]|\d+[.)])\s+|^\s*#{1,4}\s+)/m;
  const ABBR_DOT_RE = /\b(?:ör|örn|vb|vs|bkz|yak|ort|md|mad|no|sn|dk|a\.ş|ltd|şti|tic|san|e\.g|i\.e)\./gi;

  function wordCount(t) { return String(t || '').trim().split(/\s+/).filter(Boolean).length; }

  function sentenceCount(t) {
    const clean = String(t || '').replace(ABBR_DOT_RE, ' ').replace(/\b\d{1,2}\.\s+(?=[a-zçğıöşü]|Hafta|Adım|Ay|Dönem|Taksit|Çeyrek)/g, ' ').trim();
    if (!clean) return 0;
    return clean.split(/[.!?…]+(?:\s+|$)/).map((s) => s.trim()).filter(Boolean).length;
  }

  /*
   * score(gold, text, { checkLength }) → { pass, score, facts, missing, wrong, off, vague, erp, words, sentences, badSentences, markdown, long, shortAns }
   * Yanlış bilgi → doğrudan başarısız (0 puan). Aksi halde gerçek oranı × 100, cezalar düşülür.
   */
  function score(g, text, opts = {}) {
    const t = String(text || '');
    const keys = Object.keys(g.must);
    const missing = keys.filter((k) => !g.must[k].test(t));
    const wrong = Object.keys(g.wrong || {}).filter((k) => g.wrong[k].test(t));
    const off = Object.keys(g.off || {}).filter((k) => g.off[k].test(t));
    const vague = VAGUE.test(t);
    const erp = !g.allowErp && ERP.test(t);
    const markdown = !!opts.checkLength && MARKDOWN.test(t);
    const words = wordCount(t);
    const sentences = sentenceCount(t);
    const facts = keys.length ? (keys.length - missing.length) / keys.length : 1;
    // Mevzuat kilidi: opts.specs verilmezse sorunun blokları modülden seçilir (opts.specs: [] → kilit kapalı)
    let M = null;
    try { M = typeof muhApi === 'function' ? muhApi() : null; } catch { M = null; }
    const lockOk = !!(M && M.requiredCodeGroups && M.codeGroupSatisfied && M.findForbidden);
    const specs = Array.isArray(opts.specs) ? opts.specs
      : (lockOk && g && g.q ? M.selectAccountingContext(g.q).map((b) => b.spec || b.id) : []);
    const codeGroups = lockOk ? M.requiredCodeGroups(specs) : [];
    const codesMissing = codeGroups.filter((grp) => !M.codeGroupSatisfied(t, grp));
    const forbidden = lockOk && t.trim() ? M.findForbidden(t, specs).map((f) => f.label) : [];
    const codeRatio = codeGroups.length ? (codeGroups.length - codesMissing.length) / codeGroups.length : 1;
    // Ö1: TDHP kod ↔ ad uyuşmazlığı ("153 Satıcılar") — her biri -15 (en çok -30) ve geçmez
    const codeName = M && M.findCodeNameMismatches && t.trim() ? M.findCodeNameMismatches(t).map((x) => x.label) : [];
    let s = Math.round(facts * 100) - off.length * 10 - (vague ? 15 : 0) - (erp ? 15 : 0) - (markdown ? 10 : 0);
    s -= Math.min(30, codesMissing.length * 5);
    s -= Math.min(30, codeName.length * 15);
    const maxW = g.uzun ? 210 : opts.short ? 55 : opts.wide ? 95 : 85;
    const minW = g.uzun ? 120 : opts.short ? 30 : opts.wide ? 75 : 65;
    const minSent = opts.short ? 2 : 3;
    const maxSent = g.uzun ? 20 : opts.short ? 5 : 8; // kısa konuşma cümleleri (≤15 kelime)
    const long = !!opts.checkLength && words > maxW;
    const shortAns = !!opts.checkLength && words > 0 && words < minW;
    const badSentences = !!opts.checkLength && sentences > 0 && (sentences < minSent || sentences > maxSent);
    if (opts.checkLength && (shortAns || long)) s -= 10;
    if (badSentences) s -= 8;
    if (!t.trim()) s = 0;
    if (wrong.length || forbidden.length) s = 0;
    s = Math.max(0, s);
    const lengthOk = !opts.checkLength || !long;
    return {
      pass: !!t.trim() && !wrong.length && !forbidden.length && !codeName.length && facts >= 0.8 && codeRatio >= 0.8 && !off.length && !vague && !erp && lengthOk,
      score: s, facts, missing, wrong, off, vague, erp, markdown, words, sentences, badSentences, long, shortAns,
      codeGroups, codesMissing, codeRatio, forbidden, codeName,
      codesMissingLabels: codesMissing.map((grp) => (M && M.codeGroupLabel ? M.codeGroupLabel(grp) : String(grp).split('|').join('/')))
    };
  }

  return { GOLD, score, wordCount, sentenceCount, VAGUE, ERP, MARKDOWN };
}));
