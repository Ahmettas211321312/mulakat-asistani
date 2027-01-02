/* ============================================================
 * Copilot PRO — e-Defter beratı okuma (saf mantık; Mevzuat → Kapanış Listesi → e-Defter ve berat yüklemesi)
 *  • .xml ya da .zip cihazda açılır; hiçbir yere gönderilmez. XML'i ubl.js'in güvenli ayrıştırıcısı okur (DTD ve dış varlık yok)
 *  • Yapı GİB'in berat.xslt görüntüleme dosyasındaki yollardır: kök edefter:berat; dönem gl-cor:documentInfo içinde periodCoveredStart / End;
 *    GİB onayı mükellef imzasının içindeki xades:CounterSignature → ds:Signature → ds:SignatureValue düğümüdür
 *  • İmzanın varlığına ve sahibine bakılır; kriptografik geçerliliği sınanmaz (bunu GİB'in e-Defter Görüntüleyici'si yapar)
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(dugum ? require('./ubl.js') : root.UBL, dugum ? require('./fis_ortak.js') : root.FISORTAK);
  if (dugum) module.exports = api; else root.BERAT = api;
}(typeof self !== 'undefined' ? self : this, function (UBL, O) {
  'use strict';
  const MAX = Object.freeze({ dosya: 20 * 1024 * 1024, xml: 5 * 1024 * 1024, adet: 200, ic: 2 }); const TUR = Object.freeze({ YB: 'Yevmiye beratı', KB: 'Kebir beratı' });
  const DEFTERNS = 'http://www.edefter.gov.tr'; const IMZANS = 'http://www.w3.org/2000/09/xmldsig#'; const XADESNS = /^http:\/\/uri\.etsi\.org\/01903\//;
  const hata = (m) => new Error(m); const temiz = (s, n = 80) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

  /* ---------- ZIP: yalnız merkezi dizin ve "deflate"; şifreli, ZIP64 ve çok büyük dosya açılmaz ---------- */
  const u16 = (u, i) => u[i] | (u[i + 1] << 8); const u32 = (u, i) => (u16(u, i) | (u16(u, i + 2) << 16)) >>> 0; const BOZUK = 'ZIP dosyası bozuk ya da eksik inmiş.';
  function zipListe(u) {
    let e = -1; for (let i = u.length - 22; i >= 0 && i >= u.length - 65557; i--) if (u32(u, i) === 0x06054b50) { e = i; break; } if (e < 0) throw hata(BOZUK);
    const n = u16(u, e + 10); let p = u32(u, e + 16); if (n === 0xffff || p === 0xffffffff) throw hata('Bu ZIP biçimi (ZIP64) desteklenmiyor.'); if (n > MAX.adet) throw hata(`ZIP içinde ${n} dosya var; en çok ${MAX.adet} dosya açılır.`); const l = [];
    for (let k = 0; k < n; k++) { if (p + 46 > u.length || u32(u, p) !== 0x02014b50) throw hata(BOZUK); const a = u16(u, p + 28); l.push({ ad: new TextDecoder().decode(u.subarray(p + 46, p + 46 + a)), sifreli: !!(u16(u, p + 8) & 1), yontem: u16(u, p + 10), sikisik: u32(u, p + 20), acik: u32(u, p + 24), yer: u32(u, p + 42) }); p += 46 + a + u16(u, p + 30) + u16(u, p + 32); } return l;
  }
  async function zipAc(u, x, sinir) {
    if (x.sifreli) throw hata('ZIP şifreli; şifresini kaldırıp yükle.'); const y = x.yer; if (y + 30 > u.length || u32(u, y) !== 0x04034b50) throw hata(BOZUK); const b = y + 30 + u16(u, y + 26) + u16(u, y + 28); const ham = u.subarray(b, b + x.sikisik); if (ham.length !== x.sikisik) throw hata(BOZUK); const buyuk = () => hata(`${temiz(x.ad)} açılınca ${Math.round(sinir / 1048576)} MB sınırını aşıyor.`); if (x.acik > sinir) throw buyuk();
    if (x.yontem === 0) return ham; if (x.yontem !== 8) throw hata('ZIP sıkıştırma yöntemi desteklenmiyor.');
    if (typeof DecompressionStream === 'undefined') throw hata('bu cihaz ZIP açamıyor; içindeki .xml dosyasını yükle.'); const s = new DecompressionStream('deflate-raw'); const w = s.writable.getWriter(); w.write(ham).catch(() => {}); w.close().catch(() => {}); const r = s.readable.getReader(); const l = []; let t = 0; // dizindeki boyuta güvenilmez: açılan bayt sayılır
    try { for (;;) { const { done, value } = await r.read(); if (done) break; t += value.length; if (t > sinir) { r.cancel().catch(() => {}); throw buyuk(); } l.push(value); } } catch (e) { throw /sınırını/.test(e.message) ? e : hata(BOZUK); }
    const o = new Uint8Array(t); let i = 0; l.forEach((v) => { o.set(v, i); i += v.length; }); return o;
  }

  /* ---------- Berat ---------- */
  const ogeler = (d, ad, l = []) => { d.c.forEach((x) => { if (x.ad === ad) l.push(x); ogeler(x, ad, l); }); return l; }; const metin = (d, ad) => { const x = d && ogeler(d, ad)[0]; return x ? temiz(x.m, 200) : ''; };
  const ADKALIP = /(?:^|[\\/])(GIB-)?(\d{10,11})-(\d{6})-(YB|KB|Y|K)-(\d{6})/i; const adCoz = (d) => { const e = ADKALIP.exec(d || ''); return e ? { gib: !!e[1], vkn: e[2], donem: `${e[3].slice(0, 4)}-${e[3].slice(4)}`, tur: e[4].toUpperCase() } : null; };
  // GİB'in karşı imzası: { var, sahip, gib (sahip adı yazmıyorsa null), an }
  function onayBul(kok) {
    for (const k of ogeler(kok, 'CounterSignature').filter((x) => XADESNS.test(x.uri))) {
      const s = k.c.find((x) => x.ad === 'Signature' && x.uri === IMZANS); const d = s && s.c.find((x) => x.ad === 'SignatureValue'); if (!d || !/^[A-Za-z0-9+/=]{64,}$/.test(d.m.replace(/\s+/g, ''))) continue;
      const a = s.c.find((x) => x.ad === 'KeyInfo'); const sahip = a ? metin(a, 'X509SubjectName') : ''; return { var: true, sahip, gib: sahip ? /gelir idaresi|\bgib\b/.test(O.fold(sahip)) : null, an: metin(s, 'SigningTime') };
    }
    return { var: false, sahip: '', gib: null, an: '' };
  }
  function oku(t, dosya = '') {
    const kok = UBL.xmlOku(t, new Set()); const n = adCoz(dosya); // imza düğümleri de okunur
    if (kok.uri === DEFTERNS && kok.ad === 'defter') throw hata('Bu dosya defterin kendisi; berat (YB ya da KB) dosyasını yükle.'); if (kok.uri !== DEFTERNS || kok.ad !== 'berat') throw hata('Bu dosya e-Defter beratı değil.');
    const b = ogeler(kok, 'documentInfo')[0]; const g = (ad) => { const e = /^(\d{4}-(?:0[1-9]|1[0-2])-\d{2})(?!\d)/.exec(metin(b, ad)); return e ? e[1] : ''; }; const bas = g('periodCoveredStart'); const bit = g('periodCoveredEnd'); if (!bas || !bit || bas > bit) throw hata('Beratta dönem bilgisi (periodCoveredStart, periodCoveredEnd) okunamadı.');
    const tip = metin(b, 'entriesType').toLowerCase(); const vkn = /^\d{10,11}$/.exec(metin(ogeler(kok, 'entity')[0], 'identifier'));
    return { dosya, tur: tip === 'journal' ? 'YB' : tip === 'ledger' ? 'KB' : n && TUR[n.tur] ? n.tur : '', bas, bit, donem: bas.slice(0, 7) === bit.slice(0, 7) ? bas.slice(0, 7) : '', vkn: vkn ? vkn[0] : '', imza: ogeler(kok, 'Signature').some((x) => x.uri === IMZANS), onay: onayBul(kok), adGib: !!(n && n.gib) };
  }
  // [{ ad, u: Uint8Array }] → { beratlar, hatalar: [metin] }. Bozuk bir dosya ötekileri durdurmaz
  async function dosyalariOku(l, ic = 0) {
    const beratlar = []; const hatalar = [];
    for (const { ad, u } of l) {
      const kisa = temiz(ad.split(/[\\/]/).pop(), 60);
      try {
        if (u.length > MAX.dosya) throw hata('dosya 20 MB sınırını aşıyor.');
        if (u[0] === 0x50 && u[1] === 0x4b) {
          if (ic >= MAX.ic) throw hata('iç içe çok fazla ZIP var.'); const d = zipListe(u).filter((x) => /\.(?:xml|zip)$/i.test(x.ad) && !/(?:^|\/)(?:__MACOSX\/|\.[^./])/.test(x.ad)); const uygun = d.filter((x) => !/^(?:Y|K)$/.test((adCoz(x.ad) || {}).tur || '')); // defterin kendisi açılmaz
          if (!uygun.length) throw hata(d.length ? 'ZIP içinde yalnız defter dosyası var; berat (YB, KB) yok.' : 'ZIP içinde .xml yok.'); const ac = []; for (const x of uygun) { try { ac.push({ ad: x.ad, u: await zipAc(u, x, /\.zip$/i.test(x.ad) ? MAX.dosya : MAX.xml) }); } catch (e) { hatalar.push(`${temiz(x.ad.split('/').pop(), 60)}: ${e.message}`); } }
          const r = await dosyalariOku(ac, ic + 1); beratlar.push(...r.beratlar); hatalar.push(...r.hatalar);
        } else { if (u.length > MAX.xml) throw hata('XML 5 MB sınırını aşıyor; berat bu kadar büyük olmaz.'); beratlar.push(oku(UBL.metinCoz(u), kisa)); }
      } catch (e) { hatalar.push(`${kisa}: ${e.message}`); }
    }
    return { beratlar, hatalar };
  }
  return { MAX, TUR, adCoz, oku, zipListe, dosyalariOku };
}));
