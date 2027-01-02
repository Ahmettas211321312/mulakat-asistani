'use strict';
/* ============================================================
 * Takip sorusu tahmini (özellik 6) — saf yardımcılar, DOM/ağ yok.
 * Teknik konularda iki olası takip sorusu bu tablodan gelir: API isteği yok, kota ve ana cevap süresi etkilenmez.
 * Tablo aynı zamanda çalışma planının (plan.js) konu adı ve örnek soru kaynağıdır.
 * Anahtar: blok | blok:altMadde | blok:not → [konu adı, örnek soru, takip soruları...]
 * Bütün metinler Türkçedir (dil saflığı) ve her takip sorusu bir bilgi bloğuna düşer (test/core.test.js R17).
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TAKIP = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const TOPICS = {
    kdv1: ['KDV-1 beyannamesi', 'KDV-1 beyannamesi nasıl hazırlanır?', '391, 191 ve 190 hesaplarını ay sonunda nasıl kapatırsın?', 'KDV-1 ile KDV-2 beyannamesi arasındaki fark nedir?', 'Devreden KDV hangi hesapta izlenir?'],
    kdv2_tevkifat: ['KDV-2 ve tevkifat', 'KDV tevkifatı ve KDV-2 nasıl uygulanır?', 'Tevkifatlı alış faturasını nasıl kaydedersin?', 'KDV-2 ödenmeden aynı dönemde indirilebilir mi?', 'Yurt dışından alınan hizmette KDV nasıl beyan edilir?'],
    bordro_muhsgk: ['Bordro ve MUHSGK', 'Bordro tahakkuku ve MUHSGK nasıl yapılır?', 'Brütten nete maaş nasıl hesaplanır?', 'Fazla mesai bordroya nasıl yansır?', 'SGK primi ile stopajın ödeme günü nedir?'],
    gecici_vergi: ['Geçici vergi', 'Geçici vergi nasıl hesaplanır?', 'Yıl sonunda geçici vergi kurumlar vergisinden nasıl mahsup edilir?', 'Geçici vergi matrahına KKEG nasıl eklenir?', 'Geçici vergi beyannamesi ne zaman verilir?'],
    kurumlar_vergisi: ['Kurumlar vergisi', 'Kurumlar vergisi nasıl hesaplanır?', 'Mali kâr ile ticari kâr arasındaki fark nedir?', '691, 370 ve 371 hesapları nasıl kapanır?', 'Asgari kurumlar vergisi nedir?'],
    'kurumlar_vergisi:enflasyon': ['Enflasyon düzeltmesi', 'Enflasyon düzeltmesi 2027 yılında uygulanıyor mu?', 'Enflasyon düzeltmesi yapılmazken yeniden değerleme yapılabilir mi?', 'Enflasyon muhasebesi TFRS tablolarında nasıl yapılır?'],
    'kurumlar_vergisi:indirimli': ['İndirimli kurumlar vergisi', 'İhracat kazancında oran indirimi nasıl uygulanır?', 'Üretim kazancında 2027 kurumlar vergisi oranı nedir?', 'Yatırım teşvik belgesiyle indirimli kurumlar vergisi nasıl uygulanır?'],
    gelir_vergisi: ['Gelir vergisi', 'Yıllık gelir vergisi beyannamesi nasıl verilir?', 'Gelir vergisi taksitleri ne zaman ödenir?', 'Şahıs işletmesi ile limited şirket vergilendirmesi nasıl ayrılır?'],
    kapanis_aylik_3aylik_yillik: ['Dönem sonu kapanış', 'Ay sonu ve yıl sonu kapanışını nasıl yaparsın?', 'Faturası gelmeyen gider için tahakkuk kaydı nasıl yapılır?', 'Yabancı para hesapların kur değerlemesini nasıl yaparsın?', 'Kapanıştan önce mizan kontrolü nasıl yapılır?'],
    'kapanis_aylik_3aylik_yillik:uretim_7a': ['7/A üretim maliyeti', '7/A seçeneğinde üretim maliyeti nasıl yansıtılır?', 'Tam maliyet ile değişken maliyet farkı nedir?', '151, 152 ve 620 arasındaki üretim maliyeti akışı nasıl olur?'],
    'kapanis_aylik_3aylik_yillik:kur': ['Kur değerlemesi', 'Kur değerlemesini nasıl yaparsın?', "Kur farkı faturası KDV'ye tabi mi?", 'Alınan ve verilen avanslarda kur değerlemesi yapılır mı?'],
    yillara_sari_insaat: ['Yıllara sari inşaat', 'Yıllara sari inşaat işinde muhasebe nasıl işler?', 'TFRS 15 inşaat sözleşmesinde hasılatı nasıl ölçer?', 'Yıllara sari inşaat hakedişinde stopaj oranı nedir?'],
    edefter_etds: ['e-Defter', 'e-Defter beratları ne zaman yüklenir?', 'e-Defter beratı geç yüklenirse ne olur?', 'e-Fatura iptal ve itiraz süresi nedir?'],
    aylik_4_hafta: ['Aylık iş takvimi', 'Bir ayı hafta hafta nasıl planlarsın?', 'Ay sonu kapanışını kaç günde tamamlarsın?', 'Banka mutabakatını hangi sıklıkla yaparsın?'],
    mutabakat_babs: ['Banka ve cari mutabakat', 'Banka ve cari hesap mutabakatını nasıl yaparsın?', 'Cari mutabakatta fark çıkarsa ne yaparsın?', 'Ters bakiye veren hesapları mizanda nasıl kontrol edersin?', 'Grup içi bakiyeler nasıl elimine edilir?'],
    uclu_eslestirme: ['Üçlü eşleştirme', 'Sipariş, irsaliye ve fatura farkında ne yaparsın?', 'Fiyat farkı faturasını nasıl kaydedersin?', 'Tedarikçi ödeme listesini nasıl hazırlarsın?'],
    'dis_ticaret:ithalat': ['İthalat', 'İthalat muhasebesi nasıl yapılır?', "Gümrükte ödenen KDV ithalat maliyetine girer mi?", 'KKDF hangi ithalatlarda ödenir?'],
    'dis_ticaret:ihracat': ['İhracat', 'İhracatta döviz bozdurma zorunluluğu nasıl işler?', 'İhracatta KDV iadesi nasıl alınır?', 'İhracat kazancında indirimli kurumlar vergisi nasıl uygulanır?'],
    'dis_ticaret:ihrac_kayitli': ['İhraç kayıtlı satış', 'İhraç kayıtlı satış nasıl yapılır?', 'İhracat süresinde yapılmazsa ihraç kayıtlı satışta ne olur?', 'İhracatta KDV iadesi nasıl alınır?'],
    'dis_ticaret:kdv_iade': ['KDV iadesi', 'KDV iadesi nasıl alınır?', 'İhraç kayıtlı satışta KDV nasıl işler?', 'Vergi incelemesine nasıl hazırlanırsın?'],
    'ithalat_detay:maliyet': ['İthalat maliyeti', 'İthalat dosyası ve maliyet dağıtımı nasıl yapılır?', 'İthal malın stok girişinden sonraki kur farkı nereye yazılır?', 'KKDF hangi ithalatlarda ödenir?'],
    'ithalat_detay:matrah_kkdf': ['İthalatta KDV matrahı ve KKDF', 'İthalatta KKDF hangi durumda ödenir?', 'Akreditifli ithalat nasıl muhasebeleştirilir?', 'İthalat dosyası ve maliyet dağıtımı nasıl yapılır?'],
    'ithalat_detay:odeme_sekli': ['İthalatta ödeme şekli', 'Akreditifli ithalat nasıl muhasebeleştirilir?', 'KKDF hangi ithalatlarda ödenir?', 'Verilen avanslarda kur değerlemesi yapılır mı?'],
    'ithalat_detay:kur_stok': ['İthalatta kur farkı', 'İthal malın stok girişinden sonraki kur farkı nereye yazılır?', 'Yabancı para satıcı borcunun kur değerlemesini nasıl yaparsın?', 'Stok değerleme yöntemleri nelerdir?'],
    'ithalat_detay:hizmet_ithalati': ['Hizmet ithalatı', 'Yurt dışından alınan hizmette KDV nasıl beyan edilir?', 'Google reklam ödemesinde stopaj var mı?', 'KDV-2 ne zaman ödenir ve indirilir?'],
    'ithalat_detay:dir': ['Dahilde işleme', 'Dahilde İşleme Rejimi nasıl işler?', 'İhraç kayıtlı satışta KDV nasıl işler?', 'DİİB taahhüdü nasıl kapatılır?'],
    'ihracat_detay:teslim': ['İhracatta teslim şekilleri', 'İhracatta teslim şekilleri hasılatı nasıl etkiler?', 'İhracatta hasılat hangi tarihte kaydedilir?', 'TFRS 15 beş adım modeli nedir?'],
    'ihracat_detay:avans_kur': ['İhracatta avans', 'İhracatta alınan avans ve kur nasıl kaydedilir?', 'Alınan avanslarda kur değerlemesi yapılır mı?', 'İhracatta döviz bozdurma zorunluluğu nasıl işler?'],
    'ihracat_detay:odeme': ['İhracatta ödeme şekilleri', 'İhracatta akreditif nasıl işler?', 'İhracatta döviz bozdurma zorunluluğu nasıl işler?', 'Şüpheli alacak karşılığı nasıl ayrılır?'],
    'ihracat_detay:belge': ['İhracat belgeleri', 'Mikro ihracat nedir, hangi belgeler gerekir?', 'İhracatta KDV iadesi nasıl alınır?', 'İhracatta hasılat hangi tarihte kaydedilir?'],
    'ihracat_detay:hizmet_ihracati': ['Hizmet ihracatı', 'Hizmet ihracatında KDV ve kazanç indirimi nasıl uygulanır?', 'Transit ticaret nasıl muhasebeleştirilir?', 'Yurt dışından alınan hizmette KDV nasıl beyan edilir?'],
    'ihracat_detay:hizmet_transit': ['Transit ticaret', 'Transit ticaret nasıl muhasebeleştirilir?', 'Hizmet ihracatında kazanç indirimi nasıl uygulanır?', 'Asgari kurumlar vergisi nedir?'],
    'diger_hesap_vergiler:supheli': ['Şüpheli alacak', 'Şüpheli alacak karşılığı nasıl ayrılır?', 'TFRS 9 beklenen kredi zararı VUK karşılığından nasıl ayrılır?', 'Şüpheli alacak sonradan tahsil edilirse hangi kayıt yapılır?'],
    'diger_hesap_vergiler:reeskont': ['Reeskont', 'Reeskont nasıl hesaplanır ve kaydedilir?', 'Çek ve senet kayıtları nasıl yapılır?', 'Reeskont izleyen dönemde nasıl kapatılır?'],
    'diger_hesap_vergiler:kredi': ['Banka kredileri', 'Banka kredisi ve faiz tahakkuku nasıl kaydedilir?', 'Finansman gider kısıtlaması nedir?', 'Döviz kredisinde kur değerlemesini nasıl yaparsın?'],
    'diger_hesap_vergiler:kar_dagitimi': ['Kâr dağıtımı', 'Kâr dağıtımı ve stopajı nasıl kaydedilir?', 'Yasal yedek akçe nasıl ayrılır?', 'Avans kâr payı dağıtımı nasıl yapılır?'],
    'diger_hesap_vergiler:grup_ici': ['Grup içi faiz ve masraf yansıtma', 'Masraf yansıtma faturasında KDV nasıl uygulanır?', 'Örtülü sermaye ne zaman oluşur?', '131 hesabında adat nasıl hesaplanır?'],
    'diger_hesap_vergiler:ortaklar_adat': ['Ortaklar cari hesabı', '131 hesabında adat nasıl hesaplanır?', 'Örtülü sermaye ne zaman oluşur?', 'Kasa yüksek bakiye veriyorsa ne yaparsın?'],
    'diger_hesap_vergiler:kira_sm_stopaj': ['Kira ve serbest meslek stopajı', 'Kira ve serbest meslek ödemesinde stopaj nasıl kaydedilir?', 'Muhtasar beyanname ne zaman verilir?', 'Gider pusulası ne zaman düzenlenir?'],
    'diger_hesap_vergiler:amortisman': ['Amortisman', 'Amortisman nasıl hesaplanır ve kaydedilir?', 'Binek araçta kıst amortisman nasıl hesaplanır?', 'Sabit kıymet satışında kâr nasıl kaydedilir?', 'Yeniden değerleme nasıl yapılır?'],
    'diger_hesap_vergiler:ortulu_sermaye': ['Örtülü sermaye', 'Örtülü sermaye nedir?', 'Transfer fiyatlandırması nasıl belgelenir?', 'Finansman gider kısıtlaması nedir?'],
    'diger_hesap_vergiler:transfer_fiyat': ['Transfer fiyatlandırması', 'Transfer fiyatlandırması nedir?', 'Örtülü sermaye ne zaman oluşur?', 'Grup içi işlemler nasıl elimine edilir?'],
    'diger_hesap_vergiler:damga': ['Damga vergisi', 'Damga vergisi ne zaman beyan edilir?', 'Sözleşmede damga vergisi oranı nedir?', 'Muhtasar beyanname ne zaman verilir?'],
    'diger_hesap_vergiler:konaklama': ['Konaklama vergisi', 'Konaklama vergisi nasıl kaydedilir?', 'Konaklama vergisi ne zaman beyan edilir?', 'Turizm payı ne zaman ödenir?'],
    'diger_hesap_vergiler:gekap': ['GEKAP', 'GEKAP beyannamesi ne zaman verilir?', 'Damga vergisi ne zaman beyan edilir?', 'Bir ayı hafta hafta nasıl planlarsın?'],
    'diger_hesap_vergiler:turizm': ['Turizm payı', 'Turizm payı ne zaman ödenir?', 'Konaklama vergisi nasıl kaydedilir?', 'Damga vergisi ne zaman beyan edilir?'],
    'diger_hesap_vergiler:dijital': ['Dijital hizmet vergisi', 'Dijital hizmet vergisi ne zaman beyan edilir?', 'Google reklam ödemesinde stopaj var mı?', 'Yurt dışından alınan hizmette KDV nasıl beyan edilir?'],
    'diger_hesap_vergiler:sanayi': ['Sanayi sicil', 'Sanayi sicil beyanı ne zaman verilir?', 'Üretim kazancında 2027 kurumlar vergisi oranı nedir?', '7/A seçeneğinde üretim maliyeti nasıl yansıtılır?'],
    'diger_hesap_vergiler:mtv': ['Motorlu taşıtlar vergisi', 'MTV ne zaman ödenir?', 'Binek araç gider kısıtlaması nedir?', 'Binek araçta MTV gider yazılır mı?'],
    'diger_hesap_vergiler:emlak': ['Emlak vergisi', 'Emlak vergisi ne zaman ödenir?', 'Taşınmaz satış kazancı istisnası nedir?', 'Yeniden değerleme nasıl yapılır?'],
    ufrs_vuk: ['TFRS ve VUK farkları', 'TFRS ile VUK arasındaki temel farklar nelerdir?', 'Ertelenmiş vergi nasıl hesaplanır?', 'TFRS 16 kiralama kaydı nasıl yapılır?', 'Kıdem tazminatı karşılığı nasıl ayrılır?'],
    kidem_izin: ['Kıdem ve izin karşılığı', 'Kıdem tazminatı karşılığı nasıl ayrılır?', 'İhbar tazminatı nasıl hesaplanır?', 'Kıdem karşılığı ertelenmiş vergi doğurur mu?'],
    ertelenmis_vergi: ['Ertelenmiş vergi', 'Ertelenmiş vergi nasıl hesaplanır?', 'Kıdem tazminatı karşılığı nasıl ayrılır?', 'TFRS ile VUK arasındaki temel farklar nelerdir?'],
    sap_fi: ['SAP finans süreçleri', 'SAP FI/MM üzerinde satın alma ve kapanış nasıl işler?', 'Ay sonunda faturası gelmeyen mal girişini nasıl kapatırsın?', 'Yeni ERP sistemine geçişte veriyi nasıl kontrol edersin?', 'Kur değerlemesini nasıl yaparsın?'],
    tfrs16: ['TFRS 16 kiralama', 'TFRS 16 kiralama kaydı nasıl yapılır?', "VUK'ta finansal kiralama kaydı nasıl yapılır?", 'Kiralamadan ertelenmiş vergi doğar mı?'],
    tfrs15: ['TFRS 15 hasılat', 'TFRS 15 beş adım modeli nedir?', 'Ciro primi hasılatı nasıl etkiler?', 'İhracatta hasılat hangi tarihte kaydedilir?'],
    tms36: ['TMS 36 değer düşüklüğü', 'TMS 36 değer düşüklüğü testi nasıl yapılır?', 'Şerefiye nedir?', 'Ertelenmiş vergi nasıl hesaplanır?'],
    excel: ['Excel', 'Excel ile raporlama ve mutabakatı nasıl yaparsın?', 'ÇAPRAZARA ile DÜŞEYARA arasındaki fark nedir?', 'Özet tablo ile gider analizini nasıl yaparsın?', 'Banka mutabakatını nasıl yaparsın?'],
    stok_tms2: ['Stok değerleme', 'Stok değerleme yöntemleri nelerdir?', 'Sayım noksanı nasıl kaydedilir?', 'Son kullanma tarihi geçen stok nasıl kaydedilir?'],
    efatura_earsiv: ['e-Fatura ve e-Arşiv', 'e-Fatura ile e-Arşiv arasındaki fark nedir?', 'e-Fatura iptal ve itiraz süresi nedir?', 'e-Defter beratları ne zaman yüklenir?'],
    binek_gider_kisiti: ['Binek araç giderleri', 'Binek araç gider kısıtlaması nedir?', 'Binek araçta kıst amortisman nasıl hesaplanır?', "Binek araç giderinin KDV'si nasıl indirilir?"],
    sabit_kiymet_yenileme: ['Sabit kıymet satışı ve yenileme fonu', 'Sabit kıymet satışı ve yenileme fonu nasıl kaydedilir?', 'Taşınmaz satış kazancı istisnası nedir?', 'Amortisman nasıl hesaplanır?'],
    finansal_analiz: ['Finansal analiz ve raporlama', 'Finansal tabloları ve nakit dönüşümünü nasıl analiz edersin?', 'Cari oran ile asit-test oranı farkı nedir?', 'Nakit akış tahmini nasıl yaparsın?', 'Likidite oranları nasıl yorumlanır?'],
    ic_kontrol: ['İç kontrol', 'İç kontrol sistemini nasıl kurarsın?', 'Hileli işlemi nasıl tespit edersin?', 'Görevler ayrılığı nasıl sağlanır?', 'Tedarikçi ödeme listesini nasıl hazırlarsın?'],
    stok_deger_dusen: ['Değeri düşen stok', 'Son kullanma tarihi geçen stok nasıl kaydedilir?', 'İmha edilen stokta takdir komisyonu gerekir mi?', 'Stok değerleme yöntemleri nelerdir?'],
    kredi_karti_masraf: ['Şirket kartı ve masraf', 'Şirket kredi kartı ve masraf formu mutabakatını nasıl yaparsın?', 'İş avansı nasıl kapatılır?', 'KKEG nedir, hangi giderler girer?'],
    ap_odeme: ['Tedarikçi ödemeleri', 'Tedarikçi ödeme listesini nasıl hazırlarsın?', 'Sipariş, irsaliye ve fatura farkında ne yaparsın?', 'Cari mutabakatta fark çıkarsa ne yaparsın?'],
    netsuite_erp: ['ERP geçişi', 'ERP geçişinde muhasebe tarafında neye dikkat edersin?', 'Paralel çalışmada mizan farkını nasıl bulursun?', 'Yeni ERP sisteminde yetki ve görev ayrılığını nasıl kurarsın?'],
    dynamics365: ['Dynamics 365', 'Dynamics 365 ile ay sonu kapanışını nasıl yürütürsün?', 'Sipariş, irsaliye ve fatura farkında ne yaparsın?', 'Yeni ERP sistemine geçişte veriyi nasıl kontrol edersin?'],
    'enerji_uretim:genel': ['Enerji muhasebesi', 'Enerji şirketinde muhasebenin farkı nedir?', 'EPİAŞ uzlaştırma kaydı nasıl yapılır?', 'Rüzgâr santralinde amortisman nasıl ayrılır?'],
    'enerji_uretim:beyanname': ['Enerji sektörü beyannameleri', 'Enerji şirketi hangi beyannameleri verir?', 'Elektrik tüketim vergisini kim beyan eder?', 'Geçici vergi nasıl hesaplanır?'],
    'enerji_uretim:epias': ['EPİAŞ elektrik satışı', 'EPİAŞ uzlaştırma kaydı nasıl yapılır?', 'Dengesizlik bedeli nasıl kaydedilir?', 'YEKDEM geliri nasıl izlenir?'],
    'enerji_uretim:yekdem': ['YEKDEM', 'YEKDEM geliri nasıl izlenir?', 'EPİAŞ uzlaştırma kaydı nasıl yapılır?', 'RES katkı payı nasıl tahakkuk eder?'],
    'enerji_uretim:katki_payi': ['RES katkı payı', 'RES katkı payı nasıl tahakkuk eder?', 'Dengesizlik bedeli nasıl kaydedilir?', 'Enerji şirketi hangi beyannameleri verir?'],
    'enerji_uretim:santral': ['Santral yatırımı ve amortisman', 'Rüzgâr santralinde amortisman nasıl ayrılır?', 'Enerji yatırımında vergi teşviki nasıl uygulanır?', 'Ertelenmiş vergi nasıl hesaplanır?'],
    'enerji_uretim:tesvik_vergi': ['Enerji yatırımında vergi', 'Enerji yatırımında vergi teşviki nasıl uygulanır?', 'Finansman gider kısıtlaması nedir?', 'Kurumlar vergisi nasıl hesaplanır?'],
    'enerji_uretim:lisans': ['Elektrik üretim lisansı', 'Elektrik üretim lisansı bedeli nasıl kaydedilir?', 'Rüzgâr santralinde amortisman nasıl ayrılır?', 'EPİAŞ uzlaştırma kaydı nasıl yapılır?'],
    'enerji_uretim:saha': ['Santral sahası', 'Santral arazi kirası nasıl kaydedilir?', 'TFRS 16 kiralama kaydı nasıl yapılır?', 'Rüzgâr santralinde amortisman nasıl ayrılır?'],
    'vergi_uygulama:finansman_gider': ['Finansman gider kısıtlaması', 'Finansman gider kısıtlaması nedir?', 'Örtülü sermaye ne zaman oluşur?', 'Banka kredisi faiz tahakkuku nasıl kaydedilir?'],
    'vergi_uygulama:ceza': ['Vergi cezaları', 'Vergi ziyaı cezası, pişmanlık ve uzlaşma nasıl işler?', 'Vergi incelemesine nasıl hazırlanırsın?', 'Düzeltme beyannamesi nasıl verilir?'],
    'vergi_uygulama:inceleme': ['Vergi incelemesi', 'Vergi incelemesine nasıl hazırlanırsın?', 'İnceleme sonrası uzlaşma nasıl işler?', 'Zamanaşımı süresi kaç yıl?'],
    'vergi_uygulama:tevsik': ['Ödemelerin tevsiki', '30.000 TL üstü nakit ödeme yapılabilir mi?', 'Kasa yüksek bakiye veriyorsa ne yaparsın?', 'Usulsüzlük cezası hangi durumda kesilir?'],
    'vergi_uygulama:istirak_tasinmaz': ['İştirak ve taşınmaz kazancı', 'İştirak hissesi ve taşınmaz satışında istisna nasıl uygulanır?', 'Kâr dağıtımında stopaj nasıl hesaplanır?', 'Asgari kurumlar vergisi nedir?'],
    'vergi_uygulama:bagis_arge': ['Bağış ve araştırma-geliştirme indirimi', 'Bağış ve yardımlar nasıl indirilir?', 'KKEG nedir, hangi giderler girer?', 'Mali kâr ile ticari kâr arasındaki fark nedir?'],
    'vergi_uygulama:yeniden_degerleme': ['Yeniden değerleme', 'Yeniden değerleme nasıl yapılır?', 'Amortisman nasıl hesaplanır?', 'Enflasyon düzeltmesi 2027 yılında uygulanıyor mu?'],
    'vergi_uygulama:sermaye': ['Sermaye artırımı', 'Sermaye artırımı nasıl kaydedilir?', 'Nakdi sermaye artırımında faiz indirimi nasıl uygulanır?', 'Teknik iflas nedir?'],
    'vergi_uygulama:ttk376': ['Sermaye kaybı (TTK 376)', 'TTK 376 kapsamında sermaye kaybı nedir?', 'Sermaye artırımı nasıl kaydedilir?', 'Özkaynak kalemleri nelerdir?'],
    'vergi_uygulama:sorumluluk': ['Kamu borcundan sorumluluk', 'Limited şirket ortağı vergi borcundan sorumlu mu?', 'Vergi incelemesine nasıl hazırlanırsın?', 'Teknik iflas nedir?'],
    'vergi_uygulama:kdv_oran': ['KDV oranları', 'KDV oranları nelerdir?', 'KDV-1 beyannamesi nasıl hazırlanır?', 'Kısmi tevkifat oranı nasıl uygulanır?'],
    'vergi_uygulama:kur_farki_kdv': ['Kur, vade ve fiyat farkı faturası', "Kur farkı faturası KDV'ye tabi mi?", 'Dönem sonu kur değerlemesini nasıl yaparsın?', 'Ciro primi nasıl kaydedilir?'],
    'vergi_uygulama:gecikme': ['Gecikme zammı', 'Gecikme zammı oranı kaç?', 'Vergi ziyaı cezası, pişmanlık ve uzlaşma nasıl işler?', 'Düzeltme beyannamesi nasıl verilir?'],
    'vergi_uygulama:hadler': ['Yıllık hadler', '2027 fatura düzenleme sınırı ne kadar?', 'Yeniden değerleme oranı nedir?', 'e-Fatura ile e-Arşiv arasındaki fark nedir?'],
    'vergi_uygulama:damga_sozlesme': ['Sözleşme damga vergisi', 'Sözleşmede damga vergisi oranı nedir?', 'Damga vergisi ne zaman beyan edilir?', 'Kira stopajı nasıl kaydedilir?'],
    'vergi_uygulama:damga_maktu': ['Beyanname damga vergisi ve üst sınır', '2027 beyanname damga vergisi tutarları ve üst sınırı ne kadar?', 'Sözleşmede damga vergisi oranı nedir?', 'Damga vergisi ne zaman beyan edilir?', 'Rutin beyannameleri nasıl hazırlar ve kontrol edersin?'],
    'vergi_uygulama:yatirim_tesvik': ['Yatırım teşviki', 'Yatırım teşvik belgesi nasıl kullanılır?', 'Asgari kurumlar vergisi nedir?', 'Üretim kazancında 2027 kurumlar vergisi oranı nedir?'],
    'vergi_uygulama:dijital_reklam': ['Yurt dışı reklam ödemeleri', 'Google reklam ödemesinde stopaj var mı?', 'KDV-2 ne zaman ödenir ve indirilir?', 'Yurt dışından alınan yazılım lisansında KDV nasıl beyan edilir?'],
    'kayit_detay:rutin_beyan': ['Rutin beyannameler', 'Rutin beyannameleri nasıl hazırlar ve kontrol edersin?', 'Geçici vergi nasıl hesaplanır?', 'Düzeltme beyannamesi nasıl verilir?'],
    'kayit_detay:belge_akisi': ['Fatura ve masraf akışı', 'Fatura ve masraf belgelerinin akışını nasıl yönetirsin?', 'İş avansı nasıl kapatılır?', 'Tedarikçi ödeme listesini nasıl hazırlarsın?'],
    'kayit_detay:arsiv': ['Tasnif ve arşiv', 'Muhasebe belgelerini nasıl tasnif edip arşivlersin?', 'e-Defter beratları ne zaman yüklenir?', 'Vergi incelemesine nasıl hazırlanırsın?'],
    'kayit_detay:mizan_temel': ['Mizan ve genel muhasebe', 'Mizan kontrolü nasıl yapılır?', 'Hata düzeltme kaydı nasıl yapılır?', 'Ay sonu kapanışını nasıl yaparsın?', 'Banka mutabakatını nasıl yaparsın?'],
    'kayit_detay:temel_kavram': ['Muhasebenin temel kavramları', 'Muhasebenin temel kavramları nelerdir?', 'Peşin ödenen gider nasıl kaydedilir?', 'Şüpheli alacak karşılığı nasıl ayrılır?'],
    'kayit_detay:cek_senet': ['Çek ve senet', 'Çek ve senet kayıtları nasıl yapılır?', 'Karşılıksız çek nasıl kaydedilir?', 'Reeskont nasıl hesaplanır?'],
    'kayit_detay:kasa': ['Kasa', 'Kasa sayım farkı nasıl kaydedilir?', 'Ortaklardan alacaklarda adat nasıl hesaplanır?', '30.000 TL üstü nakit ödeme yapılabilir mi?'],
    'kayit_detay:yatirim_258': ['Yapılmakta olan yatırımlar', '258 hesabı aktifleştirmede nasıl kapatılır?', 'Amortisman nasıl hesaplanır?', 'Yeniden değerleme nasıl yapılır?'],
    'kayit_detay:pesin_tahakkuk': ['Peşin gider ve tahakkuk', 'Peşin ödenen gider nasıl kaydedilir?', 'Ay sonu kapanışını nasıl yaparsın?', 'Peşin tahsil edilen gelir 380 hesabında nasıl izlenir?'],
    'kayit_detay:iskonto_prim': ['İskonto ve ciro primi', 'İskonto ve ciro primi nasıl kaydedilir?', 'TFRS 15 beş adım modeli nedir?', 'Fiyat farkı faturasını nasıl kaydedersin?'],
    'kayit_detay:hata_duzeltme': ['Hata düzeltme', 'Hatalı kaydı nasıl düzeltirsin?', 'Düzeltme beyannamesi nasıl verilir?', 'Mizan kontrolü nasıl yapılır?'],
    'kayit_detay:gider_pusulasi': ['Gider pusulası', 'Gider pusulası ne zaman düzenlenir?', 'e-Fatura ile e-Arşiv arasındaki fark nedir?', 'Muhtasar beyanname ne zaman verilir?'],
    'kayit_detay:ozkaynak': ['Özkaynak ve yedekler', 'Özkaynak kalemleri nelerdir?', 'Kâr dağıtımında stopaj nasıl hesaplanır?', 'Teknik iflas nedir?'],
    'kayit_detay:finansal_kiralama': ['Finansal kiralama', 'Finansal kiralama kaydı nasıl yapılır?', 'TFRS 16 kiralama kaydı nasıl yapılır?', 'Amortisman nasıl hesaplanır?'],
    'bordro_detay:brut_net': ['Ücret hesabı ve SGK primi', 'Brütten nete maaş nasıl hesaplanır?', 'Fazla mesai nasıl hesaplanır?', 'SGK teşviki işveren maliyetini nasıl etkiler?', 'Bordro tahakkuku ve MUHSGK nasıl yapılır?'],
    'bordro_detay:asgari_ucret': ['Asgari ücret', 'Asgari ücretin işverene maliyeti nedir?', 'Brütten nete maaş nasıl hesaplanır?', 'Fazla mesai nasıl hesaplanır?'],
    'bordro_detay:fazla_mesai': ['Fazla mesai', 'Fazla mesai nasıl hesaplanır?', 'Brütten nete maaş nasıl hesaplanır?', 'Yıllık izin ücreti nasıl hesaplanır?'],
    'bordro_detay:ihbar_cikis': ['İşten çıkış ödemeleri', 'İşten çıkışta hangi ödemeler hesaplanır?', 'Kıdem tazminatı karşılığı nasıl ayrılır?', 'Yıllık izin ücreti nasıl hesaplanır?'],
    'bordro_detay:yillik_izin': ['Yıllık izin', 'Yıllık izin ücreti nasıl hesaplanır?', 'Kıdem tazminatı karşılığı nasıl ayrılır?', 'İhbar tazminatı nasıl hesaplanır?'],
    'bordro_detay:huzur_hakki': ['Huzur hakkı', 'Huzur hakkı nasıl vergilendirilir?', 'Kâr dağıtımında stopaj nasıl hesaplanır?', 'Bordro tahakkuku ve MUHSGK nasıl yapılır?'],
    'denetim_tfrs:denetim_kapsam': ['Bağımsız denetim kapsamı', 'Hangi şirketler bağımsız denetime tabidir?', 'Denetim kanıtı nasıl toplanır?', 'TFRS ile VUK arasındaki temel farklar nelerdir?'],
    'denetim_tfrs:denetim_teknik': ['Denetim yaklaşımı', 'Denetimde önemlilik ve kanıt nasıl belirlenir?', 'İç kontrol sistemini nasıl kurarsın?', 'Hangi şirketler bağımsız denetime tabidir?'],
    'denetim_tfrs:tms37': ['Karşılıklar (TMS 37)', 'Dava karşılığı nasıl ayrılır?', 'Ertelenmiş vergi nasıl hesaplanır?', 'Şarta bağlı yükümlülük nedir?'],
    'denetim_tfrs:tfrs9': ['Beklenen kredi zararı', 'TFRS 9 beklenen kredi zararı nasıl hesaplanır?', 'Şüpheli alacak karşılığı nasıl ayrılır?', 'Ertelenmiş vergi nasıl hesaplanır?'],
    'denetim_tfrs:tfrs18': ['Finansal tablo sunumu (TFRS 18)', 'TFRS 18 kâr veya zarar tablosunda neyi değiştirdi?', 'Esas faaliyet kârı nasıl hesaplanır?', 'TFRS ile VUK arasındaki temel farklar nelerdir?'],
    'denetim_tfrs:tms10': ['Raporlama sonrası olaylar (TMS 10)', 'TMS 10 raporlama döneminden sonraki olayları nasıl ele alır?', 'Dava karşılığı nasıl ayrılır?', 'TFRS 9 beklenen kredi zararı nasıl hesaplanır?'],
    'denetim_tfrs:konsolidasyon': ['Konsolidasyon', 'Konsolidasyon nasıl yapılır?', 'Yabancı bağlı ortaklıkta çevrim farkı nereye yazılır?', 'Transfer fiyatlandırması nedir?'],
    'denetim_tfrs:tms21': ['Kur etkileri (TMS 21)', 'TMS 21 kur farklarını nasıl ele alır?', 'Konsolidasyon nasıl yapılır?', 'Kur değerlemesini nasıl yaparsın?'],
    'maliyet_butce:maliyet_yontem': ['Maliyet muhasebesi', 'Maliyet yöntemleri nelerdir?', 'Başabaş noktası nasıl hesaplanır?', '7/A seçeneğinde üretim maliyeti nasıl yansıtılır?'],
    'maliyet_butce:basabas': ['Başabaş analizi', 'Başabaş noktası nasıl hesaplanır?', 'Sabit maliyet ile değişken maliyet farkı nedir?', 'Bütçe nasıl hazırlanır?'],
    'maliyet_butce:butce': ['Bütçe', 'Bütçe nasıl hazırlanır?', 'Nakit akış tahmini nasıl yaparsın?', 'Başabaş noktası nasıl hesaplanır?'],
    'maliyet_butce:nakit_tahmin': ['Nakit akış yönetimi', 'Nakit akış tahmini nasıl yaparsın?', 'Nakit dönüşüm süresi nedir?', 'Tedarikçi ödeme listesini nasıl hazırlarsın?']
  };

  const fold = (t) => String(t || '').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // Seçim çıktısındaki spec ("blok:parts:a,b" | "blok:note:x" | "blok") → konu anahtarları
  function specKeys(spec) {
    const m = String(spec || '').split(':');
    if (m.length === 3) return m[2].split(',').map((x) => `${m[0]}:${x}`).filter((k) => TOPICS[k]);
    if (TOPICS[m[0]]) return [m[0]];
    return Object.keys(TOPICS).filter((k) => k.startsWith(m[0] + ':')).slice(0, 2);
  }

  const topic = (key) => (TOPICS[key] ? { key, label: TOPICS[key][0], ask: TOPICS[key][1], next: TOPICS[key].slice(2) } : null);

  // İki takip sorusu: bloklar sırayla gezilir; sorulan ve daha önce sorulmuş sorular atlanır
  function localFollowUps(specs, question = '', askedList = [], max = 2) {
    const asked = new Set([question, ...(askedList || [])].map(fold));
    const lists = [];
    (specs || []).forEach((s) => specKeys(s).forEach((k) => lists.push(TOPICS[k].slice(2))));
    const out = [];
    for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++) {
      for (const l of lists) {
        const q = l[i];
        if (!q || asked.has(fold(q)) || out.length >= max) continue;
        asked.add(fold(q));
        out.push(q);
      }
    }
    return out;
  }

  // Bloksuz veya İngilizce sorular için kısa istem (arka planda, cevap bittikten sonra)
  function buildPrompt(question, answer, isEn, langShort = '') {
    const q = String(question || '').slice(0, 300);
    const a = String(answer || '').slice(0, 700);
    return isEn
      ? `Interview question: ${q}\nCandidate's answer: ${a}\nTask: write the 2 most likely follow-up questions the interviewer would ask next. One per line, each at most 14 words, ending with "?". No numbering, no comments.${langShort}`
      : `Mülakat sorusu: ${q}\nAdayın cevabı: ${a}\nGörev: görüşmecinin bundan sonra sorması en olası 2 takip sorusunu yaz. Her satıra bir soru, en çok 14 kelime, "?" ile bitsin. Numara ve açıklama yazma.${langShort}`;
  }

  function parseFollowUps(text, question = '', max = 2) {
    const seen = new Set([fold(question)]);
    const out = [];
    String(text || '').split(/\r?\n|(?<=\?)\s+/).forEach((line) => {
      const t = line.replace(/^[\s\-*•"“]*(?:\d+[.)]\s*)?/, '').replace(/["”*]+/g, '').trim();
      if (out.length >= max || !t.endsWith('?') || t.length < 8 || t.length > 140 || seen.has(fold(t))) return;
      seen.add(fold(t));
      out.push(t);
    });
    return out;
  }

  return { TOPICS, topic, specKeys, localFollowUps, buildPrompt, parseFollowUps, fold };
}));
