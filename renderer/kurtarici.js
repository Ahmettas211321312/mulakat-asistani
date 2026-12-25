'use strict';
/* ============================================================
 * Cümle Kurtarıcı (25.12.2026) — adayın mikrofonundaki riskli cümleyi yerel olarak yakalar.
 * Saf mantık: DOM, ağ, model çağrısı, depo YOK. Çubuğu ekrana gozmodu.js çizer.
 *  kontrol(metin, { tur, soru, kayit }) → { id, oneri, en } ya da null
 *     1) şirket tipi çelişkisi   2) özgüven kıran özeleştiri   3) kişisel kilit çelişkisi (kimlik.js sozCeliskisi)
 *  izleyici() → ara/kesin ses metnini izler: aynı uyarı 15 sn içinde yinelenmez, kayıt yalnız RAM'dedir (2. Tur raporu)
 * ============================================================ */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./kavram.js') : root.KAVRAM, isNode ? require('./kimlik.js') : root.KIMLIK);
  if (isNode) module.exports = api;
  else root.KURTARICI = api;
}(typeof self !== 'undefined' ? self : this, (KAVRAM, KIM) => {
  const GOSTER_MS = 8000;   // çubuğun ekranda kalma süresi
  const TEKRAR_MS = 15000;  // aynı uyarı bu süre içinde yinelenmez
  const BIRLES_MS = 6000;   // noktasız biten önceki parça bu süre içinde yeni parçayla birlikte okunur
  const KAYIT_MAX = 30;
  const duz = KAVRAM.duz;

  /* ---------- Dil: öneri adayın o an konuştuğu dilde ---------- */
  const EN_K = new Set('i the my was were have had has at with and it is to of in for not do did we used worked am always my that this you your'.split(' '));
  const TR_K = /^(ve|bir|bu|da|de|icin|cok|ama|ben|benim|hep|pek|cunku|gibi|olarak|\w+(?:yorum|yordum|dim|dum|tim|tum|iyor|uyor|miyorum|acagim|ecegim|yoruz|diyorum))$/;
  function ingMi(n) {
    const k = n.trim().split(' ');
    return k.filter((w) => EN_K.has(w)).length > k.filter((w) => TR_K.test(w)).length;
  }

  /* ---------- 1) Şirket tipi çelişkisi ---------- */
  const REEL = '(?:reel sektor|ozel sektor|sirket ici|sirketin icinde|sirketin mutfagi|sirket bunyesi|tek sirket|tek bir sirket|tek firma|tek bir firma)\\w*';
  const DAN = '(?:danismanli[kg]|outsource|outsourcing|dis kaynak|musavirli[kg])\\w*';
  const ISTEK = '(?:istiyorum|isterim|istiyordum|istemistim|hedefliyorum|hedefim|planliyorum|dusunuyorum|tercih ederim|tercih ediyorum|tercihim|hayalim)';
  const REEL_ISTER = [
    new RegExp(` ${REEL}(?: (?!${DAN} |degil |yerine |istemiyorum |hic )\\w+){0,6} ${ISTEK}(?! (?:mi|mu|demiyorum|diyemem|degil))(?= )`),
    new RegExp(` ${DAN}(?: (?:tarafi|sektoru|firmasi|hizmeti)\\w*)? yerine (?!gecen )(?!(?:\\w+ ){0,5}(?:yapiyordum|yaptim|calisiyordum|calistim) )`),
    new RegExp(` ${DAN}(?: (?!degil )\\w+){0,2} (?:istemiyorum|sikildim|sikiliyorum|yoruldum|(?:birakmak|cikmak|ayrilmak|uzaklasmak) istiyorum|bana gore degil)(?= )`),
    /(?<! not| dont| never| not really| dont really| wouldnt| didnt) (?:want|prefer|like|love|plan|hope|looking|rather)(?: (?!not|never)\w+){0,6} (?:(?:move|switch|go|work|transition|return|get|be|stay)(?:ing)? (?:back )?(?:to|into|in|for) (?:the )?industry|in house|private sector|(?:work|working|be) (?:for|in|inside|at) (?:just |only )?(?:one|a single) company|corporate side)(?= )/,
    / instead of (?:consulting|consultancy|outsourcing|advisory)(?= )/,
    /(?<! not| not want to| dont want to) (?:leave|leaving|quit|tired of|done with|bored (?:of|with)) (?:consulting|consultancy|outsourcing|advisory)(?= )/
  ];
  const DANISMAN_ISTER = [
    new RegExp(` ${DAN}(?: (?:tarafinda|tarafina|sektorunde|sektorune|alaninda|firmasinda|sirketinde|geri))* (?:devam etmek|kalmak|ilerlemek|calismak|donmek|gecmek) (?:${ISTEK})(?= )`),
    / (?:want|prefer|like|plan|hope)(?: to)? (?:stay|work|remain|continue|be|keep working)(?:ing)? in (?:consulting|consultancy|outsourcing|advisory)(?= )/
  ];
  const TUR_ONERI = {
    danisman: ['Çoklu müşteri ve mevzuat derinliği için danışmanlık tarafında devam etmek istiyorum.', 'I want to stay in advisory; working with many clients helps me go deeper in tax.'],
    reel: ['Danışmanlık tecrübemi tek şirkette, uçtan uca muhasebede kullanmak istiyorum.', 'I want to use my outsourcing background inside one company, from booking to closing.']
  };

  /* ---------- 2) Özgüven kıran özeleştiri ---------- */
  const OZELESTIRI = [
    / (?:hafizamdan|aklimdan|kafamdan|zihnimden) (?:\w+ ){0,2}(?:silin(?!mez|miyor)\w*|uc(?:uyo|tu|mus|up)\w*|cik(?:iyo|ti|mis|ip)\w*|gid(?:iyo|ip)\w*|gitti|gitmis)(?= )/,
    / (?:unutuyo\w*|unuturum)(?= )/,
    /(?<! (?:soylemeyi|eklemeyi|belirtmeyi|bahsetmeyi|sormayi|anlatmayi|deginmeyi)) (?:unuttum|unutmusum)(?= )/,
    / hatirl(?:amiyo|ayamiyo|ayamadi|amadi)\w*(?= )/,
    / (?:hep|surekli|genelde|cok|her zaman|devamli|bazen) (?:\w+ ){0,2}karistir(?:iyo\w*|irim)(?= )/,
    / (?:bu|o|su) (?:konuda|kisimda|alanda|tarafta) (?:\w+ ){0,2}(?:zayifim|kotuyum|iyi degilim|yetersizim|yeterli degilim|eksigim var|basarisizim)(?= )/,
    / kafam (?:\w+ )?karis(?:ti|iyo\w*)(?= )/,
    / aklima (?:\w+ )?gelm(?:iyo\w*|edi)(?= )/,
    / i (?:\w+ ){0,2}(?:forget|forgot|keep forgetting)(?! to (?:mention|say|add|tell|ask))(?= )/,
    / i (?:do not|dont|can not|cannot|cant|could not|couldnt|did not|didnt) (?:\w+ )?(?:remember|recall)(?= )/,
    / (?:slips?|slipped|slipping) my (?:mind|memory)(?= )/,
    / i (?:am|m) (?:not (?:very |really |so |that )?good at|bad at|weak (?:at|in)|terrible at)(?= )/
  ];
  // Yılda bir yapılmayan konularda "yılda bir" demek yanlış olur: sık yapılan işler ve bilgi soruları ayrı cümle alır
  const SIK = / (kdv\w*|muhsgk\w*|muhtasar\w*|sgk\w*|bordro\w*|stopaj\w*|tevkifat\w*|damga\w*|ba bs|e defter\w*|e fatura\w*|gecici vergi\w*|mutabakat\w*|mizan\w*|ay sonu\w*|kapanis\w*|tahakkuk\w*|fatura\w*|kur (?:fark|deger)\w*|doviz\w*|vat|withholding|payroll|provisional|reconcil\w*|month end|invoices?|stamp tax) /;
  const YILLIK = / (kurumlar\w*|fgk\w*|finansman gider\w*|ortulu\w*|kkeg\w*|transfer fiyat\w*|enflasyon\w*|yeniden degerle\w*|amortisman\w*|kidem\w*|reeskont\w*|supheli\w*|indirim\w*|istisna\w*|tesvik\w*|ar ge\w*|arge\w*|yil sonu\w*|donem sonu\w*|corporate|capital|deductible\w*|transfer pricing|inflation|depreciation|year end|incentives?|exemptions?) /;
  const MESLEKI = / (vergi\w*|muhasebe\w*|hesap\w*|hesab\w*|kayit\w*|kayd\w*|beyan\w*|oran\w*|mevzuat\w*|kanun\w*|tebli\w*|had\w*|tutar\w*|formul\w*|tax\w*|accounting|entry|entries|journal|rates?|law|legislation|returns?) /;
  const OZ_ONERI = {
    yillik: ['Yılda bir yapıldığı için işlem öncesi güncel mevzuattan hızlıca teyit ederim.', 'We do it once a year, so I always check the current rules before I start.'],
    sik: ['Oranlar sık değiştiği için işlem öncesi güncel mevzuattan hızlıca teyit ederim.', 'Rates change often, so I always check the current rules before I file.'],
    bilgi: ['Net bilgiyi kayıtlarımdan kontrol edip size hemen iletebilirim.', 'I can check my records and send you the exact detail right away.']
  };
  function ozTuru(n, soru) {
    const q = duz(soru);
    if (YILLIK.test(n)) return 'yillik';
    if (SIK.test(n)) return 'sik';
    if (YILLIK.test(q)) return 'yillik';
    if (SIK.test(q)) return 'sik';
    return q.trim() && !MESLEKI.test(q) && !MESLEKI.test(n) && !KAVRAM.kavramlar(soru).length && !KAVRAM.enKavramlar(soru).length ? 'bilgi' : 'yillik';
  }

  /* ---------- Tek cümle ---------- */
  function cumleKontrol(cumle, { tur = '', soru = '', kayit = null } = {}) {
    const n = duz(cumle).replace(/ ive(?= )/g, ' i have').replace(/ id(?= )/g, ' i would');
    if (n.length < 8) return null;
    const en = ingMi(n);
    const sec = (id, l) => ({ id, oneri: l[en ? 1 : 0], en });
    if (tur === 'danisman' && REEL_ISTER.some((r) => r.test(n))) return sec('sirket', TUR_ONERI.danisman);
    if (tur === 'reel' && DANISMAN_ISTER.some((r) => r.test(n))) return sec('sirket', TUR_ONERI.reel);
    const k = KIM && KIM.sozCeliskisi ? KIM.sozCeliskisi(cumle, kayit, { soru }) : null;
    if (k) return sec(k.id, [k.tr, k.en]);
    if (OZELESTIRI.some((r) => r.test(n))) return sec('ozelestiri', OZ_ONERI[ozTuru(n, soru)]);
    return null;
  }

  // Birden çok cümle gelirse en son söylenen riskli cümle esas alınır; iki cümledeki bilgi birbirine bağlanmaz
  function kontrol(metin, ctx = {}) {
    const c = KIM && KIM.cumleler ? KIM.cumleler(metin) : [String(metin || '')];
    for (let i = c.length - 1; i >= 0; i--) {
      const r = cumleKontrol(c[i], ctx);
      if (r) return { ...r, soz: c[i].trim() };
    }
    return null;
  }

  // Rapor için: metindeki bütün riskli cümleler (aynı uyarı bir kez)
  function tumu(metin, ctx = {}) {
    const l = [];
    (KIM && KIM.cumleler ? KIM.cumleler(metin) : [String(metin || '')]).forEach((c) => { const r = cumleKontrol(c, ctx); if (r && !l.some((x) => x.id === r.id)) l.push({ ...r, soz: c.trim() }); });
    return l;
  }

  /* ---------- Canlı izleme ---------- */
  function izleyici() {
    let onceki = null;      // noktasız biten son kesin parça: { m, at }
    let ara = '';           // önceki ara metindeki bulgu (iki ara metin üst üste aynı bulguyu verirse gösterilir)
    let son = new Map();    // uyarı kimliği → son gösterim
    let kayitlar = [];
    return {
      aday(metin, kesin, ctx = {}) {
        const simdi = Number.isFinite(ctx.simdi) ? ctx.simdi : Date.now();
        const m = String(metin || '').trim();
        if (!m) return null;
        const r = kontrol(onceki && simdi - onceki.at < BIRLES_MS ? `${onceki.m} ${m}` : m, ctx);
        if (kesin) {
          onceki = /[.!?…]["”’)]*$/.test(m) ? null : { m: m.slice(-200), at: simdi };
          ara = '';
        } else {
          const ayni = !!r && ara === r.id;
          ara = r ? r.id : '';
          if (!ayni) return null;
        }
        if (!r || simdi - (son.has(r.id) ? son.get(r.id) : -Infinity) < TEKRAR_MS) return null;
        son.set(r.id, simdi);
        kayitlar.push({ id: r.id, soz: r.soz.slice(-200), oneri: r.oneri, soru: String(ctx.soru || '').slice(0, 300), at: simdi });
        if (kayitlar.length > KAYIT_MAX) kayitlar.shift();
        return r;
      },
      kayitlar: () => kayitlar.map((x) => ({ ...x })),
      sifirla() { onceki = null; ara = ''; son = new Map(); kayitlar = []; }
    };
  }

  return { kontrol, tumu, izleyici, GOSTER_MS, TEKRAR_MS };
}));
