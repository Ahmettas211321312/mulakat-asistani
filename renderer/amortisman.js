/* ============================================================
 * Copilot PRO — Sabit kıymet listesinden VUK amortismanı (saf mantık; Mevzuat → Kapanış Listesi → Amortisman kaydı)
 *  • Normal (VUK 315), azalan bakiyeler (VUK mük. 315: normal oranın iki katı, en çok %50; son yıl kalanın tamamı) ve binek otoda kıst (VUK 320:
 *    ay kesri tam aydır, ilk yıl ayrılamayan kısım son yılın payına eklenir; azalan bakiyede ikinci yılın matrahı ilk yılın tam payı düşülerek bulunur)
 *  • Yıllık tutar 12 aya eşit yayılır. Yıl içinde alınan kıymette (kıst değilse) Ocak'tan alış ayına kadarki pay da alış ayında yazılır
 *  • Liste yalnız bellekte okunur: depoya, ağa ya da yapay zekâya gönderilmez
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(dugum ? require('./finans.js') : root.FINANS, dugum ? require('./fis_ortak.js') : root.FISORTAK);
  if (dugum) module.exports = api; else root.AMORTISMAN = api;
}(typeof self !== 'undefined' ? self : this, function (F, O) {
  'use strict';
  const EN_COK = 20000; const TOLERANS = 1; // TL: defterle karşılaştırmada yuvarlama payı
  const r2 = (x) => O.tl(O.kr(x)); const bos = (x) => x === null || x === undefined || String(x).trim() === '';
  const sade = (x) => O.fold(x).replace(/[^a-z0-9%]+/g, ' ').trim();

  /* ---------- Başlık eşleştirme: önce kesin adlar, sonra yakın adlar; bir sütun tek alana bağlanır ---------- */
  const ALAN = [
    ['cikis', /^(?:satis|cikis|hurda|elden cikarma|terkin) tarihi$/, /(?:satis|satil|cikis|hurda|elden cik|terkin).*tarih/, null],
    ['tarih', /^(?:alis|alim|iktisap|aktiflestirme|aktife (?:alinma|giris)|edinme|satin alma|giris|fatura|kullanima alma) tarihi$/, /tarih/, /satis|satil|cikis|hurda|bitis|son |terkin|elden|rapor/],
    ['oran', /^(?:normal )?(?:amortisman|amort) orani(?: %)?$/, /\boran|^%/, /kdv|kist|yeniden|kkeg/],
    ['omur', /^(?:faydali|ekonomik) omur(?:u)?(?: yil)?$/, /omur|(?:itfa|amortisman) suresi|^sure(?: yil| ay)?$|^yil sayisi$/, /kalan|gecen/],
    ['yontem', /^(?:amortisman )?yontemi?$/, /yontem|metot|metod|usul/, null],
    ['kist', /^(?:kist|binek)(?: mi)?$/, /kist|binek/, /tutar/],
    ['gider', /^gider (?:hesabi|yeri|kodu)$/, /gider|masraf|maliyet (?:merkezi|yeri|hesabi)/, null],
    ['maliyet', /^(?:maliyet|alis|iktisap|edinme|aktif|brut)(?: (?:bedeli|tutari|degeri))?$/, /maliyet|bedel|tutar|deger|alis fiyati/, /amortisman|birikmis|net|kalan|hurda|kdv|satis|donem|ayrilan|vergi|merkez|yeri/],
    ['hesap', /^(?:ana |muhasebe )?hesap(?: (?:kodu|no))?$/, /hesap/, /gider|amortisman|\badi?\b/],
    ['ad', /^(?:(?:sabit kiymet|demirbas|varlik|duran varlik|kiymet)(?:in)? )?(?:adi?|aciklama(?:si)?|tanimi?|cinsi)$|^ad kod$|^kod ad$/, /kiymet|demirbas|varlik|aciklama|tanim|cins|\badi?$|^ad /, /kod|\bno\b|tarih|grup|sicil/],
    ['kod', /^(?:(?:sabit kiymet|demirbas|varlik|duran varlik|kiymet) )?(?:kodu?|no|sicil(?: no)?)$/, /kod|sicil|barkod|\bno\b/, /gider|para|vergi/]
  ];
  const GEREKLI = { tarih: 'Alış Tarihi', maliyet: 'Maliyet', omur: 'Faydalı Ömür (ya da Amortisman Oranı)' };
  function eslestir(satir) {
    const b = satir.map(sade); const m = {}; const dolu = new Set(); const koy = (k, i) => { if (i >= 0) { m[k] = i; dolu.add(i); } };
    ALAN.forEach(([k, kesin]) => koy(k, b.findIndex((x, i) => x && !dolu.has(i) && kesin.test(x)))); ALAN.forEach(([k, , yakin, degil]) => { if (m[k] === undefined) koy(k, b.findIndex((x, i) => x && !dolu.has(i) && yakin.test(x) && !(degil && degil.test(x)))); });
    return { m, ay: m.omur !== undefined && /\bay\b/.test(b[m.omur]), eksik: Object.keys(GEREKLI).filter((k) => m[k] === undefined && !(k === 'omur' && m.oran !== undefined)) };
  }
  // İlk 40 satırda üç gerekli sütunu birlikte taşıyan başlık. p: eşleşen sütun sayısı (Excel'de doğru sayfayı seçmek için)
  function baslik(satirlar) {
    const l = (satirlar || []).slice(0, 40); for (let i = 0; i < l.length; i++) { if (!Array.isArray(l[i])) continue; const e = eslestir(l[i]); if (!e.eksik.length) return { i, ...e, p: Object.keys(e.m).length }; }
    return null;
  }

  /* ---------- Hücre çözümleri ---------- */
  function gun(x) {
    if (Object.prototype.toString.call(x) === '[object Date]') return Number.isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10); if (bos(x)) return ''; // Excel hücresi başka bağlamdan gelebilir: instanceof yetmez
    const n = typeof x === 'number' ? x : /^\d{5}$/.test(String(x).trim()) ? Number(x) : NaN; if (n >= 10000 && n < 80000) return F.iso(new Date(Date.UTC(1899, 11, 30 + Math.floor(n)))); // Excel'in tarih sıra numarası
    const d = F.tarih(String(x).trim().split(/[ T]/)[0].replace(/-(?=\d{1,2}-\d{4}$)|-(?=\d{4}$)/g, '.')); return d ? F.iso(d) : '';
  }
  const yontemCoz = (x) => { const s = sade(x); return !s || /normal|esit|dogrusal|^n$/.test(s) ? 'normal' : /azalan|hizlandirilmis|^ab?$/.test(s) ? 'azalan' : ''; };
  const evet = (x) => { if (x === true || x === 1) return true; if (/[✓✔]/.test(String(x))) return true; const s = sade(x); return /^(?:e|evet|x|1|var|true|dogru|kist|binek|y|yes)\b/.test(s) && !/degil|hayir|yok/.test(s); };
  function omurCoz(r, m, ay) {
    if (m.omur !== undefined && !bos(r[m.omur])) { const h = r[m.omur]; const s = sade(h); let n = typeof h === 'number' ? h : F.sayi(String(h).replace(/[^\d.,]/g, '')); if (/\bay\b/.test(s) || (ay && !/yil/.test(s))) n /= 12; return Number.isInteger(n) && n >= 1 && n <= 100 ? n : NaN; }
    if (m.oran === undefined || bos(r[m.oran])) return NaN; let o = F.sayi(r[m.oran]); if (o > 0 && o <= 1) o *= 100; const n = Math.round(100 / o); return n >= 1 && n <= 100 && Math.abs(100 / o - n) <= 0.1 ? n : NaN; // %33,33 → 3 yıl
  }
  // Ad ya da koddaki "254.01" ve "255 Bilgisayar" hesap kodudur; tek başına duran 254 sicil numarası olabilir, yalnız hesap sütununda kabul edilir
  const yazi = (x) => String(x === null || x === undefined ? '' : x).trim(); const hesapBul = (hesap, ...l) => { const e = /^(2[567]\d)(?!\d)/.exec(yazi(hesap)) || l.map((x) => /^(2[567]\d)[.\-/ ]\s*\S/.exec(yazi(x))).find(Boolean); return e ? e[1] : ''; };
  function giderCoz(x, hesap) { const s = sade(x); const e = /\b(7[2-9]0)\b/.exec(s); return e ? e[1] : /uretim|imalat|fabrika|atolye/.test(s) ? '730' : /pazarlama|satis|dagitim/.test(s) ? '760' : /yonetim|idari|ofis|genel/.test(s) ? '770' : hesap === '253' ? '730' : '770'; }

  // → { ad, varliklar: [{ satir, ad, hesap, sinif: '257' | '268' | '', tarih, maliyet, omur, yontem, kist, gider, cikis }], hatalar: [{ satir, mesaj }], uyari: [] }
  function oku(satirlar, dosya = '') {
    const b = baslik(satirlar);
    if (!b) { const e = (satirlar || []).slice(0, 40).filter(Array.isArray).map(eslestir).sort((p, q) => p.eksik.length - q.eksik.length || Object.keys(q.m).length - Object.keys(p.m).length)[0]; throw new Error(`${dosya ? `${dosya}: ` : ''}sütun bulunamadı: ${(e ? e.eksik : Object.keys(GEREKLI)).map((k) => GEREKLI[k]).join(', ')}.`); }
    if (satirlar.length - b.i - 1 > EN_COK) throw new Error(`En çok ${EN_COK.toLocaleString('tr-TR')} satır okunur.`);
    const { m } = b; const v = (r, k) => (m[k] === undefined ? null : r[m[k]]); const varliklar = []; const hatalar = []; const uyari = []; let tabiDegil = 0; let binekAd = 0; let oranli = 0;
    satirlar.slice(b.i + 1).forEach((r, j) => {
      if (!Array.isArray(r) || (bos(v(r, 'tarih')) && bos(v(r, 'omur')) && bos(v(r, 'oran')))) return; if (!eslestir(r).eksik.length) return; // boş satır, grup başlığı, toplam, yinelenen başlık
      const satir = b.i + 2 + j; const ad = String(v(r, 'ad') || v(r, 'kod') || '').trim().slice(0, 120) || `${satir}. satır`; const ekle = (x) => hatalar.push({ satir, mesaj: `${satir}. satır (${ad}): ${x}` });
      const hesap = hesapBul(v(r, 'hesap'), v(r, 'kod'), v(r, 'ad')); if (/^(?:250|258|259|27\d)$/.test(hesap)) { tabiDegil++; return; }
      const tarih = gun(v(r, 'tarih')); if (!tarih) return ekle('alış tarihi okunamadı.'); const maliyet = r2(F.sayi(v(r, 'maliyet'))); if (!(maliyet > 0)) return ekle('maliyet okunamadı.'); const omur = omurCoz(r, m, b.ay); if (Number.isNaN(omur)) return ekle('faydalı ömür tam yıl olarak okunamadı.');
      const yontem = yontemCoz(v(r, 'yontem')); if (!yontem) return ekle(`yöntem tanınmadı: ${String(v(r, 'yontem')).trim().slice(0, 30)} (Normal ya da Azalan yaz).`);
      let kist = evet(v(r, 'kist')); if (m.kist === undefined && /\bbinek\b/.test(sade(ad))) { kist = true; binekAd++; } if (yontem === 'azalan' && (m.omur === undefined || bos(v(r, 'omur')))) oranli++;
      varliklar.push({ satir, ad, hesap, sinif: hesap ? (hesap[1] === '6' ? '268' : '257') : '', tarih, maliyet, omur, yontem, kist, gider: giderCoz(v(r, 'gider'), hesap), cikis: gun(v(r, 'cikis')) });
    });
    if (!varliklar.length) throw new Error(`${dosya ? `${dosya}: ` : ''}${hatalar.length ? `hiçbir kıymet okunamadı. ${hatalar[0].mesaj}` : 'başlığın altında kıymet satırı yok.'}`);
    if (tabiDegil) uyari.push(`${tabiDegil} satır katılmadı: 250, 258, 259 amortismana tabi değildir, 27x için 278 kullanılır.`); if (binekAd) uyari.push(`Adında "binek" geçen ${binekAd} kıymet kıst sayıldı.`); if (oranli) uyari.push('Azalan bakiyede listedeki oran, normal amortisman oranı sayıldı.');
    return { ad: dosya, varliklar, hatalar, uyari };
  }

  /* ---------- Hesap ---------- */
  // Yıl yıl amortisman; toplamı her zaman maliyettir
  function plan(v) {
    const n = v.omur; const q = v.yontem === 'azalan' ? Math.min(2 / n, 0.5) : 0; const l = []; let kalan = v.maliyet;
    for (let i = 0; i < n; i++) { const a = i === n - 1 ? kalan : Math.min(kalan, r2(q ? kalan * q : v.maliyet / n)); l.push(a); kalan = r2(kalan - a); }
    if (v.kist && n > 1) { const tam = l[0]; l[0] = r2(tam * (13 - Number(v.tarih.slice(5, 7))) / 12); l[n - 1] = r2(l[n - 1] + tam - l[0]); } return l;
  }
  // y yılının m ayı sonundaki birikmiş amortisman
  function birikmis(v, y, m, P = plan(v)) {
    const [y0, m0] = v.tarih.split('-').map(Number); const i = y - y0; if (i < 0 || (i === 0 && m < m0)) return 0; if (i >= v.omur) return v.maliyet;
    return r2(P.slice(0, i).reduce((t, x) => t + x, 0) + P[i] * (i === 0 && v.kist ? (m - m0 + 1) / (13 - m0) : m / 12));
  }
  // → { satirlar: [{ …kıymet, donem, yil, birikmis, net }], toplam: { donem, yil, birikmis, maliyet }, ayri (257 ve 268 ayrı izlenebilir mi), cikan, gelecek }
  function hesapla(varliklar, y, m) {
    const ay = `${y}-${String(m).padStart(2, '0')}`; let cikan = 0; let gelecek = 0; const satirlar = []; const toplam = { donem: 0, yil: 0, birikmis: 0, maliyet: 0 };
    varliklar.forEach((v) => {
      if (v.cikis && v.cikis.slice(0, 7) <= ay) { cikan++; return; } if (v.tarih.slice(0, 7) > ay) { gelecek++; return; }
      const P = plan(v); const b = birikmis(v, y, m, P); const s = { ...v, birikmis: b, donem: r2(b - (m > 1 ? birikmis(v, y, m - 1, P) : birikmis(v, y - 1, 12, P))), yil: r2(b - birikmis(v, y - 1, 12, P)), net: r2(v.maliyet - b) }; satirlar.push(s); Object.keys(toplam).forEach((k) => { toplam[k] = r2(toplam[k] + s[k]); });
    });
    return { y, m, satirlar, toplam, ayri: satirlar.every((x) => x.sinif), cikan, gelecek };
  }

  /* ---------- Defterle karşılaştırma ---------- */
  const ESAS = Object.freeze({ donem: 'Bu ay', yil: 'Yılbaşından beri', birikmis: 'Birikmiş' });
  // defter: { donem, yil, birikmis } → her biri { 257: { net, brut }, 268: … } ya da defterden çıkmıyorsa null. brut: alacak toplamı (satılan kıymetin 257 borcu düşülmeden)
  function karsilastir(h, defter, tol = TOLERANS) {
    const grup = h.ayri ? ['257', '268'] : ['257/268']; const kodlar = (g) => g.split('/');
    const esaslar = Object.keys(ESAS).filter((k) => defter[k]).map((k) => {
      const l = grup.map((g) => { const hes = r2(h.satirlar.filter((x) => !h.ayri || x.sinif === g).reduce((t, x) => t + x[k], 0)); const al = (n) => r2(kodlar(g).reduce((t, c) => t + ((defter[k][c] || {})[n] || 0), 0)); const net = al('net'); const brut = al('brut'); const d = Math.abs(hes - brut) < Math.abs(hes - net) ? brut : net; return { kod: g, hesap: hes, defter: d, fark: r2(hes - d) }; }).filter((x) => x.hesap || x.defter || !h.ayri);
      return { esas: k, ad: ESAS[k], gruplar: l, fark: r2(l.reduce((t, x) => t + x.fark, 0)), sapma: r2(l.reduce((t, x) => t + Math.abs(x.fark), 0)), tamam: l.every((x) => Math.abs(x.fark) <= tol) };
    });
    const uyan = esaslar.find((x) => x.tamam); const secili = uyan || ['yil', 'donem', 'birikmis'].map((k) => esaslar.find((x) => x.esas === k)).find(Boolean) || null; // fark varsa yılbaşından beri eksik kalan aylar da görünsün
    return { tamam: !!uyan, secili, esaslar };
  }
  // Örnek kayıt: 730/770 B — 257/268 A. Fazla yazılmışsa ters yön. Gider dağılımı listedeki payla orantılıdır. gruplar: [{ kod, fark }]
  function fis(h, gruplar, esas = 'donem') {
    const satir = new Map(); const yaz = (kod, t) => satir.set(kod, (satir.get(kod) || 0) + t); // kuruş; artı borç, eksi alacak
    gruplar.forEach((g) => {
      const top = O.kr(g.fark); if (!top) return; const pay = new Map(); h.satirlar.filter((x) => !h.ayri || x.sinif === g.kod).forEach((x) => { const k = `${x.gider}|${x.sinif || '257'}`; pay.set(k, (pay.get(k) || 0) + O.kr(x[esas] || x.birikmis)); });
      const l = [...pay].filter(([, t]) => t > 0); const hep = l.reduce((t, [, x]) => t + x, 0); if (!hep) { const c = g.kod.slice(0, 3); yaz('770', top); yaz(c, -top); return; } let kalan = top; l.forEach(([k, t], i) => { const [gider, kod] = k.split('|'); const p = i === l.length - 1 ? kalan : Math.round(top * t / hep); kalan -= p; yaz(gider, p); yaz(kod, -p); });
    });
    const l = [...satir].filter(([, t]) => t).sort((p, q) => (q[1] > 0) - (p[1] > 0) || (p[0] < q[0] ? -1 : 1)).map(([kod, t]) => O.satir(t > 0 ? 'B' : 'A', kod, O.tl(Math.abs(t)))); return l.length ? O.dogrula(l).satirlar : [];
  }
  return { ESAS, TOLERANS, baslik, oku, plan, birikmis, hesapla, karsilastir, fis };
}));
