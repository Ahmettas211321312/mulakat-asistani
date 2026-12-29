'use strict';
/* ============================================================
 * Karekod (QR Code) üretici (29.12.2026) — sıfır bağımlılık, saf hesap; DOM, ağ, depo YOK.
 * Telefonu ikinci ekran yaparken adresi elle yazmamak için (renderer/ikinci_ekran.js çizer). Metin hiçbir yere gönderilmez.
 * Kapsam bilerek dardır: bayt kipi (UTF-8), hata düzeltme düzeyi L, sürüm 1–6 (en çok 134 bayt). Daha uzun metinde hata verir.
 *  matris(metin) → { surum, boyut, maske, hucre: Uint8Array(boyut × boyut) }  (1: koyu, satır satır)
 *  yol(m, kenar = 4) → SVG path "d" metni ve kenar boşluklu toplam boyut: { d, boyut }
 * Standart: ISO/IEC 18004. Maske, standardın ceza puanıyla seçilir.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KAREKOD = api;
}(typeof self !== 'undefined' ? self : this, () => {
  // Sürüm → [toplam veri kod sözcüğü, blok başına hata düzeltme kod sözcüğü, blok sayısı] (düzey L)
  const SURUM = [null, [19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [136, 18, 2]];
  const EN_COK = SURUM[SURUM.length - 1][0] - 2; // kip (4 bit) + uzunluk (8 bit) = 2 bayt pay

  /* ---------- GF(256) ve Reed–Solomon ---------- */
  const US = new Uint8Array(512); const LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { US[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
  for (let i = 255; i < 512; i++) US[i] = US[i - 255];
  const carp = (a, b) => (a && b ? US[LOG[a] + LOG[b]] : 0);
  function rsBolen(derece) {
    let p = [1];
    for (let i = 0; i < derece; i++) {
      const s = new Array(p.length + 1).fill(0);
      for (let j = 0; j < p.length; j++) { s[j] ^= p[j]; s[j + 1] ^= carp(p[j], US[i]); }
      p = s;
    }
    return p.slice(1); // baş katsayı 1 atılır
  }
  function rsKalan(veri, bolen) {
    const kalan = new Array(bolen.length).fill(0);
    for (const b of veri) {
      const carpan = b ^ kalan.shift();
      kalan.push(0);
      for (let i = 0; i < bolen.length; i++) kalan[i] ^= carp(bolen[i], carpan);
    }
    return kalan;
  }

  function utf8(metin) {
    const out = [];
    for (const ch of String(metin)) {
      const c = ch.codePointAt(0);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  // Veri + dolgu + hata düzeltme → modüllere dizilecek kod sözcükleri
  function kodSozcukleri(bayt, surum) {
    const [veriAdet, hataAdet, blok] = SURUM[surum];
    const bit = [];
    const yaz = (deger, adet) => { for (let i = adet - 1; i >= 0; i--) bit.push((deger >>> i) & 1); };
    yaz(4, 4); yaz(bayt.length, 8); bayt.forEach((b) => yaz(b, 8));
    yaz(0, Math.min(4, veriAdet * 8 - bit.length));            // sonlandırıcı
    while (bit.length % 8) bit.push(0);
    const veri = [];
    for (let i = 0; i < bit.length; i += 8) veri.push(bit.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    for (let dolgu = 0xEC; veri.length < veriAdet; dolgu ^= 0xEC ^ 0x11) veri.push(dolgu);
    const boy = veriAdet / blok; const bolen = rsBolen(hataAdet);
    const bloklar = []; const hatalar = [];
    for (let b = 0; b < blok; b++) { const d = veri.slice(b * boy, (b + 1) * boy); bloklar.push(d); hatalar.push(rsKalan(d, bolen)); }
    const out = [];
    for (let i = 0; i < boy; i++) bloklar.forEach((d) => out.push(d[i]));
    for (let i = 0; i < hataAdet; i++) hatalar.forEach((h) => out.push(h[i]));
    return out;
  }

  const MASKE = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
  ];

  function ceza(hucre, n) {
    let puan = 0;
    const al = (x, y) => hucre[y * n + x];
    // 1) Aynı renkte 5 ve daha uzun dizi  3) 1:1:3:1:1 bulucu benzeri desen (yanında 4 açık modül)
    const DESEN = [[1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]];
    for (let yatay = 0; yatay < 2; yatay++) {
      for (let a = 0; a < n; a++) {
        let seri = 1;
        for (let b = 0; b < n; b++) {
          const v = yatay ? al(b, a) : al(a, b);
          if (b > 0) {
            const once = yatay ? al(b - 1, a) : al(a, b - 1);
            if (v === once) { seri++; if (seri === 5) puan += 3; else if (seri > 5) puan++; } else seri = 1;
          }
          if (b + 11 <= n) {
            for (const d of DESEN) { let uyar = true; for (let k = 0; k < 11 && uyar; k++) uyar = (yatay ? al(b + k, a) : al(a, b + k)) === d[k]; if (uyar) puan += 40; }
          }
        }
      }
    }
    // 2) 2×2 aynı renk blok
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const v = al(x, y); if (v === al(x + 1, y) && v === al(x, y + 1) && v === al(x + 1, y + 1)) puan += 3; }
    // 4) Koyu oranı %50'den uzaklaştıkça
    let koyu = 0; for (let i = 0; i < hucre.length; i++) koyu += hucre[i];
    puan += Math.floor(Math.abs(koyu * 20 - hucre.length * 10) / hucre.length) * 10;
    return puan;
  }

  function matris(metin, { maske = -1 } = {}) {
    const bayt = utf8(metin);
    if (bayt.length > EN_COK) throw new Error(`Karekod için metin çok uzun (${bayt.length} bayt; en çok ${EN_COK}).`);
    let surum = 1; while (SURUM[surum][0] - 2 < bayt.length) surum++;
    const n = 17 + 4 * surum;
    const taban = new Uint8Array(n * n); const sabit = new Uint8Array(n * n); // sabit: işlev modülü (veri yazılmaz, maskelenmez)
    const koy = (x, y, v) => { if (x >= 0 && x < n && y >= 0 && y < n) { taban[y * n + x] = v ? 1 : 0; sabit[y * n + x] = 1; } };
    // Zamanlama çizgileri
    for (let i = 0; i < n; i++) { koy(6, i, i % 2 === 0); koy(i, 6, i % 2 === 0); }
    // Bulucu desenler (ayırıcı boşlukla birlikte 9×9 alan)
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const u = Math.max(Math.abs(dx), Math.abs(dy)); koy(cx + dx, cy + dy, u !== 2 && u !== 4); }
    }
    // Hizalama deseni: sürüm 2–6'da tek tane, sağ altta
    if (surum >= 2) { const c = n - 7; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) koy(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
    // Biçim bilgisi alanları (şimdilik boş; maskeyle yazılır) ve sabit koyu modül
    const bicimYaz = (hedef, m) => {
      const veri = (1 << 3) | m; // düzey L = 01
      let kalan = veri; for (let i = 0; i < 10; i++) kalan = (kalan << 1) ^ ((kalan >>> 9) * 0x537);
      const b = ((veri << 10) | kalan) ^ 0x5412;
      const bit = (i) => (b >>> i) & 1;
      const yaz = (x, y, v) => { hedef[y * n + x] = v; };
      for (let i = 0; i <= 5; i++) yaz(8, i, bit(i));
      yaz(8, 7, bit(6)); yaz(8, 8, bit(7)); yaz(7, 8, bit(8));
      for (let i = 9; i < 15; i++) yaz(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) yaz(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) yaz(8, n - 15 + i, bit(i));
      yaz(8, n - 8, 1);
    };
    for (let i = 0; i <= 8; i++) { if (i === 6) continue; koy(8, i, 0); koy(i, 8, 0); } // 6. satır ve sütun zamanlama çizgisidir: biçim alanı onları atlar
    for (let i = 0; i < 8; i++) { koy(n - 1 - i, 8, 0); koy(8, n - 1 - i, 0); }

    // Veri: sağdan sola ikişer sütun, yukarı-aşağı zikzak; 6. sütun atlanır
    const kod = kodSozcukleri(bayt, surum);
    let i = 0;
    for (let sag = n - 1; sag >= 1; sag -= 2) {
      if (sag === 6) sag = 5;
      for (let d = 0; d < n; d++) {
        for (let j = 0; j < 2; j++) {
          const x = sag - j; const yukari = ((sag + 1) & 2) === 0; const y = yukari ? n - 1 - d : d;
          if (!sabit[y * n + x] && i < kod.length * 8) { taban[y * n + x] = (kod[i >>> 3] >>> (7 - (i & 7))) & 1; i++; }
        }
      }
    }
    // Maske: verilen ya da en düşük cezalı
    let secilen = null;
    for (let m = 0; m < 8; m++) {
      if (maske >= 0 && m !== maske) continue;
      const h = taban.slice();
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!sabit[y * n + x] && MASKE[m](x, y)) h[y * n + x] ^= 1;
      bicimYaz(h, m);
      const p = ceza(h, n);
      if (!secilen || p < secilen.ceza) secilen = { hucre: h, maske: m, ceza: p };
    }
    return { surum, boyut: n, maske: secilen.maske, hucre: secilen.hucre };
  }

  // SVG için tek "path": her koyu modül 1×1 kare. kenar: çevredeki açık boşluk (standart en az 4 modül)
  function yol(m, kenar = 4) {
    const parca = [];
    for (let y = 0; y < m.boyut; y++) {
      for (let x = 0; x < m.boyut; x++) {
        if (!m.hucre[y * m.boyut + x]) continue;
        let en = 1; while (x + en < m.boyut && m.hucre[y * m.boyut + x + en]) en++;
        parca.push(`M${x + kenar} ${y + kenar}h${en}v1h-${en}z`);
        x += en - 1;
      }
    }
    return { d: parca.join(''), boyut: m.boyut + kenar * 2 };
  }

  return { matris, yol, EN_COK };
}));
