/* ============================================================
 * Copilot PRO — UBL-TR 1.2 / 1.2.1 okuyucu (e-Fatura, e-Arşiv Fatura, e-SMM .xml)
 * TAMAMEN YEREL: ağ, yapay zekâ, DOM ve depolama yok. Belgede yazanı alır, kendi içinde tutarlılığını sınar; fişi ve kilidi fatura.js kurar.
 * Güvenlik:
 *   - DTD ve varlık (<!DOCTYPE, <!ENTITY) içeren dosya hiç ayrıştırılmaz (XXE, "billion laughs")
 *   - boyut ≤ 5 MB, derinlik ≤ 40, eleman ≤ 250.000; ayrıştırıcı her karaktere bir kez bakar, geri dönüşlü desen kullanmaz
 * Kimlik: ETTN biçimi, kimlik türü (VKN 10, TCKN 11 hane) ve kontrol hanesi tutmayan belgeden fiş çıkmaz; mükerrer kilidi yalnız geçerli numarayla çalışır.
 * Mali mühür / elektronik imza DOĞRULANMAZ; belgenin aslı entegratörden ya da GİB'den kontrol edilir.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(dugum ? require('./finans.js') : root.FINANS);
  if (dugum) module.exports = api; else root.UBL = api;
}(typeof self !== 'undefined' ? self : this, function (FIN) {
  'use strict';
  const { r2, tarih, iso } = FIN;
  const MAX = Object.freeze({ bayt: 5 * 1024 * 1024, derinlik: 40, eleman: 250000, ozellik: 64, belge: 100 });
  const hata = (m) => new Error(m);
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s === null || s === undefined ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]);
  const para = (x) => Number(x).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Denetim, sıfır genişlikli ve yön değiştiren karakterler atılır; metin yalnız yazı olarak gösterilir
  const temiz = (s, n = 120) => String(s === null || s === undefined ? '' : s).slice(0, 4000).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, n);

  /* ============================ 1) Bayt → metin ============================ */
  function metinCoz(u) {
    if (!u || !u.length) throw hata('Dosya boş.'); if (u.length > MAX.bayt) throw hata('XML dosyası 5 MB sınırını aşıyor.');
    const coz = (k) => { try { return new TextDecoder(k, { fatal: true }).decode(u); } catch { throw hata(`XML ${k.toUpperCase()} olarak okunamadı: dosya bozuk ya da kodlaması yanlış yazılmış.`); } };
    if (u[0] === 0xFF && u[1] === 0xFE) return coz('utf-16le'); if (u[0] === 0xFE && u[1] === 0xFF) return coz('utf-16be');
    const bas = String.fromCharCode(...u.subarray(0, 200)); const k = /^(?:\u00ef\u00bb\u00bf)?<\?xml[^>]{0,120}?\sencoding\s?=\s?["']([A-Za-z0-9._-]{1,30})["']/.exec(bas); const ad = k ? k[1].toLowerCase() : 'utf-8';
    if (ad === 'utf-8' || ad === 'utf8' || ad === 'us-ascii') return coz('utf-8'); if (ad === 'windows-1254' || ad === 'iso-8859-9') return coz('windows-1254');
    throw hata(`XML kodlaması desteklenmiyor: ${ad} (UBL-TR belgesi UTF-8 olur).`);
  }

  /* ============================ 2) XML ayrıştırıcı (tek geçiş, DTD'siz) ============================ */
  const VARLIK = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', '\'']]);
  const gecerliKod = (k) => k === 9 || k === 10 || k === 13 || (k >= 32 && k <= 0xD7FF) || (k >= 0xE000 && k <= 0xFFFD) || (k >= 0x10000 && k <= 0x10FFFF);
  // Yalnız XML'in beş hazır varlığı ve sayısal karakterler çözülür; başka ad tanımsızdır (DTD zaten reddedilir)
  function varlikCoz(s) {
    let i = s.indexOf('&'); if (i < 0) return s; let o = ''; let p = 0;
    while (i >= 0) {
      const b = s.indexOf(';', i + 1); if (b < 0 || b - i > 10) throw hata('XML bozuk: "&" işareti kapanmıyor.');
      const v = s.slice(i + 1, b); let c = VARLIK.get(v);
      if (c === undefined) { const m = /^#(?:x([0-9a-fA-F]{1,6})|(\d{1,7}))$/.exec(v); const k = m ? parseInt(m[1] || m[2], m[1] ? 16 : 10) : -1; if (!gecerliKod(k)) throw hata('XML bozuk: tanımsız varlık (&…;) var.'); c = String.fromCodePoint(k); }
      o += s.slice(p, i) + c; p = b + 1; i = s.indexOf('&', p);
    }
    return o + s.slice(p);
  }
  const bosluk = (c) => c === 32 || c === 10 || c === 13 || c === 9;
  const adHarfi = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 58 || c === 95 || c === 45 || c === 46 || c >= 0xC0;
  const KULLANILAN = new Set(['schemeID', 'currencyID', 'unitCode']); // belgeden okunan özellikler yalnız bunlardır
  const UBLNS = 'urn:oasis:names:specification:ubl:schema:xsd:'; const FATURANS = `${UBLNS}Invoice-2`;
  // İmza, gömülü görsel ve ek dosyalar belleğe alınmaz (biçimleri yine denetlenir)
  const ATLA = new Set(['UBLExtensions', 'Signature', 'EmbeddedDocumentBinaryObject', 'DigitalSignatureAttachment']);

  function xmlOku(t) {
    if (/<!(?:DOCTYPE|ENTITY)/i.test(t)) throw hata('Güvenlik: DOCTYPE / ENTITY içeren XML okunmaz (dış varlık saldırısı riski).');
    if (t.includes('\u0000')) throw hata('XML bozuk: geçersiz karakter var.');
    const n = t.length; let i = t.charCodeAt(0) === 0xFEFF ? 1 : 0; let kok = null; const yigin = []; let sayi = 0; let atla = 0; // atla: içi saklanmayan elemanın derinliği
    const bozuk = (m, k = i) => { let s = 1; for (let p = t.indexOf('\n'); p >= 0 && p < k; p = t.indexOf('\n', p + 1)) s++; return hata(`XML bozuk (satır ${s}): ${m}`); };
    const metinEkle = (a, b, ham) => {
      let d = a; while (d < b && bosluk(t.charCodeAt(d))) d++; if (d === b) return;
      const y = yigin[yigin.length - 1]; if (!y) throw bozuk('kök elemanın dışında metin var.', d); if (!atla) y.m += ham ? t.slice(a, b) : varlikCoz(t.slice(a, b));
    };
    while (i < n) {
      const a = t.indexOf('<', i); if (a < 0) { metinEkle(i, n); break; } if (a > i) metinEkle(i, a); const c = t.charCodeAt(a + 1);
      if (c === 33) { // <!-- --> ya da CDATA; başka her "<!" DTD parçasıdır
        if (t.startsWith('<!--', a)) { const b = t.indexOf('-->', a + 4); if (b < 0) throw bozuk('açıklama kapanmıyor.', a); i = b + 3; } else if (t.startsWith('<![CDATA[', a)) { const b = t.indexOf(']]>', a + 9); if (b < 0) throw bozuk('CDATA kapanmıyor.', a); metinEkle(a + 9, b, true); i = b + 3; } else throw hata('Güvenlik: DTD bildirimi içeren XML okunmaz.');
      } else if (c === 63) { const b = t.indexOf('?>', a + 2); if (b < 0) throw bozuk('işlem yönergesi kapanmıyor.', a); i = b + 2; } else if (c === 47) { // </ad>
        const b = t.indexOf('>', a + 2); if (b < 0) throw bozuk('kapanış etiketi bitmiyor.', a); let s = b; while (s > a + 2 && bosluk(t.charCodeAt(s - 1))) s--;
        const y = yigin.pop(); if (!y || y.q !== t.slice(a + 2, s)) throw bozuk(`</${temiz(t.slice(a + 2, s), 40)}> beklenmiyordu.`, a); if (atla && yigin.length < atla) atla = 0; i = b + 1;
      } else { // <ad özellik="değer" …>
        let p = a + 1; while (p < n && adHarfi(t.charCodeAt(p))) p++; const q = t.slice(a + 1, p); if (p >= n) throw bozuk('dosya yarıda kesilmiş.', a); if (!q || q.length > 100 || /^[-.\d:]/.test(q)) throw bozuk('geçersiz eleman adı.', a); if (++sayi > MAX.eleman) throw hata('XML çok fazla eleman içeriyor; okunmadı.');
        const ust = yigin[yigin.length - 1]; if (!ust && kok) throw bozuk('birden çok kök eleman var.', a); if (yigin.length >= MAX.derinlik) throw hata(`XML iç içe ${MAX.derinlik} düzeyi aşıyor; okunmadı.`);
        let ns = ust ? ust.ns : Object.create(null); let yeniNs = false; const oz = Object.create(null); const gorulen = new Set(); let kapali = false;
        for (;;) {
          const b0 = p; while (p < n && bosluk(t.charCodeAt(p))) p++; if (p >= n) throw bozuk('etiket kapanmıyor.', a); const h = t.charCodeAt(p);
          if (h === 62) { p++; break; } if (h === 47 && t.charCodeAt(p + 1) === 62) { kapali = true; p += 2; break; } if (p === b0) throw bozuk('özellikler arasında boşluk yok.', p);
          const o0 = p; while (p < n && adHarfi(t.charCodeAt(p))) p++; const ad = t.slice(o0, p); if (!ad || gorulen.has(ad) || gorulen.size >= MAX.ozellik) throw bozuk('özellik adı geçersiz, yineleniyor ya da çok fazla.', o0); gorulen.add(ad);
          while (p < n && bosluk(t.charCodeAt(p))) p++; if (t.charCodeAt(p) !== 61) throw bozuk('özellikte "=" yok.', p); p++; while (p < n && bosluk(t.charCodeAt(p))) p++;
          const tr = t[p]; if (tr !== '"' && tr !== '\'') throw bozuk('özellik değeri tırnak içinde değil.', p); const son = t.indexOf(tr, p + 1); if (son < 0) throw bozuk('özellik değeri kapanmıyor.', p); const ham = t.slice(p + 1, son); if (ham.includes('<')) throw bozuk('özellik değerinde "<" var.', p); p = son + 1;
          if (ad === 'xmlns' || ad.startsWith('xmlns:')) { if (!yeniNs) { ns = Object.create(ns); yeniNs = true; } ns[ad === 'xmlns' ? '' : ad.slice(6)] = varlikCoz(ham); } else if (KULLANILAN.has(ad)) oz[ad] = varlikCoz(ham);
        }
        const k = q.indexOf(':'); const onek = k < 0 ? '' : q.slice(0, k); const uri = ns[onek] === undefined ? '' : ns[onek]; if (onek && !uri) throw bozuk(`"${temiz(onek, 30)}" öneki tanımlı değil.`, a);
        const y = { q, ad: k < 0 ? q : q.slice(k + 1), uri, ns, oz, c: [], m: '' };
        if (!atla) { if (!ust) kok = y; else if (!(ust.fatura && !uri.startsWith(UBLNS))) ust.c.push(y); y.fatura = !!(ust && ust.fatura) || (y.ad === 'Invoice' && uri === FATURANS); if (ATLA.has(y.ad) || (ust && ust.fatura && !uri.startsWith(UBLNS))) atla = yigin.length + 1; }
        if (!kapali) yigin.push(y); else if (atla && yigin.length < atla) atla = 0; i = p;
      }
    }
    if (yigin.length) throw hata(`XML bozuk: <${temiz(yigin[yigin.length - 1].q, 40)}> kapanmamış; dosya eksik inmiş olabilir.`); if (!kok) throw hata('XML içinde eleman yok.');
    return kok;
  }
  const cocuk = (n, ad) => (n ? n.c.filter((x) => x.ad === ad) : []);
  const ilk = (n, ...yol) => yol.reduce((a, ad) => (a ? a.c.find((x) => x.ad === ad) : undefined), n);
  const met = (n, ...yol) => { const x = ilk(n, ...yol); return x ? x.m.trim() : ''; };
  // Zarf (SBDH) içinde birden çok fatura olabilir
  function faturalar(kok) {
    if (kok.fatura) return [kok]; const l = []; const gez = [kok]; while (gez.length) { const y = gez.pop(); if (y.fatura) l.push(y); else for (let i = y.c.length - 1; i >= 0; i--) gez.push(y.c[i]); } return l;
  }

  /* ============================ 3) UBL-TR alanları ============================ */
  // Vergi kodları (UBL-TR Kod Listeleri). Adlar fatura.js'in "diğer vergi" kalıplarıyla aynı sözcükleri taşır
  const VERGI = new Map(Object.entries({ '0021': 'BSMV', '0022': 'BSMV (sigorta)', '0059': 'Konaklama vergisi', '0061': 'KKDF', '0071': 'ÖTV (I sayılı liste)', '0073': 'ÖTV (III sayılı liste)', '0074': 'ÖTV (IV sayılı liste)', '0075': 'ÖTV (alkollü içki)', '0076': 'ÖTV (tütün)', '0077': 'ÖTV (kolalı gazoz)', '1047': 'Damga vergisi', '1048': 'Damga vergisi (5035)', '4071': 'Elektrik ve havagazı tüketim vergisi', '4080': 'Özel iletişim vergisi (ÖİV)', '4081': 'Özel iletişim vergisi (5035)', '8002': 'Enerji fonu', '8004': 'TRT payı', '8005': 'Elektrik ve havagazı tüketim vergisi (BTV)', '8006': 'Telsiz kullanım ücreti', '8007': 'Telsiz ruhsat ücreti', '8008': 'Çevre temizlik vergisi', '9021': 'BSMV (4961)', '9077': 'ÖTV (II sayılı liste)' }));
  const KDV = '0015'; const STOPAJ = new Set(['0003', '0011']); const KDVTEV = '9015'; const OTVTEV = '4171';
  // Vergi kodunun sınıfı tek yerde belirlenir: TaxTotal, WithholdingTaxTotal ve satırlar aynı süzgeçten geçer. 4171 ÖTV tevkifatıdır, KDV tevkifatı sayılmaz
  const sinif = (k) => (k === KDV ? 'kdv' : STOPAJ.has(k) ? 'stopaj' : k === OTVTEV ? 'otvtev' : k === KDVTEV || /^(?:6\d\d|8[0-2]\d)$/.test(k) ? 'kdvtev' : 'diger');
  // WithholdingTaxTotal'da kodu boş ya da 0015 yazılmış kesinti de KDV tevkifatıdır
  const kesSinif = (k) => (!k || k === KDV ? 'kdvtev' : sinif(k));
  const TIP = { SATIS: 'Satış', IADE: 'İade', TEVKIFAT: 'Tevkifat', TEVKIFATIADE: 'Tevkifat iade', ISTISNA: 'İstisna', OZELMATRAH: 'Özel matrah', IHRACKAYITLI: 'İhraç kayıtlı', SGK: 'SGK', KONAKLAMAVERGISI: 'Konaklama vergisi', SERBESTMESLEKMAKBUZU: 'e-Serbest Meslek Makbuzu' };
  const tipAd = (t) => TIP[t] || t || 'belirtilmemiş';
  // Tevkifat kodunun konusu yalnız kayıt türü önerisi ve vaka metni için kullanılır; oran belgeden gelir
  const TEV_KONU = { 601: ['yapım işi', ''], 602: ['danışmanlık ve denetim hizmeti', 'gider'], 603: ['bakım onarım hizmeti', 'gider'], 604: ['yemek hizmeti', 'gider'], 605: ['organizasyon hizmeti', 'pazarlama'], 606: ['işgücü temin hizmeti', 'gider'], 607: ['güvenlik hizmeti', 'gider'], 608: ['yapı denetim hizmeti', 'gider'], 609: ['fason işçilik', ''], 612: ['temizlik hizmeti', 'gider'], 613: ['çevre bakım hizmeti', 'gider'], 614: ['servis taşımacılığı', 'gider'], 615: ['baskı hizmeti', 'gider'], 616: ['diğer hizmet', 'gider'], 624: ['yük taşımacılığı', ''], 625: ['reklam hizmeti', 'pazarlama'] };

  // Tam tevkifat kodları (8xx) aynı işlerin 10/10 karşılığıdır: 801–815 → 601–615, 823 → 624, 824 → 625
  const esasKod = (k) => ({ 823: '624', 824: '625' }[k] || (/^8(?:0[1-9]|1[0-5])$/.test(k) ? String(Number(k) - 200) : String(k || ''))); const tevKonu = (k) => TEV_KONU[esasKod(k)] || null;
  // GİB UBL-TR Kod Listeleri 1.43: kısmi tevkifat payı (…/10). Belgedeki oran farklıysa yalnız uyarılır
  const TEV_PAY = { 601: 4, 602: 9, 603: 7, 604: 5, 605: 5, 606: 9, 607: 9, 608: 9, 609: 7, 610: 9, 611: 9, 612: 9, 613: 9, 614: 5, 615: 7, 616: 5, 617: 7, 618: 7, 619: 7, 620: 7, 621: 9, 622: 9, 623: 5, 624: 2, 625: 3, 626: 2, 627: 5 };

  const sayi = (s) => { const x = String(s).trim(); if (x.length > 30 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x)) return null; const v = Number(x); return Number.isFinite(v) && Math.abs(v) < 1e13 ? v : null; }; // xsd:decimal: ondalık ayırıcı noktadır, binlik ayırıcı yoktur
  const paraKod = (s) => { const x = temiz(s, 8).toUpperCase(); return x === 'TL' || x === 'TRL' ? 'TRY' : x; };

  // VKN (10 hane) ve TCKN (11 hane) kontrol hanesi
  function vknGecerli(v) {
    const d = [...String(v)].map(Number); if (!/^\d{10,11}$/.test(String(v))) return false;
    if (d.length === 10) { let t = 0; for (let i = 0; i < 9; i++) { const p = (d[i] + 9 - i) % 10; const q = (p * 2 ** (9 - i)) % 9; t += p && !q ? 9 : q; } return (10 - t % 10) % 10 === d[9]; }
    if (!d[0]) return false; const tek = d[0] + d[2] + d[4] + d[6] + d[8]; const cift = d[1] + d[3] + d[5] + d[7]; return (((tek * 7 - cift) % 10) + 10) % 10 === d[9] && (tek + cift + d[9]) % 10 === d[10];
  }
  // GİB'in sabit alıcı numaraları: nihai tüketici (TCKN) ve yabancı alıcı (VKN). Satıcıda kabul edilmez
  const SABIT = new Set(['11111111111', '2222222222']);
  // Etiket ne diyorsa numara o türde olmalı; kontrol hanesi de tutmalı. Boş metin: geçerli
  function kimlikHata(x, alici) {
    if (!x || !x.v) return ''; const n = temiz(x.v, 16); const hane = { VKN: 10, TCKN: 11 }[x.s]; if (!/^\d+$/.test(x.v)) return `${x.s || 'kimlik'} "${n}" yalnız rakamdan oluşmalı`;
    if (hane && x.v.length !== hane) return `${x.s} etiketinde ${x.v.length} haneli numara var (${n}); ${hane} hane olmalı`; if (x.v.length !== 10 && x.v.length !== 11) return `kimlik numarası ${x.v.length} haneli (${n}); VKN 10, TCKN 11 hanedir`;
    return (alici && SABIT.has(x.v)) || vknGecerli(x.v) ? '' : `${x.v.length === 10 ? 'VKN' : 'TCKN'} ${n} kontrol hanesi tutmuyor`;
  }
  const ettnGecerli = (e) => /^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(e) && /[1-9A-F]/.test(e);
  function kimlikNo(p, alici) {
    const k = cocuk(p, 'PartyIdentification').map((x) => ilk(x, 'ID')).filter(Boolean).map((x) => ({ s: String(x.oz.schemeID || '').toUpperCase(), v: x.m.replace(/\s+/g, '') })); const l = k.filter((x) => (x.s === 'VKN' || x.s === 'TCKN' || x.s === 'VKN_TCKN') && x.v);
    return l.find((x) => !kimlikHata(x, alici)) || l[0] || k.find((x) => !x.s && /^\d{10,11}$/.test(x.v)) || null;
  }
  function taraf(p, alici) {
    const no0 = kimlikNo(p, alici); const no = no0 && /^\d{10,11}$/.test(no0.v) ? no0 : null; const kisi = ilk(p, 'Person');
    return { ad: temiz(met(p, 'PartyName', 'Name') || [met(kisi, 'FirstName'), met(kisi, 'MiddleName'), met(kisi, 'FamilyName')].filter(Boolean).join(' ') || met(p, 'PartyLegalEntity', 'RegistrationName'), 120), vkn: no ? no.v : '' };
  }

  function faturaCoz(k) {
    const uyari = []; const kotu = []; const U = (m) => { if (uyari.length < 30 && !uyari.includes(m)) uyari.push(m); }; const K = (alan, neden) => { if (kotu.length < 12 && !kotu.some((x) => x.neden === neden)) kotu.push({ alan, neden: neden.slice(0, 118) }); }; // kotu: fatura.js'te fişi kilitleyen alanlar
    const pb = paraKod(met(k, 'DocumentCurrencyCode')) || 'TRY'; const yabanci = new Set(); const y2 = (x) => (x === null ? null : r2(x));
    const tutar = (el, alan, ad, eksi) => { // eksi: eksi tutar kabul edilir (satır, yuvarlama, kesinti)
      if (!el || !el.m.trim()) return null; const v = sayi(el.m); if (v === null) { K(alan, `${ad} "${temiz(el.m, 24)}" sayı değil`); return null; }
      const b = el.oz.currencyID ? paraKod(el.oz.currencyID) : pb; if (b !== pb) yabanci.add(b); if (v < 0 && !eksi) { K(alan, `${ad} eksi yazılmış (${para(v)})`); return null; } return v;
    };
    const profil = temiz(met(k, 'ProfileID'), 40).toUpperCase(); const tip = temiz(met(k, 'InvoiceTypeCode'), 40).toUpperCase(); const smm = tip === 'SERBESTMESLEKMAKBUZU'; const surum = temiz(met(k, 'CustomizationID'), 20); if (!/^TR1\.2/i.test(surum)) U(`UBL-TR sürümü ${surum || 'yazmıyor'}; okuyucu TR1.2 ve TR1.2.1 için hazırlandı.`);
    const ettn = temiz(met(k, 'UUID'), 60).toUpperCase(); const kimlik = []; if (!ettnGecerli(ettn)) { kimlik.push(ettn ? `ETTN "${ettn.slice(0, 40)}" geçerli biçimde değil` : 'ETTN yok'); } if (kimlik.length) U('ETTN yok ya da biçimi geçersiz; belgeyi entegratörden kontrol et.'); const no = temiz(met(k, 'ID'), 40).toUpperCase().replace(/\s+/g, ''); if (!no) U('Fatura numarası yok.');
    const th = met(k, 'IssueDate'); const td = /^\d{4}-\d{2}-\d{2}(?:Z|[+-]\d{2}:\d{2})?$/.test(th) ? tarih(th.slice(0, 10)) : null; if (!td) K('tarih', 'IssueDate okunamadı'); if (met(k, 'CopyIndicator').toLowerCase() === 'true') U('Belge suret (kopya) olarak işaretli.');
    const sp = ilk(k, 'AccountingSupplierParty', 'Party'); const cp = ilk(k, 'AccountingCustomerParty', 'Party'); const satici = taraf(sp, false); const musteri = taraf(cp, true); const dis = ilk(k, 'BuyerCustomerParty', 'Party'); const ihracat = profil === 'IHRACAT'; const alici = ihracat && dis ? { ...taraf(dis, true), vkn: '' } : musteri; // ihracatta alıcı alanında Gümrük, gerçek alıcı BuyerCustomerParty'dedir
    [['Satıcı', satici], ['Alıcı', alici]].forEach(([ad, x]) => { if (!x.vkn && !(ad === 'Alıcı' && ihracat)) U(`${ad} VKN/TCKN okunamadı.`); else if (x.vkn && !(ad === 'Alıcı' && SABIT.has(x.vkn)) && !vknGecerli(x.vkn)) U(`${ad} VKN/TCKN kontrol hanesi tutmuyor.`); });
    [['satıcı', kimlikNo(sp, false), false], ['alıcı', kimlikNo(cp, true), true]].forEach(([ad, x, a]) => { const h = x ? kimlikHata(x, a) : a ? '' : 'VKN/TCKN yok'; if (h) kimlik.push(`${ad} ${h}`); });

    /* Kur: yalnız "belge para birimi → TRY" yönündeki kayıt alınır. Fatura kuru yoksa vergi/ödeme kuru kendiliğinden kullanılmaz: aday olarak gösterilir, kullanıcı onaylar */
    let kur = null; let kurAday = null; if (pb !== 'TRY') {
      const e = [['PricingExchangeRate', 'fatura kuru'], ['TaxExchangeRate', 'vergi kuru'], ['PaymentExchangeRate', 'ödeme kuru']].map(([a, ad]) => [ad, ilk(k, a)]).find((x) => x[1]); if (e) {
        const [s, h] = ['SourceCurrencyCode', 'TargetCurrencyCode'].map((ad) => paraKod(met(e[1], ad))); const v = sayi(met(e[1], 'CalculationRate')); if (s === pb && h === 'TRY' && v > 0) { if (e[0] === 'fatura kuru') kur = v; else { kurAday = { ad: e[0], v }; K('kur', `belgede fatura kuru yok, yalnız ${e[0]} (${v.toLocaleString('tr-TR', { maximumFractionDigits: 6 })}) yazıyor; onaylamadan kullanılmaz`); } } else K('kur', s === pb && h === 'TRY' ? 'kur tutarı okunamadı' : `kur kaydı ${s || '?'} → ${h || '?'} yönünde, ${pb} → TRY olmalı`);
      }
    }

    /* Vergi satırı. CalculationSequenceNumeric = -1: "vazgeçilen KDV" (yatırım teşvik istisnası); bilgi amaçlıdır, toplama girmez */
    const vergi = (x, satir) => { // satır düzeyinde işaret korunur (eksi satır olabilir), belge düzeyinde eksi vergi fişi durdurur
      const s = ilk(x, 'TaxCategory', 'TaxScheme'); let kod = temiz(met(s, 'TaxTypeCode'), 8); const ad = temiz(met(s, 'Name'), 80); if (!kod && /katma deger|kdv/.test(fold(ad))) kod = KDV; const sn = sinif(kod); const kes = satir || (sn !== 'kdv' && sn !== 'diger'); const mutlak = (z) => (z === null ? null : satir ? z : Math.abs(z)); const alan = sn === 'kdv' ? 'kdv_tutari' : sn === 'stopaj' ? 'stopaj' : sn === 'kdvtev' ? 'tevkifat' : 'diger'; const etiket = kod === KDV ? 'KDV' : ad || kod || 'Vergi';
      const taban = tutar(ilk(x, 'TaxableAmount'), kod === KDV ? 'matrah' : alan, `${etiket} matrahı`, kes); const t = tutar(ilk(x, 'TaxAmount'), alan, `${etiket} tutarı`, kes); const ph = met(x, 'Percent') || met(x, 'TaxCategory', 'Percent'); const oran = ph ? sayi(ph) : null; if (ph && (oran === null || oran < 0)) K(kod === KDV ? 'kdv_orani' : alan, `${etiket} oranı "${temiz(ph, 20)}" okunamadı`);
      return { kod, ad, taban: mutlak(taban), t: mutlak(t), oran: oran === null || oran < 0 ? null : oran, bilgi: sayi(met(x, 'CalculationSequenceNumeric') || '0') === -1, istisna: temiz(met(x, 'TaxCategory', 'TaxExemptionReasonCode'), 8), neden: temiz(met(x, 'TaxCategory', 'TaxExemptionReason'), 90) };
    };
    const altlar = (l, satir = false) => l.flatMap((x) => cocuk(x, 'TaxSubtotal')).map((x) => vergi(x, satir)); const secPb = (l) => { const s = l.filter((x) => { const a = ilk(x, 'TaxAmount'); return !a || !a.oz.currencyID || paraKod(a.oz.currencyID) === pb; }); return s.length ? s : l; }; // aynı verginin TRY karşılığını taşıyan ikinci TaxTotal alınmaz

    /* Satırlar */
    const satirlar = cocuk(k, 'InvoiceLine').map((x, i) => {
      const ind = cocuk(x, 'AllowanceCharge').map((a) => [met(a, 'ChargeIndicator').toLowerCase() === 'true', tutar(ilk(a, 'Amount'), 'diger', `${i + 1}. satır iskontosu`, true) || 0]); const v = altlar(secPb(cocuk(x, 'TaxTotal')), true); const kd = v.filter((z) => z.kod === KDV); const w = altlar(cocuk(x, 'WithholdingTaxTotal'), true); const mk = ilk(x, 'InvoicedQuantity');
      const s = { no: temiz(met(x, 'ID'), 12) || String(i + 1), ad: temiz(met(x, 'Item', 'Name') || met(x, 'Item', 'Description'), 160), miktar: mk ? sayi(mk.m) : null, birim: mk ? temiz(mk.oz.unitCode, 8) : '', fiyat: tutar(ilk(x, 'Price', 'PriceAmount'), 'diger', `${i + 1}. satır fiyatı`, true), iskonto: r2(ind.reduce((t, [a, m]) => t + (a ? 0 : m), 0)), artirim: r2(ind.reduce((t, [a, m]) => t + (a ? m : 0), 0)), tutar: tutar(ilk(x, 'LineExtensionAmount'), 'matrah', `${i + 1}. satır tutarı`, true), kdv: kd.map((z) => ({ m: z.taban, o: z.bilgi ? 0 : z.oran, t: z.bilgi ? 0 : z.t })), tev: [], sto: [], otv: 0 };
      // Satırdaki kesintiler türüne göre ayrılır. İşareti satırınkidir: bazı programlar kesintiyi TaxTotal'a eksi yazar
      const isr = s.tutar < 0 ? -1 : 1; const al = (sn) => { const a = w.filter((z) => kesSinif(z.kod) === sn); return (a.length ? a : v.filter((z) => sinif(z.kod) === sn)).filter((z) => z.t).map((z) => ({ ...z, taban: z.taban === null ? null : isr * Math.abs(z.taban), t: isr * Math.abs(z.t) })); }; s.tev = al('kdvtev'); s.sto = al('stopaj'); s.otv = r2(al('otvtev').reduce((t, z) => t + z.t, 0)); w.filter((z) => z.t && kesSinif(z.kod) === 'diger').forEach((z) => K('tevkifat', `${i + 1}. satırın kesinti alanında tanınmayan vergi kodu ${z.kod}`));
      if (s.tutar < 0) U(`${i + 1}. satır eksi tutarlı (${para(s.tutar)}): iskonto ya da mahsup satırı olabilir.`);
      // İskontolu satırda aritmetik tutmuyorsa matrah belli değildir: fiş kilitlenir. Pay yalnız birim fiyat ve miktarın yazılan hanesinin yuvarlaması kadardır
      if (s.miktar > 0 && s.fiyat !== null && s.tutar !== null) {
        const hane = (y) => { const d = String(y || '').trim().split('.')[1]; return d ? d.length : 0; }; const bq = sayi(met(x, 'Price', 'BaseQuantity') || '1') || 1; const b = r2(s.miktar * s.fiyat / bq - s.iskonto + s.artirim); const f = Math.abs(b - s.tutar); const m = `${i + 1}. satır: miktar × fiyat − iskonto = ${para(b)}, satır tutarı ${para(s.tutar)}`;
        const pay = 0.02 + 0.5 * 10 ** -Math.max(2, hane(met(x, 'Price', 'PriceAmount'))) * s.miktar / bq + (hane(mk && mk.m) ? 0.5 * 10 ** -hane(mk.m) * s.fiyat / bq : 0); if (s.iskonto || s.artirim) { if (f > pay + 1e-9) K('matrah', m); } else if (f > Math.max(0.05, 0.01 * s.miktar, s.tutar * 0.001)) U(`${m}.`);
      }
      return s;
    });
    const n = satirlar.length; const tol = 0.02 + 0.005 * Math.max(6, n); const es = (a, b, t = tol) => Math.abs(a - b) <= t + 1e-9; if (!n) K('matrah', 'belgede mal/hizmet satırı yok');

    /* Belge düzeyinde vergiler */
    const L = ilk(k, 'LegalMonetaryTotal'); if (!L) K('toplam', 'parasal toplamlar (LegalMonetaryTotal) yok'); const al = (ad, alan, etiket, eksi) => y2(tutar(ilk(L, ad), alan, etiket, eksi));
    const toplam = { mal: al('LineExtensionAmount', 'diger', 'Mal/hizmet toplamı'), haric: al('TaxExclusiveAmount', 'matrah', 'Vergiler hariç toplam'), dahil: al('TaxInclusiveAmount', 'toplam', 'Vergiler dahil toplam'), iskonto: al('AllowanceTotalAmount', 'diger', 'Toplam iskonto'), artirim: al('ChargeTotalAmount', 'diger', 'Toplam artırım'), yuvarlama: al('PayableRoundingAmount', 'odenecek', 'Yuvarlama', true), odenecek: al('PayableAmount', 'odenecek', 'Ödenecek tutar') };
    const tt = secPb(cocuk(k, 'TaxTotal')); const v = altlar(tt); const kdvM = new Map(); const diger = new Map(); const stopajL = []; const tevL = []; let otvTev = 0; let vazgecilen = 0; let kesinti = 0; const kesTT = { stopaj: [], kdvtev: [], otvtev: [] }; const istisna = new Map();
    v.forEach((x) => {
      if (x.kod === KDV) {
        const o = x.bilgi ? 0 : x.oran; if (x.bilgi) vazgecilen = r2(vazgecilen + (x.t || 0)); const g = kdvM.get(o) || { o, m: null, t: null }; if (x.taban !== null) g.m = r2((g.m || 0) + x.taban); if (x.bilgi) g.t = g.t || 0; else if (x.t !== null) g.t = r2((g.t || 0) + x.t); kdvM.set(o, g); if ((o === 0 || x.t === 0) && x.istisna) istisna.set(x.istisna, x.neden);
      } else if (kesTT[sinif(x.kod)]) { kesTT[sinif(x.kod)].push(x); kesinti = r2(kesinti + (x.t || 0)); } else if (x.t && !x.bilgi) {
        const ad = VERGI.get(x.kod) || x.ad || `Vergi ${x.kod || '?'}`; diger.set(ad, r2((diger.get(ad) || 0) + x.t));
      }
    });
    const kdv = [...kdvM.values()].sort((a, b) => (b.o === null ? -1 : b.o) - (a.o === null ? -1 : a.o)).slice(0, 9); if (kdv.length > 8 || diger.size > 10) K('kdv_tutari', 'vergi satırı sayısı desteklenenden fazla'); const kdvT = r2(kdv.reduce((t, x) => t + (x.t || 0), 0)); const digerT = r2([...diger.values()].reduce((t, x) => t + x, 0));
    const tv = tt.map((x) => tutar(ilk(x, 'TaxAmount'), 'kdv_tutari', 'Toplam vergi', true)).filter((x) => x !== null); if (tv.length && !kotu.length) { const b = r2(tv.reduce((a, x) => a + x, 0)); const h = r2(kdvT + digerT); if (![h, r2(h - kesinti), r2(h + kesinti)].some((x) => es(x, b))) K('kdv_tutari', `vergi satırlarının toplamı ${para(h)}, belgede toplam vergi ${para(b)}`); }

    /* Tevkifat: matrah alanı mal bedeli değil KDV'dir (UBL-TR); oran KDV'nin yüzdesidir */
    const wL = cocuk(k, 'WithholdingTaxTotal'); const w = altlar(wL); const topT = (l) => r2(l.reduce((t, x) => t + (x.t || 0), 0));
    /* Kesintiler (stopaj, KDV tevkifatı, ÖTV tevkifatı) TaxTotal, WithholdingTaxTotal ve satırlardan toplanır: iki alanda aynı tutar yazılmışsa bir kez sayılır; yalnız satırda yazan
     * kaybolmaz; hem belgede hem satırda yazıyorsa tutar ve kod karşılaştırılır */
    const topla = (sn, alan, ad, satir) => {
      const a = w.filter((x) => kesSinif(x.kod) === sn && x.t); const b = kesTT[sn].filter((x) => x.t); let l = [...a, ...b]; if (a.length && b.length && es(topT(a), topT(b))) { l = a; U(`${ad} hem vergi hem tevkifat bölümünde yazıyor; bir kez sayıldı.`); } if (!satir.length) return l; if (!l.length) { U(`${ad} yalnız satırlarda yazıyor; satırlardan toplandı.`); return satir; }
      const kodlar = (y) => [...new Set(y.map((x) => x.kod))].sort(); const belli = (y) => y.every((x) => x.kod && x.kod !== KDV && x.kod !== KDVTEV); const kod = (y, c) => topT(y.filter((x) => x.kod === c)); const ka = kodlar(l); const kb = kodlar(satir);
      if (belli(l) && belli(satir) && ka.join() !== kb.join()) K(alan, `${ad} kodu uyuşmuyor: belgede ${ka.join(', ')}, satırda ${kb.join(', ')}`); else if (!es(topT(l), topT(satir))) K(alan, `${ad}: belge toplamı ${para(topT(l))}, satırların toplamı ${para(topT(satir))}`); else if (belli(l) && belli(satir)) { const c = ka.find((x) => !es(kod(l, x), kod(satir, x))); if (c) K(alan, `${ad} kodu ${c}: belgede ${para(kod(l, c))}, satırlarda ${para(kod(satir, c))}`); } return l;
    };
    tevL.push(...topla('kdvtev', 'tevkifat', 'Tevkifat', satirlar.flatMap((x) => x.tev))); stopajL.push(...topla('stopaj', 'stopaj', 'Stopaj', satirlar.flatMap((x) => x.sto))); otvTev = topT(topla('otvtev', 'diger', 'ÖTV tevkifatı', satirlar.filter((x) => x.otv).map((x) => ({ kod: OTVTEV, t: x.otv }))));
    if (otvTev) K('diger', `ÖTV tevkifatı (${OTVTEV}) ${para(otvTev)}: KDV tevkifatı değildir, otomatik kayıt yok`); w.filter((x) => x.t && kesSinif(x.kod) === 'diger').forEach((x) => K('tevkifat', `kesinti alanında tanınmayan vergi kodu ${x.kod}`)); const wt = wL.map((x) => tutar(ilk(x, 'TaxAmount'), 'tevkifat', 'Toplam tevkifat')).filter((x) => x !== null); if (wt.length) { const a = topT(w); const b = r2(wt.reduce((t, x) => t + x, 0)); if (!es(a, b)) K('tevkifat', `tevkifat satırlarının toplamı ${para(a)}, belgede ${para(b)}`); }
    const grup = new Map(); tevL.filter((x) => x.t).forEach((x) => {
      const ad = x.kod && x.kod !== KDVTEV && x.kod !== KDV ? `kod ${x.kod}` : 'KDV tevkifatı'; let { taban, oran } = x; if (!oran && taban) { const p = Math.round(x.t / taban * 10); if (p && es(taban * p / 10, x.t)) oran = p * 10; } if (!oran || taban === null) { K('tevkifat', `${ad}: oran ya da matrah yok`); return; } if (oran <= 10 && es(taban * oran / 10, x.t) && !es(taban * oran / 100, x.t)) oran *= 10; // "90" yerine "9" (9/10) yazan programlar
      if (!es(taban * oran / 100, x.t)) { // bazı programlar matrah alanına KDV yerine mal bedeli yazar: yalnız bedel × KDV oranı × tevkifat oranı tutarı veriyorsa kabul edilir
        const g = kdv.find((y) => y.o && y.m !== null && taban <= y.m + tol && es(taban * y.o / 100 * oran / 100, x.t)); if (g) { taban = r2(taban * g.o / 100); U('Tevkifat matrahı alanına KDV yerine mal/hizmet bedeli yazılmış; tevkifata tabi KDV, bedel ve KDV oranından bulundu.'); } else { K('tevkifat', `${ad}: ${para(taban)} × %${String(oran).replace('.', ',')} = ${para(taban * oran / 100)}, belgede ${para(x.t)}`); return; } }
      const a = `${x.kod}|${oran}`; const g = grup.get(a) || { kod: x.kod === KDVTEV || x.kod === KDV ? '' : x.kod, ad: x.ad, pay: r2(oran / 10), taban: 0, t: 0 }; g.taban = r2(g.taban + taban); g.t = r2(g.t + x.t); grup.set(a, g);
    });
    const tevkifat = [...grup.values()]; tevkifat.forEach((x) => { const p = td && iso(td) >= '2023-01-01' ? TEV_PAY[x.kod] : 0; if (p && x.pay !== p) U(`Tevkifat kodu ${x.kod} için GİB listesinde ${p}/10 yazıyor, belgede ${String(x.pay).replace('.', ',')}/10.`); }); if (/^(?:YTB)?TEVKIFAT/.test(tip) && !tevkifat.length && !kotu.some((x) => x.alan === 'tevkifat')) K('tevkifat', `fatura tipi ${tip}, ama tevkifat bilgisi yok`); if (tevkifat.length > 20) K('tevkifat', 'tevkifat satırı sayısı desteklenenden fazla');
    const sOran = new Set(stopajL.map((x) => x.oran)); const sT = r2(stopajL.reduce((t, x) => t + (x.t || 0), 0)); const stopaj = sT ? { o: sOran.size === 1 ? [...sOran][0] : null, t: sT, kod: stopajL[0].kod } : null; if (sT && sOran.size > 1) K('stopaj', 'birden çok stopaj oranı var');

    /* Satır toplamları ↔ belge toplamları */
    if (n && satirlar.every((x) => x.tutar !== null)) {
      const net = r2(satirlar.reduce((t, x) => t + x.tutar, 0)); const brut = r2(satirlar.reduce((t, x) => t + x.tutar + x.iskonto - x.artirim, 0)); if (toplam.mal !== null && ![net, brut].some((x) => es(x, toplam.mal))) K('matrah', `satırların toplamı ${para(net)}, belgede mal/hizmet toplamı ${para(toplam.mal)}`);
      const ekIsk = r2((toplam.iskonto || 0) - satirlar.reduce((t, x) => t + x.iskonto, 0)); if (satirlar.every((x) => x.kdv.length && x.kdv.every((z) => z.o !== null && z.t !== null))) kdv.filter((g) => g.o !== null && g.t !== null).forEach((g) => { const s = r2(satirlar.reduce((t, x) => t + x.kdv.filter((z) => z.o === g.o).reduce((a, z) => a + z.t, 0), 0)); if (es(s, g.t)) return; const m = `%${String(g.o).replace('.', ',')} KDV satırlarda ${para(s)}, belge toplamında ${para(g.t)}`; if (ekIsk > tol) U(`${m}: belge altı iskontodan olabilir, kontrol et.`); else K('kdv_tutari', m); });
    }
    // Çok satırlı belgede KDV satır satır yuvarlanır; toplamdaki sapma ancak her satır tek tek tuttuysa hoş görülür
    const satirKdv = n > 10 && satirlar.every((x) => x.kdv.length && x.kdv.every((z) => z.m !== null && z.o !== null && z.t !== null && Math.abs(z.m * z.o / 100 - z.t) <= 0.0101)) && kdv.every((g) => es(r2(satirlar.reduce((t, x) => t + x.kdv.filter((z) => z.o === g.o).reduce((a, z) => a + z.t, 0), 0)), g.t || 0, 0.02)) ? n : 0;
    kimlik.forEach((x) => K('kimlik', `${x}; belgenin aslını entegratörden yeniden indir`)); // tutar denetimlerinden sonra: onları susturmaz
    if (tip === 'OZELMATRAH') { kotu.length = 0; K('matrah', 'özel matrah faturası: KDV mal bedelinden farklı bir matrahtan hesaplanır, otomatik kayıt yok'); }
    // KDVK md. 11/1-c teslimde vergi hesaplanıp tecil edilir; birçok program faturada %0 ve 701–704 istisna kodu yazar
    if (tip === 'IHRACKAYITLI' && !kdvT) U('İhraç kayıtlı faturada KDV tutarı yok. Satıcı, malın kendi oranıyla KDV hesaplayıp 192 (B) / 391 (A) yazar: oranı ve tutarı düzeltme bölümünden gir.');
    if (toplam.yuvarlama) U(`Ödenecek tutarda ${para(toplam.yuvarlama)} yuvarlama var; fişe vergiler dahil tutar yazılır.`);
    if (yabanci.size) K('para_birimi', `belge ${pb}, tutarların bir kısmı ${[...yabanci].slice(0, 3).join(', ')} yazılmış`); if (vazgecilen) U(`Vazgeçilen KDV ${para(vazgecilen)} (yatırım teşvik istisnası) yalnız bilgidir; toplama ve kayda alınmadı.`); istisna.forEach((neden, kod) => U(`KDV istisna kodu ${kod}${neden ? `: ${neden.replace(/[.,;\s]+$/, '')}` : ''}.`));
    const iade = temiz(met(k, 'BillingReference', 'InvoiceDocumentReference', 'ID'), 40);
    // Sonuç yalnız yeni, küçük metinler taşır: ayrıştırılan dosyanın tamamı bellekte tutulmaz
    return JSON.parse(JSON.stringify({ surum, profil, tip, smm, ettn, no, tarih: td ? iso(td) : '', pb, kur, ...(kurAday ? { kurAday } : {}), ...(otvTev ? { otvTevkifat: otvTev } : {}), satici, alici, ihracat, satirlar: satirlar.map(({ sto, otv, ...x }) => ({ ...x, tev: x.tev.map((z) => ({ kod: z.kod, t: z.t })), ...(sto.length ? { sto: sto.map((z) => ({ kod: z.kod, t: z.t })) } : {}) })), kdv, kdvT, diger: [...diger].map(([ad, t]) => ({ ad, t })), tevkifat, stopaj, toplam, vazgecilen, istisna: [...istisna.keys()], iade, satirKdv, uyari, kotu }));
  }

  // .xml baytları → [belge]. Zarf içindeki bütün faturalar döner
  function oku(u) {
    const kok = xmlOku(metinCoz(u)); const l = faturalar(kok);
    if (!l.length) throw hata(kok.ad === 'CreditNote' ? 'Bu dosya e-Müstahsil Makbuzu (CreditNote); yalnız e-Fatura, e-Arşiv Fatura ve e-SMM okunur.' : `Bu dosya UBL-TR faturası değil (kök eleman: ${temiz(kok.ad, 40)}).`);
    if (l.length > MAX.belge) throw hata(`Zarfta ${l.length} fatura var; en çok ${MAX.belge} okunur.`); return l.map(faturaCoz);
  }

  /* ============================ 4) Yön ve kayıt türü ============================ */
  // Firma belgede satıcıysa satış, alıcıysa alıştır. Firma bilinmiyorsa: bütün belgelerde geçen TEK numara firmadır; bulunamazsa yön sorulur
  function firmaBul(l) {
    const b = l.filter((u) => u.satici.vkn || u.alici.vkn); if (b.length < 2) return ''; const ortak = [...new Set([b[0].satici.vkn, b[0].alici.vkn])].filter((v) => v && b.every((u) => u.satici.vkn === v || u.alici.vkn === v)); return ortak.length === 1 ? ortak[0] : '';
  }
  function yonBul(u, firma, secim = '') {
    if (firma) { if (u.satici.vkn === firma) return { yon: 'satis', neden: 'firma satıcı' }; if (u.alici.vkn === firma) return { yon: 'alis', neden: 'firma alıcı' }; return { yon: '', neden: 'Belgede firmanın VKN/TCKN\'si yok: başka firmanın faturası olabilir.', yabanci: true }; }
    return secim === 'alis' || secim === 'satis' ? { yon: secim, neden: 'seçildi' } : { yon: '', neden: 'Alış mı satış mı belli değil: firmanın VKN\'sini yaz ya da yönü seç.' };
  }
  // Alışta hangi hesaba yazılacağı XML'de yoktur; yalnız satır adı açıkça gösteriyorsa ÖNERİLİR ("Tür varsayıldı" uyarısıyla), yoksa sorulur
  const KALIP = [['binek_gider', /akaryakit|motorin|benzin|kursunsuz|otogaz|adblue|\bhgs\b|\bogs\b|otopark|oto yikama|arac bakim/, 'araç gideri; ticari araçsa "Gider" seç'], ['binek_kira', /(?:arac|oto|otomobil|filo) kira|rent a car|operasyonel kira/, 'araç kirası'], ['pazarlama', /reklam|sponsor|tanitim|fuar|pazaryeri|komisyon|google ads|meta ads/, 'pazarlama hizmeti'], ['demirbas_alis', /bilgisayar|laptop|notebook|monitor|yazici|projeksiyon|\bklima\b|mobilya|\bkoltuk\b|\btablet\b|cep telefon|\bsunucu\b|televizyon/, 'demirbaş'], ['gider', /danismanlik|musavirlik|avukat|hukuk|denetim|elektrik|dogalgaz|su bedeli|atik su|telefon|\bgsm\b|internet|haberlesme|iletisim|temizlik|guvenlik|kirtasiye|kargo|noter|sigorta|aidat|bakim|onarim|yemek|servis tasima|personel tasima|egitim|abonelik/, 'genel gider']];
  function turBul(u, yon) {
    const iade = /IADE$/.test(u.tip); if (!yon) return { tur: '', kesin: false, neden: '' };
    if (yon === 'satis') return { tur: iade ? 'alis_iade' : u.ihracat ? 'ihracat' : u.tip === 'IHRACKAYITLI' ? 'ihrac_kayitli' : 'satis', kesin: true, neden: '' };
    if (iade) return { tur: 'satis_iade', kesin: true, neden: '' }; if (u.smm) return { tur: 'smm', kesin: true, neden: '' }; if (u.tip === 'IHRACKAYITLI') return { tur: '', kesin: false, neden: '', not: `İhraç kayıtlı alış: KDV satıcıya ödenmez ve 191'e yazılmaz (KDVK md. 11/1-c). Türü seç${u.kdvT ? ', düzeltme bölümünde "Belgede KDV yok" kutusunu işaretle' : ''}.` };
    const bul = (s) => { const x = KALIP.find(([, re]) => re.test(fold(s))); return x ? x[0] : ''; }; const l = [...new Set(u.satirlar.map((x) => bul(x.ad)))]; let t = l.length === 1 ? l[0] : ''; let neden = t ? KALIP.find((x) => x[0] === t)[2] : '';
    if (!t && l.length <= 1 && u.tevkifat.length === 1) { const c = tevKonu(u.tevkifat[0].kod); if (c && c[1]) { [neden, t] = c; } } return { tur: t, kesin: false, neden: neden && `satır adından: ${neden}` };
  }

  // Belge → fatura.js coz() girdisi. Tevkifat KDV'nin tamamına tek oranla uygulanmışsa sade biçim, kısmi ya da karmaysa kalem listesi verilir
  function json(u, yon = '') {
    const t = turBul(u, yon); const tt = r2(u.tevkifat.reduce((a, x) => a + x.t, 0)); const tb = r2(u.tevkifat.reduce((a, x) => a + x.taban, 0)); const pay = new Set(u.tevkifat.map((x) => x.pay)); const sade = pay.size === 1 && Math.abs(tb - u.kdvT) <= 0.02 + 0.005 * Math.max(6, u.satirlar.length); const p = (x) => `${String(x).replace('.', ',')}/10`;
    const ad = [...new Set(u.satirlar.map((x) => x.ad).filter(Boolean))]; const kod = u.tevkifat.map((x) => x.kod).filter(Boolean).join(', ');
    return {
      belgeVar: true, belgeTuru: u.smm ? 'makbuz' : 'fatura', kayitTuru: t.tur, turKesin: t.kesin || !t.tur, turNeden: t.neden, belgeNo: u.no, tarih: u.tarih, satici: u.satici.ad, alici: u.alici.ad, aciklama: ad.length > 1 ? `${ad[0].slice(0, 90)} ve ${ad.length - 1} kalem` : ad[0] || '', paraBirimi: u.pb, kur: u.kur,
      kalemToplami: u.toplam.mal, iskonto: u.toplam.iskonto, kdv: u.kdv.map((x) => ({ matrah: x.m, oran: x.o, tutar: x.t })), kdvYok: false, brut: null, tevkifat: !tt ? {} : sade ? { oran: p([...pay][0]), tutar: tt } : { tutar: tt, kalem: u.tevkifat.map((x) => ({ kod: x.kod, ad: x.ad, oran: p(x.pay), kdv: x.taban, tutar: x.t })) },
      stopaj: u.stopaj ? { oran: u.stopaj.o, tutar: u.stopaj.t } : {}, digerVergiler: u.diger.map((x) => ({ ad: x.ad, tutar: x.t })), toplam: u.toplam.dahil, odenecek: u.toplam.odenecek === null ? null : r2(u.toplam.odenecek - (u.toplam.yuvarlama || 0) + (u.otvTevkifat || 0)), okunamayan: u.kotu, satirSayisi: u.satirKdv, kimlik: { ettn: u.ettn, saticiVkn: u.satici.vkn, aliciVkn: u.alici.vkn, profil: u.profil, tip: u.tip, tevkifatKod: kod }
    };
  }

  /* ============================ 5) Mükerrer belge kilidi (yalnız bellekte; diske VKN ya da ETTN yazılmaz) ============================ */
  // Geçersiz ETTN ya da VKN anahtar olmaz: "123" yazan iki ayrı belge birbirinin mükerreri sayılmasın (o belgelerden zaten fiş çıkmaz)
  const anahtarlar = (u) => [ettnGecerli(u.ettn) && ['ETTN', `E|${u.ettn}`], vknGecerli(u.satici.vkn) && u.no && ['VKN + fatura no', `N|${u.satici.vkn}|${u.no}`]].filter(Boolean);
  function defter() {
    const m = new Map();
    return {
      // Aynı ETTN ya da aynı satıcı VKN + fatura no daha önce yüklendiyse o kaydı döner
      bak(u) { const x = anahtarlar(u).find(([, k]) => m.has(k)); return x ? { neden: x[0], kayit: m.get(x[1]) } : null; },
      ekle(u, kayit) { if (this.bak(u)) throw hata('Mükerrer belge: ikinci kez kaydedilmez.'); anahtarlar(u).forEach(([, k]) => m.set(k, kayit)); },
      sil(kayit) { [...m].forEach(([k, x]) => { if (x === kayit) m.delete(k); }); }, temizle() { m.clear(); }, get boy() { return m.size; }
    };
  }

  /* ============================ 6) Ekran ve Excel ============================ */
  const gun = (t) => (t ? t.split('-').reverse().join('.') : ''); const oranT = (x) => (x === null || x === undefined ? '' : `%${String(x).replace('.', ',')}`);
  const bilgi = (u) => [['ETTN', u.ettn], ['Senaryo / tip', [u.profil, tipAd(u.tip)].filter(Boolean).join(' / ')], ['Satıcı VKN/TCKN', u.satici.vkn], ['Alıcı VKN/TCKN', u.alici.vkn], ['Para birimi / kur', u.pb === 'TRY' ? 'TRY' : `${u.pb}${u.kur ? ` × ${u.kur.toLocaleString('tr-TR', { maximumFractionDigits: 6 })}` : u.kurAday ? ` (yalnız ${u.kurAday.ad}: ${u.kurAday.v.toLocaleString('tr-TR', { maximumFractionDigits: 6 })})` : ' (kur yok)'}`], ['Tevkifat', u.tevkifat.map((x) => `${x.kod || '9015'} ${x.ad} ${String(x.pay).replace('.', ',')}/10: ${para(x.t)}`).join('; ')], ['Stopaj', u.stopaj ? `${oranT(u.stopaj.o)} ${para(u.stopaj.t)}` : ''], ['ÖTV tevkifatı', u.otvTevkifat ? para(u.otvTevkifat) : ''], ['İade edilen fatura', u.iade]].filter((x) => x[1]);
  const T = (ad, tur = 'metin') => ({ ad, tur }); const tevKod = (x) => x.tev.map((z) => z.kod).filter(Boolean).join(', ');
  const SATIR = [T('Fatura no'), T('Satır'), T('Mal / hizmet'), T('Miktar', 'sayi'), T('Birim'), T('Birim fiyat', 'sayi'), T('İskonto', 'sayi'), T('Tutar', 'sayi'), T('KDV oranı'), T('KDV', 'sayi'), T('Tevkifat kodu'), T('Tevkifat', 'sayi')];
  const satirHucre = (u) => u.satirlar.map((x) => [u.no, x.no, x.ad, x.miktar, x.birim, x.fiyat, x.iskonto || null, x.tutar, x.kdv.map((z) => oranT(z.o)).join(', '), x.kdv.length ? r2(x.kdv.reduce((t, z) => t + (z.t || 0), 0)) : null, tevKod(x), x.tev.length ? r2(x.tev.reduce((t, z) => t + (z.t || 0), 0)) : null]);
  const satirSayfasi = (l) => ({ ad: 'Fatura Satırları', sutunlar: SATIR, satirlar: l.flatMap(satirHucre).slice(0, 50000) });
  // Çoklu dosya: bütün belgelerin listesi, fişleri tek yevmiyede ve satırları. l: [{ u, s, dosya, durum }]
  function topluSayfalar(l, xy) {
    const fisli = l.filter((x) => x.s && x.s.tamam); const satir = fisli.flatMap((x, i) => x.s.satirlar.map((y) => ({ ...y, fis: `${i + 1}${y.fis === '1' ? '' : `-${y.fis}`} ${x.u.no}`.trim(), not: [gun(x.s.fisTarih[y.fis] || x.u.tarih), y.not].filter(Boolean).join(' · ') })));
    const belge = { ad: 'Belgeler', sutunlar: ['Dosya', 'Fatura no', 'ETTN', 'Tarih', 'Senaryo', 'Tip', 'Satıcı', 'Satıcı VKN', 'Alıcı', 'Alıcı VKN', 'Para birimi'].map((a) => T(a, a === 'Tarih' ? 'tarih' : 'metin')).concat([T('Kur', 'katsayi'), T('KDV matrahı', 'sayi'), T('KDV', 'sayi'), T('Tevkifat', 'sayi'), T('Stopaj', 'sayi'), T('Vergiler dahil', 'sayi'), T('Ödenecek', 'sayi'), T('Kayıt türü'), T('Durum')]), satirlar: l.map((x) => { const u = x.u; return u ? [x.dosya, u.no, u.ettn, u.tarih, u.profil, tipAd(u.tip), u.satici.ad, u.satici.vkn, u.alici.ad, u.alici.vkn, u.pb, u.kur, r2(u.kdv.reduce((t, z) => t + (z.m || 0), 0)), u.kdvT, r2(u.tevkifat.reduce((t, z) => t + z.t, 0)) || null, u.stopaj ? u.stopaj.t : null, u.toplam.dahil, u.toplam.odenecek, (x.s && x.s.turAd) || '', x.durum] : [x.dosya, ...Array(18).fill(null), x.durum]; }) };
    return [belge, ...(satir.length ? xy.yevmiyeSayfalari(satir) : []), satirSayfasi(l.filter((x) => x.u && !x.mukerrer).map((x) => x.u))].filter((s) => s.satirlar.length);
  }

  return { MAX, TEV_KONU, esasKod, tevKonu, metinCoz, xmlOku, oku, faturaCoz, vknGecerli, ettnGecerli, sinif, firmaBul, yonBul, turBul, json, defter, bilgi, tipAd, satirSayfasi, topluSayfalar };
}));
