/* ============================================================
 * Copilot PRO — ERP içe aktarma şablonları: Logo Tiger, Orka, Luca (saf mantık)
 * Girdi ortak yevmiye satırıdır (fis_ortak.js); denge kilidinden geçmeyen fiş için dosya üretilmez.
 *  • Luca: Fiş No, Fiş Tarihi, Hesap Kodu, Borç, Alacak zorunludur; bir yüklemede en çok 50 fiş alır, fazlası ayrı dosyaya bölünür
 *  • Orka: serbest tanımlı CSV aktarımı; ayraç ";", kuruş ayracı "."
 *  • Logo Tiger: Excel aktarım aracında (ExcelTrans) sütunlar başlık adıyla eşlenir; fiş türü 4 = mahsup
 * Programların şablonu sürüme ve firmaya göre değişebilir: ilk aktarım tek fişle denenir.
 *  • Başlangıç fiş numarası verilebilir (programdaki son fişten devam); isteğe bağlı hesap eşleme tablosu aktarım dosyasındaki kodu değiştirir
 *    (ör. 770.01 → 770.01.001). Eşleme yalnız kodu çevirir; tutarlar, fiş dengesi ve ekrandaki yevmiye değişmez.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(dugum ? require('./fis_ortak.js') : root.FISORTAK);
  if (dugum) module.exports = api; else root.ERP = api;
}(typeof self !== 'undefined' ? self : this, function (O) {
  'use strict';
  const T = (ad, tur, al) => ({ ad, tur, al });
  const kes = (x, n) => String(x === null || x === undefined ? '' : x).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
  const HEDEF = Object.freeze({
    logo: {
      ad: 'Logo Tiger', ondalik: ',', enCokFis: 0, bicim: 'xlsx', not: 'Excel aktarım aracında sütunları başlık adıyla eşle; Fiş Türü 4 = mahsup.',
      sutun: [T('Fiş Türü', 'tam', () => 4), T('Fiş No', 'metin', (x) => x.fisNo), T('Fiş Tarihi', 'tarih', (x) => x.tarih), T('Belge No', 'metin', (x) => kes(x.belgeNo, 32)), T('Hesap Kodu', 'metin', (x) => x.kod), T('Hesap Açıklaması', 'metin', (x) => kes(x.ad, 100)), T('Satır Açıklaması', 'metin', (x) => kes(x.aciklama, 100)), T('Borç', 'sayi', (x) => x.borc), T('Alacak', 'sayi', (x) => x.alacak), T('Döviz Türü', 'metin', () => 'TL'), T('Kur', 'sayi', () => 1), T('Fiş Açıklaması', 'metin', (x) => kes(x.fisAciklama, 100))]
    },
    orka: {
      ad: 'Orka', ondalik: '.', enCokFis: 0, bicim: 'csv', not: 'Serbest tanımlı fiş/yevmiye CSV aktarımında sütunlar A’dan I’ya bu sıradadır; kuruş ayracı ".", alan ayracı ";".',
      sutun: [T('Yevmiye Tarihi', 'tarih', (x) => x.tarih), T('Fiş Tipi', 'metin', () => 'M'), T('Hesap Plan Kodu', 'metin', (x) => x.kod), T('Hesap Plan Adı', 'metin', (x) => kes(x.ad, 60)), T('Fiş Belge Tarihi', 'tarih', (x) => x.tarih), T('Fiş Belge Numarası', 'metin', (x) => kes(x.belgeNo || x.fisNo, 20)), T('Fiş Açıklaması', 'metin', (x) => kes(x.aciklama || x.fisAciklama, 60)), T('Tutar Borç', 'sayi', (x) => x.borc), T('Tutar Alacak', 'sayi', (x) => x.alacak)]
    },
    luca: {
      ad: 'Luca', ondalik: ',', enCokFis: 50, bicim: 'xlsx', not: 'Fiş İşlemleri → Excel Veri Aktarımı. Hesap kodları Luca’da açılmış olmalı.',
      sutun: [T('Fiş No', 'tam', (x) => Number(x.fisNo)), T('Fiş Tarihi', 'tarih', (x) => x.tarih), T('Fiş Açıklama', 'metin', (x) => kes(x.fisAciklama, 100)), T('Hesap Kodu', 'metin', (x) => x.kod), T('Evrak No', 'metin', (x) => kes(x.belgeNo || x.fisNo, 30)), T('Evrak Tarihi', 'tarih', (x) => x.tarih), T('Detay Açıklama', 'metin', (x) => kes(x.aciklama, 100)), T('Borç', 'sayi', (x) => x.borc), T('Alacak', 'sayi', (x) => x.alacak), T('Miktar', 'sayi', () => null), T('Belge Türü', 'metin', () => 'MF'), T('Para Birimi', 'metin', () => 'TL'), T('Kur', 'sayi', () => 1), T('Döviz Tutar', 'sayi', () => null)]
    }
  });
  const GUN = /^\d{4}-\d{2}-\d{2}$/;
  /* ---------- Hesap eşleme ve fiş numarası ayarı (program başına, bu cihazda) ---------- */
  const KAYNAK_KOD = /^\d{3}(?:[.\-/ ][0-9A-Za-z.\-/ ]{1,20})?$/; const HEDEF_KOD = /^[0-9A-Za-z][0-9A-Za-z.\-/ ]{0,39}$/; const EN_COK_ESLEME = 500; const EN_BUYUK_NO = 9999999;
  const nesne = (x) => (!!x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  // "770.01 = 770.01.001" satırları (ayraç: =, →, ->, ; ya da sekme) → { harita, hata: [satır no] }
  function eslemeCoz(metin) {
    const harita = {}; const hata = [];
    String(metin === null || metin === undefined ? '' : metin).split(/\r?\n/).forEach((s, i) => { const t = s.trim(); if (!t) return; const m = /^(.+?)\s*(?:=>|->|→|=|;|\t)\s*(.+)$/.exec(t); const a = m ? m[1].trim() : ''; const b = m ? m[2].trim() : ''; if (!m || !KAYNAK_KOD.test(a) || !HEDEF_KOD.test(b)) { hata.push(i + 1); return; } harita[a] = b; });
    if (Object.keys(harita).length > EN_COK_ESLEME) throw new Error(`En çok ${EN_COK_ESLEME} eşleme satırı kaydedilir.`); return { harita, hata };
  }
  const eslemeYaz = (h) => Object.entries(nesne(h)).map(([a, b]) => `${a} = ${b}`).join('\n');
  const noGecerli = (n) => Number.isInteger(n) && n >= 1 && n <= EN_BUYUK_NO;
  const ayarTemiz = (x) => ({ sonraki: noGecerli(nesne(x).sonraki) ? x.sonraki : 1, esleme: Object.fromEntries(Object.entries(nesne(nesne(x).esleme)).filter(([a, b]) => KAYNAK_KOD.test(a) && typeof b === 'string' && HEDEF_KOD.test(b)).slice(0, EN_COK_ESLEME)) });
  const fisSayisi = (satirlar) => new Set((Array.isArray(satirlar) ? satirlar : []).map((x) => String(x.fis || '1'))).size;

  // Fiş anahtarları (ör. "1 ABC2026…") programların istediği sıra numarasına çevrilir. Satırda tarih yoksa verilen fiş tarihi kullanılır
  function duzle(satirlar, { tarih = '', ilkNo = 1, ad = '', esleme = null } = {}) {
    O.dogrula(satirlar); const no = new Map(); if (!noGecerli(ilkNo)) throw new Error(`Başlangıç fiş numarası 1 ile ${EN_BUYUK_NO.toLocaleString('tr-TR')} arasında tam sayı olmalı.`);
    const harita = ayarTemiz({ esleme }).esleme; const cevir = (kod) => (Object.hasOwn(harita, kod) ? harita[kod] : kod);
    const l = satirlar.map((x) => {
      const k = String(x.fis || '1'); if (!no.has(k)) { const t = GUN.test(x.tarih || '') ? x.tarih : tarih; if (!GUN.test(t || '')) throw new Error('Fiş tarihi eksik; aktarım için tarih seç.'); no.set(k, { no: ilkNo + no.size, t }); } const f = no.get(k);
      return { fis: k, fisNo: String(f.no).padStart(5, '0'), tarih: f.t, kod: cevir(String(x.kod)), ad: x.ad || O.hesapAdi(x.kod), borc: O.tl(O.kr(x.borc || 0)), alacak: O.tl(O.kr(x.alacak || 0)), belgeNo: x.belgeNo || '', aciklama: x.not || x.aciklama || ad, fisAciklama: ad || x.not || '' };
    });
    O.dogrula(l); return l;
  }
  function bol(l, enCok) { // Luca sınırı: bir fiş hiçbir zaman iki dosyaya bölünmez
    if (!enCok) return [l]; const g = []; const yer = new Map();
    l.forEach((x) => { if (!yer.has(x.fis)) yer.set(x.fis, Math.floor(yer.size / enCok)); const i = yer.get(x.fis); (g[i] = g[i] || []).push(x); }); return g;
  }
  const metinHucre = (s) => { let x = String(s === null || s === undefined ? '' : s); if (/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u.test(x)) x = `'${x}`; return /[;"\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  function csv(h, l) {
    const f = (v, tur) => (v === null || v === undefined || v === '' ? '' : tur === 'tarih' ? O.gunTr(v) : tur === 'sayi' ? Number(v).toFixed(2).replace('.', h.ondalik) : tur === 'tam' ? String(v) : metinHucre(v));
    return `\uFEFF${[h.sutun.map((s) => metinHucre(s.ad)), ...l.map((x) => h.sutun.map((s) => f(s.al(x), s.tur)))].map((r) => r.join(';')).join('\r\n')}`;
  }
  // → [{ ad, belge }] (xlsx-write) ya da [{ ad, csv }] (studio-save)
  function dosyalar(hedef, satirlar, o = {}) {
    const h = HEDEF[hedef]; if (!h) throw new Error('Program seçilmedi.'); const bicim = o.bicim || h.bicim; const ad = o.ad || 'Yevmiye'; const p = bol(duzle(satirlar, o), h.enCokFis);
    return p.map((l, i) => {
      O.dogrula(l); const sira = p.length > 1 ? ` ${i + 1}-${p.length}` : ''; const dosya = `${`${h.ad} ${ad}`.slice(0, 60 - sira.length).trim()}${sira}`; // uzun adda "1-3" eki kesilmez: parçalar aynı adı almaz, yükleme sırası belli kalır
      return bicim === 'csv' ? { ad: dosya, csv: csv(h, l) } : { ad: dosya, belge: { ad: dosya, sayfalar: [{ ad: 'Fiş Aktarım', sutunlar: h.sutun.map(({ ad: a, tur }) => ({ ad: a, tur })), satirlar: l.map((x) => h.sutun.map((s) => { const v = s.al(x); return s.tur === 'sayi' && ['Borç', 'Alacak', 'Tutar Borç', 'Tutar Alacak'].includes(s.ad) ? v || 0 : v; })) }] } };
    });
  }
  return { HEDEF, duzle, bol, dosyalar, eslemeCoz, eslemeYaz, ayarTemiz, fisSayisi, EN_BUYUK_NO };
}));
