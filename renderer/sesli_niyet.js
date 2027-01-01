'use strict';
/* ============================================================
 * Copilot PRO — Sesli komut niyet katmanı (saf mantık: DOM, ağ, depo ve model yok)
 *  1) BILGI     kayıt defterindeki her komutun standart alanları: hedef, eylem, risk, eş söyleyişler, karışmaması gereken sözler, öncelik
 *  2) motor()   kesin kalıba uymayan doğal Türkçe sözü puanlar: hedef 40 + eylem 30 + eşanlamlı 20 + bağlam 10
 *               85 ve üstü güvenli komut çalışır · 60–84 en yakın 2–3 seçenek sorulur · 60 altı açıklama istenir
 *  3) secimCoz  seçim kartındaki "birinci", "mikrofon", "iptal" yanıtları
 * Silen, kapatan ve gizliliği açan komutlar puanla hiçbir zaman çalışmaz; tam söylenmeleri gerekir.
 * İş, sözcük × kalıp sayısıyla sınırlıdır: geri izleme ve sözden üretilen düzenli ifade yoktur.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SESLI_NIYET = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const PUAN = { hedef: 40, eylem: 30, esanlam: 20, baglam: 10 };
  const ESIK = { calistir: 85, sor: 60, fark: 8 };
  // guvenli: benzerlikle de çalışabilir · dikkat: ekran görüntüsü, ücretli ya da uzun iş, kayıt değiştiren iş; benzerlikte yalnız seçenek olarak sunulur
  // yikici: siler, uygulamayı kapatır ya da gizliliği açar; yalnız tam söylenince çalışır, tek mikrofonda ayrıca kod ya da dokunuş ister
  const RISK = { guvenli: 'guvenli', dikkat: 'dikkat', yikici: 'yikici' };
  const G = 'guvenli'; const D = 'dikkat'; const Y = 'yikici'; const AC = { ac: true }; const KAP = { ac: false };

  /* id: [hedef, eylem, risk, [eş söyleyişler], [bu komut SAYILMAYACAK sözler], öncelik = 50]
   * Eş söyleyiş kalıplara ek kesin karşılıktır; parametreli komutta [söz, parametre] yazılır. Büyük harfle başlayan, o seçeneğin ekranda okunan adıdır */
  const BILGI = {
    'dinle.ac': ['dinleme', 'baslat', G, ['mülakatı başlat', 'dinlemeye geç', 'dinlemeyi yeniden başlat', 'görüşmeyi dinle'], ['sadece beni dinle', 'dinlemeyi durdur']],
    'dinle.dur': ['dinleme', 'durdur', G, ['dinlemeyi sonlandır', 'dinlemeyi bitir', 'dinlemeye ara verelim'], ['cevabı durdur', 'dinlemeyi aç']],
    'ses.mikrofon': ['mikrofon', 'ac-kapat', G, [['mikrofonum açılsın', AC], ['mikrofonum kapansın', KAP], ['mikrofonu devreden çıkar', KAP]], ['mikrofona geç', 'yalnız mikrofon kullan']],
    'ses.sistem': ['sistem sesi', 'ac-kapat', G, [['karşı tarafın sesini aç', AC], ['görüşmecinin sesini aç', AC], ['sistem sesi kapansın', KAP]], ['sisteme geç', 'bilgisayar sesini dinle']],
    'ses.kaynak': ['ses kaynagi', 'sec', G, [['yalnız benim sesimi al', { kaynak: 'mic' }], ['sadece mikrofon', { kaynak: 'mic' }], ['yalnız karşı tarafı duy', { kaynak: 'system' }], ['sadece sistem sesi', { kaynak: 'system' }], ['iki tarafı da dinle', { kaynak: 'both' }], ['hem beni hem karşı tarafı dinle', { kaynak: 'both' }], ['hem mikrofonu hem sistemi dinle', { kaynak: 'both' }]], ['mikrofonu aç', 'sistem sesini kapat']],
    'ses.yenile': ['ses baglantisi', 'yenile', G, ['ses gitti', 'ses kesildi', 'ses gelmiyor', 'ses koptu', 'bağlantı koptu', 'karşı tarafı duymuyor', 'yeniden bağlan'], ['cevabı yenile', 'uygulamayı yenile']],
    'ekran.tara': ['ekran', 'tara', D, ['ekrandaki soruya bak', 'ekranı incele', 'ekrandaki testi çöz'], ['ekranı temizle', 'ekranı kapat']],
    'ekran.kirp': ['ekran alani', 'kirp', D, ['ekranın bir kısmını seç', 'ekrandan parça al'], ['ekranı tara']],
    'cevap.ver': ['soru', 'cevapla', G, ['cevabı şimdi ver', 'hemen cevapla', 'soruya cevap ver'], ['cevabı durdur', 'soruyu sesli oku']],
    'cevap.durdur': ['cevap', 'durdur', G, ['cevabı kesin', 'yazmayı bırak', 'üretimi iptal et'], ['dinlemeyi durdur', 'cevabı dondur']],
    'cevap.yenile': ['cevap', 'yeniden uret', G, ['cevabı bir daha üret', 'başka türlü cevapla'], ['sesi yenile', 'cevabı geri al']],
    'cevap.kisalt': ['cevap', 'kisalt', G, ['kısa kes', 'özetle geç', 'cevap çok uzun'], ['görüşmeyi özetle', 'daha detaylı anlat']],
    'cevap.detay': ['cevap', 'ayrintilandir', G, ['cevabı aç biraz', 'daha teknik olsun', 'cevap çok kısa'], ['daha kısa anlat']],
    'cevap.ornek': ['cevap', 'orneklendir', G, ['örnekle anlat', 'rakamla anlat', 'bir örnek ekle'], ['daha kısa anlat']],
    'cevap.cevir': ['cevap', 'cevir', G, [['cevabın ingilizcesini ver', { hedef: 'en' }], ['cevabın türkçesini ver', { hedef: 'tr' }]], ['ingilizceye geç', 'dili değiştir']],
    'cevap.geri': ['cevap', 'geri al', G, ['cevabı eski haline getir', 'değişikliği geri al'], ['önceki notları getir', 'önceki soru']],
    'cevap.dondur': ['cevap', 'dondur-coz', G, [['kartı sabitle', AC], ['kartı serbest bırak', KAP]], ['cevabı durdur']],
    'cevap.duzenle': ['cevap', 'duzenle', G, ['cevabı elle düzelteceğim', 'kartı düzenle'], ['düzenlemeyi kaydet']],
    duzenleme: ['duzenleme', 'kaydet-iptal', G, [['düzenlemem bitti kaydet', { d: 'Kaydet' }], ['düzenlemeyi bırak', { d: 'İptal' }]], ['cevabı düzenle', 'ayarları kaydet']],
    'duzeltme.sil': ['kayitli duzeltme', 'sil', Y, ['son düzeltmenin kaydını sil'], ['kayıtlı düzeltmeyi silme', 'kayıtlı düzeltmeleri göster', 'son kartı sil']],
    'takip.sor': ['takip sorusu', 'cevapla', G, [['ilk takip sorusuna cevap ver', { sira: 1 }], ['ikinci takip sorusuna cevap ver', { sira: 2 }]], ['takip sorularını göster', 'sonraki soru']],
    'cevap.sil': ['son kart', 'sil', Y, ['son cevabı kaldır', 'en son kartı sil'], ['son kartı silme', 'sohbeti temizle', 'kayıtlı düzeltmeyi sil']],
    dil: ['konusma dili', 'sec', G, [['Dili otomatik yap', { dil: 'multi' }], ['görüşme ingilizce', { dil: 'en' }], ['görüşme türkçe', { dil: 'tr' }], ['iki dilli dinle', { dil: 'trauto' }]], ['cevabı ingilizceye çevir', 'vakayı ingilizce sor']],
    mod: ['cevap modu', 'sec', G, [['star yapısına geç', { mod: 'star' }], ['doğal konuş', { mod: 'personal' }]], ['kamera moduna geç', 'gizli moda geç']],
    oto: ['otomatik cevap', 'ac-kapat', G, [['kendiliğinden cevapla', AC], ['kendiliğinden cevaplama', KAP]], ['modu otomatik yap', 'cevabı durdur']],
    'soru.uret': ['gorusmeciye sorular', 'hazirla', G, ['ne sorabilirim', 'görüşmeciye ne sorayım', 'soracak soru bul'], ['sonraki soru', 'takip sorularını göster']],
    ozet: ['gorusme', 'ozetle', G, ['mülakatın özetini çıkar', 'görüşme nasıl geçti'], ['daha kısa anlat', 'görüşmeyi kaydet']],
    tur2: ['ikinci tur raporu', 'hazirla', G, ['ikinci tura hazırla', 'ikinci tur için hazırlan'], ['görüşmeyi özetle']],
    'sohbet.temizle': ['sohbet gecmisi', 'temizle', Y, ['cevap geçmişini sıfırla', 'ekrandaki cevapları sil'], ['sohbeti temizleme', 'formu temizle', 'son kartı sil']],
    kamera: ['kamera modu', 'ac-kapat', G, [['kameraya bakacağım', AC], ['kamera modundan ayrıl', KAP]], ['göz temasını aç']],
    goz: ['goz temasi seridi', 'ac-kapat', G, [['göz teması şeridine geç', AC], ['küçük şeride geç', AC], ['şeritten normal ekrana dön', KAP]], ['göz temasını kapatma', 'kamera modunu aç']],
    gizli: ['ekran paylasimi korumasi', 'ac-kapat', Y, [['ekran paylaşımında görünme', AC], ['paylaşımda gizlen', AC], ['ekran paylaşımında görün', KAP]], ['gizli modu kapatma', 'pencereyi gizle']],
    pencere: ['uygulama penceresi', 'gizle-goster', G, [['ekrandan kaybol', KAP], ['tekrar görün', AC]], ['gizli modu aç', 'uygulamayı kapat', 'pencereyi kapat']],
    tiklama: ['tiklama gecisi', 'ac-kapat', G, [['tıklamalar alttakine geçsin', AC], ['tıklamalar sende kalsın', KAP]], ['pencereyi gizle']],
    'hiz.sec': ['hiz', 'sec', G, [['yavaş moda geç', { hiz: 'slow' }], ['normal hızda devam et', { hiz: 'normal' }], ['en hızlı olsun', { hiz: 'fast' }]], ['biraz yavaşlat']],
    'hiz.goreli': ['hiz', 'artir-azalt', G, [['acele etme', { yon: -1 }], ['biraz daha seri ol', { yon: 1 }]], ['hızı yavaşa al', 'hızı yavaşlatma']],
    prompter: ['prompter', 'ac-kapat', G, [['okuma görünümünü aç', AC], ['okuma görünümünü kapat', KAP]], ['prompterı aşağı kaydır']],
    kaydir: ['cevap', 'kaydir', G, [['biraz aşağı in', { yon: 1 }], ['biraz yukarı çık', { yon: -1 }]], ['başa sar', 'pencereyi sağa al']],
    'kaydir.uc': ['cevap', 'basa-sona git', G, [['en baştan göster', { yon: -1 }], ['en sonuna in', { yon: 1 }]], ['aşağı kaydır']],
    'opaklik.ayarla': ['opaklik', 'ayarla', G, [['Opaklığı tam yap', { yuzde: 100 }], ['Opaklığı yarıya indir', { yuzde: 50 }], ['pencereyi tamamen opak yap', { yuzde: 100 }], ['pencere yarı saydam olsun', { yuzde: 50 }]], ['opaklığı artır', 'yazı boyutunu 15 yap']],
    'opaklik.goreli': ['opaklik', 'artir-azalt', G, [['arkası daha çok görünsün', { yon: -1 }], ['arkası daha az görünsün', { yon: 1 }]], ['opaklığı yüzde 70 yap', 'yazıyı büyüt']],
    'yazi.goreli': ['yazi boyutu', 'buyut-kucult', G, [['yazılar daha büyük olsun', { yon: 1 }], ['yazılar daha küçük olsun', { yon: -1 }], ['yazıyı okuyamıyorum', { yon: 1 }]], ['yazıyı küçültme', 'opaklığı artır']],
    'yazi.ayarla': ['yazi boyutu', 'ayarla', G, [['yazı eski boyutuna dönsün', { sayi: 13 }]], ['yazıyı büyüt', 'gecikme ölçümlerini sıfırla']],
    palet: ['komut paleti', 'ac-kapat', G, [['komut aramayı başlat', AC], ['komut paletinden çık', KAP]], ['komut listesini aç', 'sesli komutları göster', 'asistana sor']],
    'panel.canli': ['canli mulakat ekrani', 'don', G, ['ana ekrana geç', 'mülakat ekranını göster'], ['uygulamayı kapat', 'dinlemeyi aç'], 60], // "panelleri kapat": tek paneli kapatan "kapat"tan önce gelir
    'panel.studyo': ['studyo', 'ac-kapat', G, [['ekran ve finans stüdyosuna geç', AC], ['stüdyodan ayrıl', KAP]], ['finans şablonlarını aç']],
    'panel.beyan': ['beyanname paneli', 'ac-kapat', G, [['beyannamelere geç', AC], ['beyannamelerden çık', KAP]], ['kdv beyannamesini aç', 'beyanname formunu temizle']],
    'panel.masraf': ['masraf paneli', 'ac-kapat', G, [['personel masrafını göster', AC], ['masraf bölümünden çık', KAP]], ['masraf fişi yükle', 'masraf panosunu göster', 'masraf modunu kapatma']],
    'masraf.yukle': ['masraf fisi', 'yukle', G, ['fiş yükle', 'harcama belgesi ekle', 'masraf fotoğrafı çek'], ['masraf fişi modunu aç', 'fatura görseli yükle', 'yedekten geri yükle']],
    'masraf.sekme': ['masraf bolumu', 'ac', G, [['iş avansı dosyası aç', { masrafyer: 'seyahat' }], ['harcama panosuna geç', { masrafyer: 'pano' }], ['şirket gider politikasını aç', { masrafyer: 'politika' }]], ['masraf fişi yükle', 'gecikme panelini aç', 'şirketi seç']],
    'panel.mevzuat': ['mevzuat paneli', 'ac-kapat', G, [['resmî gazete duyurularını göster', AC], ['mevzuat bölümünden çık', KAP]], ['mevzuatı kontrol et', 'mevzuat geçerlilik tarihlerini aç']],
    modul: ['alt sekme', 'ac', G, [['maaş hesaplayıcısına geç', { modul: 'hesaplayici' }], ['iş başvurularımı göster', { modul: 'basvuru' }], ['tekliflerimi karşılaştır', { modul: 'teklif' }], ['mükelleflerimi göster', { modul: 'mukellef' }], ['nakit akışı projeksiyonuna geç', { modul: 'nakit' }], ['yaklaşan tarihleri göster', { modul: 'ajanda' }], ['terim kartlarıma geç', { modul: 'kart' }], ['alacak yaşlandırmasını göster', { modul: 'yaslandirma' }], ['mizan karşılaştırmasına geç', { modul: 'mizanfark' }], ['mizandan bilanço çıkar', { modul: 'malitablo' }]], ['hesapla', 'mevzuatı aç']],
    brifing: ['gunluk brifing', 'goster', G, ['bugünkü işlerimi göster', 'günlük brifingi getir'], ['görüşme özeti hazırla', 'haftalık mevzuat özetini hazırla', 'bugün']],
    sorgu: ['kayit sorgusu', 'sor', G, [], ['birinci takip sorusunu sor', 'soru üret', 'asistanı aç']],
    hesap: ['hizli hesap', 'hesapla', G, [['65 bin brütün netini hesapla', { metin: '65 bin brütün netini hesapla' }]], ['fişi yeniden hesapla', 'hesaplayıcıyı aç']],
    'mevzuat.kritik': ['kritik mevzuat', 'tara', G, ['kritik vergi duyurularına bak'], ['mevzuatı aç', 'mevzuatı kontrol et']],
    'mevzuat.haftalik': ['haftalik mevzuat ozeti', 'hazirla', G, ['bu haftanın mevzuat özetini çıkar'], ['görüşme özeti hazırla', 'mevzuatı aç']],
    'panel.prova': ['prova', 'ac-kapat', G, [['mülakat provası yapalım', AC], ['provayı bitir', KAP]], ['provaya ekle', 'provayı açma']],
    'panel.notlar': ['notlar', 'ac-kapat', G, [['notlarıma bak', AC], ['not panelini kapat', KAP]], ['not al yarın ara', 'önceki notları getir']],
    'panel.ayarlar': ['ayarlar', 'ac-kapat', G, [['ayar menüsünü aç', AC], ['ayar menüsünü kapat', KAP]], ['ayarları kaydet', 'ayarları açma']],
    'panel.gecikme': ['gecikme paneli', 'ac-kapat', G, [['gecikme ne kadar', AC], ['gecikme penceresini kapat', KAP]], ['gecikme ölçümlerini sıfırla']],
    bolum: ['arac bolumu', 'ac-kapat', G, [['ertelenmiş vergiye bak', { bolum: 'vuk', ac: true }], ['kapanış yardımcısına geç', { bolum: 'kapanis', ac: true }], ['kdv iki mutabakatına bak', { bolum: 'kdv2', ac: true }]], ['kdv beyannamesini aç', 'kapanış kalemi ekle']],
    dosya: ['dosya', 'yukle', G, [['bilgisayardan xml seç', { dosya: 'xml' }], ['mizan dosyasını getir', { dosya: 'mizan' }], ['yedeği geri getir', { dosya: 'yedek' }], ['açık fatura listesini seç', { dosya: 'ekstre' }], ['geçen dönemin mizanını seç', { dosya: 'oncekimizan' }]], ['yedek al', 'xml belgesini çıkar']],
    'fatura.isle': ['fatura', 'isle', D, ['fatura kaydını çıkar', 'faturadan fiş oluştur'], ['fatura görseli yükle', 'fişi hesapla']],
    'fis.hesapla': ['fis', 'hesapla', G, ['fişi tekrar hesapla', 'fişi yeniden topla'], ['şablonu hesapla', 'fişi kopyala']],
    'kur.onay': ['vergi kuru', 'onayla', D, ['belgedeki kuru kabul et', 'bu kurla hesapla'], ['onayla', 'öneriyi yaz']],
    'xml.belge': ['xml belgesi', 'ac-cikar', G, [['Listedeki belgeyi aç', { d: 'ac' }], ['Belgeyi listeden çıkar', { d: 'cikar' }], ['listeden birinci belgeyi göster', { d: 'ac', sira: 1 }], ['listeden ikinci belgeyi göster', { d: 'ac', sira: 2 }]], ['xml yükle', 'mükerrer listesini temizle']],
    'gorsel.kaldir': ['yuklenen gorsel', 'kaldir', D, ['görseli çıkart', 'yüklediğim resmi kaldır'], ['görseli çöz', 'fatura görseli yükle']],
    python: ['hesap', 'dogrula', D, ['hesabı pythonla kontrol et', 'sonucu bağımsız doğrula'], ['fişi hesapla', 'öneriyi yaz']],
    'fis.doldur': ['fis', 'ekrana doldur', D, [], ['fişi kopyala', 'fişi hesapla']],
    'fatura.yon': ['fatura yonu', 'sec', G, [['faturalar alış', { yon: 'alis' }], ['faturalar satış', { yon: 'satis' }]], ['kayıt türünü demirbaş yap']],
    'beyan.donem': ['beyanname donemi', 'sec', G, [['yılı iki bin yirmi yedi yap', { yil: 2027 }], ['aralık ayına geç', { ay: 12 }]], ['planı 5 gün yap', 'farkın kapanacağı yılı 2028 yap']],
    'beyan.secim': ['mukellef turu', 'sec', G, [['şahıs işletmesi olarak hesapla', { mukellef: 'sahis' }], ['kurum olarak hesapla', { mukellef: 'kurum' }]], ['kayıt türünü demirbaş yap']],
    'kv.oran': ['kurumlar vergisi orani', 'sec', G, [['kurumlar vergisi yüzde yirmi beş olsun', { yuzde: 25 }], ['üretim oranını uygula', { kvtur: 'uretim' }]], ['opaklığı yüzde 70 yap']],
    'kv.haric': ['kapsam disi uretim', 'yanitla', G, [['kapsam dışı üretim yapmıyoruz', KAP], ['kapsam dışı üretim yapıyoruz', AC]], ['son gün hariç']],
    'beyan.oneri': ['beyanname onerisi', 'yaz', D, ['önerilen tutarı yaz', 'öneriyi forma yaz'], ['önerilen modeli yaz', 'fişi ekrana yaz']],
    'beyan.katalog': ['beyanname', 'ekle-cikar', G, [['kdv beyannamesi hazırla', { beyan: 'kdv1', ac: true }], ['muhtasar hazırla', { beyan: 'muhsgk', ac: true }]], ['beyannameyi aç', 'kdv iki mutabakatını aç']],
    'beyan.bolum': ['beyanname bolumu', 'ac-kapat', G, [['kdv beyannamesini nasıl dolduracağım', { beyan: 'kdv1', beyanbolum: 'rehber', ac: true }], ['muhtasarda eksik olanları göster', { beyan: 'muhsgk', beyanbolum: 'eksik', ac: true }]], ['kdv beyannamesini aç']],
    'beyan.sifir': ['bos tutarlar', 'sifir yaz', D, ['boş kalan tutarları sıfırla', 'boş alanlara sıfır koy'], ['formu temizle', 'yazı boyutunu sıfırla']],
    'form.sec': ['donem sonu formu', 'sec', G, [['Yöntemi gün esası yap', { b: 'kapanis', e: 'Yöntem', d: 'gun' }], ['Kâr beklentisi yok', { b: 'vuk', e: 'Gelecekte yeterli', d: 'hayir' }], ['Yasal mahsup hakkı var', { b: 'vuk', e: 'Yasal mahsup', d: 'evet' }], ['Yasal mahsup hakkı yok', { b: 'vuk', e: 'Yasal mahsup', d: 'hayir' }], ['ay esasına göre hesapla', { b: 'kapanis', e: 'Yöntem', d: 'ay' }], ['gün esasına göre hesapla', { b: 'kapanis', e: 'Yöntem', d: 'gun' }]], ['kapanış kalemi ekle']],
    'kalem.cikar': ['donem sonu kalemi', 'cikar', D, [['VUK TFRS kalemini çıkar', { b: 'vuk' }], ['Kalemi çıkar', { b: '' }], ['kapanıştaki kalemi sil', { b: 'kapanis' }]], ['kapanış kalemi ekle', 'son kartı sil']],
    'kapanis.songun': ['son gun', 'dahil-haric', G, [['Son günü otomatik yap', { d: '' }], ['son günü de say', { d: 'evet' }], ['son günü sayma', { d: 'hayir' }]], ['ters kaydı kapat']],
    'kapanis.ters': ['ters kayit', 'uret-uretme', G, [['ertesi ay ters kayıt yap', { d: 'evet' }], ['ters kayıt istemem', { d: 'hayir' }]], ['son gün hariç', 'cevabı geri al']],
    'kalem.ekle': ['donem sonu kalemi', 'ekle', G, [['yeni kapanış kalemi', { b: 'kapanis' }], ['kıdem karşılığı ekle', { b: 'vuk', vuktur: 'kidem' }]], ['kapanış kalemini çıkar', 'provaya ekle']],
    'beyan.temizle': ['beyanname formu', 'temizle', Y, ['beyannameyi baştan başlat', 'girdiğim tutarları temizle'], ['formu temizleme', 'sohbeti temizle', 'mükerrer listesini temizle']],
    'xml.temizle': ['belge listesi', 'temizle', Y, ['yüklenen xmlleri temizle', 'xml belgelerini temizle'], ['belge listesini temizleme', 'xml yükle', 'formu temizle']],
    'studyo.coz': ['studyo', 'coz-hesapla', D, [['yüklediğim görseli çöz', { d: 'studyoCoz' }], ['bu şablona göre hesapla', { d: 'studyoHesapla' }]], ['ekranı tara', 'fişi hesapla']],
    'prova.ekle': ['prova', 'ekle', G, ['bundan prova sorusu yap', 'provaya soru yap'], ['provayı aç']],
    'prova.sonraki': ['prova sorusu', 'sonraki', G, ['bir soru daha sor', 'başka soruya geç'], ['önceki soru', 'soruyu sesli oku']],
    'prova.oku': ['prova sorusu', 'sesli oku', G, ['soruyu bana oku', 'soruyu seslendir'], ['ekranı oku', 'sonraki soru']],
    'prova.puanla': ['prova cevabi', 'puanla', G, ['cevabıma puan ver', 'cevabımı değerlendir'], ['cevabı göster']],
    'prova.referans': ['referans cevap', 'goster-gizle', G, [['doğru cevap neydi', AC], ['doğru cevabı gizle', KAP]], ['cevabı düzenle', 'kayıtlı düzeltmeleri göster']],
    'kart.goster': ['kartin arka yuzu', 'goster', G, ['kartın arkasına bak', 'terimin ingilizcesini göster'], ['referansı göster', 'terim kartlarını aç', 'cevabı göster']],
    'kart.puan': ['kart degerlendirme', 'degerlendir', G, [['bunu biliyordum', { d: 'bildim' }], ['bunu bilemedim', { d: 'bilemedim' }], ['tam emin değilim', { d: 'zor' }]], ['cevabımı puanla', 'bunu bilmiyorum nasıl yapılır']],
    'kart.deste': ['kart destesi', 'sec', G, [['zayıf konularımı kartlarla çalış', { deste: 'zayif' }], ['bana sorulan soruların kartlarını getir', { deste: 'soru' }]], ['zayıftan sor', 'terim kartlarını aç', 'kendi kartımı sil', 'sonraki soru']],
    'kart.form': ['kendi karti', 'duzenle', G, [['kendi kartımı yaz', { d: 'ekle' }], ['yazdığım kartı düzelt', { d: 'duzenle' }], ['yazdığım kartı sakla', { d: 'kaydet' }]], ['son kartı sil', 'cevabı düzenle', 'terim kartlarını aç', 'ayarları kaydet']],
    'kart.sil': ['kendi karti', 'sil', Y, ['yazdığım kartı sil'], ['son kartı sil', 'kendi kartımı silme', 'vakayı sil']],
    'kart.sifirla': ['kart ilerlemesi', 'sifirla', Y, ['kartlara baştan başla'], ['kart ilerlemesini sıfırlama', 'yazıyı sıfırla', 'sohbeti temizle']],
    'kart.oku': ['kart', 'sesli oku', G, ['terimi sesli söyle'], ['soruyu sesli oku', 'cevabı oku']],
    'prova.plan': ['calisma plani', 'ac-kapat', G, [['İlan planını kapat', KAP], ['çalışma planı hazırla', AC], ['planı kapat', KAP]], ['provayı aç']],
    'prova.madde': ['plan konusu', 'sor-hazir', G, [['plandaki ilk konudan soru sor', { d: 'sor', sira: 1 }], ['plandaki ilk konuya hazırım', { d: 'hazir', sira: 1 }]], ['sonraki soru', 'ilan planını aç']],
    vaka: ['prova vakasi', 'degistir', D, [['Vakayı Türkçe sor', { d: 'tr' }], ['vakayı daha gerçekçi yaz', { d: 'zengin' }], ['vakayı kaldır', { d: 'sil' }]], ['provaya ekle']],
    indir: ['dosya', 'indir', G, [['Tümünü Excel olarak indir', { d: 'toplu' }], ['VUK TFRS farkını indir', { d: 'xlsx', b: 'vuk' }], ['KDV iki mutabakatını indir', { d: 'xlsx', b: 'kdv2' }], ['excel olarak ver', { d: 'xlsx' }], ['pdf olarak ver', { d: 'pdf' }], ['takvim dosyası olarak ver', { d: 'ics' }]], ['excel yükle', 'yedek al']],
    'kopyala.cevap': ['son cevap', 'kopyala', G, ['cevabı panoya al', 'cevabı panoya at', 'son cevabı panoya at'], ['yevmiye fişini kopyala', 'mesajı kopyala']],
    'kopyala.fis': ['yevmiye fisi', 'kopyala', G, ['fişi panoya al', 'fişi panoya at'], ['son cevabı kopyala', 'fişi hesapla']],
    'kopyala.ozet': ['alt sekme ozeti', 'kopyala', G, [['ajandayı panoya al', { d: 'ajanda' }], ['yaşlandırmayı panoya kopyala', { d: 'yaslandirma' }], ['mizan farkını panoya al', { d: 'mizanfark' }], ['mali tabloyu panoya al', { d: 'malitablo' }], ['ödeme hatırlatmasını panoya al', { d: 'hatirlatma', ton: '' }]], ['son cevabı kopyala', 'yevmiye fişini kopyala', 'mesajı kopyala', 'ajandayı aç', 'hatırlatmaları göster']],
    'alt.kapat': ['yuklu dosya', 'kapat', D, [['yüklediğim dosyayı kapat', { d: '' }], ['ekstreyi kapat', { d: '' }], ['geçen dönemin mizanını çıkar', { d: 'onceki' }]], ['paneli kapat', 'mizan yükle', 'uygulamayı kapat', 'dosyayı kapatma']],
    'mali.sinifla': ['ters bakiye sunumu', 'sec', G, [['ters bakiyeli hesapları karşı hesaba taşı', { ac: true }], ['sınıflandırmayı iptal et', { ac: false }]], ['mali tabloları aç', 'mizan sağlığını aç', 'ters kaydı aç']],
    'nakit.aktar': ['yaslandirma', 'aktar', D, ['vadesi gelmeyenleri nakit planına aktar'], ['nakit akışını göster', 'nakit planını indir', 'excel indir']],
    rapor: ['gorusme raporu', 'hazirla', G, [['görüşmeciye teşekkür mesajı yaz', { d: 'Teşekkür E-postası' }], ['teşekkür maili at', { d: 'Teşekkür E-postası' }], ['takip mesajını kopyala', { d: 'Mesajı Kopyala' }]], ['görüşmeyi kaydet', 'görüşmeyi özetle']],
    'gorusme.kaydet': ['gorusme', 'kaydet', G, ['görüşmeyi masaüstüne kaydet', 'görüşme dökümünü al'], ['görüşmeyi özetle', 'şirketi kaydet']],
    'sirket.genel': ['sirket secimi', 'kaldir', D, ['şirketsiz devam et', 'genel profile dön'], ['kaya tekstil şirketini sil', 'şirketi kaydet']],
    'model.guncel': ['gemini modeli', 'guncelle', D, [['Önerilen modeli yaz', { d: 'oneri' }], ['en yeni modele geç', { d: 'guncel' }], ['bir önceki modele dön', { d: 'onceki' }]], ['güncellemeyi kur', 'modeli neon yap']],
    model: ['gemini modeli', 'sec', G, [['neon ile devam et', { model: 'neon' }], ['heliuma dön', { model: 'helium' }]], ['cevap modunu değiştir', 'güncel modele geç']],
    ayar: ['ayar anahtari', 'ac-kapat', G, [['ön cevap hazırlansın', { ayar: 'spec', ac: true }], ['ön cevap hazırlanmasın', { ayar: 'spec', ac: false }]], ['otomatik cevabı aç', 'ayarları aç']],
    'uyandirma.hassasiyet': ['uyandirma hassasiyeti', 'sec', G, [['Uyandırma hassasiyetini artır', { yon: 1 }], ['Uyandırma hassasiyetini azalt', { yon: -1 }], ['beni daha kolay duy', { yon: 1 }], ['kendi kendine açılma', { yon: -1 }]], ['sesli uyandırmayı kapat']],
    'ayar.kaydet': ['ayarlar', 'kaydet', G, ['ayar değişikliklerini kaydet', 'ayarlar kalsın'], ['değişiklikleri kaydet', 'ayarları kapat']],
    duzeltmeler: ['kayitli duzeltmeler', 'goster-gizle', G, [['Kayıtlı düzeltmeleri gizle', KAP], ['düzelttiğim cevapları göster', AC], ['düzelttiğim cevapları gizle', KAP]], ['kayıtlı düzeltmeyi sil', 'cevabı göster']],
    'api.test': ['baglanti', 'test et', G, ['anahtarları test et', 'gemini bağlantısını test et'], ['bağlantıyı yenile']],
    mevzuat: ['mevzuat', 'kontrol et', D, ['mevzuat güncel mi', 'mevzuatta değişiklik var mı'], ['mevzuat geçerlilik tarihlerini aç', 'api testini başlat']],
    'yedek.al': ['yedek', 'al', G, ['verilerimi yedekle', 'yedek dosyası oluştur'], ['yedekten geri yükle']],
    'yedek.uygula': ['yedek', 'uygula', Y, ['seçtiğim yedeği içe aktarmaya başla'], ['yedek al', 'yedekten geri yükle', 'yedeği uygulama']],
    'star.taslak': ['star taslagi', 'olustur', D, ['cvden star hikayesi çıkar', 'star hikayelerimi yaz'], ['modu star yap', 'örnek ver']],
    'ilan.cek': ['is ilani', 'cek', D, ['ilan metnini getir', 'ilanı siteden al'], ['ilan planını aç', 'şirket bilgilerini çek']],
    'sirket.bilgi': ['sirket bilgisi', 'cek', D, ['şirketin sitesinden bilgi al', 'şirketi araştır'], ['kaya tekstil şirketini seç', 'ilanı çek']],
    'sektor.profil': ['sektor profili', 'yenile', D, ['sektör özetini yenile', 'sektör profilini güncelle'], ['sektörü yazılım yap', 'uygulamayı yenile']],
    guncelle: ['uygulama guncellemesi', 'kur', Y, ['yeni sürüme geç', 'indirilen sürümü kur'], ['güncel modele geç', 'güncellemeyi kurma']],
    'guncelleme.denetle': ['guncelleme', 'denetle', D, ['uygulama güncel mi', 'yeni sürüm çıktı mı'], ['güncellemeyi kur', 'mevzuatı kontrol et']],
    'gecikme.sifirla': ['gecikme olcumleri', 'sifirla', D, ['gecikme kayıtlarını temizle'], ['gecikme panelini aç', 'yazı boyutunu sıfırla']],
    'not.eski': ['onceki notlar', 'getir', G, ['eski notlarımı getir', 'geçen seferki notları getir'], ['notları aç', 'cevabı geri al']],
    rehber: ['ekran rehberi', 'ac-sec', G, ['ekran rehberine geç', 'rehber çubuğunu aç'], ['muhtasar doldurma rehberini aç', 'yardım']],
    kurtarma: ['kurtarma cumlesi', 'kapat', G, ['kurtarma cümlesini gizle', 'sarı cümleyi kapat'], ['kurtarma kalıplarını aç']],
    yardim: ['komut listesi', 'goster-gizle', G, [['Komut listesini kapat', KAP], ['sana ne diyebilirim', AC]], ['ekran rehberini aç']],
    'uygulama.yenile': ['uygulama', 'yenile', Y, ['programı yeniden başlat', 'uygulamayı baştan yükle'], ['uygulamayı yenileme', 'cevabı yenile', 'sesi yenile']],
    'uygulama.kapat': ['uygulama', 'kapat', Y, ['uygulamayı tümden kapat'], ['kapat', 'uygulamayı kapatma', 'pencereyi gizle', 'paneli kapat']],
    kaydet: ['degisiklikler', 'kaydet', G, ['yaptıklarımı kaydet', 'her şeyi diske yaz'], ['görüşmeyi kaydet', 'ayarları kaydet']],
    onayla: ['bekleyen islem', 'onayla', Y, [], ['evet', 'onaylama', 'vergi kurunu onayla']],
    vazgec: ['bekleyen islem', 'vazgec', G, ['boş ver', 'gerek kalmadı', 'yanlış söyledim'], ['geri al', 'dur']],
    durdur: ['suren is', 'durdur', G, ['bekle bir dakika', 'yaptığın işi durdur'], ['vazgeç', 'dinlemeyi durdur']],
    kapat: ['acik panel', 'kapat', G, ['açık olan paneli kapat', 'bu paneli kapat'], ['uygulamayı kapat', 'kapatma']],
    'sirket.sil': ['sirket', 'sil', Y, [], ['kaya tekstil şirketini silme', 'kaya tekstil şirketini seç', 'şirket seçimini kaldır']],
    'sirket.sec': ['sirket', 'sec', D, [], ['kaya tekstil şirketini sil', 'şirket seçimini kaldır']],
    'sirket.kaydet': ['sirket', 'kaydet', D, [], ['kaya tekstil şirketini kaydetme', 'görüşmeyi kaydet']],
    'not.al': ['not', 'al', G, [], ['notları aç', 'not alma']],
    'form.alan': ['acik form', 'sec', D, [], ['modu star yap', 'dönemi 2027 yap']],
    'secim.metin': ['secim kutusu', 'sec', D, [], ['mükellef türünü şahıs yap', 'planı 5 gün yap']],
    windows: ['bilgisayar', 'calistir', D, [], ['excel’i aç', 'ekran rehberini aç', 'windows’u kapat']]
  };

  /* ---------- Eşanlamlılar: kalıplarda geçmeyen ama aynı şeyi anlatan sözcükler ---------- */
  const ES_AD = {
    mik: ['mikrofon'], mikrafon: ['mikrofon'], hoparlor: ['sistem', 'ses'], kulaklik: ['sistem', 'ses'], mulakatci: ['gorusmeci', 'sistem'], gorusmeci: ['sistem'], karsi: ['sistem'], bilgisayar: ['sistem'],
    kanal: ['kaynak'], kaynak: ['kanal'], secenek: ['mod'], bicim: ['mod'], tarz: ['mod'], lisan: ['dil'], font: ['yazi'], harf: ['yazi'], punto: ['yazi'], metin: ['yazi'], karakter: ['yazi'],
    seffaflik: ['opaklik', 'saydamlik'], gorunurluk: ['opaklik'], sufle: ['prompter'], okuyucu: ['prompter'], bant: ['serit'], tempo: ['hiz'], sure: ['hiz'], temas: ['goz'], bakis: ['goz', 'temas'],
    firma: ['sirket'], kurulus: ['sirket'], yanit: ['cevap'], cevab: ['cevap'], kart: ['cevap'], cumle: ['cevap'], konusma: ['sohbet', 'dinleme'], gorusme: ['mulakat'], mulakat: ['gorusme'],
    menu: ['ayarlar', 'panel'], sayfa: ['panel'], ekran: ['panel'], pencere: ['panel'], bolum: ['panel'], defter: ['muavin'], bakiye: ['mizan'], evrak: ['belge'], makbuz: ['fatura'], tablo: ['excel'], resim: ['gorsel'], foto: ['gorsel'], kayit: ['fis', 'yevmiye'], fis: ['yevmiye'],
    versiyon: ['surum'], surum: ['guncelleme'], yedekleme: ['yedek'], kopya: ['yedek'], baglanti: ['ses'], koruma: ['gizli'], gizlilik: ['gizli'], egzersiz: ['prova'], pratik: ['prova'], alistirma: ['prova'], calisma: ['prova', 'ilan'], hatirlatma: ['not'], rapor: ['ozet']
  };
  // Aynı işi anlatan eylemler; grup içindeki her söz grubun ötekilerinin yerine geçebilir (tam eşleşmeden biraz düşük puanla)
  const ES_EYLEM = [
    'ac goster getir baslat calistir etkinlestir aktiflestir yak',
    'kapat kapa durdur sonlandir bitir kaldir sondur kes gizle birak',
    'artir arttir yukselt buyut cogalt irilestir genislet',
    'azalt dusur indir kis kucult ufalt daralt eksilt',
    'yap ayarla sec gecir degistir cevir gec don kullan',
    'yenile tazele onar duzelt duzenle tekrarla guncelle toparla',
    'sil temizle bosalt sifirla kaldir cikar',
    'kaydet sakla yaz koru yedekle',
    'yukle ekle sec aktar',
    'indir aktar cikar kaydet',
    'cevapla yanitla coz acikla anlat soyle',
    'uret olustur hazirla cikar yaz yap',
    'ozetle toparla kisalt',
    'oku seslendir soyle', 'kopyala cogalt al', 'dinle duy', 'gizle sakla kapat', 'kontrol dogrula denetle test incele'
  ].map((x) => new Set(x.split(' ')));

  // Nezaket ve dolgu: ne puan getirir ne götürür
  const NEZAKET = new Set('lutfen rica ederim zahmet bir bi tane sey su bu o hadi haydi hemen simdi artik bana benim icin ya yahu iste yani acaba galiba hele bakalim bakayim olur mu mi misin musun misiniz musunuz istiyorum istedim lazim gerek tamam peki canim ne olur soyle boyle biraz de da ile kendi kendin sen sana'.split(' '));
  // Bilgisayar işi gibi duran söz (program ya da site adı + aç / kapat / geç) uygulama komutuna benzetilmez: başına "Windows" istenir
  const PROGRAM = new Set('excel word chrome edge firefox outlook powerpoint spotify teams zoom whatsapp logo orka luca sap youtube google gmail linkedin twitter paint notepad internet tarayici sekme masaustu klasor muzik muzig sarki video hesap makine istem'.split(' '));
  const PROGRAM_EYLEM = new Set('ac kapat kapa gec don baslat calistir kucult buyut gir git durdur oynat cal yenile kis yukselt sustur ara'.split(' '));
  const CIFT = [[['ses'], ['kis', 'yukselt', 'alcalt', 'sustur', 'azalt', 'dusur']], [['pencere', 'ekran'], ['kucult', 'buyut', 'kapla', 'degistir']], [['tam'], ['yap', 'gec', 'cik', 'getir']]].map((x) => x.map((y) => new Set(y))); // ses düzeyi ve başka pencereler uygulamanın işi değildir
  // İşin kendisini anlatan nitelikler: "cevabı daha KISA bir hale getir", "YAVAŞ konuştur" (puanda eylem sayılır)
  const NITELIK = new Set('kisa detayli ayrintili uzun teknik yavas hizli saydam seffaf opak yeniden tekrar bastan'.split(' '));
  const HAFIF = new Set('hale halde haline sekilde sekle duruma getir up'.split(' ')); // "daha kısa bir HÂLE GETİR": işi değiştirmeyen sözcükler
  const SORU = new Set('nasil neden nicin nedir hangi kac kim nerede nereye ne zaman kimin'.split(' ')); // soru sözü komut puanını düşürür
  const EDILGEN = new Set(['istemiyorum', 'istemem', 'gerekmez', 'gerekmiyor', 'olmaz', 'olmasin', 'sakin', 'degil', 'don t', 'dont']);

  /* Sınırlı düzenleme uzaklığı: en'i aşarsa en + 1 */
  function uzaklik(a, b, en) {
    if (Math.abs(a.length - b.length) > en) return en + 1; if (a === b) return 0;
    let once = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const simdi = [i]; let enAz = i;
      for (let j = 1; j <= b.length; j++) { simdi[j] = Math.min(once[j] + 1, simdi[j - 1] + 1, once[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (simdi[j] < enAz) enAz = simdi[j]; }
      if (enAz > en) return en + 1; once = simdi;
    }
    return once[b.length];
  }
  const PAY = (n) => (n >= 9 ? 2 : n >= 5 ? 1 : 0); // bu uzunlukta kaç harf hatası hoş görülür

  // Kapalı listeli parametrelerin ekranda okunan adları (seçim kartı)
  const DEGER_ADI = {
    kaynak: { mic: 'Yalnız mikrofon', system: 'Yalnız sistem sesi', both: 'Çift kanal' }, hiz: { slow: 'Yavaş', normal: 'Normal', fast: 'Hızlı' }, dil: { tr: 'Türkçe', en: 'İngilizce', trauto: 'Türkçe + İngilizce' },
    mod: { auto: 'Otomatik mod', personal: 'Doğal mod', star: 'STAR modu', tech: 'Teknik mod' }, model: { helium: 'Helium', neon: 'Neon', flash3: 'Flash' }, has: { dusuk: 'Düşük hassasiyet', orta: 'Orta hassasiyet', yuksek: 'Yüksek hassasiyet' },
    hedef: { tr: 'Türkçeye çevir', en: 'İngilizceye çevir' }, yon: { alis: 'Alış', satis: 'Satış', '': 'Otomatik' }, mukellef: { kurum: 'Kurum', sahis: 'Şahıs' }, kapsam: { kumulatif: 'Kümülatif', donem: 'Tek dönem' }, kvtur: { genel: 'Genel oran', uretim: 'Üretim oranı', finans: 'Finans kurumu oranı' },
    rprofil: { '': 'Otomatik profil', muhasebe: 'Muhasebe profili', excel: 'Excel profili' }, dosya: { xml: 'e-Fatura XML', fatura: 'Fatura görseli', mizan: 'Mizan / muavin', denetim: 'Denetlenecek dosya', yedek: 'Yedek dosyası' }, masrafyer: { seyahat: 'Seyahat ve avans', pano: 'Masraf panosu', politika: 'Gider politikası' }, bolum: { kdv2: 'KDV-2 mutabakatı', kapanis: 'Dönem sonu kapanış', vuk: 'VUK–TFRS farkı' }
  };

  /* ============================================================
   * defter: { DERLI, EYLEM, AD_EKI, EYLEM_EKI, BOS, yuru, yerler, ornekAdi(id, p) }  (renderer/sesli_komut.js verir)
   * dil: 'tr' | 'en' — yalnız o dilin kalıpları puanlanır
   * ============================================================ */
  function motor(defter, dil = 'tr') {
    const { DERLI, AD_EKI, EYLEM_EKI, BOS, yuru, yerler } = defter;
    const EYLEM_MAKRO = new Set(['AC', 'KAPAT', 'GOSTER', 'GIZLE', 'ARTIR', 'AZALT', 'YAP', 'KAYDET', 'YUKLE', 'INDIR', 'INDIRT', 'ON', 'OFF']);
    const GENEL = new Set(['mod', 'panel', 'ekran', 'gorunum', 'liste', 'islem', 'bolum', 'sayfa', 'menu', 'kayit', 'kayd']); // tek başına hedefi belirtmez: "okuma MODUNU aç"
    const HEDEF_YER = new Set(['bolum', 'beyan', 'beyanbolum', 'dosya', 'ayar', 'kaptur', 'vuktur', 'masrafyer']); // bunların kendisi hedeftir; öbür parametreler değerdir
    const EN_COK_KOL = 48; const EN_COK_SOZ = 14;
    let kollar = null; let bilinen = null; const yaprak = []; const yaprakNo = new Map();

    function yaprakAl(d, rol) {
      const ad = `${rol}:${d.w.join('/')}`; if (yaprakNo.has(ad)) return yaprakNo.get(ad);
      const govde = d.w.map((x) => (/[~!]$/.test(x) ? { g: x.slice(0, -1), tip: x.at(-1) } : { g: x, tip: '' })); const no = yaprak.push({ f: d.f, rol, govde, genel: govde.some((x) => GENEL.has(x.g)) }) - 1; yaprakNo.set(ad, no); return no;
    }
    const ALAN = ['h', 'e', 'sh', 'se', 'y', 'i']; const YALIN = Object.fromEntries(ALAN.map((a) => [a, []])); const kat = (a, b) => Object.fromEntries(ALAN.map((x) => [x, a[x].length ? (b[x].length ? [...a[x], ...b[x]] : a[x]) : b[x]]));
    // Kalıp ağacı → kollar: gereken hedef (h) ve eylem (e), isteğe bağlı hedef (sh) ve eylem (se), parametreler (y), isteğe bağlı parametreler (i)
    function kolla(d, rol) {
      if (d === BOS || d.t === 'bos') return [YALIN];
      if (d.t === 'makro') return kolla(d.d, EYLEM_MAKRO.has(d.ad) ? (d.ad === 'YAP' ? 'yap' : 'e') : rol);
      if (d.t === 'soz') { const e = rol !== 'h' || d.w.some((x) => x.endsWith('!')) || d.w.every((x) => NITELIK.has(x)); return [{ ...YALIN, [e ? 'e' : 'h']: [yaprakAl(d, e ? (rol === 'yap' ? 'yap' : 'e') : 'h')] }]; }
      if (d.t === 'secim') {
        if (!d.l.includes(BOS)) return d.l.flatMap((x) => kolla(x, rol)).slice(0, EN_COK_KOL);
        const o = { sh: new Set(), se: new Set(), i: new Set() }; d.l.forEach((x) => { if (x !== BOS) kolla(x, rol).forEach((k) => { [...k.h, ...k.sh].forEach((y) => o.sh.add(y)); [...k.e, ...k.se].forEach((y) => o.se.add(y)); [...k.y, ...k.i].forEach((y) => o.i.add(y)); }); }); return [{ ...YALIN, sh: [...o.sh], se: [...o.se], i: [...o.i] }];
      }
      if (d.t === 'sira') return d.l.reduce((a, x) => { const b = kolla(x, rol); const o = []; for (const p of a) for (const q of b) if (o.length < EN_COK_KOL) o.push(kat(p, q)); return o; }, [YALIN]);
      return [{ ...YALIN, y: [d] }];
    }
    function kur() {
      kollar = [];
      for (const { k, l } of DERLI) {
        if (k.scope !== 'APP') continue; // bilgisayara dokunan komut benzerlikle ne çalışır ne önerilir
        const sozluk = new Set(); const kl = [];
        for (const { d, sabit, dil: kd } of l) if (kd === dil) kolla(d, 'h').forEach((x) => { ['h', 'e', 'sh', 'se'].forEach((a) => x[a].forEach((y) => sozluk.add(y))); kl.push({ ...x, sabit }); });
        kollar.push({ k, sozluk: [...sozluk], kl });
      }
      bilinen = new Set(); yaprak.forEach((y) => y.govde.forEach((x) => bilinen.add(x.g)));
    }

    // Sözcüğün olası gövdeleri: ekleri sonlu kümelerden biri olan bütün başlangıçlar
    const govdeler = (k, ekler) => { const o = []; for (let i = k.length; i >= 2 && i >= k.length - 9; i--) if (ekler.has(k.slice(i))) o.push(k.slice(0, i)); return o; };
    function eslestir(t, y) { // sözcük ↔ yaprak → 0..1
      if (y.f(t.k)) return 1; let en = 0;
      for (const { g, tip } of y.govde) {
        const l = tip === '!' ? t.ey : t.ad;
        if (tip === '!') { if (y.rol !== 'yap' && l.some((x) => ES_EYLEM.some((s) => s.has(x) && s.has(g)))) en = Math.max(en, 0.85); } else if (l.some((x) => Object.hasOwn(ES_AD, x) && ES_AD[x].includes(g))) en = Math.max(en, 0.9);
        const pay = PAY(g.length); if (!pay || t.bilinen) continue;
        for (const x of l) { const u = uzaklik(x, g, pay); if (u <= pay) en = Math.max(en, 1 - 0.1 * u); }
      }
      return en;
    }
    // Olumsuz söz ("kapatma", "açmayın", "istemiyorum"): son sözcük bilinen bir eylemin olumsuzudur
    function olumsuz(l) {
      if (l.some((t) => EDILGEN.has(t.k))) return true; const s = l.at(-1).k; const m = /^(.{2,}?)m[ae](?:y[iu]n(?:[iu]z)?|s[iu]n|y[ae]l[iu]m|k|z|zsan|san|sana|sene)?$/.exec(s); return !!m && defter.EYLEM.has(m[1]);
    }

    /* l: dolgusuz sözcükler [{ k }] → en yakından uzağa adaylar [{ id, p, puan, eksik }] */
    function puanla(l, baglam = {}) {
      if (!kollar) kur(); const soz = l.filter((t) => !NEZAKET.has(t.k)); const n = soz.length; if (!n || n > EN_COK_SOZ) return [];
      if (olumsuz(soz)) return [];
      const T = soz.map((t) => { const ad = govdeler(t.k, AD_EKI); const ey = govdeler(t.k, EYLEM_EKI); return { ...t, ad, ey, bilinen: ad.some((x) => bilinen.has(x)) || ey.some((x) => bilinen.has(x)) }; });
      const Q = new Map(); const bak = (no) => { let q = Q.get(no); if (!q) { q = T.map((t) => eslestir(t, yaprak[no])); Q.set(no, q); } return q; };
      const Yb = new Map(); const oku = (d) => { // parametre: sözün neresinde olursa olsun en uzun okunuş → { v, a, b } | null
        if (Yb.has(d)) return Yb.get(d); let en = null;
        for (let a = 0; a < n; a++) { const m = d.t === 'metin' ? null : yuru(d, soz, new Map([[a, {}]]), n); if (m) for (const [b, p] of m) if (b > a && (!en || b - a > en.b - en.a)) en = { v: p[d.ad], a, b }; }
        Yb.set(d, en); return en;
      };
      const soruVar = soz.some((t) => SORU.has(t.k)); const aday = []; const enIyi = (l2) => l2.reduce((x, no) => Math.max(x, ...bak(no)), 0);
      for (const { k, sozluk, kl } of kollar) {
        if (baglam.ortam && !k.ortam.includes(baglam.ortam)) continue; const acik = new Uint8Array(n); // komutun kendi sözlüğüyle açıklanan sözcükler
        let kapsam = null;
        for (const kol of kl) {
          let h = 0; let hn = kol.h.length; let asil = 0; for (const no of kol.h) { const q = Math.max(...bak(no)); h += q; if (q && !yaprak[no].genel) asil++; } if (!asil && kol.h.some((no) => !yaprak[no].genel)) h = 0; let e = 0; for (const no of kol.e) e += Math.max(...bak(no)); e = kol.e.length ? e / kol.e.length : enIyi(kol.se);
          if (!h && !e && !kol.y.length) continue;
          let p = { ...kol.sabit }; const eksik = []; const yer = [];
          for (const d of kol.y) { const r = oku(d); const hedefi = HEDEF_YER.has(d.ad); if (hedefi) hn++; if (r) { p[d.ad] = r.v; yer.push(r); if (hedefi) h++; } else eksik.push(d); }
          for (const d of kol.i) { const r = d.t === 'metin' ? null : oku(d); if (r) { p[d.ad] = r.v; yer.push(r); } }
          if (!eksik.length && k.param) { p = k.param(p); if (!p) continue; } // kesin kalıptaki gibi: "saydamlığı yüzde 60" → opaklık 40; geçersizse aday değildir
          if (!kapsam) { for (const no of sozluk) { const q = bak(no); for (let i = 0; i < n; i++) if (q[i]) acik[i] = 1; } kapsam = acik; }
          let bilen = 0; for (let i = 0; i < n; i++) if (kapsam[i] || yer.some((r) => i >= r.a && i < r.b)) bilen++; const S = bilen / n;
          // Hedefi söylemeye gerek olmayan komut ("kısalt", "yavaşlat"): isteğe bağlı hedef söylendiyse sayılır; söylenmediyse ve sözde tanınmayan bir şey varsa o komut değildir
          const H = hn ? h / hn : enIyi(kol.sh) || (S === 1 && !eksik.length && (e >= 0.8 || yer.length) ? Math.max(e >= 0.9 ? e : e / 2, yer.length ? 1 : 0) : 0); // yalın "aç", "indir": hedefi olmayan eş anlamlı eylem çalıştırmaya yetmez
          const B = baglamPuani(k, baglam); const puan = Math.round(PUAN.hedef * H + PUAN.eylem * e + PUAN.esanlam * S * (soruVar ? 0.5 : 1) + PUAN.baglam * B);
          // Aç / kapat gibi iki yönü olan komutta her yön ayrı adaydır
          const imza = JSON.stringify(kol.sabit); const i = aday.findIndex((x) => x.id === k.id && x.imza === imza); const acikta = soz.some((t, i) => !kapsam[i] && !HAFIF.has(t.k) && !yer.some((r) => i >= r.a && i < r.b)); const yeni = { id: k.id, p, puan, eksik, k, imza, acikta, hedefVar: H > 0 };
          if (i < 0) aday.push(yeni); else if (puan > aday[i].puan || (puan === aday[i].puan && eksik.length < aday[i].eksik.length)) aday[i] = yeni;
        }
      }
      return aday.sort((a, b) => b.puan - a.puan || b.k.priority - a.k.priority || a.eksik.length - b.eksik.length);
    }
    const baglamPuani = (k, b) => ((b.panel && k.panel === b.panel) || (b.dinliyor && k.grup === 'dinleme') || (b.sonGrup && b.sonGrup === k.grup) ? 1 : 0.5);

    /* → { karar: 'calistir' | 'sec' | 'sor', ... } */
    function degerlendir(l, baglam = {}) {
      const govde = (t, s, ekler) => s.has(t.k) || govdeler(t.k, ekler).some((x) => s.has(x)); const eylemi = (s) => l.some((t) => govde(t, s, EYLEM_EKI)); if ((l.some((t) => govde(t, PROGRAM, AD_EKI)) && eylemi(PROGRAM_EYLEM)) || CIFT.some(([a, e]) => l.some((t) => govde(t, a, AD_EKI)) && eylemi(e))) return { karar: 'sor', yakin: '', bilgisayar: true, puan: 0 };
      const aday = puanla(l, baglam); const ilk = aday[0]; const yakinAd = ilk && ilk.hedefVar && ilk.puan >= 45 ? defter.ornekAdi(ilk.id, ilk.p) : ''; if (!ilk || ilk.puan < ESIK.sor) return { karar: 'sor', yakin: yakinAd && ilk.id, yakinAd, puan: ilk ? ilk.puan : 0 };
      const ayni = (a) => a.id === ilk.id && JSON.stringify(a.p) === JSON.stringify(ilk.p); const rakip = aday.find((a) => !ayni(a) && !a.eksik.length); const tam = !ilk.eksik.length;
      const risk = ilk.k.riskOf(ilk.p);
      if (risk === RISK.yikici) return { karar: 'sor', yakin: ilk.id, yakinAd, yikici: true, puan: ilk.puan };
      // Sözde bu komutla açıklanamayan tek sözcük bile varsa kendiliğinden çalışmaz, seçenek olarak sorulur
      if (tam && !ilk.acikta && risk === RISK.guvenli && ilk.puan >= ESIK.calistir && (!rakip || ilk.puan - rakip.puan >= ESIK.fark)) return { karar: 'calistir', adim: { id: ilk.id, p: ilk.p }, puan: ilk.puan };
      const secenekler = [];
      // Ne istendiği belli, hangi değer olduğu söylenmemiş: "ses kanalını değiştir" → o parametrenin değerleri
      if (!tam) {
        const d = ilk.eksik[0]; if (d.t !== 'deger' || ilk.eksik.length > 1) return { karar: 'sor', yakin: ilk.id, yakinAd, eksik: d.ad, puan: ilk.puan }; const adlar = DEGER_ADI[d.ad] || {};
        let l2 = d.l.map(([v]) => v); if (l2.length > 3) { l2 = l2.filter((v) => v !== (baglam.deger || {})[d.ad]); l2 = [...l2.filter((v) => adlar[v]), ...l2.filter((v) => !adlar[v])].slice(0, 3); }
        l2.sort((a, b) => Object.keys(adlar).indexOf(String(a)) - Object.keys(adlar).indexOf(String(b)));
        l2.forEach((v) => { const ham = { ...ilk.p, [d.ad]: v }; const p = ilk.k.param ? ilk.k.param(ham) : ham; if (p) secenekler.push({ ad: adlar[v] || String(v), adim: { id: ilk.id, p }, yer: d.ad, deger: v }); });
      } else for (const a of aday) { // en yakın 2–3 komut; tek kaldıysa listeye bir sonraki yakın da girer
        if (secenekler.length === 3 || a.puan < (secenekler.length < 2 ? 45 : Math.max(ESIK.sor, ilk.puan - 25))) break; if (!a.hedefVar || a.eksik.length || a.k.riskOf(a.p) === RISK.yikici) continue; const ad = defter.ornekAdi(a.id, a.p); if (secenekler.some((x) => x.ad === ad)) continue; secenekler.push({ ad, adim: { id: a.id, p: a.p } });
      }
      if (secenekler.length === 1) secenekler.push({ ad: defter.ornekAdi('yardim', AC), adim: { id: 'yardim', p: AC } }); // tek yakın komut: yanında komut listesi
      return secenekler.length ? { karar: 'sec', secenekler, puan: ilk.puan } : { karar: 'sor', yakin: ilk.id, yakinAd, puan: ilk.puan };
    }

    /* ---------- Seçim kartının yanıtı: yalnız sıra sözü, seçeneğin sözü ya da iptal. Yanıtın her sözcüğü açıklanmalıdır: "mikrofonu kapatma" seçim değildir ---------- */
    const SIRA = [['bir', '1', 'birinci', 'ilk', 'one', 'first'], ['iki', '2', 'ikinci', 'two', 'second'], ['uc', '3', 'ucuncu', 'three', 'third']]; const IPTAL = new Set(['iptal', 'vazgec', 'vazgectim', 'hayir', 'hicbiri', 'hicbirini', 'cancel', 'bosver']); const IPTAL_EK = new Set(['yok', 'ettim', 'edelim', 'eder', 'edin', 'olmasin', 'no']);
    const SIRA_EK = new Set(['', 'yi', 'yu', 'i', 'u', 'si', 'su', 'sini', 'sunu', 'ye', 'e', 'ye', 'nci', 'numara', 'numarali', 'olan', 'olani']); const SIRA_DOLGU = new Set('secenek secenegi secenegini numara numarali olan olani olsun sec secsene secelim al alalim yap option number et ile gec devam sadece yalniz yalnizca kalsin'.split(' ')); const KIMIN = new Set(['benim', 'kendi', 'kendin', 'sen']); // "benim sesim": dolgu değildir, seçeneği değiştirir
    // l: sözcükler (dolgu dahil) · → { no } | { iptal: true } | null
    function secimCoz(l, secenekler, sozcukler) {
      const t = l.filter((x) => !SIRA_DOLGU.has(x.k) && !(NEZAKET.has(x.k) && x.k !== 'bir' && !KIMIN.has(x.k))).map((x) => x.k); if (!t.length || t.length > 5) return null;
      if (t.some((x) => IPTAL.has(x)) && t.every((x) => IPTAL.has(x) || IPTAL_EK.has(x))) return { iptal: true };
      const kapali = secenekler[0].yer && secenekler.every((s) => s.yer === secenekler[0].yer) ? yerler[secenekler[0].yer] : null; // "mikrofon", "ikisi de", "karşı taraf": parametrenin kendi kalıpları
      if (kapali) for (const s of [t, l.map((x) => x.k)]) { const p = yuru(kapali, s.map((k) => ({ k })), new Map([[0, {}]]), s.length).get(s.length); const no = p ? secenekler.findIndex((x) => x.deger === p[kapali.ad]) : -1; if (no >= 0) return { no }; }
      const sirasi = (x) => SIRA.findIndex((s) => s.some((y) => x === y || (y.length > 2 && x.startsWith(y) && SIRA_EK.has(x.slice(y.length)))));
      const ayni = (x, y) => x === y || (y.length > 3 && x.startsWith(y) && AD_EKI.has(x.slice(y.length))) || (x.length > 3 && y.startsWith(x) && AD_EKI.has(y.slice(x.length)));
      const soz = secenekler.map((s) => [...new Set(sozcukler(s.ad).map((x) => x.k))]); const ayirt = soz.map((s, i) => s.filter((x) => x.length > 2 && !NEZAKET.has(x) && !SIRA_DOLGU.has(x) && !soz.some((o, j) => j !== i && o.includes(x))));
      const uyan = secenekler.map((_, i) => i).filter((i) => t.every((x) => sirasi(x) === i || soz[i].some((y) => ayni(x, y))) && t.some((x) => sirasi(x) === i || ayirt[i].some((y) => ayni(x, y))));
      return uyan.length === 1 ? { no: uyan[0] } : null;
    }
    return { puanla, degerlendir, secimCoz };
  }

  return { PUAN, ESIK, RISK, BILGI, ES_AD, ES_EYLEM, NEZAKET, DEGER_ADI, uzaklik, motor };
}));
