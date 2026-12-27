'use strict';
/* ============================================================
 * Copilot PRO — Sesli Komut Motoru ("Hey Copilot, ...")
 *  • Bütün komutlar tek kayıt defterindedir (KAYIT): kimlik, grup, Türkçe/İngilizce kalıplar, parametre, çalıştırıcı, ortam.
 *    Yardım listesi de aynı defterden üretilir.
 *  • Çözümleme tamamen yereldir: ağ, model ve düzenli ifadeyle geri izleme yoktur. Söz en çok 400 karakterdir; iş, sözcük × kalıp sayısıyla sınırlıdır.
 *  • Bir söz ancak BÜTÜNÜYLE bir komutsa çalışır. Zincirde tek parça bile anlaşılmazsa hiçbir adım çalışmaz.
 *  • Dosyanın ilk yarısı saftır (ana süreç ve testler de kullanır); ikinci yarısı arayüzdeki gerçek düğmelere bağlar.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SESLI_KOMUT = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const MAX = { karakter: 400, sozcuk: 60, sinir: 14, adim: 6 };

  /* ============================ 1) Söz → sözcükler (tek geçiş) ============================ */
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const harf = (c) => { const k = c.toLocaleLowerCase('tr-TR'); return FOLD[k] || (k.length === 1 ? k : c); };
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
   * ad~    ad ekleriyle        eylem!  eylem ekleriyle            {AD}       makro                     <yer>  parametre
   * Başındaki "?" sözün tek başına belirsiz olduğunu söyler: Ekran Rehberi'nde önce masaüstü anlamına bakılır */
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
    hedef: [['tr', 'tr/turkce~/turkish'], ['en', 'en/ingilizce~/english']],
    kaynak: [['both', 'cift (kanal~/ses~)? | her? ikisi~ | both'], ['mic', '(yalniz/sadece)? mikrofon~ | microphone'], ['system', '(yalniz/sadece)? (sistem~ ses~? | bilgisayar~ ses~) | system (audio/sound)?']],
    mod: [['auto', 'otomatik/oto/auto'], ['personal', 'dogal~/kisisel~/natural/personal'], ['star', 'star~'], ['tech', 'teknik~/technical']],
    model: [['neon', 'gemini? 4? neon~'], ['flash3', 'gemini? 3? flash~ 3?'], ['helium', 'gemini? helium~/helyum~ | gemini~']],
    ay: [[1, 'ocak~/ocag~/january'], [2, 'subat~/february'], [3, 'mart~/march'], [4, 'nisan~/april'], [5, 'mayis~/may'], [6, 'haziran~/june'], [7, 'temmuz~/july'], [8, 'agustos~/august'], [9, 'eylul~/september'], [10, 'ekim~/october'], [11, 'kasim~/november'], [12, 'aralik~/aralig~/december']],
    sira: [[1, 'birinci/ilk/first'], [2, 'ikinci/second'], [3, 'ucuncu/third'], [4, 'dorduncu'], [5, 'besinci'], [6, 'altinci']],
    dosya: [['xml', '(e fatura/arsiv~ | e arsiv | fatura | ubl)? xml~ (dosya~/belge~/fatura~)? | e fatura~ dosya~? | invoice xml'], ['fatura', 'fatura~ (gorsel~/resim~/resm~/foto~/fotograf~)? | gorsel~ | invoice (image/photo)?'], ['mizan', '(mizan~/muavin~) (defter~)? dosya~? | trial balance'], ['denetim', '(excel/csv)? denetim~ icin? dosya~? | denetlenecek (excel~/csv~)? (dosya~/excel~/csv~) | audit file'], ['excel', '(excel~/csv~) dosya~? | excel file'], ['yedek', 'yedek~ dosya~? | yedeg~ | backup file?']],
    bolum: [['kdv2', '(kdv~ (2/iki) | kdv2 | iki (nolu/numarali) kdv~ | 2 no lu kdv~) (odeme~? mutabakat~)? | vat 2 reconciliation?'], ['kapanis', '(donem sonu~)? kapanis~ (yardimci~ | islem~ | fis~ | arac~)? | period (end/closing) helper?'], ['vuk', 'vuk (ve/ile)? tfrs~ (fark~ tablo~? | tablo~)? | ertelenmis vergi~ (tablo~/hesap~)? | deferred tax (table)?'], ['sablon', 'finans~ sablon~ | finance templates'], ['yevmiye', 'sektorel yevmiye~ | sector journals'], ['denetim', '(excel/csv) denetim~ | excel audit'], ['katalog', 'beyanname~ katalog~ | return catalog'], ['saglik', 'mizan saglik~/saglig~ | trial balance check'], ['capraz', 'capraz kontrol~ rapor~? | cross check'], ['telaffuz', 'telaffuz~ kart~? | pronunciation card'], ['kalip', '(ingilizce)? kurtarma kalip~/kalib~ | rescue phrases'], ['kimlik', '(kisisel gercek~ | kimlik~) (kilit~/kilid~/bolum~)? | identity lock'], ['mevzuat', 'mevzuat (gecerlilik~/gecerlilig~/sure~/tarih~) | regulation dates']],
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
    rprofil: [['muhasebe', 'muhasebe~/accounting'], ['excel', 'excel~'], ['belge', 'belge~/document'], ['windows', 'windows~'], ['', 'otomatik/automatic']]
  };
  const EYLEM = new Set(); const baglayan = (k) => k !== 'kalip' && ['yip', 'yup', 'ip', 'up'].some((e) => k.endsWith(e) && EYLEM.has(k.slice(0, -e.length))); // açıp, kapatıp, kaydedip ("kalıp" addır)
  const sozcukTesti = (d) => {
    if (!/^[a-z0-9]+[~!]?$/.test(d)) throw new Error(`Kalıp sözcüğü geçersiz: "${d}"`);
    const g = d.slice(0, -1); const ek = d.endsWith('~') ? AD_EKI : d.endsWith('!') ? EYLEM_EKI : null; if (ek === EYLEM_EKI) EYLEM.add(g);
    return ek ? (k) => k.startsWith(g) && ek.has(k.slice(g.length)) : (k) => k === d;
  };
  const BOS = { t: 'bos' };
  function derle(kalip) {
    let ham = kalip; for (let n = 0; ham.includes('{') && n < 4; n++) ham = ham.replace(/\{([A-Z]+)\}/g, (_, m) => { if (!MAKRO[m]) throw new Error(`Makro yok: ${m}`); return `(${MAKRO[m]})`; });
    const p = ham.replaceAll(')/', ') | ').replaceAll('/(', ' | (').match(/<\w+>|[()|?]|[^\s()|?<>]+/g) || []; let i = 0;
    const secim = () => { const l = [sirali()]; while (p[i] === '|') { i++; l.push(sirali()); } return l.length === 1 ? l[0] : { t: 'secim', l }; };
    const sirali = () => {
      const l = [];
      while (i < p.length && p[i] !== '|' && p[i] !== ')') {
        let x; const d = p[i++];
        if (d === '(') { x = secim(); if (p[i++] !== ')') throw new Error(`Parantez: ${kalip}`); } else if (d[0] === '<') x = yer(d.slice(1, -1)); else { const f = d.split('/').map(sozcukTesti); x = { t: 'soz', f: f.length === 1 ? f[0] : (k) => f.some((y) => y(k)) }; }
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
  function yuru(d, l, once, n) {
    if (d.t === 'bos') return once;
    if (d.t === 'sira') { let m = once; for (const x of d.l) { m = yuru(x, l, m, n); if (!m.size) return m; } return m; }
    const cikti = new Map(); const koy = (i, p) => { if (!cikti.has(i)) cikti.set(i, p); };
    if (d.t === 'secim') { for (const x of d.l) for (const [i, p] of yuru(x, l, once, n)) koy(i, p); return cikti; }
    for (const [i, p] of once) {
      if (d.t === 'soz') { if (i < n && d.f(l[i].k)) koy(i + 1, p); } else if (d.t === 'metin') { for (let j = i + 1; j <= n; j++) koy(j, { ...p, [d.ad]: [i, j] }); } else if (d.t === 'oku') { const r = d.oku(l, i, n); if (r) koy(r[0], { ...p, [d.ad]: r[1] }); } else for (const [v, x] of d.l) for (const j of yuru(x, l, new Map([[i, p]]), n).keys()) koy(j, { ...p, [d.ad]: v });
    }
    return cikti;
  }

  /* ============================ 3) Kayıt defteri ============================ */
  const GRUP = { dinleme: 'Dinleme ve Ses', kamera: 'Kamera, Göz Teması ve Gizlilik', hiz: 'Hız ve Prompter', gorunum: 'Görünüm ve Pencere', panel: 'Paneller ve Muhasebe Araçları', prova: 'Prova, Pano ve Dışa Aktarma', sistem: 'Şirket, Model ve Sistem' };
  const HER = ['masaustu', 'pwa']; const MASA = ['masaustu'];
  const KAYIT = [];
  const komut = (id, grup, ad, x) => KAYIT.push({ id, grup, ad, ortam: HER, kontrol: [], ...x });
  // "... aç / kapat" çiftleri: { ac: true | false }
  const cift = (tr, en, ek = {}) => ({ tr: [[`(${tr}) {${ek.a || 'AC'}}`, { ac: true }], [`(${tr}) {${ek.k || 'KAPAT'}}`, { ac: false }], ...(ek.tr || [])], en: [[`{ON} (${en}) | (turn/switch)? (${en}) on`, { ac: true }], [`{OFF} (${en}) | (turn/switch)? (${en}) off`, { ac: false }], ...(ek.en || [])] });
  const anahtar = (id, grup, ad, tr, en, x) => komut(id, grup, ad, { ...cift(tr, en, x.kalip), ...x, calistir: (u, p) => u.anahtar(id, p.ac) });
  const panel = (id, ad, tr, en, ornek, kontrol, ek = {}) => komut(`panel.${id}`, 'panel', ad, { ...cift(tr, en, { a: 'GOSTER', k: 'GIZLE', ...ek }), ornek, kontrol, calistir: (u, p) => u.panel(id, p.ac) });

  /* ---------- Dinleme ve Ses ---------- */
  komut('dinle.ac', 'dinleme', 'Dinlemeyi başlat', {
    tr: ['dinleme~ {AC} | dinleme~ (basla!/gec!/don! | devam (et!/ed!)?) | dinle! | canli? mulakat~ (baslat!/basla!)', '?devam (et!/ed!)?'], en: ['{ON} listening | (start/resume) (listening/interview) | continue listening', '?start/resume/continue'],
    ornek: ['Dinlemeyi aç', 'Dinlemeye devam et'], kontrol: ['listenBtn', 'gozDinleBtn'], calistir: (u) => u.dinle(true)
  });
  komut('dinle.dur', 'dinleme', 'Dinlemeyi durdur ya da duraklat', {
    tr: ['dinleme~ ({KAPAT} | birak!/bitir!/kes!/duraklat!/beklet! | ara ver!)', '?duraklat! | ara ver!'], en: ['{OFF} listening | (pause/stop) (listening/interview)', '?pause'],
    ornek: ['Dinlemeyi durdur', 'Dinlemeyi duraklat'], kontrol: ['listenBtn', 'gozDinleBtn'], calistir: (u) => u.dinle(false)
  });
  komut('ses.mikrofon', 'dinleme', 'Mikrofonu aç / kapat', { ...cift('mikrofon~', 'microphone/mic', { tr: [['mikrofon~ sustur!', { ac: false }]], en: [['unmute', { ac: true }], ['mute (microphone/mic)?', { ac: false }]] }), ortam: MASA, ornek: ['Mikrofonu aç', 'Mikrofonu kapat'], kontrol: ['audioSource'], calistir: (u, p) => u.kanal('mic', p.ac) });
  komut('ses.sistem', 'dinleme', 'Sistem sesini aç / kapat', { ...cift('sistem~ ses~ | (gorusmeci~ | karsi taraf~) ses~', 'system (audio/sound)'), ortam: MASA, ornek: ['Sistem sesini aç', 'Sistem sesini kapat'], kontrol: ['audioSource'], calistir: (u, p) => u.kanal('system', p.ac) });
  komut('ses.kaynak', 'dinleme', 'Ses kaynağını seç', { tr: ['ses kaynak~/kaynag~ <kaynak> {YAP}?', ['cift (kanal~ | ses~ (kaynak~/kaynag~)?) {YAP}', { kaynak: 'both' }], ['(yalniz/yalnizca/sadece) mikrofon~ dinle!', { kaynak: 'mic' }], ['(yalniz/yalnizca/sadece) (sistem~ | bilgisayar~) ses~ dinle!', { kaynak: 'system' }]], en: ['(set/use/switch)? audio source to? <kaynak>', 'listen to? <kaynak>'], ortam: MASA, ornek: ['Ses kaynağını çift yap', 'Ses kaynağını sistem yap'], kontrol: ['audioSource'], calistir: (u, p) => u.sec('audioSource', p.kaynak) });
  komut('ses.yenile', 'dinleme', 'Sesi yenile', { tr: ['(ses~/mikrofon~) (baglanti~/akis~/aygit~)? (yenile!/onar!/duzelt! | yeniden baglan!)'], en: ['(refresh/repair/fix) (audio/sound/microphone)'], ornek: ['Sesi yenile'], kontrol: ['audioRefreshBtn', 'repairAudio'], calistir: (u) => u.tikla('audioRefreshBtn', { bilgiHata: true, mesaj: 'Ses yenileniyor.' }) });
  komut('ekran.tara', 'dinleme', 'Ekranı tara ve çöz', { tr: ['?(tam? ekran~) (tara!/tarat!/coz!/oku! | analiz (et!/ed!)) | ekran~ tarama~ (yap!/baslat!)? | ekran (goruntu~/alinti~) al!? | ekrandaki soru~ (coz!/cevapla!/oku!)'], en: ['?(scan/solve/read/analyze) screen | take (screenshot | screen shot)'], ortam: MASA, ornek: ['Ekranı tara', 'Ekran alıntısı al'], kontrol: ['studyoTam'], calistir: (u) => u.ekranTara() });
  komut('ekran.kirp', 'dinleme', 'Ekrandan alan kırp', { tr: ['(ekran~)? alan~ (kirp!/sec!) | ekran~ kirp! | kirpma arac~ ac!'], en: ['crop (screen/area)? | select area'], ortam: MASA, ornek: ['Ekrandan alan kırp'], kontrol: ['screenBtn', 'studyoKirp'], calistir: (u) => u.tikla('studyoKirp', { mesaj: 'Alanı fareyle seç.' }) });
  komut('cevap.ver', 'dinleme', 'Soruyu şimdi cevapla', { tr: ['(bunu/soru~)? cevapla! | soru~? cevap ver!'], en: ['answer (question/it)?'], ornek: ['Cevapla', 'Soruyu cevapla'], kontrol: ['askBtn'], calistir: (u) => u.cevapla() });
  komut('cevap.durdur', 'dinleme', 'Cevabı durdur', { tr: ['({CEVAP}/uretim~/yazma~/analiz~/okuma~) (durdur!/kes!/birak! | iptal (et!/ed!)?) | sesli okuma~ durdur!'], en: ['(stop/cancel) (answer/answering/generating/analysis/reading)'], ornek: ['Cevabı durdur'], kontrol: ['studyoDur', 'faturaDur'], calistir: (u) => u.durdur() });
  komut('cevap.yenile', 'dinleme', 'Son cevabı yeniden üret', { tr: ['{CEVAP} (yenile! | (yeniden/tekrar/bastan) (uret!/yaz!/hazirla!)) | (yeniden/tekrar/bastan) (uret!/cevapla!/yaz!) | (yeni/baska) cevap (uret!/yaz!/ver!)'], en: ['regenerate answer? | (refresh/redo) answer | new answer'], ornek: ['Cevabı yenile'], calistir: (u) => u.kart('Yeniden Üret', { mesaj: 'Cevap yeniden üretiliyor.' }) });
  komut('cevap.kisalt', 'dinleme', 'Daha kısa anlat', { tr: ['{CEVAP}? daha? kisa (anlat!/yaz!/soyle!/yap!/olsun | cevap ver!)? | {CEVAP}? {MIK} kisalt!'], en: ['shorten (answer/it)? | make it? shorter | shorter answer?'], ornek: ['Daha kısa anlat', 'Cevabı kısalt'], calistir: (u) => u.kart('Kısalt', { mesaj: 'Cevap kısaltılıyor.' }) });
  komut('cevap.detay', 'dinleme', 'Daha detaylı (teknik) anlat', { tr: ['{CEVAP}? daha? (detayli/ayrintili/uzun/teknik) (anlat!/yaz!/soyle!/yap!/olsun | cevap ver!) | {CEVAP}? {MIK} (detaylandir!/ayrintilandir!/uzat!) | (detay/ayrinti) ver!'], en: ['more detail/details/detailed/technical | (give/add) more details/detail'], ornek: ['Daha detaylı anlat'], calistir: (u) => u.kart('Teknik', { mesaj: 'Cevap ayrıntılandırılıyor.' }) });
  komut('cevap.ornek', 'dinleme', 'Örnekle (STAR / rakam) anlat', { tr: ['(ornek/rakam) (ver!/ekle!) | ornek~ (anlat!/acikla!) | {CEVAP} (ornek/rakam) ekle! | star (yapi~/yontem~) (anlat!/yaz!)'], en: ['(give/add) example/numbers | with example'], ornek: ['Örnek ver'], calistir: (u) => u.kart('+ STAR/Rakam', { mesaj: 'Örnekli cevap yazılıyor.' }) });
  komut('cevap.cevir', 'dinleme', 'Cevabı çevir (EN/TR)', { tr: ['{CEVAP} (turkceden/ingilizceden)? <hedef>? (cevir! | tercume (et!/ed!)) | {CEVAP} dil~ (cevir!/degistir!) | {CEVAP} <hedef> (yap!/yaz!/olsun)', '?(turkceden/ingilizceden)? <hedef> (cevir! | tercume (et!/ed!))'], en: ['translate answer? (to/into)? <hedef>?'], ornek: ['Cevabı İngilizceye çevir', 'Cevabı çevir'], calistir: (u, p) => u.cevir(p.hedef) });
  komut('cevap.geri', 'dinleme', 'Cevabı geri al', { tr: ['{CEVAP} (geri al! | eski hal~ (getir!/don!/dondur!)) | onceki cevap~/cevab~ (don!/getir!)'], en: ['undo answer? | (previous/restore) answer'], ornek: ['Cevabı geri al'], calistir: (u) => u.kart('Geri al', { yok: 'Geri alınacak değişiklik yok.', mesaj: 'Önceki cevaba dönüldü.' }) });
  komut('cevap.dondur', 'dinleme', 'Cevabı dondur / çöz', { tr: [['{CEVAP} (dondur!/sabitle!)', { ac: true }], ['{CEVAP} (coz! | serbest birak!) | (dondurma~/sabitleme~) kaldir!', { ac: false }]], en: [['(freeze/pin) (answer/card)', { ac: true }], ['(unfreeze/unpin) (answer/card)', { ac: false }]], ornek: ['Cevabı dondur', 'Dondurmayı kaldır'], calistir: (u, p) => u.dondur(p.ac) });
  komut('cevap.duzenle', 'dinleme', 'Cevabı düzenlemeye aç', { tr: ['{CEVAP} duzenle!'], en: ['edit answer'], ornek: ['Cevabı düzenle'], calistir: (u) => u.kart('Düzenle', { mesaj: 'Cevabı düzelt, Kaydet’e bas.' }) });
  komut('duzenleme', 'dinleme', 'Açık düzenlemeyi kaydet / iptal et', { tr: [['duzenleme~ {KAYDET}', { d: 'Kaydet' }], ['duzenleme~ (iptal (et!/ed!)? | kapat! | birak!) | duzenlemekten vazgec!', { d: 'İptal' }]], en: [['save edit', { d: 'Kaydet' }], ['cancel edit', { d: 'İptal' }]], ornek: ['Düzenlemeyi kaydet', 'Düzenlemeyi iptal et'], calistir: (u, p) => u.duzenleme(p.d) });
  komut('duzeltme.sil', 'dinleme', 'Son cevabın kayıtlı düzeltmesini sil (onay ister)', { tr: ['kayitli duzeltme~ sil!'], en: ['delete saved (edit/correction)'], ornek: ['Kayıtlı düzeltmeyi sil'], onay: () => 'Bu sorunun kayıtlı düzeltmesi kalıcı hafızadan silinecek.', calistir: (u) => u.kart('Kaydı Sil', { cift: true, gorunur: true, yok: 'Bu cevabın kayıtlı düzeltmesi yok.' }) });
  komut('takip.sor', 'dinleme', 'Önerilen takip sorusunu cevapla', { tr: ['<sira> takip soru~ (cevapla!/sor!/hazirla!)'], en: ['answer <sira> follow up question?'], ornek: ['Birinci takip sorusunu cevapla'], calistir: (u, p) => u.takip(p.sira) });
  komut('cevap.sil', 'dinleme', 'Son cevap kartını sil', { tr: ['son (cevap~/cevab~/kart~) (sil!/kaldir!)'], en: ['delete last (answer/card)'], ornek: ['Son kartı sil'], calistir: (u) => u.kart('×', { mesaj: 'Son kart silindi.' }) });
  komut('dil', 'dinleme', 'Konuşma dilini seç', { tr: [['turkceden ingilizce~ (gec!/don!/gecir!/al!)?', { dil: 'en' }], ['ingilizceden turkce~ (gec!/don!/gecir!/al!)?', { dil: 'tr' }], ['konusma? dil~ degistir!', { dil: 'degis' }], '(dil~ | konusma dil~) <dil> {YAP}? | <dil> (mod~/dil~)? (gec!/don!) | <dil> dinle!', ['konusma? dil~ (otomatik/oto) {YAP}? | (otomatik/oto) dil~ (gec!/don!)?', { dil: 'multi' }]], en: ['(set/switch/change)? language to? <dil> | switch to? <dil> | speak <dil>', ['auto language | language auto', { dil: 'multi' }], ['(change/toggle) language', { dil: 'degis' }]], ornek: ['İngilizceye geç', 'Dili Türkçe yap', 'TR EN moduna geç', 'Dili değiştir'], kontrol: ['lang'], calistir: (u, p) => u.dil(p.dil) });
  komut('mod', 'dinleme', 'Cevap modunu seç', { tr: ['(cevap? mod~) <mod> {YAP}? | <mod> (mod~) (gec!/don!/sec!)'], en: ['(set/switch)? (answer)? mode to? <mod> | <mod> mode'], ornek: ['Modu STAR yap', 'Teknik moda geç'], kontrol: ['mode'], calistir: (u, p) => u.sec('mode', p.mod, 'Mod') });
  anahtar('oto', 'dinleme', 'Otomatik cevabı aç / kapat', '(otomatik/oto) cevap~/cevab~/cevaplama~ | oto mod~', 'auto (answer/answers/mode)', { ornek: ['Otomatik cevabı aç', 'Otomatik cevabı kapat'], kontrol: ['autoBtn'] });
  komut('soru.uret', 'dinleme', 'Görüşmeciye sorulacak sorular', { tr: ['(sorularim~ | soracagim soru~ | (gorusmeci~/mulakatci~) (sorulacak)? soru~) ({GOSTER}/hazirla!/uret!/cikar!/oner!)? | soru (oner!/uret!/hazirla!) | sorulari guncelle!'], en: ['(suggest/show/prepare/update) questions'], ornek: ['Sorularımı hazırla'], kontrol: ['qGenBtn'], calistir: (u) => u.tikla('qGenBtn', { mesaj: 'Soruların hazırlanıyor.' }) });
  komut('ozet', 'dinleme', 'Görüşmeyi özetle', { tr: ['((gorusme~/mulakat~/sohbet~) ozetle! | (gorusme~/mulakat~)? ozet~ (cikar!/hazirla!/yaz!/goster!))'], en: ['summarize (interview/conversation)? | (interview)? summary'], ornek: ['Görüşmeyi özetle'], kontrol: ['summaryBtn'], calistir: (u) => u.tikla('summaryBtn', { mesaj: 'Özet hazırlanıyor.' }) });
  komut('tur2', 'dinleme', '2. tur raporu', { tr: ['(2/ikinci) tur (rapor~/hazirlik~/hazirlig~)? ({GOSTER}/hazirla!/cikar!)?'], en: ['second round report?'], ornek: ['İkinci tur raporunu hazırla'], kontrol: ['tur2Btn'], calistir: (u) => u.tikla('tur2Btn', { mesaj: '2. tur raporu hazırlanıyor.' }) });
  komut('sohbet.temizle', 'dinleme', 'Sohbeti temizle (onay ister)', { tr: ['(sohbet~/konusma~/ekran~/cevaplar~/hafiza~ | (sohbet/konusma/cevap) gecmis~) (temizle!/sifirla!/bosalt!/sil!)'], en: ['clear (chat/screen/history/conversation/answers)'], ornek: ['Sohbeti temizle'], kontrol: ['resetBtn'], onay: () => 'Bu şirketin cevap geçmişi silinecek.', calistir: (u) => u.sohbetTemizle() });

  /* ---------- Kamera, Göz Teması ve Gizlilik ---------- */
  anahtar('kamera', 'kamera', 'Kamera modunu aç / kapat', 'kamera~ (mod~/gorunum~)?', 'camera mode?', { ortam: MASA, ornek: ['Kamera modunu aç', 'Kamera modunu kapat'], kontrol: ['camBtn'], kalip: { tr: [['kamera mod~ (gec!/gir!) | kamera modu | kamera~ alti~ hizala!', { ac: true }], ['kamera mod~ cik!', { ac: false }]] } });
  anahtar('goz', 'kamera', 'Göz temasını aç / kapat', '(goz temas~ | goz mod~) (mod~/serit~/serid~)? | serit~/serid~', 'eye contact (mode/strip)?', { ornek: ['Göz temasını aç', 'Göz temasını kapat', 'Normal görünüme dön'], kontrol: ['gozBtn', 'gozNormalBtn'], kalip: { tr: [['goz temas~ (mod~)? (gec!/gir!) | goz temasi modu?', { ac: true }], ['normal gorunum~ (gec!/don!) | (goz temas~ mod~? | serit~/serid~) cik!', { ac: false }]] } });
  anahtar('gizli', 'kamera', 'Ekran paylaşımı korumasını aç / kapat (kapatırken onay ister)', '(gizli/gizlilik) mod~ | (ekran? paylasim~ | gizlilik)? koruma~', '(privacy/stealth) mode | screen share protection', { ortam: MASA, ornek: ['Gizli modu aç', 'Gizli modu kapat'], kontrol: ['protectBtn'], kalip: { tr: [['gizli mod~ gec! | gizli mod', { ac: true }], ['gizli mod~ cik!', { ac: false }]] }, onay: (p) => (p.ac ? '' : 'Pencere ekran paylaşımında görünür olacak.') });
  komut('pencere', 'kamera', 'Pencereyi gizle / göster', { tr: [['({PEN}) (gizle!/sakla!) | gizlen! | gizle!', { ac: false }], ['({PEN}) (goster!/ac! | geri? getir!) | gorun! | ortaya cik!', { ac: true }], ['?goster! | geri gel!', { ac: true }]], en: [['hide (window/app/yourself)?', { ac: false }], ['show (window/app/yourself) | come back', { ac: true }]], ortam: MASA, ornek: ['Pencereyi gizle', 'Pencereyi göster'], kisayol: 'Ctrl+Shift+H', calistir: (u, p) => u.pencere(p.ac ? 'goster' : 'gizle', undefined, p.ac ? 'Pencere gösterildi.' : 'Pencere gizlendi. "Hey Copilot, göster" de ya da Ctrl+Shift+H.') });
  anahtar('tiklama', 'kamera', 'Tıklama geçişini aç / kapat', '(tiklama~/fare) (gecis~/gecirgenlik~/gecirgenlig~) | hayalet mod~', 'click through mode?', { ortam: MASA, ornek: ['Tıklama geçişini aç', 'Tıklama geçişini kapat'], kisayol: 'Ctrl+Shift+T', kalip: { tr: [['tiklama~ gecir!', { ac: true }]] } });

  /* ---------- Hız ve Prompter ---------- */
  komut('hiz.sec', 'hiz', 'Hızı yavaş, normal ya da hızlı yap', { tr: ['(tepki/cevap/konusma)? hiz~ <hizden>? <hiz> {YAP}? | <hiz> hiz~ {YAP} | <hizden>? <hiz> mod~? {YAP} | <hizden> <hiz>'], en: ['(set/change)? speed to? <hiz> | (go/switch to) <hiz>'], ornek: ['Hızı yavaşa al', 'Normalden yavaşa al', 'Yavaştan hızlıya geçir'], kontrol: ['paceSelect'], calistir: (u, p) => u.sec('paceSelect', p.hiz) });
  komut('hiz.goreli', 'hiz', 'Biraz yavaşlat / hızlandır', { tr: [['hiz~? {MIK} (yavaslat!/yavasla!) | hiz~ {MIK} {AZALT} | {MIK} yavas (ol!/konus!/anlat!)?', { yon: -1 }], ['hiz~? {MIK} (hizlandir!/hizlan!) | hiz~ {MIK} {ARTIR} | {MIK} hizli (ol!/konus!/anlat!)?', { yon: 1 }]], en: [['slow down <miktar>? | slower | (decrease/reduce) speed', { yon: -1 }], ['speed up <miktar>? | faster | increase speed', { yon: 1 }]], ornek: ['Biraz yavaşlat', 'Biraz hızlandır'], kontrol: ['paceSelect'], calistir: (u, p) => u.hiz(p.yon) });
  anahtar('prompter', 'hiz', 'Prompter görünümünü aç / kapat', 'prompter~/teleprompter~/promter~/telepromter~/suflor~ (mod~/gorunum~)?', 'prompter/teleprompter', { ornek: ['Prompterı aç', 'Prompterı kapat'], kontrol: ['tpBtn'] });
  const YUKARI = { yon: -1 }; const ASAGI = { yon: 1 };
  komut('kaydir', 'hiz', 'Aşağı / yukarı kaydır', { tr: [['({CEVAP}/prompter~/metin~/metn~/yazi~/panel~/liste~) {MIK} (asagi/asagiya) dogru? (kaydir!/in!/al!/cek!)', ASAGI], ['({CEVAP}/prompter~/metin~/metn~/yazi~/panel~/liste~) {MIK} (yukari/yukariya) dogru? (kaydir!/cik!/al!/cek!)', YUKARI], ['?{MIK} (asagi/asagiya) dogru? (kaydir!/in!/al!/cek!)?', ASAGI], ['?{MIK} (yukari/yukariya) dogru? (kaydir!/cik!/al!/cek!)?', YUKARI]], en: [['?scroll down | page down', ASAGI], ['?scroll up | page up', YUKARI], ['scroll (answer/prompter) down', ASAGI], ['scroll (answer/prompter) up', YUKARI]], ornek: ['Cevabı aşağı kaydır', 'Cevabı yukarı kaydır'], kisayol: 'Ctrl+Shift+↑/↓', calistir: (u, p) => u.kaydir(p.yon) });
  komut('kaydir.uc', 'hiz', 'Başa sar / sona git', { tr: [['({CEVAP}/prompter~/metin~/metn~)? basa (sar!/don!/al!/git!/gid!) | ({CEVAP}/prompter~/metin~/metn~) (basina/basa) (don!/git!/gid!/cik!)', { yon: -1 }], ['({CEVAP}/prompter~/metin~/metn~)? sona (git!/gid!/in!/sar!) | ({CEVAP}/prompter~/metin~/metn~) (sonuna/sona) (git!/gid!/in!)', { yon: 1 }], ['?en (basa/uste) (git!/gid!/cik!/don!)?', { yon: -1 }], ['?en (alta/sona) (git!/gid!/in!)?', { yon: 1 }]], en: [['rewind | (go/back)? to (top/start)', { yon: -1 }], ['go to (bottom/end)', { yon: 1 }]], ornek: ['Başa sar', 'Sona git'], calistir: (u, p) => u.uc(p.yon) });

  /* ---------- Görünüm ve Pencere ---------- */
  komut('opaklik.ayarla', 'gorunum', 'Opaklığı yüzdeyle ayarla', { tr: ['({OPAK}) <yuzde> (yap!/ayarla!/getir!/al!/olsun)? | ({OPAK}) <yuzdeye> (cikar!/cek!/{ARTIR}/{AZALT}) | <yuzde> ({OPAK})', ['({SAYDAM}) <yuzde> (yap!/ayarla!/getir!/al!/olsun)? | ({SAYDAM}) <yuzdeye> (cikar!/cek!/{ARTIR}/{AZALT})', { ters: true }], ['({OPAK}) (tam/tamamen/full) (yap!/ac!/olsun)?', { yuzde: 100 }], ['({OPAK}) yariya (indir!/dusur!/cek!/al!)', { yuzde: 50 }]], en: ['(set)? opacity to? <yuzde>', ['(set)? transparency to? <yuzde>', { ters: true }]], ortam: MASA, ornek: ['Opaklığı yüzde 70 yap'], kontrol: ['opacitySlider'], param: (p) => ({ yuzde: p.ters ? 100 - p.yuzde : p.yuzde }), calistir: (u, p) => u.opaklik(p.yuzde) });
  komut('opaklik.goreli', 'gorunum', 'Opaklığı artır / azalt', { tr: [['({OPAK}) (<kadar> | {MIK}) {ARTIR} | ({SAYDAM}) (<kadar> | {MIK}) {AZALT} | {MIK} opak (yap!/olsun) | <miktar>? daha opak', { yon: 1 }], ['({OPAK}) (<kadar> | {MIK}) {AZALT} | ({SAYDAM}) (<kadar> | {MIK}) {ARTIR} | ({PEN}) {MIK} (saydamlastir!/seffaflastir!) | {MIK} (saydam/seffaf) (yap!/olsun) | <miktar>? daha (saydam/seffaf)', { yon: -1 }]], en: [['increase opacity (by? <kadar>)? | (decrease/reduce) transparency', { yon: 1 }], ['(decrease/reduce/lower) opacity (by? <kadar>)? | increase transparency', { yon: -1 }]], ortam: MASA, ornek: ['Opaklığı artır', 'Opaklığı biraz azalt', 'Opaklığı yüzde 20 azalt'], kontrol: ['opacitySlider'], calistir: (u, p) => u.opaklik(null, p.yon * (p.kadar || { az: 5, cok: 20 }[p.miktar] || 10)) });
  komut('yazi.goreli', 'gorunum', 'Yazıyı büyüt / küçült', { tr: [['?({YAZI}) (<kadar> (piksel/px/punto/kademe)? | {MIK}) {ARTIR}', { yon: 1 }], ['?({YAZI}) (<kadar> (piksel/px/punto/kademe)? | {MIK}) {AZALT}', { yon: -1 }]], en: [['(bigger/larger) ({FONT}) | (increase/enlarge) ({FONT}) | make text (bigger/larger)', { yon: 1 }], ['smaller ({FONT}) | (decrease/reduce) ({FONT}) | make text smaller', { yon: -1 }]], ornek: ['Yazıyı büyüt', 'Yazıyı küçült'], kontrol: ['fontSizeSelect'], calistir: (u, p) => u.yazi(null, p.yon * (p.kadar || 1)) });
  komut('yazi.ayarla', 'gorunum', 'Yazı boyutunu ayarla ya da sıfırla', { tr: [['({YAZI}) (sifirla! | (normal~/varsayilan~) {YAP}?)', { sayi: 13 }], '({YAZI}) <sayi> (piksel/px/punto)? (yap!/ayarla!/getir!/al!/olsun)? | ({YAZI}) <yuzdeye> (piksel/px/punto)? (cikar!/cek!/{ARTIR}/{AZALT})'], en: [['reset ({FONT})', { sayi: 13 }], '(set)? ({FONT}) to? <sayi>'], ornek: ['Yazı boyutunu sıfırla', 'Yazı boyutunu 15 yap'], kontrol: ['fontSizeSelect'], param: (p) => ({ sayi: p.sayi === undefined ? p.yuzde : p.sayi }), calistir: (u, p) => u.yazi(p.sayi) });

  /* ---------- Paneller ve muhasebe araçları ---------- */
  komut('panel.canli', 'panel', 'Canlı mülakat ekranına dön', { tr: ['(canli mulakat~ | (mulakat/ana) ekran~) (ekran~/panel~)? {GOSTER} | (butun/tum/acik)? paneller~ {GIZLE}'], en: ['(go/back)? to? (live interview | main screen) | close (all)? panels'], ornek: ['Canlı mülakata dön', 'Panelleri kapat'], calistir: (u) => u.panel('canli', true) });
  panel('studyo', 'Stüdyo', '(ekran/finans)? studyo~ panel~?', '(finance)? studio', ['Stüdyoyu aç', 'Stüdyoyu kapat'], ['studyoBtn', 'studyoKapat']);
  panel('beyan', 'Beyanname', '(beyan~/beyanname~) (panel~/ekran~/bolum~/motor~)?', 'tax returns? panel? | declarations', ['Beyannameyi aç', 'Beyannameyi kapat'], ['beyanBtn', 'beyanKapat']);
  panel('prova', 'Prova', 'mulakat? (prova/provayi/provaya/provasi/provasini/provasina/provadan) (mod~/panel~/ekran~)?', 'practice mode?', ['Provayı aç', 'Provayı kapat'], ['provaBtn'], { tr: [['prova~ (baslat!/basla! | yap!)', { ac: true }]] });
  panel('notlar', 'Notlar', 'notlar~ | not panel~ | hizli not~ | kopya kart~', 'notes', ['Notları aç', 'Notları kapat'], ['notesBtn']);
  panel('ayarlar', 'Ayarlar', 'ayar~ (panel~/ekran~/sayfa~)?', 'settings', ['Ayarları aç', 'Ayarları kapat'], ['settingsBtn']);
  panel('gecikme', 'Gecikme paneli', 'gecikme~ (panel~/pano~/ekran~)?', 'latency panel?', ['Gecikme panelini aç', 'Gecikme panelini kapat'], ['latCloseBtn']);
  komut('bolum', 'panel', 'KDV-2, kapanış, VUK–TFRS ve diğer açılır bölümler', { tr: [['<bolum> {GOSTER} | <bolum>', { ac: true }], ['<bolum> {GIZLE}', { ac: false }]], en: [['{ON} <bolum>', { ac: true }], ['{OFF} <bolum>', { ac: false }]], ornek: ['KDV-2 mutabakatını aç', 'Dönem sonu kapanışı aç', 'VUK TFRS farkını aç', 'Finans şablonlarını aç', 'Beyanname kataloğunu aç', 'Telaffuz kartını aç'], kontrol: ['beyanKatalog', 'telaffuzKarti', 'kaliplar', 'kimlikKutu'], calistir: (u, p) => u.bolum(p.bolum, p.ac) });
  komut('dosya', 'panel', 'Dosya seçiciyi aç: XML, fatura görseli, mizan/muavin, denetim, yedek', { tr: ['?<dosya> {YUKLE}', ['?(excel~/csv~) dosya~? denetle!', { dosya: 'denetim' }]], en: ['?(upload/load/import/choose) <dosya>', ['restore backup', { dosya: 'yedek' }]], ornek: ['XML yükle', 'Fatura görseli yükle', 'Mizan yükle', 'Muavin yükle', 'Excel dosyasını denetle', 'Yedekten geri yükle'], kontrol: ['xmlBtn', 'xmlDosya', 'studyoGorselBtn', 'studyoGorsel', 'beyanDosyaBtn', 'beyanDosya', 'studyoDosyaBtn', 'studyoDosya', 'yedekImportBtn', 'yedekFile'], calistir: (u, p) => u.dosya(p.dosya) });
  komut('fatura.isle', 'panel', 'Faturayı işle (görsel yüklüyse onu, değilse ekranı okur)', { tr: ['(ekrandaki/gorseldeki/yuklenen)? (fatura~/belge~) (isle!/oku!/muhasebelestir!) | (ekrandaki/gorseldeki/yuklenen)? fatura~ {KAYDET} | (ekrandaki/gorseldeki/yuklenen) belge~ {KAYDET}'], en: ['(process/read) invoice'], ornek: ['Faturayı işle'], kontrol: ['faturaBtn'], calistir: (u) => u.fatura() });
  komut('fis.hesapla', 'panel', 'Fişi yeniden hesapla', { tr: ['(fatura~? fis~ | fatura~) (yeniden/tekrar)? hesapla! | (duzelt! ve?)? (yeniden/tekrar) hesapla!'], en: ['recalculate (entry)?'], ornek: ['Fişi hesapla'], calistir: (u) => u.fisHesapla() });
  komut('kur.onay', 'panel', 'Vergi kurunu onayla', { tr: ['(vergi)? kur~ (onayla!/dogrula!/dogru | kabul (et!/ed!)) | vergi kur~ onay~ (ver!)? | vergi? (kurla/kuruyla) hesapla!'], en: ['(confirm/accept) (tax)? (exchange)? rate'], ornek: ['Vergi kurunu onayla'], calistir: (u) => u.arac(/doğru, bununla hesapla$/, { yok: 'Onay bekleyen vergi kuru yok.', mesaj: 'Vergi kuru onaylandı, fiş hesaplandı.' }) });
  komut('xml.belge', 'panel', 'Listedeki XML belgesini aç / çıkar', { tr: [['(listedeki <sira> | <sira> (xml~/listedeki)) (belge~/fatura~)? ac!', { d: 'ac' }], ['(listedeki <sira> | <sira> (xml~/listedeki)) (belge~/fatura~)? (cikar!/kaldir!/sil!) | (belge~/fatura~) listeden (cikar!/kaldir!/sil!)', { d: 'cikar' }], ['(onceki/mukerrer) (belge~/fatura~) ac! | oncekini ac!', { d: 'onceki' }]], en: [['open <sira> xml (document/invoice)?', { d: 'ac' }], ['remove <sira> xml (document/invoice)?', { d: 'cikar' }]], ornek: ['Listedeki birinci belgeyi aç', 'İkinci XML belgesini çıkar', 'Önceki belgeyi aç'], calistir: (u, p) => u.belge(p.d, p.sira) });
  komut('gorsel.kaldir', 'panel', 'Yüklenen görseli kaldır', { tr: ['yuklenen? (gorsel~/resim~/resm~/fotograf~) (kaldir!/sil!/cikar!)'], en: ['remove (image/photo)'], ornek: ['Görseli kaldır'], calistir: (u) => u.arac(/^Görseli kaldır$/, { panel: 'studyo', yok: 'Yüklü görsel yok.', mesaj: 'Görsel kaldırıldı.' }) });
  komut('python', 'panel', 'Hesabı Python ile doğrula', { tr: ['(hesap~/hesab~/sonuc~/bunu)? (python~/payton~/paytin~) ile? (dogrula! | kontrol (et!/ed!))'], en: ['(verify/check) with python'], ornek: ['Python ile doğrula'], calistir: (u) => u.arac(/^Python ile doğrula$/, { panel: 'studyo', yok: 'Doğrulanacak hesap yok. Önce bir şablonu hesapla.', mesaj: 'Python ile doğrulanıyor.' }) });
  komut('fis.doldur', 'panel', 'Fişi ekranda göster / doldur', { tr: ['(fis~/yevmiye~/kayit~/kayd~) (ekran~/excel~/program~) (goster!/doldur!/yaz!/gir!) | fis~ doldur!'], en: ['fill (entry)? (on)? screen'], ortam: MASA, ornek: ['Fişi ekranda göster'], calistir: (u) => u.arac(/^Ekranda Göster/, { yok: 'Ekrana yazılacak hazır fiş yok.', mesaj: 'Fişin yazılacağı yer aranıyor.' }) });
  komut('fatura.yon', 'panel', 'Fatura yönünü seç', { tr: ['(fatura/xml)? yon~ <yon> {YAP}?'], en: ['(set)? invoice direction to? <yon>'], ornek: ['Fatura yönünü alış yap'], kontrol: ['xmlYon'], calistir: (u, p) => u.sec('xmlYon', p.yon, 'Yön') });
  komut('beyan.donem', 'panel', 'Beyanname dönemini seç', { tr: ['beyanname~? donem~ (<ay> <yil>? | <yil>) {YAP}? | <ay> <yil>? (donem~/ay~) {YAP} | <ay> <yil> {YAP}? | yil~ <yil> {YAP}? | <yil> (yil~/donem~) {YAP}'], en: ['(set)? period to? (<ay> <yil>? | <yil>)'], ornek: ['Dönemi 2027 yap', 'Dönemi Aralık 2026 yap'], kontrol: ['beyanAy', 'beyanYil'], calistir: (u, p) => u.donem(p.ay, p.yil) });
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
  komut('beyan.temizle', 'panel', 'Beyanname formunu temizle', { tr: ['(beyan~/beyanname~)? form~ (temizle!/bosalt!/sifirla!) | (beyan~/beyanname~) (temizle!/bosalt!/sifirla!)'], en: ['clear (form/return)'], ornek: ['Formu temizle'], kontrol: ['beyanTemizle'], calistir: (u) => u.tikla('beyanTemizle', { mesaj: 'Beyanname formu temizlendi.' }) });
  komut('xml.temizle', 'panel', 'Mükerrer / XML listesini temizle', { tr: ['((mukerrer/xml/fatura/belge) (belge)? liste~ | mukerrer~) (temizle!/bosalt!/sifirla!)'], en: ['clear (duplicate/xml/invoice) list'], ornek: ['Mükerrer listesini temizle'], calistir: (u) => u.arac(/^Listeyi Temizle$/, { panel: 'studyo', yok: 'Temizlenecek belge listesi yok.', mesaj: 'Belge listesi temizlendi.' }) });
  komut('studyo.coz', 'panel', 'Stüdyo: çöz, hesapla, kayıt oluştur', { tr: [['studyo~? (gorsel~/vaka~) coz! | studyoda coz!', { d: 'studyoCoz' }], ['sablon~ hesapla!', { d: 'studyoHesapla' }], ['(sektorel yevmiye~ | senaryo~ kayit~/kayd~) (olustur!/uret!/hesapla!)', { d: 'studyoYevUret' }]], en: [['solve (image/case)', { d: 'studyoCoz' }], ['calculate template', { d: 'studyoHesapla' }], ['create sector journal', { d: 'studyoYevUret' }]], ornek: ['Görseli çöz', 'Şablonu hesapla', 'Sektörel yevmiyeyi oluştur'], kontrol: ['studyoCoz', 'studyoHesapla', 'studyoYevUret'], calistir: (u, p) => u.studyo(p.d) });

  /* ---------- Prova, Pano ve Dışa Aktarma ---------- */
  komut('prova.ekle', 'prova', 'Son kaydı provaya ekle', { tr: ['(bunu/fis~/kayit~/kayd~/vaka~/fatura~/kart~/bulgu~)? prova~ (ekle!/at!/gonder!) | provada ac!'], en: ['add (it/this)? to practice'], ornek: ['Provaya ekle'], calistir: (u) => u.arac(/^(?:Provaya Ekle|Provada Aç)$/, { yok: 'Provaya eklenecek fiş ya da bulgu yok.', mesaj: 'Vaka Prova panelinde açıldı.' }) });
  komut('prova.sonraki', 'prova', 'Yeni / sonraki soru', { tr: ['(sonraki/yeni/siradaki/baska) (prova)? soru~ (gec!/sor!/getir!/goster!)?', '?soru~ (gec!/atla!)'], en: ['(next/new/another) question'], ornek: ['Sonraki soru'], kontrol: ['provaNextBtn'], calistir: (u) => u.prova('provaNextBtn', { mesaj: 'Yeni soru.' }) });
  komut('prova.oku', 'prova', 'Prova sorusunu sesli oku', { tr: ['(prova)? soru~ (sesli)? oku!'], en: ['read (question) (aloud)?'], ornek: ['Soruyu sesli oku'], kontrol: ['provaSpeakBtn'], calistir: (u) => u.prova('provaSpeakBtn', { mesaj: 'Soru okunuyor.' }) });
  komut('prova.puanla', 'prova', 'Prova cevabını puanla', { tr: ['({CEVAP}/cevabim~)? puanla! | puan ver!'], en: ['score (answer)?'], ornek: ['Cevabımı puanla'], kontrol: ['provaScoreBtn'], calistir: (u) => u.prova('provaScoreBtn', { bilgiHata: true, mesaj: 'Cevap puanlandı.' }) });
  komut('prova.referans', 'prova', 'Referansı göster / gizle (cevap, yevmiye, takip soruları)', { tr: [['(referans~ | (ornek/referans/dogru)? (cevap~/cevab~) | yevmiye~ (kayit~/kayd~)? | takip soru~) (goster!/ac!)', { ac: true }], ['(referans~ | (ornek/referans/dogru)? (cevap~/cevab~) | yevmiye~ (kayit~/kayd~)? | takip soru~) (gizle!/kapat!)', { ac: false }]], en: [['show (reference/answer/journal | follow up questions)', { ac: true }], ['hide (reference/answer/journal | follow up questions)', { ac: false }]], ornek: ['Cevabı göster', 'Cevabı gizle', 'Yevmiyeyi göster', 'Takip sorularını göster'], kontrol: ['provaRefBtn'], calistir: (u, p) => u.referans(p.ac) });
  komut('prova.plan', 'prova', 'İlan planını aç / kapat, gün sayısını seç', { tr: [['(ilan/calisma) plan~ {GOSTER}', { ac: true }], ['(ilan/calisma) plan~ {GIZLE}', { ac: false }], ['(ilan/calisma)? plan~ <sayi> gun~ {YAP}?', { ac: true }], ['ilan~ (gore)? plan~? (cikar!/hazirla!)', { ac: true }]], en: [['(show/open) (study)? plan', { ac: true }], ['(hide/close) (study)? plan', { ac: false }]], ornek: ['İlan planını aç', 'Planı 5 gün yap', 'İlana göre plan çıkar'], kontrol: ['provaPlanBtn', 'planDays', 'planFromJdBtn'], calistir: (u, p) => u.plan(p.ac, p.sayi) });
  komut('prova.madde', 'prova', 'Plandaki konuyu sor ya da hazır işaretle', { tr: [['((planda/plandaki) <sira> | <sira> plan) (konu~/madde~) (sor!/calis! | prova (et!/ed!))', { d: 'sor' }], ['((planda/plandaki) <sira> | <sira> plan) (konu~/madde~) (hazir (isaretle!/yap!)? | hazirim)', { d: 'hazir' }]], en: [['practice <sira> plan (topic/item)', { d: 'sor' }], ['mark <sira> plan (topic/item) ready', { d: 'hazir' }]], ornek: ['Plandaki birinci konuyu sor', 'Plandaki ikinci konuyu hazır işaretle'], calistir: (u, p) => u.planMadde(p.d, p.sira) });
  komut('vaka', 'prova', 'Vakayı zenginleştir, dilini değiştir ya da sil', { tr: [['vaka~? modelle? zenginlestir!', { d: 'zengin' }], ['(vaka~) ingilizce sor! | soru~ ingilizce sor!', { d: 'en' }], ['(vaka~) turkce sor! | soru~ turkce sor!', { d: 'tr' }], ['vaka~ sil!', { d: 'sil' }]], en: [['enrich case?', { d: 'zengin' }], ['ask case? in english', { d: 'en' }], ['ask case? in turkish', { d: 'tr' }], ['delete case', { d: 'sil' }]], ornek: ['Modelle zenginleştir', 'Vakayı İngilizce sor', 'Vakayı sil'], calistir: (u, p) => u.vaka(p.d) });
  komut('indir', 'prova', 'Excel, CSV, PDF ya da grafik indir', { tr: [['(donem sonu)? kapanis (fis~/excel~) (excel~ olarak?)? {INDIRT}', { d: 'xlsx', b: 'kapanis' }], ['(vuk (ve/ile)? tfrs~? | ertelenmis vergi) fark~? (tablo~/excel~)? (excel~ olarak?)? {INDIRT}', { d: 'xlsx', b: 'vuk' }], ['(kdv~ (2/iki) | kdv2) mutabakat~ (tablo~/excel~)? (excel~ olarak?)? {INDIRT}', { d: 'xlsx', b: 'kdv2' }], ['?(hepsi~/tumu~/butun/tum) excel~ olarak? {INDIR} | toplu excel~ {INDIR}', { d: 'toplu' }], ['?(fis~/yevmiye~/tablo~/kayit~/kayd~/beyanname~)? (excel~/xlsx) (olarak/dosya~)? {INDIR} | fis~ indir! | calisma (kagit~/kagid~) {INDIR}', { d: 'xlsx' }], ['?csv (olarak/dosya~)? {INDIR}', { d: 'csv' }], ['?(pdf~ (rapor~)? | (ozet)? rapor~ (pdf~)?) (olarak)? {INDIR}', { d: 'pdf' }], ['?(grafik~/grafig~) {INDIR}', { d: 'png' }]], en: [['?(download/export) all excel', { d: 'toplu' }], ['?(download/export) (excel/xlsx)', { d: 'xlsx' }], ['?(download/export) csv', { d: 'csv' }], ['?(download/export) (pdf/report)', { d: 'pdf' }], ['?(download/export) chart', { d: 'png' }]], ornek: ['Excel indir', 'Kapanış fişlerini indir', 'CSV indir', 'PDF indir', 'Grafiği indir'], kontrol: ['beyanXlsx', 'beyanPdf'], calistir: (u, p) => u.indir(p.d, p.b || '') });
  komut('kopyala.cevap', 'prova', 'Son cevabı kopyala', { tr: ['{CEVAP} (pano~)? kopyala!'], en: ['copy (last)? answer'], ornek: ['Son cevabı kopyala'], calistir: (u) => u.kart('Kopyala', { mesaj: 'Son cevap kopyalandı.' }) });
  komut('kopyala.fis', 'prova', 'Yevmiye fişini kopyala', { tr: ['son? yevmiye? (fis~/kayit~/kayd~) (pano~)? kopyala! | son? yevmiye~ (pano~)? kopyala!'], en: ['copy (journal/entry | journal entry)'], ornek: ['Yevmiye fişini kopyala'], calistir: (u) => u.fisKopyala() });
  komut('rapor', 'prova', 'Rapor: teşekkür e-postası, mesajı kopyala, TXT indir', { tr: [['tesekkur (e posta~ | eposta~/mail~/mektup~/mektub~) (hazirla!/yaz!/olustur!/uret!)?', { d: 'Teşekkür E-postası' }], ['(tesekkur? mesaj~) kopyala!', { d: 'Mesajı Kopyala' }], ['(tur? rapor~) txt (olarak)? (indir!/{KAYDET}) | txt (olarak)? (indir!/{KAYDET})', { d: 'TXT İndir' }]], en: [['(write/draft)? thank you? (email/mail/note)', { d: 'Teşekkür E-postası' }], ['copy (message | thank message)', { d: 'Mesajı Kopyala' }], ['download (txt/text) report?', { d: 'TXT İndir' }]], ornek: ['Teşekkür e-postası hazırla', 'Mesajı kopyala', 'Raporu TXT indir'], calistir: (u, p) => u.kart(p.d, { mesaj: 'Tamam.', yok: p.d === 'Teşekkür E-postası' ? 'Önce "görüşmeyi özetle" de; düğme özet kartındadır.' : 'Önce "ikinci tur raporunu hazırla" de.' }) });
  komut('gorusme.kaydet', 'prova', 'Görüşmeyi .txt olarak kaydet', { tr: ['(gorusme~ | mulakat~ (kayit~/kayd~)? | sohbet~) ({KAYDET}/indir!/{INDIR})'], en: ['(save/export/download) (interview/conversation)'], ornek: ['Görüşmeyi kaydet'], kontrol: ['exportBtn'], calistir: (u) => u.tikla('exportBtn', { mesaj: 'Görüşme kaydediliyor.' }) });

  /* ---------- Şirket, Model ve Sistem ---------- */
  komut('sirket.genel', 'sistem', 'Şirket seçimini kaldır', { tr: ['({SIRKET}) secim~ kaldir! | genel (profil~/mod~) {GOSTER}'], en: ['clear company selection | general profile'], ornek: ['Şirket seçimini kaldır'], kontrol: ['profileSelect'], calistir: (u) => u.sirketGenel() });
  komut('model.guncel', 'sistem', 'Güncel modele geç / önceki modele dön / önerilen modeli yaz', { tr: [['(guncel | daha yeni) model~ (gec!/don!/{YAP})', { d: 'guncel' }], ['(onceki/eski) model~ (don!/gec!/al!)', { d: 'onceki' }], ['onerilen model~ (yaz!/kullan!/sec!)', { d: 'oneri' }]], en: [['switch to (latest/newest) model', { d: 'guncel' }], ['go back to previous model', { d: 'onceki' }]], ornek: ['Güncel modele geç', 'Önceki modele dön'], calistir: (u, p) => u.arac({ guncel: /^Güncel Modele Geç$/, onceki: /^Önceki modele dön/, oneri: /: \S+ yaz$/ }[p.d], { panel: 'ayarlar', yok: { guncel: 'Daha yeni kararlı bir model görünmüyor.', onceki: 'Geri dönülecek önceki model yok.', oneri: 'Yazılacak model önerisi yok. Önce "API testini başlat" de.' }[p.d], mesaj: p.d === 'guncel' ? 'Model doğrulanıyor.' : 'Model değiştirildi.' }) });
  komut('model', 'sistem', 'Gemini modelini değiştir', { tr: ['(model~ | yapay zeka~) <model> {YAP}? | <model> (model~)? (gec!/don!/kullan!/sec!)', 'model~ (degistir!/sec!)'], en: ['(set/switch/change)? model to? <model> | use <model>', 'change model'], ornek: ['Modeli Neon yap', 'Helium modeline geç'], kontrol: ['gmModelPreset'], calistir: (u, p) => u.model(p.model) });
  komut('ayar', 'sistem', 'Ön cevap, takip tahmini, yankı koruması, sektör bağlamı, kırpınca çöz, uyandırma', { tr: [['<ayar> {AC}', { ac: true }], ['<ayar> {KAPAT}', { ac: false }]], en: [['{ON} <ayar> | <ayar> on', { ac: true }], ['{OFF} <ayar> | <ayar> off', { ac: false }]], ornek: ['Ön cevabı aç', 'Takip sorusu tahminini kapat', 'Yankı korumasını aç', 'Sesli uyandırmayı kapat'], kontrol: ['specChk', 'takipChk', 'echoChk', 'studyoOto', 'uyandirmaChk', 'sesliKomutChk'], calistir: (u, p) => u.ayar(p.ayar, p.ac) });
  komut('uyandirma.hassasiyet', 'sistem', 'Uyandırma hassasiyeti', { tr: ['uyandirma? hassasiyet~ <has> {YAP}?', ['uyandirma? hassasiyet~ {MIK} {ARTIR}', { yon: 1 }], ['uyandirma? hassasiyet~ {MIK} {AZALT}', { yon: -1 }]], en: ['(set)? (wake)? sensitivity to? <has>'], ortam: MASA, ornek: ['Uyandırma hassasiyetini yüksek yap'], kontrol: ['uyandirmaHas'], calistir: (u, p) => u.hassasiyet(p.has, p.yon) });
  komut('ayar.kaydet', 'sistem', 'Ayarları kaydet ve kapat', { tr: ['ayar~ {KAYDET} (ve? kapat!)?'], en: ['save settings'], ornek: ['Ayarları kaydet'], kontrol: ['saveSettings'], calistir: (u) => u.ayarKaydet() });
  komut('duzeltmeler', 'sistem', 'Kayıtlı düzeltmeleri göster / gizle', { tr: [['kayitli (duzeltme~/cevaplar~) {GOSTER}', { ac: true }], ['kayitli (duzeltme~/cevaplar~) {GIZLE}', { ac: false }]], en: [['show saved (edits/corrections)', { ac: true }], ['hide saved (edits/corrections)', { ac: false }]], ornek: ['Kayıtlı düzeltmeleri göster'], kontrol: ['editsToggleBtn'], calistir: (u, p) => u.duzeltmeler(p.ac) });
  const islem = (id, ad, tr, en, ornek, dugme, mesaj, x = {}) => komut(id, 'sistem', ad, { tr: [tr], en: [en], ornek: [ornek], kontrol: [dugme], ...x, calistir: (u) => u.ayarDugmesi(dugme, { mesaj, ...(x.s || {}) }) });
  islem('api.test', 'API ve sistem testi', '(api/sistem/baglanti) test~ (yap!/baslat!/calistir!)? | baglanti~ test (et!/ed!)', '(run)? (api/system) test | test (api/connection)', 'API testini başlat', 'testApiBtn', 'API testi başladı; sonuç Ayarlar’da.');
  islem('mevzuat', 'Mevzuatı kontrol et', 'mevzuat~ (kontrol (et!/ed!) | denetle! | guncellik~ kontrol (et!/ed!))', 'check regulations', 'Mevzuatı kontrol et', 'mevzuatCheckBtn', 'Mevzuat kontrolü başladı.');
  islem('yedek.al', 'Yedek al', '(yedek/yedeg~) (al!/{INDIR}) | yedekle!', '(create/export/take) backup', 'Yedek al', 'yedekExportBtn', 'Yedek hazırlanıyor.');
  islem('star.taslak', 'CV’den STAR taslağı', '(star~) taslak~/taslag~ (olustur!/hazirla!/yaz!/cikar!)', '(create)? star draft', 'STAR taslağı oluştur', 'starDraftBtn', 'STAR taslağı hazırlanıyor.');
  islem('ilan.cek', 'İş ilanını siteden çek', '(is)? ilan~ (cek!/getir!)', 'fetch job (post/ad)?', 'İlanı çek', 'fetchJdBtn', 'İlan çekiliyor.');
  islem('sirket.bilgi', 'Şirket bilgisini siteden çek', '({SIRKET}) bilgi~ (cek!/getir!)', 'fetch company info', 'Şirket bilgilerini çek', 'fetchCompanyBtn', 'Şirket bilgisi çekiliyor.');
  komut('sektor.profil', 'sistem', 'Sektör profilini yenile', { tr: ['sektor? profil~ yenile!'], en: ['refresh sector? profile'], ornek: ['Sektör profilini yenile'], calistir: (u) => u.sektorProfili() });
  islem('guncelle', 'İndirilen güncellemeyi kur', 'guncelleme~ (kur!/yukle!) | (yeni surum~) (kur!/yukle!)', 'install update', 'Güncellemeyi kur', 'updateInstallBtn', 'Güncelleme kuruluyor.', { ortam: MASA, s: { gorunur: true, yok: 'İndirilmiş güncelleme yok.' } });
  islem('gecikme.sifirla', 'Gecikme ölçümlerini sıfırla', 'gecikme~ (olcum~)? sifirla!', 'reset latency', 'Gecikme ölçümlerini sıfırla', 'latResetBtn', '', { s: { panelsiz: true } });
  islem('not.eski', 'Önceki notları getir', 'onceki notlar~ (getir!/yukle!/ac!)', 'restore previous notes', 'Önceki notları getir', 'notGetirBtn', 'Önceki notlar yüklendi.', { s: { panelsiz: true, gorunur: true, yok: 'Önceki oturumdan not yok.' } });
  komut('rehber', 'sistem', 'Ekran Rehberi’ni aç, profilini seç', { tr: ['ekran? rehber~ {AC}', 'ekran? rehber~ profil~ <rprofil> {YAP}?'], en: ['open screen guide', 'guide profile <rprofil>'], ortam: MASA, ornek: ['Ekran rehberini aç', 'Rehber profilini Excel yap'], kontrol: ['rehberAcBtn', 'rehberProfil'], calistir: (u, p) => (p.rprofil === undefined ? u.tikla('rehberAcBtn', { mesaj: 'Ekran Rehberi açıldı.' }) : u.sec('rehberProfil', p.rprofil, 'Rehber profili')) });
  komut('kurtarma', 'sistem', 'Kurtarma cümlesini kapat', { tr: ['kurtarma (cumle~/cubuk~/cubug~) {GIZLE}'], en: ['dismiss rescue line'], ornek: ['Kurtarma cümlesini kapat'], kontrol: ['kurtarma'], calistir: (u) => u.kurtarma() });
  komut('yardim', 'sistem', 'Sesli komut listesini aç / kapat', { tr: [['sesli? komut~ (liste~)? {GOSTER} | sesli komutlar | sesli? komut listesi | (yardim~) (et!/ed!/{GOSTER})? | (ne/neler) (yapabilirsin/yapabiliyorsun/diyebilirim/soyleyebilirim) | hangi komutlar var?', { ac: true }], ['sesli? komut~ (liste~)? {GIZLE} | yardim~ {GIZLE}', { ac: false }]], en: [['help | (show/list) (voice)? commands | what i? (say/do)', { ac: true }], ['(hide/close) (commands/help)', { ac: false }]], ornek: ['Komutları göster', 'Yardım'], kontrol: ['komutlarBtn', 'komutKapat'], calistir: (u, p) => u.panel('komut', p.ac) });
  komut('uygulama.yenile', 'sistem', 'Uygulamayı yenile', { tr: ['(uygulama~ | copilot~ pro~?) (yenile! | yeniden (baslat!/yukle!))'], en: ['(reload/refresh/restart) (app/application/copilot)'], ornek: ['Uygulamayı yenile'], onay: (p, u) => (u.dinliyor() ? 'Dinleme duracak ve uygulama yeniden yüklenecek.' : ''), calistir: (u) => u.yenile() });
  komut('uygulama.kapat', 'sistem', 'Uygulamayı kapat', { tr: ['uygulama~ tamamen? (kapat!/kapa!/sonlandir!/kapansin/cik!)'], en: ['(close/quit/exit) (app/application)'], ornek: ['Uygulamayı kapat'], kontrol: ['quitAppBtn', 'hideBtn'], ortam: MASA, calistir: (u) => u.cik() });
  komut('kaydet', 'sistem', 'Bekleyen değişiklikleri kaydet', { tr: ['(degisiklik~ | her sey~ | hepsi~ | tumu~) {KAYDET}', '?{KAYDET}'], en: ['save (changes/everything/all)', '?save'], ornek: ['Değişiklikleri kaydet'], kaydeder: true, calistir: (u) => u.kaydet() });
  komut('onayla', 'sistem', 'Bekleyen işlemi onayla', { tr: ['?(evet/tamam)? onayla! | onayliyorum | evet'], en: ['?confirm | yes'], ornek: ['Onayla'], calistir: (u) => u.onayla(true) });
  komut('vazgec', 'sistem', 'Bekleyen işlemden vazgeç', { tr: ['?vazgec! | vazgectim | iptal (et!/ed!)? | hayir'], en: ['?cancel | no | never mind'], ornek: ['Vazgeç'], calistir: (u) => u.onayla(false) });
  komut('durdur', 'sistem', 'Süren işi durdur', { tr: ['?(her sey~)? (dur!/durdur!) | sus!'], en: ['?stop'], ornek: ['Durdur'], calistir: (u) => u.durdur() });
  komut('kapat', 'sistem', 'Açık paneli ya da modu kapat', { tr: ['(bunu/acik)? panel~ (kapat!/kapa!)', '?ekran~ (kapat!/kapa!)', ['?(bunu/pencere~)? (kapat!/kapa!)', { yalin: true }]], en: ['close panel', ['?close (it/this/window)?', { yalin: true }]], ornek: ['Kapat'], calistir: (u) => u.kapat() });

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
  komut('sirket.sil', 'sistem', '[X] şirketini sil (onay ister)', { tr: ['<ad> {ADLI}? ({SIRKET}) sil!'], en: ['delete company <ad>'], ornek: ['Kaya Tekstil şirketini sil'], kontrol: ['delProfileBtn'], param: adParam, onay: (p) => `${p.ad} profili, notları ve cevap geçmişi silinecek.`, calistir: (u, p) => u.sirketSil(p.ad) });
  komut('sirket.sec', 'sistem', '[X] şirketini seç', { tr: ['<ad> {ADLI}? ({SIRKET}) (sec!/ac!/yukle!/getir!/gec!) | <ad> (profil~) (sec!/ac!/yukle!/gec!)', ['<ad> ({SIRKET}) olarak sec!', { ekli: true }], '({SIRKET}) (olarak)? <ad> (sec!/yap!)'], en: ['(select/open/load) company <ad> | switch to company <ad>'], ornek: ['Kaya Tekstil şirketini seç'], kontrol: ['profileSelect'], param: adParam, calistir: (u, p) => u.sirketSec(p.ad) });
  komut('sirket.kaydet', 'sistem', '[X] şirketini kaydet', { tr: ['<ad> {ADLI}? ({SIRKET}) ({KAYDET} | ekle!/olustur!)', '({SIRKET}/profil~) {KAYDET}', ['<ad> ({SIRKET}) olarak {KAYDET}', { ekli: true }], '({SIRKET}) (ad~)? <ad> olarak {KAYDET}', '(yeni)? ({SIRKET}) ekle! <ad>', 'yeni ({SIRKET}) <ad> ({KAYDET}/ekle!)', ['<ad> {KAYDET}', { kesmeli: true }]], en: ['save company <ad> | save <ad> as company | add company <ad>', 'save (company/profile)'], ornek: ['Kaya Tekstil şirketini kaydet', 'Kaya Tekstil şirketini kaydet ve kapat'], kontrol: ['companyName', 'saveProfileBtn'], kaydeder: true, param: adParam, calistir: (u, p) => u.sirketKaydet(p.ad) });
  const metinParam = (p) => { const m = p.metin ? p.metin.metin.replace(/^[\s:,.;-]+|\s+$/g, '').slice(0, 300) : ''; return p.metin && !m ? null : { ...p, metin: m }; };
  komut('not.al', 'sistem', 'Not al', { tr: ['(sunu/bunu)? not (al!/tut!) <metin>? | not~ al! <metin> | (not/notlara/notlarima) ekle! <metin> | <metin> diye not al! | <metin> notunu al!'], en: ['(take/add)? note <metin>'], ornek: ['Not al yarın mizanı kontrol et'], kontrol: ['cheatNotes'], param: metinParam, calistir: (u, p) => u.notAl(p.metin) });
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
  // [kalıp, sabitler, belirsiz mi] — tek biçime indirgenir; kalıp hatası yüklenirken ortaya çıkar
  const DERLI = KAYIT.map((k) => ({ k, l: [...k.tr, ...k.en].map((x) => { const [ham, sabit] = Array.isArray(x) ? x : [x, {}]; const belirsiz = ham[0] === '?'; return { d: derle(belirsiz ? ham.slice(1) : ham), sabit, belirsiz }; }) }));

  /* ============================ 4) Söz → adımlar ============================ */
  const DOLGU = new Set('lutfen hemen simdi hadi haydi bana bir bi zahmet olur mu mi misin musun misiniz musunuz artik su bu rica ederim please now the a an my me can could you just'.split(' '));
  const GUCLU = new Set(['ve', 'sonra', 'ardindan', 'akabinde', 'and', 'then']); const ZAYIF = new Set(['daha', 'ondan', 'bundan', 'da', 'de', 'hemen', 'after', 'that']);
  // Adımların ayrılabileceği yerler: bağlaç (ve / sonra / ardından), "-ip" ekli eylem ve noktalama. Şirket adındaki "ve" de adaydır; en ucuz bölünme seçilir
  function sinirBul(l) {
    const o = []; let bas = 0; let son = l.length; let i = 0;
    while (i < l.length) {
      let j = i; let guclu = false; while (j < l.length && (GUCLU.has(l[j].k) || ZAYIF.has(l[j].k))) { guclu = guclu || GUCLU.has(l[j].k); j++; }
      if (guclu) { if (i === 0) bas = j; else if (j === l.length) son = Math.min(son, i); else o.push({ sol: i, sag: j, guclu: true }); i = j; continue; }
      if (i > 0 && l[i].kes) o.push({ sol: i, sag: i });
      else if (i > 0 && baglayan(l[i - 1].k)) o.push({ sol: i, sag: i });
      i++;
    }
    return { sinir: o, bas, son };
  }
  const sayisal = (k) => rakam(k) !== null || sayiSozu(k) !== null || k === 'virgul';

  function dilimCoz(s, ham, a, b, sinir) {
    const l = []; for (let i = a; i < b; i++) { const k = ham[i].k; if (!DOLGU.has(k) || (k === 'bir' && i > a && sayisal(ham[i - 1].k))) l.push({ ...ham[i], i }); }
    if (!l.length) return null; const n = l.length; const basla = new Map([[0, {}]]); let en = null;
    for (const { k, l: kaliplar } of DERLI) for (const { d, sabit, belirsiz } of kaliplar) {
      const m = yuru(d, l, basla, n).get(n); if (!m) continue;
      let p = { ...sabit, ...m }; let bedel = 1;
      for (const ad of ['ad', 'metin']) if (Array.isArray(p[ad])) {
        const [x, y] = p[ad]; const sonu = y < n ? l[y].b : ham[b - 1].son; const tamam = l[y - 1].i === (y < n ? l[y].i : b) - 1; // ardında dolgu sözcüğü yoksa kesme eki ayrılır
        bedel += 2 * sinir.filter((g) => g.guclu && g.sol > l[x].i && g.sag <= l[y - 1].i).length + 0.25;
        p[ad] = { metin: s.slice(x ? l[x - 1].son : ham[a].b, sonu), kesme: tamam && l[y - 1].s < l[y - 1].son };
      }
      if (k.param) { p = k.param(p); if (!p) continue; }
      if (!en || bedel < en.bedel) en = { id: k.id, p, belirsiz, bedel, b: ham[a].b, s: ham[b - 1].son };
      if (bedel === 1) return en;
      break;
    }
    return en;
  }

  /* → { adimlar: [{ id, p, belirsiz }] }  komut bütünüyle anlaşıldı
   *   { yok: { id, mesaj } }              istenen şey uygulamada yok
   *   { hata: 'mesaj' }                   zincirin bir parçası anlaşılmadı ya da zincir çok uzun: hiçbir adım çalıştırılmaz
   *   null                                sesli komut değil */
  function coz(metin) {
    const s = String(metin === null || metin === undefined ? '' : metin); if (s.length > MAX.karakter) return null;
    const t = s.normalize('NFC'); const l = sozcukler(t); if (!l.length || l.length > MAX.sozcuk) return null;
    const { sinir, bas, son } = sinirBul(l); if (bas >= son || sinir.length > MAX.sinir) return null;
    const dilimler = new Map(); const dilim = (a, b) => { const k = a * 100 + b; if (!dilimler.has(k)) dilimler.set(k, dilimCoz(t, l, a, b, sinir)); return dilimler.get(k); };
    const eniyi = new Map();
    const yol = (a) => {
      if (eniyi.has(a)) return eniyi.get(a); let en = null; eniyi.set(a, null);
      const bak = (b, devamlar) => { const d = dilim(a, b); if (!d) return; for (const r of devamlar) { const kalan = r === null ? { bedel: 0, l: [] } : yol(r); if (kalan && (!en || d.bedel + kalan.bedel < en.bedel)) en = { bedel: d.bedel + kalan.bedel, l: [d, ...kalan.l] }; } };
      bak(son, [null]); for (const g of sinir) if (g.sol > a && g.sag > a && g.sag < son) bak(g.sol, [g.sag]);
      eniyi.set(a, en); return en;
    };
    const y = yol(bas);
    if (y) {
      if (y.l.length > MAX.adim) return { hata: `Bir seferde en çok ${MAX.adim} komut söylenebilir. Hiçbiri çalıştırılmadı.` };
      const adimlar = y.l.map(({ id, p, belirsiz }) => ({ id, p, belirsiz })); const e = adimlar.at(-1).p; if (baglayan(l[son - 1].k) && !e.ad && !e.metin) return null; // "uygulamayı kapatıp": cümle yarım kaldı
      // "... kaydet ve kapat": kaydetmenin ardından gelen yalın "kapat" uygulamayı kapatır; başka hiçbir yalın "kapat" kapatmaz
      adimlar.forEach((x, i) => { if (x.p.yalin && i > 0 && BUL[adimlar[i - 1].id].kaydeder) adimlar[i] = { id: 'uygulama.kapat', p: {}, belirsiz: false }; });
      if (adimlar.length > 1 && adimlar.at(-1).id === 'uygulama.kapat') adimlar.forEach((x) => { x.belirsiz = false; });
      return { adimlar };
    }
    const temiz = l.slice(bas, son).filter((x) => !DOLGU.has(x.k)); const yok = KARSILIKSIZ.find((k) => yuru(k.d, temiz, new Map([[0, {}]]), temiz.length).has(temiz.length)); if (yok) return { yok: { id: yok.id, mesaj: yok.mesaj } };
    const g = sinir.filter((x) => x.guclu); if (!g.length) return null;
    const parca = [bas, ...g.map((x) => x.sag)].map((a, i) => [a, i < g.length ? g[i].sol : son]).filter(([a, b]) => b > a); const c = parca.map(([a, b]) => dilim(a, b)); const e = c.findIndex((x) => !x);
    return e >= 0 && c.some((x) => x && !x.belirsiz) ? { hata: `Şu kısmı anlamadım: "${t.slice(l[parca[e][0]].b, l[parca[e][1] - 1].son)}". Hiçbir adım çalıştırılmadı.` } : null;
  }

  /* Ekran Rehberi (ana süreç) için: söz Copilot PRO'nun kendi komutu mu?
   * masaustu(söz): sözün yerel masaüstü sözlüğünde karşılığı var mı. "Hey Copilot" ile gelen sözde uygulama önceliklidir; yalnız belirsiz
   * sözler ("aşağı kaydır", "kaydet") masaüstüne kalır. Rehber kısayolla açıldıysa kullanıcı öndeki pencereyle çalışıyordur: önce masaüstü. */
  function uygulamanin(metin, { masaustu = () => false, uyandirildi = false, serit = false } = {}) {
    const r = coz(metin); if (!r) return false; const acik = !!r.hata || (!!r.adimlar && r.adimlar.some((x) => !x.belirsiz));
    if (!uyandirildi) return acik && !r.hata && !masaustu(metin);
    if (serit && r.adimlar && r.adimlar.every((x) => x.id.startsWith('kaydir'))) return true; // şerit açıkken "aşağı kaydır" okunan cevabı kaydırır
    return acik || !masaustu(metin);
  }

  /* ============================ 5) Zincir motoru ============================
   * u: arayüz bağdaştırıcısı (u.ortam ve komutların çağırdığı işlevler). Adımlar sırayla ve bir önceki BİTTİKTEN sonra çalışır.
   * Başarısız adımda zincir durur: sonraki adımlar (özellikle kapatma) çalıştırılmaz ve kullanıcı uyarılır. */
  const ORTAM_MESAJI = 'yalnız bilgisayar sürümünde çalışır.';
  async function zincir(adimlar, u, { bildir = () => {}, gecerli = () => true, onayli = false } = {}) {
    const yapilan = [];
    for (let i = 0; i < adimlar.length; i++) {
      const a = adimlar[i]; const k = BUL[a.id]; const kalan = adimlar.slice(i + 1); let r;
      if (!k.ortam.includes(u.ortam)) r = { ok: false, tur: 'info', mesaj: `${k.ad}: ${ORTAM_MESAJI}` };
      else {
        const soru = k.onay && !(onayli && i === 0) ? k.onay(a.p, u) : '';
        if (soru) { bildir({ ok: true, adim: i, tur: 'err', mesaj: `${soru} Onaylamak için "Hey Copilot, onayla" de.` }); return { ok: true, onay: adimlar.slice(i), yapilan }; }
        try { r = (await k.calistir(u, a.p)) || { ok: true }; } catch (e) { r = { ok: false, mesaj: (e && e.message) || 'Komut çalıştırılamadı.' }; }
        if (r.ok && r.bitis && kalan.length) { // uzun iş: önce ne yapıldığı gösterilir, sonraki adım iş bitince başlar
          if (r.mesaj) bildir({ ok: true, adim: i, tur: r.tur || 'ok', mesaj: r.mesaj }); try { r = (await r.bitis) || { ok: true }; } catch (e) { r = { ok: false, mesaj: (e && e.message) || 'İşlem tamamlanamadı.' }; }
        }
      }
      if (!gecerli()) return { ok: false, iptal: true, yapilan };
      if (!r.ok) { bildir({ ok: false, adim: i, tur: r.tur || 'err', mesaj: `${r.mesaj || `${k.ad}: yapılamadı.`}${kalan.length ? `${/[.!?]$/.test(r.mesaj || '.') ? '' : '.'} Sonraki adım çalıştırılmadı: ${kalan.map((x) => BUL[x.id].ad).join(', ')}.` : ''}` }); return { ok: false, adim: i, yapilan }; }
      yapilan.push(a.id); if (r.mesaj) bildir({ ok: true, adim: i, tur: r.tur || 'ok', mesaj: r.mesaj });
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

  return { MAX, GRUP, KAYIT, KARSILIKSIZ, MAKRO, YER, katla, sozcukler, sayiOku, coz, uygulamanin, zincir, yardim, adTemizle, sirketBul, secenekBul, ORTAM_MESAJI };
}));

/* ============================================================
 * Arayüz bağlantısı: komutlar ekrandaki GERÇEK düğme, seçim kutusu ve kaydırıcıları kullanır; ikinci bir işleyiş yazılmaz.
 *  • Ekran Rehberi'nden gelen söz: 'sesli-komut' (ana süreç yalnız ana pencereye gönderir).
 *  • Dinle açıkken gelen söz: window.sesliKomutAyir, app.js'in ses iletisi işleyicisinden çağrılır. "Hey Copilot ..." soru akışına,
 *    aday belleğine ve modele hiç girmez.
 *  • Pencere işleri ve dosya seçici: 'sesli-islem' (index.js'te sabit liste, yalnız ana pencere). PWA'da nazikçe bildirilir.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof bridge !== 'undefined' && typeof showToast === 'function') (() => {
  const S = window.SESLI_KOMUT; const mobil = !window.electronAPI; const kok = document.documentElement;
  const ok = (mesaj = '', ek = {}) => ({ ok: true, mesaj, ...ek }); const olmadi = (mesaj, ek = {}) => ({ ok: false, mesaj, ...ek }); const BILGI = { tur: 'info' };
  const uyu = (ms) => new Promise((r) => { setTimeout(r, ms); });
  async function olana(kosul, sure = 3000) { const t = Date.now(); while (!kosul()) { if (Date.now() - t > sure) return false; await uyu(40); } return true; }
  const degisti = (e, olay = 'change') => e.dispatchEvent(new Event(olay, { bubbles: true }));
  const yazi = (e) => String(e.textContent || '').trim();
  const pencereIs = (ad, deger) => (mobil ? Promise.resolve(false) : bridge.invoke('sesli-islem', ad, deger).catch((e) => { throw new Error(stripIpcPrefix((e && e.message) || e)); }));

  /* ---------- Bildirim ---------- */
  function bildir({ mesaj, tur }) { if (!mesaj) return; showToast(`🎤 ${mesaj}`, tur); toastBar.classList.add('komut'); } // .komut: Göz Teması şeridinde de görünür
  // Bir işlemin uygulamadaki kendi bildirimini yakalar; bildirim çıkmadıysa ekrandaki eski bildirime dokunmaz
  function izle(is) {
    const once = [toastBar.textContent, toastBar.className, toastBar.style.display]; toastBar.textContent = ''; is();
    const m = toastBar.textContent; const err = toastBar.classList.contains('err'); if (!m) [toastBar.textContent, toastBar.className, toastBar.style.display] = once;
    return { m, err: !!m && err };
  }
  const kirmizi = () => toastBar.classList.contains('err') && toastBar.style.display !== 'none';
  async function bitince(b) { // düğme yeniden açılana kadar süren iş; sonunda çıkan kırmızı bildirim başarısızlıktır
    if (!await olana(() => !b.disabled || !b.isConnected, 180000)) return olmadi('İşlem 3 dakikada bitmedi.'); await uyu(0); return kirmizi() ? olmadi(toastBar.textContent) : ok('', { tur: undefined });
  }
  function tikla(hedef, { mesaj = '', yok = '', bilgiHata = false, gorunur = false } = {}) {
    const b = typeof hedef === 'string' ? $(hedef) : hedef; if (!b || b.disabled || b.hidden || (gorunur && b.style.display === 'none')) return olmadi(yok || 'Bu düğme şu an kullanılamıyor.', BILGI);
    const { m, err } = izle(() => b.click()); const hata = err || (bilgiHata && !!m);
    return { ok: !hata, mesaj: m || mesaj, tur: hata ? (err ? 'err' : 'info') : 'ok', ...(b.disabled ? { bitis: bitince(b) } : {}) };
  }
  function sec(id, deger, etiket = '') {
    const s = typeof id === 'string' ? $(id) : id; const o = s && [...s.options].find((x) => x.value === String(deger)); if (!o || s.disabled) return olmadi('Bu seçenek kullanılamıyor.', BILGI);
    let r = { m: '', err: false }; if (s.value !== o.value) r = izle(() => { s.value = o.value; degisti(s); });
    return { ok: !r.err, tur: r.err ? 'err' : 'ok', mesaj: r.m || (/^[^:]{2,8}: /.test(yazi(o)) || !etiket ? yazi(o) : `${etiket}: ${yazi(o)}`) };
  }

  const secilir = (s) => [...s.options].filter((o) => o.value || /^Otomatik/.test(yazi(o))).map(yazi); // "Seç..." seçenek değildir

  /* ---------- Paneller ve modlar ---------- */
  const PANEL = { ayarlar: ['settings', 'settingsBtn', 'Ayarlar'], notlar: ['notesPanel', 'notesBtn', 'Notlar'], prova: ['provaPanel', 'provaBtn', 'Prova'], studyo: ['studyoPanel', 'studyoBtn', 'Stüdyo'], beyan: ['beyanPanel', 'beyanBtn', 'Beyanname'], komut: ['komutPanel', '', 'Komut listesi'], gecikme: ['latPanel', 'latStatus', 'Gecikme paneli'] };
  const acikMi = (ad) => $(PANEL[ad][0])?.style.display === 'flex'; const acikPanel = () => Object.keys(PANEL).find(acikMi) || '';
  const gozAcik = () => kok.classList.contains('goz');
  const ANAHTAR = {
    oto: ['Otomatik cevap', () => autoMode, () => autoBtn.click()], prompter: ['Prompter', () => teleprompter, () => tpBtn.click()],
    kamera: ['Kamera modu', () => camBtn.classList.contains('auto-on'), () => camBtn.click()], goz: ['Göz Teması', gozAcik, () => $('gozBtn').click()],
    gizli: ['Gizli mod', () => isProt, () => protectBtn.click()], tiklama: ['Tıklama geçişi', () => popupRoot.classList.contains('ghost'), (ac) => pencereIs('tiklama', ac)]
  };
  async function anahtar(ad, ac) {
    const [etiket, durum, degistir] = ANAHTAR[ad]; if (durum() === ac) return ok(`${etiket} zaten ${ac ? 'açık' : 'kapalı'}.`, BILGI);
    if (ad === 'kamera' && gozAcik()) await anahtar('goz', false); // şeritteyken kamera moduna geçilmez
    await degistir(ac); if (!await olana(() => durum() === ac)) return olmadi(`${etiket} değiştirilemedi.`);
    return ad === 'gizli' && !ac ? ok('Gizli mod KAPALI: pencere ekran paylaşımında görünüyor.', { tur: 'err' }) : ok(`${etiket} ${ac ? 'açıldı' : 'kapandı'}.`);
  }
  async function panel(ad, ac) {
    if (ad === 'canli') { closePanels(); return ok('Canlı mülakat ekranı.'); }
    const [, dugme, etiket] = PANEL[ad]; const durum = `${etiket} zaten ${ac ? 'açık' : 'kapalı'}.`;
    if (ac) { await pencereIs('goster'); if (gozAcik()) await anahtar('goz', false); } // gizli pencerede ve şeritte panel görünmez
    if (acikMi(ad) === ac) return ok(durum, BILGI);
    if (dugme) $(dugme).click(); else if (ac) listeAc(); else listeKapat();
    return acikMi(ad) === ac ? ok(`${etiket} ${ac ? 'açıldı' : 'kapandı'}.`) : olmadi(`${etiket} ${ac ? 'açılamadı' : 'kapatılamadı'}.`);
  }
  async function kapat() {
    const p = acikPanel(); if (p) { closePanels(); return ok(`${PANEL[p][2]} kapandı.`); }
    const m = ['goz', 'kamera', 'tiklama'].find((x) => ANAHTAR[x][1]()); if (m) return anahtar(m, false);
    return ok('Kapatılacak açık panel ya da mod yok. Uygulama için "uygulamayı kapat" de.', BILGI);
  }

  /* ---------- Dinleme, ses, cevap ---------- */
  async function dinle(ac) {
    if (ac) {
      if (isListening && !isStarting) return ok('Dinleme zaten açık.', BILGI);
      const r = isStarting ? ok() : tikla('listenBtn'); if (!r.ok) return r; await olana(() => !isStarting, 20000);
      return isListening ? ok('Dinleme başladı.') : olmadi(toastBar.classList.contains('err') && toastBar.textContent ? toastBar.textContent : 'Dinleme başlatılamadı.');
    }
    if (!isListening && !isStarting) return ok('Dinleme zaten kapalı.', BILGI); $('listenBtn').click();
    return ok(mobil ? 'Dinleme durdu. Yeniden başlatmak için Dinle’ye dokun.' : 'Dinleme durdu.');
  }
  const KANAL = { mic: 'Mikrofon', system: 'Sistem sesi' };
  function kanal(ad, ac) {
    const v = $('audioSource').value; const diger = ad === 'mic' ? 'system' : 'mic'; if ((v === 'both' || v === ad) === ac) return ok(`${KANAL[ad]} zaten ${ac ? 'açık' : 'kapalı'}.`, BILGI);
    if (!ac && v === ad) return olmadi(`Tek ses kaynağı ${KANAL[ad]}. Önce ${KANAL[diger]} kaynağını aç ya da "dinlemeyi durdur" de.`, BILGI);
    const dinliyordu = isListening; const r = sec('audioSource', ac ? 'both' : diger); if (!r.ok) return r;
    return { ...r, mesaj: `${KANAL[ad]} ${ac ? 'açıldı' : 'kapandı'}.${dinliyordu && ad === 'mic' && !ac ? ' Dinle durana kadar sesli komut duyulmaz.' : ''}`, ...(dinliyordu ? { bitis: olana(() => !isStarting, 20000).then(() => (isListening ? ok('', { tur: undefined }) : olmadi('Dinleme yeniden başlatılamadı.'))) } : {}) };
  }
  function dil(d) { // "dili değiştir": Türkçe ↔ İngilizce; TR+EN ve OTO'da hangisinin istendiği sorulur
    if (d !== 'degis') return sec('lang', d, 'Dil'); const s = $('lang').value; return s === 'tr' || s === 'en' ? sec('lang', s === 'tr' ? 'en' : 'tr', 'Dil') : ok(`${yazi($('lang').selectedOptions[0])} seçili. "İngilizceye geç" ya da "Türkçeye geç" de.`, BILGI);
  }
  const HIZLAR = ['slow', 'normal', 'fast'];
  const hiz = (yon) => { const i = HIZLAR.indexOf($('paceSelect').value) + yon; return HIZLAR[i] ? sec('paceSelect', HIZLAR[i], 'Hız') : ok(`Hız zaten en ${yon < 0 ? 'yavaş' : 'hızlı'} kademede.`, BILGI); };
  const kartDugmesi = (ad) => { for (const k of [...answerBox.querySelectorAll('.qa-card')].reverse()) { const b = [...k.querySelectorAll('.card-actions button')].find((x) => yazi(x) === ad || (ad === 'Kopyala' && yazi(x) === 'Kopyalandı') || (ad === 'Dondur' && yazi(x) === 'Donduruldu')); if (b) return [k, b]; } return null; };
  // Zincirde sonraki adım ("cevapla ve cevabı kopyala") cevap tamamlanınca başlar; yarım kalan ya da hata veren cevapta zincir durur
  const cevapBitince = (r) => { const is = visibleJob; return r.ok && is ? { ...r, bitis: olana(() => visibleJob !== is, 90000).then(() => (is.state === 'done' ? ok('', { tur: undefined }) : olmadi('Cevap tamamlanmadı.'))) } : r; };
  const cevapla = () => cevapBitince(tikla('askBtn', { bilgiHata: true, mesaj: 'Cevap hazırlanıyor.' }));
  function ekranTara() { const r = tikla('studyoTam', { mesaj: 'Ekran taranıyor.' }); return r.ok && screenBtn.disabled ? { ...r, bitis: bitince(screenBtn) } : r; }
  function kurtarma() { return $('kurtarma').classList.contains('acik') ? tikla('kurtarma', { mesaj: 'Kurtarma cümlesi kapandı.' }) : ok('Açık kurtarma cümlesi yok.', BILGI); }
  function kart(ad, { cift = false, ...x } = {}) {
    const h = kartDugmesi(ad); if (!h) return olmadi(x.yok || 'Hazır cevap kartı yok.', BILGI); if (ad !== '×') scrollCardIntoView(h[0], true);
    const r = tikla(h[1], x); return cift && r.ok ? tikla(h[1], x) : ad === 'Yeniden Üret' ? cevapBitince(r) : r;
  }
  function cevir(dil) {
    const h = kartDugmesi('EN/TR'); const a = h && h[0].querySelector('.qa-a'); const AD = { tr: 'Türkçe', en: 'İngilizce' };
    if (a && (dil === 'tr' || dil === 'en') && NLP.detectLang(getRaw(a), '', '') === dil) return ok(`Cevap zaten ${AD[dil]}.`, BILGI);
    return kart('EN/TR', { mesaj: 'Cevap çevriliyor.' });
  }
  function dondur(ac) { const h = kartDugmesi('Dondur'); if (!h) return olmadi('Hazır cevap kartı yok.', BILGI); return h[0].classList.contains('pinned') === ac ? ok(`Kart zaten ${ac ? 'dondurulmuş' : 'serbest'}.`, BILGI) : tikla(h[1], { bilgiHata: true, mesaj: ac ? 'Cevap donduruldu.' : 'Dondurma kaldırıldı.' }); }
  function duzenleme(ad) { const b = [...answerBox.querySelectorAll('.edit-bar button')].find((x) => yazi(x) === ad); return b ? tikla(b, { mesaj: ad === 'Kaydet' ? 'Düzeltme kaydedildi.' : 'Düzenleme iptal edildi.' }) : olmadi('Açık bir düzenleme yok.', BILGI); }
  function takip(sira) { const l = [...answerBox.querySelectorAll('.takip')].at(-1); const b = l && l.querySelectorAll('.takip-q')[sira - 1]; return b ? cevapBitince(tikla(b, { mesaj: 'Takip sorusu cevaplanıyor.' })) : olmadi('Bu sırada önerilmiş takip sorusu yok.', BILGI); }
  function durdur() {
    let n = 0; if (window.speechSynthesis?.speaking) { window.speechSynthesis.cancel(); n++; } ['studyoDur', 'faturaDur'].forEach((id) => { const b = $(id); if (b && b.style.display !== 'none') { b.click(); n++; } });
    if (visibleJob || String(pendingTranscript).trim() || !n) { izle(cancelEverything); n++; } return ok('Durduruldu.');
  }
  function sohbetTemizle() { izle(clearHistory); return ok('Sohbet temizlendi.'); }

  /* ---------- Görünüm ---------- */
  const kayan = () => { const p = gozAcik() ? '' : acikPanel(); return p && p !== 'gecikme' ? $(PANEL[p][0]) : null; };
  function kaydir(yon) { const p = kayan(); if (p) p.scrollBy({ top: yon * Math.max(60, p.clientHeight * 0.7), behavior: 'auto' }); else scrollAnswers(yon); return ok(yon > 0 ? 'Aşağı kaydırıldı.' : 'Yukarı kaydırıldı.'); }
  function uc(yon) { const e = kayan() || answerBox; userScrollAt = Date.now(); e.scrollTop = yon < 0 ? 0 : e.scrollHeight; return ok(yon < 0 ? 'Başa dönüldü.' : 'Sona gidildi.'); }
  function opaklik(yuzde, fark = 0) {
    const s = $('opacitySlider'); const alt = Math.round(Number(s.min || 0.35) * 100); const istenen = Math.round(yuzde === null ? Number(s.value) * 100 + fark : yuzde);
    s.value = String(Math.min(100, Math.max(alt, istenen)) / 100); degisti(s, 'input'); return ok(`Opaklık %${Math.round(Number(s.value) * 100)}${istenen < alt ? ' (en düşük değer)' : ''}.`);
  }
  function yaziBoyu(boyut, yon = 0) {
    const s = $('fontSizeSelect'); const l = [...s.options].map((o) => parseInt(o.value, 10)); const simdi = parseInt(s.value, 10) || 13; const istenen = boyut === null ? simdi + yon : Math.round(boyut); const v = Math.min(Math.max(...l), Math.max(Math.min(...l), istenen));
    const r = sec('fontSizeSelect', `${v}px`); return r.ok ? ok(`Yazı ${v} piksel${v !== istenen ? ` (en ${istenen > v ? 'büyük' : 'küçük'} boyut)` : ''}.`) : r;
  }
  function isaretle(e) { e.scrollIntoView({ block: 'center' }); e.classList.add('sesli-isaret'); setTimeout(() => e.classList.remove('sesli-isaret'), 8000); }

  /* ---------- Stüdyo, Beyanname, Prova ---------- */
  const DOSYA = { xml: ['studyo', 'xmlBtn', 'xmlDosya'], fatura: ['studyo', 'studyoGorselBtn', 'studyoGorsel'], denetim: ['studyo', 'studyoDosyaBtn', 'studyoDosya'], mizan: ['beyan', 'beyanDosyaBtn', 'beyanDosya'], yedek: ['ayarlar', 'yedekImportBtn', 'yedekFile'] };
  async function dosya(ad) {
    if (ad === 'excel') ad = acikPanel() === 'beyan' ? 'mizan' : 'denetim'; // "Excel yükle": Beyanname açıksa mizan, değilse Stüdyo'daki denetim
    const [p, id, giris] = DOSYA[ad]; const r = await panel(p, true); if (!r.ok) return r; const b = $(id); const d = b.closest('details'); if (d) d.open = true; if (b.disabled) return olmadi('Önceki dosya hâlâ okunuyor.', BILGI);
    const secildi = new Promise((coz) => { const f = $(giris); f.addEventListener('change', () => coz(true), { once: true }); f.addEventListener('cancel', () => coz(false), { once: true }); setTimeout(() => coz(false), 180000); }).then(async (v) => { if (!v) return olmadi('Dosya seçilmedi.'); if (ad === 'fatura') await olana(() => !!window.STUDYO_ARAC?.gorsel() || kirmizi(), 5000); if (ad === 'yedek' && await olana(() => !!$('yedekApplyBtn') || kirmizi(), 5000) && !kirmizi()) return olmadi('Yedek henüz uygulanmadı; uygulamak için "Hey Copilot, onayla" de.', BILGI); await uyu(50); return bitince(b); });
    // Tarayıcı dosya seçiciyi yalnız dokunuşla açar: masaüstünde ana süreç basar, telefonda düğme işaretlenir
    if (mobil) { isaretle(b); return ok('Dosya seçici dokunuş ister: işaretli düğmeye dokun.', { tur: 'info', bitis: secildi }); }
    await pencereIs('dosya', id); return ok('Dosya seçici açıldı.', { bitis: secildi });
  }
  async function fatura() { const b = $('faturaBtn'); if (mobil && !window.STUDYO_ARAC?.gorsel()) { const r = await panel('studyo', true); if (r.ok) isaretle(b); return ok('Fotoğraf seçmek için işaretli düğmeye dokun.', BILGI); } return tikla(b, { mesaj: 'Fatura okunuyor.' }); }
  const gizliMi = (e, kutu) => { for (let x = e; x && x !== kutu; x = x.parentElement) if (x.hidden || x.style.display === 'none' || (x !== e && /^details$/i.test(x.tagName) && !x.open)) return true; return false; };
  // Açık paneldeki (yoksa Stüdyo, sonra Beyanname) en üstteki eşleşen düğme. Stüdyo'da en yeni kart en üsttedir
  function aracBul(desen, yalniz) { for (const p of yalniz ? [yalniz] : acikPanel() === 'beyan' ? ['beyan', 'studyo'] : ['studyo', 'beyan']) { const k = $(PANEL[p][0]); const b = [...k.querySelectorAll('button')].find((x) => desen.test(yazi(x)) && !x.disabled && !gizliMi(x, k)); if (b) return [p, b]; } return null; }
  async function arac(desen, { panel: yalniz, yok, mesaj }) { const h = aracBul(desen, yalniz); if (!h) return olmadi(yok, BILGI); await panel(h[0], true); return tikla(h[1], { mesaj }); }
  const DONEM = ['kdv2', 'kapanis', 'vuk'];
  const detay = (id) => $(id).closest('details');
  const BOLUM = { sablon: ['studyo', () => detay('studyoSablon')], yevmiye: ['studyo', () => detay('studyoYevSektor')], denetim: ['studyo', () => detay('studyoDosyaBtn')], katalog: ['beyan', () => $('beyanKatalog')], telaffuz: ['notlar', () => $('telaffuzKarti')], kalip: ['notlar', () => $('kaliplar')], kimlik: ['ayarlar', () => $('kimlikKutu')], mevzuat: ['ayarlar', () => detay('regulationDates')] };
  BOLUM.saglik = ['beyan', () => kartBasligi('Mizan sağlığı'), 'Mizan sağlığı', 'Önce mizan ya da muavin yükle.']; BOLUM.capraz = ['beyan', () => kartBasligi('Çapraz kontrol raporu'), 'Çapraz kontrol raporu', 'Önce mizan ya da muavin yükle.'];
  DONEM.forEach((ad, i) => { BOLUM[ad] = ['beyan', () => [...$('donemAraclar').children].filter((x) => /^details$/i.test(x.tagName))[i]]; });
  async function bolum(ad, ac) {
    const [p, bul] = BOLUM[ad]; if (ac) { const r = await panel(p, true); if (!r.ok) return r; } const d = bul(); if (!d) return olmadi(BOLUM[ad][3] || 'Bu bölüm yüklenemedi.', BILGI);
    const baslik = BOLUM[ad][2] || yazi(d.firstElementChild).replace(/\s*[(:].*$/, ''); if (d.open !== ac) { d.open = ac; await uyu(60); } if (ac) d.scrollIntoView({ block: 'start' }); return ok(`${baslik}: ${ac ? 'açık' : 'kapalı'}.`);
  }
  const alanlar = (kutu, etiket) => [...kutu.querySelectorAll('.st-form label')].filter((l) => yazi(l.firstElementChild).startsWith(etiket)).map((l) => l.querySelector('select, input'));
  async function form(b, etiket, deger, { sira, yok }) {
    const r = await bolum(b, true); if (!r.ok) return r; const kutu = BOLUM[b][1](); let l = alanlar(kutu, etiket);
    if (sira && l.length) { const k = [...kutu.querySelectorAll('.st-kart')].filter((x) => x.querySelector('.st-form'))[sira - 1]; l = k ? alanlar(k, etiket) : []; if (!l.length) return olmadi(`${sira}. kalemde bu seçenek yok.`, BILGI); }
    if (!l.length) return olmadi(yok, BILGI); if (l.length > 1) return olmadi(`${l.length} kalem var. Hangisi olduğunu söyle: "birinci kalemde ...".`, BILGI);
    const o = [...l[0].options].find((x) => x.value === deger); if (!o) return olmadi(`Bu seçenek yok. Olanlar: ${[...l[0].options].filter((x) => x.value).map(yazi).join(', ')}.`, BILGI); const ad = yazi(l[0].closest('label').firstElementChild).replace(/\?$/, ''); l[0].value = deger; degisti(l[0]); return ok(`${ad}: ${yazi(o)}.${b === 'vuk' && /oran|yıl|üretim/.test(ad) ? ` ${oranRozeti()}` : ''}`);
  }
  const oranRozeti = () => { const n = BOLUM.vuk[1]().querySelector('.st-rozet'); return n ? yazi(n).replace(/^[✓⚠]\s*/, '').replace(/^(Uygulanan oran [^(]*?)\s*\(.*$/, '$1.') : ''; };
  async function kvOran(yuzde, tur) {
    const r = await bolum('vuk', true); if (!r.ok) return r; const kutu = BOLUM.vuk[1](); const koy = (etiket, v) => { const e = alanlar(kutu, etiket)[0]; if (!e) return false; e.value = String(v); degisti(e); return true; };
    let secilen = tur; let yil = 0;
    if (yuzde !== undefined) { // oran, hangi kazanç türü ve yılda kesinleşmişse o seçilir; hiçbirinde yoksa özel oran yazılır
      koy('Kurumlar vergisi oranı', 'genel'); const e = alanlar(kutu, 'Farkın kapanacağı yıl')[0]; const yillar = [e.value, ...[...e.options].map((o) => o.value)]; const T = ['genel', 'uretim', 'finans'];
      for (const y of yillar) { const t = T.find((x) => window.VUKTFRS.oranBul({ tur: x, yil: y, haric: 'hayir' }).oran === yuzde); if (t) { secilen = t; yil = y; break; } } if (!secilen) secilen = 'ozel';
    }
    koy('Kurumlar vergisi oranı', secilen); if (yil) koy('Farkın kapanacağı yıl', yil); if (secilen === 'ozel' && yuzde !== undefined) koy('Özel oran', String(yuzde).replace('.', ','));
    const m = oranRozeti(); return /^Uygulanan oran/.test(m) ? ok(m) : ok(`${m} "Kapsam dışı üretim hayır" ya da "evet" de.`, BILGI);
  }
  async function kalem(b, tur) {
    const r = await bolum(b, true); if (!r.ok) return r; const d = [...BOLUM[b][1]().querySelectorAll('button')].find((x) => yazi(x) === 'Kalem Ekle'); if (!tur) return tikla(d, { mesaj: 'Kalem eklendi.' });
    const s = d.parentNode.querySelector('select'); s.value = tur; return tikla(d, { mesaj: `Kalem eklendi: ${yazi(s.selectedOptions[0])}.` });
  }
  // Açık paneldeki seçim kutusu, etiketindeki adla bulunur; aynı addan birden çok varsa ilk bulunan değiştirilmez
  async function alan(ad, metin) {
    const p = acikPanel(); if (!p) return olmadi('Önce seçim kutusunun bulunduğu paneli aç.', BILGI); const k = $(PANEL[p][0]); const l = [...k.querySelectorAll('label')].filter((x) => x.querySelector('select') && !gizliMi(x, k)).map((x) => [yazi(x.firstElementChild === x.querySelector('select') ? x.firstChild : x.firstElementChild).replace(/\s*[*?]$/, ''), x.querySelector('select')]);
    const e = S.sirketBul(ad, [...new Set(l.map(([x]) => x))]); if (!e) return olmadi(`Bu panelde "${ad}" adlı seçim yok.`, BILGI); if (e.cok) return olmadi(`Birden çok seçim uyuyor: ${e.cok.slice(0, 4).join(', ')}.`, BILGI);
    const b = l.filter(([x]) => x === e.ad); if (b.length > 1) return olmadi(`${e.ad} ${b.length} yerde var. "İkinci kalemde ..." gibi söyle ya da elle seç.`, BILGI); const s = b[0][1]; const o = S.secenekBul(metin, secilir(s)); if (!o || o.cok) return olmadi(o ? `Birden çok seçenek uyuyor: ${o.cok.slice(0, 4).join(', ')}.` : `"${metin}" seçeneklerde yok. Olanlar: ${secilir(s).slice(0, 5).join(', ')}.`, BILGI);
    return sec(s, [...s.options].find((x) => yazi(x) === o.ad).value, e.ad);
  }
  // Listedeki kaçıncı düğme: birden çoksa hangisi olduğu sorulur, ilk bulunan basılmaz
  function siradaki(kutu, desen, sira, { yok, soru, ad, ...x }) {
    const l = [...kutu.querySelectorAll('button')].filter((b) => desen.test(yazi(b)) && !b.disabled && !gizliMi(b, kutu)); if (!l.length) return olmadi(yok, BILGI);
    if (sira ? !l[sira - 1] : l.length > 1) return olmadi(`${l.length} tane var${ad ? ` (${l.slice(0, 4).map(ad).join(' · ')})` : ''}. ${soru}`, BILGI); return tikla(l[(sira || 1) - 1], x);
  }
  async function belge(d, sira) {
    const r = await panel('studyo', true); if (!r.ok) return r; const k = $('xmlListe');
    if (d === 'onceki') return siradaki(k, /^Öncekini Aç$/, sira, { yok: 'Mükerrer belge yok.', soru: 'Listeden seç.', mesaj: 'Önceki belgenin fişi açıldı.' });
    return siradaki(k, d === 'ac' ? /^Aç$/ : /^Çıkar$/, sira, { yok: 'Listede XML belgesi yok.', soru: '"Listedeki birinci belgeyi ..." diye söyle.', mesaj: d === 'ac' ? 'Belgenin fişi açıldı.' : 'Belge listeden çıkarıldı.' });
  }
  // Beyanname kataloğu ve kartları: düğme de kart da beyannamenin kimliğini taşır (data-beyan)
  const BEYAN_BOLUM = { eksik: [/^Eksik Bilgi/, 'eksik bilgi girişi'], tablo: [/^Taslak tablo/, 'taslak tablosu'], rehber: [/doldurma rehberi$/, 'doldurma rehberi'], fis: [/^Yevmiye fişleri/, 'yevmiye fişleri'] }; const BOS_TUTAR = /^Boş \d+ tutar bende yok/;
  const beyanKarti = (id) => [...$('beyanSonuc').children].find((x) => x.dataset.beyan === id); const kartBasligi = (m) => [...$('beyanSonuc').children].find((x) => yazi(x.querySelector('.st-ust b') || x) === m)?.querySelector('details');
  async function beyanname(id, ac, bolumu) {
    const r = await panel('beyan', true); if (!r.ok) return r; const cip = [...$('beyanKatalogIc').querySelectorAll('button')].find((b) => b.dataset.beyan === id); const ad = yazi(cip); const listede = () => cip.getAttribute('aria-pressed') === 'true';
    if (!ac && !listede()) return ok(`${ad} listede değil.`, BILGI); if (!ac && !bolumu) { cip.click(); return listede() ? olmadi(`${ad} çıkarılamadı.`) : ok(`${ad} listeden çıkarıldı.`); }
    if (!listede()) cip.click(); const k = beyanKarti(id); if (!k) return olmadi(yazi($('beyanDurum')) || `${ad} açılamadı.`, BILGI); const l = [...k.children].filter((x) => /^details$/i.test(x.tagName)); const d = bolumu ? l.find((x) => BEYAN_BOLUM[bolumu][0].test(yazi(x.firstElementChild))) : l[0];
    if (!d && bolumu) return olmadi(`${ad}: ${BEYAN_BOLUM[bolumu][1]} yok.`, BILGI); if (d && d.open !== ac) { d.open = ac; await uyu(60); } if (ac) k.scrollIntoView({ block: 'start' }); return ok(`${ad}${bolumu ? ` ${BEYAN_BOLUM[bolumu][1]}` : ''}: ${ac ? 'açık' : 'kapalı'}.`);
  }
  async function beyanSifir(id) {
    const r = id ? await beyanname(id, true, 'eksik') : await panel('beyan', true); if (!r.ok) return r; const k = id ? beyanKarti(id) : $('beyanSonuc'); const l = [...k.querySelectorAll('button')].filter((b) => BOS_TUTAR.test(yazi(b))); if (!l.length) return olmadi('Topluca sıfırlanacak boş tutar yok.', BILGI);
    return l.length > 1 ? olmadi(`${l.length} beyannamede boş tutar var. Hangisi? "KDV boş tutarlarına sıfır yaz" gibi söyle.`, BILGI) : tikla(l[0], { mesaj: 'Boş tutarlara 0 yazıldı.' });
  }
  async function oneri(sira) { const r = await panel('beyan', true); return r.ok ? siradaki($('beyanPanel'), /^Öneriyi yaz: /, sira, { yok: 'Açık bölümlerde yazılacak öneri yok. "KDV eksik bilgilerini aç" gibi önce bölümü aç.', soru: '"Birinci öneriyi yaz" gibi söyle.', ad: (b) => yazi(b).replace(/^Öneriyi yaz: /, ''), mesaj: 'Öneri yazıldı.' }) : r; }
  async function kalemCikar(b, sira) {
    if (!b) { const l = ['kapanis', 'vuk'].filter((x) => acikMi('beyan') && BOLUM[x][1]()?.open); if (l.length !== 1) return olmadi('Hangi bölüm? "Kapanış kalemini çıkar" ya da "VUK TFRS kalemini çıkar" de.', BILGI); [b] = l; }
    const r = await bolum(b, true); return r.ok ? siradaki(BOLUM[b][1](), /^×$/, sira, { yok: 'Çıkarılacak kalem yok.', soru: 'Hangisi? "Birinci kalemi çıkar" gibi söyle.', mesaj: 'Kalem çıkarıldı.' }) : r;
  }
  async function donem(ay, yil) {
    const r = await panel('beyan', true); if (!r.ok) return r; const y = $('beyanYil'); const l = [...y.options].map((o) => Number(o.value)); if (yil && !l.includes(yil)) return olmadi(`Beyanname yılı yalnız ${l.join(' ya da ')} olabilir.`, BILGI);
    if (yil) sec('beyanYil', yil); if (ay) sec('beyanAy', ay); return ok(`Dönem: ${yazi($('beyanAy').selectedOptions[0])} ${y.value}.`);
  }
  async function studyo(id) { const r = await panel('studyo', true); if (!r.ok) return r; const d = $(id).closest('details'); if (d) d.open = true; return tikla(id, { bilgiHata: id === 'studyoCoz', mesaj: { studyoCoz: 'Çözülüyor.', studyoHesapla: 'Hesaplandı.', studyoYevUret: 'Kayıt oluşturuldu.' }[id] }); }
  const INDIR = { toplu: /^Tümünü \.xlsx İndir$/, xlsx: /^(?!Tümünü).*\.xlsx\)?(?: İndir)?$/, csv: /^CSV$/, png: /^Grafiği İndir/, pdf: /\(PDF\)$/ };
  // XML fişinde ayrı hesapla düğmesi yoktur: tür ya da karşı hesap değişince kendiliğinden yenilenir
  async function fisHesapla() { const r = await arac(/^Düzelt ve Yeniden Hesapla$/, { panel: 'studyo', yok: 'Yeniden hesaplanacak fatura kartı yok. Önce fatura ya da XML yükle.', mesaj: 'Fiş yeniden hesaplandı.' }); return r.ok || !alanlar($('studyoSonuc'), 'Kayıt türü').length ? r : ok('Fiş güncel: kayıt türü ya da karşı hesap değişince kendiliğinden yenilenir.', BILGI); }
  const bolumIndir = async (b) => { const r = await bolum(b, true); return r.ok ? tikla([...BOLUM[b][1]().querySelectorAll('button')].find((x) => /\(\.xlsx\)$/.test(yazi(x))), { yok: 'Bu bölümde indirilecek tablo yok.', mesaj: 'Dosya hazırlanıyor.' }) : r; };
  const indir = (tur, b) => (b ? bolumIndir(b) : tur === 'xlsx' && acikPanel() === 'beyan' && $('beyanCikti').style.display !== 'none' ? tikla('beyanXlsx', { mesaj: 'Dosya hazırlanıyor.' }) : arac(INDIR[tur], { yok: tur === 'pdf' ? 'PDF raporu için önce Beyanname’de mizan yükle.' : 'İndirilecek hazır tablo ya da fiş yok.', mesaj: 'Dosya hazırlanıyor.' })); // çalışma kâğıdı dönem sonu sayfalarını da içerir
  // Fişin kendi kopyala düğmesi yoktur: ekrandaki borç/alacak tablosu sekmeli metin olarak panoya yazılır (Excel'e doğrudan yapışır)
  function fisKopyala() {
    const borcAlacak = (t) => { const h = [...t.querySelectorAll('th')].map(yazi); return h.includes('Borç') && h.includes('Alacak'); };
    for (const p of acikPanel() === 'beyan' ? ['beyan', 'studyo'] : ['studyo', 'beyan']) {
      const k = $(PANEL[p][0]); let l = [...k.querySelectorAll('.st-tablo table')].filter((t) => borcAlacak(t) && !gizliMi(t, k)); if (!l.length) continue; if (p === 'studyo') { const ilk = l[0].closest('.st-kart'); l = l.filter((t) => t.closest('.st-kart') === ilk); }
      bridge.send('clipboard-write', l.map((t) => [...t.querySelectorAll('tr')].map((r) => [...r.children].map(yazi).join('\t')).join('\n')).join('\n\n')); return ok(l.length > 1 ? `${l.length} fiş kopyalandı.` : 'Yevmiye fişi kopyalandı.');
    }
    return olmadi('Ekranda kopyalanacak yevmiye fişi yok.', BILGI);
  }
  async function prova(id, x) { const r = await panel('prova', true); return r.ok ? tikla(id, x) : r; }
  async function referans(ac) {
    const r = await panel('prova', true); if (!r.ok) return r; const acik = () => !!$('provaResult').querySelector('.prova-ref'); if (acik() !== ac) $('provaRefBtn').click();
    return acik() === ac ? ok(ac ? 'Referans açıldı: cevap, kayıt ve takip soruları.' : 'Referans gizlendi.') : olmadi('Önce "sonraki soru" de.', BILGI);
  }
  async function plan(ac = true, gun) {
    if (gun && ![...$('planDays').options].some((o) => Number(o.value) === gun)) return olmadi(`Plan ${[...$('planDays').options].map((o) => o.value).join(', ')} gün olabilir.`, BILGI);
    if (ac) { const r = await panel('prova', true); if (!r.ok) return r; } const acik = () => $('planBox').style.display === 'flex'; if (gun) sec('planDays', gun);
    if (ac && acik() && !$('planList').children.length) $('provaPlanBtn').click(); if (acik() !== ac) $('provaPlanBtn').click(); // ilan sonradan eklendiyse açık plan yeniden çizilir
    return ok(ac ? `${yazi($('planHead')) || 'Plan açıldı.'}` : 'Plan kapandı.');
  }
  async function planMadde(d, sira) {
    const r = await plan(true); if (!r.ok) return r; const m = $('planList').querySelectorAll('.plan-item')[sira - 1]; if (!m) return olmadi(`Planda ${sira}. konu yok.`, BILGI);
    return tikla([...m.querySelectorAll('button')].find((x) => (d === 'sor' ? /^(?:Sor|Prova)$/ : /^Hazırım$/).test(yazi(x))), { yok: d === 'sor' ? 'Bu konunun hazır sorusu yok.' : 'Bu konu zaten hazır.', mesaj: d === 'sor' ? 'Plan konusu soruldu.' : 'Konu hazır olarak işaretlendi.' });
  }
  async function vaka(d) {
    const r = await panel('prova', true); if (!r.ok) return r; const k = $('vakaKutu'); if (k.style.display === 'none') return olmadi('Açık vaka yok. Önce bir kart için "provaya ekle" de.', BILGI);
    const AD = { zengin: 'Modelle Zenginleştir', en: 'İngilizce Sor', tr: 'Türkçe Sor', sil: 'Vakayı Sil' }; const M = { zengin: 'Vaka yeniden yazılıyor.', en: 'Vaka İngilizce soruldu.', tr: 'Vaka Türkçe soruldu.', sil: 'Vaka silindi.' };
    return tikla([...k.querySelectorAll('button')].find((x) => yazi(x) === AD[d]), { yok: d === 'en' || d === 'tr' ? `Soru zaten ${d === 'en' ? 'İngilizce' : 'Türkçe'}.` : 'Bu işlem şu an kullanılamıyor.', bilgiHata: d === 'zengin', mesaj: M[d] });
  }
  async function metinSec(d, metin) {
    const y = { sektor: acikPanel() === 'beyan' ? ['beyan', 'beyanSektor', 'Sektör'] : ['studyo', 'studyoSektor', 'Sektör'], sablon: ['studyo', 'studyoSablon', 'Şablon'], senaryo: ['studyo', 'studyoSenaryo', 'Senaryo'], konu: ['prova', 'provaTopic', 'Konu'], kayitTuru: ['studyo', () => alanlar($('studyoSonuc'), 'Kayıt türü')[0], 'Kayıt türü'], karsiHesap: ['studyo', () => alanlar($('studyoSonuc'), 'Karşı hesap')[0], 'Karşı hesap'], topluTur: ['studyo', () => $('xmlListe').querySelector('.st-dugme select'), 'Kayıt türü', 'Toplu seçim için türü belli olmayan en az iki XML belgesi gerekir. Tek belgede "kayıt türünü ... yap" de.'] }[d]; // en yeni fiş kartı en üsttedir
    const r = await panel(y[0], true); if (!r.ok) return r; const s = typeof y[1] === 'string' ? $(y[1]) : y[1](); if (!s) return olmadi(y[3] || 'Açık bir fiş kartı yok. Önce fatura ya da XML yükle.', BILGI); const k = s.closest('details'); if (k) k.open = true;
    const e = S.secenekBul(metin, secilir(s)); if (!e) return olmadi(`"${metin}" seçeneklerde yok. Örnek: ${secilir(s).slice(0, 3).join(', ')}.`, BILGI); if (e.cok) return olmadi(`Birden çok seçenek uyuyor: ${e.cok.slice(0, 4).join(', ')}.`, BILGI);
    return sec(s, [...s.options].find((o) => yazi(o) === e.ad).value, y[2]);
  }

  /* ---------- Şirket, model, ayar, not ---------- */
  const sirketler = () => [...$('profileSelect').options].map((o) => o.value).filter(Boolean);
  // Kayıt ancak diske yazıldığı doğrulanırsa başarılı sayılır: "kaydet ve kapat" yazılmamış veriyle kapanmaz
  async function diske() { flushAllPendingSaves(); const d = await refreshHealth(true); return !!d && !d.readOnly && !d.writeFailed && !d.pending; }
  async function sirketKaydet(ad) {
    const g = $('companyName'); let isim = ad || g.value.trim() || (activeCompanyKey !== 'Genel' ? activeCompanyKey : ''); if (!isim) return olmadi('Şirket adını da söyle: "Kaya Tekstil şirketini kaydet".', BILGI); if (!veri.validKey(isim)) return olmadi('Geçersiz şirket adı.');
    const e = S.sirketBul(isim, sirketler()); if (e && e.tam) isim = e.ad; if (g.value.trim() !== isim) { g.value = isim; degisti(g, 'input'); } // alan değişince önceki şirketin ilanı ve adresleri taşınmaz
    if ($('jdText').value.trim()) { const r = tikla('saveProfileBtn'); if (!r.ok) return r; } else { // ilansız kayıt: Ayarlar'daki "Kaydet" gibi şirket hafızası açılır
      flushSpokenSave(); saveCompanyProfile(isim, {}); store.set('lastCompany', isim); if (isim !== activeCompanyKey) { loadCompanyHistory(isim); fillCompanyFields(isim); } loadProfiles(); updateMemoryBadge();
    }
    const kayitli = sirketler().includes(isim) && activeCompanyKey === isim; return await diske() && kayitli ? ok(`Şirket kaydedildi: ${isim}.`) : olmadi(`${isim} diske kaydedilemedi.`);
  }
  function sirketSec(ad) {
    const l = sirketler(); const e = S.sirketBul(ad, l); if (!e) return olmadi(`"${ad}" kayıtlı değil.${l.length ? ` Kayıtlılar: ${l.slice(0, 4).join(', ')}${l.length > 4 ? '...' : ''}.` : ''}`); if (e.cok) return olmadi(`Birden çok şirket uyuyor: ${e.cok.slice(0, 4).join(', ')}. Tam adını söyle.`, BILGI);
    if (activeCompanyKey === e.ad) return ok(`${e.ad} zaten seçili.`, BILGI); const r = sec('profileSelect', e.ad); return activeCompanyKey === e.ad ? r : olmadi(`${e.ad} seçilemedi.`);
  }
  function sirketGenel() { const s = $('profileSelect'); s.value = ''; izle(() => degisti(s)); return activeCompanyKey === 'Genel' ? ok('Şirket seçimi kaldırıldı.') : olmadi('Şirket seçimi kaldırılamadı.'); }
  function sirketSil(ad) {
    const e = S.sirketBul(ad, sirketler()); if (!e || !e.tam) return olmadi(`"${ad}" adıyla kayıtlı şirket yok; silmek için tam adını söyle.`, BILGI); const s = $('profileSelect'); const once = s.value; s.value = e.ad; const b = $('delProfileBtn'); izle(() => { if (b.dataset.armed !== '1') b.click(); b.click(); });
    if (sirketler().includes(e.ad)) { s.value = once; return olmadi(`${e.ad} silinemedi.`); } return ok(`Şirket silindi: ${e.ad}.`);
  }
  async function model(ad) { if (ad) return sec('gmModelPreset', ad, 'Model'); const r = await panel('ayarlar', true); if (r.ok) isaretle($('gmModelPreset')); return ok('Hangi model? "Modeli Helium yap", "Neon yap" ya da "Flash yap" de.', BILGI); }
  const AYAR = { spec: ['specChk', 'Ön cevap'], takip: ['takipChk', 'Takip sorusu tahmini'], yanki: ['echoChk', 'Yankı koruması'], sektor: ['sectorCtxChk', 'Sektör bağlamı'], kirp: ['studyoOto', 'Kırpınca hemen çöz'], uyan: [mobil ? 'sesliKomutChk' : 'uyandirmaChk', mobil ? 'Sesli komut' : 'Sesli uyandırma'] };
  function ayar(ad, ac) {
    const [id, etiket] = AYAR[ad]; const e = $(id); if (!e || e.disabled) return olmadi(ad === 'sektor' ? 'Önce bir şirket seç.' : `${etiket} şu an kullanılamıyor.`, BILGI); if (e.checked !== ac) izle(() => e.click());
    return e.checked === ac ? ok(`${etiket} ${ac ? 'açık' : 'kapalı'}.${ad === 'uyan' && !ac ? ' Yeniden açmak için Ayarlar’ı kullan.' : ''}`) : olmadi(`${etiket} değiştirilemedi.`);
  }
  function hassasiyet(has, yon = 0) { const l = ['dusuk', 'orta', 'yuksek']; const v = has || l[l.indexOf($('uyandirmaHas').value) + yon]; return v ? sec('uyandirmaHas', v) : ok(`Hassasiyet zaten en ${yon > 0 ? 'yüksek' : 'düşük'} kademede.`, BILGI); }
  async function ayarKaydet() { const r = tikla('saveSettings'); if (!r.ok) return r; return await diske() ? ok('Ayarlar kaydedildi.') : olmadi('Disk kaydı doğrulanamadı. Ayarlar bu oturumda geçerli.'); }
  async function ayarDugmesi(id, { panelsiz = false, ...x } = {}) { if (!panelsiz) { const b = $(id); if (x.gorunur && b.style.display === 'none') return olmadi(x.yok, BILGI); const r = await panel('ayarlar', true); if (!r.ok) return r; b.scrollIntoView({ block: 'center' }); } return tikla(id, x); }
  async function sektorProfili() { const r = await panel('ayarlar', true); if (!r.ok) return r; return tikla([...$('settings').querySelectorAll('button')].find((b) => yazi(b) === 'Profili Yenile'), { yok: 'Önce bir şirket seç.', mesaj: 'Sektör profili hazırlanıyor.' }); }
  async function duzeltmeler(ac) { const acik = () => $('editsList').style.display !== 'none'; if (ac) { const r = await panel('ayarlar', true); if (!r.ok) return r; } if (acik() !== ac) $('editsToggleBtn').click(); if (ac) $('editsList').scrollIntoView({ block: 'center' }); return ok(`Kayıtlı düzeltmeler ${ac ? 'gösteriliyor' : 'gizlendi'}.`); }
  async function notAl(metin) {
    if (!metin) { const r = await panel('notlar', true); return r.ok ? ok('Notu yaz ya da "not al ..." diye söyle.', BILGI) : r; }
    const e = $('cheatNotes'); e.value = e.value.trim() ? `${e.value.trimEnd()}\n${metin}` : metin; degisti(e, 'input'); return await diske() ? ok(`Not alındı: ${metin.slice(0, 60)}${metin.length > 60 ? '...' : ''}`) : olmadi('Not diske kaydedilemedi.');
  }
  async function pencere(ad, deger, mesaj) { await pencereIs(ad, deger); return ok(mesaj); }
  async function kaydet() { return await diske() ? ok('Değişiklikler kaydedildi.') : olmadi('Disk kaydı doğrulanamadı.'); }
  async function yenile() { await diske().catch(() => false); stopListening(); bridge.send('reload-app'); return ok('Uygulama yenileniyor.'); }
  async function cik() { await diske().catch(() => false); stopListening(); bridge.send('quit-app'); return ok('Uygulama kapanıyor.'); }

  /* ---------- Çalıştırma ve onay ---------- */
  const ONAY_MS = 15000; const TEKRAR_MS = 4000; let no = 0; let onayBekler = null; let son = { imza: '', kaynak: '', an: 0 };
  async function yurut(adimlar, onayli = false) {
    if (!adimlar.every((x) => x.id === 'onayla' || x.id === 'vazgec')) onayBekler = null; const bu = ++no; const l = []; const yaz = (x) => x.map((y) => y.mesaj.replace(/\.$/, '')).join(' · ');
    const r = await S.zincir(adimlar, u, { onayli, gecerli: () => bu === no, bildir: (b) => {
      const once = b.ok && b.tur !== 'err' ? [] : l.filter((x) => x.adim < b.adim); l.push(b); bildir({ ...b, mesaj: `${once.length ? `${yaz(once)} · ` : ''}${b.mesaj}` }); // yarıda kalan zincirde yapılan adımlar da görünür
    } });
    if (r.onay) { onayBekler = { adimlar: r.onay, son: Date.now() + ONAY_MS }; if (isListening && av === null) bekle = { rol: sonRol, son: Date.now() + ONAY_MS, metin: '' }; } else if (r.ok && r.yapilan.length > 1) bildir({ mesaj: yaz(l), tur: 'ok' });
    return r;
  }
  async function onayla(evet) {
    const b = onayBekler; onayBekler = null; if (b && Date.now() < b.son) { if (!evet) return ok('Vazgeçildi.', BILGI); await yurut(b.adimlar, true); return ok(); }
    const y = $('yedekApplyBtn'); if (y && y.isConnected && acikMi('ayarlar')) return evet ? tikla(y, { mesaj: 'Yedek içe aktarılıyor.' }) : tikla(y.nextElementSibling, { mesaj: 'İçe aktarmadan vazgeçildi.' });
    return ok(evet ? 'Onay bekleyen işlem yok.' : '', BILGI);
  }
  async function calistir(metin, kaynak) {
    const r = S.coz(metin); if (!r || !r.adimlar) { bildir({ mesaj: r ? (r.hata || r.yok.mesaj) : 'Bu komutu tanımadım. "Komutları göster" de.', tur: r && r.hata ? 'err' : 'info' }); return { ok: false }; }
    const imza = JSON.stringify(r.adimlar); if (imza === son.imza && kaynak !== son.kaynak && Date.now() - son.an < TEKRAR_MS) return { ok: true, tekrar: true }; // aynı söz hem Dinle hattında hem rehberde duyuldu
    son = { imza, kaynak, an: Date.now() }; return yurut(r.adimlar);
  }
  const u = { ortam: mobil ? 'pwa' : 'masaustu', dinliyor: () => isListening || isStarting, tikla, sec, anahtar, panel, kapat, dinle, kanal, dil, hiz, cevapla, ekranTara, kurtarma, kart, cevir, dondur, duzenleme, takip, durdur, sohbetTemizle, kaydir, uc, opaklik, yazi: yaziBoyu, dosya, fatura, arac, bolum, form, alan, kvOran, kalem, beyanname, beyanSifir, belge, oneri, kalemCikar, donem, studyo, indir, fisHesapla, fisKopyala, prova, referans, plan, planMadde, vaka, metinSec, sirketKaydet, sirketSec, sirketGenel, sirketSil, model, ayar, hassasiyet, ayarKaydet, ayarDugmesi, sektorProfili, duzeltmeler, notAl, pencere, kaydet, yenile, cik, onayla };
  if (!mobil) bridge.on('sesli-komut', (m) => { if (typeof m === 'string') calistir(m, 'rehber'); });

  /* ---------- Dinle açıkken: "Hey Copilot ..." sözü transkriptten ayrılır ---------- */
  const BEKLE_MS = 8000; const PARCA_MS = 1500; const MESGUL_MS = 20000; const KISA_SOZ = 12;
  let av = null;      // { metin }: söz duyuldu, cümlenin kalanı bekleniyor
  let bekle = null;   // { rol, son, metin }: yalnız "Hey Copilot" dendi ya da onay soruldu; sıradaki söz komuttur
  let duyuldu = false; let sonRol = 'candidate'; let saat = null; let mesgul = 0;
  const acik = () => (mobil ? store.get('sesliKomut', true) !== false : store.get('uyandirma', false) === true);
  // Görüşmecinin ayrı kanalı hiçbir zaman komut vermez; tek mikrofonda (ve telefonda) o kanal kullanıcının da sesidir
  const benimKanal = (rol) => rol === 'candidate' || pipelines.interviewer?.sourceKind === 'mic';
  const kur = (ms) => { clearTimeout(saat); saat = setTimeout(() => { if (av) soylendi(); }, ms); };
  const rehbere = (soz) => bridge.send('uyandirma-tetik', channelHandles[sonRol]?.lang === 'en' ? '' : soz); // İngilizce hattın Türkçe dökümüne güvenilmez: rehber Türkçe dinler
  function soylendi() {
    const s = UYANDIRMA.at(av.metin).trim(); av = null; clearTimeout(saat); if (!isListening) return;
    if (!/[\p{L}\p{N}]/u.test(s)) { bekle = { rol: sonRol, son: Date.now() + BEKLE_MS, metin: '' }; if (mobil) bildir({ mesaj: 'Dinliyorum, komutu söyle.', tur: 'info' }); else rehbere(''); return; }
    const r = S.coz(s); if (mobil || (r && !r.hata)) calistir(s, 'aday'); else rehbere(s); // uygulamanın komutu değilse Ekran Rehberi'nin masaüstü komutudur
  }
  // "Hey Copilot" dendikten sonraki söz komuttur; Ekran Rehberi dinlerken söylenen söz ise rehberindir (yalnız akıştan ayrılır, burada çalıştırılmaz).
  // Uzun konuşma ve gerçek soru her durumda normal akışına döner: görüşmecinin sorusu kaybolmaz
  function sonrakiSoz(rol, metin, kesin, bitti) {
    const simdi = Date.now(); let b = bekle && bekle.rol === rol && simdi < bekle.son ? bekle : null;
    if (!b && mesgul && simdi - mesgul < MESGUL_MS) b = { rol, son: mesgul + MESGUL_MS, metin: '', rehberin: true };
    bekle = b; if (!b || (!metin.trim() && !(bitti && b.metin))) return metin;
    if (!kesin) { b.son = Math.max(b.son, simdi + 4000); return null; }
    b.metin = `${b.metin} ${metin}`.trim(); if (!bitti) return null;
    const s = b.metin; bekle = null;
    if (!b.rehberin && S.coz(s)) { calistir(s, 'aday'); pencereIs('rehber').catch(() => {}); return null; }
    if (s.split(/\s+/).length > KISA_SOZ || (rol === 'interviewer' && NLP.isRealQuestion(s))) return s;
    if (mobil) calistir(s, 'aday'); return null;
  }
  // → konuşma akışına girecek metin | null (tamamı komut). Görüşmecinin sesi hoparlörden mikrofona sızdıysa komut sayılmaz
  window.sesliKomutAyir = (rol, data, metin) => {
    if (!acik() || !benimKanal(rol)) return metin; const kesin = !!data.is_final; const bitti = kesin && data.speech_final !== false;
    if (av) { if (kesin) av.metin = `${av.metin} ${metin}`; if (bitti) soylendi(); else kur(kesin ? PARCA_MS : BEKLE_MS); return null; }
    const y = metin.trim() ? UYANDIRMA.ayir(metin) : null;
    if (!y || (rol === 'candidate' && (candidateIsLeak(metin) || window.uyandirmaSizdi?.()))) { if (kesin) duyuldu = false; return y ? metin : sonrakiSoz(rol, metin, kesin, bitti); }
    sonRol = rol; if (!y.once) { if (rol === 'interviewer') latestInterimText = ''; else candidateLiveText = ''; } // "hey" ara metni ekranda kalmasın
    if (!kesin) { if (!duyuldu) { duyuldu = true; bildir({ mesaj: 'Komut dinleniyor...', tur: 'info' }); renderTranscript(); } return y.once || null; } // karar kesin metinde verilir
    duyuldu = false; bekle = null; av = { metin: y.sonra }; if (bitti) soylendi(); else kur(PARCA_MS); return y.once || null;
  };
  if (!mobil) bridge.on('uyandirma-olay', (o) => { if (o && typeof o.mesgul === 'boolean') mesgul = o.mesgul ? Date.now() : 0; });

  /* ---------- Komut listesi: kayıt defterinden üretilir ---------- */
  const liste = $('komutPanel');
  const el = (t, c, m) => { const e = document.createElement(t); if (c) e.className = c; if (m) e.textContent = m; return e; };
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
