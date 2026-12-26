/* ============================================================
 * Copilot PRO — Excel/CSV denetimi (mizan, muavin/yevmiye, banka ekstresi) — Ekran & Finans Stüdyosu
 * Tamamen yerel: dosya hiçbir yere gönderilmez. Hiçbir satır SİLİNMEZ; şüpheliler "Kontrol" sütununda işaretlenir.
 * ============================================================ */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./finans.js') : root.FINANS);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DENETIM = api;
}(typeof self !== 'undefined' ? self : this, function (F) {
  'use strict';
  const { sayi, hataHucre, r2, tarih, iso } = F;
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s === null || s === undefined ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]).replace(/[^a-z0-9%]+/g, ' ').trim();
  const bos = (v) => v === null || v === undefined || String(v).trim() === '';

  /* ---------- CSV ---------- */
  function metinCoz(bytes) {
    // Excel "Unicode Metin" / SAP çıktısı: UTF-16 (BOM'lu ya da BOM'suz)
    const u = bytes; const n = Math.min(400, u.length); let cift = 0; let tek = 0; for (let i = 0; i < n; i++) if (!u[i]) { if (i % 2) tek++; else cift++; }
    if ((u[0] === 0xFF && u[1] === 0xFE) || (n > 8 && tek > n / 4 && !cift)) return new TextDecoder('utf-16le').decode(u).replace(/^\uFEFF/, '');
    if ((u[0] === 0xFE && u[1] === 0xFF) || (n > 8 && cift > n / 4 && !tek)) { const t = new Uint8Array(u.length - (u.length % 2)); for (let i = 0; i < t.length; i += 2) { t[i] = u[i + 1]; t[i + 1] = u[i]; } return new TextDecoder('utf-16le').decode(t).replace(/^\uFEFF/, ''); }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); } catch { return new TextDecoder('windows-1254').decode(bytes); }
  }
  function csvOku(metin, tirnak = true) {
    const t = String(metin || '').replace(/^\uFEFF/, '').replace(/^sep=(.)\r?\n/i, '');
    const ilk = t.split(/\r?\n/).filter((x) => x.trim()).slice(0, 10);
    const ay = [';', '\t', ',', '|'].map((d) => [d, ilk.reduce((n, x) => n + x.split(d).length - 1, 0)]).sort((a, b) => b[1] - a[1])[0];
    const d = ay[1] ? (t.includes(';') && ilk.every((x) => x.includes(';')) ? ';' : ay[0]) : ';';
    const out = []; let row = []; let h = ''; let q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { h += '"'; i++; } else q = false; } else h += c; } else if (tirnak && c === '"' && !h) q = true;
      else if (c === d) { row.push(h); h = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(h); h = ''; out.push(row); row = []; } else h += c;
    }
    if (q) return csvOku(metin, false); // kapanmayan tırnak dosyanın kalanını tek hücreye yutmasın
    if (h || row.length) { row.push(h); out.push(row); }
    return out.filter((r) => r.some((x) => x.trim()));
  }
  // Excel CSV'yi açınca formül çalıştırmasın diye (baştaki boşluk ve görünmeyen karakterler sayılmadan) =,+,-,@ ile başlayan METİN hücrelerine ' eklenir
  function csvYaz(sutunlar, satirlar) {
    const f = (v) => {
      const x = v && typeof v === 'object' ? v.v : v;
      if (typeof x === 'number') return String(r2(x * 1e4) / 1e4).replace('.', ',');
      let s = bos(x) ? '' : String(x);
      if (/^(?:\t|[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠])/u.test(s)) s = `'${s}`;
      return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return '\uFEFF' + [sutunlar.map((x) => f(x.ad || x)), ...satirlar.map((r) => r.map(f))].map((r) => r.join(';')).join('\r\n');
  }

  /* ---------- Sütun tanıma ---------- */
  const KURAL = [
    ['borcBakiye', /borc.*(bakiye|kalan)|bakiye.*borc|^b bakiye/], ['alacakBakiye', /alacak.*(bakiye|kalan)|bakiye.*alacak|^a bakiye/],
    ['kod', /^(hesap )?(kod|kodu|no|numarasi)$|hesap (kod|no)|^account( code| no)?$/], ['ad', /hesap (ad|isim)|^(ad|adi|hesap|unvan|cari adi)$/],
    ['fis', /(fis|yevmiye|madde|belge|evrak|fatura|dekont|islem|referans).*(no|numara)|^(fis|fisno|ref)$/], ['tarih', /tarih|^date|valor/],
    ['borc', /^borc|^debit|borc (tutar|toplam)|toplam borc/], ['alacak', /^alacak|^credit|alacak (tutar|toplam)|toplam alacak/],
    ['bakiye', /bakiye|^balance|kalan/], ['tutar', /tutar|^amount|meblag/], ['aciklama', /aciklama|description|izahat/]
  ];
  function basliklar(satirlar) {
    let iyi = null;
    satirlar.slice(0, 25).forEach((r, i) => {
      const m = {};
      r.forEach((h, k) => { const n = hataHucre(h) ? '' : fold(h); if (!n || n.length > 40) return; const kr = KURAL.find(([ad, re]) => m[ad] === undefined && re.test(n)); if (kr) m[kr[0]] = k; });
      const p = Object.keys(m).length;
      if (p >= 2 && (!iyi || p > iyi.p)) iyi = { i, m, p };
    });
    return iyi;
  }

  /* ---------- Ters bakiye: TDHP düzenleyici hesapları dahil ---------- */
  const ALACAK_AKTIF = new Set(['103', '119', '122', '124', '129', '137', '139', '158', '199', '222', '224', '229', '237', '239', '241', '243', '244', '246', '247', '249', '257', '268', '278', '298', '299']);
  const BORC_PASIF = new Set(['302', '308', '322', '337', '371', '402', '408', '422', '437', '501', '503', '580', '591']);
  const IKI_YONLU = new Set(['131', '178', '197', '397', '498', '690', '691', '692', '697', '698']);
  function beklenenYon(kod) {
    const k = /^\d{0,3}/.exec(String(kod))[0];
    if (k.length < 3 || IKI_YONLU.has(k)) return '';
    const g = k[0];
    if (g === '1' || g === '2') return ALACAK_AKTIF.has(k) ? 'A' : 'B';
    if (g === '3' || g === '4' || g === '5') return BORC_PASIF.has(k) ? 'B' : 'A';
    if (g === '6') return /^(60|64|67)/.test(k) ? 'A' : 'B';
    if (g === '7' && !/^79/.test(k)) return /^7[0-8]1$/.test(k) ? 'A' : /^7[0-8]0$/.test(k) ? 'B' : '';
    return '';
  }

  const EN_COK_SATIR = 50000;
  // Alt hesabı da listede olan üst hesaplar (100 → 100.01; 1 ve 10 → 100). Her kod yalnız kendi öneklerine bakar; kod çifti taranmaz.
  function ustHesaplar(kodlar) {
    const hep = new Set(kodlar); const ust = new Set();
    hep.forEach((k) => { for (let i = 1; i < k.length && i <= 64; i++) if (/[\s.\-/]/.test(k[i]) || (i <= 2 && /^\d+$/.test(k.slice(0, i)))) { const o = k.slice(0, i); if (hep.has(o)) ust.add(o); } });
    return ust;
  }

  function denetle(ham, dosya = '') {
    const satirlar = []; const sira = []; // sira: satırın dosyadaki yeri
    (ham || []).forEach((r, i) => { if (Array.isArray(r) && r.some((x) => !bos(x))) { satirlar.push(r); sira.push(i + 1); } });
    const b = basliklar(satirlar);
    if (!b) throw new Error('Başlık satırı bulunamadı. İlk satırlarda "Hesap Kodu, Borç, Alacak" ya da "Tarih, Tutar" gibi başlıklar olmalı.');
    const m = b.m; const v = (r, k) => (m[k] === undefined ? null : r[m[k]]);
    const ba = m.borc !== undefined && m.alacak !== undefined;
    if (!ba && m.tutar === undefined) throw new Error('Borç/Alacak ya da Tutar sütunu bulunamadı.');
    const tur = ba && m.kod !== undefined && m.tarih === undefined && m.fis === undefined ? 'mizan' : m.bakiye !== undefined && m.kod === undefined ? 'ekstre' : 'muavin';
    if (satirlar.length - b.i - 1 > EN_COK_SATIR) throw new Error('En çok 50.000 satır denetlenir; dosyayı böl.');
    const bulgu = []; const ekle = (sat, onem, tip, mesaj) => bulgu.push({ satir: sat, onem, tip, mesaj });
    const kay = []; let toplamSatiri = 0; let sonucsuz = 0; // değeri olmayan hücre 0 sayılmaz: bulgu olur, tabloda EKSİK yazar, denge hesaplanmaz
    satirlar.slice(b.i + 1).forEach((r, i) => {
      const no = sira[b.i + 1 + i];
      if (r.some((x) => /^(genel |ara |yekun )?(toplam|yekun)/.test(fold(x)) && fold(x).length < 25) && !/\d/.test(String(v(r, 'kod') === null ? '' : v(r, 'kod')))) { toplamSatiri++; return; }
      const yok = new Set(); const say = (k) => { const x = v(r, k); if (bos(x)) return 0; if (hataHucre(x)) { yok.add(k); if (sonucsuz++ < 200) ekle(no, 'hata', 'Formül sonucu yok', `${{ borc: 'Borç', alacak: 'Alacak', tutar: 'Tutar', bakiye: 'Bakiye', borcBakiye: 'Borç bakiye', alacakBakiye: 'Alacak bakiye' }[k]}: ${x.trim()}`); return 0; } const n = sayi(x); if (Number.isNaN(n)) { ekle(no, 'hata', 'Sayı okunamadı', `${k === 'borc' ? 'Borç' : k === 'alacak' ? 'Alacak' : k}: "${String(x).slice(0, 30)}"`); return 0; } return n; };
      const x = { no, r, kod: bos(v(r, 'kod')) ? '' : String(v(r, 'kod')).trim(), ad: bos(v(r, 'ad')) ? '' : String(v(r, 'ad')).trim(), fis: bos(v(r, 'fis')) ? '' : String(v(r, 'fis')).trim(), aciklama: bos(v(r, 'aciklama')) ? '' : String(v(r, 'aciklama')).trim(), tarih: '', isaret: [] };
      const td = v(r, 'tarih');
      if (m.tarih !== undefined) {
        const d = td instanceof Date ? td : tarih(String(td === null || td === undefined ? '' : td).trim().split(/[ T]/)[0]);
        if (d && !Number.isNaN(d.getTime())) x.tarih = iso(d); else { ekle(no, 'uyari', bos(td) ? 'Eksik alan' : 'Tarih okunamadı', bos(td) ? 'Tarih boş' : String(td).slice(0, 20)); x.isaret.push('tarih'); }
      }
      if (ba) { x.borc = r2(say('borc')); x.alacak = r2(say('alacak')); } else { const t = say('tutar'); x.borc = t > 0 ? r2(t) : 0; x.alacak = t < 0 ? r2(-t) : 0; }
      x.bb = m.borcBakiye !== undefined ? r2(say('borcBakiye')) : null; x.ab = m.alacakBakiye !== undefined ? r2(say('alacakBakiye')) : null;
      x.bakiye = m.bakiye !== undefined && !bos(v(r, 'bakiye')) ? say('bakiye') : null; if (yok.has('bakiye')) x.bakiye = null;
      if (yok.has('borcBakiye') || yok.has('alacakBakiye')) x.bb = x.ab = null; if (yok.size) { x.yok = yok; x.isaret.push('formül sonucu yok'); }
      kay.push(x);
    });
    if (!kay.length) throw new Error('Başlığın altında veri satırı yok.');

    // Mizanda üst hesap (100) ile alt hesabı (100.01) birlikte varsa yalnız en alt kırılım toplanır → çift sayım olmaz
    let yaprak = kay;
    if (tur === 'mizan') {
      const ust = ustHesaplar(kay.map((x) => x.kod));
      yaprak = kay.filter((x) => !ust.has(x.kod));
      kay.forEach((x) => { x.ust = ust.has(x.kod); });
    }
    const top = (d, k) => r2(d.reduce((t, x) => t + (x[k] || 0), 0));
    const borc = top(yaprak, 'borc'); const alacak = top(yaprak, 'alacak'); const fark = r2(borc - alacak);
    const eksikT = yaprak.some((x) => x.yok && ['borc', 'alacak', 'tutar'].some((k) => x.yok.has(k))); // toplam eksik: denge ve fark söylenmez
    if (sonucsuz) ekle('', 'hata', 'Eksik değer', `${sonucsuz} hücrede formülün sonucu dosyada yok ya da hatalı${eksikT ? '; toplam ve denge hesaplanmadı' : ''}. Excel'de açıp kaydettikten sonra yeniden denetle`);
    if (tur !== 'ekstre' && ba && !eksikT) {
      if (fark) ekle('', 'hata', 'Borç ≠ Alacak', `Fark ${fark.toLocaleString('tr-TR')} TL${fark % 9 === 0 ? ' (9\'a bölünüyor: rakam takdim-tehiri olabilir)' : ''}`);
      const esit = yaprak.find((x) => fark && (Math.abs(x.borc - x.alacak) === Math.abs(fark) || Math.abs(x.borc - x.alacak) * 2 === Math.abs(fark)));
      if (esit) ekle(esit.no, 'uyari', 'Farkla ilişkili satır', `Tutarı farka ${Math.abs(esit.borc - esit.alacak) === Math.abs(fark) ? 'eşit: karşı kaydı eksik olabilir' : 'yarısına eşit: ters tarafa yazılmış olabilir'}`);
    }
    if (tur === 'muavin' && m.fis !== undefined && m.kod !== undefined) {
      const f = new Map(); kay.forEach((x) => { if (x.fis) { const k = `${x.tarih}|${x.fis}`; const y = f.get(k) || { d: 0, x }; y.d = r2(y.d + x.borc - x.alacak); if (x.yok) y.yok = true; f.set(k, y); } });
      const bozuk = [...f.values()].filter((y) => y.d && !y.yok); const tekKod = new Set(kay.map((x) => x.kod.slice(0, 3))).size === 1;
      if (!tekKod) bozuk.slice(0, 200).forEach((y) => { ekle(y.x.no, 'hata', 'Fiş dengesiz', `Fiş ${y.x.fis}: fark ${y.d.toLocaleString('tr-TR')} TL`); y.x.isaret.push('fiş dengesiz'); });
    }
    // Mükerrer
    const gor = new Map();
    kay.forEach((x) => {
      const k = tur === 'mizan' ? x.kod : [x.tarih, x.fis, x.kod, fold(x.aciklama || x.ad), x.borc, x.alacak, x.bakiye === null ? '' : x.bakiye].join('|');
      if (!k || (tur !== 'mizan' && !x.borc && !x.alacak)) return;
      if (gor.has(k)) { ekle(x.no, 'uyari', 'Olası mükerrer', tur === 'mizan' ? `Hesap kodu ${x.kod} satır ${gor.get(k)} ile aynı` : `Satır ${gor.get(k)} ile tüm alanlar aynı`); x.isaret.push('mükerrer?'); } else gor.set(k, x.no);
    });
    // Ters bakiye
    const bakiyeler = new Map();
    if (m.kod !== undefined) {
      yaprak.forEach((x) => { if (!x.kod) return; const y = bakiyeler.get(x.kod) || { kod: x.kod, ad: x.ad, b: 0, x }; if (x.yok) y.yok = true; y.b = r2(y.b + (x.bb !== null || x.ab !== null ? (x.bb || 0) - (x.ab || 0) : x.borc - x.alacak)); bakiyeler.set(x.kod, y); });
      if (tur === 'mizan' || new Set([...bakiyeler.keys()].map((k) => k.slice(0, 3))).size > 1) bakiyeler.forEach((y) => {
        const e = beklenenYon(y.kod);
        if (e && y.b && !y.yok && (y.b > 0 ? 'B' : 'A') !== e) { ekle(tur === 'mizan' ? y.x.no : '', 'uyari', 'Ters bakiye', `${y.kod} ${y.ad} ${Math.abs(y.b).toLocaleString('tr-TR')} TL ${y.b > 0 ? 'borç' : 'alacak'} bakiyesi veriyor${tur === 'muavin' ? ' (devir bakiyesi dosyada yoksa normal olabilir)' : ''}`); if (tur === 'mizan') y.x.isaret.push('ters bakiye'); }
      });
    }
    // Eksik alan, tutarlılık
    let once = null;
    kay.forEach((x) => {
      const eks = (a) => { ekle(x.no, 'uyari', 'Eksik alan', a); x.isaret.push('eksik'); };
      if (m.kod !== undefined && !x.kod) eks('Hesap kodu boş');
      if (tur !== 'mizan' && !x.yok && !x.borc && !x.alacak && x.bakiye === null) eks('Tutar boş');
      if (tur === 'muavin' && m.fis !== undefined && !x.fis) eks('Fiş/belge no boş');
      if (tur === 'muavin' && x.borc && x.alacak) { ekle(x.no, 'uyari', 'Aynı satırda borç ve alacak', 'Tek satırda iki taraf dolu'); x.isaret.push('iki taraf'); }
      if (tur === 'mizan' && !x.yok && x.bb !== null && x.ab !== null && r2(x.borc - x.alacak) !== r2(x.bb - x.ab)) { ekle(x.no, 'hata', 'Bakiye tutmuyor', `${x.kod}: borç − alacak ile bakiye sütunu farklı`); x.isaret.push('bakiye'); }
      if (tur === 'ekstre') { if (once !== null && x.bakiye !== null && !x.yok) { const d = ba ? null : r2(x.borc - x.alacak); const g = r2(x.bakiye - once); const ok = ba ? Math.abs(g) === r2(Math.abs(x.borc - x.alacak)) : g === d; if (!ok) x.kopuk = true; } if (x.bakiye !== null) once = x.bakiye; else if (x.yok) once = null; }
    });
    if (tur === 'ekstre') { // yeni→eski sıralı ekstrelerde yürüyen bakiye ters yönde denenir
      const kop = kay.filter((x) => x.kopuk);
      const ters = kay.filter((x, i) => i < kay.length - 1 && !x.yok && x.bakiye !== null && kay[i + 1].bakiye !== null && Math.abs(r2(x.bakiye - kay[i + 1].bakiye)) !== r2(Math.abs(x.borc - x.alacak)));
      (ters.length < kop.length ? ters : kop).slice(0, 200).forEach((x) => { ekle(x.no, 'hata', 'Bakiye zinciri kopuk', 'Önceki bakiye ± tutar, bu satırdaki bakiyeyi vermiyor: eksik ya da değiştirilmiş satır olabilir'); x.isaret.push('bakiye zinciri'); });
    }
    if (toplamSatiri) ekle('', 'bilgi', 'Toplam satırı', `${toplamSatiri} toplam satırı hesap dışı bırakıldı`);

    const S = (ad, t = 'tl') => ({ ad, tur: t });
    const ad = { mizan: 'Mizan', muavin: 'Muavin / Yevmiye', ekstre: 'Banka Ekstresi' }[tur];
    const say = (o) => bulgu.filter((x) => x.onem === o).length;
    const veriSut = [S('Kaynak Satır', 'tam'), ...(m.tarih !== undefined ? [S('Tarih', 'tarih')] : []), ...(m.fis !== undefined ? [S('Fiş/Belge No', 'metin')] : []), ...(m.kod !== undefined ? [S('Hesap Kodu', 'metin')] : []), ...(m.ad !== undefined ? [S('Hesap Adı', 'metin')] : []), ...(m.aciklama !== undefined ? [S('Açıklama', 'metin')] : []), S(ba ? 'Borç' : 'Giriş (+)'), S(ba ? 'Alacak' : 'Çıkış (−)'), ...(m.bakiye !== undefined ? [S('Bakiye')] : []), S('Kontrol', 'metin')];
    const deg = (x, k) => (x.yok && (x.yok.has(k) || (k !== 'bakiye' && x.yok.has('tutar'))) ? { v: 'EKSİK', t: 'metin' } : x[k]);
    const temiz = kay.map((x) => [x.no, ...(m.tarih !== undefined ? [x.tarih] : []), ...(m.fis !== undefined ? [x.fis] : []), ...(m.kod !== undefined ? [x.kod] : []), ...(m.ad !== undefined ? [x.ad] : []), ...(m.aciklama !== undefined ? [x.aciklama] : []), deg(x, 'borc'), deg(x, 'alacak'), ...(m.bakiye !== undefined ? [deg(x, 'bakiye')] : []), [x.ust ? 'üst hesap (toplanmaz)' : '', ...new Set(x.isaret)].filter(Boolean).join(', ')]);
    const kB = veriSut.findIndex((x) => x.ad === 'Borç' || x.ad === 'Giriş (+)'); const H = (i) => String.fromCharCode(65 + i); const son = temiz.length + 1; const kK = H(veriSut.length - 1);
    const topla = (i, val) => ({ v: val, f: tur === 'mizan' ? `SUMIFS('Düzenlenmiş Veri'!${H(i)}2:${H(i)}${son},'Düzenlenmiş Veri'!${kK}2:${kK}${son},"<>üst hesap*")` : `SUM('Düzenlenmiş Veri'!${H(i)}2:${H(i)}${son})`, t: 'tl' });
    const ozetSay = { ad: 'Özet', sutunlar: [S('Kalem', 'metin'), S('Değer', 'sayi')], satirlar: [
      ['Dosya', { v: dosya || '-', t: 'metin' }], ['Tür', { v: ad, t: 'metin' }], ['Satır sayısı', { v: kay.length, t: 'tam' }], ['Ortalama satır tutarı', { v: (borc + alacak) / kay.length, f: '(B6+B7)/B4', t: 'tl' }],
      [ba ? 'Toplam borç' : 'Toplam giriş', topla(kB, borc)], [ba ? 'Toplam alacak' : 'Toplam çıkış', topla(kB + 1, alacak)], ['Fark', eksikT ? { v: 'Hesaplanamadı', t: 'metin' } : { v: fark, f: 'ROUND(B6-B7,2)', t: 'tl' }],
      ['Denge', { v: tur === 'ekstre' ? 'Ekstrede aranmaz' : eksikT ? 'EKSİK VERİ' : fark ? 'FARK VAR' : 'DENK', ...(tur === 'ekstre' || eksikT ? {} : { f: 'IF(B8=0,"DENK","FARK VAR")' }), t: 'metin' }], ['Hata', { v: say('hata'), t: 'tam' }], ['Uyarı', { v: say('uyari'), t: 'tam' }]
    ] };
    // Grafik: en büyük hesaplar ya da aylık giriş/çıkış
    let grafik;
    if (m.kod !== undefined) {
      const g = new Map(); yaprak.forEach((x) => { const k = x.kod.slice(0, 3); if (k) { const y = g.get(k) || [0, 0]; g.set(k, [y[0] + x.borc, y[1] + x.alacak]); } });
      const e = [...g].sort((p, q) => Math.max(...q[1]) - Math.max(...p[1])).slice(0, 10);
      grafik = { tur: 'sutun', baslik: 'En büyük 10 ana hesap (TL)', etiketler: e.map((x) => x[0]), seriler: [{ ad: 'Borç', degerler: e.map((x) => r2(x[1][0])) }, { ad: 'Alacak', degerler: e.map((x) => r2(x[1][1])) }] };
    } else {
      const g = new Map(); kay.forEach((x) => { const k = (x.tarih || '').slice(0, 7) || 'Tarihsiz'; const y = g.get(k) || [0, 0]; g.set(k, [y[0] + x.borc, y[1] + x.alacak]); });
      const e = [...g].sort((p, q) => (p[0] < q[0] ? -1 : 1)).slice(-24);
      grafik = { tur: 'sutun', baslik: 'Aylık hareket (TL)', etiketler: e.map((x) => x[0]), seriler: [{ ad: ba ? 'Borç' : 'Giriş', degerler: e.map((x) => r2(x[1][0])) }, { ad: ba ? 'Alacak' : 'Çıkış', degerler: e.map((x) => r2(x[1][1])) }] };
    }
    return {
      tur, turAd: ad, satir: kay.length, borc, alacak, fark, denk: tur === 'ekstre' || eksikT ? null : fark === 0, sonucsuz, bulgular: bulgu, grafik,
      ozet: [{ ad: 'Tür', v: ad, t: 'metin' }, { ad: 'Satır', v: kay.length, t: 'tam' }, { ad: ba ? 'Borç' : 'Giriş', v: borc, t: 'tl' }, { ad: ba ? 'Alacak' : 'Çıkış', v: alacak, t: 'tl' }, ...(tur === 'ekstre' ? [] : [eksikT ? { ad: 'Fark', v: 'Hesaplanamadı', t: 'metin' } : { ad: 'Fark', v: fark, t: 'tl' }])],
      tablolar: [ozetSay, { ad: 'Bulgular', sutunlar: [S('Kaynak Satır', 'metin'), S('Önem', 'metin'), S('Tür', 'metin'), S('Açıklama', 'metin')], satirlar: bulgu.map((x) => [String(x.satir), { hata: 'Hata', uyari: 'Uyarı', bilgi: 'Bilgi' }[x.onem], x.tip, x.mesaj]) }, { ad: 'Düzenlenmiş Veri', sutunlar: veriSut, satirlar: temiz }],
      notlar: ['Hiçbir satır silinmedi; şüpheliler "Kontrol" sütununda işaretli.', 'Sayılar gerçek sayıya, tarihler gerçek tarihe çevrildi.']
    };
  }

  return { metinCoz, csvOku, csvYaz, basliklar, beklenenYon, denetle };
}));
