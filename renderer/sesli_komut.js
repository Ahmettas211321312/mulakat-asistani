'use strict';
/* ============================================================
 * Copilot PRO — Sesli Komut Motoru ("Hey Copilot, ...")
 *  • Bütün komutlar tek kayıt defterindedir (KAYIT): kimlik, grup, Türkçe/İngilizce kalıplar, parametre, çalıştırıcı, ortam.
 *    Yardım listesi de aynı defterden üretilir.
 *  • Çözümleme tamamen yereldir: ağ, model ve düzenli ifadeyle geri izleme yoktur. Söz en çok 400 karakterdir; iş, sözcük × kalıp sayısıyla sınırlıdır.
 *  • Kapsam: her söz uygulama komutudur (APP). Bilgisayarı yöneten masaüstü motorunu yalnız sözün KENDİ başındaki "Windows ..." yetkilendirir;
 *    ana süreç (main/rehber_pencere.js) aynı denetimi yeniden yapar. Anlaşılmayan söz masaüstüne, ekran görüntüsüne ya da modele düşmez.
 *  • Kesin kalıba uymayan söz önce niyet katmanında puanlanır (renderer/sesli_niyet.js): güvenli ve netse çalışır, değilse seçenek sorulur.
 *  • Zincirde tek parça bile anlaşılmazsa hiçbir adım çalışmaz. "Not al ..." gibi yazdırılan metin zincire bölünmez.
 *  • Dosyanın ilk yarısı saftır (ana süreç ve testler de kullanır); ikinci yarısı arayüzdeki gerçek düğmelere bağlar.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports; const api = factory(dugum ? require('./sesli_niyet.js') : root.SESLI_NIYET, dugum ? require('./hizli_hesap.js') : root.HIZLI);
  if (dugum) module.exports = api;
  else root.SESLI_KOMUT = api;
}(typeof self !== 'undefined' ? self : this, (NIYET, HIZLI) => {
  const MAX = { karakter: 400, sozcuk: 60, sinir: 14, adim: 6 };

  /* ============================ 1) Söz → sözcükler (tek geçiş) ============================ */
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const HARFLER = new Map(); // dil duyarlı küçültme pahalıdır: her harf bir kez hesaplanır
  const harf = (c) => { let h = HARFLER.get(c); if (h === undefined) { const k = c.toLocaleLowerCase('tr-TR'); h = FOLD[k] || (k.length === 1 ? k : c); if (HARFLER.size < 1000) HARFLER.set(c, h); } return h; };
  const katla = (s) => Array.from(String(s === null || s === undefined ? '' : s).normalize('NFC'), harf).join('');
  const HARF_MI = /[\p{L}\p{N}]/u; const RAKAM_MI = /\d/; const KESME = "'’‘`´"; const DURAK = ',.;:!?\n';
  const carp = (a, b) => { const o = new Set(); a.forEach((x) => b.forEach((y) => o.add(x + y))); return o; };
  const L = (s) => ['', ...s.split(' ')];
  // Ada gelen ekler (iyelik + hâl) ve eyleme gelen ekler sonlu kümelerdir. Olumsuzluk eki (-ma/-me) bilerek yoktur: "kapatma" komut sayılmaz
  const AD_EKI = carp(L('i u si su m im um n in un miz muz imiz umuz niz nuz iniz unuz lar ler lari leri larim lerim'), L('i u yi yu ni nu a e ya ye na ne da de ta te nda nde dan den tan ten ndan nden in un nin nun la le yla yle'));
  const EYLEM_EKI = new Set(L('r ar er ir ur abilir ebilir yabilir yebilir sana sene iver uver yiver yuver in un yin yun iniz unuz yiniz yunuz alim elim yalim yelim sin sun ilsin ulsun nsin nsun ip up yip yup'));

  // → [{ k: katlanmış sözcük, ek: kesmeden sonraki ek, b, s: özgün metindeki yeri, son: ekiyle bittiği yer, kes: önünde noktalama var }]
  function sozcukler(s) {
    const l = []; let i = 0; let kes = false;
    while (i < s.length) {
      const c = s[i];
      if (c === '%') { l.push({ k: 'yuzde', b: i, s: i + 1, son: i + 1, kes }); kes = false; i++; continue; }
      if (!HARF_MI.test(c)) { if (DURAK.includes(c)) kes = true; i++; continue; }
      const b = i; let k = ''; let ek = ''; let govde = 0;
      while (i < s.length) {
        const h = s[i];
        if (HARF_MI.test(h)) { k += harf(h); i++; continue; }
        const sonra = s[i + 1] || '';
        if ((h === ',' || h === '.') && RAKAM_MI.test(sonra) && RAKAM_MI.test(s[i - 1])) { k += '.'; i++; continue; } // 12,5
        if (!KESME.includes(h) || !HARF_MI.test(sonra)) break;
        let j = i + 1; let e = ''; while (j < s.length && HARF_MI.test(s[j])) e += harf(s[j++]);
        if (AD_EKI.has(e)) { ek = e; govde = i; i = j; break; } // Borusan'ı → borusan
        i++;
      }
      l.push({ k, ek, b, s: govde || i, son: i, kes }); kes = false;
    }
    return l;
  }

  /* ---------- Sayılar: 70, 12,5, yetmiş, on iki buçuk, iki bin yirmi yedi ---------- */
  const SAYI = { sifir: 0, bir: 1, iki: 2, uc: 3, dort: 4, dord: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90, yuz: 100, bin: 1000 };
  const SAYI_ADI = Object.keys(SAYI);
  const sayiAdi = (k) => (k === 'yuzde' ? undefined : Object.hasOwn(SAYI, k) ? k : SAYI_ADI.find((x) => k.startsWith(x) && AD_EKI.has(k.slice(x.length)))); const sayiSozu = (k) => { const a = sayiAdi(k); return a ? SAYI[a] : null; };
  const YONELME = new Set(['a', 'e', 'ya', 'ye']); // "yetmişe", "70'e": hedef değer; eksiz "yüzde 10 artır" ise değişim miktarıdır
  const hedefMi = (t) => YONELME.has(t.ek) || (!!sayiAdi(t.k) && YONELME.has(t.k.slice(sayiAdi(t.k).length)));
  const rakam = (k) => (/^\d{1,9}(?:\.\d{1,4})?$/.test(k) ? Number(/^\d\.\d{3}$/.test(k) ? k.replace('.', '') : k) : null); // 2.027 → 2027
  // l[i]'den başlayan sayı → [bittiği yer, değer] | null
  function sayiOku(l, i, n) {
    if (i >= n) return null; let v = rakam(l[i].k); let j = i + 1;
    if (v === null) {
      let top = 0; let ara = 0; let son = Infinity; j = i;
      while (j < n) {
        const x = sayiSozu(l[j].k); if (x === null) break;
        if (x === 1000) { top += (ara || 1) * 1000; ara = 0; son = Infinity; } else if (x === 100) { if (son <= 100 && ara > 9) break; ara = (ara || 1) * 100; son = 100; } else { if (x >= son || (x >= 10 && son < 100)) break; ara += x; son = x >= 10 ? 10 : 1; }
        j++;
      }
      if (j === i) return null; v = top + ara;
    }
    if (j < n && l[j].k === 'bucuk') return [j + 1, v + 0.5];
    if (j + 1 < n && (l[j].k === 'virgul' || l[j].k === 'nokta')) { const o = rakam(l[j + 1].k); const d = o === null ? sayiSozu(l[j + 1].k) : o; if (d !== null && d < 10 && Number.isInteger(d)) return [j + 2, v + d / 10]; }
    return [j, v];
  }

  /* ============================ 2) Kalıp dili ============================
   * a b    sırayla             a/b     tek sözcüklük seçenek      ( x | y )  çok sözcüklü seçenek      x?  isteğe bağlı
   * ad~    ad ekleriyle        eylem!  eylem ekleriyle            {AD}       makro                     <yer>  parametre */
  const MAKRO = {
    AC: 'ac!/aktiflestir!/etkinlestir!/baslat!/calistir!/acilsin/baslasin | aktif (et!/ed!/yap!/olsun | hale getir!)? | devreye (al!/sok!) | acik (yap!/olsun)?',
    KAPAT: 'kapat!/kapa!/durdur!/sonlandir!/pasiflestir!/kapansin | kapali (yap!/olsun)? | devre disi (birak!/yap!)? | pasif (et!/ed!/yap!)',
    GOSTER: 'ac!/goster!/getir!/acilsin/gec!/git!/gid!/gir!/don!',
    GIZLE: 'kapat!/kapa!/gizle!/kaldir!/kapansin/cik!',
    ARTIR: 'artir!/arttir!/yukselt!/cogalt!/buyut!', AZALT: 'azalt!/dusur!/indir!/kis!/kucult!',
    YAP: 'yap!/al!/getir!/ayarla!/cek!/sec!/gecir!/olsun/don!/gec!/degistir!/cevir!/dondur!/dusur!/cikar!/kaydir!',
    KAYDET: 'kaydet!/kayded!', YUKLE: 'geri? yukle! | sec!/ekle! | ice aktar!', INDIR: 'indir!/aktar!/cikar! | disa aktar! | olarak (kaydet!/kayded!/al!)', INDIRT: 'indir!/aktar! | disa aktar! | olarak (kaydet!/kayded!/al!)',
    MIK: '<miktar>? daha?', CEVAP: 'son? (cevap~/cevab~/yanit~/kart~)', PEN: 'pencere~/uygulama~/kendin~ | copilot~ pro~?', SIRKET: 'sirket~/firma~', ADLI: 'adli/isimli/adindaki/ismindeki/adinda/isminde/diye',
    ON: 'turn on | switch on | enable/open/start/show/activate', OFF: 'turn off | switch off | disable/close/stop/hide/deactivate',
    OPAK: 'opaklik~/opaklig~/opasite~', SAYDAM: 'saydamlik~/saydamlig~/seffaflik~/seffaflig~/transparanlik~/transparanlig~',
    YAZI: 'yazi~ (boyut~/tip~)? | font~ boyut~? | punto~ | metin boyut~ | harf~ boyut~?', FONT: 'text size? | font size?',
    KV: '(kurumlar vergi~? | kv | k v | ka ve | kave/kahve) oran~'
  };
  const YER = {
    miktar: [['az', 'biraz/azicik/birazcik/hafif/hafifce/az/bit/little'], ['cok', 'cok/iyice/epey/bayagi/fazla/much']],
    hiz: [['fast', 'hizli/hizliya/hizliyi/cabuk/fast/quick'], ['normal', 'normal/normale/normali/orta/ortaya/medium'], ['slow', 'yavas/yavasa/yavasi/slow']],
    hizden: [['fast', 'hizlidan/hizliden'], ['normal', 'normalden/normaldan/ortadan'], ['slow', 'yavastan/yavasdan/yavasten/yavasden']],
    dil: [['trauto', '(tr/turkce~) (ve/arti)? (en/ingilizce~) | (iki/cift/karisik) dil~ | both languages'], ['tr', 'tr/turkce~/turkish'], ['en', 'en/ingilizce~/english']],
    onayis: [['gizli', '(gizli mod~ | koruma~) kapatma~'], ['sil', 'silme~ islem~? | delete/deletion'], ['temizle', '(temizleme~/sifirlama~) islem~? | clear/clearing'], ['kapat', 'uygulama~? (kapatma~/kapanma~) islem~? | close/closing/quit'], ['yenile', 'uygulama~? yenileme~ islem~? | reload/refresh'], ['kur', 'guncelleme~? kurma~ | guncelleme~ | install/update'], ['yukle', '(yedek~/yedeg~)? (ice aktarma~ | uygulama~ | yukleme~) islem~? | yedek~/yedeg~ | import']],
    hedef: [['tr', 'tr/turkce~/turkish'], ['en', 'en/ingilizce~/english']],
    kaynak: [['both', '(cift/iki) (kanal~/ses~) | cift | her? ikisi~ | ikimiz~ | both'], ['mic', '(yalniz/sadece)? mikrofon~ (mod~)? | microphone/mic'], ['system', '(yalniz/sadece)? (sistem~ ses~? | bilgisayar~ ses~?) | system (audio/sound)?']],
    mod: [['auto', 'otomatik/oto/auto'], ['personal', 'dogal~/kisisel~/natural/personal'], ['star', 'star~'], ['tech', 'teknik~/technical']],
    model: [['neon', 'gemini? 4? neon~'], ['flash3', 'gemini? 3? flash~ 3?'], ['helium', 'gemini? helium~/helyum~ | gemini~']],
    ay: [[1, 'ocak~/ocag~/january'], [2, 'subat~/february'], [3, 'mart~/march'], [4, 'nisan~/april'], [5, 'mayis~/may'], [6, 'haziran~/june'], [7, 'temmuz~/july'], [8, 'agustos~/august'], [9, 'eylul~/september'], [10, 'ekim~/october'], [11, 'kasim~/november'], [12, 'aralik~/aralig~/december']],
    sira: [[1, 'birinci/ilk/first'], [2, 'ikinci/second'], [3, 'ucuncu/third'], [4, 'dorduncu'], [5, 'besinci'], [6, 'altinci']],
    dosya: [['xml', '(e fatura/arsiv~ | e arsiv | fatura | ubl)? xml~ (dosya~/belge~/fatura~)? | e fatura~ dosya~? | invoice xml'], ['fatura', 'fatura~ (gorsel~/resim~/resm~/foto~/fotograf~)? | gorsel~ | invoice (image/photo)?'], ['mizan', '(mizan~/muavin~) (defter~)? dosya~? | trial balance'], ['denetim', '(excel/csv)? denetim~ icin? dosya~? | denetlenecek (excel~/csv~)? (dosya~/excel~/csv~) | audit file'], ['excel', '(excel~/csv~) dosya~? | excel file'], ['yedek', 'yedek~ dosya~? | yedeg~ | backup file?'],
      ['ekstre', 'cari~ (hesap~)? ekstre~ (dosya~)? | acik fatura~ (liste~)? | yaslandirma~ (dosya~/ekstre~) | aging (file/statement)'], ['oncekimizan', '(onceki/gecen/eski) (donem~)? mizan~ (dosya~)? | (previous/prior) trial balance'], ['carimizan', '(cari/yeni) donem~ mizan~ (dosya~)? | current trial balance'],
      ['malimizan', 'mali tablo~ (icin)? mizan~ (dosya~)? | financial statements? trial balance'], ['malionceki', 'mali tablo~ (icin)? (onceki/gecen/eski) (donem~)? mizan~ (dosya~)? | karsilastirma~ (icin)? (onceki/gecen/eski)? (donem~)? mizan~ (dosya~)? | financial statements? (previous/prior) trial balance'], ['bankaekstre', 'banka~ (hesap~)? ekstre~ (dosya~)? | bank statement'], ['topluxml', 'toplu (xml~ | e fatura~) (dosya~)? | bulk (xml/invoices)'],
      ['mutbiz', '(bizim/kendi) (muavin~/ekstre~) (dosya~)? | our (ledger/statement)'], ['mutkarsi', 'karsi taraf~ ekstre~ (dosya~)? | (counterparty/their) statement']],
    bolum: [['kdv2', '(kdv~ (2/iki) | kdv2 | iki (nolu/numarali) kdv~ | 2 no lu kdv~) (odeme~? mutabakat~)? | vat 2 reconciliation?'], ['kapanis', '(donem sonu~)? kapanis~ (yardimci~ | islem~ | fis~ | arac~)? | period (end/closing) helper?'], ['vuk', 'vuk (ve/ile)? tfrs~ (fark~ tablo~? | tablo~)? | ertelenmis vergi~ (tablo~/hesap~)? | deferred tax (table)?'], ['sablon', 'finans~ sablon~ | finance templates'], ['yevmiye', 'sektorel yevmiye~ | sector journals'], ['denetim', '(excel/csv) denetim~ | excel audit'], ['katalog', 'beyanname~ katalog~ | return catalog'], ['saglik', 'mizan saglik~/saglig~ | trial balance check'], ['capraz', 'capraz kontrol~ rapor~? | cross check'], ['telaffuz', 'telaffuz~ kart~? | pronunciation card'], ['kalip', '(ingilizce)? kurtarma kalip~/kalib~ | rescue phrases'], ['kimlik', '(kisisel gercek~ | kimlik~) (kilit~/kilid~/bolum~)? | identity lock'], ['mevzuat', 'mevzuat (gecerlilik~/gecerlilig~/sure~/tarih~) | regulation dates']],
    masrafyer: [['seyahat', 'yeni? (seyahat~/gorev) (ve? avans~)? (dosya~/bolum~)? | (is)? avans~ dosya~ | travel (file/files)?'], ['pano', '(masraf~/harcama~) (pano~/rapor~/ozet~) | (expense/spending) dashboard'], ['politika', '(masraf~/harcama~ | sirket~? gider~) politika~ | expense policy']],
    yon: [['alis', 'alis~/gelen/purchase'], ['satis', 'satis~/giden/sales'], ['', 'otomatik/belgeden/automatic']],
    mukellef: [['kurum', 'kurum~/kurumlar/limited/anonim/corporate'], ['sahis', 'sahis~ (isletme~/sirket~)? | sole trader']],
    kapsam: [['kumulatif', 'kumulatif~ | yil basindan | ocaktan (donem sonuna)? | cumulative'], ['donem', '(yalniz/sadece)? (ay~ | aylik | tek donem~) | monthly']],
    kvtur: [['genel', 'genel~ | general'], ['uretim', 'uygun? uretim~ kazanc~? | manufacturing'], ['finans', 'finans~ kurum~? | financial']],
    has: [['dusuk', 'dusuk~/dusug~/low'], ['orta', 'orta~/medium'], ['yuksek', 'yuksek~/yukseg~/high']],
    ayar: [['spec', '(spekulatif | on) (cevap~/cevab~/hazirlik~/hazirlig~) | speculative answers?'], ['takip', 'takip soru~ tahmin~ | follow up predictions?'], ['yanki', 'yanki koruma~ | echo (protection/guard)'], ['kirp', '(kirpinca/otomatik) (cozme~/coz~) | auto solve'], ['sektor', 'sektor baglam~ | sector context'], ['uyan', 'sesli? uyandirma~ | wake word']],
    // Beyanname kataloğu (beyanname_motoru.js KATALOG): her düğmenin söylenişi
    beyan: [['kdv1', 'kdv~ (1/bir)? | kdv1 | (1/bir)? (no lu | nolu/numarali) kdv~ | vat 1?'], ['kdv2', 'kdv~ (2/iki) | kdv2 | (2/iki) (no lu | nolu/numarali) kdv~ | sorumlu sifatiyla kdv~ | tevkifat~ | vat 2'], ['kdv2b', 'kdv~ (2/iki) (b/be) | kdv2b | kdv~ 2b'], ['kdv3', 'kdv~ (3/uc) | kdv3 | elektronik hizmet~ kdv~?'], ['kdv4', 'kdv~ (4/dort) | kdv4 | hasilat esasli kdv~?'],
      ['muhsgk', 'muhtasar~ (ve prim hizmet~?)? | muhsgk~ | stopaj~ | withholding'], ['muhsgk2', 'muhsgk (2/iki) | muhsgk2 | muhtasar (2/iki) | ucret gizliligi~'], ['gecici', 'gecici vergi~ | provisional tax'], ['kurumlar', 'kurumlar vergi~? | corporate tax'], ['gelir', 'yillik? gelir vergi~ | income tax'], ['yatkv', 'yatkv | yerel asgari tamamlayici? kurumlar? vergi~?'], ['katkv', 'katkv | kuresel asgari tamamlayici? kurumlar? vergi~?'], ['karpayi', 'kar pay~ stopaj~? | ek vergi~'],
      ['damga', 'surekli? damga vergi~? | stamp tax'], ['damgaM', 'munferit damga vergi~?'], ['konaklama', 'konaklama vergi~?'], ['turizm', 'turizm pay~?'], ['gekap', 'gekap~ | geri kazanim katilim? pay~?'], ['bsmv', 'bsmv~ | banka (ve)? sigorta muamele~? vergi~?'], ['oiv', 'oiv~ | ozel iletisim vergi~?'], ['dhv', 'dhv~ | dijital hizmet vergi~?'], ['sov', 'sans oyun~ vergi~?'], ['kkdf', 'kkdf~'], ['etv', 'elektrik tuketim? vergi~?'], ['dkv', 'degerli konut vergi~?'], ['viv', 'veraset~ (ve intikal~)? vergi~?'], ['notlar', 'munferit'],
      ['otv', 'otv~ (1/bir)? | petrol otv~'], ['otv2a', 'otv~ (2/iki) a | otv~ 2a | tescile tabi otv~'], ['otv2', 'otv~ (2/iki) | tescilsiz otv~'], ['otv3', 'otv~ (3/uc) | alkol tutun? otv~'], ['otv4', 'otv~ (4/dort) | dayanikli tuketim otv~?']],
    beyanbolum: [['eksik', 'eksik (bilgi~ giris~? | alan~) | bilgi giris~ | missing fields'], ['tablo', 'taslak~ tablo~? | taslag~ tablo~? | tablo~ | draft table?'], ['rehber', 'doldurma? rehber~ | filing guide'], ['fis', 'yevmiye~? fis~ | yevmiye~ | entries']],
    kaptur: [['giderTah', 'gider tahakkuk~ | accrued expense'], ['gelirTah', 'gelir tahakkuk~ | accrued income'], ['gider', 'pesin odenen gider~ | prepaid expense'], ['gelir', 'pesin alinan gelir~ | deferred income']],
    vuktur: [['kidem', 'kidem~ tazminat~? karsilik~/karsilig~?'], ['izin', 'izin~ karsilik~/karsilig~?'], ['stok', 'stok~ (deger dusukluk~/dusuklug~ | karsilik~/karsilig~)?'], ['tfrs16v', 'kiralama~ | tfrs 16'], ['tfrs9', 'beklenen kredi zarar~ | supheli alacak~ | tfrs 9'], ['reeskontA', 'alacak reeskont~'], ['reeskontB', 'borc reeskont~'], ['zarar', '(gecmis yil)? mali zarar~'], ['mdv', 'duran varlik~'], ['amortisman', 'amortisman~'], ['diger', 'diger (gecici fark~)?']],
    modul: [['takvim', 'vergi~? takvim~ | beyan~ takvim~ | tax calendar'], ['kapanis', '(aylik/yillik)? kapanis~ (kontrol~)? liste~ | closing checklist'], ['mutabakat', '(ekstre~/cari~) mutabakat~ | account reconciliation'], ['sozlesme', 'sozlesme~ (tarama~/tarayici~/analiz~)? | contract scanner'], ['hesaplayici', 'hesaplayici~ | (hizli/maas/bordro) hesaplama~ | (accounting/salary) calculator'], ['banka', 'banka~ (ekstre~ | fisleme~) | bank vouchers'], ['xml', 'toplu (xml~ | e fatura~) | bulk invoices'], ['basvuru', 'basvuru~ (pano~/takip~/liste~)? | (application/applications) board'], ['teklif', 'teklif~ (karsilastirma~/simulator~/pazarlik~)? | maas pazarlik~ | offer comparison'], ['mukellef', 'mukellef~ (pano~/takip~/liste~) | mukellefler~ | taxpayer board'], ['nakit', 'nakit~ (akis~/akim~/plan~) (projeksiyon~/tablo~)? | cash flow'], ['asistan', 'asistan~ | capraz sorgu~ | assistant'], ['telefon', 'telefondan (belge~/fis~)? (alma~/aktarma~/aktarim~/gelen~) | gelen kutu~ | phone inbox'], ['ajanda', 'ajanda~ | yaklasan tarih~ | agenda'], ['kart', '(terim~/ezber/calisma) kart~ | terim~ (antrenor~/calisma~) | flashcards'], ['yaslandirma', '(alacak~/borc~/cari~)? yaslandirma~ (rapor~/tablo~)? | aging report'], ['mizanfark', 'mizan~ (fark~/karsilastirma~/kiyas~) | trial balance (comparison/variance)'], ['malitablo', 'mali tablo~ | bilanco~ (ve gelir tablo~)? | gelir tablo~ | financial statements | balance sheet']],
    rprofil: [['muhasebe', 'muhasebe~/accounting'], ['excel', 'excel~'], ['belge', 'belge~/document'], ['windows', 'windows~'], ['', 'otomatik/automatic']]
  };
  const EYLEM = new Set(); const baglayan = (k) => k !== 'kalip' && ['yip', 'yup', 'ip', 'up'].some((e) => k.endsWith(e) && EYLEM.has(k.slice(0, -e.length))); // açıp, kapatıp, kaydedip ("kalıp" addır)
  const sozcukTesti = (d) => {
    if (!/^[a-z0-9]+[~!]?$/.test(d)) throw new Error(`Kalıp sözcüğü geçersiz: "${d}"`);
    const g = d.slice(0, -1); const ek = d.endsWith('~') ? AD_EKI : d.endsWith('!') ? EYLEM_EKI : null; if (ek === EYLEM_EKI) EYLEM.add(g);
    return ek ? (k) => k.startsWith(g) && ek.has(k.slice(g.length)) : (k) => k === d;
  };
  const BOS = { t: 'bos' }; const makrolar = {};
  const makro = (ad) => { if (!MAKRO[ad]) throw new Error(`Makro yok: ${ad}`); return (makrolar[ad] ||= { t: 'makro', ad, d: derle(MAKRO[ad]) }); };
  function derle(kalip) {
    const p = kalip.replace(/([)}])\//g, '$1 | ').replace(/\/([({])/g, ' | $1').match(/\{[A-Z]+\}|<\w+>|[()|?]|[^\s()|?<>{}]+/g) || []; let i = 0;
    const secim = () => { const l = [sirali()]; while (p[i] === '|') { i++; l.push(sirali()); } return l.length === 1 ? l[0] : { t: 'secim', l }; };
    const sirali = () => {
      const l = [];
      while (i < p.length && p[i] !== '|' && p[i] !== ')') {
        let x; const d = p[i++];
        if (d === '(') { x = secim(); if (p[i++] !== ')') throw new Error(`Parantez: ${kalip}`); } else if (d[0] === '{') x = makro(d.slice(1, -1)); else if (d[0] === '<') x = yer(d.slice(1, -1)); else { const w = d.split('/'); const f = w.map(sozcukTesti); x = { t: 'soz', w, f: f.length === 1 ? f[0] : (k) => f.some((y) => y(k)) }; }
        if (p[i] === '?') { i++; x = { t: 'secim', l: [x, BOS] }; }
        l.push(x);
      }
      return l.length === 1 ? l[0] : { t: 'sira', l };
    };
    const a = secim(); if (i !== p.length) throw new Error(`Kalıp: ${kalip}`); return a;
  }
  const yuzdeOku = (l, i, n) => { const y = l[i] && l[i].k === 'yuzde'; const r = sayiOku(l, y ? i + 1 : i, n); return r && r[1] <= 100 ? [!y && r[0] < n && (l[r[0]].k === 'yuzde' || l[r[0]].k === 'percent') ? r[0] + 1 : r[0], r[1]] : null; };
  const yerler = {};
  function yer(ad) {
    if (!yerler[ad]) {
      if (ad === 'sayi') yerler[ad] = { t: 'oku', ad, oku: sayiOku };
      else if (ad === 'yuzde') yerler[ad] = { t: 'oku', ad, oku: yuzdeOku };
      else if (ad === 'yuzdeye' || ad === 'kadar') yerler[ad] = { t: 'oku', ad: ad === 'kadar' ? ad : 'yuzde', oku: (l, i, n) => { const r = yuzdeOku(l, i, n); return r && hedefMi(l[r[0] - 1]) === (ad === 'yuzdeye') ? r : null; } };
      else if (ad === 'yil') yerler[ad] = { t: 'oku', ad, oku: (l, i, n) => { const r = sayiOku(l, i, n); return r && r[1] >= 2000 && r[1] <= 2099 ? r : null; } };
      else if (ad === 'ad' || ad === 'metin') yerler[ad] = { t: 'metin', ad };
      else if (YER[ad]) yerler[ad] = { t: 'deger', ad, l: YER[ad].map(([v, k]) => [v, derle(k)]) };
      else throw new Error(`Parametre yok: ${ad}`);
    }
    return yerler[ad];
  }
  // Durum kümesi ilerletilir (konum → yakalananlar). Aynı konuma ikinci kez girilmez: geri izleme ve üstel dallanma yoktur
  const YOK = new Map();
  function yuru(d, l, once, n) {
    if (d.t === 'bos') return once; if (d.t === 'makro') return yuru(d.d, l, once, n);
    if (d.t === 'sira') { let m = once; for (const x of d.l) { m = yuru(x, l, m, n); if (!m.size) return m; } return m; }
    let cikti = YOK; const koy = (i, p) => { if (cikti === YOK) cikti = new Map(); if (!cikti.has(i)) cikti.set(i, p); }; // sözlerin çoğu daha ilk sözcükte elenir: eşleşme yoksa küme kurulmaz
    if (d.t === 'soz') { for (const [i, p] of once) if (i < n && d.f(l[i].k)) koy(i + 1, p); return cikti; }
    if (d.t === 'secim') { for (const x of d.l) { const m = yuru(x, l, once, n); if (m.size) for (const [i, p] of m) koy(i, p); } return cikti; }
    for (const [i, p] of once) {
      if (d.t === 'metin') { for (let j = i + 1; j <= n; j++) koy(j, { ...p, [d.ad]: [i, j] }); } else if (d.t === 'oku') { const r = d.oku(l, i, n); if (r) koy(r[0], { ...p, [d.ad]: r[1] }); } else for (const [v, x] of d.l) for (const j of yuru(x, l, new Map([[i, p]]), n).keys()) koy(j, { ...p, [d.ad]: v });
    }
    return cikti;
  }

  /* ============================ 3) Kayıt defteri ============================ */
  const GRUP = { dinleme: 'Dinleme ve Ses', kamera: 'Kamera, Göz Teması ve Gizlilik', hiz: 'Hız ve Prompter', gorunum: 'Görünüm ve Pencere', panel: 'Paneller ve Muhasebe Araçları', prova: 'Prova, Pano ve Dışa Aktarma', sistem: 'Şirket, Model ve Sistem' };
  const HER = ['masaustu', 'pwa']; const MASA = ['masaustu'];
  const KAPSAM = { APP: 'APP', WINDOWS: 'WINDOWS' }; const PLATFORM = { masaustu: 'electron', pwa: 'pwa' };
  const KAYIT = [];
  /* Her kaydın standart alanları: id, scope, action, target, aliases, negativeExamples, priority, risk, requiresConfirmation, platform, execute, verify.
   * Hedef, eylem, risk ve eş söyleyişler NIYET.BILGI'den, gerisi komutun kendi tanımından gelir: aynı bilgi iki yerde tutulmaz.
   * riskOf(p): "aç" güvenli, "kapat" yıkıcı olabilir · verify(u, p, sonuç): iş bittikten sonra uygulamanın GERÇEK durumu (u.durumu) */
  const komut = (id, grup, ad, { kapsam = KAPSAM.APP, dogrula, riskP, ...x }) => {
    if (!NIYET.BILGI[id]) throw new Error(`Niyet bilgisi yok: ${id}`); const [target, action, risk, es, ters, priority = 50] = NIYET.BILGI[id]; const k = { id, grup, ad, ortam: HER, kontrol: [], ...x };
    KAYIT.push(Object.assign(k, { scope: kapsam, action, target, aliases: [...k.ornek, ...es.map((e) => (Array.isArray(e) ? e[0] : e))], negativeExamples: ters, priority, risk, requiresConfirmation: !!k.onay, platform: k.ortam.map((o) => PLATFORM[o]), execute: k.calistir, verify: dogrula || ((u, p, r) => !!r && r.ok !== false), riskOf: riskP || (() => risk), es }));
  };
  // "... aç / kapat" çiftleri: { ac: true | false }
  const secili = (id, ad) => (u, p) => u.durumu.secili(id) === String(p[ad]); const sesAcik = (u, ad) => ['both', ad].includes(u.durumu.secili('audioSource'));
  const cift = (tr, en, ek = {}) => ({ tr: [[`(${tr}) {${ek.a || 'AC'}}`, { ac: true }], [`(${tr}) {${ek.k || 'KAPAT'}}`, { ac: false }], ...(ek.tr || [])], en: [[`{ON} (${en}) | (turn/switch)? (${en}) on`, { ac: true }], [`{OFF} (${en}) | (turn/switch)? (${en}) off`, { ac: false }], ...(ek.en || [])] });
  const anahtar = (id, grup, ad, tr, en, x) => komut(id, grup, ad, { ...cift(tr, en, x.kalip), ...x, dogrula: (u, p) => u.durumu.anahtar(id) === p.ac, calistir: (u, p) => u.anahtar(id, p.ac) });
  const panel = (id, ad, tr, en, ornek, kontrol, ek = {}) => komut(`panel.${id}`, 'panel', ad, { ...cift(tr, en, { a: 'GOSTER', k: 'GIZLE', ...ek }), ornek, kontrol, panel: id, dogrula: (u, p) => u.durumu.acik(id) === p.ac, calistir: (u, p) => u.panel(id, p.ac) });

  /* ---------- Dinleme ve Ses ---------- */
  komut('dinle.ac', 'dinleme', 'Dinlemeyi başlat', {
    tr: ['dinleme~ {AC} | dinleme~ (basla!/gec!/don! | devam (et!/ed!)?) | dinle! | canli? mulakat~ (baslat!/basla!)', 'devam (et!/ed!)?'], en: ['{ON} listening | (start/resume) (listening/interview) | continue listening', 'start/resume/continue'],
    ornek: ['Dinlemeyi aç', 'Dinlemeye devam et'], kontrol: ['listenBtn', 'gozDinleBtn'], dogrula: (u) => u.durumu.dinliyor(), calistir: (u) => u.dinle(true)
  });
  komut('dinle.dur', 'dinleme', 'Dinlemeyi durdur ya da duraklat', {
    tr: ['dinleme~ ({KAPAT} | birak!/bitir!/kes!/duraklat!/beklet! | ara ver!)', 'duraklat! | ara ver!'], en: ['{OFF} listening | (pause/stop) (listening/interview)', 'pause'],
    ornek: ['Dinlemeyi durdur', 'Dinlemeyi duraklat'], kontrol: ['listenBtn', 'gozDinleBtn'], dogrula: (u) => !u.durumu.dinliyor(), calistir: (u) => u.dinle(false)
  });
  komut('ses.mikrofon', 'dinleme', 'Mikrofonu aç / kapat', { ...cift('mikrofon~', 'microphone/mic', { tr: [['mikrofon~ sustur!', { ac: false }]], en: [['unmute', { ac: true }], ['mute (microphone/mic)?', { ac: false }]] }), ortam: MASA, ornek: ['Mikrofonu aç', 'Mikrofonu kapat'], kontrol: ['audioSource'], dogrula: (u, p) => sesAcik(u, 'mic') === p.ac, calistir: (u, p) => u.kanal('mic', p.ac) });
  komut('ses.sistem', 'dinleme', 'Sistem sesini aç / kapat', { ...cift('sistem~ ses~ | (gorusmeci~ | karsi taraf~) ses~', 'system (audio/sound)'), ortam: MASA, ornek: ['Sistem sesini aç', 'Sistem sesini kapat'], kontrol: ['audioSource'], dogrula: (u, p) => sesAcik(u, 'system') === p.ac, calistir: (u, p) => u.kanal('system', p.ac) });
  // Hangi ses dinlensin: ses kaynağı değişir ve yeni kaynak gerçekten dinlemeye başlayınca biter (zincirin sonraki adımı bunu bekler)
  komut('ses.kaynak', 'dinleme', 'Ses kaynağını seç', {
    tr: ['ses~ (kaynak~/kaynag~/kanal~) <kaynak> {YAP}? | (kaynak~/kaynag~/kanal~) <kaynak> {YAP}', '<kaynak> (gec!/don!/gecir!)', '(yalniz/yalnizca/sadece)? <kaynak> (de/da)? (kullan!/dinle!/duy!)',
      ['cift ses~ (kaynak~/kaynag~)? {YAP}', { kaynak: 'both' }], ['(yalniz/yalnizca/sadece) (beni | benim ses~ | kendi ses~) (dinle!/duy!/al!/kullan!)', { kaynak: 'mic' }],
      ['(yalniz/yalnizca/sadece)? (karsi taraf~ | gorusmeci~ | mulakatci~) (dinle!/duy!) | (yalniz/yalnizca/sadece) (karsi taraf~ | gorusmeci~ | mulakatci~) ses~ (dinle!/duy!/al!)', { kaynak: 'system' }],
      ['ikimiz~ (de/da/birden)? (dinle!/duy!) | (iki/cift) (ses~/kanal~/taraf~) (de/da/birden)? ({AC} | dinle!/duy!/kullan!/gec!)', { kaynak: 'both' }]],
    en: ['(set/use/switch)? audio (source/channel) to? <kaynak>', '(listen/switch) to? <kaynak> | use <kaynak>', ['listen to? only? me | only listen to me', { kaynak: 'mic' }], ['listen to? only? (interviewer | other side) | only listen to (interviewer | other side)', { kaynak: 'system' }], ['listen to? (us both | both of us | both sides)', { kaynak: 'both' }]],
    ortam: MASA, ornek: ['Ses kaynağını çift yap', 'Ses kaynağını sistem yap', 'Mikrofona geç', 'Sadece karşı tarafı dinle', 'İkimizi dinle'], kontrol: ['audioSource'], dogrula: secili('audioSource', 'kaynak'), calistir: (u, p) => u.sesKaynagi(p.kaynak)
  });
  komut('ses.yenile', 'dinleme', 'Sesi / bağlantıyı yenile (yeniden bağlan)', { tr: ['(ses~/mikrofon~) (baglanti~/akis~/aygit~)? (yenile!/onar!/duzelt!/tazele! | yeniden baglan!)', '(deepgram | ses | mikrofon)? baglanti~ (yenile!/onar!/duzelt!/tazele! | yeniden (kur!/baslat!)) | yeniden baglan!', '(mikrofon~? ses~ | mikrofon~ | karsi taraf~ ses~) (gitti/kesildi/koptu/gelmiyor/bozuldu/kayboldu)'], en: ['(refresh/repair/fix/restart) (audio/sound/microphone/connection)', 'reconnect (audio/sound)?', '(audio/sound) (is)? (gone/lost) | no sound'], ornek: ['Sesi yenile', 'Bağlantıyı yenile', 'Ses gitti'], kontrol: ['audioRefreshBtn', 'repairAudio'], dogrula: (u) => u.durumu.dinliyor(), calistir: (u) => u.sesYenile() });
  komut('ekran.tara', 'dinleme', 'Ekranı tara ve çöz', { tr: ['(tam? ekran~) (tara!/tarat!/coz!/oku! | analiz (et!/ed!)) | ekran~ tarama~ (yap!/baslat!)? | ekran (goruntu~/alinti~) al!? | ekrandaki soru~ (coz!/cevapla!/oku!)'], en: ['(scan/solve/read/analyze) screen | take (screenshot | screen shot)'], ortam: MASA, ornek: ['Ekranı tara', 'Ekran alıntısı al'], kontrol: ['studyoTam'], calistir: (u) => u.ekranTara() });
  komut('ekran.kirp', 'dinleme', 'Ekrandan alan kırp', { tr: ['(ekran~)? alan~ (kirp!/sec!) | ekran~ kirp! | kirpma arac~ ac!'], en: ['crop (screen/area)? | select area'], ortam: MASA, ornek: ['Ekrandan alan kırp'], kontrol: ['screenBtn', 'studyoKirp'], calistir: (u) => u.tikla('studyoKirp', { mesaj: 'Alanı fareyle seç.' }) });
  komut('cevap.ver', 'dinleme', 'Soruyu şimdi cevapla', { tr: ['(bunu/soru~)? cevapla! | soru~? cevap ver!'], en: ['answer (question/it)?'], ornek: ['Cevapla', 'Soruyu cevapla'], kontrol: ['askBtn'], calistir: (u) => u.cevapla() });
  komut('cevap.durdur', 'dinleme', 'Cevabı durdur', { tr: ['({CEVAP}/uretim~/yazma~/analiz~/okuma~) (durdur!/kes!/birak! | iptal (et!/ed!)?) | sesli okuma~ durdur!'], en: ['(stop/cancel) (answer/answering/generating/analysis/reading)'], ornek: ['Cevabı durdur'], kontrol: ['studyoDur', 'faturaDur', 'masrafDur'], calistir: (u) => u.durdur() });
  komut('cevap.yenile', 'dinleme', 'Son cevabı yeniden üret', { tr: ['{CEVAP} (yenile! | (yeniden/tekrar/bastan) (uret!/yaz!/hazirla!)) | (yeniden/tekrar/bastan) (uret!/cevapla!/yaz!) | (yeni/baska) cevap (uret!/yaz!/ver!)'], en: ['regenerate answer? | (refresh/redo) answer | new answer'], ornek: ['Cevabı yenile'], calistir: (u) => u.kart('Yeniden Üret', { mesaj: 'Cevap yeniden üretiliyor.' }) });
  komut('cevap.kisalt', 'dinleme', 'Daha kısa anlat', { tr: ['{CEVAP}? daha? kisa (anlat!/yaz!/soyle!/yap!/olsun | cevap ver!)? | {CEVAP}? {MIK} kisalt!'], en: ['shorten (answer/it)? | make it? shorter | shorter answer?'], ornek: ['Daha kısa anlat', 'Cevabı kısalt'], calistir: (u) => u.kart('Kısalt', { mesaj: 'Cevap kısaltılıyor.' }) });
  komut('cevap.detay', 'dinleme', 'Daha detaylı (teknik) anlat', { tr: ['{CEVAP}? daha? (detayli/ayrintili/uzun/teknik) (anlat!/yaz!/soyle!/yap!/olsun | cevap ver!) | {CEVAP}? {MIK} (detaylandir!/ayrintilandir!/uzat!) | (detay/ayrinti) ver!'], en: ['more detail/details/detailed/technical | (give/add) more details/detail'], ornek: ['Daha detaylı anlat'], calistir: (u) => u.kart('Teknik', { mesaj: 'Cevap ayrıntılandırılıyor.' }) });
  komut('cevap.ornek', 'dinleme', 'Örnekle (STAR / rakam) anlat', { tr: ['(ornek/rakam) (ver!/ekle!) | ornek~ (anlat!/acikla!) | {CEVAP} (ornek/rakam) ekle! | star (yapi~/yontem~) (anlat!/yaz!)'], en: ['(give/add) example/numbers | with example'], ornek: ['Örnek ver'], calistir: (u) => u.kart('+ STAR/Rakam', { mesaj: 'Örnekli cevap yazılıyor.' }) });
  komut('cevap.cevir', 'dinleme', 'Cevabı çevir (EN/TR)', { tr: ['{CEVAP} (turkceden/ingilizceden)? <hedef>? (cevir! | tercume (et!/ed!)) | {CEVAP} dil~ (cevir!/degistir!) | {CEVAP} <hedef> (yap!/yaz!/olsun)', '(turkceden/ingilizceden)? <hedef> (cevir! | tercume (et!/ed!))'], en: ['translate answer? (to/into)? <hedef>?'], ornek: ['Cevabı İngilizceye çevir', 'Cevabı çevir'], calistir: (u, p) => u.cevir(p.hedef) });
  komut('cevap.geri', 'dinleme', 'Cevabı geri al', { tr: ['{CEVAP} (geri al! | eski hal~ (getir!/don!/dondur!)) | onceki cevap~/cevab~ (don!/getir!)'], en: ['undo answer? | (previous/restore) answer'], ornek: ['Cevabı geri al'], calistir: (u) => u.kart('Geri al', { yok: 'Geri alınacak değişiklik yok.', mesaj: 'Önceki cevaba dönüldü.' }) });
  komut('cevap.dondur', 'dinleme', 'Cevabı dondur / çöz', { tr: [['{CEVAP} (dondur!/sabitle!)', { ac: true }], ['{CEVAP} (coz! | serbest birak!) | (dondurma~/sabitleme~) kaldir!', { ac: false }]], en: [['(freeze/pin) (answer/card)', { ac: true }], ['(unfreeze/unpin) (answer/card)', { ac: false }]], ornek: ['Cevabı dondur', 'Dondurmayı kaldır'], calistir: (u, p) => u.dondur(p.ac) });
  komut('cevap.duzenle', 'dinleme', 'Cevabı düzenlemeye aç', { tr: ['{CEVAP} duzenle!'], en: ['edit answer'], ornek: ['Cevabı düzenle'], calistir: (u) => u.kart('Düzenle', { mesaj: 'Cevabı düzelt, Kaydet’e bas.' }) });
  komut('duzenleme', 'dinleme', 'Açık düzenlemeyi kaydet / iptal et', { tr: [['duzenleme~ {KAYDET}', { d: 'Kaydet' }], ['duzenleme~ (iptal (et!/ed!)? | kapat! | birak!) | duzenlemekten vazgec!', { d: 'İptal' }]], en: [['save edit', { d: 'Kaydet' }], ['cancel edit', { d: 'İptal' }]], ornek: ['Düzenlemeyi kaydet', 'Düzenlemeyi iptal et'], calistir: (u, p) => u.duzenleme(p.d) });
  komut('duzeltme.sil', 'dinleme', 'Son cevabın kayıtlı düzeltmesini sil (onay ister)', { tr: ['kayitli duzeltme~ sil!'], en: ['delete saved (edit/correction)'], ornek: ['Kayıtlı düzeltmeyi sil'], onayAdi: ['sil'], onay: () => 'Bu sorunun kayıtlı düzeltmesi kalıcı hafızadan silinecek.', calistir: (u) => u.kart('Kaydı Sil', { cift: true, gorunur: true, yok: 'Bu cevabın kayıtlı düzeltmesi yok.' }) });
  komut('takip.sor', 'dinleme', 'Önerilen takip sorusunu cevapla', { tr: ['<sira> takip soru~ (cevapla!/sor!/hazirla!)'], en: ['answer <sira> follow up question?'], ornek: ['Birinci takip sorusunu cevapla'], calistir: (u, p) => u.takip(p.sira) });
  komut('cevap.sil', 'dinleme', 'Son cevap kartını sil', { tr: ['son (cevap~/cevab~/kart~) (sil!/kaldir!)'], en: ['delete last (answer/card)'], ornek: ['Son kartı sil'], onayAdi: ['sil'], calistir: (u) => u.kart('×', { mesaj: 'Son kart silindi.' }) });
  komut('dil', 'dinleme', 'Konuşma dilini seç', { tr: [['turkceden ingilizce~ (gec!/don!/gecir!/al!)?', { dil: 'en' }], ['ingilizceden turkce~ (gec!/don!/gecir!/al!)?', { dil: 'tr' }], ['konusma? dil~ degistir!', { dil: 'degis' }], '(dil~ | konusma dil~) <dil> {YAP}? | <dil> (mod~/dil~)? (gec!/don!) | <dil> dinle!', ['konusma? dil~ (otomatik/oto) {YAP}? | (otomatik/oto) dil~ (gec!/don!)?', { dil: 'multi' }]], en: ['(set/switch/change)? language to? <dil> | switch to? <dil> | speak <dil>', ['auto language | language auto', { dil: 'multi' }], ['(change/toggle) language', { dil: 'degis' }]], ornek: ['İngilizceye geç', 'Dili Türkçe yap', 'TR EN moduna geç', 'Dili değiştir'], kontrol: ['lang'], dogrula: (u, p) => p.dil === 'degis' || u.durumu.secili('lang') === p.dil, calistir: (u, p) => u.dil(p.dil) });
  komut('mod', 'dinleme', 'Cevap modunu seç', { tr: ['(cevap? mod~) <mod> {YAP}? | <mod> (mod~) (gec!/don!/sec!)'], en: ['(set/switch)? (answer)? mode to? <mod> | <mod> mode'], ornek: ['Modu STAR yap', 'Teknik moda geç'], kontrol: ['mode'], dogrula: secili('mode', 'mod'), calistir: (u, p) => u.sec('mode', p.mod, 'Mod') });
  anahtar('oto', 'dinleme', 'Otomatik cevabı aç / kapat', '(otomatik/oto) cevap~/cevab~/cevaplama~ | oto mod~', 'auto (answer/answers/mode)', { ornek: ['Otomatik cevabı aç', 'Otomatik cevabı kapat'], kontrol: ['autoBtn'] });
  komut('soru.uret', 'dinleme', 'Görüşmeciye sorulacak sorular', { tr: ['(sorularim~ | soracagim soru~ | (gorusmeci~/mulakatci~) (sorulacak)? soru~) ({GOSTER}/hazirla!/uret!/cikar!/oner!)? | soru (oner!/uret!/hazirla!) | sorulari guncelle!'], en: ['(suggest/show/prepare/update) questions'], ornek: ['Sorularımı hazırla'], kontrol: ['qGenBtn'], calistir: (u) => u.tikla('qGenBtn', { mesaj: 'Soruların hazırlanıyor.' }) });
  komut('ozet', 'dinleme', 'Görüşmeyi özetle', { tr: ['((gorusme~/mulakat~/sohbet~) ozetle! | (gorusme~/mulakat~)? ozet~ (cikar!/hazirla!/yaz!/goster!))'], en: ['summarize (interview/conversation)? | (interview)? summary'], ornek: ['Görüşmeyi özetle'], kontrol: ['summaryBtn'], calistir: (u) => u.tikla('summaryBtn', { mesaj: 'Özet hazırlanıyor.' }) });
  komut('tur2', 'dinleme', '2. tur raporu', { tr: ['(2/ikinci) tur (rapor~/hazirlik~/hazirlig~)? ({GOSTER}/hazirla!/cikar!)?'], en: ['second round report?'], ornek: ['İkinci tur raporunu hazırla'], kontrol: ['tur2Btn'], calistir: (u) => u.tikla('tur2Btn', { mesaj: '2. tur raporu hazırlanıyor.' }) });
  komut('sohbet.temizle', 'dinleme', 'Sohbeti temizle (onay ister)', { tr: ['(sohbet~/konusma~/ekran~/cevaplar~/hafiza~ | (sohbet/konusma/cevap) gecmis~) (temizle!/sifirla!/bosalt!/sil!)'], en: ['clear (chat/screen/history/conversation/answers)'], ornek: ['Sohbeti temizle'], kontrol: ['resetBtn'], onayAdi: ['temizle', 'sil'], onay: (p, u) => ('durumu' in u ? `${u.durumu.sirket() === 'Genel' ? 'Genel (şirketsiz)' : u.durumu.sirket()} cevap geçmişi silinecek.` : 'Bu şirketin cevap geçmişi silinecek.'), calistir: (u) => u.sohbetTemizle() });

  /* ---------- Kamera, Göz Teması ve Gizlilik ---------- */
  anahtar('kamera', 'kamera', 'Kamera modunu aç / kapat', 'kamera~ (mod~/gorunum~)?', 'camera mode?', { ortam: MASA, ornek: ['Kamera modunu aç', 'Kamera modunu kapat'], kontrol: ['camBtn'], kalip: { tr: [['kamera mod~ (gec!/gir!) | kamera modu | kamera~ alti~ hizala!', { ac: true }], ['kamera mod~ cik!', { ac: false }]] } });
  anahtar('goz', 'kamera', 'Göz temasını aç / kapat', '(goz temas~ | goz mod~) (mod~/serit~/serid~)? | serit~/serid~', 'eye contact (mode/strip)?', { ornek: ['Göz temasını aç', 'Göz temasını kapat', 'Normal görünüme dön'], kontrol: ['gozBtn', 'gozNormalBtn'], kalip: { tr: [['goz temas~ (mod~)? (gec!/gir!) | goz temasi modu?', { ac: true }], ['normal gorunum~ (gec!/don!) | (goz temas~ mod~? | serit~/serid~) cik!', { ac: false }]] } });
  anahtar('gizli', 'kamera', 'Ekran paylaşımı korumasını aç / kapat (kapatırken onay ister)', '(gizli/gizlilik) mod~ | (ekran? paylasim~ | gizlilik)? koruma~', '(privacy/stealth) mode | screen share protection', { ortam: MASA, ornek: ['Gizli modu aç', 'Gizli modu kapat'], kontrol: ['protectBtn'], kalip: { tr: [['gizli mod~ gec! | gizli mod', { ac: true }], ['gizli mod~ cik!', { ac: false }]] }, riskP: (p) => (p.ac === false ? 'yikici' : 'guvenli'), onayAdi: ['kapat', 'gizli'], onay: (p) => (p.ac ? '' : 'Pencere ekran paylaşımında görünür olacak.') });
  komut('pencere', 'kamera', 'Pencereyi gizle / göster', { tr: [['({PEN}) (gizle!/sakla!) | gizlen! | gizle!', { ac: false }], ['({PEN}) (goster!/ac! | geri? getir!) | gorun! | ortaya cik!', { ac: true }], ['goster! | geri gel!', { ac: true }]], en: [['hide (window/app/yourself)?', { ac: false }], ['show (window/app/yourself) | come back', { ac: true }]], ortam: MASA, ornek: ['Pencereyi gizle', 'Pencereyi göster'], kisayol: 'Ctrl+Shift+H', calistir: (u, p) => u.pencere(p.ac ? 'goster' : 'gizle', undefined, p.ac ? 'Pencere gösterildi.' : 'Pencere gizlendi. "Hey Copilot, göster" de ya da Ctrl+Shift+H.') });
  anahtar('tiklama', 'kamera', 'Tıklama geçişini aç / kapat', '(tiklama~/fare) (gecis~/gecirgenlik~/gecirgenlig~) | hayalet mod~', 'click through mode?', { ortam: MASA, ornek: ['Tıklama geçişini aç', 'Tıklama geçişini kapat'], kisayol: 'Ctrl+Shift+T', kalip: { tr: [['tiklama~ gecir!', { ac: true }]] } });

  /* ---------- Hız ve Prompter ---------- */
  komut('hiz.sec', 'hiz', 'Hızı yavaş, normal ya da hızlı yap', { tr: ['(tepki/cevap/konusma)? hiz~ <hizden>? <hiz> {YAP}? | <hiz> hiz~ {YAP} | <hizden>? <hiz> mod~? {YAP} | <hizden> <hiz>'], en: ['(set/change)? speed to? <hiz> | (go/switch to) <hiz>'], ornek: ['Hızı yavaşa al', 'Normalden yavaşa al', 'Yavaştan hızlıya geçir'], kontrol: ['paceSelect'], dogrula: secili('paceSelect', 'hiz'), calistir: (u, p) => u.sec('paceSelect', p.hiz) });
  komut('hiz.goreli', 'hiz', 'Biraz yavaşlat / hızlandır', { tr: [['hiz~? {MIK} (yavaslat!/yavasla!) | hiz~ {MIK} {AZALT} | {MIK} yavas (ol!/konus!/anlat!)?', { yon: -1 }], ['hiz~? {MIK} (hizlandir!/hizlan!) | hiz~ {MIK} {ARTIR} | {MIK} hizli (ol!/konus!/anlat!)?', { yon: 1 }]], en: [['slow down <miktar>? | slower | (decrease/reduce) speed', { yon: -1 }], ['speed up <miktar>? | faster | increase speed', { yon: 1 }]], ornek: ['Biraz yavaşlat', 'Biraz hızlandır'], kontrol: ['paceSelect'], calistir: (u, p) => u.hiz(p.yon) });
  anahtar('prompter', 'hiz', 'Prompter görünümünü aç / kapat', 'prompter~/teleprompter~/promter~/telepromter~/suflor~ (mod~/gorunum~)?', 'prompter/teleprompter', { ornek: ['Prompterı aç', 'Prompterı kapat'], kontrol: ['tpBtn'] });
  const YUKARI = { yon: -1 }; const ASAGI = { yon: 1 };
  komut('kaydir', 'hiz', 'Aşağı / yukarı kaydır', { tr: [['({CEVAP}/prompter~/metin~/metn~/yazi~/panel~/liste~) {MIK} (asagi/asagiya) dogru? (kaydir!/in!/al!/cek!)', ASAGI], ['({CEVAP}/prompter~/metin~/metn~/yazi~/panel~/liste~) {MIK} (yukari/yukariya) dogru? (kaydir!/cik!/al!/cek!)', YUKARI], ['{MIK} (asagi/asagiya) dogru? (kaydir!/in!/al!/cek!)?', ASAGI], ['{MIK} (yukari/yukariya) dogru? (kaydir!/cik!/al!/cek!)?', YUKARI]], en: [['scroll down | page down', ASAGI], ['scroll up | page up', YUKARI], ['scroll (answer/prompter) down', ASAGI], ['scroll (answer/prompter) up', YUKARI]], ornek: ['Cevabı aşağı kaydır', 'Cevabı yukarı kaydır'], kisayol: 'Ctrl+Shift+↑/↓', calistir: (u, p) => u.kaydir(p.yon) });
  komut('kaydir.uc', 'hiz', 'Başa sar / sona git', { tr: [['({CEVAP}/prompter~/metin~/metn~)? basa (sar!/don!/al!/git!/gid!) | ({CEVAP}/prompter~/metin~/metn~) (basina/basa) (don!/git!/gid!/cik!)', { yon: -1 }], ['({CEVAP}/prompter~/metin~/metn~)? sona (git!/gid!/in!/sar!) | ({CEVAP}/prompter~/metin~/metn~) (sonuna/sona) (git!/gid!/in!)', { yon: 1 }], ['en (basa/uste) (git!/gid!/cik!/don!)?', { yon: -1 }], ['en (alta/sona) (git!/gid!/in!)?', { yon: 1 }]], en: [['rewind | (go/back)? to (top/start)', { yon: -1 }], ['go to (bottom/end)', { yon: 1 }]], ornek: ['Başa sar', 'Sona git'], calistir: (u, p) => u.uc(p.yon) });

  /* ---------- Görünüm ve Pencere ---------- */
  komut('opaklik.ayarla', 'gorunum', 'Opaklığı yüzdeyle ayarla', { tr: ['({OPAK}) <yuzde> (yap!/ayarla!/getir!/al!/olsun)? | ({OPAK}) <yuzdeye> (cikar!/cek!/{ARTIR}/{AZALT}) | <yuzde> ({OPAK})', ['({SAYDAM}) <yuzde> (yap!/ayarla!/getir!/al!/olsun)? | ({SAYDAM}) <yuzdeye> (cikar!/cek!/{ARTIR}/{AZALT})', { ters: true }], ['({OPAK}) (tam/tamamen/full) (yap!/ac!/olsun)?', { yuzde: 100 }], ['({OPAK}) yariya (indir!/dusur!/cek!/al!)', { yuzde: 50 }]], en: ['(set)? opacity to? <yuzde>', ['(set)? transparency to? <yuzde>', { ters: true }]], ortam: MASA, ornek: ['Opaklığı yüzde 70 yap'], kontrol: ['opaklikBtn', 'opacitySlider'], param: (p) => ({ yuzde: p.ters ? 100 - p.yuzde : p.yuzde }), calistir: (u, p) => u.opaklik(p.yuzde) });
  komut('opaklik.goreli', 'gorunum', 'Opaklığı artır / azalt', { tr: [['({OPAK}) (<kadar> | {MIK}) {ARTIR} | ({SAYDAM}) (<kadar> | {MIK}) {AZALT} | {MIK} opak (yap!/olsun) | <miktar>? daha opak', { yon: 1 }], ['({OPAK}) (<kadar> | {MIK}) {AZALT} | ({SAYDAM}) (<kadar> | {MIK}) {ARTIR} | ({PEN}) {MIK} (saydamlastir!/seffaflastir!) | {MIK} (saydam/seffaf) (yap!/olsun) | <miktar>? daha (saydam/seffaf)', { yon: -1 }]], en: [['increase opacity (by? <kadar>)? | (decrease/reduce) transparency', { yon: 1 }], ['(decrease/reduce/lower) opacity (by? <kadar>)? | increase transparency', { yon: -1 }]], ortam: MASA, ornek: ['Opaklığı artır', 'Opaklığı biraz azalt', 'Opaklığı yüzde 20 azalt'], kontrol: ['opacitySlider'], calistir: (u, p) => u.opaklik(null, p.yon * (p.kadar || { az: 5, cok: 20 }[p.miktar] || 10)) });
  komut('yazi.goreli', 'gorunum', 'Yazıyı büyüt / küçült', { tr: [['({YAZI}) (<kadar> (piksel/px/punto/kademe)? | {MIK}) {ARTIR}', { yon: 1 }], ['({YAZI}) (<kadar> (piksel/px/punto/kademe)? | {MIK}) {AZALT}', { yon: -1 }]], en: [['(bigger/larger) ({FONT}) | (increase/enlarge) ({FONT}) | make text (bigger/larger)', { yon: 1 }], ['smaller ({FONT}) | (decrease/reduce) ({FONT}) | make text smaller', { yon: -1 }]], ornek: ['Yazıyı büyüt', 'Yazıyı küçült'], kontrol: ['fontSizeSelect'], calistir: (u, p) => u.yazi(null, p.yon * (p.kadar || 1)) });
  komut('yazi.ayarla', 'gorunum', 'Yazı boyutunu ayarla ya da sıfırla', { tr: [['({YAZI}) (sifirla! | (normal~/varsayilan~) {YAP}?)', { sayi: 13 }], '({YAZI}) <sayi> (piksel/px/punto)? (yap!/ayarla!/getir!/al!/olsun)? | ({YAZI}) <yuzdeye> (piksel/px/punto)? (cikar!/cek!/{ARTIR}/{AZALT})'], en: [['reset ({FONT})', { sayi: 13 }], '(set)? ({FONT}) to? <sayi>'], ornek: ['Yazı boyutunu sıfırla', 'Yazı boyutunu 15 yap'], kontrol: ['fontSizeSelect'], param: (p) => ({ sayi: p.sayi === undefined ? p.yuzde : p.sayi }), calistir: (u, p) => u.yazi(p.sayi) });
  // Komut paleti (renderer/palet.js): defterin klavye ve dokunma yüzü. Yazılan söz de bu motora gelir; palet kendi başına iş yapmaz
  komut('palet', 'gorunum', 'Komut paletini aç / kapat', { ...cift('komut~? palet~ | komut arama~ (kutu~/cubuk~/cubug~)?', 'command (palette/bar/search)'), ornek: ['Komut paletini aç', 'Komut paletini kapat'], kisayol: 'Ctrl+K', kontrol: ['paletBtn'], dogrula: (u, p) => u.durumu.palet() === p.ac, calistir: (u, p) => u.palet(p.ac) });

  /* ---------- Paneller ve muhasebe araçları ---------- */
  komut('panel.canli', 'panel', 'Ana menüye / canlı mülakat ekranına dön', { tr: ['(canli mulakat~ | (mulakat/ana) ekran~) (ekran~/panel~)? {GOSTER} | ana (menu~/gorunum~) {GOSTER} | (butun/tum/acik)? paneller~ {GIZLE}'], en: ['(go/back)? to? (live interview | main (screen/menu)) | close (all)? panels'], ornek: ['Canlı mülakata dön', 'Ana menüye dön', 'Panelleri kapat'], kontrol: ['canliBtn', 'anaMenuBtn'], dogrula: (u) => u.durumu.panel() === '', calistir: (u) => u.panel('canli', true) });
  panel('studyo', 'Stüdyo', '(ekran/finans)? studyo~ panel~?', '(finance)? studio', ['Stüdyoyu aç', 'Stüdyoyu kapat'], ['studyoBtn', 'studyoKapat']);
  panel('beyan', 'Beyanname', '(beyan~/beyanname~) (panel~/ekran~/bolum~/motor~)?', 'tax returns? panel? | declarations', ['Beyannameyi aç', 'Beyannameyi kapat'], ['beyanBtn', 'beyanKapat']);
  panel('prova', 'Prova', 'mulakat? (prova/provayi/provaya/provasi/provasini/provasina/provadan) (mod~/panel~/ekran~)?', 'practice mode?', ['Provayı aç', 'Provayı kapat'], ['provaBtn'], { tr: [['prova~ (baslat!/basla! | yap!)', { ac: true }]] });
  komut('panel.masraf', 'panel', 'Masraf fişi modu', {
    ...cift('personel? (masraf~/harcama~) (fis~/fisler~)? (mod~/panel~/ekran~/bolum~/liste~) | personel? (masraf~/harcama~) (fis~/fisler~) | personel? (masraflar~/harcamalar~)', 'expense (mode/panel/receipts)', { a: 'GOSTER', k: 'GIZLE' }),
    ornek: ['Masraf fişi modunu aç', 'Masraf modunu kapat'], kontrol: ['masrafBtn', 'masrafKapat', 'masrafFisSekme'], panel: 'masraf', dogrula: (u, p) => (p.ac ? u.durumu.masraf() === 'fis' : !u.durumu.acik('masraf')), calistir: (u, p) => (p.ac ? u.masraf('fis') : u.panel('masraf', false))
  });
  komut('masraf.yukle', 'panel', 'Masraf fişi yükle (fotoğraf ya da PDF)', { tr: ['personel? (masraf~/harcama~) (fis~/belge~/fatura~/makbuz~)? (foto~/fotograf~/gorsel~/resim~/pdf~)? ({YUKLE} | tara!/cek!/oku!)'], en: ['(upload/add/scan) expense (receipt/receipts)?'], ornek: ['Masraf fişi yükle'], kontrol: ['masrafYukleBtn', 'masrafDosya'], panel: 'masraf', calistir: (u) => u.dosya('masraf') });
  komut('masraf.sekme', 'panel', 'Seyahat ve avans dosyası, masraf panosu, gider politikası', { tr: ['<masrafyer> {GOSTER}', ['yeni? (seyahat/gorev/avans) dosya~ (olustur!/ekle!/hazirla!)', { masrafyer: 'seyahat' }]], en: ['(open/show) <masrafyer>', ['(new/create) travel file', { masrafyer: 'seyahat' }]], ornek: ['Seyahat dosyası aç', 'Masraf panosunu göster', 'Masraf politikasını aç'], kontrol: ['masrafSeyahatSekme', 'masrafPanoSekme', 'masrafPolitikaSekme'], panel: 'masraf', dogrula: (u, p) => u.durumu.masraf() === p.masrafyer, calistir: (u, p) => u.masraf(p.masrafyer) });
  panel('mevzuat', 'Mevzuat takibi', '(resmi~)? mevzuat~ (panel~/ekran~/sekme~/bolum~/takip~/takib~/duyuru~)? | resmi gazete~ | vergi duyuru~', 'regulations panel?', ['Mevzuatı aç', 'Mevzuatı kapat'], ['mevzuatBtn', 'mevzuatKapat']);
  komut('modul', 'panel', 'Alt sekmeyi aç: takvim, kapanış listesi, mükellef panosu, ajanda, mutabakat, sözleşme, mizan farkı, mali tablolar, hesaplayıcı, nakit akışı, yaşlandırma, asistan, banka, toplu XML, telefondan al, başvurular, teklif, terim kartları', { tr: ['<modul> {GOSTER}'], en: ['{ON} <modul>'], ornek: ['Hesaplayıcıyı aç', 'Vergi takvimini göster', 'Başvuru panosunu aç', 'Banka ekstresini aç', 'Mükellef panosunu aç', 'Nakit akışını göster', 'Teklif karşılaştırmayı aç', 'Ajandayı aç', 'Terim kartlarını aç', 'Yaşlandırma raporunu aç', 'Mizan farkını aç', 'Mali tabloları aç'], calistir: (u, p) => u.modul(p.modul) });
  // Asistan (renderer/asistan.js): günlük brifing ve kayıtlar arasında doğal dille sorgu. İkisi de yereldir; soru metni zincire bölünmez
  komut('kopyala.ozet', 'panel', 'Alt sekmenin özetini kopyala: ajanda, yaşlandırma, mizan farkı, mali tablo; tahsilat hatırlatma metni', { tr: [['ajanda~ (pano~)? kopyala!', { d: 'ajanda' }], ['yaslandirma~ (ozet~)? (pano~)? kopyala!', { d: 'yaslandirma' }],
    ['(tahsilat~)? hatirlatma~ (metin~/metn~/mesaj~/yazi~)? (pano~)? kopyala!', { d: 'hatirlatma', ton: '' }], ['(nazik/ilk) (tahsilat~)? hatirlatma~ (metin~/metn~/mesaj~/yazi~)? (pano~)? kopyala!', { d: 'hatirlatma', ton: 'nazik' }], ['ikinci (tahsilat~)? hatirlatma~ (metin~/metn~/mesaj~/yazi~)? (pano~)? kopyala!', { d: 'hatirlatma', ton: 'ikinci' }], ['son (tahsilat~)? hatirlatma~ (metin~/metn~/mesaj~/yazi~)? (pano~)? kopyala!', { d: 'hatirlatma', ton: 'son' }], ['(mizan~ fark~ | degisim~) (ozet~)? (pano~)? kopyala!', { d: 'mizanfark' }], ['mali tablo~ (ozet~)? (pano~)? kopyala!', { d: 'malitablo' }]], en: [['copy the? agenda', { d: 'ajanda' }], ['copy the? aging summary', { d: 'yaslandirma' }], ['copy the? (variance/comparison) summary', { d: 'mizanfark' }], ['copy the? financial statements? summary', { d: 'malitablo' }], ['copy the? (payment/collection)? reminder', { d: 'hatirlatma', ton: '' }]], ornek: ['Ajandayı kopyala', 'Yaşlandırma özetini kopyala', 'Mizan farkı özetini kopyala', 'Mali tablo özetini kopyala', 'Hatırlatma metnini kopyala', 'İkinci hatırlatmayı kopyala'], calistir: (u, p) => u.altIs('kopyala', p.d, p.ton || '') });
  komut('alt.kapat', 'panel', 'Yüklü dosyayı ya da mizanı kapat (yaşlandırma, mizan farkı, mali tablolar); mali tablolarda yalnız önceki dönemi kaldır', { tr: [['yuklu? (dosya~/ekstre~/mizan~) (kapat!/kapa!/bosalt!)', { d: '' }], ['(onceki/gecen/eski) donem~ (mizan~)? (kaldir!/kapat!/kapa!/cikar!) | karsilastirma~ (kaldir!/kapat!/kapa!)', { d: 'onceki' }]], en: [['(close/unload) the? loaded (file/statement | trial balance)', { d: '' }], ['remove the? (previous/prior) period', { d: 'onceki' }]], ornek: ['Dosyayı kapat', 'Mizanları kapat', 'Önceki dönemi kaldır'], calistir: (u, p) => u.altIs(p.d === 'onceki' ? 'onceki' : 'kapat') });
  komut('mali.sinifla', 'panel', 'Mali tablolarda ters bakiyeli alt hesapları karşı hesaba aktar / olduğu gibi göster', { tr: [['(ters bakiye~ (alt hesap~)? | ters bakiyeli (alt)? hesap~) (aktar!/tasi!) | yeniden siniflandir! | (yeniden)? siniflandirma~ (ac!/yap!/uygula!)', { ac: true }], ['(ters bakiye~ aktarim~ | (yeniden)? siniflandirma~) (kapat!/kapa!/kaldir! | iptal et!) | ters bakiye~ oldugu gibi (goster!/birak!/kalsin)', { ac: false }]], en: [['reclassify (reverse)? balances?', { ac: true }], ['(undo/disable) reclassification', { ac: false }]], ornek: ['Ters bakiyeleri aktar', 'Yeniden sınıflandırmayı kapat'], calistir: (u, p) => u.maliSinifla(p.ac) });
  komut('nakit.aktar', 'panel', 'Yaşlandırmadaki vadesi gelmemiş tutarı nakit planına aktar', { tr: ['(yaslandirma~/alacak~/borc~)? nakit plan~ (aktar!/gonder!)'], en: ['(send/transfer) (aging/receivables)? to the? cash (plan/flow)'], ornek: ['Nakit planına aktar'], calistir: (u) => u.altIs('aktar') });
  komut('brifing', 'panel', 'Günlük brifing: bugün dikkat isteyen işler', { tr: ['bugun (ne/neler) var | (gunluk/bugunku) (brifing~/isler~) (oku!/goster!/getir!/soyle!)? | brifing~ (oku!/goster!/getir!/ver!)'], en: ['daily briefing | what is due today'], ornek: ['Bugün ne var', 'Günlük brifingi oku'], calistir: (u) => u.brifing() });
  komut('sorgu', 'panel', 'Asistana sor: masraf, beyan, başvuru ve teklif kayıtlarında sorgu', { tr: ['asistan~ sor! <metin> | (kayitlarda/kayitlari) (ara!/sorgula!) <metin>'], en: ['ask (the)? assistant <metin> | query records <metin>'], ornek: ['Asistana sor Kaya Tekstil kasım yemek giderleri toplamı'], param: (p) => { const m = metinParam(p); return m && m.metin ? m : null; }, dikte: true, calistir: (u, p) => u.sorgu(p.metin) });
  // Kalıplar yalnız örnek sözler içindir; sayıları ve hesabı hizli_hesap.js cozumle() okur (kalipCoz'un başında), böylece "100 bin 9/10" tek sayı sanılmaz
  komut('hesap', 'panel', 'Hızlı hesap: brüt–net, KDV, tevkifat, iskonto, komisyon, döviz', { tr: ['<sayi> bin lira? (brutun neti | netin brutu | brut net | kdv dahil | kdv haric | yuzde 10 iskonto | yuzde 2 komisyon | onda dokuz tevkifat | dolar kac tl)'], en: ['<sayi> bin brut to net'], ornek: ['65 bin brütün neti', '100 bin 9/10 tevkifat', '50 bin netin brütü', '1000 dolar kaç TL'], calistir: (u, p) => u.hesapla(p.metin) });
  komut('mevzuat.kritik', 'panel', 'Kritik mevzuat duyurularını tara', { tr: ['kritik (mevzuat~/duyuru~/vergi) duyuru~? (tara!/ara! | kontrol (et!/ed!))'], en: ['scan critical regulations'], ornek: ['Kritik mevzuatı tara'], kontrol: ['mevzuatKritikBtn'], panel: 'mevzuat', calistir: (u) => u.mevzuat('mevzuatKritikBtn', 'Kritik tarama başladı.') });
  komut('mevzuat.haftalik', 'panel', 'Haftalık mevzuat özetini hazırla', { tr: ['haftalik (mevzuat~/vergi) ozet~? (tara!/hazirla!/olustur!/cikar!)'], en: ['weekly regulation summary'], ornek: ['Haftalık mevzuat özetini hazırla'], kontrol: ['mevzuatHaftalikBtn'], panel: 'mevzuat', calistir: (u) => u.mevzuat('mevzuatHaftalikBtn', 'Haftalık özet hazırlanıyor.') });
  panel('notlar', 'Notlar', 'notlar~ | not panel~ | hizli not~ | kopya kart~', 'notes', ['Notları aç', 'Notları kapat'], ['notesBtn']);
  panel('ayarlar', 'Ayarlar', 'ayar~ (panel~/ekran~/sayfa~)?', 'settings', ['Ayarları aç', 'Ayarları kapat'], ['settingsBtn']);
  panel('gecikme', 'Gecikme paneli', 'gecikme~ (panel~/pano~/ekran~)?', 'latency panel?', ['Gecikme panelini aç', 'Gecikme panelini kapat'], ['latCloseBtn']);
  komut('bolum', 'panel', 'KDV-2, kapanış, VUK–TFRS ve diğer açılır bölümler', { tr: [['<bolum> {GOSTER} | <bolum>', { ac: true }], ['<bolum> {GIZLE}', { ac: false }]], en: [['{ON} <bolum>', { ac: true }], ['{OFF} <bolum>', { ac: false }]], ornek: ['KDV-2 mutabakatını aç', 'Dönem sonu kapanışı aç', 'VUK TFRS farkını aç', 'Finans şablonlarını aç', 'Beyanname kataloğunu aç', 'Telaffuz kartını aç'], kontrol: ['beyanKatalog', 'telaffuzKarti', 'kaliplar', 'kimlikKutu'], dogrula: (u, p) => u.durumu.bolum(p.bolum) === p.ac, calistir: (u, p) => u.bolum(p.bolum, p.ac) });
  komut('dosya', 'panel', 'Dosya seçiciyi aç: XML, fatura görseli, mizan/muavin, denetim, yedek; alt sekmelerde cari ekstre, mizanlar, banka ekstresi, toplu XML, mutabakat', { tr: ['<dosya> {YUKLE}', ['(excel~/csv~) dosya~? denetle!', { dosya: 'denetim' }]], en: ['(upload/load/import/choose) <dosya>', ['restore backup', { dosya: 'yedek' }]], ornek: ['XML yükle', 'Fatura görseli yükle', 'Mizan yükle', 'Muavin yükle', 'Excel dosyasını denetle', 'Yedekten geri yükle', 'Cari ekstre yükle', 'Önceki dönem mizanını yükle', 'Cari dönem mizanını yükle', 'Mali tablo için mizan yükle', 'Mali tablo için önceki dönem mizanını yükle', 'Banka ekstresi yükle', 'Toplu XML yükle', 'Bizim muavini yükle', 'Karşı taraf ekstresini yükle'], kontrol: ['xmlBtn', 'xmlDosya', 'studyoGorselBtn', 'studyoGorsel', 'beyanDosyaBtn', 'beyanDosya', 'studyoDosyaBtn', 'studyoDosya', 'yedekImportBtn', 'yedekFile'], calistir: (u, p) => u.dosya(p.dosya) });
  komut('fatura.isle', 'panel', 'Faturayı işle (görsel yüklüyse onu, değilse ekranı okur)', { tr: [['(alis/gelen/satici/tedarikci) fatura~ (isle!/oku!/muhasebelestir!)', { yon: 'alis' }], ['(satis/giden/musteri) fatura~ (isle!/oku!/muhasebelestir!)', { yon: 'satis' }], '(ekrandaki/gorseldeki/yuklenen)? (fatura~/makbuz~/belge~) (muhasebe/yevmiye)? (kayit~/kayd~/fis~/yevmiye~) (yap!/cikar!/olustur!/hazirla!) | (muhasebe/yevmiye) (kayit~/kayd~/fis~) cikar!', '(ekrandaki/gorseldeki/yuklenen)? (fatura~/belge~) (isle!/oku!/muhasebelestir!) | (ekrandaki/gorseldeki/yuklenen)? fatura~ {KAYDET} | (ekrandaki/gorseldeki/yuklenen) belge~ {KAYDET}'], en: ['(process/read) invoice'], ornek: ['Faturayı işle'], kontrol: ['faturaBtn'], calistir: (u, p) => (p.yon ? u.fatura(p.yon) : u.fatura()) });
  komut('fis.hesapla', 'panel', 'Fişi yeniden hesapla', { tr: ['(fatura~? fis~ | fatura~) (yeniden/tekrar)? hesapla! | (duzelt! ve?)? (yeniden/tekrar) hesapla!'], en: ['recalculate (entry)?'], ornek: ['Fişi hesapla'], calistir: (u) => u.fisHesapla() });
  komut('kur.onay', 'panel', 'Vergi kurunu onayla', { tr: ['(vergi)? kur~ (onayla!/dogrula!/dogru | kabul (et!/ed!)) | vergi kur~ onay~ (ver!)? | vergi? (kurla/kuruyla) hesapla!'], en: ['(confirm/accept) (tax)? (exchange)? rate'], ornek: ['Vergi kurunu onayla'], calistir: (u) => u.arac(/doğru, bununla hesapla$/, { yok: 'Onay bekleyen vergi kuru yok.', mesaj: 'Vergi kuru onaylandı, fiş hesaplandı.' }) });
  komut('xml.belge', 'panel', 'Listedeki XML belgesini aç / çıkar', { tr: [['(listedeki <sira> | <sira> (xml~/listedeki)) (belge~/fatura~)? ac!', { d: 'ac' }], ['(listedeki <sira> | <sira> (xml~/listedeki)) (belge~/fatura~)? (cikar!/kaldir!/sil!) | (belge~/fatura~) listeden (cikar!/kaldir!/sil!)', { d: 'cikar' }], ['(onceki/mukerrer) (belge~/fatura~) ac! | oncekini ac!', { d: 'onceki' }]], en: [['open <sira> xml (document/invoice)?', { d: 'ac' }], ['remove <sira> xml (document/invoice)?', { d: 'cikar' }]], ornek: ['Listedeki birinci belgeyi aç', 'İkinci XML belgesini çıkar', 'Önceki belgeyi aç'], calistir: (u, p) => u.belge(p.d, p.sira) });
  komut('gorsel.kaldir', 'panel', 'Yüklenen görseli kaldır', { tr: ['yuklenen? (gorsel~/resim~/resm~/fotograf~) (kaldir!/sil!/cikar!)'], en: ['remove (image/photo)'], ornek: ['Görseli kaldır'], calistir: (u) => u.arac(/^Görseli kaldır$/, { panel: 'studyo', yok: 'Yüklü görsel yok.', mesaj: 'Görsel kaldırıldı.' }) });
  komut('python', 'panel', 'Hesabı Python ile doğrula', { tr: ['(hesap~/hesab~/sonuc~/bunu)? (python~/payton~/paytin~) ile? (dogrula! | kontrol (et!/ed!))'], en: ['(verify/check) with python'], ornek: ['Python ile doğrula'], calistir: (u) => u.arac(/^Python ile doğrula$/, { panel: 'studyo', yok: 'Doğrulanacak hesap yok. Önce bir şablonu hesapla.', mesaj: 'Python ile doğrulanıyor.' }) });
  komut('fis.doldur', 'panel', 'Fişi ekrandaki programda göster / doldur (başına "Windows" denir)', { tr: ['(fis~/yevmiye~/kayit~/kayd~) (ekran~/excel~/program~) (goster!/doldur!/yaz!/gir!) | fis~ doldur!'], en: ['fill (entry)? (on)? screen'], ortam: MASA, kapsam: KAPSAM.WINDOWS, ornek: ['Windows, fişi ekranda göster', 'Windows, fişi doldur'], calistir: (u, p, a) => u.fisDoldur((a && a.soz) || '') }); // a.soz: ön ekiyle birlikte söylenen söz; ana süreç yeniden denetler
  komut('fatura.yon', 'panel', 'Fatura yönünü seç', { tr: ['(fatura/xml)? yon~ <yon> {YAP}?'], en: ['(set)? invoice direction to? <yon>'], ornek: ['Fatura yönünü alış yap'], kontrol: ['xmlYon'], dogrula: secili('xmlYon', 'yon'), calistir: (u, p) => u.sec('xmlYon', p.yon, 'Yön') });
  komut('beyan.donem', 'panel', 'Beyanname dönemini seç', { tr: ['beyanname~? donem~ (<ay> <yil>? | <yil>) {YAP}? | <ay> <yil>? (donem~/ay~) {YAP} | <ay> <yil> {YAP}? | yil~ <yil> {YAP}? | <yil> (yil~/donem~) {YAP}'], en: ['(set)? period to? (<ay> <yil>? | <yil>)'], ornek: ['Dönemi 2027 yap', 'Dönemi Aralık 2026 yap'], kontrol: ['beyanAy', 'beyanYil'], dogrula: (u, p) => (!p.ay || u.durumu.secili('beyanAy') === String(p.ay)) && (!p.yil || u.durumu.secili('beyanYil') === String(p.yil)), calistir: (u, p) => u.donem(p.ay, p.yil) });
  komut('beyan.secim', 'panel', 'Mükellef türü ve mizan kapsamı', { tr: ['(mukellef/isletme)? tur~ <mukellef> {YAP}? | (mizan)? kapsam~ <kapsam> {YAP}?'], en: ['taxpayer type <mukellef> | scope <kapsam>'], ornek: ['Mükellef türünü şahıs yap', 'Mizan kapsamını kümülatif yap'], kontrol: ['beyanTur', 'beyanKapsam'], calistir: (u, p) => (p.mukellef ? u.sec('beyanTur', p.mukellef, 'Tür') : u.sec('beyanKapsam', p.kapsam, 'Kapsam')) });
  komut('kv.oran', 'panel', 'Kurumlar vergisi oranını seç', { tr: ['({KV} | kurumlar vergi~ | vergi oran~) (<yuzde> | <kvtur>) {YAP}?'], en: ['(set)? corporate tax rate to? (<yuzde> | <kvtur>)'], ornek: ['Kurumlar vergisi oranını yüzde 25 yap', 'KV oranını yüzde 12,5 yap'], calistir: (u, p) => u.kvOran(p.yuzde, p.kvtur) });
  komut('kv.haric', 'panel', 'Kapsam dışı üretim sorusunu yanıtla', { tr: [['kapsam disi uretim~ (hayir/degil/yok)', { ac: false }], ['kapsam disi uretim~ (evet/var)', { ac: true }]], en: [['excluded production no', { ac: false }], ['excluded production yes', { ac: true }]], ornek: ['Kapsam dışı üretim hayır', 'Kapsam dışı üretim evet'], calistir: (u, p) => u.form('vuk', 'Kapsam dışı üretim mi?', p.ac ? 'evet' : 'hayir', { yok: 'Bu soru yalnız 2027 ve sonrası üretim oranında sorulur.' }) });
  komut('beyan.oneri', 'panel', 'Beyanname önerisini yaz', { tr: ['<sira>? oneri~ (yaz!/uygula!/kullan!)'], en: ['(write/apply) <sira>? suggestion'], ornek: ['Öneriyi yaz', 'İkinci öneriyi yaz'], calistir: (u, p) => u.oneri(p.sira) });
  komut('beyan.katalog', 'panel', `Beyannameyi listeye ekle ve aç / listeden çıkar (katalogdaki ${YER.beyan.length} beyanname)`, { tr: [['<beyan> (beyanname~/bildirim~) (listeye? ekle! | {GOSTER})', { ac: true }], ['<beyan> (beyanname~/bildirim~) listeden? (cikar!/sil!/{GIZLE})', { ac: false }]], en: [['(add/open) <beyan> return', { ac: true }], ['(remove/close) <beyan> return', { ac: false }]], ornek: ['KDV beyannamesini aç', 'Muhtasar beyannamesini aç', 'Damga vergisi beyannamesini ekle', 'Konaklama beyannamesini çıkar'], calistir: (u, p) => u.beyanname(p.beyan, p.ac) });
  komut('beyan.bolum', 'panel', 'Beyannamenin eksik bilgi, taslak tablo, doldurma rehberi ya da fiş bölümü', { tr: [['<beyan> beyanname~? <beyanbolum> {GOSTER}', { ac: true }], ['<beyan> beyanname~? <beyanbolum> {GIZLE}', { ac: false }]], en: [['(show/open) <beyan> return? <beyanbolum>', { ac: true }], ['(hide/close) <beyan> return? <beyanbolum>', { ac: false }]], ornek: ['KDV taslak tablosunu aç', 'Muhtasar eksik bilgilerini aç', 'Geçici vergi doldurma rehberini aç'], calistir: (u, p) => u.beyanname(p.beyan, p.ac, p.beyanbolum) });
  komut('beyan.sifir', 'panel', 'Boş tutarlara sıfır yaz', { tr: ['(<beyan> beyanname~?)? bos (tutar~/alan~) (sifir yaz! | sifirla!)'], en: ['set empty (<beyan>)? amounts to? zero'], ornek: ['KDV boş tutarlarına sıfır yaz'], calistir: (u, p) => u.beyanSifir(p.beyan) });
  komut('form.sec', 'panel', 'Dönem sonu formundaki seçim: yöntem, karşı hesap, kapanma yılı, kâr beklentisi, mahsup hakkı', {
    tr: [['(<sira> kalem~)? yontem~ (gun~/gunluk) esas~? {YAP}?', { b: 'kapanis', e: 'Yöntem', d: 'gun' }], ['(<sira> kalem~)? yontem~ (ay~/aylik) esas~? {YAP}?', { b: 'kapanis', e: 'Yöntem', d: 'ay' }], ['(<sira> kalem~)? gider (hesab~/hesap~) <sayi> {YAP}?', { b: 'kapanis', e: 'Gider hesabı' }], ['(<sira> kalem~)? gelir (hesab~/hesap~) <sayi> {YAP}?', { b: 'kapanis', e: 'Gelir hesabı' }],
      ['(farkin? (kapanacagi/kapanma) yil~) <yil> {YAP}?', { b: 'vuk', e: 'Farkın kapanacağı yıl' }], ['(gelecek~? kar beklenti~ | yeterli kar~) (var/evet)', { b: 'vuk', e: 'Gelecekte yeterli', d: 'evet' }], ['(gelecek~? kar beklenti~ | yeterli kar~) (yok/hayir)', { b: 'vuk', e: 'Gelecekte yeterli', d: 'hayir' }], ['yasal? mahsup hak~/hakk~ (var/evet)', { b: 'vuk', e: 'Yasal mahsup', d: 'evet' }], ['yasal? mahsup hak~/hakk~ (yok/hayir)', { b: 'vuk', e: 'Yasal mahsup', d: 'hayir' }]],
    en: [['set method to? daily', { b: 'kapanis', e: 'Yöntem', d: 'gun' }], ['set method to? monthly', { b: 'kapanis', e: 'Yöntem', d: 'ay' }]], ornek: ['Yöntemi ay esası yap', 'Gider hesabını 770 yap', 'Farkın kapanacağı yılı 2028 yap', 'Gelecek kâr beklentisi var'],
    calistir: (u, p) => u.form(p.b, p.e, p.d || String(p.yil || p.sayi), { sira: p.sira, yok: p.b === 'kapanis' ? 'Önce böyle bir kapanış kalemi ekle.' : 'Bu seçim şu an formda yok.' })
  });
  komut('kalem.cikar', 'panel', 'Kapanış ya da VUK–TFRS kalemini çıkar', { tr: [['<sira>? (donem sonu)? kapanis kalem~ (cikar!/kaldir!/sil!)', { b: 'kapanis' }], ['<sira>? (vuk (ve/ile)? tfrs~? | tfrs | ertelenmis vergi) (kalem~/satir~) (cikar!/kaldir!/sil!)', { b: 'vuk' }], ['<sira>? kalem~ (cikar!/kaldir!/sil!)', { b: '' }]], en: [['remove <sira>? closing item', { b: 'kapanis' }], ['remove <sira>? item', { b: '' }]], ornek: ['Birinci kalemi çıkar', 'Kapanış kalemini çıkar'], calistir: (u, p) => u.kalemCikar(p.b, p.sira) });
  komut('kapanis.songun', 'panel', 'Son gün dahil / hariç', { tr: [['(<sira> kalem~)? (son/bitis) gun~ (dahil/icinde) (et!/ed!/olsun/say!)?', { d: 'evet' }], ['(<sira> kalem~)? (son/bitis) gun~ (haric (tut!/olsun/birak!)? | dahil (etme/degil/olmasin/sayma))', { d: 'hayir' }], ['(<sira> kalem~)? (son/bitis) gun~ otomatik {YAP}?', { d: '' }]], en: [['(include last day | last day included)', { d: 'evet' }], ['(exclude last day | last day excluded)', { d: 'hayir' }]], ornek: ['Son gün dahil', 'Son gün hariç', 'İkinci kalemde son gün dahil'], calistir: (u, p) => u.form('kapanis', 'Bitiş günü', p.d, { sira: p.sira, yok: 'Kapanış aracında kalem yok; önce kalem ekle.' }) });
  komut('kapanis.ters', 'panel', 'Ters kayıt üret / üretme', { tr: [['(<sira> kalem~)? ters (kayit~/kayd~) ({AC}/uret!/olustur!/ekle!/yap!/olsun/evet)?', { d: 'evet' }], ['(<sira> kalem~)? ters (kayit~/kayd~) ({KAPAT}/uretme/olusturma/yapma/olmasin/kaldir!/istemiyorum/hayir)', { d: 'hayir' }]], en: [['(create/enable) (reversal/reversing) entry?', { d: 'evet' }], ['(skip/disable) (reversal/reversing) entry?', { d: 'hayir' }]], ornek: ['Ters kayıt üret', 'Ters kaydı kapat'], calistir: (u, p) => u.form('kapanis', 'Ertesi dönem başı ters kayıt', p.d, { sira: p.sira, yok: 'Ters kayıt yalnız gider ve gelir tahakkuku kalemlerinde vardır; önce böyle bir kalem ekle.' }) });
  komut('kalem.ekle', 'panel', 'Kapanış ya da VUK–TFRS kalemi ekle', { tr: [['(donem sonu)? kapanis~ kalem~ ekle! | <kaptur> kalem~ ekle!', { b: 'kapanis' }], ['vuk (ve/ile)? tfrs~? kalem~ ekle! | <vuktur> kalem~ ekle!', { b: 'vuk' }]], en: [['add closing item | add <kaptur> item', { b: 'kapanis' }], ['add deferred tax item', { b: 'vuk' }]], ornek: ['Kapanış kalemi ekle', 'Gider tahakkuku kalemi ekle', 'VUK TFRS kalemi ekle', 'Kıdem tazminatı kalemi ekle'], calistir: (u, p) => u.kalem(p.b, p.kaptur || p.vuktur) });
  komut('beyan.temizle', 'panel', 'Beyanname formunu temizle', { tr: ['(beyan~/beyanname~)? form~ (temizle!/bosalt!/sifirla!) | (beyan~/beyanname~) (temizle!/bosalt!/sifirla!)'], en: ['clear (form/return)'], ornek: ['Formu temizle'], kontrol: ['beyanTemizle'], onayAdi: ['temizle'], calistir: (u) => u.tikla('beyanTemizle', { mesaj: 'Beyanname formu temizlendi.' }) });
  komut('xml.temizle', 'panel', 'Mükerrer / XML listesini temizle', { tr: ['((mukerrer/xml/fatura/belge) (belge)? liste~ | mukerrer~) (temizle!/bosalt!/sifirla!)'], en: ['clear (duplicate/xml/invoice) list'], ornek: ['Mükerrer listesini temizle'], onayAdi: ['temizle'], calistir: (u) => u.arac(/^Listeyi Temizle$/, { panel: 'studyo', yok: 'Temizlenecek belge listesi yok.', mesaj: 'Belge listesi temizlendi.' }) });
  komut('studyo.coz', 'panel', 'Stüdyo: çöz, hesapla, kayıt oluştur', { tr: [['studyo~? (gorsel~/vaka~) coz! | studyoda coz!', { d: 'studyoCoz' }], ['sablon~ hesapla!', { d: 'studyoHesapla' }], ['(sektorel yevmiye~ | senaryo~ kayit~/kayd~) (olustur!/uret!/hesapla!)', { d: 'studyoYevUret' }]], en: [['solve (image/case)', { d: 'studyoCoz' }], ['calculate template', { d: 'studyoHesapla' }], ['create sector journal', { d: 'studyoYevUret' }]], ornek: ['Görseli çöz', 'Şablonu hesapla', 'Sektörel yevmiyeyi oluştur'], kontrol: ['studyoCoz', 'studyoHesapla', 'studyoYevUret'], calistir: (u, p) => u.studyo(p.d) });

  /* ---------- Prova, Pano ve Dışa Aktarma ---------- */
  komut('prova.ekle', 'prova', 'Son kaydı provaya ekle', { tr: ['(bunu/fis~/kayit~/kayd~/vaka~/fatura~/kart~/bulgu~)? prova~ (ekle!/at!/gonder!) | provada ac!'], en: ['add (it/this)? to practice'], ornek: ['Provaya ekle'], calistir: (u) => u.arac(/^(?:Provaya Ekle|Provada Aç)$/, { yok: 'Provaya eklenecek fiş ya da bulgu yok.', mesaj: 'Vaka Prova panelinde açıldı.' }) });
  komut('prova.sonraki', 'prova', 'Yeni / sonraki soru', { tr: ['(sonraki/yeni/siradaki/baska) (prova)? soru~ (gec!/sor!/getir!/goster!)?', 'soru~ (gec!/atla!)'], en: ['(next/new/another) question'], ornek: ['Sonraki soru'], kontrol: ['provaNextBtn'], calistir: (u) => u.prova('provaNextBtn', { mesaj: 'Yeni soru.' }) });
  komut('prova.oku', 'prova', 'Prova sorusunu sesli oku', { tr: ['(prova)? soru~ (sesli)? oku!'], en: ['read (question) (aloud)?'], ornek: ['Soruyu sesli oku'], kontrol: ['provaSpeakBtn'], calistir: (u) => u.prova('provaSpeakBtn', { mesaj: 'Soru okunuyor.' }) });
  komut('prova.puanla', 'prova', 'Prova cevabını puanla', { tr: ['({CEVAP}/cevabim~)? puanla! | puan ver!'], en: ['score (answer)?'], ornek: ['Cevabımı puanla'], kontrol: ['provaScoreBtn'], calistir: (u) => u.prova('provaScoreBtn', { bilgiHata: true, mesaj: 'Cevap puanlandı.' }) });
  komut('prova.referans', 'prova', 'Referansı göster / gizle (cevap, yevmiye, takip soruları)', { tr: [['(referans~ | (ornek/referans/dogru)? (cevap~/cevab~) | yevmiye~ (kayit~/kayd~)? | takip soru~) (goster!/ac!)', { ac: true }], ['(referans~ | (ornek/referans/dogru)? (cevap~/cevab~) | yevmiye~ (kayit~/kayd~)? | takip soru~) (gizle!/kapat!)', { ac: false }]], en: [['show (reference/answer/journal | follow up questions)', { ac: true }], ['hide (reference/answer/journal | follow up questions)', { ac: false }]], ornek: ['Cevabı göster', 'Cevabı gizle', 'Yevmiyeyi göster', 'Takip sorularını göster'], kontrol: ['provaRefBtn'], calistir: (u, p) => u.referans(p.ac) });
  // Terim ve soru kartları (renderer/kart.js): arka yüz, kendini değerlendirme ve sesli okuma. Sekme kapalıysa önce açılır; değerlendirme arka yüz görülmeden yapılmaz
  komut('kart.goster', 'prova', 'Kartın arka yüzünü göster', { tr: ['(kart~/terim~)? arka (yuz~/taraf~) {GOSTER} | (kart~/terim~) (karsilik~/karsilig~) {GOSTER}'], en: ['(reveal/flip) the? card | show the? answer side'], ornek: ['Arka yüzü göster', 'Terimin karşılığını göster'], calistir: (u) => u.terimKart('goster') });
  komut('kart.puan', 'prova', 'Kartı değerlendir: bildim, emin değilim, bilemedim', { tr: [['(kart~/terim~)? (bildim/biliyorum)', { d: 'bildim' }], ['(kart~/terim~)? (bilemedim/bilmedim/bilmiyorum)', { d: 'bilemedim' }], ['(kart~/terim~)? emin degilim', { d: 'zor' }]], en: [['i (knew/know) (it/this)', { d: 'bildim' }], ['i did not know (it/this)?', { d: 'bilemedim' }], ['not sure', { d: 'zor' }]], ornek: ['Bildim', 'Emin değilim', 'Bilemedim'], calistir: (u, p) => u.terimKart(p.d) });
  komut('kart.oku', 'prova', 'Kartı sesli oku', { tr: ['(kart~/terim~) sesli? oku!'], en: ['read the? (card/term) aloud?'], ornek: ['Kartı sesli oku'], calistir: (u) => u.terimKart('oku') });
  komut('kart.deste', 'prova', 'Kart destesini seç: zayıf konular, sorulan sorular, kendi kartlarım, terimler', { tr: [['zayif (konu~/nokta~)? (kart~/deste~) {GOSTER}', { deste: 'zayif' }], ['(sorulan/gorusme) soru~ (kart~/deste~) {GOSTER}', { deste: 'soru' }], ['kendi (kart~/deste~) {GOSTER}', { deste: 'kendi' }], ['terim~ deste~ {GOSTER}', { deste: 'terim' }]], en: [['(open/show) weak (topic)? cards', { deste: 'zayif' }], ['(open/show) (interview)? question cards', { deste: 'soru' }], ['(open/show) own cards', { deste: 'kendi' }]], ornek: ['Zayıf konu kartlarını aç', 'Sorulan soru kartlarını aç', 'Kendi kartlarımı aç', 'Terim destesini aç'], calistir: (u, p) => u.terimKart('deste', p.deste) });
  komut('kart.form', 'prova', 'Kendi kartı: ekle, kaydet, düzenle ya da formu kapat', { tr: [['(yeni/kendi)? (terim~)? kart~ (ekle!/olustur!) | yeni (terim~)? kart~', { d: 'ekle' }], ['(terim~)? kart~ {KAYDET}', { d: 'kaydet' }], ['(kendi/terim/ezber/calisma) kart~ duzenle!', { d: 'duzenle' }], ['kart~ form~ (kapat!/kapa!)', { d: 'kapat' }]], en: [['(add/new) (flash)? card', { d: 'ekle' }], ['save (the)? (flash)? card', { d: 'kaydet' }], ['edit (own/flash/term) card', { d: 'duzenle' }], ['close (the)? card form', { d: 'kapat' }]], ornek: ['Kart ekle', 'Kartı kaydet', 'Kendi kartımı düzenle', 'Kart formunu kapat'], calistir: (u, p) => u.terimKart(p.d) });
  komut('kart.sil', 'prova', 'Ekrandaki kendi kartını sil (onay ister)', { tr: ['(kendi/terim/ezber/calisma) kart~ (sil!/kaldir!)'], en: ['delete (own/flash/term) card'], ornek: ['Kendi kartımı sil'], onayAdi: ['sil'], onay: (p, u) => u.kartSorusu('sil'), calistir: (u) => u.terimKart('sil') });
  komut('kart.sifirla', 'prova', 'Açık destenin ilerlemesini başa al (onay ister)', { tr: ['(kart~/terim~/deste~) ilerleme~ (sifirla! | basa al!)'], en: ['reset (card/deck) progress'], ornek: ['Kart ilerlemesini sıfırla'], onayAdi: ['temizle'], onay: (p, u) => u.kartSorusu('sifirla'), calistir: (u) => u.terimKart('sifirla') });
  komut('prova.plan', 'prova', 'İlan planını aç / kapat, gün sayısını seç', { tr: [['(ilan/calisma) plan~ {GOSTER}', { ac: true }], ['(ilan/calisma) plan~ {GIZLE}', { ac: false }], ['(ilan/calisma)? plan~ <sayi> gun~ {YAP}?', { ac: true }], ['ilan~ (gore)? plan~? (cikar!/hazirla!)', { ac: true }]], en: [['(show/open) (study)? plan', { ac: true }], ['(hide/close) (study)? plan', { ac: false }]], ornek: ['İlan planını aç', 'Planı 5 gün yap', 'İlana göre plan çıkar'], kontrol: ['provaPlanBtn', 'planDays', 'planFromJdBtn'], calistir: (u, p) => u.plan(p.ac, p.sayi) });
  komut('prova.madde', 'prova', 'Plandaki konuyu sor ya da hazır işaretle', { tr: [['((planda/plandaki) <sira> | <sira> plan) (konu~/madde~) (sor!/calis! | prova (et!/ed!))', { d: 'sor' }], ['((planda/plandaki) <sira> | <sira> plan) (konu~/madde~) (hazir (isaretle!/yap!)? | hazirim)', { d: 'hazir' }]], en: [['practice <sira> plan (topic/item)', { d: 'sor' }], ['mark <sira> plan (topic/item) ready', { d: 'hazir' }]], ornek: ['Plandaki birinci konuyu sor', 'Plandaki ikinci konuyu hazır işaretle'], calistir: (u, p) => u.planMadde(p.d, p.sira) });
  komut('vaka', 'prova', 'Vakayı zenginleştir, dilini değiştir ya da sil', { tr: [['vaka~? modelle? zenginlestir!', { d: 'zengin' }], ['(vaka~) ingilizce sor! | soru~ ingilizce sor!', { d: 'en' }], ['(vaka~) turkce sor! | soru~ turkce sor!', { d: 'tr' }], ['vaka~ sil!', { d: 'sil' }]], en: [['enrich case?', { d: 'zengin' }], ['ask case? in english', { d: 'en' }], ['ask case? in turkish', { d: 'tr' }], ['delete case', { d: 'sil' }]], ornek: ['Modelle zenginleştir', 'Vakayı İngilizce sor', 'Vakayı sil'], riskP: (p) => (p.d === 'sil' ? 'yikici' : 'dikkat'), onayAdi: ['sil'], calistir: (u, p) => u.vaka(p.d) });
  komut('indir', 'prova', 'Excel, CSV, PDF, grafik ya da takvim dosyası indir', { tr: [['(donem sonu)? kapanis (fis~/excel~) (excel~ olarak?)? {INDIRT}', { d: 'xlsx', b: 'kapanis' }], ['(vuk (ve/ile)? tfrs~? | ertelenmis vergi) fark~? (tablo~/excel~)? (excel~ olarak?)? {INDIRT}', { d: 'xlsx', b: 'vuk' }], ['(kdv~ (2/iki) | kdv2) mutabakat~ (tablo~/excel~)? (excel~ olarak?)? {INDIRT}', { d: 'xlsx', b: 'kdv2' }], ['(hepsi~/tumu~/butun/tum) excel~ olarak? {INDIR} | toplu excel~ {INDIR}', { d: 'toplu' }], ['(fis~/yevmiye~/tablo~/kayit~/kayd~/beyanname~)? (excel~/xlsx) (olarak/dosya~)? {INDIR} | fis~ indir! | calisma (kagit~/kagid~) {INDIR}', { d: 'xlsx' }], ['csv (olarak/dosya~)? {INDIR}', { d: 'csv' }], ['(pdf~ (rapor~)? | (ozet)? rapor~ (pdf~)?) (olarak)? {INDIR}', { d: 'pdf' }], ['(grafik~/grafig~) {INDIR}', { d: 'png' }], ['(takvim~/ajanda~) dosya~ {INDIR} | ics dosya~? {INDIR}', { d: 'ics' }]], en: [['(download/export) (calendar/ics) file?', { d: 'ics' }], ['(download/export) all excel', { d: 'toplu' }], ['(download/export) (excel/xlsx)', { d: 'xlsx' }], ['(download/export) csv', { d: 'csv' }], ['(download/export) (pdf/report)', { d: 'pdf' }], ['(download/export) chart', { d: 'png' }]], ornek: ['Excel indir', 'Kapanış fişlerini indir', 'CSV indir', 'PDF indir', 'Grafiği indir', 'Takvim dosyasını indir'], kontrol: ['beyanXlsx', 'beyanPdf'], calistir: (u, p) => u.indir(p.d, p.b || '') });
  komut('kopyala.cevap', 'prova', 'Son cevabı kopyala', { tr: ['{CEVAP} (pano~)? kopyala!'], en: ['copy (last)? answer'], ornek: ['Son cevabı kopyala'], calistir: (u) => u.kart('Kopyala', { mesaj: 'Son cevap kopyalandı.' }) });
  komut('kopyala.fis', 'prova', 'Yevmiye fişini kopyala', { tr: ['son? yevmiye? (fis~/kayit~/kayd~) (pano~)? kopyala! | son? yevmiye~ (pano~)? kopyala!'], en: ['copy (journal/entry | journal entry)'], ornek: ['Yevmiye fişini kopyala'], calistir: (u) => u.fisKopyala() });
  komut('rapor', 'prova', 'Rapor: teşekkür e-postası, mesajı kopyala, TXT indir', { tr: [['tesekkur (e posta~ | eposta~/mail~/mektup~/mektub~) (hazirla!/yaz!/olustur!/uret!)?', { d: 'Teşekkür E-postası' }], ['(tesekkur? mesaj~) kopyala!', { d: 'Mesajı Kopyala' }], ['(tur? rapor~) txt (olarak)? (indir!/{KAYDET}) | txt (olarak)? (indir!/{KAYDET})', { d: 'TXT İndir' }]], en: [['(write/draft)? thank you? (email/mail/note)', { d: 'Teşekkür E-postası' }], ['copy (message | thank message)', { d: 'Mesajı Kopyala' }], ['download (txt/text) report?', { d: 'TXT İndir' }]], ornek: ['Teşekkür e-postası hazırla', 'Mesajı kopyala', 'Raporu TXT indir'], calistir: (u, p) => u.kart(p.d, { mesaj: 'Tamam.', yok: p.d === 'Teşekkür E-postası' ? 'Önce "görüşmeyi özetle" de; düğme özet kartındadır.' : 'Önce "ikinci tur raporunu hazırla" de.' }) });
  komut('gorusme.kaydet', 'prova', 'Görüşmeyi .txt olarak kaydet', { tr: ['(gorusme~ | mulakat~ (kayit~/kayd~)? | sohbet~) ({KAYDET}/indir!/{INDIR})'], en: ['(save/export/download) (interview/conversation)'], ornek: ['Görüşmeyi kaydet'], kontrol: ['exportBtn'], calistir: (u) => u.tikla('exportBtn', { mesaj: 'Görüşme kaydediliyor.' }) });

  /* ---------- Şirket, Model ve Sistem ---------- */
  komut('sirket.genel', 'sistem', 'Şirket seçimini kaldır', { tr: ['({SIRKET}) secim~ kaldir! | genel (profil~/mod~) {GOSTER}'], en: ['clear company selection | general profile'], ornek: ['Şirket seçimini kaldır'], kontrol: ['profileSelect'], dogrula: (u) => u.durumu.sirket() === 'Genel', calistir: (u) => u.sirketGenel() });
  komut('model.guncel', 'sistem', 'Güncel modele geç / önceki modele dön / önerilen modeli yaz', { tr: [['(guncel | daha yeni) model~ (gec!/don!/{YAP})', { d: 'guncel' }], ['(onceki/eski) model~ (don!/gec!/al!)', { d: 'onceki' }], ['onerilen model~ (yaz!/kullan!/sec!)', { d: 'oneri' }]], en: [['switch to (latest/newest) model', { d: 'guncel' }], ['go back to previous model', { d: 'onceki' }]], ornek: ['Güncel modele geç', 'Önceki modele dön'], calistir: (u, p) => u.arac({ guncel: /^Güncel Modele Geç$/, onceki: /^Önceki modele dön/, oneri: /: \S+ yaz$/ }[p.d], { panel: 'ayarlar', yok: { guncel: 'Daha yeni kararlı bir model görünmüyor.', onceki: 'Geri dönülecek önceki model yok.', oneri: 'Yazılacak model önerisi yok. Önce "API testini başlat" de.' }[p.d], mesaj: p.d === 'guncel' ? 'Model doğrulanıyor.' : 'Model değiştirildi.' }) });
  komut('model', 'sistem', 'Gemini modelini değiştir', { tr: ['(model~ | yapay zeka~) <model> {YAP}? | <model> (model~)? (gec!/don!/kullan!/sec!)', 'model~ (degistir!/sec!)'], en: ['(set/switch/change)? model to? <model> | use <model>', 'change model'], ornek: ['Modeli Neon yap', 'Helium modeline geç'], kontrol: ['gmModelPreset'], dogrula: (u, p) => !p.model || u.durumu.secili('gmModelPreset') === p.model, calistir: (u, p) => u.model(p.model) });
  komut('ayar', 'sistem', 'Ön cevap, takip tahmini, yankı koruması, sektör bağlamı, kırpınca çöz, uyandırma', { tr: [['<ayar> {AC}', { ac: true }], ['<ayar> {KAPAT}', { ac: false }]], en: [['{ON} <ayar> | <ayar> on', { ac: true }], ['{OFF} <ayar> | <ayar> off', { ac: false }]], ornek: ['Ön cevabı aç', 'Takip sorusu tahminini kapat', 'Yankı korumasını aç', 'Sesli uyandırmayı kapat'], kontrol: ['specChk', 'takipChk', 'echoChk', 'studyoOto', 'uyandirmaChk', 'sesliKomutChk'], dogrula: (u, p) => u.durumu.ayar(p.ayar) === p.ac, calistir: (u, p) => u.ayar(p.ayar, p.ac) });
  komut('uyandirma.hassasiyet', 'sistem', 'Uyandırma hassasiyeti', { tr: ['uyandirma? hassasiyet~ <has> {YAP}?', ['uyandirma? hassasiyet~ {MIK} {ARTIR}', { yon: 1 }], ['uyandirma? hassasiyet~ {MIK} {AZALT}', { yon: -1 }]], en: ['(set)? (wake)? sensitivity to? <has>'], ortam: MASA, ornek: ['Uyandırma hassasiyetini yüksek yap'], kontrol: ['uyandirmaHas'], dogrula: (u, p) => !p.has || u.durumu.secili('uyandirmaHas') === p.has, calistir: (u, p) => u.hassasiyet(p.has, p.yon) });
  komut('ayar.kaydet', 'sistem', 'Ayarları kaydet ve kapat', { tr: ['ayar~ {KAYDET} (ve? kapat!)?'], en: ['save settings'], ornek: ['Ayarları kaydet'], kontrol: ['saveSettings'], calistir: (u) => u.ayarKaydet() });
  komut('duzeltmeler', 'sistem', 'Kayıtlı düzeltmeleri göster / gizle', { tr: [['kayitli (duzeltme~/cevaplar~) {GOSTER}', { ac: true }], ['kayitli (duzeltme~/cevaplar~) {GIZLE}', { ac: false }]], en: [['show saved (edits/corrections)', { ac: true }], ['hide saved (edits/corrections)', { ac: false }]], ornek: ['Kayıtlı düzeltmeleri göster'], kontrol: ['editsToggleBtn'], calistir: (u, p) => u.duzeltmeler(p.ac) });
  const islem = (id, ad, tr, en, ornek, dugme, mesaj, x = {}) => komut(id, 'sistem', ad, { tr: [tr], en: [en], ornek: [ornek], kontrol: [dugme], ...x, calistir: (u) => u.ayarDugmesi(dugme, { mesaj, ...(x.s || {}) }) });
  islem('api.test', 'API ve sistem testi', '(api/sistem/baglanti) test~ (yap!/baslat!/calistir!)? | baglanti~ test (et!/ed!)', '(run)? (api/system) test | test (api/connection)', 'API testini başlat', 'testApiBtn', 'API testi başladı; sonuç Ayarlar’da.');
  islem('mevzuat', 'Mevzuatı kontrol et', 'mevzuat~ (kontrol (et!/ed!) | denetle! | guncellik~ kontrol (et!/ed!))', 'check regulations', 'Mevzuatı kontrol et', 'mevzuatCheckBtn', 'Mevzuat kontrolü başladı.');
  islem('yedek.al', 'Yedek al', '(yedek/yedeg~) (al!/{INDIR}) | yedekle!', '(create/export/take) backup', 'Yedek al', 'yedekExportBtn', 'Yedek hazırlanıyor.');
  komut('yedek.uygula', 'sistem', 'Seçilen yedeği içe aktar (onay ister)', { tr: ['(secilen/sectigim)? (yedek~/yedeg~) (uygula! | ice aktarmay~? basla!)'], en: ['apply backup'], ornek: ['Yedeği uygula'], onayAdi: ['yukle'], onay: (p, u) => u.yedekSorusu(), calistir: (u, p, a) => u.yedekUygula((a && a.yedek) || 0) }); // a.yedek: onayın istendiği önizleme (onayIste yazar)
  islem('star.taslak', 'CV’den STAR taslağı', '(star~) taslak~/taslag~ (olustur!/hazirla!/yaz!/cikar!)', '(create)? star draft', 'STAR taslağı oluştur', 'starDraftBtn', 'STAR taslağı hazırlanıyor.');
  islem('ilan.cek', 'İş ilanını siteden çek', '(is)? ilan~ (cek!/getir!)', 'fetch job (post/ad)?', 'İlanı çek', 'fetchJdBtn', 'İlan çekiliyor.');
  islem('sirket.bilgi', 'Şirket bilgisini siteden çek', '({SIRKET}) bilgi~ (cek!/getir!)', 'fetch company info', 'Şirket bilgilerini çek', 'fetchCompanyBtn', 'Şirket bilgisi çekiliyor.');
  komut('sektor.profil', 'sistem', 'Sektör profilini yenile', { tr: ['sektor? profil~ yenile!'], en: ['refresh sector? profile'], ornek: ['Sektör profilini yenile'], calistir: (u) => u.sektorProfili() });
  islem('guncelle', 'İndirilen güncellemeyi kur', 'guncelleme~ (kur!/yukle!) | (yeni surum~) (kur!/yukle!)', 'install update', 'Güncellemeyi kur', 'updateInstallBtn', 'Güncelleme kuruluyor.', { ortam: MASA, onayAdi: ['kur'], s: { gorunur: true, yok: 'İndirilmiş güncelleme yok.' } });
  islem('guncelleme.denetle', 'Güncellemeleri denetle (uygulama sürümü ve mevzuat tutarları)', '(guncelleme~ | yeni surum~) (denetle! | kontrol (et!/ed!))', 'check (for)? updates', 'Güncellemeleri denetle', 'guncelleDenetleBtn', 'Güncelleme denetimi başladı; sonuç Ayarlar’da görünecek.', { ortam: MASA, s: { sure: 900000, suren: 'Denetim zaten sürüyor; sonuç Ayarlar’da görünecek.' } }); // üç bölüm: en çok 9 dakika arama ve kaynak sayfaların okunması
  islem('gecikme.sifirla', 'Gecikme ölçümlerini sıfırla', 'gecikme~ (olcum~)? sifirla!', 'reset latency', 'Gecikme ölçümlerini sıfırla', 'latResetBtn', '', { s: { panelsiz: true } });
  islem('not.eski', 'Önceki notları getir', 'onceki notlar~ (getir!/yukle!/ac!)', 'restore previous notes', 'Önceki notları getir', 'notGetirBtn', 'Önceki notlar yüklendi.', { s: { panelsiz: true, gorunur: true, yok: 'Önceki oturumdan not yok.' } });
  komut('rehber', 'sistem', 'Ekran Rehberi’ni aç, profilini seç', { tr: ['ekran? rehber~ {AC}', 'ekran? rehber~ profil~ <rprofil> {YAP}?'], en: ['open screen guide', 'guide profile <rprofil>'], ortam: MASA, ornek: ['Ekran rehberini aç', 'Rehber profilini Excel yap'], kontrol: ['rehberAcBtn', 'rehberProfil'], calistir: (u, p) => (p.rprofil === undefined ? u.rehberAc() : u.sec('rehberProfil', p.rprofil, 'Rehber profili')) }); // yalnız arayüz açılır: bilgisayar yetkisini her sözün kendi "Windows" ön eki verir
  // Bilgisayarı yöneten tek komut: sözün başındaki açık ön ek. Metni ana süreç yeniden denetler; ne yapılacağına masaüstü sözlüğü ve onay kapısı karar verir
  komut('windows', 'sistem', 'Bilgisayar komutu: başına "Windows" denir (uygulama, site, pencere, sekme, ses düzeyi, ekranda işaretleme)', { tr: ['windows <metin>'], en: ['windows <metin>'], ortam: MASA, kapsam: KAPSAM.WINDOWS, ornek: ['Windows, Excel’i aç', 'Windows, sesi biraz kıs', 'Windows, şu hatayı işaretle'], calistir: (u, p) => u.windows(p.metin) });
  komut('kurtarma', 'sistem', 'Kurtarma cümlesini kapat', { tr: ['kurtarma (cumle~/cubuk~/cubug~) {GIZLE}'], en: ['dismiss rescue line'], ornek: ['Kurtarma cümlesini kapat'], kontrol: ['kurtarma'], calistir: (u) => u.kurtarma() });
  komut('yardim', 'sistem', 'Sesli komut listesini aç / kapat', { tr: [['sesli? komut~ (liste~)? {GOSTER} | sesli komutlar | sesli? komut listesi | (yardim~) (et!/ed!/{GOSTER})? | (ne/neler) (yapabilirsin/yapabiliyorsun/diyebilirim/soyleyebilirim) | hangi komutlar var?', { ac: true }], ['sesli? komut~ (liste~)? {GIZLE} | yardim~ {GIZLE}', { ac: false }]], en: [['help | (show/list) (voice)? commands | what i? (say/do)', { ac: true }], ['(hide/close) (commands/help)', { ac: false }]], ornek: ['Komutları göster', 'Yardım'], kontrol: ['komutlarBtn', 'komutKapat'], calistir: (u, p) => u.panel('komut', p.ac) });
  komut('uygulama.yenile', 'sistem', 'Uygulamayı yenile', { tr: ['(uygulama~ | copilot~ pro~?) (yenile! | yeniden (baslat!/yukle!))'], en: ['(reload/refresh/restart) (app/application/copilot)'], ornek: ['Uygulamayı yenile'], onayAdi: ['yenile'], onay: (p, u) => (u.dinliyor() ? 'Dinleme duracak ve uygulama yeniden yüklenecek.' : ''), calistir: (u) => u.yenile() });
  komut('uygulama.kapat', 'sistem', 'Uygulamayı kapat', { tr: ['uygulama~ tamamen? (kapat!/kapa!/sonlandir!/kapansin/cik!)'], en: ['(close/quit/exit) (app/application)'], ornek: ['Uygulamayı kapat'], kontrol: ['quitAppBtn', 'hideBtn'], ortam: MASA, onayAdi: ['kapat'], calistir: (u) => u.cik() });
  komut('kaydet', 'sistem', 'Bekleyen değişiklikleri kaydet', { tr: ['(degisiklik~ | her sey~ | hepsi~ | tumu~) {KAYDET}', '{KAYDET}'], en: ['save (changes/everything/all)', 'save'], ornek: ['Değişiklikleri kaydet'], kaydeder: true, calistir: (u) => u.kaydet() });
  // Onay sözü: "onayla", istenirse işlemin adıyla ("silmeyi onayla") ve tek mikrofonda ekrandaki kodla ("onayla 47"). Sıradan "evet" onay DEĞİLDİR
  komut('onayla', 'sistem', 'Bekleyen işlemi onayla', { tr: ['(evet/tamam)? <onayis>? (onayla!/onayliyorum) kod~? <sayi>? | (evet/tamam)? kod~? <sayi> (onayla!/onayliyorum)'], en: ['confirm <onayis>? <sayi>?'], ornek: ['Onayla', 'Silmeyi onayla'], calistir: (u, p) => u.onayla(true, p) });
  komut('vazgec', 'sistem', 'Bekleyen işlemden vazgeç', { tr: ['(yok/hayir)? (vazgec!/vazgectim/vazgeciyorum/bosver | bos ver | iptal (et!/ed!)? | onaylama/onaylamiyorum/onaylamam) | hayir'], en: ['cancel | no | never mind | (do not | don t) confirm'], ornek: ['Vazgeç'], calistir: (u) => u.onayla(false) });
  komut('durdur', 'sistem', 'Süren işi durdur', { tr: ['(her sey~)? (dur!/durdur!) | sus!'], en: ['stop'], ornek: ['Durdur'], calistir: (u) => u.durdur() });
  komut('kapat', 'sistem', 'Açık paneli ya da modu kapat', { tr: ['(bunu/acik)? panel~ (kapat!/kapa!)', 'ekran~ (kapat!/kapa!)', ['(bunu/pencere~)? (kapat!/kapa!)', { yalin: true }]], en: ['close panel', ['close (it/this/window)?', { yalin: true }]], ornek: ['Kapat'], calistir: (u) => u.kapat() });

  /* ---------- Serbest metin alanlar en sonda denenir: "[X] şirketini kaydet", "not al ..." ---------- */
  const AD_BASI = /^(?:(?:lütfen|hemen|şimdi|hadi|haydi|bana|please)\s+)+/i;
  // "Borusan'ı", "borusan holding" → "Borusan", "Borusan Holding". Ek yalnız kesme işaretinden sonraysa ya da ekli: true ise atılır
  function adTemizle(ham, ekli = false) {
    let s = String(ham || '').normalize('NFC').replace(/\s+/g, ' ').trim().replace(AD_BASI, '').replace(/^[\s"“”'’.,:;-]+|[\s"“”'’,:;-]+$/g, '');
    const yalin = s.replace(/['’‘`´](?:[yn]?[ıiuü]|n?[ıiuü]n|[yn]?[ae])$/iu, '');
    if (yalin !== s) s = yalin;
    else if (ekli) { // kesmesiz: Nazalıyı, Ortaklarını → 2 harf · Borusanı, Arçeliği → 1 harf
      const k = katla(s); const ek = /[aeiou]y[iu]$|[iu]n[iu]$/.test(k) ? 2 : /[^aeiou\s][iu]$/.test(k) && k.length > 4 ? 1 : 0;
      if (ek) s = s.slice(0, -ek).replace(/ğ$/u, 'k');
    }
    s = s.slice(0, 80).trim(); if (!s || !/\p{L}|\d/u.test(s)) return '';
    return s === s.toLocaleLowerCase('tr-TR') ? s.split(' ').map((x) => (x === 've' || x === 'and' ? x : x.charAt(0).toLocaleUpperCase('tr-TR') + x.slice(1))).join(' ') : s;
  }
  // Kesme işaretiyle söylenen ad şirket sayılmadan önce elenenler: "Excel'i kaydet" masaüstü komutudur
  const SIRKET_DEGIL = new Set('excel word chrome edge firefox outlook powerpoint spotify teams zoom whatsapp logo orka luca sap youtube google gmail linkedin twitter windows paint notepad pdf csv xml txt kdv kdv2 sgk gib cv star'.split(' '));
  const adParam = (p) => { if (!p.ad) return p; const ad = adTemizle(p.ad.metin, p.ekli); if (!ad || (p.kesmeli && (!p.ad.kesme || SIRKET_DEGIL.has(katla(ad))))) return null; return { ...p, ad }; };
  komut('sirket.sil', 'sistem', '[X] şirketini sil (onay ister)', { tr: ['<ad> {ADLI}? ({SIRKET}) sil!'], en: ['delete company <ad>'], ornek: ['Kaya Tekstil şirketini sil'], kontrol: ['delProfileBtn'], param: adParam, onayAdi: ['sil'], onay: (p) => `${p.ad} profili, notları, masraf fişleri ve cevap geçmişi silinecek.`, dogrula: (u, p) => !u.durumu.sirketler().some((x) => adSade(x) === adSade(p.ad)), calistir: (u, p) => u.sirketSil(p.ad) });
  komut('sirket.sec', 'sistem', '[X] şirketini seç', { tr: ['<ad> {ADLI}? ({SIRKET}) (sec!/ac!/yukle!/getir!/gec!) | <ad> (profil~) (sec!/ac!/yukle!/gec!)', ['<ad> ({SIRKET}) olarak sec!', { ekli: true }], '({SIRKET}) (olarak)? <ad> (sec!/yap!)'], en: ['(select/open/load) company <ad> | switch to company <ad>'], ornek: ['Kaya Tekstil şirketini seç'], kontrol: ['profileSelect'], param: adParam, dogrula: (u, p) => (sirketBul(p.ad, [u.durumu.sirket()]) || {}).ad === u.durumu.sirket(), calistir: (u, p) => u.sirketSec(p.ad) });
  komut('sirket.kaydet', 'sistem', '[X] şirketini kaydet', { tr: ['<ad> {ADLI}? ({SIRKET}) ({KAYDET} | ekle!/olustur!)', '({SIRKET}/profil~) {KAYDET}', ['<ad> ({SIRKET}) olarak {KAYDET}', { ekli: true }], '({SIRKET}) (ad~)? <ad> olarak {KAYDET}', '(yeni)? ({SIRKET}) ekle! <ad>', 'yeni ({SIRKET}) <ad> ({KAYDET}/ekle!)', ['<ad> {KAYDET}', { kesmeli: true }]], en: ['save company <ad> | save <ad> as company | add company <ad>', 'save (company/profile)'], ornek: ['Kaya Tekstil şirketini kaydet', 'Kaya Tekstil şirketini kaydet ve kapat'], kontrol: ['companyName', 'saveProfileBtn'], kaydeder: true, param: adParam, dogrula: (u, p) => u.durumu.sirketler().includes(u.durumu.sirket()) && (!p.ad || adSade(p.ad) === adSade(u.durumu.sirket())), calistir: (u, p) => u.sirketKaydet(p.ad) });
  const metinParam = (p) => { const m = p.metin ? p.metin.metin.replace(/^[\s:,.;-]+|\s+$/g, '').slice(0, 300) : ''; return p.metin && !m ? null : { ...p, metin: m }; };
  komut('not.al', 'sistem', 'Not al', { tr: ['(sunu/bunu)? not (al!/tut!) <metin>? | not~ al! <metin> | (not/notlara/notlarima) ekle! <metin> | <metin> diye not al! | <metin> notunu al!'], en: ['(take/add)? note <metin>'], ornek: ['Not al yarın mizanı kontrol et'], kontrol: ['cheatNotes'], param: metinParam, dikte: true, dogrula: (u, p) => !p.metin || u.durumu.notlar().includes(p.metin), calistir: (u, p) => u.notAl(p.metin) });
  komut('form.alan', 'panel', 'Açık paneldeki herhangi bir seçim kutusu, adıyla', { tr: ['<ad> (alan~/secim~/secenek~) <metin> (yap!/sec!/ayarla!/olsun)'], en: ['set field <ad> to <metin>'], ornek: ['Yöntem seçimini ay esası yap'], param: (p) => { const m = metinParam(p); return m && { ad: p.ad.metin.trim(), metin: m.metin }; }, calistir: (u, p) => u.alan(p.ad, p.metin) });
  komut('secim.metin', 'panel', 'Sektör, şablon, senaryo, prova konusu; fişin kayıt türü ve karşı hesabı', { tr: [['(kayit/fis/belge) tur~ <metin> (yap!/sec!/ayarla!)', { d: 'kayitTuru' }], ['karsi (hesap~/hesab~) <metin> (yap!/sec!/ayarla!)', { d: 'karsiHesap' }], ['(butun/tum)? (belgeler~/faturalar~/hepsi~) tur~ <metin> (yap!/sec!/ayarla!)', { d: 'topluTur' }], ['sektor~ <metin> (yap!/sec!/ayarla!)', { d: 'sektor' }], ['<metin> sablon~ (sec!/ac!/getir!)', { d: 'sablon' }], ['senaryo~ <metin> (yap!/sec!)', { d: 'senaryo' }], ['(prova)? konu~ <metin> (yap!/sec!)', { d: 'konu' }]], en: [['(set)? sector to? <metin>', { d: 'sektor' }], ['open template <metin>', { d: 'sablon' }], ['set topic to? <metin>', { d: 'konu' }]], ornek: ['Sektörü yazılım yap', 'Amortisman şablonunu aç', 'Prova konusunu KDV seç', 'Kayıt türünü demirbaş yap'], kontrol: ['studyoSektor', 'beyanSektor', 'studyoSablon', 'studyoYevSektor', 'studyoSenaryo', 'provaTopic'], param: metinParam, calistir: (u, p) => u.metinSec(p.d, p.metin) });

  /* ---------- Uygulamada karşılığı olmayan istekler: düğme uydurulmaz, ne yapılabileceği söylenir ---------- */
  const KARSILIKSIZ = [
    ['claude', '(model~)? claude~ (model~)? {YAP}? | model~ (chatgpt/gpt) {YAP}?', 'Uygulamada Claude modeli yok; Helium, Neon ve Flash seçilebilir.'],
    ['ustte', '(pencere~)? her zaman (uste/ustte/onde) (tut!/{YAP}/kal!)? | always on top', 'Pencere zaten hep üstte durur; bunu kapatan bir seçenek yok.'],
    ['akis', '(otomatik)? (kaydirma~/akis~) ({AC}/{KAPAT}) | auto scroll (on/off)?', 'Kendi kendine akan kaydırma yok. "Aşağı kaydır" de; Göz Teması’nda (Ses: Çift) okudukça ilerler.'],
    ['oncekiSoru', '(onceki/geri) soru~ (don!/gec!/getir!/goster!)? | previous question', 'Prova’da önceki soruya dönüş yok; "sonraki soru" var.'],
    ['hazir', '(hazir cevap~ | hazir cevaplar~ | kavram~) (panel~/liste~)? {GOSTER}', 'Hazır cevaplar ve kavramlar ayrı bir panel değil; ilgili soru gelince kendiliğinden kullanılır.'],
    ['gecmis', '(gecmis~ (panel~)?) {GOSTER}', 'Ayrı bir Geçmiş paneli yok; cevap kartları ana ekranda durur. Düzeltmeler için "kayıtlı düzeltmeleri göster" de.'],
    ['kompakt', '(kompakt/kucuk) (mod~/gorunum~) {GOSTER}', 'Kompakt mod yok; "kamera modunu aç" ya da "göz temasını aç" de.'],
    ['konum', '(pencere~/uygulama~) (saga/sola/ortaya/koseye/yukariya/asagiya | (sag/sol) (ust/alt)? (koseye)?) (al!/tasi!/gotur!/koy!)', 'Pencereyi sesle taşıma ya da boyutlandırma yok; "kamera modunu aç" ya da "göz temasını aç" de.']
  ].map(([id, k, mesaj]) => ({ id, kalip: k, d: derle(k), mesaj }));

  const BUL = Object.fromEntries(KAYIT.map((k) => [k.id, k]));
  // [kalıp, sabitler] — tek biçime indirgenir; kalıp hatası yüklenirken ortaya çıkar
  const DERLI = KAYIT.map((k) => ({ k, l: [['tr', k.tr], ['en', k.en]].flatMap(([dil, l]) => l.map((x) => { const [ham, sabit] = Array.isArray(x) ? x : [x, {}]; return { d: derle(ham), sabit, dil }; })) }));

  // Hız: kalıbın hangi sözcükle başlayabileceği önceden bilinir; söz yalnız ilk sözcüğü uyan kalıplarla denenir (sonuç değişmez)
  const basi = (d) => { // → { f: [ilk sözcük sınavları], bos: boş geçilebilir, her: herhangi bir sözcük }
    if (d.t === 'bos') return { f: [], bos: true }; if (d.t === 'makro') return basi(d.d); if (d.t === 'soz') return { f: [d.f] }; if (d.t === 'metin' || d.t === 'oku') return { f: [], her: true };
    const o = { f: [], bos: d.t === 'sira', her: false }; for (const x of d.t === 'deger' ? d.l.map((y) => y[1]) : d.l) { const b = basi(x); o.f.push(...b.f); if (b.her) o.her = true; if (d.t === 'sira') { if (!b.bos) { o.bos = false; break; } } else if (b.bos) o.bos = true; } return o;
  };
  DERLI.forEach(({ l }) => l.forEach((x) => { x.on = basi(x.d); })); const ilkler = new Map();
  function adaylar(k) {
    let a = ilkler.get(k); if (a) return a; a = DERLI.map((x) => ({ k: x.k, l: x.l.filter(({ on }) => on.her || on.bos || on.f.some((f) => f(k))) })).filter((x) => x.l.length); if (ilkler.size > 3000) ilkler.clear(); ilkler.set(k, a); return a;
  }

  /* ============================ 4) Söz → adımlar ============================ */
  const DOLGU = new Set('lutfen hemen simdi hadi haydi bana bir bi zahmet olur mu mi misin musun misiniz musunuz artik su bu rica ederim please now the a an my can could you just bakalim bakayim hele acaba yani iste peki tamam canim ya'.split(' '));
  const GUCLU = new Set(['ve', 'sonra', 'ardindan', 'akabinde', 'and', 'then']); const ZAYIF = new Set(['daha', 'ondan', 'bundan', 'da', 'de', 'hemen', 'after', 'that']);
  // Adımların ayrılabileceği yerler: bağlaç (ve / sonra / ardından), "-ip" ekli eylem ve noktalama. Şirket adındaki "ve" de adaydır; en ucuz bölünme seçilir.
  // Bağlaçla biten söz yarımdır: "uygulamayı kapat ve ..." tamamlanmadan çalıştırılmaz
  function sinirBul(l) {
    const o = []; let bas = 0; let son = l.length; let i = 0; let yarim = '';
    while (i < l.length) {
      let j = i; let guclu = ''; while (j < l.length && (GUCLU.has(l[j].k) || ZAYIF.has(l[j].k))) { if (GUCLU.has(l[j].k)) guclu = guclu || l[j].k; j++; }
      if (guclu) { if (i === 0) bas = j; else if (j === l.length) { son = Math.min(son, i); yarim = guclu; } else o.push({ sol: i, sag: j, guclu: true }); i = j; continue; }
      if (i > 0 && l[i].kes) o.push({ sol: i, sag: i });
      else if (i > 0 && baglayan(l[i - 1].k)) o.push({ sol: i, sag: i });
      i++;
    }
    return { sinir: o, bas, son, yarim };
  }
  const sayisal = (k) => rakam(k) !== null || sayiSozu(k) !== null || k === 'virgul';

  /* ---------- Kapsam: varsayılan APP. "Windows, Excel'i aç", "Windows'ta Excel'i aç" → WINDOWS. "Windows'u kapat" ön ek değildir ---------- */
  const WIN_ADI = ['windows', 'vindovs', 'windovs', 'vindows', 'vindos', 'windos', 'vindoz', 'windoz']; const WIN_EK = new Set(['ta', 'da', 'te', 'de', 'tan', 'dan', 'ten', 'den', 'a', 'e', 'ya', 'ye']);
  const winMi = (t) => (!t.ek || WIN_EK.has(t.ek)) && WIN_ADI.some((w) => t.k === w || (t.k.startsWith(w) && WIN_EK.has(t.k.slice(w.length))));
  // Dilimin başındaki ön ekten sonraki ilk sözcüğün yeri | -1 (ön ek yok)
  function winBasi(l, a, b) {
    let i = a; while (i < b && DOLGU.has(l[i].k)) i++; if (i >= b || !winMi(l[i])) return -1; i++;
    if (i < b && (l[i].k === '10' || l[i].k === '11')) i++; if (i < b && !l[i].kes && WIN_EK.has(l[i].k)) i++; return i;
  }
  // → ön ekten sonraki söz ('' olabilir) | null: söz Windows'a yetki vermiyor. Ana süreç de yetkiyi yalnız bu işlevle tanır
  function windowsSozu(metin) {
    const t = String(metin === null || metin === undefined ? '' : metin).slice(0, 600).normalize('NFC'); const l = sozcukler(t); const i = winBasi(l, 0, l.length);
    return i < 0 ? null : t.slice(l[i - 1].son).replace(/^[\s,.:;!?–-]+/, '').trim();
  }
  // "Windows, Excel'i aç ve Word'ü aç" → { ilk: "Excel'i aç", devam: "Word'ü aç" } | null: ön eki olmayan devam parçası. Her parça kendi ön ekiyle yetkilenir. Virgülden sonrası yalnız kendi başına tanınan bir işse (taninir) ayrı parçadır
  function windowsDevami(metin, taninir = () => false) {
    const t = String(metin || '').slice(0, 600).normalize('NFC'); const l = sozcukler(t); const w = winBasi(l, 0, l.length); if (w < 0 || w >= l.length || winDikte(l, w, l.length)) return null;
    const kalan = (x) => t.slice(l[x.sag].b).trim(); const g = sinirBul(l).sinir.find((x) => x.sol > w && x.sag < l.length && !winMi(l[x.sol - 1]) && winBasi(l, x.sag, l.length) < 0 && (x.guclu || taninir(kalan(x)))); return g ? { ilk: t.slice(l[w].b, l[g.sol - 1].son), devam: kalan(g) } : null;
  }
  // "Windows, şunu yaz: a ve b": yazdırılacak metin zincire bölünmez
  const WIN_DIKTE = new Set(['sunu', 'bunu', 'buraya', 'oraya', 'aynen', 'su', 'metni', 'cumleyi']);
  const winDikte = (l, i, b) => { let j = i; while (j < b && WIN_DIKTE.has(l[j].k)) j++; return j + 1 < b && (l[j].k === 'yaz' || l[j].k === 'yazdir'); };

  /* ---------- Eş söyleyişler ve karışmaması gereken sözler: kayıt defterinden, dolgusuz sözcük dizisiyle ---------- */
  const anahtarla = (l) => l.map((t) => t.k).join(' '); const dolgusuz = (l) => l.filter((t, i) => !DOLGU.has(t.k) || (t.k === 'bir' && i > 0 && sayisal(l[i - 1].k)));
  const ES = new Map(); const TERS = new Map();
  for (const k of KAYIT) {
    for (const e of k.es) { const [soz, p] = Array.isArray(e) ? e : [e, {}]; const a = anahtarla(dolgusuz(sozcukler(soz))); if (ES.has(a)) throw new Error(`Eş söyleyiş iki komutta: "${soz}"`); ES.set(a, { id: k.id, p }); }
    for (const e of k.negativeExamples) { const a = anahtarla(dolgusuz(sozcukler(e))); if (!TERS.has(a)) TERS.set(a, new Set()); TERS.get(a).add(k.id); }
  }

  // [a, b) dilimini bütünüyle açıklayan EN UCUZ komut. Aynı bedelde birden çok komut varsa önceliği yüksek olan; o da eşitse hepsi "cok" ile bildirilir: ilk bulunan sessizce seçilmez
  function kalipCoz(s, ham, a, b, { sinir, bas, uc }, kapsam) {
    const l = []; for (let i = a; i < b; i++) { const k = ham[i].k; if (!DOLGU.has(k) || (k === 'bir' && i > a && sayisal(ham[i - 1].k))) l.push({ ...ham[i], i }); }
    if (!l.length) return null; const n = l.length; const basla = new Map([[0, {}]]); let en = []; const yer = { b: ham[a].b, s: ham[b - 1].son }; const soz = anahtarla(l); const ters = TERS.get(soz);
    const hz = kapsam === KAPSAM.APP && HIZLI && /\d|kur|bin|yuz|milyon/.test(soz) && HIZLI.cozumle(s.slice(yer.b, yer.s)); if (hz) return { id: 'hesap', p: { metin: s.slice(yer.b, yer.s) }, bedel: 1, ...yer };
    const e = kapsam === KAPSAM.APP && ES.get(soz); if (e) return { id: e.id, p: { ...e.p }, bedel: 1, ...yer };
    for (const { k, l: kaliplar } of adaylar(l[0].k)) {
      if (k.id === 'windows' || (kapsam === KAPSAM.WINDOWS && k.scope !== kapsam) || (ters && ters.has(k.id))) continue;
      for (const { d, sabit } of kaliplar) {
        const m = yuru(d, l, basla, n).get(n); if (!m) continue;
        let p = { ...sabit, ...m }; let bedel = 1; let uygun = true;
        for (const ad of ['ad', 'metin']) if (Array.isArray(p[ad])) {
          const [x, y] = p[ad]; const sonu = y < n ? l[y].b : ham[b - 1].son; const tamam = l[y - 1].i === (y < n ? l[y].i : b) - 1; // ardında dolgu sözcüğü yoksa kesme eki ayrılır
          // Yazdırılan not bölünmez: içerik eylemden sonraysa sözün sonuna, önceyse ("... diye not al") sözün başına kadar uzanır
          if (ad === 'ad') { if (GUCLU.has(l[x].k) || GUCLU.has(l[y - 1].k)) uygun = false; bedel += 1.1 * l.slice(x + 1, y + 1).filter((t) => t.kes).length; } // "mizan yükle ve | şirketi kaydet": ad bağlaçla başlamaz ve bitmez; içinde ya da ardında virgül varsa önce iki ayrı komut denenir
          if (k.dikte && ad === 'metin') uygun = x === 0 ? a === bas : b === uc && !GUCLU.has(l[x].k);
          bedel += 2 * sinir.filter((g) => g.guclu && g.sol > l[x].i && g.sag <= l[y - 1].i).length + 0.25;
          p[ad] = { metin: s.slice(x ? l[x - 1].son : ham[a].b, sonu), kesme: tamam && l[y - 1].s < l[y - 1].son };
        }
        if (!uygun) continue; if (k.param) { p = k.param(p); if (!p) continue; }
        if (!en.length || bedel < en[0].bedel) en = [{ id: k.id, p, bedel, ...yer }]; else if (bedel === en[0].bedel) en.push({ id: k.id, p, bedel, ...yer });
        break;
      }
    }
    if (en.length > 1) { const ust = Math.max(...en.map((x) => BUL[x.id].priority)); en = en.filter((x) => BUL[x.id].priority === ust); }
    return en.length > 1 ? { cok: en, bedel: en[0].bedel, ...yer } : en[0] || null;
  }
  function dilimCoz(s, ham, a, b, ek) {
    const w = winBasi(ham, a, b); if (w < 0) return kalipCoz(s, ham, a, b, ek, KAPSAM.APP); if (w >= b) return null;
    const ic = kalipCoz(s, ham, w, b, ek, KAPSAM.WINDOWS); if (ic && !ic.cok) return { ...ic, kapsam: KAPSAM.WINDOWS, b: ham[a].b, soz: s.slice(ham[a].b, ham[b - 1].son) }; // uygulamanın bilgisayara yazan kendi işi: "Windows, fişi doldur"
    if (winDikte(ham, w, b) && b !== ek.uc) return null;
    return { id: 'windows', p: { metin: s.slice(ham[a].b, ham[b - 1].son) }, kapsam: KAPSAM.WINDOWS, /* metin ön ekiyle birlikte: ana süreç yetkiyi kullanıcının kendi sözünden yeniden okur */ bedel: 1 + 2 * ek.sinir.filter((g) => g.guclu && g.sol > w && g.sag < b).length, b: ham[a].b, s: ham[b - 1].son };
  }

  /* → { adimlar: [{ id, p, kapsam }] }    komut bütünüyle anlaşıldı
   *   { yarim: true, mesaj, bekletilen? } cümle bağlaçla ya da "-ip" ile bitti: devamı beklenir. bekletilen: devamı gelmezse kaydedilecek not
   *   { secenekler: [{ ad, adim }] }      söz birden çok komuta eşit uyuyor
   *   { yok: { id, mesaj } }              istenen şey uygulamada yok
   *   { hata: 'mesaj', parcalar }         zincirin bir parçası anlaşılmadı ya da zincir çok uzun: hiçbir adım çalıştırılmaz
   *   null                                sesli komut değil */
  function coz(metin) {
    const s = String(metin === null || metin === undefined ? '' : metin); if (s.length > MAX.karakter) return null;
    const t = s.normalize('NFC'); const l = sozcukler(t); if (!l.length || l.length > MAX.sozcuk) return null;
    const { sinir, bas, son, yarim } = sinirBul(l); if (bas >= son || sinir.length > MAX.sinir) return null; const ek = { sinir, bas, uc: son };
    const dilimler = new Map(); const dilim = (a, b) => { const k = a * 100 + b; if (!dilimler.has(k)) dilimler.set(k, dilimCoz(t, l, a, b, ek)); return dilimler.get(k); };
    const eniyi = new Map();
    const yol = (a) => {
      if (eniyi.has(a)) return eniyi.get(a); let en = null; eniyi.set(a, null);
      const bak = (b, devamlar) => { const d = dilim(a, b); if (!d) return; for (const r of devamlar) { const kalan = r === null ? { bedel: 0, l: [] } : yol(r); if (kalan && (!en || d.bedel + kalan.bedel < en.bedel)) en = { bedel: d.bedel + kalan.bedel, l: [d, ...kalan.l] }; } };
      bak(son, [null]); for (const g of sinir) if (g.sol > a && g.sag > a && g.sag < son) bak(g.sol, [g.sag]);
      eniyi.set(a, en); return en;
    };
    const y = yol(bas); const YARIM = { yarim: true, mesaj: `Cümle yarım kaldı: "${t.trim().slice(0, 80)}".` };
    if (y) {
      if (y.l.length > MAX.adim) return { hata: `Bir seferde en çok ${MAX.adim} komut söylenebilir. Hiçbiri çalıştırılmadı.` };
      const c = y.l.find((x) => x.cok); if (c) return y.l.length === 1 ? { secenekler: c.cok.slice(0, 3).map(({ id, p }) => ({ ad: ornekAdi(id, p), adim: { id, p } })) } : { hata: `Şu kısım iki anlama geliyor: "${t.slice(c.b, c.s)}" (${c.cok.slice(0, 3).map(({ id, p }) => ornekAdi(id, p)).join(' / ')}). Hiçbir adım çalıştırılmadı.` };
      const adimlar = y.l.map(({ id, p, kapsam = KAPSAM.APP, soz }) => ({ id, p, kapsam, ...(soz ? { soz } : {}) })); const e = adimlar.at(-1);
      if (yarim) {
        const dikte = (e.id === 'not.al' && e.p.metin) || (e.id === 'windows' && winDikte(l, winBasi(l, l.findIndex((x) => x.b >= y.l.at(-1).b), l.length), l.length)); if (!dikte) return YARIM;
        if (yarim !== 've' && yarim !== 'and') { e.p.metin = `${e.p.metin} ${t.slice(l[son].b, l.at(-1).son)}`; return { adimlar }; } // "not al faturayı ara sonra": yazılan metnin kendi sözü
        return { ...YARIM, bekletilen: adimlar };
      }
      if (baglayan(l[son - 1].k) && !e.p.ad && !e.p.metin) return YARIM; // "uygulamayı kapatıp"
      // "... kaydet ve kapat": kaydetmenin ardından gelen yalın "kapat" uygulamayı kapatır; başka hiçbir yalın "kapat" kapatmaz
      adimlar.forEach((x, i) => { if (x.p.yalin && i > 0 && BUL[adimlar[i - 1].id].kaydeder) adimlar[i] = { id: 'uygulama.kapat', p: {}, kapsam: KAPSAM.APP }; });
      return { adimlar };
    }
    const temiz = l.slice(bas, son).filter((x) => !DOLGU.has(x.k)); const yok = KARSILIKSIZ.find((k) => yuru(k.d, temiz, new Map([[0, {}]]), temiz.length).has(temiz.length)); if (yok) return { yok: { id: yok.id, mesaj: yok.mesaj } };
    if (yarim) return YARIM; const g = sinir.filter((x) => x.guclu); if (!g.length) return null;
    const parcalar = [bas, ...g.map((x) => x.sag)].map((a, i) => [a, i < g.length ? g[i].sol : son]).filter(([a, b]) => b > a).map(([a, b]) => { const d = dilim(a, b); return { metin: t.slice(l[a].b, l[b - 1].son), adim: d && !d.cok ? { id: d.id, p: d.p, kapsam: d.kapsam || KAPSAM.APP, ...(d.soz ? { soz: d.soz } : {}) } : null }; }); const e = parcalar.find((x) => !x.adim);
    return e && parcalar.some((x) => x.adim) ? { hata: `Şu kısmı anlamadım: "${e.metin}". Hiçbir adım çalıştırılmadı.`, parcalar } : null;
  }
  // Seçeneğin ekranda okunan adı: komutun aynı parametreli örneği ya da adı. "biraz" gibi ek bilgiler ada yansımaz
  const ayniP = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());
  const ornekler = new Map(); function ornekAdi(id, p) {
    if (!ornekler.has(id)) {
      ornekler.set(id, []); const oz = (o) => { const r = coz(o); return r && r.adimlar && r.adimlar[0].id === id ? r.adimlar[0].p : null; };
      ornekler.set(id, [...BUL[id].ornek.map((o) => [o, oz(o)]), ...BUL[id].es.filter((e) => /^\p{Lu}/u.test(Array.isArray(e) ? e[0] : e)).map((e) => (Array.isArray(e) ? e : [e, {}]))].filter(([, q]) => q));
    }
    const oz = (q) => { const { miktar, kadar, hizden, ...x } = q || {}; return x; }; const l = ornekler.get(id); const h = l.find(([, q]) => ayniP(q, p)) || l.find(([, q]) => ayniP(oz(q), oz(p))); return h ? h[0] : BUL[id].ad.replace(/^\[X\] /, '').replace(/ \(.*\)$/, '');
  }

  /* ---------- Kapsam denetimi: her adım kendi ön ekiyle yetkilenir; zincirin başındaki "Windows" sonraki adımlara geçmez ---------- */
  function kapsamHatasi(adimlar) {
    for (const a of adimlar) { const k = BUL[a.id]; if (!k) return 'Bilinmeyen komut.'; if (k.scope === KAPSAM.WINDOWS && a.kapsam !== KAPSAM.WINDOWS) return `Bu iş başka bir programda çalışır: başına "Windows" de ("${k.ornek[0]}").`; if (k.scope !== KAPSAM.WINDOWS && a.kapsam === KAPSAM.WINDOWS) return 'Bu komut uygulamanın kendi komutudur; "Windows" demeden söyle.'; }
    return '';
  }

  /* ---------- Ön kapı: kesin kalıp → niyet puanı → seçenek ya da açıklama ----------
   * baglam: { ortam, panel, dinliyor, sonGrup, deger: { mod, ... }, en }  (yalnız puanın 10'luk bağlam bölümünü ve seçenekleri etkiler)
   * → { karar: 'calistir', adimlar, puan, kesin } | { karar: 'sec', secenekler } | { karar: 'sor' | 'yarim' | 'yok' | 'hata', mesaj } */
  const motorlar = {}; const niyet = (dil) => (motorlar[dil] ||= NIYET.motor({ DERLI, EYLEM, AD_EKI, EYLEM_EKI, BOS, yuru, yerler, ornekAdi }, dil));
  const kisalt = (m, n = 70) => { const t = String(m || '').slice(0, MAX.karakter).replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  function puanla(metin, baglam) {
    const l = dolgusuz(sozcukler(String(metin || '').slice(0, MAX.karakter).normalize('NFC'))); const tr = niyet('tr').degerlendir(l, baglam); if (!baglam.en) return tr;
    const en = niyet('en').degerlendir(l, baglam); return en.puan > tr.puan ? en : tr;
  }
  const kisaAd = (k) => k.ad.replace(/ \(.*\)$|: .*$/, ''); const ortamDisi = (k) => `${kisaAd(k)}: yalnız bilgisayar sürümünde çalışır.`;
  function anla(metin, baglam = {}) {
    const r = coz(metin);
    if (r && r.adimlar) { const h = kapsamHatasi(r.adimlar); return h ? { karar: 'hata', mesaj: `${h}${r.adimlar.length > 1 ? ' Hiçbir adım çalıştırılmadı.' : ''}` } : { karar: 'calistir', adimlar: r.adimlar, puan: 100, kesin: true }; }
    if (r && r.yarim) return { karar: 'yarim', mesaj: r.mesaj, bekletilen: r.bekletilen }; if (r && r.yok) return { karar: 'yok', mesaj: r.yok.mesaj }; if (r && r.secenekler) return { karar: 'sec', secenekler: r.secenekler, puan: 100, metin };
    const w = windowsSozu(metin); if (w === '') return { karar: 'yarim', mesaj: 'Windows komutunu da söyle: "Windows, Excel’i aç".' }; if (w !== null) return { karar: 'sor', mesaj: `Bu Windows komutunu tanımadım: "${kisalt(w)}".` };
    if (r) { // zincirin anlaşılmayan parçaları tek başına puanlanır; biri bile net ve güvenli değilse hiçbir adım çalışmaz
      const l = (r.parcalar || []).map((x) => { if (x.adim) return x.adim; const k = puanla(x.metin, baglam); return k.karar === 'calistir' ? { ...k.adim, kapsam: KAPSAM.APP } : null; });
      return l.length && l.every(Boolean) && l.length <= MAX.adim && !kapsamHatasi(l) ? { karar: 'calistir', adimlar: l, puan: ESIK_CALISTIR } : { karar: 'hata', mesaj: `${r.hata}${r.parcalar ? WIN_IPUCU(baglam) : ''}` };
    }
    const k = puanla(metin, baglam); if (k.karar === 'calistir') return { karar: 'calistir', adimlar: [{ ...k.adim, kapsam: KAPSAM.APP }], puan: k.puan };
    if (baglam.ortam === 'pwa') { // söz en çok telefonda olmayan bir komuta benziyorsa yerine başkası önerilmez, nedeni söylenir
      const o = puanla(metin, { ...baglam, ortam: 'masaustu' }); if (o.bilgisayar) return { karar: 'sor', mesaj: `Bu komutu tanımadım: "${kisalt(metin)}". Bilgisayar komutları yalnız bilgisayar sürümünde çalışır.`, yakin: '', puan: 0 };
      const id = o.puan > k.puan && o.puan >= NIYET.ESIK.sor ? (o.adim ? o.adim.id : o.secenekler ? o.secenekler[0].adim.id : o.yakin) : ''; if (id && !BUL[id].ortam.includes('pwa')) return { karar: 'yok', mesaj: ortamDisi(BUL[id]) };
    } else if (k.bilgisayar) return { karar: 'sor', mesaj: `Bu bir bilgisayar işi gibi: "Windows, ${kisalt(metin)}" de.`, yakin: '', puan: 0 };
    if (k.karar === 'sec') return { ...k, metin };
    const y = k.yakin && k.yakinAd; const ek = !y ? ' Daha açık söyle ya da "komutları göster" de.' : k.yikici ? ` Şunu mu istiyorsun: "${y}"? Silen ve kapatan komutlar yalnız tam söylenince çalışır.` : k.eksik ? ` Değeri de söyle: "${y}".` : ` En yakını: "${y}".`;
    return { karar: 'sor', mesaj: `Bu komutu tanımadım: "${kisalt(metin)}".${ek}${y ? '' : WIN_IPUCU(baglam)}`, yakin: k.yakin || '', puan: k.puan };
  }
  const ESIK_CALISTIR = NIYET.ESIK.calistir; const WIN_IPUCU = (b) => (b.ortam === 'pwa' ? '' : ' Bilgisayar işiyse başına "Windows" de.');
  // Seçim kartı açıkken gelen söz: "birinci", "mikrofon", "iptal" ya da seçeneğin tam komutu → { no } | { iptal } | null. Başka hiçbir söz kabul edilmez
  function secimCoz(metin, secenekler) {
    const r = coz(metin); if (r && r.adimlar && r.adimlar.length === 1) { const i = secenekler.findIndex((x) => x.adim.id === r.adimlar[0].id && ayniP(x.adim.p, r.adimlar[0].p)); if (i >= 0) return { no: i }; }
    return niyet('tr').secimCoz(sozcukler(String(metin || '').slice(0, 200).normalize('NFC')), secenekler, sozcukler);
  }

  // Cümle eylemle mi bitiyor? Türkçede eylem sondadır: "hızı", "Kaya Tekstil şirketini" yarımdır, "şu düğmeyi göster" (anlaşılmasa da) tamdır
  function eylemleBitti(metin) { const l = dolgusuz(sozcukler(String(metin || '').slice(0, MAX.karakter).normalize('NFC'))); const k = l.length ? l.at(-1).k : ''; for (let i = k.length; i >= 2; i--) if (EYLEM_EKI.has(k.slice(i)) && EYLEM.has(k.slice(0, i))) return true; return false; }

  // Söz Copilot PRO'nun mu? Başında açık "Windows" olmayan her söz uygulamanındır: belirsiz ya da tanınmayan söz de bilgisayara geçmez
  const uygulamanin = (metin) => windowsSozu(metin) === null;

  /* ============================ 5) Zincir motoru ============================
   * u: arayüz bağdaştırıcısı (u.ortam, varsa u.durumu ve komutların çağırdığı işlevler). Adımlar sırayla ve bir önceki BİTTİKTEN sonra çalışır.
   * Başarısız adımda zincir durur: sonraki adımlar (özellikle kapatma) çalıştırılmaz ve kullanıcı uyarılır.
   * gecerli(): her yan etkiden ÖNCE sorulur; araya yeni komut, vazgeçme ya da oturum değişimi girdiyse zincir orada biter.
   * devir: iş başka bir akışa verildi (rehber, fatura) ve henüz bitmedi; ardından yıkıcı adım (kapatma, silme) çalıştırılmaz.
   * izle(adim, bitti, sonuç): adımın kendi yan etkisi yapıldı (bitti: uzun işi de bitti); çağıran, adımın kendi değiştirdiği oturumu yabancı değişimden böyle ayırır.
   * ortak: komut, karşı tarafın da duyulduğu kanaldan geldi (tek mikrofon): yıkıcı her adım onay ister. */
  async function zincir(adimlar, u, { bildir = () => {}, gecerli = () => true, izle = () => {}, onayli = false, ortak = false } = {}) {
    const yapilan = []; let devir = ''; const red = kapsamHatasi(adimlar); if (red) { bildir({ ok: false, adim: 0, tur: 'err', mesaj: `${red}${adimlar.length > 1 ? ' Hiçbir adım çalıştırılmadı.' : ''}` }); return { ok: false, kapsam: true, yapilan }; }
    const calis = async (f, yoksa) => { try { return (await f()) || { ok: true }; } catch (e) { return { ok: false, mesaj: (e && e.message) || yoksa }; } };
    for (let i = 0; i < adimlar.length; i++) {
      if (!gecerli()) return { ok: false, iptal: true, yapilan };
      const a = adimlar[i]; const k = BUL[a.id]; const kalan = adimlar.slice(i + 1); let r;
      if (devir && k.riskOf(a.p) === NIYET.RISK.yikici) { bildir({ ok: false, adim: i, tur: 'err', mesaj: `"${devir}" henüz bitmedi; bitince yeniden söyle. Çalıştırılmadı: ${[a, ...kalan].map((x) => BUL[x.id].ad).join(', ')}.` }); return { ok: false, adim: i, yapilan }; }
      if (!k.ortam.includes(u.ortam)) r = { ok: false, tur: 'info', mesaj: ortamDisi(k) };
      else {
        const soru = onayli && i === 0 ? '' : (k.onay ? k.onay(a.p, u) : '') || (ortak && a.id !== 'onayla' && k.riskOf(a.p) === NIYET.RISK.yikici ? `${kisaAd(k)}.` : '');
        if (soru) { bildir({ ok: true, adim: i, tur: 'err', soru: true, mesaj: `${soru} Onaylamak için "Hey Copilot, onayla" de.` }); return { ok: true, onay: adimlar.slice(i), soru, yapilan }; }
        r = await calis(() => k.execute(u, a.p, a), 'Komut çalıştırılamadı.'); izle(a, false, r); if (!gecerli()) return { ok: false, iptal: true, yapilan };
        if (r.ok && r.bitis) { // uzun iş: önce ne yapıldığı gösterilir, sonuç işin kendi sözünden (Promise) okunur; sonraki adım ancak o bitince başlar
          const { mesaj } = r; if (mesaj) bildir({ ok: true, adim: i, tur: r.tur || 'ok', mesaj }); r = await calis(() => r.bitis, 'İşlem tamamlanamadı.'); izle(a, true, r); if (!gecerli()) return { ok: false, iptal: true, yapilan };
        }
        if (r.ok && 'durumu' in u && !(await k.verify(u, a.p, r))) r = { ok: false, mesaj: `${kisaAd(k)}: değişiklik doğrulanamadı.` };
      }
      if (!r.ok) { bildir({ ok: false, adim: i, tur: r.tur || 'err', mesaj: `${r.mesaj || `${k.ad}: yapılamadı.`}${kalan.length ? `${/[.!?]$/.test(r.mesaj || '.') ? '' : '.'} Sonraki adım çalıştırılmadı: ${kalan.map((x) => BUL[x.id].ad).join(', ')}.` : ''}` }); return { ok: false, adim: i, yapilan, ...(r.onayIste ? { onay: r.onayIste, soru: r.soru } : {}) }; }
      yapilan.push(a.id); if (r.devir) devir = kisaAd(k); if (r.mesaj) bildir({ ok: true, adim: i, tur: r.tur || 'ok', mesaj: r.mesaj });
    }
    return { ok: true, yapilan };
  }

  /* ---------- Kayıtlı şirket eşleme: tam ad → baştan → içinde; birden çok aday varsa seçilmez ---------- */
  const adSade = (x) => katla(x).replace(/[^a-z0-9]+/g, '');
  function sirketBul(ad, liste) {
    const k = adSade(ad); if (!k) return null; const l = liste.map((x) => [x, adSade(x)]).filter(([, y]) => y);
    const tam = l.find(([, y]) => y === k); if (tam) return { ad: tam[0], tam: true }; if (k.length < 3) return null;
    for (const f of [(y) => y.startsWith(k) || (y.length > 3 && k.startsWith(y)), (y) => y.includes(k)]) { const a = l.filter(([, y]) => f(y)); if (a.length === 1) return { ad: a[0][0] }; if (a.length > 1) return { cok: a.map(([x]) => x) }; }
    return null;
  }

  // Seçim kutusundaki seçenek: tam ya da parçalı ad; olmazsa her sözcük seçenekte karşılık bulmalı ve sonuç tek olmalı ("bankalar" → "102 Banka", "mal alımı" → "Alış: ticari mal")
  const ES_SECENEK = { alimi: 'alis', alim: 'alis', satimi: 'satis' }; const yakin = (a, b) => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a)));
  function secenekBul(metin, liste) {
    const r = sirketBul(metin, liste); if (r) return r; const g = sozcukler(metin).map((t) => ES_SECENEK[t.k] || t.k).filter((k) => !DOLGU.has(k)).slice(0, 6); if (!g.length) return null;
    const a = liste.filter((x) => { const y = sozcukler(x).map((t) => t.k); return g.every((k) => y.some((z) => yakin(k, z))); }); return a.length === 1 ? { ad: a[0] } : a.length ? { cok: a } : null;
  }

  // Yardım penceresinin içeriği kayıt defterinin kendisidir
  const yardim = (ortam) => Object.entries(GRUP).map(([grup, ad]) => ({ grup, ad, komutlar: KAYIT.filter((k) => k.grup === grup && k.ortam.includes(ortam)).map((k) => ({ id: k.id, ad: k.ad, ornek: k.ornek, kisayol: k.kisayol || '' })) })).filter((g) => g.komutlar.length);

  // Çakışma taraması için: söze en ucuz bedelle uyan BÜTÜN komutlar, öncelik uygulanmadan önce (yalnız testler kullanır)
  function uyanlar(metin) { const t = String(metin || '').normalize('NFC'); const l = dolgusuz(sozcukler(t)); if (!l.length) return []; const b = new Map([[0, {}]]); return DERLI.filter(({ k, l: kl }) => k.id !== 'windows' && kl.some(({ d }) => { const m = yuru(d, l, b, l.length).get(l.length); return m && !Array.isArray(m.ad) && !Array.isArray(m.metin); })).map(({ k }) => k.id); }

  return { MAX, GRUP, KAYIT, KARSILIKSIZ, KAPSAM, MAKRO, YER, DOLGU, katla, sozcukler, sayiOku, coz, anla, puanla, secimCoz, windowsSozu, windowsDevami, eylemleBitti, uygulamanin, uyanlar, zincir, yardim, adTemizle, sirketBul, secenekBul, ornekAdi };
}));

