'use strict';
/* ============================================================
 * Mülakatçı Niyet Radarı (25.12.2026) — saf mantık; DOM, ağ, zamanlayıcı, depo YOK.
 *  niyet(soru, { tur }) : sorunun arkasındaki niyet → { id, tuzak, en, metin } ya da null
 *  tur: 'danisman' | 'reel' | '' (kimlik.js sirketTuru). Türkçe soruya Türkçe, İngilizce soruya İngilizce etiket.
 * Belirgin niyet yoksa null döner: her karta zorla etiket basılmaz. İstem ve model çağrısı etkilenmez.
 * ============================================================ */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./kavram.js') : root.KAVRAM);
  if (isNode) module.exports = api;
  else root.RADAR = api;
}(typeof self !== 'undefined' ? self : this, (KAVRAM) => {
  const duz = KAVRAM.duz;

  // [Türkçe etiket, İngilizce etiket, tuzak mı]
  const ETIKET = {
    danismanlik: ['Danışmanlıkta kalıcı mı?', 'Staying in consulting?', true],
    sirketici: ['Şirket içinde kalıcı mı?', 'Staying in one company?', true],
    yon: ['Kariyer yönü net mi?', 'Clear career direction?', false],
    baglilik: ['Bağlılık & tutarlılık', 'Loyalty & consistency', false],
    kriz: ['Kriz yönetimi (STAR)', 'Crisis handling (STAR)', false],
    akicilik: ['Özgüven & akıcılık', 'Confidence & fluency', false],
    uyum: ['Uyum & gerçekçilik', 'Fit & realism', false],
    durustluk: ['Dürüstlük & abartı testi', 'Honesty & overclaiming test', true],
    kavram: ['Ezber mi fiili iş mi?', 'Memorised or hands-on?', false]
  };

  /* ---------- Dil: etiket sorunun dilinde ---------- */
  const EN_SOZ = / (what|whats|how|why|when|which|where|who|are|does|did|do|have|has|you|your|the|explain|describe|define|tell|about|could|would|should|english) /;
  const TR_SOZ = / (ne|nedir|nasil|neden|niye|nicin|mi|mu|misin\w*|musun\w*|miydi\w*|muydu\w*|hangi|kac|icin|ile|bir|ve|var|siz\w*|sizin|peki|ya|\w+(?:iniz|unuz|siniz|sunuz|dunuz|diniz|tiniz|tunuz)) /;

  /* ---------- Teknik soru: aynı kelime kayıt/hesap bağlamında geçiyorsa insan niyeti aranmaz ---------- */
  const TEKNIK = / (kdv\w*|fatura\w*|tevkifat\w*|stopaj\w*|kaydi\w*|kayd\w*|kayit\w*|muhasebeles\w*|hesapla\w*|hesab\w*|tahakkuk\w*|gider\w*|gelir\w*|bordro\w*|prim\w*|sgk\w*|vergi\w*|beyan\w*|amortisman\w*|karsilig\w*|karsilik\w*|tazminat\w*|ihbar\w*|personel\w*|calisanin|calisanlarin|iscinin|isci\w*|istisna\w*|ihracat\w*|avans\w*|harcirah\w*|gecikme|yedek akce\w*|vat|tax|invoice\w*|expense\w*|accru\w*|entry|entries|journal|ledger|payroll|employee\w*|severance|provision\w*|book|record|post|calculate\w*|\d{3}) /;

  /* ---------- 1) Danışmanlık mı, reel sektör mü ---------- */
  const REEL = / (reel sektor\w*|ozel sektor\w*|sirket (ici|icinde|bunyesinde)\w*|tek (bir )?(sirket|firma)\w*|in house|inhouse|(to|in|into|for|or|the) industry|corporate side|private sector|(one|single) company) /;
  const DANISMAN = / (danismanli[kg]\w*|dis kaynak\w*|outsourc\w*|musavirli[kg]\w*|consulting|consultancy|advisory) /;
  const KARAR = / (yoksa|tercih\w*|dusun\w*|istiyor\w*|istemez\w*|ister\w*|gecmek|gecis\w*|gecmey\w*|donmek|donus\w*|donmey\w*|kalmak|kalir\w*|kalic\w*|kalmay\w*|devam|sikil\w*|yorul\w*|neden|niye|nicin|hedef\w*|basvur\w*|uzun vade\w*|zorlan\w*|prefer\w*|rather|stay\w*|move|moving|switch\w*|why|long term|leave|leaving|bored|instead|go back|see yourself) /;
  const KENDI_SEKTORU = / (this|our|your) industry /;

  /* ---------- 2) Ayrılma, zam, işsizlik, kalıcılık ---------- */
  const AYRILMA = / (ayrildiniz|ayrildin|ayriliyor\w*|ayrilma (neden|sebeb|sebep|karar)\w*|ayrilmaniz\w*|ayrilmak (istediniz|istiyor\w*|zorunda)|ayrilis\w*|isten (cik|cikar|ayril)\w*|isi birak\w*|biraktiniz|cikarildiniz|is(ler|ini|inizi)? degistir\w*|sik (is )?degistir\w*|issiz\w*|(su an\w*|suan|halen|hala) (\w+ )?calis(iyor|mi)\w*|calismiyor\w*|ara ver(dig|mis|diniz)\w*|haziran\w* beri|aydir (\w+ )?(calismi\w*|is ar\w*|bosta)|zam|zamm\w*|zamlar\w*|(cv\w*|ozgecmis\w*|kariyer\w*|arada\w*|calisma\w*|is) (\w+ ){0,4}(bosluk\w*|boslug\w*)|(bes|5|uc|3|on|10) yil sonra|kendinizi nerede gor\w*|uzun (sure|vade)\w* (\w+ ){0,3}(calis\w*|kal\w*|dusun\w*|plan\w*)|kac yil (kalmayi|calismayi|kalir\w*)) /;
  const AYRILMA_EN = / (why (did|do|are|would|have) you (\w+ ){0,3}(leav\w*|left|quit\w*|chang\w*|switch\w*)|reasons? for leaving|you left|did you leave|(leave|left|leaving|quit) your|laid off|fired|let go|(gap|break) in your|(employment|career) gap|between jobs|unemployed|(currently|still) (working|employed)|job hopp\w*|(chang\w*|switch\w*) (jobs?|companies)|(pay|salary|a) raise|how long (do|would|will) you (\w+ ){0,3}(stay|work)|where do you see yourself|in (five|5|three|3) years|(stay|work|commit\w*) (\w+ ){0,4}long term) /;

  /* ---------- 3) Ekip, uyuşmazlık, zor müşteri, baskı ---------- */
  const KRIZ = / (zor (bir )?(musteri|kisi|durum|donem|yonetici|calisan|karar|olay|an|insan)\w*|zorlu (bir )?(musteri|durum|surec|donem)\w*|zorlandiginiz\w*|uyusmazlik\w*|anlasmazlik\w*|anlasamadiginiz\w*|catisma\w*|tartis(ma|tig)\w*|gergin\w*|sikayet\w*|kriz\w*|(sinirli|kizgin|ofkeli) (bir )?musteri\w*|hata yaptiniz|hata yaptiginiz|yaptiginiz (\w+ ){0,2}hata\w*|hatanizi|hic hata|baski altinda|baskiyla|baskiyi|stres\w*|yetistiremedig\w*|yetismeyen|(ekip|takim) (calismasi\w*|calismaniz\w*|ic(eris)?inde\w*|uyumu\w*|arkadas\w*)|farkli (calisma tarz|yaklasim|karakter|gorus)\w*|aksiyon\w* al\w*|(ekibiniz|ekipteki|takimdaki)\w* (\w+ ){0,3}(sorun|rol|uyum|anlas)\w*|is arkadas\w*) /;
  const KRIZ_EN = / (difficult (client|customer|situation|colleague|person|people|manager|coworker|decision|time)s?|conflicts?|disagree\w*|argument with|(angry|upset) (client|customer)s?|complain\w*|(a|your|biggest|any) mistakes?|mistakes? you|under pressure|(handle|manage|deal with) (stress|pressure)|missed (a )?deadlines?|tight deadlines?|crisis|challeng\w* (situation|client|time)s?|tell (me|us) about a time|teamwork|team (conflict|player)|work(ing)? in a team) /;

  /* ---------- 4) Speaking, yabancı müşteri ---------- */
  const AKICILIK = / (ingilizce\w* (konus\w*|devam\w*|anlat\w*|kendiniz\w*|cevap\w*|seviye\w*|duzey\w*|nasil|aktif|kullan\w*|yazis\w*|toplanti\w*|sunum\w*|biliyor\w*|iyi|ne durumda|yeterli\w*|var)|speaking\w*|yabanci (musteri|ortak|sirket|firma|ekip|yatirimci|dil)\w*|uluslararasi (musteri|ekip|sirket|firma|proje)\w*|yurt disi\w* (musteri|ekip|merkez|toplanti)\w*) /;
  const AKICILIK_EN = / (your english|english (level|skills?|speaking|fluency)|speak(ing)? english|in english|(foreign|international|overseas) (client|partner|customer|team|colleague|investor)s?|speaking skills?|foreign languages?|which languages) /;

  /* ---------- 5) Maaş, lokasyon, tempo ---------- */
  const UYUM = / ((maas|ucret|net|brut)\w* (beklenti\w*|talep\w*|talebiniz|dusun\w*|araligi\w*|istiyor\w*|bekliyor\w*|ne kadar|kac)|ne kadar (maas|ucret)\w*|beklentiniz (nedir|ne|kac)|lokasyon\w*|nerede (otur|ikamet|yasi)\w*|nerde otur\w*|ofis\w* (\w+ )?(uzak|yakin|gel|ulas)\w*|ulasim\w*|gidip gel\w*|hibrit\w*|uzaktan calis\w*|seyahat\w*|sehir disi\w*|yogun (\w+ )?(tempo|donem|calisma|is yuku)\w*|yogunlu\w*|tempo\w*|fazla mesai\w*|mesai\w* (kal|sonra)\w*|hafta sonu\w*|gec saat\w*|is yuku\w*) /;
  const UYUM_EN = / (salary|compensation|pay (expectation|range)s?|expected pay|do you live|commut\w*|relocat\w*|our (office|location)|on site|onsite|hybrid|remote|remotely|travel\w*|busy (season|period)s?|overtime|long hours|weekends?|fast paced|workload) /;

  /* ---------- 6) "Hiç yaptın mı, kullandın mı?" ---------- */
  const YAPTIN = / (yaptiniz mi|yaptin mi|yapmis miydiniz|yapmis miydin|yapiyor muydunuz|kullandiniz mi|kullandin mi|kullanmis miydiniz|kullanmis miydin|kullaniyor muydunuz|kullaniyor musunuz|calistiniz mi|calistin mi|calismis miydiniz|hazirladiniz mi|hazirladin mi|hazirliyor muydunuz|verdiniz mi|gonderdiniz mi|bulundunuz mu|tuttunuz mu|yuruttunuz mu|ilgilendiniz mi|(deneyim|tecrube|bilgi)\w* (var mi\w*|oldu mu|mevcut mu)|(deneyim|tecrube)(iniz|in) (nedir|ne duzeyde|ne kadar)|biliyor musunuz|biliyor musun|hakim misiniz|hakim misin|have you (ever |also |personally )?(used|done|worked|prepared|filed|handled|submitted|managed|processed|run|dealt)|did you (ever |personally |actually )?(use|do|prepare|handle|file|run|process|submit|manage)|do you have (any )?(\w+ )?experience|(any|your|what) experience (with|in)|experience do you have|are you familiar|do you know) /;
  const BIZZAT = / (hic|bizzat|kendiniz|tek basiniza|fiilen|gercekten|ever|personally|yourself|actually|hands on) /;
  const RISKLI = / (mikro|netsis\w*|zirve|parasut|oracle|netsuite|dynamics|navision|power bi|vba|python|tuik\w*|tcmb\w*|merkez bankasi\w*|turkstat|cbrt|central bank|karsit inceleme\w*|cross ?checks?|bordro\w*|payroll|ssi|ar ge\w*|arge\w*|r d|tesvik\w*|incentives?|teknokent\w*|transfer fiyat\w*|transfer pricing|e defter\w*|e ledger|konsolid\w*|consolidat\w*|tfrs\w*|ufrs\w*|ifrs\w*|kdv iade\w*|vat refunds?|bagimsiz denetim\w*|audits?|vergi inceleme\w*|tasfiye\w*|liquidation|sirket kurulus\w*|butce\w*|budget\w*|epias\w*|yekdem\w*) /;

  /* ---------- 7) Kısa teknik / kavram sorusu ---------- */
  const TERIM = / (kdv\w*|muhsgk\w*|muhtasar\w*|stopaj\w*|tevkifat\w*|mizan\w*|tahakkuk\w*|virman\w*|beyanname\w*|tfrs\w*|tms|ufrs\w*|vuk\w*|ertelenmis vergi\w*|damga vergisi\w*|kurumlar vergisi\w*|gecici vergi\w*|e defter\w*|tek duzen\w*|\d{3} (hesa\w*|nolu)|aktiflestir\w*|yeniden degerleme\w*|kidem\w*|mutabakat\w*|vat|withholding|accruals?|deferred tax\w*|ifrs\w*|trial balance|journal entr\w*|corporate tax|stamp tax|reconciliations?) /;
  const SORU = / (nedir|ne|ne demek|nasil|hangi|kac|what|whats|how|when|which|explain|define|acikla\w*|anlat\w*) /;
  const KISA_KELIME = 10;
  // "Beyanname döneminde fazla mesai oluyor, uygun musunuz?": teknik kelime geçse de soru adayın kendisinedir
  const KISISEL = / (uygun mu\w*|sizin icin|size uyar mi|sorun (olur|olusturur) mu|(calisabilir|gelebilir|kalabilir|uyum saglayabilir|katlanabilir) mis\w*|are you (ok|okay|fine|comfortable|willing|able)|can you work|would you be) /;

  /* ---------- Soru cümlesi: görüşmecinin girişteki kendi anlatımı ("uluslararası müşterilerimiz var. Kendinizden bahseder misiniz?") etiket üretmez ---------- */
  const SORAN = / (mi|mu|misin\w*|musun\w*|miydi\w*|muydu\w*|miyiz|muyuz|ne|nedir|neler\w*|neden|niye|nicin|nasil\w*|hangi\w*|kac\w*|kim\w*|nerede|nereden|anlat\w*|acikla\w*|bahse\w*|what|whats|how|why|when|which|where|who|tell|describe|explain|do you|did you|have you|are you|can you|could you|would you|will you|is there) /;
  // Kendi konusu olmayan kısa soru: "Sıkılmaz mısınız?", "Uygun musunuz?", "Neden?", "Is that okay for you?"
  const BAGLAMLI = /^ (?:(?:siz|sizi|sizin|sizce|icin|peki|bu|bunu|buna|bu konuda|acaba|and|so|but) )*(?:neden\w*|niye|nicin|uygun mu\w*|(?:sikilmaz|sikilir|zorlanmaz|zorlanir|yorulmaz) mis\w*|(?:sikar|zorlar|yorar|uyar) mi|ne dersiniz|ne dusunuyor\w*|(?:sorun )?olur mu|nasil (?:bakar|bakiyor|karsila|degerlendir)\w*|ne yapar\w*|(?:aciklar|anlatir) mis\w*|why(?: is that| not)?|(?:is|would) (?:that|this|it) (?:be )?(?:ok|okay|fine|a problem)(?: (?:for|with) you)?|are you (?:ok|okay|fine|comfortable) with (?:that|this|it)|what do you think|can you explain(?: (?:that|this|it))?) $/;
  function soruCumlesi(soru) {
    const c = (String(soru || '').match(/[^.!?…\n]+[.!?…]*/g) || []).filter((x) => /[a-zçğıöşü0-9]/i.test(x));
    if (c.length < 2) return [String(soru || '')];
    const i = c.map((x, k) => (x.includes('?') || SORAN.test(duz(x)) ? k : -1)).filter((k) => k >= 0);
    if (!i.length) return [c.join(' ')];
    const sorular = i.map((k) => c[k]).join(' ');
    const son = i[i.length - 1];
    return son > 0 && BAGLAMLI.test(duz(c[son])) ? [sorular, `${c[son - 1]} ${c[son]}`] : [sorular];
  }

  function sec(n, tur, soru) {
    const teknik = TEKNIK.test(n);
    const reel = REEL.test(n) && !KENDI_SEKTORU.test(n);
    const dan = DANISMAN.test(n);
    if (!teknik && (reel || dan)) {
      const karar = KARAR.test(n) || (reel && dan);
      // Danışmanlık firmasında reel sektörün adı geçiyorsa soru zaten budur; diğer hâllerde bir tercih sözü aranır
      if (tur === 'danisman' && (karar || / reel sektor\w* /.test(n))) return 'danismanlik';
      if (tur === 'reel' && dan && karar) return 'sirketici';
      if (tur !== 'danisman' && tur !== 'reel' && karar) return 'yon';
    }
    if (!teknik && (AYRILMA.test(n) || AYRILMA_EN.test(n))) return 'baglilik';
    if (KRIZ.test(n) || KRIZ_EN.test(n)) return 'kriz';
    if (!teknik && (AKICILIK.test(n) || AKICILIK_EN.test(n))) return 'akicilik';
    if ((!teknik || KISISEL.test(n)) && (UYUM.test(n) || UYUM_EN.test(n))) return 'uyum';
    if (YAPTIN.test(n) && (BIZZAT.test(n) || RISKLI.test(n))) return 'durustluk';
    if (n.trim().split(' ').length <= KISA_KELIME && (KAVRAM.kavramlar(soru).length || KAVRAM.enKavramlar(soru).length || (TERIM.test(n) && (SORU.test(n) || YAPTIN.test(n))))) return 'kavram';
    return '';
  }

  function niyet(soru, { tur = '' } = {}) {
    let id = ''; let c = ''; let n = '';
    for (c of soruCumlesi(soru)) { n = duz(c); id = n.length < 5 ? '' : sec(n, tur, c); if (id) break; }
    if (!id) return null;
    const e = ETIKET[id];
    const en = TR_SOZ.test(n) ? false : EN_SOZ.test(n) || (id === 'kavram' && !KAVRAM.kavramlar(c).length && KAVRAM.enKavramlar(c).length > 0);
    return { id, tuzak: e[2], en, metin: `🎯 ${e[2] ? (en ? 'Trap' : 'Tuzak') : (en ? 'Testing' : 'Ölçüm')}: ${e[en ? 1 : 0]}` };
  }

  return { niyet, ETIKET };
}));
