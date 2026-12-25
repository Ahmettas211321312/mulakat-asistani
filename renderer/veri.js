// Ortak IPC ve yedek şeması. Yalnız bilinen alanları yeni nesnelere kopyalar.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VERI = api;
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const validKey = k => k && !/^(?:__proto__|prototype|constructor|gmKey|dgKey|gmKeyEnc|dgKeyEnc|apiKey|token|password|authorization|secret)$/i.test(k);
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
  const lists = {
    answerEdits: 'id q a norm lock calcSig calSig isEn cardType badge ts uses lastUsed companyKey identityVersion',
    provaHistory: 'id score pass ts',
    mevzuatDuzeltmeleri: 'block eski yeni kaynak aciklama tarih'
  };
  function clean(k, v) {
    if (v == null) return v;
    if (Object.hasOwn(lists, k)) return Array.isArray(v) ? v.filter(object).map(x => fields(x, lists[k])) : [];
    if (k === 'kimlikProfil') return object(v) ? fields(v, 'surum yil lise universite ilce il smmm sirketler programlar isler detay askerlik ingilizce baslama ek') : {};
    if (!['companyProfiles', 'companyHistories', 'companyNotes', 'jdProfiles', 'planHazir'].includes(k)) return v;
    const out = {};
    for (const [name, x] of Object.entries(object(v) ? v : {})) {
      if (!validKey(name)) continue;
      if (k === 'companyProfiles' && object(x)) out[name] = profile(x);
      if (k === 'companyHistories' && Array.isArray(x)) out[name] = x.filter(object).slice(-40).map(history);
      if ((k === 'companyNotes' || k === 'jdProfiles') && typeof x === 'string') out[name] = x;
      if (k === 'planHazir' && ['string', 'boolean', 'number'].includes(typeof x)) out[name] = x;
    }
    return out;
  }

  function redact(value, keys = []) {
    let s = String(value instanceof Error ? value.stack || value.message : value);
    for (const k of keys) if (typeof k === 'string' && k.length >= 4) s = s.split(k).join('[gizli]');
    return s.replace(/AIza[\w-]{20,}|\b[a-f\d]{40}\b/gi, '[gizli]')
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
  return { clean, validKey, redact, scrub, protectLogs };
}));
