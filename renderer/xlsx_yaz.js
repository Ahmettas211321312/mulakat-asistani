/* ============================================================
 * Copilot PRO — .xlsx üretimi ve okuması (exceljs). Masaüstünde ana süreç, PWA'da tarayıcı paketi aynı işlevi kullanır.
 * belge: { ad, sayfalar:[{ ad, sutunlar:[{ad,tur}], satirlar:[[hücre]], toplam?:[sütunNo], yevmiye?:true }], gorseller?:[base64 PNG] }
 * hücre: değer | { v, f, t } — f varsa Excel formülü yazılır, v önbellek sonucudur (Excel açılışta yeniden hesaplar).
 * Grafik için OOXML grafik XML'i YAZILMAZ; Matplotlib PNG'si ayrı sayfaya resim olarak gömülür.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XLSXYAZ = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BICIM = { tl: '#,##0.00 "TL"', sayi: '#,##0.00', tam: '#,##0', yuzde: '0.00%', yuzde4: '0.0000%', katsayi: '0.000000', tarih: 'dd.mm.yyyy', metin: '@' };
  // birlesim: bir sayfada exceljs'e bırakılan en çok birleştirme (fazlası sadeSayfa'da çözülür)
  const MAX = { sayfa: 48, acik: 400 * 1024 * 1024, satir: 60000, sutun: 40, birlesim: 1000, gorsel: 6, dosya: 15 * 1024 * 1024 };
  // Modelden gelen formül de buradan geçer: yalnız hesaplama işlevleri; dış bağlantı, DDE, makro, WEBSERVICE/HYPERLINK yok
  const IZINLI = new Set('SUM AVERAGE IF SUMIFS SUMIF COUNTIFS COUNTIF COUNT COUNTA XLOOKUP VLOOKUP INDEX MATCH IRR NPV XIRR XNPV PMT IPMT PPMT PV FV RATE NPER SLN DB DDB SYD ROUND ROUNDUP ROUNDDOWN ABS MAX MIN AND OR NOT IFERROR SUMPRODUCT EDATE EOMONTH DATEDIF DATE YEAR MONTH DAY DAYS TEXT POWER SQRT MEDIAN STDEV INT MOD LARGE SMALL RANK SUBTOTAL'.split(' '));
  function formulTemiz(f) {
    if (typeof f !== 'string') return '';
    const s = f.trim().replace(/^=/, '');
    if (!s || s.length > 4000 || /[[\]|{}\\\n\r]|https?:|file:/i.test(s.replace(/"[^"]*"/g, '""'))) return '';
    const cip = s.replace(/"[^"]*"/g, '""').replace(/'[^']*'!/g, '');
    const adlar = cip.match(/[A-Za-z_][\w.]*(?=\s*\()/g) || [];
    if (!adlar.every((a) => IZINLI.has(a.toUpperCase().replace(/^_XLFN\./, '')))) return '';
    return s.replace(/(^|[^.\w])(XLOOKUP|DAYS)(?=\s*\()/gi, (h, a, b) => `${a}_xlfn.${b.toUpperCase()}`); // dosyada bu adla saklanır; öneksiz yazılırsa Excel #AD? gösterir
  }
  const harf = (n) => { let s = ''; for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + (k - 1) % 26) + s; return s; };
  // Excel "History" adını kendine ayırır (ExcelJS böyle sayfada hata fırlatır, dosya hiç çıkmazdı); kesilen adın sonunda boşluk kalmaz
  const sayfaAdi = (ad, var_) => { let t = String(ad || 'Sayfa').replace(/[\\/?*[\]:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28).trim() || 'Sayfa'; if (t.toLowerCase() === 'history') t = `${t} 1`; let s = t; for (let i = 2; var_.has(s.toLowerCase()); i++) s = `${t.slice(0, 25)} ${i}`; var_.add(s.toLowerCase()); return s; };
  const dosyaAdi = (ad) => (String(ad || 'Tablo').normalize('NFC').replace(/[^\p{L}\p{N} _.-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60) || 'Tablo');

  function kontrol(b) {
    if (!b || typeof b !== 'object' || !Array.isArray(b.sayfalar) || !b.sayfalar.length || b.sayfalar.length > MAX.sayfa) throw new Error('Excel içeriği geçersiz.');
    b.sayfalar.forEach((s) => { if (!s || !Array.isArray(s.sutunlar) || !s.sutunlar.length || s.sutunlar.length > MAX.sutun || !Array.isArray(s.satirlar) || s.satirlar.length > MAX.satir) throw new Error('Excel tablosu boş ya da çok büyük.'); });
  }

  function hucreYaz(h, x, tur) {
    const o = x !== null && typeof x === 'object' && !(x instanceof Date) ? x : { v: x };
    const t = o.t || tur || 'metin'; let v = o.v;
    if (typeof v === 'number' && !Number.isFinite(v)) v = null;
    if (t === 'tarih' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { const d = new Date(`${v}T00:00:00Z`); if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v) v = d; } // takvimde olmayan gün (30 Şubat) sessizce 2 Mart'a kaymaz: metin olarak kalır, göze çarpar
    const f = formulTemiz(o.f);
    if (f) h.value = { formula: f, result: v === undefined ? undefined : v };
    else if (v === null || v === undefined || v === '') h.value = null;
    else h.value = typeof v === 'number' || v instanceof Date || typeof v === 'boolean' ? v : String(v).slice(0, 32000); // metin: "=" ile başlasa da formül olmaz
    if (typeof v === 'number') h.numFmt = BICIM[t === 'metin' || t === 'tarih' ? 'sayi' : t] || BICIM.sayi;
    else if (v instanceof Date) h.numFmt = BICIM.tarih;
    return typeof v === 'number' ? v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).length + (t === 'tl' ? 3 : 0) : v instanceof Date ? 10 : String(v === null || v === undefined ? '' : v).length;
  }

  function kitap(ExcelJS, belge) {
    kontrol(belge);
    const wb = new ExcelJS.Workbook(); wb.creator = 'Copilot PRO'; wb.created = new Date(); wb.calcProperties.fullCalcOnLoad = true;
    const adlar = new Set();
    belge.sayfalar.forEach((s) => {
      const ws = wb.addWorksheet(sayfaAdi(s.ad, adlar), { views: [{ state: 'frozen', ySplit: 1 }] });
      const en = s.sutunlar.map((k) => String(k.ad || '').length + 2);
      const bas = ws.getRow(1); s.sutunlar.forEach((k, i) => { bas.getCell(i + 1).value = String(k.ad || ''); });
      s.satirlar.forEach((r, i) => { const row = ws.getRow(i + 2); s.sutunlar.forEach((k, j) => { en[j] = Math.max(en[j], hucreYaz(row.getCell(j + 1), (r || [])[j], k.tur) + 2); }); });
      const son = s.satirlar.length + 1;
      const toplam = (s.toplam || []).filter((j) => Number.isInteger(j) && j >= 0 && j < s.sutunlar.length);
      if (toplam.length && s.satirlar.length) {
        const row = ws.getRow(son + 1); if (!toplam.includes(0)) row.getCell(1).value = 'Toplam';
        toplam.forEach((j) => { const L = harf(j + 1); const v = s.satirlar.reduce((t, r) => { const x = r[j]; const n = x !== null && typeof x === 'object' ? x.v : x; return t + (typeof n === 'number' ? n : 0); }, 0); en[j] = Math.max(en[j], hucreYaz(row.getCell(j + 1), { v: Math.round(v * 100) / 100, f: `ROUND(SUM(${L}2:${L}${son}),2)`, t: s.sutunlar[j].tur }, 'tl') + 2); });
        row.eachCell((h) => { h.font = { bold: true }; h.border = { top: { style: 'thin' } }; });
        if (s.yevmiye) { // Borç = Alacak kontrolü
          const [b, a] = toplam; const B = harf(b + 1); const A = harf(a + 1); const k = son + 1; const deg = (j) => ws.getRow(k).getCell(j + 1).result || 0; const fark = Math.round((deg(b) - deg(a)) * 100) / 100;
          const fr = ws.getRow(k + 1); fr.getCell(1).value = 'Borç − Alacak farkı'; hucreYaz(fr.getCell(b + 1), { v: fark, f: `ROUND(${B}${k}-${A}${k},2)`, t: 'tl' });
          hucreYaz(fr.getCell(a + 1), { v: fark ? 'FARK VAR' : 'DENK', f: `IF(${B}${k + 1}=0,"DENK","FARK VAR")` }); fr.font = { bold: true };
          ws.addConditionalFormatting({ ref: `${A}${k + 1}`, rules: [{ type: 'expression', priority: 1, formulae: [`$${B}$${k + 1}=0`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFC6EFCE' } } } }, { type: 'expression', priority: 2, formulae: [`$${B}$${k + 1}<>0`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFC7CE' } } } }] });
        }
      }
      bas.eachCell((h) => { h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }; h.alignment = { vertical: 'middle', wrapText: true }; });
      if (s.satirlar.length > 1 && !toplam.length) ws.autoFilter = { from: 'A1', to: `${harf(s.sutunlar.length)}${son}` };
      en.forEach((w, i) => { ws.getColumn(i + 1).width = Math.min(60, Math.max(10, w)); });
    });
    (Array.isArray(belge.gorseller) ? belge.gorseller : []).slice(0, MAX.gorsel).forEach((g) => {
      const b64 = String(g || '').replace(/^data:image\/png;base64,/, '');
      if (!/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(b64)) return; // yalnız PNG
      const oku = (o) => { const x = atob(b64.slice(0, 48)); return ((x.charCodeAt(o) << 24) | (x.charCodeAt(o + 1) << 16) | (x.charCodeAt(o + 2) << 8) | x.charCodeAt(o + 3)) >>> 0; };
      const w = oku(16) || 640; const h = oku(20) || 400; const k = Math.min(1, 900 / w);
      const ws = wb.addWorksheet(sayfaAdi('Grafik', adlar)); ws.addImage(wb.addImage({ base64: `data:image/png;base64,${b64}`, extension: 'png' }), { tl: { col: 0, row: 0 }, ext: { width: Math.round(w * k), height: Math.round(h * k) } });
    });
    return wb;
  }
  async function yaz(ExcelJS, belge) { return kitap(ExcelJS, belge).xlsx.writeBuffer(); }

  // Açılınca belleği tüketecek arşiv (zip bombası) açılmadan reddedilir: merkez dizindeki açık boyutlar toplanır
  function acikBoyut(u) {
    const d = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (d.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Excel dosyası açılamadı: eksik ya da bozuk; yeniden dışa aktar.');
    let p = d.getUint32(e + 16, true); let t = 0;
    for (let i = d.getUint16(e + 10, true); i > 0 && p + 46 <= u.length && d.getUint32(p, true) === 0x02014b50; i--) { t += d.getUint32(p + 24, true); p += 46 + d.getUint16(p + 28, true) + d.getUint16(p + 30, true) + d.getUint16(p + 32, true); }
    return t;
  }

  /*
   * exceljs dosyanın aslını değil, bellekte kurulan sade bir kopyasını okur: yalnız hücre verisi, biçim ve birleştirmeler kalır. Asıl dosyaya dokunulmaz.
   *  - openpyxl/ERP çıktısındaki çözülemeyen çizim, grafik, yorum ve tablo bağları okumayı engellemez
   *  - küçük dosyada dev alan tanımlayan parçalar (tam sütun doğrulama, sütun genişliği, ad tanımı) kopyaya hiç girmez; açılan bayt ve birleştirme alanı sınırlıdır
   */
  const KALIR = /^(\[Content_Types\]\.xml|_rels\/\.rels|xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/styles\.xml|xl\/sharedStrings\.xml|xl\/theme\/[^/]+\.xml|xl\/worksheets\/[^/]+\.xml)$/i;
  // İlk <ad …>…</ad> bölümü; yoksa ya da kendini kapatıyorsa boş
  const bolum = (x, ad) => { const a = x.search(new RegExp(`<${ad}[\\s>]`)); const b = a < 0 ? -1 : x.indexOf(`</${ad}`, a); return b < 0 ? '' : `${x.slice(a, b)}</${ad}>`; };
  const adTanimsiz = (x) => { const a = x.search(/<definedNames[\s>]/); const b = x.lastIndexOf('</definedNames'); return a >= 0 && b > a ? x.slice(0, a) + x.slice(x.indexOf('>', b) + 1) : x; };
  const sutunNo = (h) => [...h].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  // Birleştirilmiş alanlar [üst, sol, alt, sağ]; okunan pencereye (satır × sütun sınırı) kırpılır
  function birlesimler(x) {
    return [...bolum(x, 'mergeCells').matchAll(/<mergeCell\s([^<>]*)>/g)].map((t) => /\bref\s*=\s*["']([A-Z]{1,3})(\d{1,7}):([A-Z]{1,3})(\d{1,7})["']/.exec(t[1])).filter(Boolean)
      .map(([, a, b, c, d]) => [Math.min(b, d), Math.min(sutunNo(a), sutunNo(c)), Math.min(MAX.satir, Math.max(b, d)), Math.min(MAX.sutun, Math.max(sutunNo(a), sutunNo(c)))]).filter(([u, s, a, g]) => u > 0 && a >= u && g >= s);
  }
  // Birleştirmenin sol üst dışındaki (örtülü) hücrelerini atar
  function ortuluAt(veri, l) {
    const satir = new Map(); l.forEach(([u, s, a, g]) => { for (let i = u; i <= a; i++) { if (!satir.has(i)) satir.set(i, []); satir.get(i).push([s, g, i === u]); } });
    const son = veri.lastIndexOf('</c>') + 4; // bu yere kadar her hücrenin kapanışı vardır: desen boşuna ileri taramaz
    return veri.slice(0, son).replace(/<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (h) => { const m = /\sr=["']([A-Z]{1,3})(\d{1,7})["']/.exec(h); const k = m && sutunNo(m[1]); return m && (satir.get(Number(m[2])) || []).some(([s, g, ilk]) => k >= s && k <= g && !(ilk && k === s)) ? '' : h; }) + veri.slice(son);
  }
  /* Sonucu dosyaya kaydedilmemiş formül (openpyxl, bazı ERP ve rapor araçları) boş hücre gibi okunup mizanda 0 olmasın: hücreye bu açık işaret yazılır.
   * <v>0</v> gerçek sonuçtur; t="str" ve boş <v> ise "" döndüren formüldür. Desen ortuluAt ile aynıdır: tek geçiş, her hücre bir kez okunur. */
  const SONUC_YOK = '#FORMÜL SONUCU YOK';
  function sonucsuzIsaretle(veri) {
    if (!/<f[\s>]/.test(veri)) return veri; const son = veri.lastIndexOf('</c>') + 4;
    return veri.slice(0, son).replace(/<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (h) => {
      if (!/<f(?:\s[^<>]*)?>[^<]/.test(h) && !/<f\s[^<>]*\bt=["'](?:shared|array|dataTable)["']/.test(h)) return h;
      const v = /<v(?:\s[^<>]*)?>([^<]*)<\/v>/.exec(h); const bas = h.slice(0, h.indexOf('>')); if ((v && v[1].trim()) || /\st=["']str["']/.test(bas)) return h;
      const r = /\sr=["']([A-Z]{1,3}\d{1,7})["']/.exec(bas); return `<c${r ? ` r="${r[1]}"` : ''} t="str"><v>${SONUC_YOK}</v></c>`;
    }) + veri.slice(son);
  }
  // Çalışma sayfası → yalnız hücreler ve birleştirmeler. exceljs birleştirmedeki her hücre için nesne kurar ve her birleştirmeyi öncekilerin hepsiyle
  // karşılaştırır (40.000 birleştirme ≈ 2 dk); çok ya da büyük birleştirmede örtülü hücreler burada atılır, birleştirme hiç verilmez
  function sadeSayfa(x, butce) {
    const l = birlesimler(x); let veri = bolum(x, 'sheetData'); const alan = l.reduce((t, [u, s, a, g]) => t + (a - u + 1) * (g - s + 1), 0); butce.alan += alan;
    if (butce.alan > MAX.satir * MAX.sutun) throw Object.assign(new Error('Excel dosyasında birleştirilmiş hücre alanı çok büyük; birleştirmeleri kaldırıp yeniden kaydet.'), { acik: true });
    const cok = l.length > MAX.birlesim || alan > MAX.satir; if (cok) veri = ortuluAt(veri, l); veri = sonucsuzIsaretle(veri);
    return `<worksheet>${veri || '<sheetData/>'}${l.length && !cok ? `<mergeCells>${l.map(([u, s, a, g]) => `<mergeCell ref="${harf(s)}${u}:${harf(g)}${a}"/>`).join('')}</mergeCells>` : ''}</worksheet>`;
  }
  async function ac(ham, yontem, kalan) { // boyut başlıktaki beyana değil, gerçekten açılan bayta göre sınırlanır
    if (yontem === 0) { if (ham.length > kalan) throw new Error('boyut'); return ham; } if (yontem !== 8) throw new Error('sıkıştırma');
    const r = new Blob([ham]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); const l = []; let n = 0;
    for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > kalan) { r.cancel().catch(() => {}); throw new Error('boyut'); } l.push(value); }
    const o = new Uint8Array(n); let p = 0; l.forEach((x) => { o.set(x, p); p += x.length; }); return o;
  }
  async function sadeKopya(u) {
    const d = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = u.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    const oku_ = new TextDecoder(); const yaz_ = new TextEncoder(); const giris = []; let p = d.getUint32(e + 16, true); let kalan = MAX.acik; const butce = { alan: 0 }; let hesapsiz = false;
    for (let i = d.getUint16(e + 10, true); i > 0; i--) {
      if (d.getUint32(p, true) !== 0x02014b50) throw new Error('dizin'); const nl = d.getUint16(p + 28, true); const ad = oku_.decode(u.subarray(p + 46, p + 46 + nl)).replace(/^\//, ''); const yer = d.getUint32(p + 42, true);
      if (KALIR.test(ad)) {
        const bas = yer + 30 + d.getUint16(yer + 26, true) + d.getUint16(yer + 28, true); let v = await ac(u.subarray(bas, bas + d.getUint32(p + 20, true)), d.getUint16(p + 10, true), kalan); kalan -= v.length;
        if (/^xl\/worksheets\//i.test(ad)) v = yaz_.encode(sadeSayfa(oku_.decode(v), butce)); else if (/^xl\/workbook\.xml$/i.test(ad)) { const t = oku_.decode(v); hesapsiz = !/<calcPr[\s/>]/.test(t) || /<calcPr\s[^<>]*\bfullCalcOnLoad\s*=\s*["'](?:1|true)["']/.test(t); v = yaz_.encode(adTanimsiz(t)); }
        giris.push({ ad: yaz_.encode(ad), v });
      }
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    const boy = giris.reduce((t, x) => t + 76 + 2 * x.ad.length + x.v.length, 22); if (boy > MAX.acik) throw new Error('boyut');
    const o = new Uint8Array(boy); const w = new DataView(o.buffer); let k = 0;
    const ortak = (q, x) => { w.setUint16(q, 20, true); w.setUint16(q + 2, 0x0800, true); w.setUint16(q + 8, 0x21, true); w.setUint32(q + 14, x.v.length, true); w.setUint32(q + 18, x.v.length, true); w.setUint16(q + 22, x.ad.length, true); }; // sıkıştırmasız (stored); CRC yazılmaz, okuyan (JSZip) bakmaz
    giris.forEach((x) => { x.yer = k; w.setUint32(k, 0x04034b50, true); ortak(k + 4, x); o.set(x.ad, k + 30); o.set(x.v, k + 30 + x.ad.length); k += 30 + x.ad.length + x.v.length; }); const dizin = k;
    giris.forEach((x) => { w.setUint32(k, 0x02014b50, true); w.setUint16(k + 4, 20, true); ortak(k + 6, x); w.setUint32(k + 42, x.yer, true); o.set(x.ad, k + 46); k += 46 + x.ad.length; });
    w.setUint32(k, 0x06054b50, true); w.setUint16(k + 8, giris.length, true); w.setUint16(k + 10, giris.length, true); w.setUint32(k + 12, k - dizin, true); w.setUint32(k + 16, dizin, true); return { dosya: o, hesapsiz };
  }

  // .xlsx → [{ ad, satirlar, sonucsuz?, kesik? }]. Formül çalıştırılmaz, dosyadaki sonucu okunur; sonucu olmayan formül SONUC_YOK, hatalı hücre
  // "#REF!" gibi kendi metniyle gelir. sonucsuz: böyle hücrelerin sayısı
  async function oku(ExcelJS, veri) {
    const u = veri instanceof Uint8Array ? veri : new Uint8Array(veri);
    if (u.length > MAX.dosya) throw new Error('Dosya 15 MB sınırını aşıyor.');
    if (!(u[0] === 0x50 && u[1] === 0x4b)) throw new Error('Bu dosya .xlsx değil. Eski .xls ise Excel\'de .xlsx ya da .csv olarak kaydet.');
    if (acikBoyut(u) > MAX.acik) throw new Error('Excel dosyası açılınca çok büyüyor; yalnız mizan sayfasını yeni dosyaya kaydet.');
    const wb = new ExcelJS.Workbook();
    let hesapsiz = false; // dosya "açılışta hesapla" diyor ya da hiç hesaplanmamış
    try { const s = await sadeKopya(u); hesapsiz = s.hesapsiz; await wb.xlsx.load(s.dosya.buffer); } catch (e) { throw e && e.acik ? e : new Error('Excel dosyası açılamadı (bozuk ya da parolalı olabilir).'); }
    const duz = (v) => { if (v === null || v === undefined) return null; if (typeof v !== 'object' || v instanceof Date) return v; if ('result' in v || 'formula' in v || 'sharedFormula' in v) return duz(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); if (v.text !== undefined) return duz(v.text); return v.error ? String(v.error) : null; };
    const FORMUL = 6; // ExcelJS.ValueType.Formula; h.value 0 sonucunu atar, h.result atmaz
    return wb.worksheets.filter((w) => w.rowCount).map((w) => {
      // Yalnız okunacak satırlar gezilir: tek hücresi son satırda (ya da geçersiz bir satır numarasında) olan sayfa boş satır üretmesin
      const satirlar = []; const son = Math.min(MAX.satir, w.rowCount); let n = 0; for (let i = 1; i <= son; i++) { const r = w.findRow(i); if (r && r.hasValues) n = Math.max(n, r.cellCount); } n = Math.min(MAX.sutun, n);
      // XlsxWriter ve POI hesaplamadıkları her formüle 0 yazar: hiç hesaplanmamış dosyada sayfanın bütün formülleri 0 ise bunlar da sonuç değildir
      let formul = 0; let dolu = 0; let sonucsuz = 0; if (hesapsiz) for (let i = 1; i <= son; i++) { const r = w.findRow(i); for (let k = 1; r && k <= n; k++) { const h = r.findCell(k); if (h && h.type === FORMUL) { formul++; if (h.result !== 0) dolu++; } } } const sifir = formul > 0 && !dolu;
      const oku_ = (h) => { const x = h.type === FORMUL ? (sifir ? SONUC_YOK : duz(h.result)) : duz(h.value); if (typeof x === 'string' && x[0] === '#' && (x === SONUC_YOK || (h.type === FORMUL ? h.result : h.value).error)) sonucsuz++; return x === undefined ? null : x; };
      for (let i = 1; i <= son; i++) { const r = w.findRow(i); const d = []; for (let k = 1; k <= n; k++) { const h = r && r.findCell(k); d.push(!h || (h.isMerged && h.master !== h) ? null : oku_(h)); } satirlar.push(d); }
      return { ad: w.name, satirlar, ...(sonucsuz ? { sonucsuz } : {}), ...(w.rowCount > MAX.satir ? { kesik: w.rowCount } : {}) };
    });
  }

  // XLOOKUP'ı tanımayan eski Excel'de (2019 ve öncesi) IFERROR → INDEX/MATCH devreye girer
  // Yevmiye satırları → "Yevmiye" + SUMIFS/XLOOKUP'lı "Hesap Özeti"
  function yevmiyeSayfalari(satirlar, ad = 'Yevmiye') {
    const T = (a, t = 'tl') => ({ ad: a, tur: t }); const son = satirlar.length + 1;
    const kod = [...new Set(satirlar.map((x) => String(x.kod)))]; const q = `'${ad}'!`; const r2 = (n) => Math.round(n * 100) / 100;
    return [
      { ad, yevmiye: true, toplam: [3, 4], sutunlar: [T('Fiş', 'metin'), T('Hesap Kodu', 'metin'), T('Hesap Adı', 'metin'), T('Borç'), T('Alacak'), T('Mevzuat Notu', 'metin')], satirlar: satirlar.map((x) => [String(x.fis || '1'), String(x.kod), x.ad, x.borc || null, x.alacak || null, x.not || '']) },
      { ad: 'Hesap Özeti', toplam: [2, 3], sutunlar: [T('Hesap Kodu', 'metin'), T('Hesap Adı', 'metin'), T('Borç'), T('Alacak'), T('Bakiye')], satirlar: kod.map((k, i) => { const s = i + 2; const d = satirlar.filter((x) => String(x.kod) === k); const b = r2(d.reduce((t, x) => t + (x.borc || 0), 0)); const a = r2(d.reduce((t, x) => t + (x.alacak || 0), 0)); return [k, { v: d[0].ad, f: `IFERROR(XLOOKUP(A${s},${q}$B$2:$B$${son},${q}$C$2:$C$${son}),INDEX(${q}$C$2:$C$${son},MATCH(A${s},${q}$B$2:$B$${son},0)))` }, { v: b, f: `SUMIFS(${q}$D$2:$D$${son},${q}$B$2:$B$${son},A${s})` }, { v: a, f: `SUMIFS(${q}$E$2:$E$${son},${q}$B$2:$B$${son},A${s})` }, { v: r2(b - a), f: `C${s}-D${s}` }]; }) }
    ];
  }

  return { yaz, oku, kitap, formulTemiz, dosyaAdi, yevmiyeSayfalari, BICIM, MAX, SONUC_YOK };
}));
