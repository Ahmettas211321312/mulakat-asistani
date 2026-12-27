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
  const MAX_CHARS = 20 * 1024 * 1024;
  const SECRETS = ['dgKey', 'gmKey'];
  const EDITS_MAX = 300; // duzeltme.js MAX_ITEMS
  const LABELS = { jdProfiles: 'şirket profili', answerEdits: 'düzenlenmiş cevap', provaHistory: 'prova kaydı', companyHistories: 'şirket hafızası' };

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
    answerEdits: { clean: cleanList((x) => isStr(x.q) && isStr(x.a)), merge: mergeEdits },
    provaHistory: { clean: cleanList((x) => typeof x.score === 'number'), merge: mergeList((x) => `${x.id}|${x.ts}`, 100) },
    mevzuatDuzeltmeleri: { clean: cleanList((x) => isStr(x.block) && isStr(x.eski) && isStr(x.yeni)), merge: mergeList((x) => `${x.block}|${x.eski}`, 500) },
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

  function create(data, { includeKeys = false, now = new Date() } = {}) {
    const veri = cleanData(data, includeKeys === true);
    const keys = SECRETS.map(k => data && data[k]);
    for (const k of Object.keys(veri)) if (!SECRETS.includes(k)) veri[k] = V.scrub(veri[k], keys);
    return JSON.stringify({ uygulama: APP, tur: 'yedek', bicim: FORMAT, tarih: now.toISOString(), anahtarDahil: SECRETS.some((k) => !!veri[k]), veri }, null, 2);
  }

  function parse(raw) {
    if (!isStr(raw) || !raw.trim()) throw new Error('Dosya boş.');
    if (raw.length > MAX_CHARS) throw new Error('Dosya çok büyük; Copilot PRO yedeği değil.');
    let j;
    try { j = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error('Dosya okunamadı: geçerli bir JSON değil.'); }
    if (!isObj(j) || j.uygulama !== APP || j.tur !== 'yedek' || !isObj(j.veri)) throw new Error('Bu dosya bir Copilot PRO yedeği değil.');
    if (Number(j.bicim) > FORMAT) throw new Error('Bu yedek daha yeni bir sürümle alınmış; önce uygulamayı güncelle.');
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
    if (veri.cvText) parts.push('CV');
    if (veri.starStories) parts.push('STAR hikâyeleri');
    if (veri.cheatSheetNotes || n('companyNotes')) parts.push('hızlı notlar');
    const keys = [veri.gmKey && 'Gemini', veri.dgKey && 'Deepgram'].filter(Boolean);
    parts.push(keys.length ? `API anahtarı (${keys.join(' + ')})` : 'API anahtarı yok');
    return parts.join(' · ');
  }

  return { create, parse, mergeInto, summary, SECRETS, KEYS: Object.keys(SCHEMA) };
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
      const name = await bridge.invoke('export-backup', Y.create(store.data, { includeKeys: withKeys }));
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
    info.textContent = `Yedek${Number.isNaN(when.getTime()) ? '' : ` (${when.toLocaleString('tr-TR')})`}: ${Y.summary(y.veri)}. Aynı adlı kayıtta yedekteki (düzenlenmiş cevapta en yenisi) geçerli olur, diğerleri kalır.`;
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
