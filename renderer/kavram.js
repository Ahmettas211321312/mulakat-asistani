'use strict';
/* ============================================================
 * Kavram tetikleyici ve kısa kavram cevapları (25.12.2026, gerçek NAZALI görüşmesi) — saf mantık; DOM, ağ, depo YOK.
 *  kavramlar(q)     : cümlede geçen çekirdek vergi/muhasebe kavramları (eş anlam + kısaltma)
 *  kavramSorusu(q)  : soru kalıbı olmasa da ("örtülü sermaye", "peki Ar-Ge istisnası") soru sayılacak kısa söz
 *  kisaCevap(q)     : "ne çağrıştırıyor, nedir, nasıl işler" sorusuna 2-4 cümlelik anında cevap; uymuyorsa ''
 *  kisaCevap(q, true): aynı kavramların İngilizcesi ("hidden capital", "thin capitalization"...)
 *  mevzuatAnahtari  : bilgi tabanı aramasına eklenecek açık terim
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KAVRAM = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const duz = (t) => ` ${String(t || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/[üû]/g, 'u').replace(/â/g, 'a').replace(/î/g, 'i').replace(/\u0307/g, '').replace(/[’'`´]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim()} `;

  // kisa: iki kavram birlikte sorulunca kullanılan iki cümle. ara: bilgi tabanındaki anahtar
  const LISTE = [
    { id: 'ortulu_sermaye', ara: 'örtülü sermaye', re: / ortulu sermaye\w* /,
      cevap: 'Örtülü sermaye, ortaktan ya da ilişkili kişiden alınan borçla ilgilidir. Bu borç dönem başı öz sermayenin 3 katını aşarsa, aşan kısım örtülü sermayedir. Aşan kısmın faizi ve kur farkı KKEG yazılır. Bu faiz kâr payı sayılır.',
      kisa: 'Örtülü sermayede ilişkili kişiden alınan borç, dönem başı öz sermayenin 3 katını aşar. Aşan kısmın faizi ve kur farkı KKEG olur, faiz kâr payı sayılır.' },
    { id: 'fgk', ara: 'finansman gider kısıtlaması', re: / (fgk\w*|finansman gider\w* kisit\w*|finansman kisit\w*) /,
      cevap: 'Finansman gider kısıtlaması, yabancı kaynak öz sermayeyi aşınca devreye girer. Aşan kısma düşen finansman giderinin %10\'u KKEG yazılır. Yatırımın maliyetine eklenen finansman gideri kapsam dışıdır.',
      kisa: 'FGK\'da ise yabancı kaynak öz sermayeyi aşar. Aşan kısma düşen finansman giderinin %10\'u KKEG yazılır.' },
    { id: 'transfer', ara: 'transfer fiyatlandırması', re: / (transfer fiyat\w*|ortulu kazanc\w*|emsal\w* uygunluk\w*) /,
      cevap: 'Transfer fiyatlandırması, ilişkili kişilerle yapılan işlemlerin emsaline uygun olmasıdır. Fiyat emsale uymazsa örtülü kazanç dağıtımı oluşur. Aradaki fark KKEG yazılır ve kâr payı sayılır. KPMG\'de bu çalışmalara destek verdim.',
      kisa: 'Transfer fiyatlandırmasında ilişkili kişiyle işlem emsaline uygun olmalıdır. Uymazsa fark KKEG yazılır ve örtülü kazanç dağıtımı sayılır.' },
    { id: 'arge', ara: 'ar-ge indirimi', re: / (ar ge\w*|arge\w*|teknokent\w*|teknopark\w*) /, deneyim: true,
      cevap: 'Ar-Ge firmasıyla fiilen çalışmadım ama mantığını biliyorum. Ar-Ge indiriminde uygun harcamanın %100\'ü kazançtan ayrıca indirilir. Teknokentte yazılım ve Ar-Ge kazancı kurumlar vergisinden istisnadır. Aktifleştirilen Ar-Ge harcaması 263 hesapta izlenir.',
      kisa: 'Ar-Ge firmasıyla fiilen çalışmadım ama mantığını biliyorum. Uygun harcamanın %100\'ü kazançtan ayrıca indirilir.' },
    { id: 'indirim', ara: 'kurumlar vergisi istisnaları', re: / (istisnalar\w*|indirimler\w*|indirim ve istisna\w*|kurumlar\w* (vergisi )?(indirim|istisna)\w*|istirak kazanc\w*|gecmis yil zarar\w*) /, haric: / (kdv|sgk|ihracat\w*|prim\w*|damga|gelir vergisi|ucret\w*) /, deneyim: true,
      cevap: 'En sık görülenler iştirak kazancı istisnası, geçmiş yıl zararı ve nakdi sermaye artırımı faiz indirimidir. Tam mükellef şirketten alınan kâr payı vergiden istisnadır. Geçmiş yıl zararları beş yıl içinde mahsup edilir. Ar-Ge firmasıyla fiilen çalışmadım ama indirimin mantığını biliyorum.',
      kisa: 'İndirim tarafında iştirak kazancı istisnasını ve beş yıllık zarar mahsubunu biliyorum. Nakdi sermaye artırımında da faiz indirimi var.' },
    { id: 'kkeg', ara: 'kkeg', re: / (kkeg\w*|kanunen kabul edilmeyen gider\w*) /, ornek: true,
      cevap: 'KKEG, deftere gider yazılan ama vergi matrahından indirilemeyen giderdir. Trafik cezası, gecikme zammı, belgesiz gider ve binek oto kısıtı en sık örneklerdir. 689\'da ya da ilgili giderde izlenir, nazımda 950 ve 951 çalışır. Beyannamede ticari kâra eklenir.',
      kisa: 'KKEG, vergi matrahından indirilemeyen giderdir. 950 ve 951\'de izlenir, beyannamede ticari kâra eklenir.' },
    { id: 'adat', ara: 'adat faizi', re: / (adat\w*) /,
      cevap: 'Adat, ortağın şirkete borçlu kaldığı günler için faiz hesaplamaktır. 131 hesap sürekli borç bakiyesi verirse dönem sonunda faiz hesaplanır. Faiz 642\'ye gelir yazılır ve KDV\'li fatura kesilir. 331\'de ise ortak şirkete borç vermiştir; orada örtülü sermayeye bakılır.',
      kisa: 'Adatta 131\'deki ortak borcuna faiz hesaplanır. Faiz 642\'ye yazılır ve KDV\'li fatura kesilir.' },
    { id: 'supheli', ara: 'şüpheli alacak', re: / supheli (ticari )?alacak\w* /,
      cevap: 'Şüpheli alacakta temel şart dava ya da icra aşamasıdır. Alacak 120\'den 128\'e aktarılır. Karşılık aynı yıl 654 borç, 129 alacak yazılır. Tahsil edilirse karşılık 644 ile iptal edilir.',
      kisa: 'Şüpheli alacakta dava ya da icra şartı aranır. Alacak 128\'e alınır, karşılık 654 borç, 129 alacak yazılır.' },
    { id: 'reeskont', ara: 'reeskont', re: / reeskont\w* /,
      cevap: 'Reeskont, vadeli senedin değerini bugüne indirmektir. Alacak senedinde 657 borç, 122 alacak çalışır. Borç senedinde 322 borç, 647 alacak yazılır. Alacağına reeskont yapan, borcuna da yapmak zorundadır.',
      kisa: 'Reeskont, vadeli senedi bugünkü değerine indirir. Alacak senedinde 657 ile 122, borç senedinde 322 ile 647 çalışır.' },
    { id: 'yatirim258', ara: '258 yapılmakta olan yatırımlar', re: / (yapilmakta olan yatirim\w*|258( hesap\w*| nolu hesap\w*)?) /,
      cevap: '258, tamamlanmamış yatırımların toplandığı hesaptır. Varlık kullanıma hazır olunca 252 ya da 253\'e aktarılır. Amortisman 258\'de değil, bu aktarımdan sonra başlar.',
      kisa: '258\'de tamamlanmamış yatırımlar izlenir. Varlık hazır olunca 252 ya da 253\'e aktarılır.' },
    { id: 'amortisman', ara: 'amortisman', re: / amortisman\w* /,
      cevap: 'Amortisman, duran varlığın bedelini faydalı ömrüne yayarak gider yazmaktır. Varlık kullanıma hazır olunca başlar. Kayıt 770 ya da 730 borç, 257 alacaktır.',
      kisa: 'Amortisman, varlık bedelini faydalı ömrüne yayar. Kayıt 770 ya da 730 borç, 257 alacaktır.' },
    { id: 'enflasyon', ara: 'enflasyon düzeltmesi', re: / (enflasyon (duzeltme|muhasebe)\w*|tms 29) /,
      cevap: 'VUK enflasyon düzeltmesi 2025, 2026 ve 2027 için ertelendi. Altın ve gümüş işiyle uğraşanlar bu ertelemenin dışındadır. TMS 29 ayrı kuraldır; TFRS tablolarında bu erteleme geçmez. Düzeltme yapılan yılda farklar 698 hesapta toplanır.',
      kisa: 'VUK enflasyon düzeltmesi 2025, 2026 ve 2027 için ertelendi. TMS 29 ayrıdır, TFRS tablolarında bu erteleme geçmez.' },
    { id: 'kur', ara: 'kur değerleme', re: / (kur (degerleme|farki|farklari)\w*|doviz degerleme\w*) /,
      cevap: 'Dönem sonunda dövizli banka, alacak ve borçları TCMB döviz alış kuruyla değerlerim. Kur geliri 646\'ya, kur gideri 656\'ya yazılır. Sonra bakiyeleri ekstre ve cari hesapla karşılaştırırım.',
      kisa: 'Dövizli bakiyeler dönem sonunda TCMB döviz alış kuruyla değerlenir. Gelir 646\'ya, gider 656\'ya yazılır.' },
    { id: 'kdv2', ara: 'kdv 2', re: / (kdv ?2|sorumlu sifat\w*|kismi tevkifat\w*|2 nolu kdv\w*|iki numarali kdv\w*) /,
      cevap: 'KDV 2, sorumlu sıfatıyla verilen beyannamedir. Yurt dışından alınan hizmet ve kısmi tevkifatlı alışlar buraya girer. Kesilen KDV 360\'a yazılır ve izleyen ayın 25\'inde ödenir. Ödenince KDV 1\'de 191 ile indirilir.',
      kisa: 'KDV 2, sorumlu sıfatıyla verilir; tevkifat ve yurt dışı hizmet girer. 360\'a yazılır, izleyen ayın 25\'inde ödenir.' },
    { id: 'kdv1', ara: 'kdv 1', re: / (kdv ?1|1 nolu kdv\w*|bir numarali kdv\w*) /,
      cevap: 'KDV 1, şirketin kendi alış ve satış KDV\'sidir. 391\'den 191 ve 190 düşülür, kalan 360\'a yazılır. İndirim fazlaysa fark 190\'da devreder. Beyan ve ödeme izleyen ayın 28\'idir.',
      kisa: 'KDV 1\'de 391\'den 191 ve 190 düşülür, kalan 360\'a yazılır. Beyan ve ödeme izleyen ayın 28\'idir.' },
    { id: 'muhsgk', ara: 'muhsgk bordro kaydı', re: / (muhsgk\w*|bordro (kaydi|kayitlari|muhasebe\w*)|muhtasar\w*) /,
      cevap: 'Brüt ücret ve işveren payı 770 ya da 720\'ye borç yazılır. Net ücret 335\'e, gelir ve damga vergisi 360\'a, SGK 361\'e alacak yazılır. MUHSGK izleyen ayın 26\'sında verilir. SGK primi izleyen ayın sonuna kadar ödenir.',
      kisa: 'Bordroda net ücret 335\'e, vergiler 360\'a, SGK 361\'e yazılır. MUHSGK izleyen ayın 26\'sında verilir.' },
    { id: 'gecici', ara: 'geçici vergi', re: / gecici vergi\w* /,
      cevap: 'Geçici vergi yılda dört dönem verilir, genel oran %25\'tir. Kümülatif kâra KKEG eklenir, istisna ve zararlar düşülür. Tahakkuk 193 borç, 360 alacaktır. Yıl sonunda 193, 371\'e aktarılıp kurumlar vergisinden mahsup edilir.',
      kisa: 'Geçici vergi yılda dört dönem verilir, kayıt 193 borç, 360 alacaktır. Yıl sonunda 193, 371\'e aktarılıp mahsup edilir.' },
    { id: 'karsilik', ara: 'vergi karşılığı 691', re: / (vergi karsili\w*|691( hesap\w*)?|370( hesap\w*)?) /,
      cevap: 'Yıl sonunda vergi karşılığı 691 borç, 370 alacak yazılır. Ödenen geçici vergi 193\'ten 371\'e alınır. Nisan\'da 370 ile 371 kapatılır, fark 360\'a yazılır. Genel oran %25\'tir.',
      kisa: 'Yıl sonunda vergi karşılığı 691 borç, 370 alacak yazılır. Geçici vergi 371\'e alınıp mahsup edilir.' }
  ];
  // İngilizce karşılıklar: Türkçe cevaplarla AYNI olgular, sade B1-B2 İngilizce. Kimlikler LISTE ile birebir eşleşir
  const EN = {
    ortulu_sermaye: { re: / ((hidden|disguised|concealed) (capital|equity)|thin (capitali[sz]ation|cap)|thinly capitali[sz]ed) /,
      cevap: 'Hidden capital usually means disguised capital, which is similar to thin capitalization. It covers loans from shareholders or related parties. If these loans exceed three times opening equity, the excess is disguised capital. Interest and exchange losses on the excess are non-deductible expenses.' },
    fgk: { re: / (financ\w* (expenses?|costs?) (restrict\w*|limit\w*|cap)|(restrict\w*|limit\w*) (on|of|for) financ\w* (expenses?|costs?)|interest (expense )?(limitation|restriction|barrier)\w*) /,
      cevap: 'The financing expense restriction applies when a company\'s liabilities exceed its equity. Ten percent of the financing expense on the excess part is non-deductible. Financing costs added to an investment\'s cost are outside this rule.' },
    transfer: { re: / (transfer pric\w*|arms? length|(disguised|hidden) profit\w*) /,
      cevap: 'Transfer pricing means related-party transactions must follow the arm\'s length principle. If the price is not at arm\'s length, it is a disguised profit distribution. The difference is a non-deductible expense and is treated as a dividend. At KPMG, I supported this work.' },
    arge: { re: / ((r d|r and d|research and development) (deduct\w*|incentiv\w*|exempt\w*|allowanc\w*|tax\w*)|technoparks?|technology parks?) /,
      cevap: 'I have not worked with an R&D company in practice, but I know the logic. With the R&D deduction, 100% of qualifying spending is deducted again from taxable profit. Software and R&D income in a technology park is exempt from corporate tax. Capitalized R&D costs are tracked in account 263.' },
    indirim: { re: / (corporate (income )?tax (exemption|deduction|incentive)s?|participation exemptions?|loss carry ?forwards?|tax exemptions?) /,
      cevap: 'Common ones are the participation exemption, loss carryforward and the cash capital interest deduction. Dividends from a full-taxpayer company are exempt from corporate tax. Losses can be carried forward for five years. I have not worked with an R&D company, but I know that deduction\'s logic.' },
    kkeg: { re: / (non ?deductibles?( (expenses?|items?|costs?))?|disallow\w* (expenses?|items?|costs?)) /,
      cevap: 'Non-deductible expenses are booked in the ledger but cannot reduce the tax base. Common examples are traffic fines, late payment charges and expenses without documents. We follow them in memo accounts 950 and 951. In the tax return, we add them back to accounting profit.' },
    adat: { re: / (interest on (shareholders?|partners?) (receivables?|current accounts?|balances?)|(shareholders?|partners?) (receivables?|current accounts?) interest) /,
      cevap: 'This is interest on money that a shareholder owes the company. If account 131 keeps a debit balance, we calculate interest at period end. We book it to account 642 and issue an invoice with VAT.' },
    supheli: { re: / (doubtful (trade )?(receivable|debt|account)s?|bad debts?) /,
      cevap: 'A doubtful receivable needs a lawsuit or enforcement proceedings as the basic condition. We move the receivable from account 120 to 128. In the same year, we debit 654 and credit 129. If we collect it later, we reverse the provision through 644.' },
    reeskont: { re: / (rediscount\w*|discount(ing)? (of |on )?(trade |promissory )?notes?|notes? (receivable |payable )?discount\w*) /,
      cevap: 'Rediscount brings a note with a future due date to its present value. For notes receivable, we debit 657 and credit 122. For notes payable, we debit 322 and credit 647. If we rediscount receivables, we must do the same for payables.' },
    yatirim258: { re: / (constructions? in progress|investments? in progress|assets? under construction|account 258) /,
      cevap: 'Construction in progress collects the cost of investments that are not finished yet. In Turkey, we use account 258. When the asset is ready for use, we move it to 252 or 253. Depreciation starts after that transfer.' },
    amortisman: { re: / depreciation /,
      cevap: 'Depreciation spreads the cost of a fixed asset over its useful life. It starts when the asset is ready for use. We debit 770 or 730 and credit 257.' },
    enflasyon: { re: / (inflation (adjust\w*|accounting)|ias 29) /,
      cevap: 'Under Turkish tax law, inflation adjustment is postponed for 2025, 2026 and 2027. Companies that deal in gold and silver are outside this postponement. IAS 29 is separate, so the postponement does not apply to IFRS statements. When we adjust, the differences go to account 698.' },
    kur: { re: / ((foreign )?(currency|exchange|fx|exchange rate) (re)?valuation\w*|(foreign )?(exchange|fx|currency) (rate )?(difference|gain|loss)(e?s)?( and loss(es)?)?) /,
      cevap: 'At period end, I value foreign currency balances at the Central Bank buying rate. Exchange gains go to 646, and exchange losses go to 656. Then I check the balances against bank and customer statements.' },
    kdv2: { re: / (vat ?2|kdv ?2|(vat )?reverse charge( vat)?|partial (vat )?withholding) /,
      cevap: 'VAT 2 is the reverse-charge VAT return. It covers services from abroad and purchases with partial VAT withholding. We book it to 360 and pay by the 25th of the next month. After payment, we deduct it in VAT 1 through account 191.' },
    kdv1: { re: / (vat ?1|kdv ?1) /,
      cevap: 'VAT 1 is the company\'s own sales and purchase VAT. We offset 191 and 190 against 391, and the balance goes to 360. If input VAT is higher, the difference is carried forward in 190. We file and pay by the 28th of the next month.' },
    muhsgk: { re: / (payroll (journal )?(entry|entries|accounting|journals?)|muhsgk) /,
      cevap: 'We debit gross salary and employer cost to 770 or 720. Net salary goes to 335, taxes to 360 and social security to 361. The withholding and premium return is due on the 26th of the next month. Social security premiums are paid by the end of the next month.' },
    gecici: { re: / (provisional|advance|temporary) (corporate )?tax(es)? /,
      cevap: 'Provisional tax is filed four times a year, and the general rate is 25%. We add non-deductible expenses to cumulative profit, then deduct exemptions and losses. The entry is debit 193, credit 360. At year end, we move 193 to 371 and offset it.' },
    karsilik: { re: / ((corporate |income )?tax provisions?|provisions? for (corporate |income )?tax(es)?) /,
      cevap: 'At year end, we debit 691 and credit 370 for the tax provision. Paid provisional tax moves from 193 to 371. In April, we close 370 against 371, and the difference goes to 360. The general rate is 25%.' }
  };

  // Günlük kısa soru: "fgk ne", "peki adat nedir", "örtülü ne". Kavram çıkınca geriye yalnız soru sözü kalmalıdır ("reeskont ne zaman" buraya girmez)
  const KISA_SON = / (ne|ney|nedir|ne demek|ne oluyor|neydi) $/;
  const KISA_AD = [[/^ (?:(?:peki|ya|bu|su) )*ortulu (?=ne)/, 'ortulu_sermaye'], [/^ (?:(?:peki|ya|bu|su) )*supheli (?=ne)/, 'supheli']];
  function kisaAd(n) { const e = KISA_SON.test(n) && n.trim().split(' ').length <= 5 && KISA_AD.find(([re]) => re.test(n)); return e ? LISTE.filter((x) => x.id === e[1]) : []; }
  function kisaKavram(q) {
    const n = duz(q);
    if (!KISA_SON.test(n) || n.trim().split(' ').length > 6) return false;
    if (kisaAd(n).length) return true;
    const x = LISTE.find((y) => y.re.test(n) && !(y.haric && y.haric.test(n)));
    return !!x && /^ ?(?:(?:peki|ya|bu|su|hesabi) )*(?:ne|ney|nedir|ne demek|ne oluyor|neydi) $/.test(n.replace(x.re, ' ').replace(/ +/g, ' '));
  }

  function kavramlar(q) {
    const n = duz(q);
    const l = LISTE.filter((x) => x.re.test(n) && !(x.haric && x.haric.test(n)));
    if (!l.length) return kisaAd(n);
    return l.sort((a, b) => n.search(a.re) - n.search(b.re));
  }

  // Kısa söylenince soru sayılan diğer temel kavramlar
  const GENIS = / (bordro\w*|kdv\w*|tevkifat\w*|stopaj\w*|mizan\w*|mutabakat\w*|kapanis\w*|e defter\w*|e fatura\w*|kurumlar vergisi\w*|damga vergisi\w*|yeniden degerleme\w*|kidem\w*|istisna\w*|nakdi sermaye\w*) /;
  const GUNLUK = / (cagristir\w*|akl\w* (ne|neler)? ?gel\w*|deyince|denince|dedigimizde|biliyor\w*|bilgi\w*|ne demek|nedir|nasil|hakkinda|tarafinda|konusunda) /;
  // Kendi işini anlatan ya da bildiren cümle soru değildir
  const ANLATIM = / (biz|bizim|bizde|sirketimiz\w*|firmamiz\w*|ekibimiz\w*|\w+(yoruz|iriz|uruz|ariz|eriz|acagiz|ecegiz|yorduk|dik|duk|tik|tuk|yorum|dim|dum|tim|tum|yorlar)|var|yok|oluyor|ediyor|yapiyor|veriyor|olacak|onemli|gerekiyor|lazim|anladim|tamam|guzel) $| (biz|bizim|bizde|sirketimiz\w*|firmamiz\w*|ekibimiz\w*|\w+(yoruz|acagiz|ecegiz|yorduk)) /;
  function kavramSorusu(q) {
    const n = duz(q);
    const wc = n.trim().split(' ').filter(Boolean).length;
    if (kisaKavram(q) || enYalin(q)) return true;
    if (!wc || wc > 12 || ANLATIM.test(n) || / (can|you|the|your|what|how|and) /.test(n)) return false;
    const cekirdek = kavramlar(q).length > 0;
    if (cekirdek) return wc <= 7 || GUNLUK.test(n);
    return GENIS.test(n) && (GUNLUK.test(n) || (wc <= 4 && / (peki|ya) /.test(n)));
  }

  // Anında cevap: tanım soruları. Tutar, tarih, oran, fark, işyeri ve kayıt ayrıntısı soruları modele gider
  const TANIM = / (cagristir\w*|akl\w* (ne |neler )?gel\w*|deyince|denince|nedir|ne biliyor\w*|neler biliyor\w*|ne demek|ne oldugunu|biliyor mu\w*|bilgi\w* var|nasil (isler|isliyor|yapiyorsun\w*|yaparsin\w*|yapilir|calisir)|hesabi ne\w*|ne zaman dogar|bahse\w*|acikla\w*|anlat\w*|hakkinda) /;
  const AYRINTI = / (\d{4,}|tl|bin|milyon|kac\w*|oran\w*|ne zaman (verilir|odenir|beyan)|son gun\w*|fark\w*|crowe\w*|kpmg\w*|borusan\w*|satguru\w*|sap|excel|logo|hata\w*|zorlan\w*|yasadi\w*|neden|niye|kim\w*|ornek ver\w*|iptal|iade\w*|2023|2024|2025|2026|2027) /;
  // İngilizce soruda kavram: İngilizce adı ya da cümlede geçen Türkçe kısaltması ("What is KKEG?")
  function enKavramlar(q) {
    const n = duz(q);
    const yer = (x) => { const i = n.search(EN[x.id].re); return i >= 0 ? i : n.search(x.re); };
    return LISTE.filter((x) => EN[x.id].re.test(n) || x.re.test(n)).sort((a, b) => yer(a) - yer(b));
  }
  // Tek başına söylenen İngilizce terim: "hidden capital", "and transfer pricing?"
  function enYalin(q) {
    const n = duz(q);
    if (n.trim().split(' ').length > 8) return false;
    const k = LISTE.filter((x) => EN[x.id].re.test(n));
    if (!k.length) return false;
    return !k.reduce((t, x) => t.replace(EN[x.id].re, '  '), n).replace(/ (?:and|or|so|ok|okay|now|the|please|maybe|what about|how about) (?=\s|$)/g, ' ').trim();
  }
  const TANIM_EN = / (what (is|are|does|do you know|do you understand)|whats|explain\w*|define|describe|definition|meaning|do you know|tell (me|us)|talk about|heard of|familiar with|how (is|are|does|do we|do you) (\w+ ){0,8}(work|works|calculat\w*|record\w*|book\w*|booked|treat\w*|account\w*|post|posted)) /;
  const AYRINTI_EN = / (rates?|percent\w*|how much|how many|when|deadlines?|due|differ\w*|versus|vs|compare\w*|experience\w*|have you (?!heard)\w+|did you|were you|worked|mistakes?|errors?|why|who|which|crowe|kpmg|borusan|satguru|sap|excel|logo|your|last|threshold|if|reconcil\w*|closing|clients?|\d{4,}) /;
  function kisaCevapEn(q) {
    const n = duz(q);
    const k = enKavramlar(q);
    if (!k.length || k.length > 2 || n.trim().split(' ').length > 18 || AYRINTI_EN.test(n)) return null;
    const ornekSoru = / examples? /.test(n);
    if (ornekSoru && !k[0].ornek) return null;
    if (!TANIM_EN.test(n) && !ornekSoru && !enYalin(q)) return null;
    const ilkIki = (t) => t.split(/(?<=\.) (?=[A-Z])/).slice(0, 2).join(' ');
    return { id: `kavram:en:${k.map((x) => x.id).join('+')}`, cevap: k.length === 1 ? EN[k[0].id].cevap : k.map((x) => ilkIki(EN[x.id].cevap)).join(' ') };
  }
  function kisaCevap(q, isEn = false) {
    if (isEn) return kisaCevapEn(q);
    const n = duz(q);
    const wc = n.trim().split(' ').filter(Boolean).length;
    let k = kavramlar(q);
    if (k.length && kisaKavram(q)) return { id: `kavram:${k[0].id}`, cevap: k[0].cevap };
    // Türkçe görüşmede İngilizce adıyla sorulursa ("hidden capital ne demek") Türkçe cevap
    if (!k.length && (enYalin(q) || TANIM.test(n))) k = enKavramlar(q);
    if (!k.length || k.length > 2 || wc > 16) return null;
    const ornekSoru = / ornek\w* /.test(n);
    if (AYRINTI.test(n.replace(ornekSoru && k[0].ornek ? / ornek ver\w* /g : /$^/, ' ')) || (ornekSoru && !k[0].ornek)) return null;
    // Aynı cümlede başka iş geçiyorsa ("kapanışta kur değerlemesi ve mutabakat") kısa tanım yetmez
    if (/ (mutabakat\w*|kapanis\w*|beyanname\w*|entegrasyon\w*|kontrol\w*) /.test(n)) return null;
    const deneyim = / (deneyim\w*|tecrube\w*|calistin\w*|yaptin\w*|karsilastin\w*) /.test(n);
    if (deneyim && !k.some((x) => x.deneyim)) return null;
    const yalin = wc <= 6 && !/ (nasil|nerede|hangi|misiniz|misin|musun|mi|mu) /.test(n);
    if (!deneyim && !yalin && !ornekSoru && !TANIM.test(n)) return null;
    return { id: `kavram:${k.map((x) => x.id).join('+')}`, cevap: k.length === 1 ? k[0].cevap : k.map((x) => x.kisa).join(' ') };
  }
  // Sabit sistem yönergesine giren kavram özeti (Neon): her çağrıda harfi harfine aynı
  const SABIT = `TEMEL KAVRAMLAR (doğrulanmış; soruda ayrıca REFERANS verilirse referans üstündür, sorulmayan kavramı anlatma):\n${LISTE.map((x) => `- ${x.ara}: ${x.cevap}`).join('\n')}`;
  const sabitMetin = () => SABIT;
  const mevzuatAnahtari = (q) => kavramlar(q).map((x) => x.ara);

  /* Ses tanıma: sık bozulan terimler. "kural", "bodrum" ve "problem" yalnız kendi bağlamında düzeltilir */
  const B = '(^|[^a-zçğıöşü0-9])'; const S = '(?![a-zçğıöşü0-9])';
  const r = (k, b = 'gi') => new RegExp(k, b);
  function sttTerim(metin) {
    return String(metin || '')
      .replace(r(`${B}(?:poduro|podro|bordoro|pordro)(su|sunu|yu|lar|ları|larını|nun|da)?${S}`), (m, a, e) => `${a}bordro${e || ''}`)
      .replace(r(`${B}bodrum(u|unu)?(?=\\s+(?:yap|süre[cç]|kayd|kayıt|hizmet|işlem|hesap|tahakkuk|hazırla|ve\\s+(?:sgk|muhasebe)))`), (m, a, e) => `${a}bordro${e ? (e === 'u' ? 'yu' : 'sunu') : ''}`)
      .replace(r(`((?:^|\\s)(?:sadece|yalnız|yalnızca|sgk\\s+ve|muhasebe\\s+ve|personel)\\s+)bodrum(?=\\s*(?:[.,?!]|$))`), '$1bordro')
      .replace(r(`${B}(?:f\\.?\\s+g\\.?\\s+k\\.?|f\\.g\\.k\\.?|feke|fegeke|fe\\s?ge\\s?ke)${S}(?!\\s*\\()`), '$1FGK (Finansman Gider Kısıtlaması)')
      .replace(r(`${B}(?:k\\.?\\s?k\\.?\\s?e\\.?\\s?g|kekeg|ke\\s?ke\\s?ge|ka\\s?ka\\s?e\\s?ge)${S}`), '$1KKEG')
      .replace(r(`${B}istihsan(lar[a-zçğıöşü]*|sı|ı)?${S}`), (m, a, e) => `${a}istisna${e === 'ı' ? 'sı' : e || ''}`)
      .replace(r(`${B}kural(?=\\s+(?:firma|şirket|horwath|harvard|ofis|denetim\\s+firma))`), '$1Crowe')
      .replace(r(`${B}kural['’]?(da|daki|dan)(?=\\s+(?:çalış|bir\\s+müşteri|kaç|hangi|yedi|görev|ayrıl|ne\\s+(?:yap|iş)|ne\\s+kadar))`), (m, a, e) => `${a}Crowe'${e.toLowerCase()}`)
      .replace(r(`((?:kpmg|borusan|satguru)(?:,|\\s+ve|\\s+ile)?\\s+)kural${S}`), '$1Crowe').replace(r(`${B}kural(?=(?:,|\\s+ve|\\s+ile)\\s+(?:kpmg|borusan|satguru))`), '$1Crowe')
      .replace(r(`muhasebe\\s+problem(?:ini|leri|lerini|i)?(?=\\s+(?:kullan|biliyor|var\\s+mı))`), 'muhasebe programını');
  }

  return { LISTE, EN, duz, enKavramlar, kisaKavram, kavramlar, kavramSorusu, kisaCevap, mevzuatAnahtari, sttTerim, sabitMetin };
}));
