'use strict';
/* ============================================================
 * Copilot PRO — Sesli komut sözlüğü (Ekran Rehberi)
 * Tamamen yereldir: ağ, model ve ekran görüntüsü kullanmaz; söz anında sabit bir eyleme çevrilir.
 * Çıkan plan yine desktop_agent.js'teki kapıdan (otomatik / onay / yasak) geçer.
 * Buradan hiçbir zaman çıkmayanlar: tıklama, dosya/klasör silme, gönderme, ödeme, onaylama, kabuk komutu, kayıt defteri.
 * ============================================================ */

const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u', '’': "'", '‘': "'", '`': "'", '´': "'", '\u00a0': ' ' };
// Harf harf katlama: uzunluk değişmez. Katlanmış metinde bulunan yer özgün metinde de aynıdır; arama sözü bozulmadan alınır.
function katla(s) {
  let o = '';
  for (let i = 0; i < s.length; i++) { const k = s[i].toLocaleLowerCase('tr-TR'); const c = k.length === 1 ? k : s[i]; o += FOLD[c] || c; }
  return o;
}

/* ---------- Site sözlüğü (yalnız https; ara: arama adresi, sonuna yalnız kullanıcının söylediği söz eklenir) ---------- */
const SITE = [
  { ad: ['google', 'tarayici', 'internet tarayicisi', 'internet'], url: 'https://www.google.com', ara: 'https://www.google.com/search?q=' },
  { ad: ['youtube', 'you tube', 'yutup', 'yutub'], url: 'https://www.youtube.com', ara: 'https://www.youtube.com/results?search_query=', video: true },
  { ad: ['twitter', 'x', 'iks', 'x twitter', 'twitter x', 'tvitir', 'tivitir'], url: 'https://x.com', ara: 'https://x.com/search?q=' },
  { ad: ['linkedin', 'linked in', 'linkdin'], url: 'https://www.linkedin.com', ara: 'https://www.linkedin.com/search/results/all/?keywords=' },
  { ad: ['gmail', 'g mail', 'google mail'], url: 'https://mail.google.com' },
  { ad: ['whatsapp web', 'whats app web', 'watsap web', 'vatsap web'], url: 'https://web.whatsapp.com' },
  { ad: ['instagram'], url: 'https://www.instagram.com' },
  { ad: ['facebook'], url: 'https://www.facebook.com' },
  { ad: ['google haritalar', 'google harita', 'haritalar', 'google maps'], url: 'https://www.google.com/maps', ara: 'https://www.google.com/maps/search/' },
  { ad: ['google drive'], url: 'https://drive.google.com' },
  { ad: ['google takvim'], url: 'https://calendar.google.com' },
  { ad: ['google ceviri', 'google translate'], url: 'https://translate.google.com' },
  { ad: ['google meet'], url: 'https://meet.google.com' },
  { ad: ['vikipedi', 'wikipedia'], url: 'https://tr.wikipedia.org', ara: 'https://tr.wikipedia.org/w/index.php?search=' },
  { ad: ['chatgpt', 'chat gpt', 'cetcipiti'], url: 'https://chatgpt.com' },
  { ad: ['gemini'], url: 'https://gemini.google.com' },
  { ad: ['netflix'], url: 'https://www.netflix.com' },
  { ad: ['trendyol'], url: 'https://www.trendyol.com', ara: 'https://www.trendyol.com/sr?q=' },
  { ad: ['hepsiburada', 'hepsi burada'], url: 'https://www.hepsiburada.com', ara: 'https://www.hepsiburada.com/ara?q=' },
  { ad: ['sahibinden'], url: 'https://www.sahibinden.com' },
  { ad: ['amazon'], url: 'https://www.amazon.com.tr', ara: 'https://www.amazon.com.tr/s?k=' },
  // Kamu ve meslek siteleri
  { ad: ['gib', 'gelir idaresi', 'gelir idaresi baskanligi'], url: 'https://www.gib.gov.tr' },
  { ad: ['interaktif vergi dairesi', 'dijital vergi dairesi', 'internet vergi dairesi', 'gib interaktif vergi dairesi', 'gib dijital vergi dairesi', 'vergi dairesi', 'e beyanname', 'ebeyanname'], url: 'https://dijital.gib.gov.tr' }, // interaktif vergi dairesi, internet vergi dairesi ve e-Beyanname girişi buraya taşındı
  { ad: ['e defter', 'edefter', 'e defter portali', 'gib e defter'], url: 'https://edefter.gib.gov.tr/global/login' },
  { ad: ['defter beyan', 'defter beyan sistemi'], url: 'https://www.defterbeyan.gov.tr' },
  { ad: ['e belge', 'e belge portali', 'gib portal', 'gib portali', 'e fatura', 'efatura', 'e fatura portali'], url: 'https://ebelge.gib.gov.tr' },
  { ad: ['e arsiv portal', 'e arsiv portali'], url: 'https://earsivportal.efatura.gov.tr' },
  { ad: ['tcmb kurlari', 'tcmb kurlar', 'tcmb kuru', 'tcmb doviz kurlari', 'merkez bankasi kurlari', 'merkez bankasi doviz kurlari', 'doviz kurlari', 'doviz kuru', 'gunluk kurlar', 'tcmb kur', 'dolar kuru', 'euro kuru'], goster: true, url: 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Doviz+Kurlari/Gosterge+Niteligindeki+Merkez+Bankasi+Kurlarii' },
  { ad: ['tcmb', 'merkez bankasi'], url: 'https://www.tcmb.gov.tr' },
  { ad: ['resmi gazete'], url: 'https://www.resmigazete.gov.tr' },
  { ad: ['mevzuat', 'mevzuat bilgi sistemi'], url: 'https://www.mevzuat.gov.tr' },
  { ad: ['sgk'], url: 'https://www.sgk.gov.tr' },
  { ad: ['iskur'], url: 'https://www.iskur.gov.tr' },
  { ad: ['e devlet', 'edevlet'], url: 'https://www.turkiye.gov.tr' },
  { ad: ['turmob'], url: 'https://www.turmob.org.tr' },
  { ad: ['ismmmo'], url: 'https://www.ismmmo.org.tr' },
  { ad: ['kgk'], url: 'https://www.kgk.gov.tr' },
  { ad: ['kap', 'kamuyu aydinlatma platformu'], tam: true, url: 'https://www.kap.org.tr' }, // tam: ek almadan ("kapı aç" KAP değildir)
  { ad: ['epias'], url: 'https://www.epias.com.tr' },
  { ad: ['kariyer net'], url: 'https://www.kariyer.net' },
  { ad: ['indeed'], url: 'https://tr.indeed.com' },
  { ad: ['yenibiris', 'yeni bir is', 'yeni biris'], url: 'https://www.yenibiris.com' },
  { ad: ['secretcv', 'secret cv'], url: 'https://www.secretcv.com' }
];
// Programı kurulu değilse tarayıcıdaki sürümü açılır
const PROGRAM_SITESI = { whatsapp: 'https://web.whatsapp.com', spotify: 'https://open.spotify.com', teams: 'https://teams.microsoft.com' };

const TUM_AD = SITE.flatMap((s) => s.ad.map((a) => [a, s])).sort((a, b) => b[0].length - a[0].length);
const kacis = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const AD = TUM_AD.map(([a]) => kacis(a).replace(/ /g, '[ -]')).join('|');
const siteOf = (ad) => { const n = ad.replace(/-/g, ' '); const x = TUM_AD.find(([a]) => a === n); return x ? x[1] : null; };

/* ---------- Söz hazırlığı ---------- */
const BAS = /^(?:(?:lutfen|hadi|haydi|simdi|bana|hey|tamam|peki|rehber|o zaman)[ ,]+)+/;
const SON = /(?:[ ,]+(?:lutfen|hemen|simdi|bir zahmet|olur mu))+$/;
const SEKMEDE = /(?:^| )(?:yeni|baska|ayri)(?: bir)? sekmede (?=.)/; // tarayıcı adresi zaten yeni sekmede açar
function soz(komut) {
  let ham = String(komut || '').normalize('NFC').replace(/\s+/g, ' ').trim().replace(/[.!?…,;:]+$/, '').trim().slice(0, 600);
  let h = katla(ham);
  const b = h.match(BAS); if (b) { ham = ham.slice(b[0].length); h = h.slice(b[0].length); }
  const s = h.match(SON); if (s) { ham = ham.slice(0, -s[0].length); h = h.slice(0, -s[0].length); }
  const y = h.match(SEKMEDE); if (y) { const [bas, son] = [y.index, y.index + y[0].length]; const ara = bas ? ' ' : ''; ham = ham.slice(0, bas) + ara + ham.slice(son); h = h.slice(0, bas) + ara + h.slice(son); }
  return { ham, h, n: h.replace(/[^a-z0-9%]+/g, ' ').trim() };
}

/* ---------- Site açma ve arama ---------- */
const DE = "(?:[ ']?(?:da|de|ta|te|dan|den|tan|ten)| (?:uzerinden|uzerinde|icinde|sitesinde|sayfasinda))"; // YouTube'da, youtubeda, youtube da, Google üzerinden
const ARA = 'ara|arat|arar misin|aratir misin|arasana|arama yap|arastir|bul|bulur musun';
const IZLE = 'ac|acar misin|izle|oynat|cal|goster|dinle'; const BAK = 'bak|bakar misin|bakalim';
const TARAYICI = `(?:(chrome|edge|firefox)${DE} )?`;
const KALIP = [ // [desen, sorgu grubu, site grubu, fiil grubu]
  [new RegExp(`^${TARAYICI}(${AD})${DE} (?:ara|arat|arama yap) ?[:,-]? (.+)$`, 'd'), 3, 2, 0],
  [new RegExp(`^${TARAYICI}(${AD})${DE} (.+?) (?:diye )?(${ARA}|${BAK}|${IZLE})$`, 'd'), 3, 2, 4],
  [new RegExp(`^${TARAYICI}(${AD})(?:'?[a-z]{1,3})? (?:ac|acip|acarak|gir|girip)(?: ve| sonra| ardindan)*(?: orada| oradan| icinde)? (.+?) (?:diye )?(${ARA}|${IZLE})$`, 'd'), 3, 2, 4],
  [new RegExp(`^()(.+?) (?:diye )?(${AD})${DE} (${ARA})$`, 'd'), 2, 3, 4],
  [new RegExp(`^()(?:internette|internetten|internet uzerinden|webde|web'de|nette|tarayicida) (.+?) (?:diye )?(${ARA})$`, 'd'), 2, -1, 3],
  [new RegExp(`^()(.+?) (?:diye )?(?:internette|internetten|webde|web'de|nette) (${ARA})$`, 'd'), 2, -1, 3]
];
const ISARET = /^(?:bunu|sunu|onu|bu|su|o|bunlari|sunlari|ekrandakini|birsey|bir sey|sey)$/;
const SIRA = /^(?:bu|su|o|ilk|birinci|ikinci|ucuncu|son|sonraki|onceki|siradaki|ustteki|alttaki|sagdaki|soldaki|yeni|bir)(?: |$)/; // "YouTube'da ilk videoyu aç": ekrana bakmak gerekir

