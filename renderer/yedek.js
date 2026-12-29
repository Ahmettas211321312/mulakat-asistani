/* ============================================================
 * Copilot PRO — Yedek dışa/içe aktarma (JSON) — masaüstü ve PWA ortak
 * - Yalnızca aşağıdaki şemadaki kullanıcı verisi taşınır; cihaza özel ayarlar (pencere, ses kaynağı, yazı boyutu) taşınmaz
 * - API anahtarları yalnızca kutu işaretliyse eklenir
 * - İçe aktarma silmez, birleştirir: aynı adlı kayıtta yedekteki geçerli olur, cihazdaki diğer kayıtlar kalır
 * Mantık saf işlevlerde (Node'da test edilir); arayüz bağlama en altta.
 * ============================================================ */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./veri') : root.VERI);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEDEK = api;
}(typeof self !== 'undefined' ? self : this, function (V) {
  'use strict';
  const APP = 'CopilotPRO';
  const FORMAT = 1;
  const FORMAT_MASRAF = 2; // masraf kaydı içeren yedek: masrafı tanımayan eski sürüm onu sessizce atlamaz, "önce uygulamayı güncelle" der
  const FORMAT_ODEME = 3; // ödeme hesabı, çalışan cari (320), alıcı VKN, belgesiz ödeme ya da kapanmış dönem içeren masraf yedeği: biçim 2 okuyucusu bunları sessizce kırpardı
  const FORMAT_DEFTER = 4; // takvim uzatması, kapanış listesi, başvuru, banka kuralı ya da kur içeren yedek: eski sürüm bunları sessizce atardı
  const FORMAT_PANO = 5; // teklif, mükellef panosu ya da nakit planı içeren yedek: eski sürüm bunları sessizce atardı
  const DEFTER = ['basvurular', 'vergiUzatma', 'kapanisListesi', 'bankaKurallari', 'hizliKur'];
  const PANO = ['teklifler', 'mukellefler', 'nakitPlan']; // ayar ve durum haritası (teklifAyar, mukellefDurum) tek başına biçimi yükseltmez
  const FORMAT_KART = 6; // kendi kartları ya da kart ilerlemesi içeren yedek: eski sürüm bunları sessizce atardı
  const KART = ['kartlar', 'kartIlerleme'];
  const MAX_CHARS = 20 * 1024 * 1024;
  const SECRETS = ['dgKey', 'gmKey'];
  const EDITS_MAX = 300; // duzeltme.js MAX_ITEMS
  const LABELS = { jdProfiles: 'şirket profili', answerEdits: 'düzenlenmiş cevap', provaHistory: 'prova kaydı', companyHistories: 'şirket hafızası', basvurular: 'başvuru', vergiUzatma: 'süre uzatımı', teklifler: 'teklif', mukellefler: 'mükellef', nakitPlan: 'nakit planı', kartlar: 'kart' };

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const isStr = (v) => typeof v === 'string';
  const isBool = (v) => typeof v === 'boolean';
  const safeKey = (k) => !!k && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';

  const cleanMap = (ok) => (v) => {
    if (!isObj(v)) return undefined;
    const out = {};
    Object.keys(v).forEach((k) => { if (safeKey(k) && ok(v[k])) out[k] = v[k]; });
    return out;
  };
  const cleanList = (ok) => (v) => (Array.isArray(v) ? v.filter((x) => isObj(x) && ok(x)) : undefined);
  const pick = (ok) => (v) => (ok(v) ? v : undefined);
  const secret = pick((v) => isStr(v) && /^[\x21-\x7e]{8,400}$/.test(v));

  const mergeMap = (cur, inc) => ({ ...(isObj(cur) ? cur : {}), ...inc });
  // Aynı kimlikte yedekteki kayıt geçerli; ts varsa zamana göre sıralı, son `max` kayıt
  const mergeList = (idOf, max) => (cur, inc) => {
    const m = new Map();
    [...(Array.isArray(cur) ? cur.filter(isObj) : []), ...inc].forEach((x) => { const id = idOf(x); m.delete(id); m.set(id, x); });
    const list = [...m.values()].map((x, i) => [x, i]);
    list.sort((a, b) => ((a[0].ts || 0) - (b[0].ts || 0)) || (a[1] - b[1]));
    return list.map((x) => x[0]).slice(-max);
  };
  const mergeHistory = mergeList((x) => JSON.stringify([x.identityVersion, x.ts, x.type, x.q || x.spoken]), 40); // app.js MAX_HISTORY
  // Düzenlenmiş cevaplar (duzeltme.js): en yeni başta; aynı soruda en son düzenlenen kalır
  const mergeEdits = (cur, inc) => {
    const all = [...(Array.isArray(cur) ? cur.filter(isObj) : []), ...inc].map((x, i) => [x, i]);
    all.sort((a, b) => ((b[0].ts || 0) - (a[0].ts || 0)) || (b[1] - a[1]));
    const seen = new Set();
    const out = [];
    all.forEach(([x]) => {
      const scope = [x.companyKey, x.identityVersion];
      const ids = [JSON.stringify([...scope, 'id', x.id]), JSON.stringify([...scope, 'q', x.norm || x.q, x.lock || ''])];
      if ((x.id && seen.has(ids[0])) || seen.has(ids[1])) return;
      ids.forEach((k) => seen.add(k));
      out.push(x);
    });
    return out.slice(0, EDITS_MAX);
  };

  /* Masraf kayıtları (masraf_motoru.js), şirket bazında: aynı kimlikli kayıtta en son değişen geçerlidir. Muhasebeleşmiş kayıt, öbür tarafta
   * bilmediği bir geri alma olmadıkça üstündür: eski bir taslak onun yerine, eski bir muhasebe kaydı da geri alınmış kaydın yerine geçmez.
   * İki cihazda ayrı ayrı açılmış fişlerin numarası çakışırsa yedekten gelene yeni numara verilir. Sınırı aşan birleştirme sessizce kayıt düşürmez, hiç yapılmaz. */
  const yeniMi = (x, e) => { // x: yedekteki, e: cihazdaki
    const ustun = (a, b) => a.durum === 'muhasebelesti' && b.durum !== 'muhasebelesti' && V.geriZamani(a) >= V.geriZamani(b);
    if (ustun(x, e)) return true; if (ustun(e, x)) return false; return (x.ts || 0) > (e.ts || 0);
  };
  const mergeKayit = (cur, inc, ust, ad) => {
    const l = Array.isArray(cur) ? cur.filter(isObj) : []; const m = new Map(l.map((x) => [x.id, x])); const yeni = [];
    (Array.isArray(inc) ? inc.filter(isObj) : []).forEach((x) => { const e = m.get(x.id); if (!e) yeni.push(x); else { const geri = Math.max(V.geriZamani(x), V.geriZamani(e)); m.set(x.id, { ...(yeniMi(x, e) ? x : e), no: e.no, ...(geri ? { geri } : {}) }); } });
    if (m.size + yeni.length > ust) throw new Error(`${ad} sayısı birleşince ${(m.size + yeni.length).toLocaleString('tr-TR')} oluyor; sınır ${ust.toLocaleString('tr-TR')}. Yedek yüklenmedi: önce eski kayıtları Excel'e aktarıp sil.`);
    const dolu = new Set([...m.values()].map((x) => x.no)); let son = Math.max(0, ...dolu, ...yeni.map((x) => x.no || 0));
    yeni.sort((a, b) => (a.no || 0) - (b.no || 0)).forEach((x) => { const no = dolu.has(x.no) ? ++son : x.no; dolu.add(no); m.set(x.id, { ...x, no }); }); return [...m.values()];
  };
  const mergeMasraf = (cur, inc) => {
    const out = mergeMap(cur, {});
    Object.keys(inc).forEach((k) => {
      const e = isObj(out[k]) ? out[k] : {}; const y = inc[k]; const p = [e.politika, y.politika].filter(isObj).sort((a, b) => (b.ts || 0) - (a.ts || 0));
      out[k] = { ...e, ...y, politika: p[0] || {}, fisler: mergeKayit(e.fisler, y.fisler, V.MASRAF_SINIR.fis, `${k}: masraf fişi`), dosyalar: mergeKayit(e.dosyalar, y.dosyalar, V.MASRAF_SINIR.dosya, `${k}: seyahat dosyası`), sira: Math.max(e.sira || 0, y.sira || 0), siraD: Math.max(e.siraD || 0, y.siraD || 0) };
    });
    return out;
  };

  // Aynı kimlikte ts'si büyük olan kalır (başvuru, süre uzatımı)
  const yeniKalir = (e, y) => (!e || (y.ts || 0) >= (e.ts || 0) ? y : e);
  const mergeBasvuru = (cur, inc) => { const m = new Map((Array.isArray(cur) ? cur.filter(isObj) : []).map((x) => [x.id, x])); inc.forEach((x) => m.set(x.id, yeniKalir(m.get(x.id), x))); if (m.size > 300) throw new Error('Başvuru sayısı birleşince 300 sınırını aşıyor; önce eski kayıtları sil.'); return [...m.values()]; };
  const mergeUzatma = (cur, inc) => { const o = mergeMap(cur, {}); Object.keys(inc).forEach((k) => { o[k] = yeniKalir(o[k], inc[k]); }); return o; };
  const mergeKapanis = (cur, inc) => { const c = isObj(cur) ? cur : {}; const d = mergeMap(c.donem, {}); Object.keys(inc.donem || {}).forEach((k) => { d[k] = mergeMap(d[k], inc.donem[k]); }); const o = new Map([...(c.ozel || []), ...(inc.ozel || [])].map((x) => [x.id, x])); return { donem: d, ozel: [...o.values()] }; };

  // Teklif ve mükellef: aynı kimlikte en yeni kayıt. Teklifte sınır aşılırsa en yeni 12 kalır; mükellefte birleştirme hiç yapılmaz (kayıt sessizce düşmesin)
  const mergeTeklif = (cur, inc) => { const m = new Map((Array.isArray(cur) ? cur.filter(isObj) : []).map((x) => [x.id, x])); inc.forEach((x) => m.set(x.id, yeniKalir(m.get(x.id), x))); return [...m.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 12).sort((a, b) => (a.ts || 0) - (b.ts || 0)); };
  const mergeMukellef = (cur, inc) => { const m = new Map((Array.isArray(cur) ? cur.filter(isObj) : []).map((x) => [x.id, x])); inc.forEach((x) => m.set(x.id, yeniKalir(m.get(x.id), x))); if (m.size > 200) throw new Error('Mükellef sayısı birleşince 200 sınırını aşıyor; önce eski kayıtları sil.'); return [...m.values()]; };
  // Nakit planı: plan plan birleşir. Kalemler kimlikle, en yeni kazanır; açılış bakiyesi, vergi tahminleri ve senaryo en son değişen plandan gelir
  const mergeNakit = (cur, inc) => {
    const o = mergeMap(cur, {});
    Object.keys(inc).forEach((k) => { const e = isObj(o[k]) ? o[k] : null; const y = inc[k]; if (!e) { o[k] = y; return; } const m = new Map((Array.isArray(e.kalemler) ? e.kalemler : []).filter(isObj).map((x) => [x.id, x])); (Array.isArray(y.kalemler) ? y.kalemler : []).filter(isObj).forEach((x) => m.set(x.id, yeniKalir(m.get(x.id), x))); o[k] = { ...((y.ts || 0) >= (e.ts || 0) ? y : e), kalemler: [...m.values()].slice(-300) }; });
    return o;
  };

  // Kendi kartları: aynı kimlikte en yeni kayıt; sınır aşılırsa birleştirme hiç yapılmaz (kart sessizce düşmesin). İlerleme: kart başına en son değerlendirme
  const mergeKart = (cur, inc) => { const m = new Map((Array.isArray(cur) ? cur.filter(isObj) : []).map((x) => [x.id, x])); inc.forEach((x) => m.set(x.id, yeniKalir(m.get(x.id), x))); if (m.size > 300) throw new Error('Kart sayısı birleşince 300 sınırını aşıyor; önce eski kartları sil.'); return [...m.values()]; };

  const text = { clean: pick(isStr) };
  const flag = { clean: pick(isBool) };
  const SCHEMA = {
    cvText: text, starStories: text, jdText: text, lastCompany: text, cheatSheetNotes: text, cheatSheetNotesOnceki: text, dgKeyterms: text,
    gmModel: { clean: pick((v) => isStr(v) && /^[\w./-]{1,80}$/.test(v)) },
    gmFallbackModel: { clean: pick((v) => isStr(v) && /^[\w./-]{0,80}$/.test(v)) },
    speechPace: { clean: pick((v) => ['fast', 'normal', 'slow'].includes(v)) },
    speechLang: { clean: pick((v) => ['trauto', 'multi', 'tr', 'en'].includes(v)) },
    answerMode: { clean: pick((v) => ['auto', 'personal', 'star', 'tech'].includes(v)) },
    speculative: flag, echoGuard: flag, teleprompter: flag, takipSorusu: flag,
    kimlikProfil: { clean: cleanMap(isStr), merge: mergeMap },
    planGun: { clean: pick((v) => ['number', 'string'].includes(typeof v) && Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 30) },
    planHazir: { clean: cleanMap((v) => !!v && !isObj(v)), merge: mergeMap },
    companyNotes: { clean: cleanMap(isStr), merge: mergeMap },
    jdProfiles: { clean: cleanMap(isStr), merge: mergeMap },
    companyProfiles: {
      clean: cleanMap(isObj),
      merge: (cur, inc) => {
        const out = mergeMap(cur, {});
        Object.keys(inc).forEach((k) => { out[k] = mergeMap(out[k], inc[k]); });
        return out;
      }
    },
    companyHistories: {
      clean: (v) => {
        const m = cleanMap(Array.isArray)(v);
        if (m) Object.keys(m).forEach((k) => { m[k] = m[k].filter(isObj); });
        return m;
      },
      merge: (cur, inc) => {
        const out = mergeMap(cur, {});
        Object.keys(inc).forEach((k) => { out[k] = mergeHistory(out[k], inc[k]); });
        return out;
      }
    },
    masraf: { clean: cleanMap(isObj), merge: mergeMasraf },
    answerEdits: { clean: cleanList((x) => isStr(x.q) && isStr(x.a)), merge: mergeEdits },
    provaHistory: { clean: cleanList((x) => typeof x.score === 'number'), merge: mergeList((x) => `${x.id}|${x.ts}`, 100) },
    zayifIzler: { clean: cleanList((x) => isStr(x.konu) && isStr(x.tur) && typeof x.ts === 'number'), merge: mergeList((x) => `${x.konu}|${x.tur}|${x.ts}`, 200) },
    mevzuatDuzeltmeleri: { clean: cleanList((x) => isStr(x.block) && isStr(x.eski) && isStr(x.yeni)), merge: mergeList((x) => `${x.block}|${x.eski}`, 500) },
    basvurular: { clean: cleanList((x) => isStr(x.id) && isStr(x.sirket)), merge: mergeBasvuru },
    vergiUzatma: { clean: cleanMap(isObj), merge: mergeUzatma },
    kapanisListesi: { clean: (v) => (isObj(v) ? { donem: isObj(v.donem) ? v.donem : {}, ozel: Array.isArray(v.ozel) ? v.ozel : [] } : undefined), merge: mergeKapanis },
    bankaKurallari: { clean: (v) => (Array.isArray(v) && v.length ? v : undefined) },
    hizliKur: { clean: pick((v) => isObj(v) && isStr(v.tarih)), merge: (cur, inc) => (isObj(cur) && isStr(cur.tarih) && cur.tarih > inc.tarih ? cur : inc) },
    teklifler: { clean: cleanList((x) => isStr(x.id) && isStr(x.ad)), merge: mergeTeklif },
    teklifAyar: { clean: pick((v) => isObj(v) && Object.keys(v).length > 0) },
    mukellefler: { clean: cleanList((x) => isStr(x.id) && isStr(x.ad)), merge: mergeMukellef },
    mukellefDurum: { clean: cleanMap(isObj), merge: mergeUzatma },
    nakitPlan: { clean: cleanMap(isObj), merge: mergeNakit },
    kartlar: { clean: cleanList((x) => isStr(x.id) && isStr(x.on) && isStr(x.arka)), merge: mergeKart },
    kartIlerleme: { clean: cleanMap(isObj), merge: mergeUzatma },
    dgKey: { clean: secret }, gmKey: { clean: secret }
  };

  function cleanData(data, includeKeys) {
    const out = {};
    Object.keys(SCHEMA).forEach((k) => {
      if (!includeKeys && SECRETS.includes(k)) return;
      if (!isObj(data) || !Object.prototype.hasOwnProperty.call(data, k)) return;
      const v = SCHEMA[k].clean(data[k]);
      if (v !== undefined) out[k] = V.clean(k, v);
    });
    return out;
  }

  function create(data, options) {
    return createPart(data, options, [...SECRETS, 'gistPat'].map(k => data && data[k]));
  }
  // Her parçanın serbest metni, anahtar alanları o dosyada bulunmasa da aynı sırlarla temizlenir.
  function createPart(data, { includeKeys = false, now = new Date() } = {}, keys) {
    const veri = cleanData(data, includeKeys === true);
    for (const k of Object.keys(veri)) if (!SECRETS.includes(k)) veri[k] = V.scrub(veri[k], keys);
    const y = { uygulama: APP, tur: 'yedek', bicim: kartVar(veri) ? FORMAT_KART : panoVar(veri) ? FORMAT_PANO : defterVar(veri) ? FORMAT_DEFTER : !masrafVar(veri) ? FORMAT : V.masrafYeniAlan(veri.masraf) ? FORMAT_ODEME : FORMAT_MASRAF, tarih: now.toISOString(), anahtarDahil: SECRETS.some((k) => !!veri[k]), veri };
    let ham = JSON.stringify(y, null, 2); if (ham.length > MAX_CHARS) ham = JSON.stringify(y); // büyük yedek girintisiz yazılır
    if (ham.length > MAX_CHARS) throw Object.assign(new Error('Yedek 20 MB sınırını aşıyor; bu dosya geri yüklenemezdi.'), { code: 'YEDEK_SINIR' });
    return ham;
  }
  const defterVar = (veri) => DEFTER.some((k) => { const v = veri[k]; return k === 'kapanisListesi' ? isObj(v) && (Object.keys(v.donem || {}).length > 0 || (v.ozel || []).length > 0) : Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0; });
  const masrafVar = (veri) => isObj(veri.masraf) && Object.keys(veri.masraf).length > 0;
  const panoVar = (veri) => PANO.some((k) => { const v = veri[k]; return Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0; });
  const kartVar = (veri) => KART.some((k) => { const v = veri[k]; return Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0; });
  // Tek dosyaya sığmazsa masraf kayıtları ayrı dosyalara bölünür; öbür verilerin yedeği bundan etkilenmez. → [genel yedek, masraf yedeği...]
  function createAll(data, o = {}) {
    const keys = [...SECRETS, 'gistPat'].map(k => data && data[k]);
    const dene = (d) => { try { return [createPart(d, o, keys)]; } catch (err) { if (err.code !== 'YEDEK_SINIR') throw err; return null; } };
    const hepsi = dene(data); if (hepsi) return hepsi; const { masraf, ...genel } = data; if (!masrafVar({ masraf })) return [create(data, o)];
    const bol = (m) => {
      const l = dene({ masraf: m }); if (l) return l; const ad = Object.keys(m); const yari = (x) => [x.slice(0, Math.ceil(x.length / 2)), x.slice(Math.ceil(x.length / 2))];
      if (ad.length > 1) return yari(ad).flatMap((x) => bol(Object.fromEntries(x.map((k) => [k, m[k]])))); const v = m[ad[0]]; if (!v || !Array.isArray(v.fisler) || v.fisler.length < 2) return [createPart({ masraf: m }, o, keys)];
      return yari(v.fisler).flatMap((fisler) => bol({ [ad[0]]: { ...v, fisler } })); // seyahat dosyaları her parçada durur: birleşirken aynı kimlik tek kayıttır
    };
    return [...(Object.keys(cleanData(genel, o.includeKeys === true)).length ? [create(genel, o)] : []), ...bol(masraf)];
  }

  function parse(raw) {
    if (!isStr(raw) || !raw.trim()) throw new Error('Dosya boş.');
    if (raw.length > MAX_CHARS) throw new Error('Dosya çok büyük; Copilot PRO yedeği değil.');
    let j;
    try { j = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error('Dosya okunamadı: geçerli bir JSON değil.'); }
    if (!isObj(j) || j.uygulama !== APP || j.tur !== 'yedek' || !isObj(j.veri)) throw new Error('Bu dosya bir Copilot PRO yedeği değil.');
    if (Object.hasOwn(j, 'bicim') && !((isStr(j.bicim) || typeof j.bicim === 'number') && /^[1-9]\d*$/.test(String(j.bicim)))) throw new Error('Yedek biçim numarası geçersiz.');
    if (Number(j.bicim) > (kartVar(j.veri) ? FORMAT_KART : panoVar(j.veri) ? FORMAT_PANO : defterVar(j.veri) ? FORMAT_DEFTER : masrafVar(j.veri) ? FORMAT_ODEME : FORMAT)) throw new Error('Bu yedek daha yeni bir sürümle alınmış; önce uygulamayı güncelle.');
    const veri = cleanData(j.veri, true);
    if (!Object.keys(veri).length) throw new Error('Yedekte aktarılacak veri yok.');
    return { tarih: isStr(j.tarih) ? j.tarih : '', veri };
  }

  // Cihazdaki veriye uygulanacak parça; boş metin dolu kaydı silmez
  function mergeInto(current, veri) {
    const cur = isObj(current) ? current : {};
    const patch = {};
    veri = cleanData(veri, true);
    Object.keys(veri).forEach((k) => {
      const s = SCHEMA[k];
      if (!s) return;
      if (s.merge) patch[k] = s.merge(cur[k], veri[k]);
      else if (!(veri[k] === '' && cur[k])) patch[k] = veri[k];
    });
    return patch;
  }

  function summary(veri) {
    const n = (k) => (Array.isArray(veri[k]) ? veri[k].length : Object.keys(veri[k] || {}).length);
    const parts = Object.keys(LABELS).filter(n).map((k) => `${n(k)} ${LABELS[k]}`);
    const masraf = (k) => Object.values(veri.masraf || {}).reduce((t, x) => t + ((x && x[k]) || []).length, 0);
    if (masraf('fisler')) parts.push(`${masraf('fisler')} masraf fişi`);
    if (masraf('dosyalar')) parts.push(`${masraf('dosyalar')} seyahat dosyası`);
    if (veri.cvText) parts.push('CV');
    if (veri.starStories) parts.push('STAR hikâyeleri');
    if (veri.cheatSheetNotes || n('companyNotes')) parts.push('hızlı notlar');
    const keys = [veri.gmKey && 'Gemini', veri.dgKey && 'Deepgram'].filter(Boolean);
    parts.push(keys.length ? `API anahtarı (${keys.join(' + ')})` : 'API anahtarı yok');
    return parts.join(' · ');
  }

  return { create, createAll, parse, mergeInto, summary, SECRETS, KEYS: Object.keys(SCHEMA) };
}));

