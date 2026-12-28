/* ============================================================
 * Copilot PRO — Ortak yevmiye kilidi (saf mantık)
 * Yeni modüllerin (UBL toplu, banka, ERP aktarımı) ürettiği her fiş ekrana ya da dosyaya gitmeden buradan geçer:
 *   Toplam Borç === Toplam Alacak, kuruş tam sayısıyla; hem fiş fiş hem genel toplamda. Tutmayan fiş için hata fırlatılır, dosya üretilmez.
 * satır: { fis, tarih, kod, ad, borc, alacak, not, belgeNo }
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(dugum ? require('./tr_muhasebe_2026.js') : root.TR_MUHASEBE_2026);
  if (dugum) module.exports = api; else root.FISORTAK = api;
}(typeof self !== 'undefined' ? self : this, function (MUH) {
  'use strict';
  const kr = (x) => Math.round(Number(x) * 100 + (Number(x) >= 0 ? 1e-6 : -1e-6)); // tutar → kuruş (tam sayı)
  const tl = (k) => k / 100;
  const para = (x) => Number(x).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s === null || s === undefined ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]);
  const gunTr = (t) => (/^\d{4}-\d{2}-\d{2}$/.test(String(t || '')) ? t.split('-').reverse().join('.') : '');
  // 102.01 gibi alt hesabın adı ana hesaptan gelir
  const hesapAdi = (kod) => MUH.tdhpName(String(kod).slice(0, 3)) || '';
  const hesapGecerli = (kod) => /^\d{3}(?:[.\-/ ][0-9A-Za-z.\-/ ]{1,20})?$/.test(String(kod || '')) && !!hesapAdi(kod);
  const satir = (yon, kod, tutar, ek = {}) => ({ kod: String(kod), ad: hesapAdi(kod), borc: yon === 'B' ? tl(kr(tutar)) : 0, alacak: yon === 'A' ? tl(kr(tutar)) : 0, ...ek });

  function dogrula(satirlar) {
    const l = Array.isArray(satirlar) ? satirlar : []; if (!l.length) throw new Error('Fişte satır yok.');
    const m = new Map(); let B = 0; let A = 0;
    l.forEach((x, i) => {
      const b = Number(x.borc) || 0; const a = Number(x.alacak) || 0; const no = `${i + 1}. satır`;
      if (!String(x.kod || '').trim()) throw new Error(`${no}: hesap kodu boş.`);
      if (![a, b].every((t) => Number.isFinite(t) && t >= 0 && t < 1e13) || (a > 0) === (b > 0)) throw new Error(`${no} (${x.kod}): tek tarafta pozitif tutar olmalı.`);
      if ([a, b].some((t) => Math.abs(t * 100 - Math.round(t * 100)) > 0.001)) throw new Error(`${no} (${x.kod}): tutar kuruştan küçük kesir taşıyor.`);
      const k = String(x.fis || '1'); const f = m.get(k) || { fis: k, tarih: x.tarih || '', borc: 0, alacak: 0, satir: 0 }; f.borc += kr(b); f.alacak += kr(a); f.satir++; m.set(k, f); B += kr(b); A += kr(a);
    });
    const kotu = [...m.values()].filter((f) => f.borc !== f.alacak);
    if (kotu.length || B !== A) throw new Error(`Fiş dengesiz, dosya üretilmedi: ${kotu.slice(0, 3).map((f) => `fiş ${f.fis} borç ${para(tl(f.borc))}, alacak ${para(tl(f.alacak))}`).join('; ')}.`);
    return { satirlar: l, borc: tl(B), alacak: tl(A), fisler: [...m.values()].map((f) => ({ ...f, borc: tl(f.borc), alacak: tl(f.alacak) })) };
  }
  return { kr, tl, para, fold, gunTr, hesapAdi, hesapGecerli, satir, dogrula };
}));