/* ============================================================
 * Arayüz bağlantısı: komutlar ekrandaki GERÇEK düğme, seçim kutusu ve kaydırıcıları kullanır; ikinci bir işleyiş yazılmaz.
 *  • Ekran Rehberi'nden gelen söz: 'sesli-komut' (ana süreç yalnız ana pencereye gönderir).
 *  • Dinle açıkken gelen söz: window.sesliKomutAyir, app.js'in ses iletisi işleyicisinden çağrılır. "Hey Copilot" sözünden sonra söylenen,
 *    anlaşılsa da anlaşılmasa da soru akışına, aday belleğine ve modele girmez.
 *  • Bilgisayar komutu: yalnız "Windows ..." ön ekiyle, 'sesli-islem' üzerinden ana sürece gider; ana süreç ön eki yeniden denetler.
 *  • Sonuç: her adımın başarısı işleyicinin döndürdüğü sözden (Promise) ve uygulamanın gerçek durumundan okunur; bildirimin renginden okunmaz.
 *  • Onay: yıkıcı işlem yalnız "Hey Copilot, onayla" ya da karttaki düğmeyle, istendiği şirket, dinleme oturumu ve pencerede geçerlidir.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof bridge !== 'undefined' && typeof showToast === 'function') (() => {
  const S = window.SESLI_KOMUT; const mobil = !window.electronAPI; const kok = document.documentElement; const BUL = new Map(S.KAYIT.map((k) => [k.id, k]));
  const ok = (mesaj = '', ek = {}) => ({ ok: true, mesaj, ...ek }); const olmadi = (mesaj, ek = {}) => ({ ok: false, mesaj, ...ek }); const BILGI = { tur: 'info' }; const IPTAL = { ok: false, iptal: true, mesaj: '' };
  const uyu = (ms) => new Promise((r) => { setTimeout(r, ms); });
  async function olana(kosul, sure = 3000) { const t = Date.now(); while (!kosul()) { if (Date.now() - t > sure) return false; await uyu(40); } return true; }
  const sureli = (soz, ms, deger) => new Promise((coz, red) => { const t = setTimeout(() => coz(deger), ms); Promise.resolve(soz).then((v) => { clearTimeout(t); coz(v); }, (e) => { clearTimeout(t); red(e); }); });
  const degisti = (e, olay = 'change') => e.dispatchEvent(new Event(olay, { bubbles: true }));
  const yazi = (e) => String(e.textContent || '').trim(); const kelime = (s) => (String(s || '').match(/[\p{L}\p{N}]+/gu) || []).length;
  // Telefonda yönetilecek pencere yoktur (undefined). Masaüstünde false: ana süreç işi yapamadı
  const pencereIs = (ad, deger) => (mobil ? Promise.resolve() : bridge.invoke('sesli-islem', ad, deger).catch((e) => { throw new Error(stripIpcPrefix((e && e.message) || e)); }));

  /* ---------- Komut oturumu ve kimlik ----------
   * no: geçerli komutun sırası. Yeni komut ve "vazgeç" artırır; eskisi, her yan etkisinden önce sorduğu hala() ile durur.
   * kimlik(): onay ve zincir, istendiği şirkete, dinleme oturumuna ve pencereye bağlıdır; biri değişince geçersiz olur. */
  const PENCERE = Array.from(crypto.getRandomValues(new Uint32Array(2)), (x) => x.toString(36)).join('-');
  let no = 0; const nobetci = () => { const bu = no; return () => bu === no; };
  const kimlik = () => ({ sirket: activeCompanyKey, oturum: listenGen, pencere: PENCERE });
  const fark = (a) => { const b = kimlik(); return Object.keys(b).find((x) => a[x] !== b[x]) || ''; };

  /* ---------- Bildirim ve işin gerçek sonucu ---------- */
  let kendi = null; // sesli komutun kendi son bildirimi: uygulamanınkiyle karışmasın
  function bildir({ mesaj, tur }) { if (!mesaj) return; showToast(`🎤 ${mesaj}`, tur); kendi = sonBildirim; toastBar.classList.add('komut'); } // .komut: Göz Teması şeridinde de görünür
  const yeniBildirim = () => { const once = sonBildirim; return () => (sonBildirim && sonBildirim !== once && sonBildirim !== kendi ? sonBildirim : null); };
  const SURE_MS = 185000; const SURUYOR = Symbol('sürüyor'); const DOLDU = Symbol('doldu');
  // baslat(): işin değeri ya da sözü (Promise). false → yapılmadı. Uygulamanın o sırada verdiği bildirim yalnız ekranda okunacak metindir
  async function sonucla(baslat, { mesaj = '', yok = 'İşlem tamamlanamadı.', sure = SURE_MS } = {}) {
    const bak = yeniBildirim(); const soz = Promise.resolve(baslat()); const ilk = await Promise.race([soz, uyu(0).then(() => SURUYOR)]);
    const hata = () => { const b = bak(); return olmadi(b ? b.msg : yok, { tur: b && b.type !== 'ok' ? b.type : 'err' }); }; if (ilk === false) return hata();
    const b = bak(); const r = { ok: true, mesaj: b ? b.msg : mesaj, tur: b ? b.type : 'ok' }; if (ilk !== SURUYOR) return r;
    return { ...r, bitis: sureli(soz, sure, DOLDU).then((v) => (v === DOLDU ? olmadi(`İşlem ${Math.floor(sure / 60000)} dakikada bitmedi.`) : v === false ? hata() : ok('', { tur: undefined }))) };
  }
  // Öğeye olay verir ve işleyicisinin sonucunu okur: isBildir kaydı (app.js) ya da onclick / onchange işlevinin dönüş değeri
  function olayla(e, olay, ver) {
    const ad = `on${olay}`; const asil = e[ad]; let donus; isSonuclari.delete(e);
    const sargi = typeof asil === 'function' ? function isle(o) { donus = asil.call(this, o); return donus; } : null;
    if (sargi) e[ad] = sargi; try { ver(); } finally { if (sargi && e[ad] === sargi) e[ad] = asil; }
    return isSonuclari.has(e) ? isSonuclari.get(e) : donus;
  }
  async function tikla(hedef, { mesaj = '', yok = '', gorunur = false, sure } = {}) {
    const b = typeof hedef === 'string' ? $(hedef) : hedef; if (!b || b.disabled || b.hidden || (gorunur && b.style.display === 'none')) return olmadi(yok || 'Bu düğme şu an kullanılamıyor.', BILGI);
    return sonucla(() => olayla(b, 'click', () => b.click()), { mesaj, sure });
  }
  async function sec(id, deger, etiket = '', { yok } = {}) {
    const s = typeof id === 'string' ? $(id) : id; const o = s && [...s.options].find((x) => x.value === String(deger)); if (!o || s.disabled) return olmadi('Bu seçenek kullanılamıyor.', BILGI);
    const mesaj = /^[^:]{2,8}: /.test(yazi(o)) || !etiket ? yazi(o) : `${etiket}: ${yazi(o)}`; if (s.value === o.value) return ok(mesaj);
    return sonucla(() => olayla(s, 'change', () => { s.value = o.value; degisti(s); }), { mesaj, yok });
  }
  // Başlatılan işin sonunu bekler (zincir de bekler; burada, ardından başka bir iş yapılacaksa kullanılır)
  const sonunda = async (r) => (r.ok && r.bitis ? r.bitis : r);
  const secilir = (s) => [...s.options].filter((o) => o.value || /^Otomatik/.test(yazi(o))).map(yazi); // "Seç..." seçenek değildir

  /* ---------- Paneller ve modlar ---------- */
  const PANEL = { ayarlar: ['settings', 'settingsBtn', 'Ayarlar'], notlar: ['notesPanel', 'notesBtn', 'Notlar'], prova: ['provaPanel', 'provaBtn', 'Prova'], studyo: ['studyoPanel', 'studyoBtn', 'Stüdyo'], beyan: ['beyanPanel', 'beyanBtn', 'Beyanname'], masraf: ['masrafPanel', 'masrafBtn', 'Masraf'], mevzuat: ['mevzuatPanel', 'mevzuatBtn', 'Mevzuat'], komut: ['komutPanel', '', 'Komut listesi'], gecikme: ['latPanel', 'latStatus', 'Gecikme paneli'] };
  const acikMi = (ad) => $(PANEL[ad][0])?.style.display === 'flex'; const acikPanel = () => Object.keys(PANEL).find(acikMi) || '';
  const gozAcik = () => kok.classList.contains('goz');
  const ANAHTAR = {
    oto: ['Otomatik cevap', () => autoMode, () => autoBtn.click()], prompter: ['Prompter', () => teleprompter, () => tpBtn.click()],
    kamera: ['Kamera modu', () => camBtn.classList.contains('auto-on'), () => camBtn.click()], goz: ['Göz Teması', gozAcik, () => $('gozBtn').click()],
    gizli: ['Gizli mod', () => isProt, () => protectBtn.click()], tiklama: ['Tıklama geçişi', () => popupRoot.classList.contains('ghost'), (ac) => pencereIs('tiklama', ac)]
  };
  async function anahtar(ad, ac) {
    const [etiket, durum, degistir] = ANAHTAR[ad]; if (durum() === ac) return ok(`${etiket} zaten ${ac ? 'açık' : 'kapalı'}.`, BILGI);
    if (ad === 'kamera' && gozAcik()) { const hala = nobetci(); const r = await anahtar('goz', false); if (!hala()) return IPTAL; if (!r.ok) return r; } // şeritteyken kamera moduna geçilmez
    if ((await degistir(ac)) === false || !await olana(() => durum() === ac)) return olmadi(`${etiket} değiştirilemedi.`);
    return ad === 'gizli' && !ac ? ok('Gizli mod KAPALI: pencere ekran paylaşımında görünüyor.', { tur: 'err' }) : ok(`${etiket} ${ac ? 'açıldı' : 'kapandı'}.`);
  }
  async function panel(ad, ac, altKalsin = false) {
    if (ad === 'canli') { closePanels(); return ok('Canlı mülakat ekranı.'); }
    const [, dugme, etiket] = PANEL[ad]; const hala = nobetci();
    if (ac) { // gizli pencerede ve şeritte panel görünmez
      if ((await pencereIs('goster')) === false) return olmadi('Pencere gösterilemedi.'); if (!hala()) return IPTAL;
      if (gozAcik()) { const r = await anahtar('goz', false); if (!hala()) return IPTAL; if (!r.ok) return r; }
    }
    if (ac && window.TEMBEL && !window.TEMBEL.hazir(ad)) { try { await window.TEMBEL.yukle(ad); } catch { return olmadi(`${etiket} yüklenemedi.`); } if (!hala()) return IPTAL; } // Beyan ve Masraf modülleri ilk kullanımda yüklenir (renderer/tembel.js)
    if (ac && !altKalsin && window.MODUL && window.MODUL.PANEL[ad]) window.MODUL.ana(ad); // komutlar panelin kendi düğmelerine basar: alt sekme açıksa ana görünüme dönülür
    if (acikMi(ad) === ac) return ok(`${etiket} zaten ${ac ? 'açık' : 'kapalı'}.`, BILGI);
    if (dugme) $(dugme).click(); else if (ac) listeAc(); else listeKapat();
    return acikMi(ad) === ac ? ok(`${etiket} ${ac ? 'açıldı' : 'kapandı'}.`) : olmadi(`${etiket} ${ac ? 'açılamadı' : 'kapatılamadı'}.`);
  }
  // Paneli açar; komut hâlâ geçerliyse f'yi çalıştırır. Araya giren yeni komuttan sonra hiçbir düğmeye basılmaz
  async function panelde(ad, f, altKalsin) { const hala = nobetci(); const r = await panel(ad, true, altKalsin); return !hala() ? IPTAL : r.ok ? f() : r; }
  async function kapat() {
    if (window.PALET_ACIK && window.PALET_ACIK()) { window.PALET_KAPAT(); return ok('Komut paleti kapandı.'); }
    const p = acikPanel(); if (p) { closePanels(); return ok(`${PANEL[p][2]} kapandı.`); }
    const m = ['goz', 'kamera', 'tiklama'].find((x) => ANAHTAR[x][1]()); if (m) return anahtar(m, false);
    return ok('Kapatılacak açık panel ya da mod yok. Uygulama için "uygulamayı kapat" de.', BILGI);
  }

  /* ---------- Dinleme, ses, cevap ---------- */
  async function dinle(ac) {
    if (ac) {
      if (isListening && !isStarting) return ok('Dinleme zaten açık.', BILGI);
      if (isStarting) { await olana(() => !isStarting, 20000); return isListening ? ok('Dinleme başladı.') : olmadi('Dinleme başlatılamadı.'); }
      const r = await sonunda(await tikla('listenBtn')); return r.ok && isListening ? ok('Dinleme başladı.') : olmadi(r.mesaj || 'Dinleme başlatılamadı.');
    }
    if (!isListening && !isStarting) return ok('Dinleme zaten kapalı.', BILGI); $('listenBtn').click();
    return ok(mobil ? 'Dinleme durdu. Yeniden başlatmak için Dinle’ye dokun.' : 'Dinleme durdu.');
  }
  // Dinleme sürerken kaynak değişince ses hattı yeniden kurulur. Sonuç, yeni kaynak gerçekten dinlemeye başlayınca bellidir; zincirin sonraki adımı bunu bekler
  const KANAL = { mic: 'Mikrofon', system: 'Sistem sesi' }; const KAYNAK_ADI = { mic: 'yalnız mikrofon', system: 'yalnız sistem sesi', both: 'çift kanal' };
  async function sesKaynagi(v, mesaj = '') {
    if ($('audioSource').value === v) return ok(`Ses kaynağı zaten ${KAYNAK_ADI[v]}.`, BILGI); const canli = isListening || isStarting;
    const r = await sec('audioSource', v, '', { yok: 'Dinleme yeni ses kaynağıyla başlatılamadı.' });
    return r.ok ? { ...r, tur: 'ok', mesaj: `${mesaj || `Ses kaynağı: ${KAYNAK_ADI[v]}.`}${canli && v === 'system' ? ' Dinle durana kadar sesli komut duyulmaz.' : ''}` } : r;
  }
  async function kanal(ad, ac) {
    const v = $('audioSource').value; const diger = ad === 'mic' ? 'system' : 'mic'; if ((v === 'both' || v === ad) === ac) return ok(`${KANAL[ad]} zaten ${ac ? 'açık' : 'kapalı'}.`, BILGI);
    if (!ac && v === ad) return olmadi(`Tek ses kaynağı ${KANAL[ad]}. Önce ${KANAL[diger]} kaynağını aç ya da "dinlemeyi durdur" de.`, BILGI);
    return sesKaynagi(ac ? 'both' : diger, `${KANAL[ad]} ${ac ? 'açıldı' : 'kapandı'}.`);
  }
  const sesYenile = () => (isListening ? tikla('audioRefreshBtn', { mesaj: 'Ses bağlantısı yenileniyor.' }) : olmadi('Dinleme kapalı: yenilenecek ses bağlantısı yok. "Dinlemeyi aç" de.', BILGI));
  function dil(d) { // "dili değiştir": Türkçe ↔ İngilizce; TR+EN ve OTO'da hangisinin istendiği sorulur
    if (d !== 'degis') return sec('lang', d, 'Dil'); const s = $('lang').value; return s === 'tr' || s === 'en' ? sec('lang', s === 'tr' ? 'en' : 'tr', 'Dil') : ok(`${yazi($('lang').selectedOptions[0])} seçili. "İngilizceye geç" ya da "Türkçeye geç" de.`, BILGI);
  }
  const HIZLAR = ['slow', 'normal', 'fast'];
  const hiz = (yon) => { const i = HIZLAR.indexOf($('paceSelect').value) + yon; return HIZLAR[i] ? sec('paceSelect', HIZLAR[i], 'Hız') : ok(`Hız zaten en ${yon < 0 ? 'yavaş' : 'hızlı'} kademede.`, BILGI); };
  const kartDugmesi = (ad) => { for (const k of [...answerBox.querySelectorAll('.qa-card')].reverse()) { const b = [...k.querySelectorAll('.card-actions button')].find((x) => yazi(x) === ad || (ad === 'Kopyala' && yazi(x) === 'Kopyalandı') || (ad === 'Dondur' && yazi(x) === 'Donduruldu')); if (b) return [k, b]; } return null; };
  // Zincirde sonraki adım ("cevapla ve cevabı kopyala") cevap tamamlanınca başlar. Sonuç cevabın kendi sözünden (job.done) okunur: yarım kalan ya da hata veren cevapta zincir durur
  function cevapBitince(r) {
    const is = visibleJob; if (!r.ok || !is) return r;
    return { ...r, bitis: sureli(is.done, 90000, DOLDU).then(async (v) => { if (v !== DOLDU && is.state === 'done') await olana(() => visibleJob !== is, 3000); return v !== DOLDU && is.state === 'done' ? ok('', { tur: undefined }) : olmadi('Cevap tamamlanmadı.'); }) };
  }
  const cevapla = async () => cevapBitince(await tikla('askBtn', { mesaj: 'Cevap hazırlanıyor.' }));
  const ekranTara = () => tikla('studyoTam', { mesaj: 'Ekran taranıyor.' });
  function kurtarma() { return $('kurtarma').classList.contains('acik') ? tikla('kurtarma', { mesaj: 'Kurtarma cümlesi kapandı.' }) : ok('Açık kurtarma cümlesi yok.', BILGI); }
  async function kart(ad, { cift = false, ...x } = {}) {
    const h = kartDugmesi(ad); if (!h) return olmadi(x.yok || 'Hazır cevap kartı yok.', BILGI); if (ad !== '×') scrollCardIntoView(h[0], true);
    const hala = nobetci(); const r = await tikla(h[1], x); if (!cift || !r.ok) return ad === 'Yeniden Üret' ? cevapBitince(r) : r; return hala() ? tikla(h[1], x) : IPTAL;
  }
  function cevir(dil) {
    const h = kartDugmesi('EN/TR'); const a = h && h[0].querySelector('.qa-a'); const AD = { tr: 'Türkçe', en: 'İngilizce' };
    if (a && (dil === 'tr' || dil === 'en') && NLP.detectLang(getRaw(a), '', '') === dil) return ok(`Cevap zaten ${AD[dil]}.`, BILGI);
    return kart('EN/TR', { mesaj: 'Cevap çevriliyor.' });
  }
  function dondur(ac) { const h = kartDugmesi('Dondur'); if (!h) return olmadi('Hazır cevap kartı yok.', BILGI); return h[0].classList.contains('pinned') === ac ? ok(`Kart zaten ${ac ? 'dondurulmuş' : 'serbest'}.`, BILGI) : tikla(h[1], { mesaj: ac ? 'Cevap donduruldu.' : 'Dondurma kaldırıldı.' }); }
  function duzenleme(ad) { const b = [...answerBox.querySelectorAll('.edit-bar button')].find((x) => yazi(x) === ad); return b ? tikla(b, { mesaj: ad === 'Kaydet' ? 'Düzeltme kaydedildi.' : 'Düzenleme iptal edildi.' }) : olmadi('Açık bir düzenleme yok.', BILGI); }
  async function takip(sira) { const l = [...answerBox.querySelectorAll('.takip')].at(-1); const b = l && l.querySelectorAll('.takip-q')[sira - 1]; return b ? cevapBitince(await tikla(b, { mesaj: 'Takip sorusu cevaplanıyor.' })) : olmadi('Bu sırada önerilmiş takip sorusu yok.', BILGI); }
  function durdur() {
    let n = 0; if (window.speechSynthesis?.speaking) { window.speechSynthesis.cancel(); n++; } ['studyoDur', 'faturaDur', 'masrafDur'].forEach((id) => { const b = $(id); if (b && b.style.display !== 'none') { b.click(); n++; } });
    if (visibleJob || String(pendingTranscript).trim() || !n) cancelEverything(); return ok('Durduruldu.');
  }
  function sohbetTemizle() { clearHistory(); return ok('Sohbet temizlendi.'); }

  /* ---------- Görünüm ---------- */
  const kayan = () => { const p = gozAcik() ? '' : acikPanel(); return p && p !== 'gecikme' ? $(PANEL[p][0]) : null; };
  function kaydir(yon) { const p = kayan(); if (p) p.scrollBy({ top: yon * Math.max(60, p.clientHeight * 0.7), behavior: 'auto' }); else scrollAnswers(yon); return ok(yon > 0 ? 'Aşağı kaydırıldı.' : 'Yukarı kaydırıldı.'); }
  function uc(yon) { const e = kayan() || answerBox; userScrollAt = Date.now(); e.scrollTop = yon < 0 ? 0 : e.scrollHeight; return ok(yon < 0 ? 'Başa dönüldü.' : 'Sona gidildi.'); }
  function opaklik(yuzde, fark_ = 0) {
    const s = $('opacitySlider'); const alt = Math.round(Number(s.min || 0.35) * 100); const istenen = Math.round(yuzde === null ? Number(s.value) * 100 + fark_ : yuzde);
    s.value = String(Math.min(100, Math.max(alt, istenen)) / 100); degisti(s, 'input'); return ok(`Opaklık %${Math.round(Number(s.value) * 100)}${istenen < alt ? ' (en düşük değer)' : ''}.`);
  }
  async function yaziBoyu(boyut, yon = 0) {
    const s = $('fontSizeSelect'); const l = [...s.options].map((o) => parseInt(o.value, 10)); const simdi = parseInt(s.value, 10) || 13; const istenen = boyut === null ? simdi + yon : Math.round(boyut); const v = Math.min(Math.max(...l), Math.max(Math.min(...l), istenen));
    const r = await sec('fontSizeSelect', `${v}px`); return r.ok ? ok(`Yazı ${v} piksel${v !== istenen ? ` (en ${istenen > v ? 'büyük' : 'küçük'} boyut)` : ''}.`) : r;
  }
  function isaretle(e) { e.scrollIntoView({ block: 'center' }); e.classList.add('sesli-isaret'); setTimeout(() => e.classList.remove('sesli-isaret'), 8000); }

  /* ---------- Stüdyo, Beyanname, Prova ---------- */
  // [panel, düğme, giriş, alt sekme?]: alt sekmedeki seçici için önce o sekme açılır (düğmeyi modülün kendisi çizer)
  const DOSYA = { xml: ['studyo', 'xmlBtn', 'xmlDosya'], fatura: ['studyo', 'studyoGorselBtn', 'studyoGorsel'], denetim: ['studyo', 'studyoDosyaBtn', 'studyoDosya'], mizan: ['beyan', 'beyanDosyaBtn', 'beyanDosya'], yedek: ['ayarlar', 'yedekImportBtn', 'yedekFile'], masraf: ['masraf', 'masrafYukleBtn', 'masrafDosya'],
    ekstre: ['studyo', 'yaslandirmaDosyaBtn', 'yaslandirmaDosya', 'yaslandirma'], oncekimizan: ['beyan', 'mizanOncekiDosyaBtn', 'mizanOncekiDosya', 'mizanfark'], carimizan: ['beyan', 'mizanCariDosyaBtn', 'mizanCariDosya', 'mizanfark'], malimizan: ['beyan', 'maliTabloDosyaBtn', 'maliTabloDosya', 'malitablo'], malionceki: ['beyan', 'maliOncekiDosyaBtn', 'maliOncekiDosya', 'malitablo'],
    bankaekstre: ['masraf', 'bankaEkstreDosyaBtn', 'bankaEkstreDosya', 'banka'], topluxml: ['masraf', 'topluXmlDosyaBtn', 'topluXmlDosya', 'xml'], mutbiz: ['beyan', 'mutabakatBizDosyaBtn', 'mutabakatBizDosya', 'mutabakat'], mutkarsi: ['beyan', 'mutabakatKarsiDosyaBtn', 'mutabakatKarsiDosya', 'mutabakat'] };
  const SECICI_MS = 180000; let seciciBitir = null; // açık dosya seçiminin TEK temizleyicisi: seçildi, vazgeçildi, süre doldu ya da yeni komut geldi
  function seciciBekle(giris) {
    seciciBitir?.('yeni'); isSonuclari.delete(giris);
    return new Promise((coz) => {
      const secildi = () => bitir('secildi'); const iptal = () => bitir('iptal'); const saat = setTimeout(() => bitir('sure'), SECICI_MS);
      function bitir(neden) { if (seciciBitir !== bitir) return; seciciBitir = null; clearTimeout(saat); giris.removeEventListener('change', secildi); giris.removeEventListener('cancel', iptal); coz(neden); }
      seciciBitir = bitir; giris.addEventListener('change', secildi); giris.addEventListener('cancel', iptal);
    });
  }
  const YEDEK_SORUSU = 'Seçilen yedek içe aktarılacak; şu anki ayar ve kayıtların yerine geçer.'; const YEDEK_DEGISTI = 'Onay geçersiz: seçilen yedek değişti. Hiçbir şey yapılmadı; yedeği yeniden seç.';
  async function dosya(ad) {
    if (ad === 'excel') ad = acikPanel() === 'beyan' ? 'mizan' : 'denetim'; // "Excel yükle": Beyanname açıksa mizan, değilse Stüdyo'daki denetim
    const [p, id, girisId, alt] = DOSYA[ad];
    if (alt) { const hala = nobetci(); const r = await modul(alt); if (!hala()) return IPTAL; if (!r.ok) return r; if (!$(id) || !$(girisId)) return olmadi('Bu dosya seçici şu an ekranda yok.', BILGI); }
    return panelde(p, async () => {
      const b = $(id); const giris = $(girisId); const d = b.closest('details'); if (d) d.open = true; if (b.disabled) return olmadi('Önceki dosya hâlâ okunuyor.', BILGI);
      const bak = yeniBildirim();
      const okundu = seciciBekle(giris).then(async (neden) => {
        if (neden === 'yeni') return IPTAL; if (neden !== 'secildi') return olmadi(neden === 'sure' ? 'Dosya 3 dakikada seçilmedi.' : 'Dosya seçilmedi.');
        const v = await sureli(isSonuclari.get(giris), SURE_MS, DOLDU); // okuyan işleyicinin kendi sonucu
        if (v === DOLDU || v === false) { const m = bak(); return olmadi(m ? m.msg : 'Dosya okunamadı.'); }
        // Yedek, seçilince değil onaylanınca uygulanır: onayı kendi kaydıyla istenir, başka bir onay düğmesine bağlanmaz
        return ad === 'yedek' ? olmadi('Yedek henüz uygulanmadı; uygulamak için "Hey Copilot, onayla" de.', { tur: 'info', onayIste: [{ id: 'yedek.uygula', p: {}, kapsam: S.KAPSAM.APP }], soru: YEDEK_SORUSU }) : ok('', { tur: undefined });
      });
      // Tarayıcı dosya seçiciyi yalnız dokunuşla açar: masaüstünde ana süreç basar, telefonda düğme işaretlenir
      if (mobil) { isaretle(b); return ok('Dosya seçici dokunuş ister: işaretli düğmeye dokun.', { tur: 'info', bitis: okundu }); }
      let acildi = false; try { acildi = (await pencereIs('dosya', id)) !== false; } finally { if (!acildi) seciciBitir?.('yeni'); }
      return acildi ? ok('Dosya seçici açıldı.', { bitis: okundu }) : olmadi('Dosya seçici açılamadı.');
    }, !!alt);
  }
  async function fatura(yon) {
    const b = $('faturaBtn'); if (mobil && !window.STUDYO_ARAC?.gorsel()) return panelde('studyo', () => { isaretle(b); return ok('Fotoğraf seçmek için işaretli düğmeye dokun.', BILGI); });
    if (!yon) return tikla(b, { mesaj: 'Fatura okunuyor.' }); return b.disabled ? olmadi('Bu düğme şu an kullanılamıyor.', BILGI) : sonucla(() => window.FATURA_ISLE({ yon }), { mesaj: `${yon === 'alis' ? 'Alış' : 'Satış'} faturası okunuyor.` });
  }
  const gizliMi = (e, kutu) => { for (let x = e; x && x !== kutu; x = x.parentElement) if (x.hidden || x.style.display === 'none' || (x !== e && /^details$/i.test(x.tagName) && !x.open)) return true; return false; };
  // Açık paneldeki (yoksa Stüdyo, Beyanname, sonra Masraf) en üstteki eşleşen düğme. Stüdyo'da en yeni kart en üsttedir
  // Excel / CSV / grafik düğmeleri: açık çalışma paneli önce. Mevzuat ve Prova'da yalnız açık alt sekmenin (Mükellefler, Teklif...) içinde aranır;
  // ana görünümlerinde (duyurular, prova soruları) indirme düğmesi aranmaz
  const aracSirasi = () => { const l = ['studyo', 'beyan', 'masraf']; const p = acikPanel(); return l.includes(p) ? [p, ...l.filter((x) => x !== p)] : (p === 'mevzuat' || p === 'prova') && altBolum(p) ? [p, ...l] : l; };
  const altBolum = (p) => (acikMi(p) && window.MODUL && window.MODUL.acikBolum(p)) || null; const aramaKoku = (p) => altBolum(p) || $(PANEL[p][0]); // alt sekme açıksa yalnız onun içinde aranır
  function aracBul(desen, yalniz) { for (const p of yalniz ? [yalniz] : aracSirasi()) { const k = aramaKoku(p); const b = [...k.querySelectorAll('button')].find((x) => desen.test(yazi(x)) && !x.disabled && !gizliMi(x, k)); if (b) return [p, b]; } return null; }
  async function arac(desen, { panel: yalniz, yok, mesaj }) { const h = aracBul(desen, yalniz); return h ? panelde(h[0], () => tikla(h[1], { mesaj }), !!altBolum(h[0])) : olmadi(yok, BILGI); }
  // Fişi başka programın ekranına yazmak bilgisayar işidir: "Windows" ön ekini ana süreç de görür, düğme ancak ondan sonra işler
  async function fisDoldur(soz) { const hala = nobetci(); if ((await pencereIs('fis-izni', String(soz || ''))) === false) return olmadi('Bu iş başka bir programda çalışır: "Windows, fişi ekranda göster" de.'); if (!hala()) return IPTAL;
    const r = await arac(/^Ekranda Göster/, { yok: 'Ekrana yazılacak hazır fiş yok.', mesaj: 'Fişin yazılacağı yer aranıyor.' }); return { ...r, devir: true, ...(r.bitis ? { bitis: r.bitis.then((x) => ({ ...x, devir: true })) } : {}) }; // rehber fişi yalnız teslim aldı: yazma, kullanıcının onayından sonra biter
  }
  const DONEM = ['kdv2', 'kapanis', 'vuk'];
  const detay = (id) => $(id).closest('details');
  const BOLUM = { sablon: ['studyo', () => detay('studyoSablon')], yevmiye: ['studyo', () => detay('studyoYevSektor')], denetim: ['studyo', () => detay('studyoDosyaBtn')], katalog: ['beyan', () => $('beyanKatalog')], telaffuz: ['notlar', () => $('telaffuzKarti')], kalip: ['notlar', () => $('kaliplar')], kimlik: ['ayarlar', () => $('kimlikKutu')], mevzuat: ['ayarlar', () => detay('regulationDates')] };
  BOLUM.saglik = ['beyan', () => kartBasligi('Mizan sağlığı'), 'Mizan sağlığı', 'Önce mizan ya da muavin yükle.']; BOLUM.capraz = ['beyan', () => kartBasligi('Çapraz kontrol raporu'), 'Çapraz kontrol raporu', 'Önce mizan ya da muavin yükle.'];
  DONEM.forEach((ad, i) => { BOLUM[ad] = ['beyan', () => [...$('donemAraclar').children].filter((x) => /^details$/i.test(x.tagName))[i]]; });
  async function bolum(ad, ac) {
    const [p, bul] = BOLUM[ad]; const hala = nobetci(); if (ac) { const r = await panel(p, true); if (!hala()) return IPTAL; if (!r.ok) return r; } const d = bul(); if (!d) return olmadi(BOLUM[ad][3] || 'Bu bölüm yüklenemedi.', BILGI);
    const baslik = BOLUM[ad][2] || yazi(d.firstElementChild).replace(/\s*[(:].*$/, ''); if (d.open !== ac) { d.open = ac; await uyu(60); } if (ac) d.scrollIntoView({ block: 'start' }); return ok(`${baslik}: ${ac ? 'açık' : 'kapalı'}.`);
  }
  // Bölümü açar; komut hâlâ geçerliyse kutusuyla f'yi çalıştırır
  async function bolumde(b, f) { const hala = nobetci(); const r = await bolum(b, true); return !hala() ? IPTAL : r.ok ? f(BOLUM[b][1]()) : r; }
  const alanlar = (kutu, etiket) => [...kutu.querySelectorAll('.st-form label')].filter((l) => yazi(l.firstElementChild).startsWith(etiket)).map((l) => l.querySelector('select, input'));
  const form = (b, etiket, deger, { sira, yok }) => bolumde(b, (kutu) => {
    const bul = () => { const k = sira ? [...kutu.querySelectorAll('.st-kart')].filter((x) => x.querySelector('.st-form'))[sira - 1] : kutu; return k ? alanlar(k, etiket) : []; }; const l = bul();
    if (sira && !l.length && alanlar(kutu, etiket).length) return olmadi(`${sira}. kalemde bu seçenek yok.`, BILGI);
    if (!l.length) return olmadi(yok, BILGI); if (l.length > 1) return olmadi(`${l.length} kalem var. Hangisi olduğunu söyle: "birinci kalemde ...".`, BILGI);
    const o = [...l[0].options].find((x) => x.value === deger); if (!o) return olmadi(`Bu seçenek yok. Olanlar: ${[...l[0].options].filter((x) => x.value).map(yazi).join(', ')}.`, BILGI); const ad = yazi(l[0].closest('label').firstElementChild).replace(/\?$/, ''); const secilen = yazi(o); l[0].value = deger; degisti(l[0]);
    return (bul()[0] || l[0]).value === deger ? ok(`${ad}: ${secilen}.${b === 'vuk' && /oran|yıl|üretim/.test(ad) ? ` ${oranRozeti()}` : ''}`) : olmadi(`${ad} değiştirilemedi.`);
  });
  const oranRozeti = () => { const n = BOLUM.vuk[1]().querySelector('.st-rozet'); return n ? yazi(n).replace(/^[✓⚠]\s*/, '').replace(/^(Uygulanan oran [^(]*?)\s*\(.*$/, '$1.') : ''; };
  const kvOran = (yuzde, tur) => bolumde('vuk', (kutu) => {
    const koy = (etiket, v) => { const e = alanlar(kutu, etiket)[0]; if (!e) return false; e.value = String(v); degisti(e); return true; };
    let secilen = tur; let yil = 0;
    if (yuzde !== undefined) { // oran, hangi kazanç türü ve yılda kesinleşmişse o seçilir; hiçbirinde yoksa özel oran yazılır
      koy('Kurumlar vergisi oranı', 'genel'); const e = alanlar(kutu, 'Farkın kapanacağı yıl')[0]; const yillar = [e.value, ...[...e.options].map((o) => o.value)]; const T = ['genel', 'uretim', 'finans'];
      for (const y of yillar) { const t = T.find((x) => window.VUKTFRS.oranBul({ tur: x, yil: y, haric: 'hayir' }).oran === yuzde); if (t) { secilen = t; yil = y; break; } } if (!secilen) secilen = 'ozel';
    }
    koy('Kurumlar vergisi oranı', secilen); if (yil) koy('Farkın kapanacağı yıl', yil); if (secilen === 'ozel' && yuzde !== undefined) koy('Özel oran', String(yuzde).replace('.', ','));
    const m = oranRozeti(); return /^Uygulanan oran/.test(m) ? ok(m) : ok(`${m} "Kapsam dışı üretim hayır" ya da "evet" de.`, BILGI);
  });
  const kalem = (b, tur) => bolumde(b, (kutu) => {
    const d = [...kutu.querySelectorAll('button')].find((x) => yazi(x) === 'Kalem Ekle'); if (!tur) return tikla(d, { mesaj: 'Kalem eklendi.' });
    const s = d.parentNode.querySelector('select'); s.value = tur; return tikla(d, { mesaj: `Kalem eklendi: ${yazi(s.selectedOptions[0])}.` });
  });
  // Açık paneldeki seçim kutusu, etiketindeki adla bulunur; aynı addan birden çok varsa ilk bulunan değiştirilmez
  async function alan(ad, metin) {
    const p = acikPanel(); if (!p) return olmadi('Önce seçim kutusunun bulunduğu paneli aç.', BILGI); const k = $(PANEL[p][0]); const l = [...k.querySelectorAll('label')].filter((x) => x.querySelector('select') && !gizliMi(x, k)).map((x) => [yazi(x.firstElementChild === x.querySelector('select') ? x.firstChild : x.firstElementChild).replace(/\s*[*?]$/, ''), x.querySelector('select')]);
    const e = S.sirketBul(ad, [...new Set(l.map(([x]) => x))]); if (!e) return olmadi(`Bu panelde "${ad}" adlı seçim yok.`, BILGI); if (e.cok) return olmadi(`Birden çok seçim uyuyor: ${e.cok.slice(0, 4).join(', ')}.`, BILGI);
    const b = l.filter(([x]) => x === e.ad); if (b.length > 1) return olmadi(`${e.ad} ${b.length} yerde var. "İkinci kalemde ..." gibi söyle ya da elle seç.`, BILGI); const s = b[0][1]; const o = S.secenekBul(metin, secilir(s)); if (!o || o.cok) return olmadi(o ? `Birden çok seçenek uyuyor: ${o.cok.slice(0, 4).join(', ')}.` : `"${metin}" seçeneklerde yok. Olanlar: ${secilir(s).slice(0, 5).join(', ')}.`, BILGI);
    return sec(s, [...s.options].find((x) => yazi(x) === o.ad).value, e.ad);
  }
  // Listedeki kaçıncı düğme: birden çoksa hangisi olduğu sorulur, ilk bulunan basılmaz
  async function siradaki(kutu, desen, sira, { yok, soru, ad, ...x }) {
    const l = [...kutu.querySelectorAll('button')].filter((b) => desen.test(yazi(b)) && !b.disabled && !gizliMi(b, kutu)); if (!l.length) return olmadi(yok, BILGI);
    if (sira ? !l[sira - 1] : l.length > 1) return olmadi(`${l.length} tane var${ad ? ` (${l.slice(0, 4).map(ad).join(' · ')})` : ''}. ${soru}`, BILGI); return tikla(l[(sira || 1) - 1], x);
  }
  const belge = (d, sira) => panelde('studyo', () => {
    const k = $('xmlListe'); if (d === 'onceki') return siradaki(k, /^Öncekini Aç$/, sira, { yok: 'Mükerrer belge yok.', soru: 'Listeden seç.', mesaj: 'Önceki belgenin fişi açıldı.' });
    return siradaki(k, d === 'ac' ? /^Aç$/ : /^Çıkar$/, sira, { yok: 'Listede XML belgesi yok.', soru: '"Listedeki birinci belgeyi ..." diye söyle.', mesaj: d === 'ac' ? 'Belgenin fişi açıldı.' : 'Belge listeden çıkarıldı.' });
  });
  // Beyanname kataloğu ve kartları: düğme de kart da beyannamenin kimliğini taşır (data-beyan)
  const BEYAN_BOLUM = { eksik: [/^Eksik Bilgi/, 'eksik bilgi girişi'], tablo: [/^Taslak tablo/, 'taslak tablosu'], rehber: [/doldurma rehberi$/, 'doldurma rehberi'], fis: [/^Yevmiye fişleri/, 'yevmiye fişleri'] }; const BOS_TUTAR = /^Boş \d+ tutar bende yok/;
  const beyanKarti = (id) => [...$('beyanSonuc').children].find((x) => x.dataset.beyan === id); const kartBasligi = (m) => [...$('beyanSonuc').children].find((x) => yazi(x.querySelector('.st-ust b') || x) === m)?.querySelector('details');
  const beyanname = (id, ac, bolumu) => panelde('beyan', async () => {
    const cip = [...$('beyanKatalogIc').querySelectorAll('button')].find((b) => b.dataset.beyan === id); const ad = yazi(cip); const listede = () => cip.getAttribute('aria-pressed') === 'true';
    if (!ac && !listede()) return ok(`${ad} listede değil.`, BILGI); if (!ac && !bolumu) { cip.click(); return listede() ? olmadi(`${ad} çıkarılamadı.`) : ok(`${ad} listeden çıkarıldı.`); }
    if (!listede()) cip.click(); const k = beyanKarti(id); if (!k) return olmadi(yazi($('beyanDurum')) || `${ad} açılamadı.`, BILGI); const l = [...k.children].filter((x) => /^details$/i.test(x.tagName)); const d = bolumu ? l.find((x) => BEYAN_BOLUM[bolumu][0].test(yazi(x.firstElementChild))) : l[0];
    if (!d && bolumu) return olmadi(`${ad}: ${BEYAN_BOLUM[bolumu][1]} yok.`, BILGI); if (d && d.open !== ac) { d.open = ac; await uyu(60); } if (ac) k.scrollIntoView({ block: 'start' }); return ok(`${ad}${bolumu ? ` ${BEYAN_BOLUM[bolumu][1]}` : ''}: ${ac ? 'açık' : 'kapalı'}.`);
  });
  async function beyanSifir(id) {
    const hala = nobetci(); const r = id ? await beyanname(id, true, 'eksik') : await panel('beyan', true); if (!hala()) return IPTAL; if (!r.ok) return r; const k = id ? beyanKarti(id) : $('beyanSonuc'); const l = [...k.querySelectorAll('button')].filter((b) => BOS_TUTAR.test(yazi(b))); if (!l.length) return olmadi('Topluca sıfırlanacak boş tutar yok.', BILGI);
    return l.length > 1 ? olmadi(`${l.length} beyannamede boş tutar var. Hangisi? "KDV boş tutarlarına sıfır yaz" gibi söyle.`, BILGI) : tikla(l[0], { mesaj: 'Boş tutarlara 0 yazıldı.' });
  }
  const oneri = (sira) => panelde('beyan', () => siradaki($('beyanPanel'), /^Öneriyi yaz: /, sira, { yok: 'Açık bölümlerde yazılacak öneri yok. "KDV eksik bilgilerini aç" gibi önce bölümü aç.', soru: '"Birinci öneriyi yaz" gibi söyle.', ad: (b) => yazi(b).replace(/^Öneriyi yaz: /, ''), mesaj: 'Öneri yazıldı.' }));
  async function kalemCikar(b, sira) {
    if (!b) { const l = ['kapanis', 'vuk'].filter((x) => acikMi('beyan') && BOLUM[x][1]()?.open); if (l.length !== 1) return olmadi('Hangi bölüm? "Kapanış kalemini çıkar" ya da "VUK TFRS kalemini çıkar" de.', BILGI); [b] = l; }
    return bolumde(b, (kutu) => siradaki(kutu, /^×$/, sira, { yok: 'Çıkarılacak kalem yok.', soru: 'Hangisi? "Birinci kalemi çıkar" gibi söyle.', mesaj: 'Kalem çıkarıldı.' }));
  }
  const donem = (ay, yil) => panelde('beyan', async () => {
    const hala = nobetci(); const y = $('beyanYil'); const l = [...y.options].map((o) => Number(o.value)); if (yil && !l.includes(yil)) return olmadi(`Beyanname yılı yalnız ${l.join(' ya da ')} olabilir.`, BILGI);
    if (yil) { const r = await sec('beyanYil', yil); if (!hala()) return IPTAL; if (!r.ok) return r; } if (ay) { const r = await sec('beyanAy', ay); if (!r.ok) return r; } return ok(`Dönem: ${yazi($('beyanAy').selectedOptions[0])} ${y.value}.`);
  });
  const studyo = (id) => panelde('studyo', () => { const d = $(id).closest('details'); if (d) d.open = true; return tikla(id, { mesaj: { studyoCoz: 'Çözülüyor.', studyoHesapla: 'Hesaplandı.', studyoYevUret: 'Kayıt oluşturuldu.' }[id] }); });
  const INDIR = { toplu: /^Tümünü \.xlsx İndir$/, xlsx: /^(?!Tümünü).*\.xlsx\)?(?: İndir)?$/, csv: /^CSV$/, png: /^Grafiği İndir/, pdf: /\(PDF\)$/, ics: /\(\.ics\)$/ };
  // XML fişinde ayrı hesapla düğmesi yoktur: tür ya da karşı hesap değişince kendiliğinden yenilenir
  async function fisHesapla() { const r = await arac(/^Düzelt ve Yeniden Hesapla$/, { panel: 'studyo', yok: 'Yeniden hesaplanacak fatura kartı yok. Önce fatura ya da XML yükle.', mesaj: 'Fiş yeniden hesaplandı.' }); return r.ok || r.iptal || !alanlar($('studyoSonuc'), 'Kayıt türü').length ? r : ok('Fiş güncel: kayıt türü ya da karşı hesap değişince kendiliğinden yenilenir.', BILGI); }
  const bolumIndir = (b) => bolumde(b, (kutu) => tikla([...kutu.querySelectorAll('button')].find((x) => /\(\.xlsx\)$/.test(yazi(x))), { yok: 'Bu bölümde indirilecek tablo yok.', mesaj: 'Dosya hazırlanıyor.' }));
  // Takvim dosyası (.ics) yalnız Mevzuat → Ajanda'dadır: sekme açılır, sonra kendi düğmesine basılır (renderer/ajanda.js)
  async function takvimDosyasi() { const hala = nobetci(); const r = await modul('ajanda'); if (!hala()) return IPTAL; if (!r.ok) return r; const k = $('bolum_ajanda'); return tikla(k && [...k.querySelectorAll('button')].find((x) => INDIR.ics.test(yazi(x))), { yok: 'Ajandada takvime aktarılacak tarih yok.', mesaj: 'Takvim dosyası hazırlanıyor.' }); }
  const indir = (tur, b) => (b ? bolumIndir(b) : tur === 'ics' ? takvimDosyasi() : tur === 'xlsx' && acikPanel() === 'beyan' && !altBolum('beyan') && $('beyanCikti').style.display !== 'none' ? tikla('beyanXlsx', { mesaj: 'Dosya hazırlanıyor.' }) : arac(INDIR[tur], { yok: tur === 'pdf' ? 'PDF raporu için önce Beyanname’de mizan yükle.' : 'İndirilecek hazır tablo ya da fiş yok.', mesaj: 'Dosya hazırlanıyor.' })); // çalışma kâğıdı dönem sonu sayfalarını da içerir
  // Fişin kendi kopyala düğmesi yoktur: ekrandaki borç/alacak tablosu sekmeli metin olarak panoya yazılır (Excel'e doğrudan yapışır)
  async function fisKopyala() {
    if (window.masrafYazimi && !(await window.masrafYazimi())) return olmadi('Masraf kaydı yazılamadı; kopyalanmadı.');
    const borcAlacak = (t) => { const h = [...t.querySelectorAll('th')].map(yazi); return h.includes('Borç') && h.includes('Alacak'); };
    for (const p of aracSirasi()) {
      const k = aramaKoku(p); let l = [...k.querySelectorAll('.st-tablo table')].filter((t) => borcAlacak(t) && !gizliMi(t, k)); if (!l.length) continue; if (p !== 'beyan') { const ilk = l[0].closest('.st-kart'); l = l.filter((t) => t.closest('.st-kart') === ilk); if (p === 'masraf' && ilk && ilk.dataset.aktarimEngeli) return olmadi(ilk.dataset.aktarimEngeli); }
      bridge.send('clipboard-write', l.map((t) => [...t.querySelectorAll('tr')].map((r) => [...r.children].map(yazi).join('\t')).join('\n')).join('\n\n')); return ok(l.length > 1 ? `${l.length} fiş kopyalandı.` : 'Yevmiye fişi kopyalandı.');
    }
    return olmadi('Ekranda kopyalanacak yevmiye fişi yok.', BILGI);
  }
  // Masraf panelinin sekmesi; "seyahat dosyası aç" yeni dosya formunu da açar
  const MASRAF = { fis: ['masrafFisSekme', 'Masraf fişleri'], seyahat: ['masrafSeyahatSekme', 'Seyahat ve avans dosyaları'], pano: ['masrafPanoSekme', 'Masraf panosu'], politika: ['masrafPolitikaSekme', 'Gider politikası'] };
  const masrafSekmesi = () => (acikMi('masraf') ? Object.keys(MASRAF).find((x) => $(MASRAF[x][0]).getAttribute('aria-pressed') === 'true') : '');
  // Alt sekmeler (renderer/modul_arayuz.js) ve hızlı hesap (renderer/hizli_hesap.js)
  const modulAc = (id) => { const ad = window.MODUL && window.MODUL.nerede(id); if (!ad) return olmadi('Bu bölüm yüklenemedi.', BILGI); return panelde(ad, () => (window.MODUL.ac(ad, id) ? ok(`${yazi($(`alt_${id}`))} açıldı.`) : olmadi('Bölüm açılamadı.'))); };
  // Banka, toplu XML, Mutabakat ve Sözleşme bölümleri ilk kullanımda yüklenir; hazırsa bekleme eklenmez
  const modul = (id) => (window.TEMBEL && !window.TEMBEL.altHazir(id) ? window.TEMBEL.altIcin(id).then(() => modulAc(id), () => olmadi('Bu bölüm yüklenemedi.', BILGI)) : modulAc(id));
  // Komut paleti: şeritte açılmaz (önce normal görünüme dönülür); açma ve kapama paletin kendi işlevleridir
  async function palet(ac) {
    if (!window.PALET_AC) return olmadi('Komut paleti yüklenemedi.', BILGI); if (window.PALET_ACIK() === ac) return ok(`Komut paleti zaten ${ac ? 'açık' : 'kapalı'}.`, BILGI);
    if (ac) { const hala = nobetci(); if ((await pencereIs('goster')) === false) return olmadi('Pencere gösterilemedi.'); if (!hala()) return IPTAL; if (gozAcik()) { const r = await anahtar('goz', false); if (!hala()) return IPTAL; if (!r.ok) return r; } }
    if (ac) window.PALET_AC(); else window.PALET_KAPAT(); return window.PALET_ACIK() === ac ? ok(`Komut paleti ${ac ? 'açıldı' : 'kapandı'}.`) : olmadi(`Komut paleti ${ac ? 'açılamadı' : 'kapatılamadı'}.`);
  }
  // Terim ve soru kartları: işi kartın kendi işlevleri yapar (renderer/kart.js KART_ISLEM); burada yalnız sekme açılır ve sonuç okunur
  async function terimKart(d, ek = '') {
    const hala = nobetci(); if (!(acikMi('prova') && $('provaPanel').dataset.alt === 'kart')) { const r = await modul('kart'); if (!hala()) return IPTAL; if (!r.ok) return r; }
    const I = window.KART_ISLEM; if (!I) return olmadi('Kartlar yüklenemedi.', BILGI);
    // Kendi kartı: form, kaydetme, silme, sıfırlama. Sonuç bildirimini kartın kendi işlevi yazar; silme ve sıfırlamanın onayı bu komutun kendi onayıdır
    if (d === 'sil' || d === 'sifirla') { const iz = kartOnay; kartOnay = ''; if (iz && iz !== kartIzi(d, I.durum())) return olmadi(`Onay başka ${d === 'sil' ? 'kart' : 'deste'} içindi; o arada değişti. Hiçbir şey yapılmadı: komutu yeniden söyle.`, BILGI); }
    const FORM = { ekle: [() => I.ekle(), 'Kart formu açıldı: iki yüzü yaz, sonra "kartı kaydet" de.'], kaydet: [() => I.kaydet(), ''], duzenle: [() => I.duzenle(), 'Kart düzenlemeye açıldı.'], kapat: [() => I.formKapat(), 'Kart formu kapandı.'], sil: [() => I.sil(), ''], sifirla: [() => I.sifirla(), ''] };
    if (d === 'deste') return sonucla(() => I.deste(ek), { yok: 'Deste seçilemedi.' });
    if (FORM[d]) return sonucla(FORM[d][0], { mesaj: FORM[d][1], yok: 'Kart işlemi yapılamadı.' });
    return sonucla(() => (d === 'goster' ? I.goster() : d === 'oku' ? I.oku() : I.puanla(d)), { mesaj: d === 'goster' ? 'Arka yüz açıldı.' : d === 'oku' ? 'Kart okunuyor.' : `${{ bildim: 'Bildim', zor: 'Emin değilim', bilemedim: 'Bilemedim' }[d]}: sıradaki kart.`, yok: 'Kart işlemi yapılamadı.' });
  }
  /* Silme ve sıfırlama onayı, sorulduğu andaki kart ya da deste içindir: o arada kart ya da deste değiştiyse iş yapılmaz.
   * Yapılacak iş yoksa (ekranda kendi kartı yok, destede ilerleme yok) onay sorulmaz; komut nedenini söyler */
  let kartOnay = ''; const kartIzi = (is, d) => (is === 'sil' ? `sil:${d.hedef}` : `sifirla:${d.deste}:${d.kategori}:${d.islenen}`);
  function kartSorusu(is) {
    const I = window.KART_ISLEM; const d = I ? I.durum() : null; kartOnay = ''; if (!d || (is === 'sil' ? !d.hedef : !d.islenen)) return '';
    kartOnay = kartIzi(is, d); const ad = String(d.hedefOn || '').replace(/\s+/g, ' ').trim();
    return is === 'sil' ? `"${ad.length > 60 ? `${ad.slice(0, 59)}…` : ad}" kartın ve ilerlemesi silinecek.` : `"${d.desteAd}" destesinde ${d.islenen} kartın ilerlemesi başa alınacak; kartlar silinmez.`;
  }
  /* Alt sekmenin kendi düğmesi (özeti kopyala, yüklü dosyayı kapat, nakit planına aktar): düğmeyi modül çizer, burada adıyla bulunup basılır.
   * Hedef söylendiyse ("yaşlandırma özetini kopyala") önce o sekme açılır; söylenmediyse ("dosyayı kapat") açık alt sekmede aranır */
  const ALT_IS = { kopyala: { ajanda: /^Ajandayı Kopyala$/, yaslandirma: /^Yaşlandırma Özetini Kopyala$/, mizanfark: /^Değişim Özetini Kopyala$/, malitablo: /^Mali Tablo Özetini Kopyala$/, hatirlatma: /^Hatırlatma Metnini Kopyala$/ }, kapat: /^(?:Dosyayı Kapat|Mizanları Kapat|Mali Tablo Mizanını Kapat)$/, aktar: /^Nakit Planına Aktar$/, onceki: /^Önceki Dönemi Kaldır$/ };
  const ALT_SEKME = { hatirlatma: 'yaslandirma' }; // hedefin alt sekmesi adından farklıysa
  const ALT_YOK = { onceki: 'Kaldırılacak önceki dönem mizanı yok.', hatirlatma: 'Hatırlatma hazırlanacak gecikmiş cari yok: Stüdyo → Yaşlandırma’da cari ekstreyi yükle (yön: alacaklar).', kopyala: 'Kopyalanacak özet yok: önce dosyayı yükle.', kapat: 'Bu ekranda kapatılacak yüklü dosya yok: Yaşlandırma, Mizan Farkı ya da Mali Tablolar açıkken söyle.', aktar: 'Aktarılacak yaşlandırma yok: önce Stüdyo → Yaşlandırma’da cari ekstreyi yükle.' };
  async function altIs(is, hedef = '', ton = '') {
    const alt = is === 'aktar' ? 'yaslandirma' : is === 'onceki' ? 'malitablo' : ALT_SEKME[hedef] || hedef; const desen = is === 'kopyala' ? ALT_IS.kopyala[hedef] : ALT_IS[is]; if (!desen) return olmadi('Bu işlem tanınmıyor.', BILGI);
    if (alt) { const pn = window.MODUL && window.MODUL.nerede(alt); if (!(pn && acikMi(pn) && $(PANEL[pn][0]).dataset.alt === alt)) { const hala = nobetci(); const r = await modul(alt); if (!hala()) return IPTAL; if (!r.ok) return r; } }
    const dugme = () => { const p = acikPanel(); const k = p && altBolum(p); return k && [...k.querySelectorAll('button')].find((x) => desen.test(yazi(x)) && !x.disabled && !gizliMi(x, k)); };
    // "ikinci hatırlatmayı kopyala": ton önce seçilir (modül yeniden çizer), sonra düğme yeniden bulunur
    if (hedef === 'hatirlatma' && ton && dugme() && !(window.YASLANDIRMA_TON && window.YASLANDIRMA_TON(ton))) return olmadi('Hatırlatma tonu seçilemedi.', BILGI);
    const b = dugme(); return b ? tikla(b, { mesaj: is === 'kapat' ? 'Yüklü dosya kapatıldı.' : '' }) : olmadi(ALT_YOK[hedef] || ALT_YOK[is], BILGI);
  }
  // Mali Tablolar: ters bakiyeli alt hesapların sunumu. Seçim kutusunu modül çizer; burada değeri değiştirilir (tercih cihazda saklanır)
  async function maliSinifla(ac) {
    const hala = nobetci(); if (!(acikMi('beyan') && $('beyanPanel').dataset.alt === 'malitablo')) { const r = await modul('malitablo'); if (!hala()) return IPTAL; if (!r.ok) return r; }
    return $('maliSiniflaSec') ? sec('maliSiniflaSec', ac ? 'aktar' : '', 'Ters bakiyeli alt hesaplar') : olmadi('Mali Tablolar yüklenemedi.', BILGI);
  }
  const hesapla = (metin) => panelde('studyo', async () => { const hala = nobetci(); try { const r = await window.HIZLI_SOYLE(metin); return !hala() ? IPTAL : r ? ok(r.ozet) : olmadi('Hesabı anlamadım.', BILGI); } catch (e) { return olmadi(stripIpcPrefix(e.message)); } });
  const asistanAc = () => !!(window.MODUL && window.ASISTAN_SOR && window.MODUL.ac('studyo', 'asistan'));
  const brifing = () => panelde('studyo', () => (asistanAc() ? ok(window.ASISTAN_BRIFING().metin) : olmadi('Asistan yüklenemedi.', BILGI)));
  const sorgu = (metin) => panelde('studyo', () => { if (!asistanAc()) return olmadi('Asistan yüklenemedi.', BILGI); const r = window.ASISTAN_SOR(metin); return r && r.anlasildi ? ok(`${r.yorum}: ${r.ozet}${r.atlanan ? ` ${r.atlanan}` : ''}`) : olmadi(r ? r.mesaj : 'Soruyu anlamadım.', BILGI); });
  const mevzuat = (id, mesaj) => panelde('mevzuat', () => tikla(id, { mesaj }));
  const masraf = (ad) => panelde('masraf', async () => { const r = await tikla(MASRAF[ad][0], { mesaj: `${MASRAF[ad][1]} açıldı.` }); const d = r.ok && ad === 'seyahat' && $('masrafIcerik').querySelector('[data-ms="yeni"]'); if (d) { d.open = true; d.querySelector('input')?.focus(); } return r; });
  const prova = (id, x) => panelde('prova', () => tikla(id, x));
  const referans = (ac) => panelde('prova', () => {
    const acik = () => !!$('provaResult').querySelector('.prova-ref'); if (acik() !== ac) $('provaRefBtn').click();
    return acik() === ac ? ok(ac ? 'Referans açıldı: cevap, kayıt ve takip soruları.' : 'Referans gizlendi.') : olmadi('Önce "sonraki soru" de.', BILGI);
  });
  async function plan(ac = true, gun) {
    if (gun && ![...$('planDays').options].some((o) => Number(o.value) === gun)) return olmadi(`Plan ${[...$('planDays').options].map((o) => o.value).join(', ')} gün olabilir.`, BILGI); const hala = nobetci();
    if (ac) { const r = await panel('prova', true); if (!hala()) return IPTAL; if (!r.ok) return r; } const acik = () => $('planBox').style.display === 'flex'; if (gun) { const r = await sec('planDays', gun); if (!hala()) return IPTAL; if (!r.ok) return r; }
    if (ac && acik() && !$('planList').children.length) $('provaPlanBtn').click(); if (acik() !== ac) $('provaPlanBtn').click(); // ilan sonradan eklendiyse açık plan yeniden çizilir
    return acik() === ac ? ok(ac ? `${yazi($('planHead')) || 'Plan açıldı.'}` : 'Plan kapandı.') : olmadi(`Plan ${ac ? 'açılamadı' : 'kapatılamadı'}.`);
  }
  async function planMadde(d, sira) {
    const hala = nobetci(); const r = await plan(true); if (!hala()) return IPTAL; if (!r.ok) return r; const m = $('planList').querySelectorAll('.plan-item')[sira - 1]; if (!m) return olmadi(`Planda ${sira}. konu yok.`, BILGI);
    return tikla([...m.querySelectorAll('button')].find((x) => (d === 'sor' ? /^(?:Sor|Prova)$/ : /^Hazırım$/).test(yazi(x))), { yok: d === 'sor' ? 'Bu konunun hazır sorusu yok.' : 'Bu konu zaten hazır.', mesaj: d === 'sor' ? 'Plan konusu soruldu.' : 'Konu hazır olarak işaretlendi.' });
  }
  const vaka = (d) => panelde('prova', () => {
    const k = $('vakaKutu'); if (k.style.display === 'none') return olmadi('Açık vaka yok. Önce bir kart için "provaya ekle" de.', BILGI);
    const AD = { zengin: 'Modelle Zenginleştir', en: 'İngilizce Sor', tr: 'Türkçe Sor', sil: 'Vakayı Sil' }; const M = { zengin: 'Vaka yeniden yazılıyor.', en: 'Vaka İngilizce soruldu.', tr: 'Vaka Türkçe soruldu.', sil: 'Vaka silindi.' };
    return tikla([...k.querySelectorAll('button')].find((x) => yazi(x) === AD[d]), { yok: d === 'en' || d === 'tr' ? `Soru zaten ${d === 'en' ? 'İngilizce' : 'Türkçe'}.` : 'Bu işlem şu an kullanılamıyor.', mesaj: M[d] });
  });
  async function metinSec(d, metin) {
    const y = { sektor: acikPanel() === 'beyan' ? ['beyan', 'beyanSektor', 'Sektör'] : ['studyo', 'studyoSektor', 'Sektör'], sablon: ['studyo', 'studyoSablon', 'Şablon'], senaryo: ['studyo', 'studyoSenaryo', 'Senaryo'], konu: ['prova', 'provaTopic', 'Konu'], kayitTuru: ['studyo', () => alanlar($('studyoSonuc'), 'Kayıt türü')[0], 'Kayıt türü'], karsiHesap: ['studyo', () => alanlar($('studyoSonuc'), 'Karşı hesap')[0], 'Karşı hesap'], topluTur: ['studyo', () => $('xmlListe').querySelector('.st-dugme select'), 'Kayıt türü', 'Toplu seçim için türü belli olmayan en az iki XML belgesi gerekir. Tek belgede "kayıt türünü ... yap" de.'] }[d]; // en yeni fiş kartı en üsttedir
    return panelde(y[0], () => {
      const s = typeof y[1] === 'string' ? $(y[1]) : y[1](); if (!s) return olmadi(y[3] || 'Açık bir fiş kartı yok. Önce fatura ya da XML yükle.', BILGI); const k = s.closest('details'); if (k) k.open = true;
      const e = S.secenekBul(metin, secilir(s)); if (!e) return olmadi(`"${metin}" seçeneklerde yok. Örnek: ${secilir(s).slice(0, 3).join(', ')}.`, BILGI); if (e.cok) return olmadi(`Birden çok seçenek uyuyor: ${e.cok.slice(0, 4).join(', ')}.`, BILGI);
      return sec(s, [...s.options].find((o) => yazi(o) === e.ad).value, y[2]);
    });
  }

  /* ---------- Şirket, model, ayar, not ---------- */
  const sirketler = () => [...$('profileSelect').options].map((o) => o.value).filter(Boolean);
  // Kayıt ancak diske yazıldığı doğrulanırsa başarılı sayılır: "kaydet ve kapat" yazılmamış veriyle kapanmaz
  async function diske() { flushAllPendingSaves(); const d = await refreshHealth(true); return !!d && !d.readOnly && !d.writeFailed && !d.pending; }
  async function sirketKaydet(ad) {
    const g = $('companyName'); let isim = ad || g.value.trim() || (activeCompanyKey !== 'Genel' ? activeCompanyKey : ''); if (!isim) return olmadi('Şirket adını da söyle: "Kaya Tekstil şirketini kaydet".', BILGI); if (!veri.validKey(isim)) return olmadi('Geçersiz şirket adı.'); const hala = nobetci();
    const e = S.sirketBul(isim, sirketler()); if (e && e.tam) isim = e.ad; if (g.value.trim() !== isim) { g.value = isim; degisti(g, 'input'); } // alan değişince önceki şirketin ilanı ve adresleri taşınmaz
    if ($('jdText').value.trim()) { const r = await sonunda(await tikla('saveProfileBtn')); if (!hala()) return IPTAL; if (!r.ok) return r; } else { // ilansız kayıt: Ayarlar'daki "Kaydet" gibi şirket hafızası açılır
      flushSpokenSave(); saveCompanyProfile(isim, {}); store.merge({ jdText: '', lastCompany: isim }); /* ilan kutusu boş: depoda önceki şirketin ilanı kalmaz */ if (isim !== activeCompanyKey) { loadCompanyHistory(isim); fillCompanyFields(isim); } loadProfiles(); updateMemoryBadge();
    }
    const kayitli = sirketler().includes(isim) && activeCompanyKey === isim; return await diske() && kayitli ? ok(`Şirket kaydedildi: ${isim}.`, { sirket: isim }) : olmadi(`${isim} diske kaydedilemedi.`, { sirket: isim });
  }
  async function sirketSec(ad) {
    const l = sirketler(); const e = S.sirketBul(ad, l); if (!e) return olmadi(`"${ad}" kayıtlı değil.${l.length ? ` Kayıtlılar: ${l.slice(0, 4).join(', ')}${l.length > 4 ? '...' : ''}.` : ''}`); if (e.cok) return olmadi(`Birden çok şirket uyuyor: ${e.cok.slice(0, 4).join(', ')}. Tam adını söyle.`, BILGI);
    if (activeCompanyKey === e.ad) return ok(`${e.ad} zaten seçili.`, BILGI); const r = await sec('profileSelect', e.ad); return !r.ok ? r : activeCompanyKey === e.ad ? { ...r, sirket: e.ad } : olmadi(`${e.ad} seçilemedi.`);
  }
  function sirketGenel() { const s = $('profileSelect'); s.value = ''; degisti(s); return activeCompanyKey === 'Genel' ? ok('Şirket seçimi kaldırıldı.', { sirket: 'Genel' }) : olmadi('Şirket seçimi kaldırılamadı.'); }
  function sirketSil(ad) {
    const e = S.sirketBul(ad, sirketler()); if (!e || !e.tam) return olmadi(`"${ad}" adıyla kayıtlı şirket yok; silmek için tam adını söyle.`, BILGI); const s = $('profileSelect'); const once = s.value; s.value = e.ad; const b = $('delProfileBtn'); if (b.dataset.armed !== '1') b.click(); b.click();
    if (sirketler().includes(e.ad)) { s.value = once; return olmadi(`${e.ad} silinemedi.`); } return ok(`Şirket silindi: ${e.ad}.`, { sirket: activeCompanyKey });
  }
  const model = (ad) => (ad ? sec('gmModelPreset', ad, 'Model') : panelde('ayarlar', () => { isaretle($('gmModelPreset')); return olmadi('Hangi model? "Modeli Helium yap", "Neon yap" ya da "Flash yap" de.', BILGI); }));
  const MODEL_SECENEK = [['Helium', 'helium'], ['Neon', 'neon'], ['Flash', 'flash3']].map(([ad, m]) => ({ ad, adim: { id: 'model', p: { model: m } }, yer: 'model', deger: m }));
  const AYAR = { spec: ['specChk', 'Ön cevap'], takip: ['takipChk', 'Takip sorusu tahmini'], yanki: ['echoChk', 'Yankı koruması'], sektor: ['sectorCtxChk', 'Sektör bağlamı'], kirp: ['studyoOto', 'Kırpınca hemen çöz'], uyan: [mobil ? 'sesliKomutChk' : 'uyandirmaChk', mobil ? 'Sesli komut' : 'Sesli uyandırma'] };
  function ayar(ad, ac) {
    const [id, etiket] = AYAR[ad]; const e = $(id); if (!e || e.disabled) return olmadi(ad === 'sektor' ? 'Önce bir şirket seç.' : `${etiket} şu an kullanılamıyor.`, BILGI); if (e.checked !== ac) e.click();
    return e.checked === ac ? ok(`${etiket} ${ac ? 'açık' : 'kapalı'}.${ad === 'uyan' && !ac ? ' Yeniden açmak için Ayarlar’ı kullan.' : ''}`) : olmadi(`${etiket} değiştirilemedi.`);
  }
  function hassasiyet(has, yon = 0) { const l = ['dusuk', 'orta', 'yuksek']; const v = has || l[l.indexOf($('uyandirmaHas').value) + yon]; return v ? sec('uyandirmaHas', v) : ok(`Hassasiyet zaten en ${yon > 0 ? 'yüksek' : 'düşük'} kademede.`, BILGI); }
  async function ayarKaydet() { const is = tikla('saveSettings'); const sirket = activeCompanyKey; /* şirket adı alanı değiştiyse kayıt onu hemen açar */ const r = await sonunda(await is); if (!r.ok) return { ...r, sirket }; return await diske() ? ok('Ayarlar kaydedildi.', { sirket }) : olmadi('Disk kaydı doğrulanamadı. Ayarlar bu oturumda geçerli.', { sirket }); }
  async function ayarDugmesi(id, { panelsiz = false, ...x } = {}) { const b = $(id); if (panelsiz) return tikla(b, x); if (x.gorunur && b.style.display === 'none') return olmadi(x.yok, BILGI); return panelde('ayarlar', () => { b.scrollIntoView({ block: 'center' }); return x.suren && b.dataset.suruyor ? ok(x.suren, BILGI) : tikla(b, x); }); } // düğme sürerken "durdur" anlamına gelir: söz onu durdurmaz
  const sektorProfili = () => panelde('ayarlar', () => tikla([...$('settings').querySelectorAll('button')].find((b) => yazi(b) === 'Profili Yenile'), { yok: 'Önce bir şirket seç.', mesaj: 'Sektör profili hazırlanıyor.' }));
  async function duzeltmeler(ac) {
    const f = () => { const e = $('editsList'); const acik = () => e.style.display !== 'none'; if (acik() !== ac) $('editsToggleBtn').click(); if (ac) e.scrollIntoView({ block: 'center' }); return acik() === ac ? ok(`Kayıtlı düzeltmeler ${ac ? 'gösteriliyor' : 'gizlendi'}.`) : olmadi('Kayıtlı düzeltmeler açılamadı.'); };
    return ac ? panelde('ayarlar', f) : f();
  }
  async function notAl(metin) {
    if (!metin) return panelde('notlar', () => ok('Notu yaz ya da "not al ..." diye söyle.', BILGI));
    const e = $('cheatNotes'); e.value = e.value.trim() ? `${e.value.trimEnd()}\n${metin}` : metin; degisti(e, 'input'); return await diske() ? ok(`Not alındı: ${metin.slice(0, 60)}${metin.length > 60 ? '...' : ''}`) : olmadi('Not diske kaydedilemedi.');
  }
  async function pencere(ad, deger, mesaj) { return (await pencereIs(ad, deger)) === false ? olmadi('Pencere işlemi yapılamadı.') : ok(mesaj); }
  const rehberAc = () => { degisti($('rehberKisayol')); return pencere('rehber-ac', undefined, 'Ekran Rehberi açıldı. Bilgisayar komutunun başına "Windows" de.'); }; // yazılmakta olan kısayol listesi de kaydedilir
  async function kaydet() { return await diske() ? ok('Değişiklikler kaydedildi.') : olmadi('Disk kaydı doğrulanamadı.'); }
  // Kapanış ve yenileme yazılmamış veriyle yapılmaz; kayıt beklenirken araya giren söz ("vazgeç") de durdurur
  async function kayitliBitir(is, mesaj, uygula) {
    const hala = nobetci(); const yazildi = await diske().catch(() => false); if (!hala()) return IPTAL; if (!yazildi) return olmadi(`Kayıt diske yazılamadı; uygulama ${is}. Önce kaydı düzelt ya da pencereyi elle kapat.`);
    stopListening(); uygula(); return ok(mesaj);
  }
  // Sayfayı yenileyen platformun kendisidir: masaüstünde ana süreç (sayfanın kendi gezinmesi kapalıdır), telefonda tarayıcı
  const yenile = () => (mobil && typeof window.location?.reload !== 'function' ? olmadi('Bu cihazda uygulama sesle yenilenemiyor.', BILGI) : kayitliBitir('yenilenmedi', 'Uygulama yenileniyor.', () => (mobil ? window.location.reload() : bridge.send('reload-app'))));
  const cik = () => kayitliBitir('kapatılmadı', 'Uygulama kapanıyor.', () => bridge.send('quit-app'));
  // Yedek önizlemesi yalnız dosya seçildikten sonra vardır; soru da uygulama da o düğmeye bağlıdır
  const yedekSorusu = () => ($('yedekApplyBtn')?.isConnected ? YEDEK_SORUSU : ''); const yedekNo = () => window.YEDEK_ONIZLEME?.() || 0;
  const yedekUygula = (no) => (yedekNo() && no !== yedekNo() ? olmadi(YEDEK_DEGISTI) : tikla('yedekApplyBtn', { yok: 'Seçilmiş yedek yok. Önce "yedekten geri yükle" de.', mesaj: 'Yedek içe aktarılıyor.' })); // yalnız onaylanan önizleme uygulanır
  // Bilgisayar komutu: ön eki ana süreç yeniden denetler, sonucu rehberin gerçek sonucudur
  async function windows(metin) {
    const r = await pencereIs('windows', metin); return r && typeof r === 'object' ? { ok: r.ok !== false, tur: r.ok === false ? 'err' : 'ok', devir: !!r.devir, mesaj: r.mesaj || (r.ok === false ? 'Bilgisayar komutu yapılamadı.' : '') } : r === false ? olmadi('Bilgisayar komutu yapılamadı.') : ok();
  }

  /* ---------- Soru kartı: onay ve seçenek ---------- */
  const el = (t, c, m) => { const e = document.createElement(t); if (c) e.className = c; if (m) e.textContent = m; return e; };
  const soruKarti = $('sesliKart'); let kartSaat = null;
  function kartKapat() { clearTimeout(kartSaat); if (soruKarti) { soruKarti.style.display = 'none'; soruKarti.className = ''; soruKarti.textContent = ''; } }
  // son: kartın kapanacağı an · nobet(): her saniye sorulur, false dönerse kart zaten kapanmıştır · doldu(): süre bitti
  function kartAc({ tur, baslik, metin, dugmeler, son, nobet, doldu }) {
    clearTimeout(kartSaat); const sayac = el('span', 'sk-sure');
    if (soruKarti) {
      soruKarti.textContent = ''; soruKarti.className = `${tur} acik`; const ust = el('div', 'sk-ust'); ust.append(el('b', '', baslik), sayac); soruKarti.appendChild(ust); if (metin) soruKarti.appendChild(el('div', 'sk-metin', metin));
      const sira = el('div', 'sk-dugme'); dugmeler.forEach(([ad, f, sinif]) => { const b = el('button', sinif || '', ad); b.type = 'button'; b.addEventListener('click', f); sira.appendChild(b); }); soruKarti.appendChild(sira); soruKarti.style.display = 'flex';
    }
    const say = () => { if (!nobet()) return; const kalan = Math.ceil((son - Date.now()) / 1000); if (kalan <= 0) { doldu(); return; } sayac.textContent = `${kalan} sn`; kartSaat = setTimeout(say, 250); }; say();
  }

  /* ---------- Onay: işlem, şirket, dinleme oturumu ve pencere kimliğiyle birlikte tutulur ---------- */
  const ONAY_MS = 15000; const KOD_HAKKI = 3; let onayBekler = null; // { adimlar, soru, adlar, kimlik, ortak, kod, deneme }
  function onayBitir() { const b = onayBekler; onayBekler = null; if (b) kartKapat(); return b; }
  const onaySozu = (b) => `"Hey Copilot, onayla${b.kod ? ` ${b.kod}` : ''}"`; const EVET = /^\s*(?:evet|tamam|olur|onay|kod)(?!\p{L})/iu;
  // Onay istendiği duruma bağlıdır: şirket, dinleme oturumu, pencere ve yedekte ekrandaki önizleme
  const onayFarki = (b) => fark(b.kimlik) || (b.yedek !== undefined && b.yedek !== yedekNo() ? 'yedek' : '');
  function onayIste(adimlar, soru, { ortak = false, once = '', sessiz = false } = {}) {
    const yedek = adimlar[0].id === 'yedek.uygula' ? yedekNo() : undefined; if (yedek !== undefined) adimlar = [{ ...adimlar[0], yedek }, ...adimlar.slice(1)];
    secimBitir(); const kod = ortak ? String(10 + crypto.getRandomValues(new Uint32Array(1))[0] % 90) : ''; // karşı tarafın da duyulduğu kanalda onay, yalnız ekranda görünen kodla verilir
    const b = onayBekler = { adimlar, soru, adlar: BUL.get(adimlar[0].id).onayAdi || [], kimlik: kimlik(), yedek, ortak, kod, deneme: 0 }; const nasil = onaySozu(b);
    if (!sessiz) bildir({ mesaj: `${once ? `${once} · ` : ''}${soru} Onaylamak için ${nasil} de.`, tur: 'err' });
    kartAc({ tur: 'onay', baslik: `Onay bekliyor${kod ? ` · kod ${kod}` : ''}`, metin: `${soru} ${nasil} de ya da düğmeye bas.`, son: Date.now() + ONAY_MS, dugmeler: [['Onayla', () => { if (onayBekler === b) yurut([{ id: 'onayla', p: { dokunus: true }, kapsam: S.KAPSAM.APP }]).catch(hataYaz); }, 'sk-onay'] /* düğmeye elle basmak kodun yerine geçer */, ['Vazgeç', () => { if (onayBekler === b) vazgec(); }]],
      nobet: () => { if (onayBekler !== b) return false; const f = onayFarki(b); if (f) { onayBitir(); bildir({ mesaj: onayGecersiz(b, f), tur: 'info' }); } return !f; },
      doldu: () => { onayBitir(); bildir({ mesaj: 'Onay süresi doldu; hiçbir şey yapılmadı.', tur: 'info' }); } });
    if (soruKarti && !sessiz) toastBar.style.display = 'none'; // aynı metin kartta duruyor
  }
  const onayGecersiz = (b, f) => (f === 'yedek' ? YEDEK_DEGISTI : f === 'sirket' ? `Onay geçersiz: ${b.kimlik.sirket} için istenmişti, şimdi ${activeCompanyKey} açık. Hiçbir şey yapılmadı.` : 'Onay geçersiz: dinleme oturumu değişti. Hiçbir şey yapılmadı; komutu yeniden söyle.');
  async function onayla(evet, p = {}) {
    const b = onayBekler; if (!evet) { const vardi = !!b || suren > 1; onayBitir(); return ok(vardi ? 'Vazgeçildi.' : 'Bekleyen işlem yok.', BILGI); }
    if (!b) return ok('Onay bekleyen işlem yok.', BILGI); const f = onayFarki(b); if (f) { onayBitir(); return olmadi(onayGecersiz(b, f)); }
    if (p.onayis && !b.adlar.includes(p.onayis)) return olmadi(`Bekleyen işlem bu değil: ${b.soru} Onaylamak için "onayla", vazgeçmek için "vazgeç" de.`, BILGI);
    if (b.kod && !p.dokunus && String(p.sayi) !== b.kod) {
      if (++b.deneme >= KOD_HAKKI) { onayBitir(); return olmadi('Kod üç kez tutmadı; işlemden vazgeçildi.'); } return olmadi(`Bu kanalda karşı taraf da duyuluyor: karttaki kodla onayla ("onayla ${b.kod}") ya da düğmeye bas.`, BILGI);
    }
    onayBitir(); await yurut(b.adimlar, { onayli: true, ortak: b.ortak }); return ok();
  }
  function vazgec() { no++; onayBitir(); secimBitir(); bildir({ mesaj: 'Vazgeçildi.', tur: 'info' }); }

  /* ---------- Seçim kartı: 8 sn açık kalır; bu sürede yalnız seçenekler ve "iptal" kabul edilir ---------- */
  const SECIM_MS = 8000; let secim = null; // { secenekler, kaynak, ortak, parca }
  function secimBitir() { const s = secim; secim = null; if (s) { kartKapat(); if (s.kaynak === 'rehber') rehberiBirak(true); } return s; } // rehberin kulağı yalnız seçim süresince açık kalır
  const rehberiBirak = (zorla) => { pencereIs('rehber', zorla).catch(() => {}); }; // zorla: kısayolla açılmış olsa da kapanır
  const secimMetni = (l) => l.map((x, i) => `${i + 1} · ${x.ad}`).join('  ');
  function secimAc(secenekler, { metin = '', kaynak, ortak = false }) {
    onayBitir(); secimBitir(); const s = secim = { secenekler, kaynak, ortak, parca: '', kimlik: kimlik() }; if (toastBar.classList.contains('komut')) toastBar.style.display = 'none';
    kartAc({ tur: 'secim', baslik: 'Hangisi?', metin: metin ? `"${metin.slice(0, 80)}"` : '', son: Date.now() + SECIM_MS, dugmeler: [...secenekler.map((x, i) => [`${i + 1} · ${x.ad}`, () => { if (secim === s) secimYap(i); }]), ['İptal', () => { if (secim === s) vazgec(); }]],
      nobet: () => { if (secim === s && fark(s.kimlik)) secimBitir(); return secim === s; }, doldu: () => { secimBitir(); bildir({ mesaj: 'Seçim yapılmadı; hiçbir şey değişmedi.', tur: 'info' }); } });
  }
  function secimYap(i, kaynak = '') { const s = secimBitir(); const adimlar = [{ ...s.secenekler[i].adim, kapsam: S.KAPSAM.APP }]; son = { imza: imzasi(adimlar), kaynak, an: Date.now(), bit: NaN, oturum: 0 }; yurut(adimlar, { ortak: s.ortak }).catch(hataYaz); }
  // → true: söz bir seçenekti ya da iptaldi
  function secimSozu(metin, kaynak) { const c = secim && S.secimCoz(metin, secim.secenekler); if (!c) return false; if (c.iptal) vazgec(); else secimYap(c.no, kaynak); return true; }
  const secimUyar = () => bildir({ mesaj: `Önce seç: ${secimMetni(secim.secenekler)} ya da "iptal" de.`, tur: 'info' });
  document.addEventListener('keydown', (e) => {
    if ((!secim && !onayBekler) || /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return; const i = secim ? Number(e.key) - 1 : -1;
    if (e.key === 'Escape') vazgec(); else if (secim && secim.secenekler[i]) secimYap(i); else return; e.preventDefault(); e.stopImmediatePropagation?.();
  }, true);

  /* ---------- Çalıştırma ---------- */
  const TEKRAR_MS = 4000; const AYNI_MS = 1500; const KULAK_MS = 2000; // KULAK_MS: aynı söz öteki kulaktan en çok bu kadar arayla gelir
  let suren = 0; let sonGrup = ''; let son = { imza: '', kaynak: '', an: 0, bit: NaN, oturum: 0 }; const imzasi = (l) => JSON.stringify(l.map((x) => [x.id, x.p]));
  const DINLETEN = /^(?:ses|dinle|uygulama)\./; // dinleme oturumunu kendi değiştiren komutlar (kapatma ve yenileme önce dinlemeyi durdurur)
  async function yurut(adimlar, { onayli = false, ortak = false } = {}) {
    seciciBitir?.('yeni'); if (!adimlar.every((x) => x.id === 'onayla' || x.id === 'vazgec')) onayBitir(); // yeni bağımsız komut eski onayı düşürür
    const bu = ++no; let k = kimlik(); const l = []; const yaz = (x) => x.map((y) => y.mesaj.replace(/\.$/, '')).join(' · '); suren++;
    try {
      const r = await S.zincir(adimlar, u, { onayli, ortak, gecerli: () => bu === no && !fark(k), izle: (a, bitti, r) => { // yalnız adımın kendi değiştirdiği alan benimsenir; beklerken elle değiştirilen şirket zinciri durdurur
        if (bu !== no) return; if (DINLETEN.test(a.id)) k = { ...k, oturum: listenGen }; if (r && r.sirket) k = { ...k, sirket: r.sirket };
      }, bildir: (b) => {
        if (b.soru) return; const once = b.ok && b.tur !== 'err' ? [] : l.filter((x) => x.adim < b.adim); l.push(b); bildir({ ...b, mesaj: `${once.length ? `${yaz(once)} · ` : ''}${b.mesaj}` }); // yarıda kalan zincirde yapılan adımlar da görünür
      } });
      if (bu !== no) return r; if (r.yapilan.length) sonGrup = BUL.get(r.yapilan.at(-1)).grup;
      if (r.onay) onayIste(r.onay, r.soru, { ortak, once: yaz(l), sessiz: !r.ok }); else if (r.iptal) bildir({ mesaj: 'Şirket ya da dinleme oturumu değişti; kalan adımlar çalıştırılmadı.', tur: 'err' }); else if (r.ok && r.yapilan.length > 1) bildir({ mesaj: yaz(l), tur: 'ok' });
      return r;
    } finally { suren--; }
  }
  const baglam = (en = false) => ({ ortam: u.ortam, panel: acikPanel(), dinliyor: isListening, sonGrup, en: en || $('lang').value === 'en', deger: { kaynak: $('audioSource').value, hiz: $('paceSelect').value, mod: $('mode').value, dil: $('lang').value, model: $('gmModelPreset').value } });
  const yikici = (adimlar) => adimlar.some((a) => BUL.get(a.id).riskOf(a.p) === window.SESLI_NIYET.RISK.yikici);
  /* kaynak: 'rehber' (Ekran Rehberi'nin kulağı ya da yazı kutusu) | 'dinle' (canlı ses hattı) · ortak: karşı tarafın da duyulduğu kanal · sizdi(): söz hoparlörden sızmış olabilir mi
   * yeniSes: ses akışında bir önceki komuttan SONRA söylendi · oturum: rehberin açılış sırası
   * → { anlasildi }: söz bir komuta (ya da seçime) karşılık geldi */
  async function calistir(metin, { kaynak, ortak = false, oturum = 0, bit = NaN, yeniSes = false, en = false, sizdi = null, hazir = null } = {}) {
    if (secim && !hazir) { if (!secimSozu(metin, kaynak)) secimUyar(); return { anlasildi: true }; }
    const r = hazir ? { karar: 'calistir', adimlar: hazir } : S.anla(metin, baglam(en)); const ara = Date.now() - son.an;
    if (r.karar !== 'calistir') {
      if (son.kaynak && kaynak !== son.kaynak && ara < KULAK_MS) return { anlasildi: true, tekrar: true }; // aynı sözü öteki kulak farklı yazmış: az önce çalışan komutun sonucu bozulmaz
      if (onayBekler && r.karar === 'sor' && (r.yakin === 'onayla' || EVET.test(metin))) { bildir({ mesaj: `Bu söz onay sayılmaz. Onaylamak için ${onaySozu(onayBekler)} de ya da düğmeye bas.`, tur: 'info' }); return { anlasildi: true }; } // "evet": iş çalışmaz ama beklemeyi sürdürür
      onayBitir(); if (r.karar === 'sec') { secimAc(r.secenekler, { metin, kaynak, ortak }); return { anlasildi: true, secim: true }; }
      bildir({ mesaj: r.karar === 'yarim' ? `${r.mesaj} Hiçbir şey yapılmadı.` : r.mesaj, tur: r.karar === 'hata' ? 'err' : 'info' }); return { anlasildi: r.karar === 'yok' || r.karar === 'hata' };
    }
    if (r.adimlar.length === 1 && r.adimlar[0].id === 'model' && !r.adimlar[0].p.model) { secimAc(MODEL_SECENEK, { metin, kaynak, ortak }); return { anlasildi: true, secim: true }; }
    // Aynı komut 4 sn içinde bir kez çalışır: iki kulaktan duyulan söz de, aynı kanaldan yinelenen kesin metin de. Gerçekten yeniden söylendiği belliyse çalışır
    const imza = imzasi(r.adimlar); const yeni = kaynak === son.kaynak && (kaynak === 'rehber' ? (oturum ? oturum !== son.oturum : ara >= AYNI_MS) : yeniSes); if (imza === son.imza && ara < TEKRAR_MS && !yeni) return { anlasildi: true, tekrar: true };
    son = { imza, kaynak, an: Date.now(), bit, oturum };
    if (sizdi && yikici(r.adimlar)) { // yankı, görüşmecinin kendi metninden önce gelebilir: yıkıcı komutta kısa süre beklenip yeniden bakılır
      const hala = nobetci(); await uyu(SIZINTI_MS); if (!hala()) return { anlasildi: true }; if (sizdi()) { bildir({ mesaj: 'Bu söz görüşmecinin sesine benziyor; hiçbir şey yapılmadı.', tur: 'err' }); return { anlasildi: true }; }
    }
    await yurut(r.adimlar, { ortak }); return { anlasildi: true };
  }
  const durumu = { secili: (id) => String($(id).value), anahtar: (ad) => ANAHTAR[ad][1](), panel: acikPanel, acik: acikMi, bolum: (ad) => !!BOLUM[ad][1]()?.open, ayar: (ad) => $(AYAR[ad][0]).checked, dinliyor: () => isListening && !isStarting, sirket: () => activeCompanyKey, sirketler, notlar: () => $('cheatNotes').value, masraf: masrafSekmesi, palet: () => !!(window.PALET_ACIK && window.PALET_ACIK()) }; // komutun verify alanı uygulamanın gerçek durumuna buradan bakar
  const u = { ortam: mobil ? 'pwa' : 'masaustu', durumu, dinliyor: () => isListening || isStarting, tikla, sec, anahtar, panel, kapat, dinle, kanal, sesKaynagi, sesYenile, dil, hiz, cevapla, ekranTara, kurtarma, kart, cevir, dondur, duzenleme, takip, durdur, sohbetTemizle, kaydir, uc, opaklik, yazi: yaziBoyu, dosya, fatura, arac, fisDoldur, bolum, masraf, mevzuat, modul, palet, terimKart, kartSorusu, altIs, maliSinifla, hesapla, brifing, sorgu, form, alan, kvOran, kalem, beyanname, beyanSifir, belge, oneri, kalemCikar, donem, studyo, indir, fisHesapla, fisKopyala, prova, referans, plan, planMadde, vaka, metinSec, sirketKaydet, sirketSec, sirketGenel, sirketSil, model, ayar, hassasiyet, ayarKaydet, ayarDugmesi, sektorProfili, duzeltmeler, notAl, pencere, rehberAc, kaydet, yenile, cik, yedekSorusu, yedekUygula, windows, onayla };
  const hataYaz = (e) => bildir({ mesaj: stripIpcPrefix((e && e.message) || 'Komut çalıştırılamadı.'), tur: 'err' });
  /* Yazılan (palet) ya da düğmeyle söylenen (telefon) söz: kullanıcının kendi girdisidir, ortak kanal değildir. Aynı çözümleyici, aynı onay kuralları.
   * → söz verir: { anlasildi }. Dinleme hattına, transkripte ve modele hiçbir şey yazmaz */
  window.sesliKomutYaz = (metin, kaynak = 'palet') => calistir(String(metin === null || metin === undefined ? '' : metin).slice(0, S.MAX.karakter), { kaynak, yeniSes: true }).catch((e) => { hataYaz(e); return { anlasildi: false }; });
  if (!mobil) bridge.on('sesli-komut', (m, ek) => { if (typeof m === 'string') calistir(m, { kaynak: 'rehber', oturum: Number(ek && ek.no) || 0 }).then((r) => { if (ek && ek.acik && r.anlasildi && !r.secim) rehberiBirak(true); }).catch(hataYaz); }); // ek.acik: çubuk yanıt bekliyor; iş burada bittiyse kapanır

  /* ---------- Dinle açıkken: "Hey Copilot ..." sözü transkriptten ayrılır ----------
   * Uyandırmadan sonra söylenen her şey "av"da toplanır ve oradan yalnız komut motoruna gider: 12 sözcüğü aşan ya da anlaşılmayan söz de konuşma akışına dönmez.
   * Tek ayrık durum: karşı tarafın da duyulduğu kanalda, komut beklenirken gelen AYRI ve gerçek bir soru (görüşmecinin sorusu kaybolmaz). */
  const BEKLE_MS = 8000; const PARCA_MS = 1500; const MESGUL_MS = 20000; const KISA_SOZ = 12; const SIZINTI_MS = 600;
  let av = null; // { rol, gen, metin, parca, devam: cümle bir kez durdu, bos: yalnız "Hey Copilot" dendi, turkce, bekliyor, bas, bit, an }
  let duyuldu = false; let saat = null; let sonAv = 0; let karsi = { an: 0, bas: NaN }; const rehberde = { an: 0, kisayol: false, parca: '' }; const paket = { interviewer: UYANDIRMA.tampon(), candidate: UYANDIRMA.tampon() };
  const acik = window.sesliKomutAcik = () => (mobil ? store.get('sesliKomut', true) !== false : store.get('uyandirma', false) === true);
  // Görüşmecinin ayrı kanalı hiçbir zaman komut vermez; tek mikrofonda (ve telefonda) o kanal kullanıcının da sesidir
  const benimKanal = (rol) => rol === 'candidate' || pipelines.interviewer?.sourceKind === 'mic'; const ortakMi = (rol) => rol === 'interviewer';
  const sizinti = (rol, metin) => rol === 'candidate' && (candidateIsLeak(metin) || !!window.uyandirmaSizdi?.());
  // Görüşmecinin sorusu: soru biçimindedir ("... nedir?", "... mısınız") ve komuta benzemez. "Şu tabloyu anlat bakalım" gibi emir, komut beklenirken soru sayılmaz
  const gercekSoru = (s) => (/\?[\s"'”’]*$/.test(s) || /m[ıiuü]s[ıiuü]n[ıiuü]z[\s.!]*$/iu.test(s)) && NLP.isRealQuestion(s) && !(kelime(s) > 6 ? ['calistir'] : ['calistir', 'sec']).includes(S.anla(s, baglam()).karar);
  const ekraniTemizle = (rol) => { if (ortakMi(rol)) latestInterimText = ''; else candidateLiveText = ''; }; // "hey" ara metni ekranda kalmasın
  // Sözün ses akışındaki yeri (mutlak ms). Ses tanıma zaman vermezse NaN
  const sesAni = (rol, data) => { const h = channelHandles[rol]; const b = h && Number.isFinite(data.start) && Number.isFinite(h.audioStartAt) ? h.audioStartAt + data.start * 1000 : NaN; return [b, b + (Number(data.duration) || 0) * 1000]; };
  const kur = (ms) => { clearTimeout(saat); saat = setTimeout(() => { if (!av) return; if (av.devam && !av.parca) bitir(); else { const s = parcaBitti(); if (s) handleInterviewerResult({ is_final: true, speech_final: true }, null, s, null); } }, ms); };
  function bitir() { // yakalanan söz komut motoruna gider
    clearTimeout(saat); const a = av; av = null; if (!a || !isListening || a.gen !== listenGen) return; const s = a.metin.trim(); if (!HARF.test(s)) return;
    if (a.bos && !mobil && rehberde.an && S.windowsSozu(s) !== null) return; // aynı sözü duyan rehber bilgisayar işini kendisi yapar; iki kez çalışmasın
    const r = S.anla(s, baglam(a.en)); calistir(s, { kaynak: 'dinle', ortak: ortakMi(a.rol), en: a.en, bit: a.bit, yeniSes: Number.isFinite(a.bas) && Number.isFinite(son.bit) && a.bas >= son.bit - 100, sizdi: ortakMi(a.rol) ? null : () => sizinti(a.rol, a.ham) || (Date.now() - karsi.an < 6000 && !(karsi.bas > a.bas + 100)), /* ses akışında benden sonra başladıysa kendi sesimin dönüşüdür */ hazir: r.karar === 'yarim' && r.bekletilen ? r.bekletilen : null })
      .then((x) => { if (a.bos && !mobil && x.anlasildi) rehberiBirak(); }).catch(hataYaz); // aynı sözü bekleyen çubuk kapanır
  }
  const HARF = /[\p{L}\p{N}]/u;
  // Konuşma durdu: söz tamamsa çalışır. Eksikse ("uygulamayı kapat ve", "hızı ...") erken çalıştırılmaz: bağlaçtan sonra 8 sn, eksik hedefte 1,5 sn daha beklenir
  function soylendi() {
    clearTimeout(saat); const a = av; if (!isListening || a.gen !== listenGen) { av = null; return; } let y; while ((y = UYANDIRMA.ayir(a.metin))) a.metin = y.sonra; const s = a.metin.trim();
    if (!HARF.test(s)) { // yalnız "Hey Copilot" dendi: sıradaki söz komuttur
      if (!a.devam) { a.devam = a.bos = true; if (mobil) bildir({ mesaj: 'Dinliyorum, komutu söyle.', tur: 'info' }); else bridge.send('uyandirma-tetik', ''); } kur(BEKLE_MS); return;
    }
    if (secim) { bitir(); return; } // seçim kartı açık: söz yalnız seçenek ya da iptal olabilir, devamı beklenmez
    a.en = channelHandles[a.rol]?.lang === 'en' && !a.turkce; const r = S.anla(s, baglam(a.en)); if (a.en && !(r.karar === 'calistir' && r.kesin)) { turkceDene(a, r); return; }
    if (r.karar === 'calistir' || r.karar === 'yok' || (r.karar !== 'yarim' && (kelime(s) > KISA_SOZ || S.eylemleBitti(s)))) { bitir(); return; } // eylemle biten söz tamdır: anlaşılmadıysa neden, belirsizse seçim kartı hemen gösterilir
    a.devam = true; if (r.karar === 'yarim') bildir({ mesaj: 'Devamını bekliyorum...', tur: 'info' }); kur(r.karar === 'yarim' ? BEKLE_MS : PARCA_MS);
  }
  // İngilizce dinleyen kanal Türkçe komutu yanlış yazar. Aynı ses, bellekteki son saniyelerden bir kez Türkçe dökülür (app.js sonSesiYaz); ilk komut kaybolmaz
  function turkceDene(a, r) {
    a.turkce = a.devam = true; const soz = sonSesiYaz(a.rol, (Number.isFinite(a.bas) ? a.bas : a.an) - 1500, a.bit); const olmazsa = () => {
      if (['calistir', 'sec', 'yarim'].includes(r.karar)) { bitir(); return; } av = null; // İngilizce okunuşu anlamlıydı
      if (mobil) bildir({ mesaj: 'İngilizce dinlenirken komut anlaşılamadı. İngilizce söyle ("slow down") ya da "TR EN moduna geç" de.', tur: 'info' }); else { bildir({ mesaj: 'İngilizce dinleniyor: Türkçe komutu bir kez daha söyle, çubuk Türkçe dinliyor.', tur: 'info' }); bridge.send('uyandirma-tetik', ''); }
    };
    if (!soz) { olmazsa(); return; } a.bekliyor = true;
    soz.catch(() => '').then((t) => { if (av !== a) return; a.bekliyor = false; const y = UYANDIRMA.ayir(t); const s = (y ? y.sonra : '').trim(); if (s && S.anla(s, baglam()).karar !== 'sor') { a.metin = s; a.en = false; bitir(); } else olmazsa(); });
  }
  // Cümle bitti → null | akışa dönecek söz (ortak kanalda görüşmecinin gerçek sorusu)
  function parcaBitti() {
    const a = av; const p = a.parca; a.parca = '';
    if (p && a.devam && ortakMi(a.rol) && gercekSoru(p)) { if (a.metin.trim()) bitir(); else { clearTimeout(saat); av = null; } return p; }
    a.metin = `${a.metin} ${p}`.trim(); if (!a.bekliyor) soylendi(); return null;
  }
  function avda(rol, data, metin, kesin, bitti) {
    const a = av; if (!metin.trim()) return bitti && a.parca ? parcaBitti() : (bitti && !a.devam && !a.bekliyor && soylendi(), null);
    if (a.devam && sizinti(rol, metin)) return metin; // görüşmecinin hoparlörden sızan sesi yarım komutu tamamlayamaz
    if (!kesin) { if (!a.bekliyor) kur(BEKLE_MS); return null; }
    a.parca = `${a.parca} ${metin}`.trim(); [, a.bit] = sesAni(rol, data); if (bitti) return parcaBitti(); if (!a.bekliyor) kur(PARCA_MS); return null;
  }
  // Seçim kartı açıkken uyandırma sözü gerekmez. Seçenek olmayan kısa söz de akışa karışmaz; uzun konuşma ve gerçek soru sürer
  function secimde(metin, kesin, bitti) {
    const s = `${secim.parca} ${metin}`.trim(); const kisa = kelime(s) <= 4; if (!kesin) return kisa ? null : metin; if (!bitti) { secim.parca = kisa ? s : ''; return kisa ? null : s; }
    secim.parca = ''; if (secimSozu(s, 'dinle')) return null; if (!kisa || gercekSoru(s)) return s; secimUyar(); return null;
  }
  // Ekran Rehberi dinlerken söylenen söz rehberindir: burada çalıştırılmaz ve akışa girmez. Rehber kısayolla açıldıysa uzun konuşma mülakat cevabıdır
  function rehberdeki(rol, metin, kesin, bitti) {
    const g = rehberde; if (!g.an || Date.now() - g.an > MESGUL_MS) { g.parca = ''; return metin; } if (!metin.trim() && !(bitti && g.parca)) return metin; if (!kesin) return null;
    g.parca = `${g.parca} ${metin}`.trim(); if (!bitti) return null; const s = g.parca; g.parca = ''; return (ortakMi(rol) && gercekSoru(s)) || (g.kisayol && kelime(s) > KISA_SOZ) ? s : null;
  }
  // → konuşma akışına girecek metin | null (tamamı komut). Görüşmecinin sesi hoparlörden mikrofona sızdıysa komut sayılmaz
  window.sesliKomutAyir = (rol, data, ham) => {
    if (!acik()) return ham;
    if (!benimKanal(rol)) { // "Hey Copilot" karşı kanaldan da duyuldu: kendi komutunun karşı hoparlörden dönüşüyse soru sanılmaz; karşı tarafın sözüyse mikrofona sızmıştır (sizdi)
      const y = ham.trim() ? UYANDIRMA.ayir(ham) : null; if (y) karsi = { an: Date.now(), bas: sesAni(rol, data)[0] }; return y && Date.now() - sonAv < BEKLE_MS ? y.once || null : ham;
    }
    const kesin = !!data.is_final; const bitti = kesin && data.speech_final !== false; const metin = paket[rol](ham, kesin); if (av && av.gen !== listenGen) av = null;
    if (av && av.rol === rol) return avda(rol, data, metin, kesin, bitti);
    const y = metin.trim() ? UYANDIRMA.ayir(metin) : null; if (!y && secim && metin.trim() && !sizinti(rol, metin)) { ekraniTemizle(rol); return secimde(metin, kesin, bitti); }
    if (!y || sizinti(rol, metin)) { if (kesin) duyuldu = false; return y ? metin : rehberdeki(rol, metin, kesin, bitti); }
    if (!y.once) ekraniTemizle(rol);
    if (!kesin) { if (!duyuldu) { duyuldu = true; bildir({ mesaj: 'Komut dinleniyor...', tur: 'info' }); renderTranscript(); } return y.once || null; } // karar kesin metinde verilir
    duyuldu = false; sonAv = Date.now(); const [bas, bit] = sesAni(rol, data); av = { rol, gen: listenGen, metin: y.sonra, parca: '', ham: metin, bas, bit, an: Date.now() }; if (bitti) soylendi(); else kur(PARCA_MS); return y.once || null;
  };
  if (!mobil) bridge.on('uyandirma-olay', (o) => { if (o && typeof o.mesgul === 'boolean') Object.assign(rehberde, { an: o.mesgul ? Date.now() : 0, kisayol: !!o.kisayol, parca: '' }); });

  /* ---------- Komut listesi: kayıt defterinden üretilir ---------- */
  const liste = $('komutPanel');
  function listeKapat() { if (liste) liste.style.display = 'none'; }
  function listeAc() {
    closePanels(); const k = $('komutListe'); k.textContent = ''; k.scrollTop = 0;
    S.yardim(u.ortam).forEach((g) => { const d = el('details', 'komut-grup'); d.open = true; d.appendChild(el('summary', '', `${g.ad} (${g.komutlar.length})`)); g.komutlar.forEach((x) => { const r = el('div', 'komut-satir'); r.appendChild(el('b', '', x.ad)); r.appendChild(el('span', '', `${x.ornek.map((o) => `"${o}"`).join(' · ')}${x.kisayol ? ` · ${x.kisayol}` : ''}`)); d.appendChild(r); }); k.appendChild(d); });
    liste.style.display = 'flex';
  }
  if (liste) {
    $('komutKapat').addEventListener('click', listeKapat); $('komutlarBtn').addEventListener('click', () => (acikMi('komut') ? listeKapat() : listeAc()));
    ['settingsBtn', 'notesBtn', 'provaBtn', 'studyoBtn', 'beyanBtn', 'screenBtn'].forEach((id) => $(id)?.addEventListener('click', listeKapat)); const onceki = window.closeStudyoPanel; window.closeStudyoPanel = () => { if (onceki) onceki(); listeKapat(); }; // closePanels() bunu çağırır
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && acikMi('komut')) listeKapat(); });
  }
  const anahtarKutu = $('sesliKomutChk'); if (anahtarKutu && mobil) { anahtarKutu.closest('label').style.display = ''; anahtarKutu.checked = acik(); anahtarKutu.addEventListener('change', () => store.set('sesliKomut', anahtarKutu.checked)); }
})();