// → { url, tarayici } | null. Adres yalnız sabit arama adresi + kullanıcının kendi sözüdür.
function arama(komut) {
  const { ham, h } = soz(komut);
  for (const [re, q, s, f] of KALIP) {
    const m = re.exec(h); if (!m) continue;
    const site = s < 0 ? SITE[0] : siteOf(m[s]); if (!site || !site.ara) continue;
    const fiil = f ? m[f] : 'ara'; const aramaMi = new RegExp(`^(?:${ARA})$`).test(fiil);
    if (!aramaMi && !site.video && !new RegExp(`^(?:${BAK})$`).test(fiil)) continue;
    const [a, b] = m.indices[q]; const soru = ham.slice(a, b).replace(/^["'“”‘’\s]+|["'“”‘’\s,:;-]+$/g, '').replace(/['’](?:[yn]?[ıiuü])$/i, '').slice(0, 200).trim(); const k = katla(soru); // "KPMG'yi ara" → KPMG
    if (!soru || ISARET.test(k) || (!aramaMi && SIRA.test(k))) continue;
    return { url: new URL(site.ara + encodeURIComponent(soru)).href, tarayici: m[1] || '' };
  }
  return null;
}

const EKLER = ['', 'i', 'u', 'a', 'e', 'yi', 'yu', 'ya', 'ye', 'ni', 'nu', 'na', 'ne', 'in', 'un', 'nin', 'nun', 'yin', 'yun'];
function siteBul(ham) {
  let n = katla(String(ham || '')).replace(/'[a-z]{1,4}(?= |$)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  for (let i = 0; i < 2; i++) n = n.replace(/ (?:web sitesini|web sitesine|web sitesi|internet sitesini|internet sitesine|sitesini|sitesine|sitesi|sayfasini|sayfasina|sayfasi|uygulamasini|uygulamasina|uygulamasi|adresini|adresine|hesabimi|hesabima)$/, '');
  for (const e of EKLER) { if (e && !n.endsWith(e)) continue; const k = e ? n.slice(0, -e.length).trim() : n; const s = k && siteOf(k); if (s && !(e && s.tam)) return s; }
  return null;
}
const AC = 'ac|acar misin|acabilir misin|acsana|aciver|acin|acalim';
const GIT = `${AC}|git|gir|gidelim|girelim|gider misin|girer misin|bak|bakalim|bakar misin`;
const UZANTI = 'com|net|org|gov|edu|tr|io|ai|app|dev|info|biz|co|eu|de|uk';
const ADRES_RE = new RegExp(`^([a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:${UZANTI})(?:\\.tr)?)(?:'?[a-z]{1,3})?$`);
const AC_RE = new RegExp(`^${TARAYICI}(.{1,60}?) (?:${GIT}|(goster|goster misin))$`);
const SITESI = new RegExp(`^${TARAYICI}(.{2,60}?)(?:'[a-z]{1,4})?(?: (?:web|internet|resmi))* (?:sitesi|sitesini|sitesine) (?:${GIT})$`, 'd');
function siteAc(komut) {
  const { ham, h } = soz(komut); const m = AC_RE.exec(h.replace(/ nokta /g, '.')); if (!m) return null;
  const s = siteBul(m[2]); if (m[3]) return s && s.goster ? { url: s.url, tarayici: m[1] || '' } : null; // "göster" ekranda işaretlemedir; yalnız "kurları göster" sayfa açar
  if (s) return { url: s.url, tarayici: m[1] || '' };
  // Alan adı söylendiyse: "trendyol.com'u aç", "trendyol nokta com aç"
  const a = m[2].replace(/^www\./, '').match(ADRES_RE);
  if (a) return { url: `https://${a[1]}`, tarayici: m[1] || '' };
  // "Vakıfbank sitesini aç": adresi bilinmeyen site tahmin edilmez (sahte adres riski), Google'da aranır
  const b = SITESI.exec(h); if (!b) return null; const ad = ham.slice(...b.indices[2]).trim(); const k = katla(ad);
  return ISARET.test(k) || SIRA.test(k) || /^(?:resmi|web|internet|kendi)$/.test(k) ? null : { url: SITE[0].ara + encodeURIComponent(ad), tarayici: b[1] || '' };
}

// Kullanıcının bu sözle andığı alan adları (www. hariç, TAM ad): adını söylediği sözlük siteleri ve açıkça yazdığı/söylediği adresler.
// Modelin ürettiği adres yalnız bunlardan biriyse onaysız açılır; "arabayı aç" ara.com'u, "Trendyol'u aç" trendyol.evil.com'u andırmaz.
const alan = (url) => new URL(url).hostname.replace(/^www\./, '');
const AD_EKI = [...EKLER, 'da', 'de', 'ta', 'te', 'dan', 'den', 'tan', 'ten'];
const YAZILAN = new RegExp(`^(?:https?://)?(?:www\\.)?((?:[a-z0-9-]+\\.)+(?:${UZANTI}))(?![a-z0-9.-])`);
function anilanAlanlar(komut) {
  const h = katla(String(komut || '').slice(0, 600)).replace(/\s+/g, ' '); const n = ` ${h.replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const gecer = (ad, tam) => ad.length >= 3 && (tam ? [''] : AD_EKI).some((e) => n.includes(` ${ad}${e} `));
  const l = new Set(TUM_AD.filter(([ad, s]) => gecer(ad, s.tam)).map(([, s]) => alan(s.url)));
  Object.entries(PROGRAM_SITESI).forEach(([ad, url]) => { if (gecer(ad)) l.add(alan(url)); });
  h.replace(/ nokta /g, '.').split(/[\s"(<]+/).forEach((x) => { const a = !x.includes('@') && YAZILAN.exec(x.replace(/[.!?,;:]+$/, '')); if (a) l.add(a[1]); }); // e-posta adresi site sayılmaz
  return l;
}

/* ---------- Pencere, sekme, ses, kaydırma, kısayol: tam cümle eşleşmesi ---------- */
const ON = '(?:(?:bu|su|aktif|ondeki|acik) )?';
const NAZIK = '(?:[aeiu]?r m[iu]s[iu]n|sana|sene)?';
const AZ = '(?:biraz|azicik|birazcik|hafif|hafifce|az)(?: daha)?'; const COK = '(?:cok|iyice|epey|epeyce|bayagi|fazla)';
const miktar = (n, az, orta, cok) => (new RegExp(`(?:^| )${AZ}(?: |$)`).test(n) ? az : new RegExp(`(?:^| )${COK}(?: |$)`).test(n) ? cok : orta);
const W = (islem, pencere) => ({ eylem: 'window_action', islem, ...(pencere ? { pencere } : {}) });
const T = (islem) => ({ eylem: 'tab_action', islem });
const S = (islem, kez = 1) => ({ eylem: 'sound', islem, kez });
const K = (...tuslar) => ({ eylem: 'hotkey', tuslar });
const PEN = '(?:(?:pencereyi|pencere|uygulamayi|programi|ekrani) )';
const SESI = '(?:(?:bilgisayarin|sistemin|sistem) )?(?:sesi|ses|sesini|ses seviyesini|ses duzeyini)';
const KAPANIR = 'excel|word|chrome|edge|firefox|outlook|powerpoint|spotify|teams|zoom|whatsapp|not defteri|hesap makinesi';
// "yüzde elli" → "yuzde 50": ses düzeyi yazıyla söylenmiş olabilir
const ONLUK = { on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90, yuz: 100 }; const BIRLIK = { bir: 1, iki: 2, uc: 3, dort: 4, dord: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const ONLUK_RE = new RegExp(`(^| )(sifir|${Object.keys(ONLUK).join('|')})(?: (${Object.keys(BIRLIK).join('|')}))?(?:e|a|ye|ya)?(?= |$)`, 'g');
const rakamla = (n) => n.replace(ONLUK_RE, (_, bos, o, b) => `${bos}${(ONLUK[o] || 0) + (b ? BIRLIK[b] : 0)}`);
const KURAL = [
  // Sekme (yalnız tarayıcıda çalışır)
  [`(?:yeni|bos)(?: bir)? sekme(?: ac${NAZIK})?|sekme ac${NAZIK}`, () => T('new')],
  [`(?:(?:son )?(?:kapatilan|kapanan|kapattigim)|son) sekmeyi (?:geri |yeniden |tekrar )?(?:ac|getir)`, () => T('reopen')],
  [`${ON}(?:sekmeyi|sekme|sayfayi|siteyi) kapat${NAZIK}|kapat (?:sekmeyi|sayfayi|siteyi)`, () => T('close')],
  ['(?:bir )?(?:sonraki|diger|obur|siradaki|sagdaki) sekme(?:ye)?(?: gec| git| ac)?|sekme(?:yi)? degistir', () => T('next')],
  ['(?:bir )?(?:onceki|soldaki) sekme(?:ye)?(?: gec| git| don| ac)?', () => T('prev')],
  ['(?:bir )?(?:sayfa )?geri(?: git| gel| don| cik)?|onceki sayfaya (?:don|git|gec)', () => T('back')],
  ['(?:bir )?(?:sayfa )?ileri(?: git| gel)?', () => T('forward')],
  [`(?:(?:bu |su )?(?:sayfayi|siteyi|sekmeyi|ekrani) )?(?:yenile${NAZIK}|yeniden yukle|tekrar yukle)`, () => T('reload')],
  // Pencere
  [`${ON}${PEN}?(?:kucult${NAZIK}|simge durumuna (?:kucult|al|getir)|asagi al|gorev cubuguna (?:indir|al|kucult))`, () => W('minimize')],
  [`tam ekrandan cik|${ON}(?:pencereyi|pencere) (?:geri yukle|eski haline getir|eski boyutuna getir|onceki boyutuna getir|normal yap|normale dondur)`, () => W('restore')],
  [`${ON}${PEN}?(?:buyut${NAZIK}|tam ekran(?: yap${NAZIK}| ac| olsun)?|ekrani kapla|tam ekrana al)`, () => W('maximize')],
  [`${ON}(?:pencereyi|uygulamayi|programi) kapat${NAZIK}`, () => W('close')],
  ['(?:baska|diger|obur|sonraki|onceki|bir onceki)(?: bir)? pencere(?:ye)?(?: gec| git| don)?|pencere(?:yi)? degistir|pencereler arasinda gec|alt tab(?: yap)?', () => W('next')],
  [`(${KAPANIR})(?: ?(?:i|u|yi|yu|ni|nu))? (?:programini |uygulamasini |penceresini )?kapat${NAZIK}`, (m) => W('close', m[1])], // onay ister
  // Ses ve medya
  [`${SESI} (?:sonuna kadar|tamamen|sonuna dek) (?:ac|yukselt)`, () => S('up', 50)],
  [`${SESI} (?:(?:sonuna kadar|tamamen|sonuna dek) (?:kis|azalt)|en (?:aza|dusuge) (?:indir|al|kis))`, () => S('down', 50)],
  [`${SESI} (?:yuzde |%)?(\\d{1,3})(?: puan)?(?: (?:a|e|ya|ye))? (?:yap|getir|ayarla|al|olsun)`, (m) => [S('down', 50), ...(Number(m[1]) > 1 ? [S('up', Math.min(50, Math.round(Number(m[1]) / 2)))] : [])]], // önce sıfıra iner, sonra istenen düzeye çıkar
  [`${SESI}(?: (?:yuzde |%)?(\\d{1,3})(?: puan)?)?(?: (?:${AZ}|${COK}))? (?:ac${NAZIK}|yukselt|arttir|artir|yukari al)(?: (?:${AZ}|${COK}))?`, (m, n) => S('up', kademe(m[1], n))],
  [`${SESI}(?: (?:yuzde |%)?(\\d{1,3})(?: puan)?)?(?: (?:${AZ}|${COK}))? (?:kis${NAZIK}|azalt|dusur|alcalt|indir)(?: (?:${AZ}|${COK}))?`, (m, n) => S('down', kademe(m[1], n))],
  [`(?:(?:bilgisayarin|sistemin|sistem|bilgisayari|sistemi) )?(?:(?:sesi|ses|sesini) )?(?:sustur${NAZIK}|sessize al|sessiz yap|sessiz moda al)|(?:sesi|ses|sesini) (?:kapat|kapa|kes)`, () => S('mute')],
  ['sessizden cikar|sessiz moddan cikar|sesi (?:geri|yeniden|tekrar) ac', () => S('mute')],
  ['(?:muzigi|sarkiyi|videoyu|filmi|medyayi) (?:durdur|duraklat|oynat|baslat|devam ettir|cal)|(?:muzigi|sarkiyi) ac|(?:muzik|sarki) cal|(?:muzik|video|sarki) (?:durdur|duraklat|oynat|baslat)', () => S('play')],
  ['(?:sonraki|siradaki|diger|obur) (?:sarki|parca|muzik)(?:ya|yi)?(?: gec| ac| cal)?', () => S('next')],
  ['(?:onceki|bir onceki) (?:sarki|parca|muzik)(?:ya|yi)?(?: gec| don| ac| cal)?', () => S('prev')],
  // Kaydırma
  ['(?:(?:sayfanin|listenin|tablonun|belgenin) (?:en )?(?:sonuna|altina|dibine)|en (?:alta|asagi|asagiya|sona)|sayfa sonuna)(?: kadar)?(?: (?:in|git|kaydir|don))?', () => K('ctrl', 'end')],
  ['(?:(?:sayfanin|listenin|tablonun|belgenin) (?:en )?(?:basina|ustune|tepesine)|en (?:uste|yukari|yukariya|basa)|sayfa basina)(?: kadar)?(?: (?:cik|git|kaydir|don))?', () => K('ctrl', 'home')],
  [`(?:(?:bu |su )?(?:sayfayi|sayfada|ekrani|ekranda|listeyi|listede|tabloyu|tabloda) )?(?:(?:${AZ}|${COK}) )?(asagi|yukari)(?:ya)?(?: dogru)?(?: (?:${AZ}|${COK}))?(?: (?:kaydir${NAZIK}|in|cik|git|indir|kay|cek))?`, (m, n) => ({ eylem: 'scroll', yon: m[1] === 'yukari' ? 'yukari' : 'asagi', miktar: miktar(n, 2, 3, 8) })],
  // Düzenleme kısayolları (kopyala/seç/bul zararsızdır; yapıştır, geri al ve kaydet onay ister)
  ['(?:(?:bunu|sunu|secileni|seciliyi|secili alani) )?kopyala', () => K('ctrl', 'c')],
  ['(?:hepsini|tumunu|her seyi) sec', () => K('ctrl', 'a')],
  ['(?:(?:buraya|bunu) )?yapistir', () => K('ctrl', 'v')],
  ['geri al', () => K('ctrl', 'z')],
  ['yinele|ileri al', () => K('ctrl', 'y')],
  ['(?:(?:dosyayi|calismayi|kitabi) )?kaydet', () => K('ctrl', 's')],
  ['(?:sayfada|belgede|burada) (?:ara|bul)', () => K('ctrl', 'f')]
].map(([d, f]) => [new RegExp(`^(?:${d})$`), f]);
// Her ses kademesi %2'dir: "sesi 20 kıs" → 10 kademe; miktar söylenmezse %10
function kademe(yuzde, n) { const y = Number(yuzde); return y ? Math.min(50, Math.max(1, Math.round(y / 2))) : miktar(n, 2, 5, 15); }

/* ---------- Pencereye geçme: "Excel'e geç", "Chrome'a dön" ---------- */
const PROGRAM = ['excel', 'word', 'chrome', 'edge', 'firefox', 'outlook', 'powerpoint', 'spotify', 'teams', 'zoom', 'whatsapp', 'logo', 'orka', 'luca', 'sap', 'not defteri', 'hesap makinesi', 'youtube', 'gmail', 'linkedin', 'twitter'];
function pencereyeGec(komut) {
  const { ham, h } = soz(komut); const m = /^(.{2,40}?)(?:[' ](?:e|a|ye|ya|ne|na))?(?: (?:penceresine|programina|uygulamasina|ekranina))? (?:gec|don|gecer misin|gecelim)$/d.exec(h); if (!m) return null;
  let ad = ham.slice(...m.indices[1]).trim(); const k = katla(ad);
  if (/(?:^| )(?:(?:pencere|sekme|sayfa|sonraki|onceki|diger|baska|asagi|yukari|geri|ileri|satir|hucre|sutun)[a-z]*|bu|su|o|bunu|sunu|onu|buna|suna|ona|basa|sona|[a-z]{1,2}\d{1,5})(?: |$)/.test(k)) return null; // "B2'ye geç" hücredir
  const p = PROGRAM.find((x) => k === x || ['e', 'a', 'ye', 'ya', 'ne', 'na'].some((e) => k === x + e)); if (p && k !== p) ad = ad.slice(0, p.length); // "excele geç"
  return p || h.includes("'") ? W('focus', ad) : null;
}

/* ---------- Metin yazdırma: yalnız açık dikte ("şunu yaz: ...", "... diye yaz"). Her zaman onay ister ---------- */
const DIKTE = [/^(?:(?:buraya|oraya) )?(?:sunu|bunu|aynen|aynen sunu|su cumleyi|su metni) yaz(?:dir)? ?[:,]? (.+)$/d, /^yaz(?:dir)? ?: ?(.+)$/d, /^yaz,? (?!.*(?:^| )(?:hucre|kutu|alan|satir|sutun|baslik)[a-z]*(?: |$))(?!(?:saati|tatili|aylari|donemi|mevsimi) )(.+)$/d, /^(?:(?:buraya|oraya) )?(.+?) diye yaz(?:dir)?$/d, /^["“”'](.+)["“”'] yaz(?:dir)?$/d];
function dikte(komut) {
  const { ham, h } = soz(komut);
  for (const re of DIKTE) { const m = re.exec(h); if (m) { const t = ham.slice(...m.indices[1]).replace(/^["“”'\s]+|["“”'\s]+$/g, ''); if (t && !ISARET.test(katla(t))) return { eylem: 'type_text', metin: t.slice(0, 1000) }; } }
  return null;
}

const KLASOR_RE = /^(indirilenler|belgeler|belgelerim|masaustu|resimler|videolar)(?:i|u|imi|nu|ni)? (?:ac|acar misin|goster|git)$/; // "indirilenleri aç"
// Söz → ham plan (tek adım; ses düzeyi iki adım) ya da null (null: diğer yerel çözümleyici ya da model denenir)
function coz(komut) {
  const { n } = soz(komut); if (!n) return null;
  const d = dikte(komut); if (d) return [d];
  const a = arama(komut) || siteAc(komut); if (a) return [{ eylem: 'open_url', url: a.url, tarayici: a.tarayici }];
  const t = / ?ses/.test(n) ? rakamla(n) : n;
  for (const [re, f] of KURAL) { const m = re.exec(t); if (m) { const r = f(m, t); return Array.isArray(r) ? r : [r]; } }
  const k = KLASOR_RE.exec(n); if (k) return [{ eylem: 'open_folder', klasor: k[1] }];
  const p = pencereyeGec(komut); return p ? [p] : null;
}

/* ---------- "Ekrandaki faturayı işle" ailesi: belge kayıt akışını ana pencerede başlatır ---------- */
const BELGE = '(?:e )?(?:fatura|arsiv|makbuz|serbest meslek makbuz|gider pusula|smm|fis|belge|irsaliye|dekont)';
const HEDEF = '(?:excel|xlsx|logo|orka|luca|sap|program)[a-z]*(?: (?:e|a|ye|ya|dosyasi|dosyasina|tablosu|tablosuna|olarak|programina|ekranina))*';
const YAP = '(?:yap|cikar|olustur|hazirla|at|yaz|goster|soyle|ver|gir|duzenle|kes)'; const KAYDET = 'kayde[td]';
const BELGE_RE = [
  new RegExp(` ${BELGE}[a-z]* (?:(?:icin|ait|ilgili|gore) )?(?:muhasebe |yevmiye |defter )?(?:kaydini|kaydi|fisini|fisi|maddesini|kayitlarini|yevmiyesini) (?:hemen )?${YAP}`),
  new RegExp(` (?:muhasebe|yevmiye)(?: defteri)? (?:kaydini|kaydi|fisini|fisi|maddesini|maddesi|kayitlarini) (?:hemen )?${YAP}`),
  new RegExp(` (?:ekrandaki|onumdeki|acik|su|bu|sunu|gorseldeki) (?:[a-z]+ )?${BELGE}[a-z]* (?:isle|muhasebelestir|deftere (?:isle|${KAYDET})|${KAYDET}|kayda al)`),
  new RegExp(` ${BELGE}[a-z]* (?:muhasebelestir|deftere (?:isle|${KAYDET})|isle)`),
  new RegExp(` (?:fatura|makbuz)[a-z]* ${KAYDET}`),
  new RegExp(` (?:fatura|makbuz|(?:muhasebe|yevmiye) (?:kayd|fis|madde))[a-z]* ${HEDEF} (?:aktar|at|gir|isle|yaz|${KAYDET}|indir|donustur|dok|ver|cikar|hazirla)`) // "bu faturayı Excel'e aktar", "faturayı Logo'ya işle"
];
function belgeKomutu(komut) {
  const { n } = soz(komut); const m = ` ${n} `;
  if (/ (?:nasil|nedir|neden|nicin|hangi|nerede|ne zaman|ne demek|isaretle|sil|gonder|ode|onayla|iptal) /.test(m)) return null; // soru ya da işaretleme: ekrana bakılır
  if (/ (?:kaydet|isle|aktar|yap|cikar|yaz|gir|at|goster|olustur|muhasebelestir)m[ae](?:yin|yiniz)? $/.test(m)) return null; // "faturayı kaydetme"
  if (/ (?:bu|su) (?:belge|fis)[a-z]* kayde[td][a-z]* /.test(m) || !BELGE_RE.some((re) => re.test(m))) return null; // "bu belgeyi kaydet" açık programda dosya kaydetmek olabilir
  // "satıcı/tedarikçi faturası" bize gelen faturadır (alış); "satıcı olarak" ise satış tarafıdır
  const yon = / (?:satici|satis) (?:olarak|taraf[a-z]*|acisindan|gozunden) /.test(m) ? 'satis' : / (?:alis|aldigimiz|gelen|tedarikci|satici|alici|gider)[a-z]* /.test(m) ? 'alis' : / (?:satis|sattigimiz|kestigimiz|giden|duzenledigimiz|musteri)[a-z]* /.test(m) ? 'satis' : '';
  const doldur = / (?:doldur|doldurur|ekrana (?:yaz|gir)|excel (?:e|de|a) (?:yaz|gir|isle)|excele (?:yaz|gir|isle)|programa (?:yaz|gir|isle)|(?:logo|orka|luca|sap)[a-z]*(?: (?:ya|ye|a|e))? (?:yaz|gir|isle|kaydet|aktar|at)) /.test(m);
  return { yon, doldur, excel: !doldur && / (?:excel|xlsx)[a-z]* (?:(?:e|a|ye|ya|olarak|dosyasi|dosyasina|tablosu) )*(?:aktar|at|indir|cikar|kaydet|ver|don|donustur|al)/.test(m) };
}

module.exports = { SITE, PROGRAM_SITESI, katla, coz, arama, siteAc, siteBul, anilanAlanlar, belgeKomutu };