/* ---------------- Ayarlar arayüzü ---------------- */
if (typeof document !== 'undefined' && typeof store !== 'undefined') (() => {
  const Y = window.YEDEK;
  const chk = $('yedekKeysChk');
  const outBtn = $('yedekExportBtn');
  const inBtn = $('yedekImportBtn');
  const file = $('yedekFile');
  const box = $('yedekOnizleme');
  if (!Y || !chk || !outBtn || !inBtn || !file || !box) return;
  if (bridge.mobil) { chk.disabled = true; chk.checked = false; chk.title = 'Geçici anahtarlar aktarılmaz.'; }
  const say = (msg, type) => showToast(stripIpcPrefix(msg), type);

  outBtn.addEventListener('click', () => isBildir(outBtn, disaAktar()));
  async function disaAktar() {
    const withKeys = chk.checked && !bridge.mobil;
    outBtn.disabled = true;
    try {
      flushAllPendingSaves();
      const l = Y.createAll(store.data, { includeKeys: withKeys }); const adlar = [];
      for (const y of l) adlar.push(await bridge.invoke('export-backup', y));
      const name = adlar.join(', ') + (l.length > 1 ? ` — 20 MB sınırı nedeniyle masraf kayıtları ayrı dosyada; geri yüklerken ${l.length} dosyayı da içe aktar.` : '');
      const where = bridge.mobil ? 'İndirilenler’e' : 'Masaüstüne';
      return say(`${where} kaydedildi: ${name}${withKeys ? ' — içinde API anahtarların var; aktardıktan sonra dosyayı sil.' : ' (API anahtarları dahil değil)'}`, 'ok');
    } catch (err) {
      return say(`Yedek alınamadı: ${err && err.message ? err.message : err}`, 'err');
    } finally {
      outBtn.disabled = false;
      chk.checked = false; // sonraki yedek yine anahtarsız başlasın
    }
  }

  // Ekrandaki önizlemenin kimliği (0: yok). Her yeni dosyada ve temizlemede değişir; sesli onay istendiği önizlemeye bununla bağlanır
  let sonNo = 0;
  let onizleme = 0;
  window.YEDEK_ONIZLEME = () => onizleme;

  function clearPreview() {
    onizleme = 0;
    box.textContent = '';
    box.style.display = 'none';
  }

  function preview(y) {
    clearPreview();
    const bu = onizleme = ++sonNo;
    const gecerli = () => { if (onizleme !== bu) throw new Error('Yedek önizlemesi değişti. İçe aktarım durdu.'); };
    const info = document.createElement('div');
    const when = new Date(y.tarih);
    info.textContent = `Yedek${Number.isNaN(when.getTime()) ? '' : ` (${when.toLocaleString('tr-TR')})`}: ${Y.summary(y.veri)}. Aynı adlı kayıtta yedekteki (düzenlenmiş cevap ve masraf fişinde en yenisi) geçerli olur, diğerleri kalır.`;
    const row = document.createElement('div');
    row.className = 'row';
    const ok = document.createElement('button');
    ok.id = 'yedekApplyBtn';
    ok.className = 'primary';
    ok.textContent = 'Evet, İçe Aktar';
    const no = document.createElement('button');
    no.textContent = 'Vazgeç';
    no.addEventListener('click', clearPreview);
    ok.addEventListener('click', () => isBildir(ok, iceAktar()));
    async function iceAktar() {
      if (isListening) { say('Önce Dinlemeyi durdur.', 'info'); return false; }
      if (onizleme !== bu) return say('Yedek önizlemesi değişti. İçe aktarım durdu.', 'err');
      ok.disabled = no.disabled = true;
      try {
        flushAllPendingSaves();
        const before = await bridge.invoke('db-flush');
        if (!before || before.readOnly || before.writeFailed || before.pending) throw new Error('Mevcut ayarlar yazılamadı. İçe aktarım başlatılmadı.');
        if (isListening) throw new Error('Dinleme başladı. Aktarım durdu.');
        gecerli(); // kayıt beklenirken başka dosya seçildiyse eski yedek uygulanmaz
        const patch = Y.mergeInto(store.data, y.veri);
        store.merge(patch);
        const after = await bridge.invoke('db-flush');
        if (!after || after.readOnly || after.writeFailed || after.pending) throw new Error('Yazma tamamlanamadı. Depolama alanını kontrol et ve yeniden dene.');
        say(bridge.mobil ? 'Yedek yüklendi. Yenilemeden sonra anahtarları yeniden gir.' : 'Yedek içe aktarıldı, uygulama yenileniyor...', 'ok');
        sessionRefresh();
        return true;
      } catch (err) {
        ok.disabled = no.disabled = false;
        return say(err.message || String(err), 'err');
      }
      function sessionRefresh() {
        if (isListening) return say('Yedek yazıldı. Dinlemeyi durdurduktan sonra uygulamayı yeniden aç.', 'info');
        try { sessionStorage.removeItem('oturum'); } catch {}
        bridge.send('reload-app');
      }
    }
    row.append(ok, no);
    box.append(info, row);
    box.style.display = 'flex';
    box.scrollIntoView({ block: 'nearest' });
  }

  inBtn.addEventListener('click', () => { file.value = ''; file.click(); });
  let selection = 0;
  file.addEventListener('change', () => isBildir(file, sec()));
  async function sec() {
    const id = ++selection;
    const f = file.files && file.files[0];
    if (!f) return false;
    clearPreview();
    if (f.size > 50 * 1024 * 1024) return say('Yedek 50 MB sınırını aşıyor.', 'err');
    try {
      const raw = await f.text();
      if (id !== selection) return false;
      preview(Y.parse(raw));
      return true;
    } catch (err) { if (id === selection) say(err.message || String(err), 'err'); return false; }
  }
})();
