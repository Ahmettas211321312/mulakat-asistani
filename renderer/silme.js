/* ============================================================
 * Copilot PRO — Silme izi (tombstone): senkronda "Birleştir" silinen kaydı geri getirmesin (saf mantık)
 *  • Kayıt silinince kimliği ve zamanı 'silinenler' haritasına yazılır: { "<tür>:<kimlik>": { ts } }. Kaydın kendisi ve içeriği saklanmaz.
 *  • Silme tek yerden yakalanır: app.js store.set / store.merge eski ve yeni değeri karşılaştırır (izle). Silen düğmelerin hiçbiri değişmez.
 *  • Birleştirmede iz, kaydın son değişiklik zamanından (ts) yeniyse kayıt düşer; kayıt izden sonra değiştiyse kalır.
 *    Zamanı olmayan kayıtta (şirket profili, kapanış listesine eklenen madde) iz varsa kayıt düşer; aynı adla yeniden açılırsa iz "geri alındı" olur.
 *  • İki cihazın izleri anahtar anahtar birleşir, yeni olan geçerlidir. 400 günden eski izler ve 3.000'i aşanlar atılır.
 * Türler: b başvuru · u süre uzatımı · k kapanış maddesi · d düzenlenmiş cevap · mf masraf fişi · md seyahat dosyası · p şirket profili ·
 *         t teklif · m mükellef · n nakit kalemi (plan|kimlik) · c kendi kartı (renderer/kart.js)
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SILME = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const GUN = 86400000; const OMUR = 400 * GUN; const EN_COK = 3000; const ANAHTAR = /^(?:b|u|k|d|mf|md|p|t|m|n|c):[^\u0000-\u001f]{1,170}$/;
  const obj = (v) => (!!v && typeof v === 'object' && !Array.isArray(v) ? v : {}); const dizi = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []); const kimlik = (x) => (typeof x.id === 'string' && x.id ? x.id : '');
  const PROFIL = ['jdProfiles', 'companyNotes', 'companyProfiles', 'companyHistories', 'masraf']; // şirket adıyla tutulan haritalar
  // Depodaki değer → [[anahtar, ts]]: o an var olan kayıtlar
  const TUR = {
    basvurular: (v) => dizi(v).filter(kimlik).map((x) => [`b:${x.id}`, Number(x.ts) || 0]),
    vergiUzatma: (v) => Object.entries(obj(v)).map(([k, x]) => [`u:${k}`, Number(x && x.ts) || 0]),
    kapanisListesi: (v) => dizi(obj(v).ozel).filter(kimlik).map((x) => [`k:${x.id}`, 0]),
    answerEdits: (v) => dizi(v).filter(kimlik).map((x) => [`d:${x.id}`, Number(x.ts) || 0]),
    masraf: (v) => Object.entries(obj(v)).flatMap(([ad, m]) => [...dizi(obj(m).fisler).filter(kimlik).map((x) => [`mf:${ad}|${x.id}`, Number(x.ts) || 0]), ...dizi(obj(m).dosyalar).filter(kimlik).map((x) => [`md:${ad}|${x.id}`, Number(x.ts) || 0])]),
    jdProfiles: (v) => Object.keys(obj(v)).map((ad) => [`p:${ad}`, 0]),
    teklifler: (v) => dizi(v).filter(kimlik).map((x) => [`t:${x.id}`, Number(x.ts) || 0]),
    mukellefler: (v) => dizi(v).filter(kimlik).map((x) => [`m:${x.id}`, Number(x.ts) || 0]),
    nakitPlan: (v) => Object.entries(obj(v)).flatMap(([plan, p]) => dizi(obj(p).kalemler).filter(kimlik).map((x) => [`n:${plan}|${x.id}`, Number(x.ts) || 0])),
    kartlar: (v) => dizi(v).filter(kimlik).map((x) => [`c:${x.id}`, Number(x.ts) || 0])
  };
  const temiz = (m) => Object.fromEntries(Object.entries(obj(m)).filter(([k, e]) => ANAHTAR.test(k) && e && typeof e === 'object' && Number.isFinite(e.ts) && e.ts > 0).map(([k, e]) => [k, e.geri === true ? { ts: e.ts, geri: true } : { ts: e.ts }]));
  const etkin = (m, k, ts) => { const e = m[k]; return !!e && !e.geri && e.ts >= (Number(ts) || 0); };
  function buda(m, an = Date.now()) {
    const l = Object.entries(temiz(m)).filter(([, e]) => an - e.ts <= OMUR).sort((a, b) => b[1].ts - a[1].ts).slice(0, EN_COK); return Object.fromEntries(l);
  }
  // İki cihazın izleri: anahtar başına yeni olan; eşit zamanda silme geçerlidir
  function birlestir(a, b) {
    const o = { ...temiz(a) }; Object.entries(temiz(b)).forEach(([k, e]) => { const c = o[k]; if (!c || e.ts > c.ts || (e.ts === c.ts && !e.geri)) o[k] = e; }); return o;
  }
  /* store yazmadan önce: yaz = { anahtar: yeni değer }. Kaybolan kayıtların izini ekler; değişiklik yoksa null döner.
   * Şirket profili silinince o şirketin fişleri tek tek yazılmaz (profil izi hepsini kapsar) */
  function izle(depo, yaz, an = Date.now()) {
    if (api.sessiz) return null; const d = obj(depo); let m = null;
    Object.keys(obj(yaz)).forEach((key) => {
      if (!Object.hasOwn(TUR, key) || d[key] === undefined || d[key] === null) return; const yeni = new Set(TUR[key](yaz[key]).map((x) => x[0])); const kalan = key === 'masraf' ? obj(yaz[key]) : null;
      TUR[key](d[key]).forEach(([k]) => { if (yeni.has(k) || !ANAHTAR.test(k)) return; if (kalan && !Object.hasOwn(kalan, k.slice(3, k.lastIndexOf('|')))) return; m = m || { ...temiz(d.silinenler) }; m[k] = { ts: an }; });
    });
    return m ? buda(m, an) : null;
  }
  // Silindikten sonra yeniden açılan ya da değişen kayıt: iz "geri alındı" olur ki öbür cihazdaki eski iz onu silmesin
  function canlandir(depo, izler, an = Date.now()) {
    const d = obj(depo); const m = temiz(izler); if (!Object.keys(m).length) return m;
    Object.keys(TUR).forEach((key) => TUR[key](d[key]).forEach(([k, ts]) => { const e = m[k]; if (!e || e.geri) return; if (!ts) m[k] = { ts: Math.max(an, e.ts + 1), geri: true }; else if (ts > e.ts) m[k] = { ts, geri: true }; }));
    return m;
  }
  // veri: birleştirilmiş parça (yalnız içindeki anahtarlar süzülür) → izi yeni olan kayıtlar düşmüş kopya
  function uygula(veri, izler) {
    const m = temiz(izler); const v = { ...obj(veri) }; if (!Object.keys(m).length) return v; const sirketSilindi = (ad) => etkin(m, `p:${ad}`, 0);
    if (Array.isArray(v.basvurular)) v.basvurular = v.basvurular.filter((x) => !etkin(m, `b:${x && x.id}`, x && x.ts));
    if (Array.isArray(v.teklifler)) v.teklifler = v.teklifler.filter((x) => !etkin(m, `t:${x && x.id}`, x && x.ts));
    if (Array.isArray(v.mukellefler)) { v.mukellefler = v.mukellefler.filter((x) => !etkin(m, `m:${x && x.id}`, x && x.ts)); if (v.mukellefDurum && typeof v.mukellefDurum === 'object') { const var_ = new Set(v.mukellefler.map((x) => x.id)); v.mukellefDurum = Object.fromEntries(Object.entries(v.mukellefDurum).filter(([k]) => !etkin(m, `m:${k.slice(0, k.indexOf('|'))}`, 0) || var_.has(k.slice(0, k.indexOf('|'))))); } }
    if (v.nakitPlan && typeof v.nakitPlan === 'object' && !Array.isArray(v.nakitPlan)) v.nakitPlan = Object.fromEntries(Object.entries(v.nakitPlan).map(([plan, p]) => [plan, p && typeof p === 'object' && Array.isArray(p.kalemler) ? { ...p, kalemler: p.kalemler.filter((x) => !etkin(m, `n:${plan}|${x && x.id}`, x && x.ts)) } : p]));
    if (Array.isArray(v.kartlar)) { v.kartlar = v.kartlar.filter((x) => !etkin(m, `c:${x && x.id}`, x && x.ts)); if (v.kartIlerleme && typeof v.kartIlerleme === 'object') { const var_ = new Set(v.kartlar.map((x) => x.id)); v.kartIlerleme = Object.fromEntries(Object.entries(v.kartIlerleme).filter(([k]) => !k.startsWith('k:') || !etkin(m, `c:${k.slice(2)}`, 0) || var_.has(k.slice(2)))); } }
    if (Array.isArray(v.answerEdits)) v.answerEdits = v.answerEdits.filter((x) => !(x && x.id && etkin(m, `d:${x.id}`, x.ts)) && !(x && x.companyKey && sirketSilindi(x.companyKey)));
    if (v.vergiUzatma && typeof v.vergiUzatma === 'object') v.vergiUzatma = Object.fromEntries(Object.entries(v.vergiUzatma).filter(([k, x]) => !etkin(m, `u:${k}`, x && x.ts)));
    if (v.kapanisListesi && typeof v.kapanisListesi === 'object' && Array.isArray(v.kapanisListesi.ozel)) v.kapanisListesi = { ...v.kapanisListesi, ozel: v.kapanisListesi.ozel.filter((x) => !etkin(m, `k:${x && x.id}`, 0)) };
    PROFIL.forEach((key) => { if (v[key] && typeof v[key] === 'object' && !Array.isArray(v[key])) v[key] = Object.fromEntries(Object.entries(v[key]).filter(([ad]) => !sirketSilindi(ad))); });
    if (v.masraf) v.masraf = Object.fromEntries(Object.entries(v.masraf).map(([ad, x]) => [ad, x && typeof x === 'object' ? { ...x, ...(Array.isArray(x.fisler) ? { fisler: x.fisler.filter((f) => !etkin(m, `mf:${ad}|${f && f.id}`, f && f.ts)) } : {}), ...(Array.isArray(x.dosyalar) ? { dosyalar: x.dosyalar.filter((f) => !etkin(m, `md:${ad}|${f && f.id}`, f && f.ts)) } : {}) } : x]));
    return v;
  }
  const say = (izler) => Object.values(temiz(izler)).filter((e) => !e.geri).length;
  const api = { izle, canlandir, birlestir, uygula, buda, temiz, say, sessiz: false, TURLER: Object.keys(TUR) };
  return api;
}));
