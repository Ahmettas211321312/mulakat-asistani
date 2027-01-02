// Ortak IPC ve yedek şeması. Yalnız bilinen alanları yeni nesnelere kopyalar.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VERI = api;
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const validKey = k => k && !/^(?:__proto__|prototype|constructor|gmKey|dgKey|gistPat|gmKeyEnc|dgKeyEnc|gistPatEnc|apiKey|token|password|authorization|secret)$/i.test(k);
  function fields(src, names) {
    const out = {};
    for (const k of names.split(' ')) {
      if (Object.hasOwn(src, k) && ['string', 'boolean', 'number'].includes(typeof src[k])) out[k] = src[k];
    }
    return out;
  }
  const strings = a => a.filter(x => typeof x === 'string');
  function history(x) {
    const h = fields(x, 'q a ts spoken type cardType badge strip edited identityVersion');
    if (Array.isArray(x.mevzuat)) h.mevzuat = strings(x.mevzuat);
    if (object(x.cal)) h.cal = fields(x.cal, 'raw final shifted finalSpoken');
    return h;
  }
  function profile(x) {
    const p = fields(x, 'companyInfo companyUrl jdUrl updatedAt sector roleFocus sectorAccountingBrief sectorContextEnabled sectorManual sectorAt');
    if (Array.isArray(x.sectorQuestions)) p.sectorQuestions = strings(x.sectorQuestions);
    return p;
  }
  /* Masraf modülü (masraf_motoru.js): { [şirket]: { politika, fisler[], dosyalar[], sira, siraD } }. Yalnız bilinen alanlar, türü ve sınırıyla alınır;
   * başka şirketin kimliğini (companyId) taşıyan kayıt bu şirketin altına yazılmış olsa da atılır. Belge görüntüsü saklanmaz: şemada alanı yoktur */
  const M = Object.freeze({ fis: 2000, dosya: 300, kalem: 100, gecmis: 40, tutar: 1e11 }); // masraf_motoru.js MAX ile aynı
  const met = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
  const say = (x, ust = M.tutar) => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= ust ? x : null);
  const sec = (x, liste, yoksa) => (liste.includes(x) ? x : yoksa);
  const gun = x => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : '');
  const vkn = x => (/^\d{10,11}$/.test(x) ? String(x) : '');
  // Para birimi kodu: yalnız gerçekten TL olan ya da hiç yazmayan TRY olur. Tanınmayan kod (ör. KR) yabancı para olarak kalır ki fiş TL sanılıp işlenmesin
  const paraKodu = x => {
    const s = String(x === null || x === undefined ? '' : x).slice(0, 40).toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f\s.,()/]/g, '');
    if (!s || /^(?:NULL|YOK|-+)$/.test(s) || /^(?:TL|TRY|TRL|₺|TURKLIRASI)+$/.test(s)) return 'TRY';
    const k = { $: 'USD', '€': 'EUR', '£': 'GBP' }[s] || s.replace(/[^A-Z]/g, '').slice(0, 3); return !k || k === 'TRY' ? 'XXX' : k; // XXX: ISO 4217'de "para birimi belli değil"
  };
  const parca = (x, n, f) => (Array.isArray(x) ? x.filter(object).slice(0, n).map(f) : []);
  const DURUM = ['taslak', 'uyarili', 'onaylandi', 'reddedildi', 'muhasebelesti'];
  const KARSI = ['335', '320', '195', '309']; // masraf_motoru.js KARSI ile aynı
  const ODEME = ['102', '100']; const CARI = ['335', '320']; // eski kayıtta yoktur ve öyle kalır: varsayılan yazılırsa geçmiş fişe ikinci bir ödeme kaydı eklenir
  const kimlikli = x => typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) && validKey(x.id);
  // Muhasebe kaydının en son geri alındığı an (0: hiç). Kalıcı alandır; alanı olmayan eski kayıtta durum geçmişinden bulunur
  const geriZamani = x => {
    const g = Array.isArray(x.gecmis) ? x.gecmis.filter(object) : []; let t = say(x.geri, 1e14) || 0;
    g.forEach((y, i) => { if (i && g[i - 1].durum === 'muhasebelesti' && y.durum !== 'muhasebelesti') t = Math.max(t, say(y.an, 1e14) || 0); }); return t;
  };
  const geriAlan = x => { const t = geriZamani(x); return t > 0 ? { geri: t } : {}; };
  const masrafKayit = (x, sirket) => ({
    id: x.id, companyId: sirket, no: Math.max(1, Math.floor(say(x.no, 1e9) || 1)), personel: met(x.personel, 60), durum: sec(x.durum, DURUM, 'taslak'), neden: met(x.neden, 200), an: say(x.an, 1e14) || 0, ts: say(x.ts, 1e14) || 0,
    gecmis: (Array.isArray(x.gecmis) ? x.gecmis.filter(object).slice(-M.gecmis) : []).map(g => ({ an: say(g.an, 1e14) || 0, durum: sec(g.durum, DURUM, 'taslak'), neden: met(g.neden, 200), kim: met(g.kim, 60) })), ...geriAlan(x)
  });
  const masrafBelge = b => ({
    tur: sec(b.tur, ['okc_fisi', 'e_arsiv_fatura', 'pos_slip', 'bilgi_fisi', 'diger'], 'diger'), turAd: met(b.turAd, 60), ibare: met(b.ibare, 200), tarih: gun(b.tarih), saat: met(b.saat, 5), satici: met(b.satici, 80), vkn: vkn(b.vkn), aliciUnvan: met(b.aliciUnvan, 80), aliciVkn: vkn(b.aliciVkn), no: met(b.no, 40), plaka: met(b.plaka, 12), pb: paraKodu(b.pb),
    kalemler: parca(b.kalemler, M.kalem, k => ({ ad: met(k.ad, 60), kat: met(k.kat, 30), o: say(k.o, 100), t: say(k.t), ...(k.vergi === true ? { vergi: true } : {}) })), kdvler: parca(b.kdvler, 8, k => ({ o: say(k.o, 100), k: say(k.k) })), toplamKdv: say(b.toplamKdv), toplam: say(b.toplam), gun: say(b.gun, 366), gece: say(b.gece, 366),
    okunamayan: parca(b.okunamayan, 12, k => ({ alan: met(k.alan, 20), neden: met(k.neden, 120) })), elle: b.elle === true
  });
  function masraf(sirket, x) {
    const p = object(x.politika) ? x.politika : {}; const kendi = (l, n) => (Array.isArray(l) ? l.filter(y => object(y) && y.companyId === sirket && kimlikli(y)).slice(-n) : []);
    const politika = { haftaSonu: p.haftaSonu !== false, giderYeri: sec(p.giderYeri, ['770', '760', '740'], '770'), karsi: sec(p.karsi, KARSI, '335'), kkeg: sec(p.kkeg, ['689', 'gider'], '689'), kapaliDonem: gun(p.kapaliDonem), vkn: vkn(p.vkn), ts: say(p.ts, 1e14) || 0 };
    for (const k of ['yemek', 'konaklama', 'ulasim', 'yakit', 'onayEsik']) { const v = say(p[k]); politika[k] = v > 0 ? v : null; }
    return {
      politika, sira: Math.max(0, Math.floor(say(x.sira, 1e9) || 0)), siraD: Math.max(0, Math.floor(say(x.siraD, 1e9) || 0)),
      fisler: kendi(x.fisler, M.fis).filter(f => object(f.belge)).map(f => ({ ...masrafKayit(f, sirket), kaynak: sec(f.kaynak, ['gorsel', 'pdf', 'elle'], 'elle'), dosya: met(f.dosya, 80), seyahat: met(f.seyahat, 40), giderYeri: sec(f.giderYeri, ['770', '760', '740'], '770'), karsi: sec(f.karsi, KARSI, '335'), ...(ODEME.includes(f.odeme) ? { odeme: f.odeme } : {}), farkli: f.farkli === true, belgeOnay: f.belgeOnay === true, belgesiz: met(f.belgesiz, 60), belge: masrafBelge(f.belge),
        ...(object(f.sabit) ? { sabit: { kkeg: sec(f.sabit.kkeg, ['689', 'gider'], '689'), ihlal: parca(f.sabit.ihlal, 8, i => ({ tur: met(i.tur, 20), mesaj: met(i.mesaj, 300) })), onay: met(f.sabit.onay, 200) } } : {}) })),
      dosyalar: kendi(x.dosyalar, M.dosya).map(d => ({ ...masrafKayit(d, sirket), baslik: met(d.baslik, 80), bas: gun(d.bas), bit: gun(d.bit), butce: say(d.butce) > 0 ? d.butce : null, avans: say(d.avans) > 0 ? d.avans : null, ...(CARI.includes(d.cari) ? { cari: d.cari } : {}), iade: sec(d.iade, ['102', '100'], '102'), kayit: gun(d.kayit), ...(typeof d.onayIz === 'string' ? { onayIz: met(d.onayIz, 120) } : {}),
        ...(object(d.kapanis) && Array.isArray(d.kapanis.fisler) ? { kapanis: { fisler: d.kapanis.fisler.filter(i => typeof i === 'string' && /^[\w-]{1,40}$/.test(i)).slice(0, M.fis), iz: met(d.kapanis.iz, 120) } } : {}) }))
    };
  }
  /* Takvim uzatmaları, kapanış listesi, banka kuralları ve kayıtlı kur: yalnız bilinen alanlar, sınırıyla. Başvuru, teklif ve nakit planı kayıtlarının
   * ekranı kaldırıldı; eski kayıt silinmesin ve yedekten geri gelsin diye şemaları burada durur */
  const harita = (x, n, f) => Object.fromEntries(Object.entries(object(x) ? x : {}).filter(([k]) => validKey(k) && k.length <= 60).slice(0, n).map(([k, y]) => [k, f(y)]).filter(([, y]) => y !== null));
  const BASVURU_ASAMA = ['basvuru', 'ik', 'teknik', 'teklif', 'ret'];
  const MUK_YUK = ['kdv1', 'kdv2', 'muhsgk', 'gecici', 'yillik']; const MUK_DURUM = ['bekliyor', 'hazir', 'verildi', 'odendi']; const NAKIT_VERGI = ['kdv1', 'kdv2', 'muhsgk', 'gecici', 'yillik']; // mukellef.js YUK / DURUM ile aynı
  const aralik = (v, alt, ust, yoksa) => (Number.isInteger(v) && v >= alt && v <= ust ? v : yoksa); const arti = (v, ust) => { const n = say(v, ust); return n > 0 ? n : 0; };
  const adet = v => (Number.isInteger(v) && v >= 0 && v <= 1e6 ? v : 0);
  const kovalar = a => (Array.isArray(a) ? a.slice(0, 60).map(adet) : []);
  const defter = {
    vergiUzatma: x => harita(x, 500, y => (object(y) && gun(y.tarih) ? { tarih: y.tarih, not: met(y.not, 240), link: met(y.link, 500), ts: say(y.ts, 1e14) || 0 } : null)),
    kapanisListesi: x => { const y = object(x) ? x : {}; return { donem: harita(y.donem, 400, d => harita(d, 300, t => say(t, 1e14))), ozel: (Array.isArray(y.ozel) ? y.ozel : []).filter(o => object(o) && kimlikli(o) && ['ay', 'uc', 'yil'].includes(o.tur) && met(o.ad, 120)).slice(0, 200).map(o => ({ id: o.id, tur: o.tur, ad: met(o.ad, 120) })) }; },
    // Otomatik tikin izi (renderer/kapanis_denetim.js): 1 otomatik tiklendi, 2 elle kaldırıldı. Yalnız bu cihazda durur; yedeğe ve eşitlemeye girmez
    kapanisOto: x => harita(x, 400, d => harita(d, 60, t => (t === 1 || t === 2 ? t : null))),
    basvurular: x => (Array.isArray(x) ? x : []).filter(o => object(o) && kimlikli(o) && validKey(met(o.sirket, 80))).slice(0, 300).map(o => ({ id: o.id, sirket: met(o.sirket, 80), pozisyon: met(o.pozisyon, 100), asama: sec(o.asama, BASVURU_ASAMA, 'basvuru'), tarih: gun(o.tarih), beklenti: met(o.beklenti, 60), teklif: met(o.teklif, 60), ilan: met(o.ilan, 12000), sorular: met(o.sorular, 6000), notlar: met(o.notlar, 6000), ts: say(o.ts, 1e14) || 0 })),
    // Silme izleri (renderer/silme.js): yalnız "<tür>:<kimlik>" anahtarı ve zaman; en yeni 3.000 iz
    silinenler: x => Object.fromEntries(Object.entries(object(x) ? x : {}).filter(([k, y]) => /^(?:b|u|k|d|mf|md|p|t|m|n|c):[^\u0000-\u001f]{1,170}$/.test(k) && object(y) && say(y.ts, 1e14) > 0).sort((a, b) => b[1].ts - a[1].ts).slice(0, 3000).map(([k, y]) => [k, y.geri === true ? { ts: y.ts, geri: true } : { ts: y.ts }])),
    bankaKurallari: x => (Array.isArray(x) ? x : []).filter(object).slice(0, 200).map(o => ({ id: met(o.id, 40), ad: met(o.ad, 60), kelime: met(o.kelime, 300), yon: sec(o.yon, ['giris', 'cikis', 'her'], 'her'), hesap: met(o.hesap, 24) })),
    // Gecikme eğilimi (renderer/gecikme.js): gün → 100 ms'lik kovalarda cevap sayıları. Yalnız sayı; en yeni 60 gün
    gecikmeGunluk: x => Object.fromEntries(Object.entries(object(x) ? x : {}).filter(([k, y]) => gun(k) && object(y)).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 60)
      .map(([k, y]) => [k, { n: adet(y.n), hata: adet(y.hata), spec: adet(y.spec), ilk: kovalar(y.ilk), stt: kovalar(y.stt), model: kovalar(y.model) }])),
    // Eski teklif karşılaştırma kayıtları, mükellef panosu (renderer/mukellef.js) ve eski nakit planı: yalnız bilinen alanlar, sınırıyla
    teklifler: x => (Array.isArray(x) ? x : []).filter(o => object(o) && kimlikli(o) && validKey(met(o.ad, 60)) && say(o.maas, 1e8) > 0).slice(0, 12).map(o => ({ id: o.id, ad: met(o.ad, 60), tur: sec(o.tur, ['brut', 'net'], 'brut'), maas: o.maas, maasSayisi: aralik(o.maasSayisi, 12, 16, 12), prim: arti(o.prim, 1e9), primAy: aralik(o.primAy, 1, 12, 3), imza: arti(o.imza, 1e9), yanAylik: arti(o.yanAylik, 1e7), yanYillik: arti(o.yanYillik, 1e8), uzaktan: aralik(o.uzaktan, 0, 5, 0), not: met(o.not, 300), ts: say(o.ts, 1e14) || 0 })),
    teklifAyar: x => (object(x) ? { yil: aralik(x.yil, 2026, 2040, 2026), yilElle: x.yilElle === true, bas: aralik(x.bas, 1, 12, 1), devir: arti(x.devir, 1e9), mevcut: arti(x.mevcut, 1e8), hedef: arti(x.hedef, 1e8), alt: arti(x.alt, 1e8), tesvik: sec(x.tesvik, ['yok', 'genel', 'imalat'], 'genel') } : {}),
    mukellefler: x => (Array.isArray(x) ? x : []).filter(o => object(o) && kimlikli(o) && validKey(met(o.ad, 80))).slice(0, 200).map(o => ({ id: o.id, ad: met(o.ad, 80), tur: sec(o.tur, ['kurum', 'sahis'], 'kurum'), berat: sec(o.berat, ['ay', 'uc', 'yok'], 'ay'), yuk: (Array.isArray(o.yuk) ? o.yuk : []).filter((k, i, l) => MUK_YUK.includes(k) && l.indexOf(k) === i), vkn: vkn(o.vkn), bas: gun(o.bas), not: met(o.not, 300), ts: say(o.ts, 1e14) || 0 })),
    mukellefDurum: x => Object.fromEntries(Object.entries(object(x) ? x : {}).filter(([k, y]) => /^[\w-]{1,40}\|[\w:-]{3,24}$/.test(k) && validKey(k.slice(0, k.indexOf('|'))) && object(y) && MUK_DURUM.includes(y.d)).sort((a, b) => (say(b[1].ts, 1e14) || 0) - (say(a[1].ts, 1e14) || 0)).slice(0, 6000).map(([k, y]) => [k, { d: y.d, ts: say(y.ts, 1e14) || 0 }])),
    nakitPlan: x => harita(x, 201, p => (object(p) ? { acilis: say(p.acilis) || 0, kalemler: parca(p.kalemler, 300, k => ({ id: kimlikli(k) ? k.id : '', ad: met(k.ad, 60), yon: sec(k.yon, ['giris', 'cikis'], 'cikis'), tutar: say(k.tutar) > 0 ? k.tutar : 0, tarih: gun(k.tarih), tekrar: sec(k.tekrar, ['yok', 'hafta', 'ay'], 'yok'), bitis: gun(k.bitis), ts: say(k.ts, 1e14) || 0 })).filter(k => k.id && k.ad && k.tutar && k.tarih),
      vergi: Object.fromEntries(NAKIT_VERGI.map(k => [k, object(p.vergi) ? arti(p.vergi[k], 1e11) : 0]).filter(([, v]) => v > 0)), gecikme: aralik(p.gecikme, 0, 120, 0), kesinti: aralik(p.kesinti, 0, 100, 0), ts: say(p.ts, 1e14) || 0 } : null)),
    // Terim ve soru kartları (renderer/kart.js): kullanıcının kendi kartları ve aralıklı tekrar ilerlemesi (kutu 1–5, sıradaki gün). Kart anahtarı: t terim · k kendi kartı · s eski sorulan soru kartı
    kartlar: x => (Array.isArray(x) ? x : []).filter(o => object(o) && kimlikli(o) && met(o.on, 300).trim() && met(o.arka, 600).trim()).slice(0, 300).map(o => ({ id: o.id, on: met(o.on, 300), arka: met(o.arka, 600), ts: say(o.ts, 1e14) || 0 })),
    kartIlerleme: x => Object.fromEntries(Object.entries(object(x) ? x : {}).filter(([k, y]) => /^(?:t|s|k|z):[\w-]{1,40}$/.test(k) && validKey(k.slice(2)) && object(y) && Number.isInteger(y.k) && y.k >= 1 && y.k <= 5 && gun(y.son)).sort((a, b) => (say(b[1].ts, 1e14) || 0) - (say(a[1].ts, 1e14) || 0)).slice(0, 2000).map(([k, y]) => [k, { k: y.k, son: y.son, n: adet(y.n), ts: say(y.ts, 1e14) || 0, ...(gun(y.ilk) ? { ilk: y.ilk } : {}) }])),
    hizliKur: x => (object(x) && gun(x.tarih) ? { tarih: x.tarih, an: say(x.an, 1e14) || 0, kur: harita(x.kur, 10, k => (object(k) && say(k.alis, 1e5) > 0 && say(k.satis, 1e5) > 0 ? { alis: k.alis, satis: k.satis } : null)) } : {})
  };
  // Yedek biçimi 2'yi okuyan sürümün tanımadığı alan ya da hesap var mı? (temizlenmiş masraf verisi; yedek.js FORMAT_ODEME)
  const masrafYeniAlan = m => Object.values(m).some(({ politika: p, fisler, dosyalar }) => !!(p.kapaliDonem || p.vkn || p.karsi === '320') || dosyalar.some(d => !!d.cari)
    || fisler.some(f => !!(f.odeme || f.belgesiz || f.karsi === '320' || f.belge.aliciVkn || f.belge.aliciUnvan)));
  const lists = {
    answerEdits: 'id q a norm lock calcSig calSig isEn cardType badge ts uses lastUsed companyKey identityVersion',
    provaHistory: 'id score pass ts konu kelime sn hiz dolgu star',
    zayifIzler: 'konu tur ts', // canlıda kısaltılan / düzeltilen cevabın yalnız konusu (renderer/prova_akis.js)
    mevzuatDuzeltmeleri: 'block eski yeni kaynak aciklama tarih'
  };
  function clean(k, v) {
    if (v == null) return v;
    if (Object.hasOwn(defter, k)) return defter[k](v);
    if (Object.hasOwn(lists, k)) return Array.isArray(v) ? v.filter(object).map(x => fields(x, lists[k])) : [];
    if (k === 'kimlikProfil') return object(v) ? fields(v, 'surum yil lise universite ilce il smmm sirketler programlar isler detay askerlik ingilizce baslama ek') : {};
    if (!['companyProfiles', 'companyHistories', 'companyNotes', 'jdProfiles', 'planHazir', 'masraf'].includes(k)) return v;
    const out = {};
    for (const [name, x] of Object.entries(object(v) ? v : {})) {
      if (!validKey(name)) continue;
      if (k === 'companyProfiles' && object(x)) out[name] = profile(x);
      if (k === 'companyHistories' && Array.isArray(x)) out[name] = x.filter(object).slice(-40).map(history);
      if (k === 'masraf' && object(x)) out[name] = masraf(name, x);
      if ((k === 'companyNotes' || k === 'jdProfiles') && typeof x === 'string') out[name] = x;
      if (k === 'planHazir' && ['string', 'boolean', 'number'].includes(typeof x)) out[name] = x;
    }
    return out;
  }

  function redact(value, keys = []) {
    let s = String(value instanceof Error ? value.stack || value.message : value);
    for (const k of keys) if (typeof k === 'string' && k.length >= 4) s = s.split(k).join('[gizli]');
    return s.replace(/AIza[\w-]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_\w{20,}|\b[a-f\d]{40}\b/gi, '[gizli]')
      .replace(/((?:x-goog-api-key|api[-_]?key|gmKey|dgKey|secret|password|access_token|[?&]key|authorization|token)["']?\s*[:=,]\s*["']?(?:(?:bearer|token)\s+)?|\bbearer\s+)[^\s"'&,}]+/gi, '$1[gizli]');
  }
  function scrub(x, keys) {
    if (typeof x === 'string') return redact(x, keys);
    if (Array.isArray(x)) return x.map(y => scrub(y, keys));
    if (!object(x)) return x;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [redact(k, keys), scrub(v, keys)]));
  }
  function protectLogs(logger, keys) {
    for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
      if (typeof logger[k] !== 'function') continue;
      const write = logger[k].bind(logger);
      logger[k] = (...args) => write(...args.map(x => redact(x, keys())));
    }
  }
  return { clean, paraKodu, geriZamani, masrafYeniAlan, validKey, redact, scrub, protectLogs, MASRAF_SINIR: M };
}));
