/* ============================================================
 * Copilot PRO — Otomatik Beyanname & Mizan/Muavin Motoru
 * TAMAMEN YEREL: bu dosyada ağ, yapay zekâ ya da depolama çağrısı yoktur; mizan verisi cihazdan çıkmaz.
 * İlkeler:
 *   - Mizandan bulunamayan bilgi UYDURULMAZ: "Eksik Bilgi Girişi" alanı olur; zorunlu alan boşken sonuç ve fiş KİLİTLİDİR (0 yazmak da bir cevaptır)
 *   - Yevmiye fişleri Borç = Alacak değilse üretilmez
 *   - Oran ve hadler tek kaynaktan gelir: tr_muhasebe_2026.js → HADLER. Değer işlemin tarihine göre seçilir; Resmî Gazete'de
 *     yayımlanmamış had tahmin edilmez, ona bağlı beyanname kilitli kalır
 * Çıktı taslaktır; beyanı veren mali müşavir kontrol eder.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = dugum ? factory(require('./finans.js'), require('./denetim.js'), require('./tr_muhasebe_2026.js'), require('./hesap.js'), require('./tr_sektor_yevmiye.js'))
    : factory(root.FINANS, root.DENETIM, root.TR_MUHASEBE_2026, root.HESAP, root.SEKTOR);
  if (dugum) module.exports = api; else root.BEYANNAME = api;
}(typeof self !== 'undefined' ? self : this, function (F, D, MUH, HES, SEK) {
  'use strict';
  const B26 = MUH.BEYAN; // 2026 görünümü ve beyan günleri. Beyannameler O = p.oran kullanır: dönemin tarihine göre seçilmiş oranlar
  const { sayi, tarih, iso, hataHucre } = F; const r2 = (n) => F.r2(n) + 0; // -0 → 0
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s === null || s === undefined ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]).replace(/[^a-z0-9%]+/g, ' ').trim();
  const bos = (v) => v === null || v === undefined || String(v).trim() === '';
  const TL = (n) => `${r2(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  const KURUS = 1; // yuvarlama toleransı (TL)
  // Sert sınırlar: bozuk ya da kasıtlı hazırlanmış dosya uygulamayı kilitlemesin
  const HUCRE_SINIR = 500; const KOD_SINIR = 64; const EN_COK_HESAP = 100000;
  const kisa = (x) => (typeof x === 'string' && x.length > HUCRE_SINIR ? x.slice(0, HUCRE_SINIR) : x);
  const sonSil = (s, re) => { let i = s.length; while (i > 0 && re.test(s[i - 1])) i--; return s.slice(0, i); }; // sondan geriye tek geçiş
  // Hesap kodu hücresi: rakamla başlar, parçaları tek ayraç böler (120.01.001, 120.A01). Desenler her karakteri bir kez okur; uzun hücre desene girmez
  const KOD_RAKAM = /^\d+(?:[.\- ]\d+)*$/; const KOD_HARFLI = /^\d\w*(?:[.\- /]\w+)*$/;
  const kodMu = (x, re) => { const t = bos(x) ? '' : String(x).trim(); return t.length <= KOD_SINIR && re.test(t); };

  /* ============================ 1) Mizan / muavin okuma ============================ */
  // .txt raporu: ayraç yoksa bütün satırlarda boş kalan sütun aralıklarından (≥ 2 boşluk) bölünür
  function metinOku(metin) {
    const t = String(metin || '').replace(/^\uFEFF/, '').replace(/\f/g, '\n'); const l = t.split(/\r?\n/).map((x) => x.trimEnd());
    const d = l.filter((x) => x.trim()); if (!d.length) throw new Error('Dosya boş.');
    if (d.filter((x) => /[;\t|]/.test(x)).length > d.length / 2 || (d.length > 1 && d.slice(0, 20).every((x) => x.split(',').length > 2 && !/\s{3,}/.test(x)))) return D.csvOku(t);
    const b = l.findIndex((x) => /borc/.test(fold(x)) && /alacak/.test(fold(x))); if (b < 0) return D.csvOku(t);
    const g = l.slice(b).filter((x) => x.trim() && !/^[\s\-=_*.+]+$/.test(x) && (/\d/.test(x) || x === l[b])).map((x) => x.replace(/\t/g, '    '));
    const W = Math.max(...g.map((x) => x.length)); const dolu = new Array(W).fill(false); g.forEach((x) => { for (let i = 0; i < x.length; i++) if (x[i] !== ' ') dolu[i] = true; });
    const ara = []; let s = -1; for (let i = 0; i <= W; i++) { if (i < W && dolu[i]) { if (s < 0) s = i; } else if (s >= 0 && (i >= W || !dolu[i + 1])) { ara.push([s, i]); s = -1; } }
    return g.map((x) => ara.map(([p, q]) => x.slice(p, q).trim()));
  }

  const KURAL = [
    ['bb', /borc.*(bakiye|kalan)|bakiye.*borc|^b bakiye|^bor bak/], ['ab', /alacak.*(bakiye|kalan)|bakiye.*alacak|^a bakiye|^alc bak/],
    ['kod', /^(ana )?(hesap|hs|hes|h) ?(kod|kodu|no|numarasi|nr)$|^kod(u)?$|^(g l |gl )?account( number| no| code)?$|^ana hesap$|^hesap$|^hkont$|^saknr$/],
    ['ad', /hesap (ad|adi|ismi|aciklama|aciklamasi|tanimi|tanim)$|^(ad|adi|isim|unvan|hesap ad\w*|kisa metin|uzun metin|account name|description|txt50)$/],
    ['fis', /(fis|yevmiye|madde|belge|evrak|islem|referans).*(no|numara|nr)|^(fis|fisno|belno|document)$/], ['tarih', /tarih|^date$|^budat$/],
    ['b', /borc|^debit|^soll/], ['a', /alacak|^credit|^haben/], ['bak', /^(?!.*(devir|devreden|onceki)).*(bakiye|balance|kalan)/], ['aciklama', /aciklama|metin|izahat|text/]
  ];
  function sutunBul(satirlar) {
    let iyi = null;
    satirlar.slice(0, 40).forEach((r, i) => {
      const m = {}; const cift = { b: [], a: [] };
      r.forEach((h, k) => { const n = hataHucre(h) ? '' : fold(h); if (!n || n.length > 45) return; const x = KURAL.find(([ad, re]) => re.test(n) && (m[ad] === undefined || ad === 'b' || ad === 'a')); if (!x) return; if (cift[x[0]]) cift[x[0]].push(k); if (m[x[0]] === undefined) m[x[0]] = k; });
      // İki satırlı başlık: "Toplam (Borç, Alacak) | Bakiye (Borç, Alacak)"
      if (cift.b.length >= 2 && cift.a.length >= 2 && m.bb === undefined) { m.bb = cift.b[cift.b.length - 1]; m.ab = cift.a[cift.a.length - 1]; }
      const tam = (m.b !== undefined && m.a !== undefined) || (m.bb !== undefined && m.ab !== undefined) || m.bak !== undefined; const p = tam ? Object.keys(m).length : 0;
      if (p >= 2 && (!iyi || p > iyi.p)) iyi = { i, m, p };
    });
    if (iyi && iyi.m.kod === undefined && iyi.m.tarih === undefined) { // "Kod" başlığı üst satırda kalmış iki satırlı raporlar
      const v = satirlar.slice(iyi.i + 1, iyi.i + 60); const say = (k) => v.filter((r) => kodMu(r[k], KOD_RAKAM)).length;
      const k = [0, 1, 2].find((x) => x !== iyi.m.b && x !== iyi.m.a && say(x) > v.length * 0.6); if (k !== undefined) { iyi.m.kod = k; if (iyi.m.ad === undefined && iyi.m.b !== k + 1) iyi.m.ad = k + 1; }
    }
    return iyi;
  }
  // Birleştirilmiş hücreli raporlarda başlık ile veri bir sütun kayabilir: eşlenen sütun boş, komşusu sayı doluysa komşuya geçilir
  function kaymaDuzelt(m, govde) {
    const d = govde.slice(0, 300); const sayiMi = (x) => !bos(x) && !(x instanceof Date) && (hataHucre(x) || !Number.isNaN(sayi(x))); const say = (k, f) => d.filter((r) => f(r[k])).length; const dolu = new Set(Object.values(m)); let kaydi = false;
    ['kod', 'b', 'a', 'bb', 'ab', 'bak'].forEach((a) => { if (m[a] === undefined) return; const f = a === 'kod' ? (x) => hataHucre(x) || kodMu(x, KOD_HARFLI) : sayiMi; if (say(m[a], f)) return; const k = [m[a] + 1, m[a] - 1].find((x) => x >= 0 && !dolu.has(x) && say(x, f) > 0); if (k !== undefined) { dolu.delete(m[a]); dolu.add(k); m[a] = k; kaydi = true; } });
    return kaydi;
  }
  const kodSade = (x) => sonSil(String(x === null || x === undefined ? '' : x).trim().slice(0, HUCRE_SINIR).replace(/\s*[-/ ]\s*/g, '.'), /\./);
  // Muavinde hesap başlığı: "120.01 ABC Ltd" ya da "Hesap: 120.01 ABC Ltd". Desen yalnız baştaki kodu okur, kalan metin hesap adıdır
  const HESAP_BASI = /^(?:hesap\s*(?:(?:kodu|no)\s*)?(?:[:=]\s*)?)?(\d{3}(?:[.\-/ ]\d+)*)\s*(?:[-:]\s*)?/i;
  function hesapBasligi(metin) { const x = HESAP_BASI.exec(metin); const ad = x && metin.slice(x[0].length); return !x || /[\n\r\u2028\u2029]/.test(ad) ? null : { kod: kodSade(x[1]), ad: sonSil(ad, /[\d.,\s]/).trim() }; }

  function oku(satirlar, ad = '') {
    const s = (satirlar || []).filter((r) => Array.isArray(r) && r.some((x) => !bos(x))).map((r) => (r.some((x) => kisa(x) !== x) ? r.map(kisa) : r)); const h = sutunBul(s);
    if (!h) throw new Error('Sütunlar eşleştirilemedi. Başlıklarda "Hesap Kodu", "Borç" ve "Alacak" (muavinde ayrıca "Tarih") bulunmalı.');
    const m = h.m; const uyari = []; const val = (r, k) => (m[k] === undefined ? null : r[m[k]]); let okunmayan = 0;
    // Sonucu dosyada olmayan ya da hatalı formül 0 sayılmaz: yeri not edilir, mizan hiç kurulmaz (yanlış mizan yanlış beyanname demektir)
    const yok = []; const AD = { kod: 'Hesap kodu', ad: 'Hesap adı', tarih: 'Tarih', fis: 'Fiş no', b: 'Borç', a: 'Alacak', bb: 'Borç bakiye', ab: 'Alacak bakiye', bak: 'Bakiye' };
    const hatali = (r, ...k) => k.filter((x) => hataHucre(val(r, x))).map((x) => yok.push([r, x])).length > 0; const yokHata = () => { if (!yok.length) return; const l = yok.slice(0, 3).map(([r, k]) => `${[val(r, 'kod'), val(r, 'ad')].filter((x) => !bos(x) && !hataHucre(x)).join(' ') || 'adsız satır'} › ${AD[k]}: ${String(val(r, k)).trim()}`); throw new Error(`${yok.length} hücrede formülün sonucu dosyada yok ya da hatalı (${l.join('; ')}${yok.length > 3 ? ' …' : ''}). 0 sayılmadı, dosya okunmadı. Excel'de açıp kaydet ya da formülleri değer olarak yapıştır, sonra yeniden yükle.`); };
    const num = (r, k) => { const x = val(r, k); if (bos(x)) return 0; if (hataHucre(x)) { yok.push([r, k]); return 0; } if (/\((B|A)\)$/i.test(String(x))) { const n = sayi(String(x).replace(/\((B|A)\)$/i, '')); return Number.isNaN(n) ? (okunmayan++, 0) : /\(A\)$/i.test(x) ? -n : n; } const n = sayi(x); if (Number.isNaN(n)) { okunmayan++; return 0; } return n; };
    const muavin = m.tarih !== undefined; const govde = s.slice(h.i + 1); if (kaymaDuzelt(m, govde)) uyari.push('Başlıklar veri sütunlarından kaymış; en yakın dolu sütun kullanıldı. Toplamları kontrol et.');
    if (m.kod !== undefined && govde.some((r) => typeof r[m.kod] === 'number' && !Number.isInteger(r[m.kod]))) uyari.push('Hesap kodları Excel\'de sayı olarak duruyor: 120.10 ile 120.1 ayırt edilemez. Kod sütununu metin yapıp yeniden dışa aktar.');
    if (muavin) {
      const har = []; let akt = null; let yil = null;
      govde.forEach((r) => {
        const td = val(r, 'tarih'); const d = td instanceof Date ? td : tarih(String(bos(td) ? '' : td).trim().split(/[ T]/)[0]); const metin = r.map((x) => (x instanceof Date ? '' : bos(x) ? '' : String(x).trim())).filter(Boolean).join(' ');
        if (/^(genel |ara |ay |gunluk )?(toplam|yekun)|nakl?i yekun|sayfa toplam/.test(fold(metin))) return; if (hatali(r, 'tarih', 'kod')) return;
        if (!d) { // hesap başlığı: "120.01 ABC Ltd" ya da "Hesap: 120.01 ABC Ltd"
          const x = hesapBasligi(metin); const tut = m.b !== undefined && !bos(val(r, 'b')) && !Number.isNaN(sayi(val(r, 'b')));
          if (x && !(m.kod !== undefined && tut)) { akt = x; if (!/devir|devreden/.test(fold(metin))) return; }
          if (!/devir|devreden|acilis/.test(fold(metin))) { if (m.kod === undefined || bos(val(r, 'kod'))) return; }
        }
        const kod = m.kod !== undefined && !bos(val(r, 'kod')) ? kodSade(val(r, 'kod')) : akt && akt.kod; if (!kod || !/^\d{3}/.test(kod)) return;
        const t = d && !Number.isNaN(d.getTime()) ? iso(d) : ''; if (t && !yil) yil = t.slice(0, 4);
        hatali(r, 'fis', 'ad'); const b = r2(num(r, 'b')); const a = r2(num(r, 'a')); if (!b && !a) return;
        har.push({ t, fis: bos(val(r, 'fis')) ? '' : String(val(r, 'fis')).trim(), kod, ad: m.ad !== undefined && !bos(val(r, 'ad')) ? String(val(r, 'ad')).trim() : (akt && akt.kod === kod && akt.ad) || '', b, a });
      });
      yokHata(); if (!har.length) throw new Error('Muavinde hareket satırı bulunamadı.'); if (har.length > 200000) throw new Error('En çok 200.000 hareket okunur; dosyayı böl.');
      har.forEach((x) => { if (!x.t) x.t = `${yil || B26.yil}-01-01`; }); if (okunmayan) uyari.push(`${okunmayan} hücredeki sayı okunamadı ve 0 sayıldı.`);
      return { tur: 'muavin', ad, hareketler: har, uyari };
    }
    if (m.kod === undefined) throw new Error('Hesap kodu sütunu bulunamadı.');
    const ham = new Map(); let tekrar = 0; let ayni = 0;
    govde.forEach((r) => {
      if (hatali(r, 'kod')) return; const kod = kodSade(val(r, 'kod')); if (!/^\d{1,3}(\.|\d|$)/.test(kod) || /toplam|yekun/.test(fold(kod))) return; const adH = bos(val(r, 'ad')) ? '' : String(val(r, 'ad')).trim(); if (ham.has(kod) && /(^| )(ara |alt |genel )?(toplam\w*|yekun\w*|nakli yekun)$/.test(fold(adH))) return; // hesabın altındaki tekrar toplam satırı // 120.A01 gibi harfli alt hesaplar da okunur
      hatali(r, 'ad'); const bb = num(r, 'bb'); const ab = num(r, 'ab'); let b = num(r, 'b'); let a = num(r, 'a'); let bak = m.bb !== undefined || m.ab !== undefined ? bb - ab : m.bak !== undefined ? num(r, 'bak') : b - a;
      if (m.b === undefined) { b = Math.max(0, bak); a = Math.max(0, -bak); }
      bak = r2(bak); const x = ham.get(kod); if (x && x.ad === adH && x.b === r2(b) && x.a === r2(a) && x.bak === bak && (b || a || bak)) { ayni++; return; } if (x) tekrar++; ham.set(kod, x ? { ...x, b: r2(x.b + b), a: r2(x.a + a), bak: r2(x.bak + bak) } : { kod, ad: adH, b: r2(b), a: r2(a), bak });
    });
    yokHata(); if (ham.size > EN_COK_HESAP) throw new Error('En çok 100.000 hesap okunur; dosyayı böl.');
    const l = [...ham.values()].sort((x, y) => (x.kod < y.kod ? -1 : 1)); if (!l.length) throw new Error('Mizanda hesap satırı bulunamadı.');
    // Üst hesaplar (1, 10, 120) alt kırılımla birlikte gelirse yalnız en alt düzey toplanır
    const ust = new Set(); l.forEach((x, i) => { const y = l[i + 1]; if (x.kod.length < 3 || (y && y.kod.startsWith(x.kod) && (x.kod.length === 3 || y.kod[x.kod.length] === '.'))) ust.add(x.kod); });
    const hesaplar = l.filter((x) => !ust.has(x.kod)); if (!hesaplar.length) throw new Error('Mizanda ana hesap düzeyi (100, 120...) yok; daha ayrıntılı mizan al.');
    // Kod sırasında bir üst hesabın altları hemen ardından gelir: açık üst hesaplar yığında tutulur, kapanan toplamını bir üstüne devreder (tek geçiş)
    const alt = new Map(); const acik = []; const kapat = () => { const n = alt.get(acik.pop()); if (acik.length) { const u = acik[acik.length - 1]; alt.set(u, alt.get(u) + n); } };
    l.forEach((y) => { while (acik.length && !y.kod.startsWith(acik[acik.length - 1])) kapat(); if (ust.has(y.kod)) { acik.push(y.kod); alt.set(y.kod, 0); } else if (acik.length) { const u = acik[acik.length - 1]; alt.set(u, alt.get(u) + y.bak); } }); while (acik.length) kapat();
    l.filter((x) => ust.has(x.kod) && x.kod.length >= 3).forEach((x) => { const t = r2(alt.get(x.kod)); if (Math.abs(t - x.bak) > KURUS) uyari.push(`${x.kod} ana hesabı ${TL(x.bak)}, alt hesap toplamı ${TL(t)}: eksik alt hesap olabilir.`); });
    if (ayni) uyari.push(`${ayni} satır birebir tekrar ettiği için bir kez sayıldı (sayfa başı/alt toplam tekrarı).`); if (tekrar) uyari.push(`${tekrar} tekrar eden hesap kodu birleştirildi.`); if (okunmayan) uyari.push(`${okunmayan} hücredeki sayı okunamadı ve 0 sayıldı.`);
    return { tur: 'mizan', ad, hesaplar, uyari };
  }

  /* ---------- Hesap erişimi (mizan ya da muavinden türetilen mizan) ---------- */
  const ayBas = (y, a) => `${y}-${String(a).padStart(2, '0')}-01`; const aySon = (y, a) => iso(new Date(Date.UTC(y, a, 0)));
  function toplaHareket(har) { const g = new Map(); har.forEach((x) => { const k = g.get(x.kod) || { kod: x.kod, ad: '', b: 0, a: 0 }; k.b = r2(k.b + x.b); k.a = r2(k.a + x.a); if (!k.ad) k.ad = x.ad; g.set(x.kod, k); }); return [...g.values()].map((x) => ({ ...x, bak: r2(x.b - x.a) })).sort((x, y) => (x.kod < y.kod ? -1 : 1)); }
  function erisim(veri, p, sonAy = p.ay) {
    const mu = veri.tur === 'muavin'; const l = mu ? toplaHareket(veri.hareketler.filter((x) => x.t <= aySon(p.yil, sonAy))) : veri.hesaplar;
    const uy = (on) => (Array.isArray(on) ? on : [on]); const sec = (on) => l.filter((x) => uy(on).some((k) => x.kod.startsWith(k)));
    let ayL = null; let ayHar = []; let aktarim = 0;
    if (mu) { // aylık hareket; KDV mahsup fişleri (391 borç + 19x alacak) ayrılır. aktarim: 192/198'den 191'e, yalnız 19'lu hesaplardan oluşan fişler
      const ay = veri.hareketler.filter((x) => x.t >= ayBas(p.yil, p.ay) && x.t <= aySon(p.yil, p.ay)); const f = new Map(); ay.forEach((x) => { const k = `${x.t}|${x.fis}`; if (!f.has(k)) f.set(k, { d: 0 }); const y = f.get(k); if (x.kod.startsWith('391') && x.b) y.p = 1; if (/^19[0128]/.test(x.kod) && x.a) y.q = 1; if (x.kod.startsWith('191')) y.d = r2(y.d + x.b); else if (/^19[28]/.test(x.kod)) { if (x.a) y.e = 1; } else y.o = 1; });
      ayHar = ay.filter((x) => { const y = f.get(`${x.t}|${x.fis}`); return !(x.fis && y.p && y.q); }); ayL = toplaHareket(ayHar); f.forEach((y, k) => { if (!k.endsWith('|') && y.d && y.e && !y.o) aktarim = r2(aktarim + y.d); });
    }
    // Ödeme bekleyen KDV: ayın net hareketi. Ay içinde aktarım varsa önceki aylardan bekleyen de katılır, yoksa aktarılan tutar yeni ayın faturasından düşülmüş olurdu
    const bekL = !mu ? l : aktarim ? toplaHareket([...veri.hareketler.filter((x) => x.t < ayBas(p.yil, p.ay)), ...ayHar]) : ayL;
    const onc = mu ? toplaHareket(veri.hareketler.filter((x) => x.t < ayBas(p.yil, p.ay))) : null;
    const top = (d, on) => r2(d.filter((x) => uy(on).some((k) => x.kod.startsWith(k))).reduce((t, x) => t + x.bak, 0));
    return { mu, liste: l, ayHar, aktarim, bekSec: (on) => bekL.filter((x) => uy(on).some((k) => x.kod.startsWith(k)) && x.bak), sec, bak: (on) => top(l, on), aySec: (on) => (ayL || l).filter((x) => uy(on).some((k) => x.kod.startsWith(k)) && x.bak), ay: (on) => top(ayL || l, on), once: (on) => (onc ? top(onc, on) : null), var: (on) => sec(on).some((x) => x.bak) };
  }

  /* ============================ 2) Mizan sağlığı ============================ */
  function saglik(veri, p) {
    const H = erisim(veri, p); const s = []; const ek = (d, ad, m) => s.push({ durum: d, ad, mesaj: m }); const b = r2(H.liste.reduce((t, x) => t + x.b, 0)); const a = r2(H.liste.reduce((t, x) => t + x.a, 0)); const f = r2(H.liste.reduce((t, x) => t + x.bak, 0));
    if (Math.abs(r2(b - a)) >= 0.01 || Math.abs(f) >= 0.01) ek('hata', 'Borç ≠ Alacak', `Borç ${TL(b)}, alacak ${TL(a)}, fark ${TL(b - a)}${Math.abs(f - r2(b - a)) >= 0.01 ? `; bakiye farkı ${TL(f)}` : ''}. Beyannameden önce düzelt.`); else ek('tamam', 'Borç = Alacak', TL(b));
    veri.uyari.forEach((x) => ek('uyari', 'Dosya', x));
    const ters = H.liste.filter((x) => { const e = { 131: 'B', 331: 'A' }[x.kod.slice(0, 3)] || D.beklenenYon(x.kod); return e && Math.abs(x.bak) > 0.01 && (x.bak > 0 ? 'B' : 'A') !== e; }); const ozel = { 100: 'kasa alacak bakiye veremez: kayıt dışı tahsilat ya da eksik kayıt sorusu doğar', 102: 'banka eksiye düşmüş: kredili hesapsa 300\'e aktar', 120: 'müşteri alacaklı: avanssa 340\'a aktar', 320: 'satıcı borçlu: avanssa 159\'a aktar', 131: 'ortak alacaklı: 331\'e aktar', 331: 'ortak borçlu: 131\'e aktar, adat hesapla' };
    ters.slice(0, 40).forEach((x) => ek(/^(100|102|120|320|131|331)/.test(x.kod) ? 'hata' : 'uyari', 'Ters bakiye', `${x.kod} ${x.ad} ${TL(Math.abs(x.bak))} ${x.bak > 0 ? 'borç' : 'alacak'}${ozel[x.kod.slice(0, 3)] ? ` — ${ozel[x.kod.slice(0, 3)]}` : ''}.`)); if (ters.length > 40) ek('uyari', 'Ters bakiye', `${ters.length - 40} hesap daha var; Excel dosyasındaki mizan sayfasına bak.`);
    const aktif = H.bak(['1', '2']); const kasa = H.bak('100'); const o131 = H.sec('131').filter((x) => x.bak > 0).reduce((t, x) => t + x.bak, 0); const o331 = -H.bak('331'); const oz = -H.bak('5');
    if (kasa > 100000 && aktif > 0 && kasa / aktif > 0.05) ek('uyari', 'Kasa riski', `Kasa ${TL(kasa)}, aktifin %${(kasa / aktif * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}'i. Fiilen yoksa 131'e alınıp adat hesaplanır (KVK 13).`);
    if (o131 > 0) ek('uyari', 'Adat riski (131)', `Ortaklardan alacak ${TL(o131)}: TCMB avans oranıyla adat faizi 131 (B) / 642 + 391 (A), %20 KDV.`);
    if (o331 > 0 && oz > 0 && o331 > 3 * oz) ek('uyari', 'Örtülü sermaye riski (331)', `Ortaklara borç ${TL(o331)}, mizandaki öz kaynağın 3 katını aşıyor (KVK 12; dönem başı öz sermaye esas alınır).`);
    const k190 = H.bak('190'); const k191 = H.bak('191'); const k391 = -H.bak('391');
    if (k190 < -0.01) ek('hata', 'KDV (190)', '190 alacak bakiye veriyor.'); if (k191 < -0.01) ek('hata', 'KDV (191)', '191 alacak bakiye veriyor: fazla indirim ya da hatalı mahsup.'); if (k391 < -0.01) ek('hata', 'KDV (391)', '391 borç bakiye veriyor.');
    const o360 = H.sec('360').filter((x) => tur360(x) === 'kdv1' && x.bak < 0).reduce((t, x) => t - x.bak, 0); if (k190 > 0.01 && o360 > 0.01 && k391 < 0.01) ek('hata', 'KDV 190 ↔ 360', `Hem devreden (${TL(k190)}) hem ödenecek KDV (${TL(o360)}) var; aynı dönemde ikisi birden olmaz.`);
    if (k391 > 0.01 && H.bak(['600', '601', '602']) > -0.01) ek('uyari', 'KDV ↔ satış', '391 var ama 600/601/602 boş: sabit kıymet satışı ya da avans faturası olabilir.');
    if (/[^\s]/.test(H.sec('391').map((x) => x.ad).join('')) && H.sec(['391', '191']).some((x) => /%\s*(18|8)\b/.test(x.ad) && x.bak)) ek('uyari', 'Eski KDV oranı', '%18 / %8 adlı alt hesapta bakiye var; oran 10.07.2023\'ten beri %20 / %10.');
    if (H.bak('197') || H.bak('397')) ek('uyari', 'Sayım farkı', '197/397 dönem sonunda kapatılmalı.');
    if (H.bak('153') > 0 && H.bak('600') < 0 && !H.bak(['620', '621', '622', '623'])) ek('uyari', 'SMM yok', 'Satış var ama 621 yok: kâr olduğundan yüksek çıkar.');
    return s;
  }
  // Muavinden adat: Σ günlük bakiye (131 borç, kasa) → faiz = adat × oran / 36.500
  function adat(veri, on, bas, son) {
    if (veri.tur !== 'muavin') return null; const h = veri.hareketler.filter((x) => x.kod.startsWith(on) && x.t <= son).sort((x, y) => (x.t < y.t ? -1 : 1)); let bak = 0; let t = 0; let g = bas;
    h.forEach((x) => { if (x.t > g) { t += Math.max(0, bak) * F.gunFark(new Date(`${g}T00:00:00Z`), new Date(`${x.t}T00:00:00Z`)); g = x.t; } bak = r2(bak + x.b - x.a); }); t += Math.max(0, bak) * (F.gunFark(new Date(`${g}T00:00:00Z`), new Date(`${son}T00:00:00Z`)) + 1); return r2(t);
  }

  /* ============================ 3) Ortak beyanname araçları ============================ */
  function tur360(x) {
    const n = ` ${fold(x.ad)} `;
    if (/elektrik.*tuketim|havagazi|belediye tuketim| etv /.test(n)) return 'etv'; if (/konaklama/.test(n)) return 'konaklama'; if (/ozel iletisim| oiv /.test(n)) return 'oiv'; if (/dijital hizmet| dhv /.test(n)) return 'dhv'; if (/sans oyun/.test(n)) return 'sov'; if (/ kkdf |kaynak kullanim/.test(n)) return 'kkdf'; if (/kar pay|temettu/.test(n)) return 'karpayi'; if (/ otv | ozel tuketim/.test(n)) return 'otv'; if (/gekap|geri kazanim/.test(n)) return 'gekap'; if (/turizm pay/.test(n)) return 'turizm'; if (/ bsmv |banka ve sigorta/.test(n)) return 'bsmv';
    if (/ kdv|katma deger/.test(n)) return /sorumlu|tevkif| 2 |kdv2|2 no/.test(n) ? 'kdv2' : 'kdv1'; if (/gecici|kurumlar vergisi/.test(n)) return 'gecici';
    if (/damga/.test(n) && /gelir| gv |muhtasar/.test(n)) return 'ucretGv'; // "Gelir ve Damga Vergisi" birleşik hesabı
    if (/damga/.test(n)) return /ucret|bordro|personel|maas/.test(n) ? 'ucretDv' : 'damga'; if (/kira|gmsi/.test(n)) return 'kira'; if (/serbest meslek| smk | smm | sm /.test(n)) return 'smk'; if (/ucret|bordro|personel|maas|gelir vergisi| gv |stopaj|muhtasar/.test(n)) return 'ucretGv'; return 'diger';
  }
  const t360 = (H, ...tur) => r2(H.sec('360').filter((x) => tur.includes(tur360(x))).reduce((t, x) => t - x.bak, 0));
  // ÖTV liste numarası alt hesap adından; yazmıyorsa (I) sayılı liste
  const otvListe = (ad) => { const n = ` ${fold(ad)} `; return / (iv|4) /.test(n) ? 'otv4' : / (iii|3) |alkol|tutun/.test(n) ? 'otv3' : / (ii|2) |arac|tasit/.test(n) ? 'otv2' : 'otv'; };
  // Ödeme bekleyen 2 No.lu KDV'nin izlendiği hesap (adından). 191'de "… ödendi" yazan alt hesap teyit edilmiştir, yeniden sorulmaz; "ödendiğinde", "ödendikten sonra" hâlâ bekler
  const SARTLI = /odeme (sart|bekle)|odenmemis|sorumlu|tevkif|kdv ?2|2 no/; const sartli = (x) => { const n = fold(x.ad); return SARTLI.test(n) && !/\bodendi\b(?! (?:mi|ise)\b)/.test(n); };
  /* 192 Diğer KDV iki işte kullanılır: ödeme bekleyen 2 No.lu KDV ve ihraç kayıtlı satışta tecil edilen KDV. Ayrımı alt hesap adı verir;
   * ad yalnız "Diğer KDV" ise tutar 360'taki sorumlu sıfatıyla KDV'ye eşitse ödeme bekleyendir, değilse belirsiz kalır ve indirilmez. */
  function kdv192(H, l, olc) {
    const ad = (x) => fold(x.ad); const q = l.filter((x) => !/tecil|ihrac|terkin/.test(ad(x))); const s = q.filter((x) => SARTLI.test(ad(x))); const top = (y) => r2(y.reduce((n, x) => n + olc(x), 0)); const b = top(q) - top(s);
    return b > 0 && !s.length && Math.abs(r2(b - t360(H, 'kdv2'))) <= KURUS ? { sartli: r2(b), belirsiz: 0 } : { sartli: top(s), belirsiz: r2(b) };
  }
  function gunAyarla(y, ay, gun) { const son = new Date(Date.UTC(y, ay, 0)).getUTCDate(); const d = new Date(Date.UTC(y, ay - 1, Math.min(gun || 31, son))); const n = HES.nextBusinessDay(d); return { yasal: iso(d), son: iso(n), tatilBilinir: n.getUTCFullYear() <= 2027 }; }
  const izleyen = (p, gun, ay = p.ay) => (ay === 12 ? gunAyarla(p.yil + 1, 1, gun) : gunAyarla(p.yil, ay + 1, gun));
  function fis(ad, satirlar, tarih_ = '') {
    const l = satirlar.map(([ba, kod, hesap, tutar, not]) => ({ fis: ad, kod, ad: hesap, borc: ba === 'B' ? r2(tutar) : 0, alacak: ba === 'A' ? r2(tutar) : 0, not: not || '' })).filter((x) => x.borc || x.alacak);
    if (l.some((x) => x.borc < 0 || x.alacak < 0)) throw new Error(`${ad}: negatif tutar`); const d = SEK.denge(l); if (l.length && !d.denk) throw new Error(`${ad}: Borç ≠ Alacak`); // kilit
    return l.length ? { ad, tarih: tarih_, satirlar: l } : null;
  }

  // O beyannameyi ilgilendiren ama hesaba girmeyen, yıldan yıla yenilenen hadler: dönemin tutarı yayımlanmadıysa kartta adıyla söylenir.
  // Hesaba giren had (gelir vergisi tarifesi, damga üst sınırı, değerli konut dilimi…) K.had ile alınır ve beyannameyi kilitler
  const KAZANC_HAD = ['binek.kira', 'binek.vergi', 'binek.amortisman', 'vuk.demirbas'];
  const ILGILI = { kdv1: ['kdv.tevkifatAlt', 'kdv.iadeAlt'], kdv2: ['kdv.tevkifatAlt'], kdv2b: ['kdv.tevkifatAlt'], muhsgk: ['gv.tarifeUcret'], muhsgk2: ['gv.tarifeUcret'], gecici: KAZANC_HAD, kurumlar: KAZANC_HAD, gelir: KAZANC_HAD };
  const yuzde = (n) => String(n).replace('.', ',');

  // Beyanname kurucusu: iste() eksik alanı kaydeder; değer yoksa null döner ve sonuç kilitlenir
  function kurucu(id, ad, p, giris, sure) {
    const b = { id, ad, sure, satirlar: [], alanlar: [], kilit: [], uyarilar: [], fisler: [], rehber: [], notlar: [], capraz: [], sonuc: null };
    const K = {
      b,
      iste(k, etiket, o = {}) {
        const ham = giris[`${id}.${k}`]; const a = { k: `${id}.${k}`, ad: etiket, tur: o.tur || 'sayi', secenek: o.secenek, ipucu: o.ipucu || '', zorunlu: o.zorunlu !== false, eksik: false, ...(o.oneri === undefined || o.oneri === null ? {} : { oneri: o.oneri }) }; let v;
        if (a.tur === 'sec') v = o.secenek.some((x) => x[0] === ham) ? ham : null; else if (a.tur === 'uzun') v = bos(ham) ? null : String(ham); else if (a.tur === 'tarih') { const d = bos(ham) ? null : tarih(String(ham).trim()); v = d ? iso(d) : null; if (!d && !bos(ham)) b.kilit.push(`${etiket}: gg.aa.yyyy biçiminde yaz.`); } else { v = bos(ham) ? null : sayi(ham); if (Number.isNaN(v) || (v !== null && v < 0 && !o.negatif)) { b.kilit.push(`${etiket}: geçerli bir sayı değil.`); v = null; } }
        a.eksik = v === null; b.alanlar.push(a); if (a.eksik && a.zorunlu) b.kilit.push(`Eksik: ${etiket}`); return v === null && !a.zorunlu && a.tur === 'sayi' ? 0 : v;
      },
      satir(k, etiket, v, o = {}) { b.satirlar.push({ k, ad: etiket, v: v === null || v === undefined ? null : typeof v === 'number' ? r2(v) : v, t: o.t || 'tl', kaynak: o.kaynak || 'hesap', f: o.f || '', kalin: !!o.kalin }); return v; },
      yer(kulakcik, satir, v) { b.rehber.push({ kulakcik, satir, v: v === undefined ? null : v }); },
      // Verilen günün oranı ya da haddi. Yayımlanmamışsa beyanname kilitlenir ve null döner: başka yılın tutarı ya da tahmin kullanılmaz
      had(anahtar, gun) {
        const h = MUH.hadBul(anahtar, gun); if (h && h.durum === 'kesin') return h.deger;
        K.kilitle(`${MUH.HADLER[anahtar].ad}: ${String(gun).slice(0, 4)} tutarı ${h ? `Resmî Gazete'de kesinleşmedi (beklenen: ${h.kaynak})` : 'uygulamanın tablosunda yok'}. Tahminle hesap yapılmadı, fiş üretilmedi.`); return null;
      },
      kilitle(m) { b.kilit.push(m); }, uyar(m) { b.uyarilar.push(m); }, not(m) { b.notlar.push(m); },
      fis(ad_, l, t) { const x = fis(ad_, l, t); if (x) b.fisler.push(x); },
      karsi(ad_, beyan, mizan, aciklama, tol = KURUS) { if (p.bos) return true; const e = beyan === null || mizan === null; const fark = e ? null : r2(beyan - mizan); b.capraz.push({ beyanname: ad, ad: ad_, beyan: e && beyan === null ? null : r2(beyan), mizan: mizan === null ? null : r2(mizan), fark, durum: e ? 'eksik' : Math.abs(fark) <= tol ? 'tamam' : 'hata', aciklama: aciklama || '' }); return !e && Math.abs(fark) <= tol; },
      bitir(ek) { b.kilitli = b.kilit.length > 0; if (b.kilitli) { b.fisler = []; b.sonuc = null; b.rehber = b.rehber.map((x) => (x.sabit ? x : { ...x })); } if (ek) Object.assign(b, ek); return b; }
    };
    const bek = (ILGILI[id] || []).filter((a) => MUH.hadDegeri(a, aySon(p.yil, p.ay)) === null).map((a) => MUH.HADLER[a].ad);
    if (bek.length) K.uyar(`${p.yil} için Resmî Gazete'de kesinleşmedi: ${bek.join(', ')}. Tahmin yazılmadı; bunlara bağlı tutarları tebliğ yayımlanınca gir ya da kontrol et.`);
    return K;
  }
  const EH = [['evet', 'Evet'], ['hayir', 'Hayır']];
  const hep = (...x) => x.every((v) => v !== null && v !== undefined);

  /* ============================ 4) Beyannameler ============================ */
  /* ---------- Kısmi tevkifatlı satış ----------
   * 391'e yalnız satıcının payı yazılır: 100.000 TL + %20 KDV, 5/10 tevkifatta 391 = 10.000 TL. Matrahı 391 ÷ %20 ile bulmak 50.000 TL verir ve yanlıştır.
   * Bu yüzden 391'den bulunan matrah satış hesaplarıyla (600/601/602) karşılaştırılır; açıklanamayan satış varsa tevkifat ayrıştırması istenir. */
  const SATICI_PAY = [8, 7, 6, 5, 3, 1]; // …/10: KDVGUT I/C-2.1.3 tevkifat payları 2, 3, 4, 5, 7, 9; tam tevkifatta (10/10) 391 oluşmaz
  // Matrah, satıcı payı KDV ve orana uyan pay (…/10); komşu paylardan ayırt edilemeyecek kadar küçük ya da uymayan tutarda 0
  const payBul = (m, k, o, tol) => (m * o / 1000 > 2 * tol && SATICI_PAY.find((z) => Math.abs(k - r2(m * o * z / 1000)) <= tol)) || 0;
  // Muavinde satış fişi bazında aynı sınama: oran 391 alt hesabının adından, pay fişin kendi tutarlarından bulunur
  function tevkifatFis(har, oran) {
    const f = new Map(); const t = { m: 0, k: 0, n: 0, pay: new Set() };
    har.forEach((x) => { const sat = /^6[01][012]/.test(x.kod); if (!x.fis || (!sat && !x.kod.startsWith('391'))) return; const a = `${x.t}|${x.fis}`; if (!f.has(a)) f.set(a, { s: 0, k: {} }); const y = f.get(a); const v = x.a - x.b; if (sat) y.s = r2(y.s + v); else { const o = oran(x); y.k[o] = r2((y.k[o] || 0) + v); } });
    f.forEach((y) => { const o = Object.keys(y.k); if (o.length !== 1 || !Number(o[0]) || y.s <= 0) return; const z = payBul(y.s, y.k[o[0]], Number(o[0]), 0.05); if (z) { t.m = r2(t.m + y.s); t.k = r2(t.k + y.k[o[0]]); t.n++; t.pay.add(`${10 - z}/10`); } });
    return t;
  }

  function kdv1(veri, p, g) {
    const O = p.oran; const K = kurucu('kdv1', '1 No.lu KDV Beyannamesi', p, g, izleyen(p, O.gun.kdv1)); const H = erisim(veri, p); const b = K.b; const SATIS = ['600', '601', '602'];
    const topBak = (l) => r2(l.reduce((t, x) => t + x.bak, 0));
    const hes = r2(-H.ay('391')); const ind = H.ay('191'); const h198 = topBak(H.bekSec('198').filter((x) => SARTLI.test(fold(x.ad)) || /kdv/.test(fold(x.ad)))); const d192 = kdv192(H, H.bekSec('192'), (x) => x.bak); const t198 = Math.max(0, h198); const t192 = Math.max(0, d192.sartli); const dev = H.mu ? H.once('190') : H.bak('190'); const M = (s) => (H.mu ? {} : { f: s });
    const satisAy = r2(-H.ay([...SATIS, '610', '611', '612'])); const ihr = r2(-H.ay('601'));
    if (h198 < -KURUS || d192.sartli < -KURUS) K.kilitle('192/198\'deki ödeme şartlı KDV alacak bakiye veriyor: aynı tutar hem 191\'e aktarım fişiyle hem KDV-1 mahsubuyla kapatılmış olabilir. Önce düzelt.');
    if (H.aktarim > 0) K.uyar(`Bu ay 192/198'den 191'e ${TL(H.aktarim)} aktarılmış ve indirime alındı. KDV-2'si süresinde ödenip belgenin ayındaki KDV-1'de indirildiyse burada ikinci kez indirme.`);
    if (d192.belirsiz > KURUS) K.uyar(`192 Diğer KDV'de türü belli olmayan ${TL(d192.belirsiz)} var ve indirime alınmadı: ödeme bekleyen 2 No.lu KDV ise alt hesap adına "ödeme şartlı", ihraç kayıtlı satışınsa "tecil" yaz.`);
    if (!H.mu && !hes && !ind && H.bak(SATIS) < 0) K.kilitle('191 ve 391 sıfır: KDV mahsubu yapılmış mizan. Mahsuptan ÖNCEKİ mizanı ya da muavini yükle.'); if (hes < 0 || ind < 0 || dev < 0) K.kilitle('191/391/190 ters bakiyeli; önce mizanı düzelt.');
    // Oran kırılımı yalnız alt hesap ADINDAN okunur (kod sonundaki 01, 10, 20 sıra numarası olabilir)
    const l = H.aySec('391'); const oran = (x) => { const m = x.ad.match(/%\s*(\d{1,2})(?!\d)/); return m && O.kdvOran.includes(Number(m[1])) && !/tevkif|ilave|iade|duzelt|sorumlu/.test(fold(x.ad)) ? Number(m[1]) : 0; };
    const oto = l.length > 0 && l.every(oran); const mat = {}; let tevM = 0; let tevK = 0; let ilave = 0; let disi = 0; let sorTev = false; const k391 = (o) => r2(l.filter((x) => oran(x) === o).reduce((t, x) => t - x.bak, 0)); const matT = () => r2(O.kdvOran.reduce((t, o) => t + (mat[o] || 0), 0));
    if (oto) O.kdvOran.forEach((o) => { mat[o] = r2(k391(o) * 100 / o); });
    else { O.kdvOran.forEach((o) => { mat[o] = K.iste(`m${o}`, `%${o} KDV'li teslim ve hizmet matrahı`, { ipucu: `391'in alt hesap adlarında oran yok; 391 toplamı ${TL(hes)}` }); }); tevM = K.iste('tevM', 'Kısmi tevkifatlı satış matrahı'); tevK = K.iste('tevK', 'Kısmi tevkifatlı satışta senin beyan edeceğin KDV', { ipucu: 'Tevkifattan sonra kalan kısım' }); ilave = K.iste('ilave', 'İlave edilecek KDV (KKEG, zayi mal, iade)'); }
    const ist = K.iste('istisna', 'İstisna kapsamındaki teslim ve hizmet (ihracat dahil)', { zorunlu: ihr > 0, ipucu: ihr > 0 ? `601 dönem tutarı ${TL(ihr)}` : 'Yoksa boş bırak' }); const dig = K.iste('diger', 'Sabit kıymet satışı ve hasılat dışı KDV\'li işlem (matrahın içinde olan)', { zorunlu: false, ipucu: 'Çapraz kontrolde 600 ile farkı açıklar' });

    // Dönemin brüt satışı: muavin, dönem mizanı ve Ocak'ta doğrudan; kümülatif mizanda önceki ayların bedeli yazılınca bilinir
    const oncHam = bos(g['kdv1.oncekiMatrah']) ? NaN : sayi(g['kdv1.oncekiMatrah']); const donemlik = H.mu || p.kapsam === 'donem'; const onceki = donemlik ? 0 : oncHam >= 0 ? oncHam : p.ay === 1 ? 0 : null;
    const satis = onceki === null ? null : r2(-H.ay(SATIS) - onceki); const esik = satis === null ? 0 : Math.max(KURUS, Math.min(1000, r2(Math.abs(satis) * 0.001))); // yuvarlama payı: tevkifat sınırındaki tek bir fatura bile bunun üstünde fark verir
    const acik = () => (satis === null || !hep(...O.kdvOran.map((o) => mat[o]), tevM, ist) ? null : r2(satis - matT() - tevM - ist + dig)); // KDV-1 matrahında görünmeyen satış
    // İade ve iskonto (610, 611, 612) kaydına göre 391'i azaltmış ya da 191'e yazılmış olabilir: farkı bunların biri ya da birkaçı tam açıklıyorsa açık yoktur
    const dusulen = ['610', '611', '612'].reduce((l, k) => { const t = r2(H.ay(k)); return t > 0 ? [...l, ...l.map((x) => r2(x + t))] : l; }, [0]); const kalan = (f) => (f === null ? null : dusulen.some((x) => Math.abs(r2(f - x)) <= esik) ? 0 : f);
    const DISI = ['Satışta olup KDV-1 matrahına girmeyen tutar', { ipucu: 'Önceki ay beyan edilen avans, KDV\'siz gelir, özel matrah farkı; yoksa 0. İstisnayı yukarıdaki alana yaz' }]; let sinanmadi = false;
    if (oto) {
      const a0 = kalan(acik()); const F = H.mu ? tevkifatFis(H.ayHar, oran) : null; sorTev = a0 !== null && (a0 > esik || (a0 < -esik && !!F && F.m > 0));
      const dolu = O.kdvOran.filter((o) => k391(o) > 0); const S = a0 === null ? 0 : r2(satis - ist + dig); const z = !F && dolu.length === 1 ? payBul(S, k391(dolu[0]), dolu[0], KURUS) : 0; // mizanda fiş yok: yalnız satışın tamamı aynı oranda tevkifatlıysa öneri çıkar
      const on = !sorTev ? null : F && F.m > 0 ? { m: F.m, k: F.k, s: `Muavinde ${F.n} satış fişi ${[...F.pay].sort().join(', ')} tevkifata uyuyor` } : z ? { m: S, k: k391(dolu[0]), s: `Satışın tamamı ${10 - z}/10 tevkifatlıysa` } : null;
      if (sorTev || satis === null) {
        const z1 = sorTev; tevM = K.iste('tevM', 'Kısmi tevkifatlı satış matrahı', { zorunlu: z1, oneri: on && on.m, ipucu: on ? `${on.s}: ${TL(on.m)}` : z1 ? `Satış ${TL(satis)}, 391'den bulunan matrah ${TL(matT())}: ${TL(Math.abs(a0))} ${a0 > 0 ? 'açıkta' : 'fazla'}. Tevkifatlı satış yoksa 0` : 'Varsa yaz: 391\'de yalnız senin payın durur, matrah 391\'den bulunamaz' });
        tevK = K.iste('tevK', 'Kısmi tevkifatlı satışta senin beyan edeceğin KDV', { zorunlu: z1 || tevM > 0, oneri: on && on.k, ipucu: on ? `Satıcı payı ${TL(on.k)}` : 'Tevkifattan sonra 391\'e yazdığın kısım; tam tevkifatta 0' });
      }
      if (sorTev) disi = K.iste('disi', ...DISI);
      if (satis === null && !tevM && hes > 0) { // aylık satış bilinmiyor: hiç değilse yılbaşından beri satış ile 391'in alacak toplamı karşılaştırılır
        const sY = r2(-H.bak(SATIS)); const mY = r2(O.kdvOran.reduce((t, o) => t + H.sec('391').filter((x) => oran(x) === o).reduce((n, x) => n + x.a, 0) * 100 / o, 0) - H.bak('601')); const eY = Math.max(KURUS, Math.min(1000, r2(Math.abs(sY) * 0.001))); sinanmadi = !dusulen.some((x) => Math.abs(r2(sY - mY - x)) <= eY);
        if (sinanmadi) K.uyar(`Matrah 391 tutarından bulundu, satışlarla sınanamadı (yılbaşından beri satış ${TL(sY)}, 391 alacak toplamına göre matrah ${TL(mY)}). Kısmi tevkifatlı satış varsa matrah düşük çıkar: önceki ayların bedelini ya da tevkifatlı satış alanlarını doldur.`);
      }
    }

    /* Ayrıştırma hem KDV hem matrah bazında sınanır; tutmazsa beyanname kilitli kalır */
    let tevP = ''; const enCok = (o) => r2(tevM * o * SATICI_PAY[0] / 1000); // 2/10 tevkifatta satıcıda kalan
    if (hep(tevM, tevK) && (tevM || tevK)) {
      const uygun = O.kdvOran.filter((o) => !oto || (k391(o) > 0 && tevK <= k391(o) + KURUS)); const tam = uygun.filter((o) => payBul(tevM, tevK, o, KURUS)); const olur = uygun.filter((x) => tevK <= enCok(x) + KURUS); const pay = {};
      if (!tevM) K.kilitle('Tevkifatlı satışta matrah ve satıcı payı KDV birlikte girilmeli.');
      else if (!tevK) tevP = 'Tam tevkifat (10/10): satıcı KDV beyan etmez';
      else if (!olur.length && !(oto && O.kdvOran.filter((x) => k391(x) > 0).length > 1)) { tevP = null; K.kilitle(`Tevkifat ayrıştırması tutmuyor: ${TL(tevM)} matrahta satıcı payı en çok ${TL(enCok(O.kdvOran[0]))} olabilir (%${O.kdvOran[0]} KDV, 2/10 tevkifat), girilen ${TL(tevK)}${oto && O.kdvOran.every((x) => tevK > k391(x) + KURUS) ? '; 391\'de de bu kadar KDV yok' : ''}.`); }
      else {
        let o = tam.length === 1 ? tam[0] : olur.length === 1 && uygun.length === 1 ? olur[0] : 0; const dolu = O.kdvOran.filter((x) => k391(x) > 0);
        if (oto && (!o || dolu.length > 1)) { // 391'de birden çok oran var: tutar tek bir oranı göstermiyorsa hangisi olduğunu kullanıcı söyler, gösteriyorsa düzeltebilir
          const sc = K.iste('tevO', 'Tevkifatlı satışın KDV oranı', { zorunlu: !o, tur: 'sec', secenek: [...olur.map((x) => [String(x), `%${x}`]), ['karisik', 'Birden çok oran var']], ipucu: o ? `Tutara göre %${o}; farklıysa seç` : '' }); if (sc) o = Number(sc) || 0; else if (!o) tevP = null;
          if (sc === 'karisik') { dolu.forEach((x) => { pay[x] = K.iste(`tevK${x}`, `Satıcı payı KDV'nin %${x} oranlı kısmı`, { ipucu: `391'de %${x}: ${TL(k391(x))}` }); }); const t = dolu.map((x) => pay[x]); if (!hep(...t)) tevP = null; else if (Math.abs(r2(t.reduce((n, x) => n + x, 0) - tevK)) > KURUS) K.kilitle(`Oranlara dağıttığın satıcı payı ${TL(t.reduce((n, x) => n + x, 0))}, toplam ${TL(tevK)} ile tutmuyor.`); else tevP = 'Birden çok KDV oranında tevkifat'; }
        } else if (!o) tevP = tam.length ? tam.map((x) => `KDV %${x} ise ${10 - payBul(tevM, tevK, x, KURUS)}/10 tevkifat`).join(', ') : 'Karışık KDV ya da tevkifat oranı';
        if (o) { pay[o] = tevK; const z = payBul(tevM, tevK, o, KURUS); tevP = z ? `${10 - z}/10 tevkifat, KDV %${o}` : `KDV %${o}, karışık tevkifat oranı (satıcı payı %${yuzde(r2(tevK / tevM * 10000 / o))})`; }
        if (tevP && !tam.length) K.uyar('Satıcı payı tek bir tevkifat oranına uymuyor: beyannamede her KDV ve tevkifat oranı ayrı satırdır, fatura listesinden ayır.');
        if (oto) Object.keys(pay).map(Number).filter((x) => pay[x] !== null).forEach((x) => { if (pay[x] > k391(x) + KURUS) K.kilitle(`%${x} oranında satıcı payı ${TL(pay[x])}, 391'deki ${TL(k391(x))} tutarını aşıyor.`); mat[x] = r2(Math.max(0, k391(x) - pay[x]) * 100 / x); }); // 391'deki satıcı payı, tevkifatsız satışın matrahını şişirmez
      }
    }
    if (!oto) { const a = kalan(acik()); if (a !== null && a > esik) { sorTev = true; disi = K.iste('disi', ...DISI); } }
    if (sorTev) { const a = acik(); const k = a === null || !hep(tevK, disi) || tevP === null ? null : kalan(r2(a - disi)); if (k !== null && Math.abs(k) > esik) K.kilitle(`KDV-1 matrahı satışlarla tutmuyor: satış ${TL(satis)}, beyan edilen matrah ${TL(r2(matT() + tevM + ist - dig))}${disi ? `, matrah dışı ${TL(disi)}` : ''}, açıklanamayan ${TL(k)}.`); }
    const belirsiz = oto && sorTev && (!hep(tevM, tevK) || tevP === null); const mg = (o) => (belirsiz && k391(o) > 0 ? null : mat[o]); // ayrıştırma bitmeden 391'den bulunan matrah yazılmaz

    const tevSatir = !oto || tevM !== 0 || tevK !== 0; O.kdvOran.forEach((o) => { K.satir(`m${o}`, `%${o} matrah${sinanmadi && mat[o] ? ' (satışla sınanmadı)' : ''}`, mg(o), { kaynak: oto ? 'mizan' : 'giris' }); K.satir(`k${o}`, `%${o} hesaplanan KDV`, mg(o) === null ? null : mat[o] * o / 100, { f: `ROUND({m${o}}*${o / 100},2)` }); }); if (tevSatir) { K.satir('tevM', 'Kısmi tevkifatlı işlem matrahı', tevM, { kaynak: 'giris' }); K.satir('tevK', 'Kısmi tevkifatlı işlem KDV\'si (satıcı payı)', tevK, { kaynak: 'giris' }); if (tevP) K.satir('tevP', 'Tevkifat denetimi', tevP, { t: 'metin' }); K.satir('ilave', 'İlave edilecek KDV', ilave, { kaynak: 'giris' }); } else { K.satir('tevK', 'Tevkifatlı / ilave KDV', 0, { kaynak: 'mizan' }); K.satir('ilave', 'İlave edilecek KDV', 0, { kaynak: 'mizan' }); }
    const hv = O.kdvOran.map((o) => mat[o]); const hesB = !belirsiz && hep(...hv, tevK, ilave) ? r2(O.kdvOran.reduce((t, o) => t + r2(mat[o] * o / 100), 0) + tevK + ilave) : null; K.satir('hes', 'Toplam hesaplanan KDV', hesB, { f: 'ROUND({k20}+{k10}+{k1}+{tevK}+{ilave},2)', kalin: true });
    if (!K.karsi('Hesaplanan KDV ↔ 391', hesB, hes, 'Oran kırılımı 391 ile aynı olmalı') && hesB !== null) K.kilitle(`Hesaplanan KDV (${TL(hesB)}) 391 ile (${TL(hes)}) tutmuyor.`);
    const s191 = r2(H.aySec('191').filter(sartli).reduce((t, x) => t + (H.mu ? x.b : x.bak), 0)); const teyitli = topBak(H.aySec('191').filter((x) => SARTLI.test(fold(x.ad)) && !sartli(x))); const sart = r2(s191 + t198 + t192); let od = 'evet'; if (sart > 0) od = K.iste('kdv2Odendi', `KDV-2 ayın ${O.gun.kdv2}'inde ödendi mi? (${TL(sart)} ödeme şartlı)`, { tur: 'sec', secenek: EH, ipucu: 'Ödenmeden 191\'de indirilemez (KDVK 9, 29)' });
    const dus = od === 'hayir' ? sart : 0; const ind191 = r2(ind - (od === 'hayir' ? s191 : 0)); const i198 = od === 'hayir' ? 0 : t198; const i192 = od === 'hayir' ? 0 : t192; const indT = r2(ind191 + i198 + i192); const sor = r2((od === 'evet' ? sart : 0) + teyitli); // 109. satır: ödemesi teyit edilen 2 No.lu KDV
    K.satir('i108', 'Yurt içi alım ve ithalat KDV\'si (191)', r2(indT - sor), { kaynak: 'mizan' }); K.satir('i109', 'Sorumlu sıfatıyla ödenen KDV', od === null ? null : sor, { kaynak: 'mizan' }); K.satir('dev', 'Önceki dönemden devreden KDV (190)', dev, { kaynak: 'mizan', ...M('[190:B]') });
    const topI = od === null ? null : r2(indT + dev); K.satir('ind', 'Toplam indirimler', topI, { f: '{i108}+{i109}+{dev}', kalin: true }); if (dus) K.uyar(`${TL(dus)} ödeme şartlı KDV bu ay indirilmedi; KDV-2 ödenince indirilir.`);
    const fark = hep(hesB, topI) ? r2(hesB - topI) : null; const iadeUst = fark === null ? null : Math.max(0, -fark); const iade = ihr > 0 || ist > 0 ? K.iste('iade', 'Bu dönem iadesi istenen KDV (KDVK 11, 32)', { ipucu: 'Yüklenilen KDV listesinden; istemiyorsan 0' }) : 0; if (hep(iade, iadeUst) && iade > iadeUst) K.kilitle(`İade tutarı devreden KDV'yi (${TL(iadeUst)}) aşamaz.`);
    const ode = fark === null ? null : Math.max(0, fark); const yeni = hep(fark, iade) ? r2(Math.max(0, -fark) - iade) : null; K.satir('iade', 'İade edilecek KDV', iade, { kaynak: 'giris' }); K.satir('ode', 'Ödenecek KDV (360)', ode, { f: 'MAX(0,ROUND({hes}-{ind},2))', kalin: true }); K.satir('yeni', 'Sonraki döneme devreden KDV (190)', yeni, { f: 'MAX(0,ROUND({ind}-{hes},2))-{iade}', kalin: true });
    const tM = oto ? tevM || 0 : tevM; const bedel = hep(...hv, tM, ist) ? r2(hv.reduce((t, x) => t + x, 0) + tM + ist) : null; K.satir('bedel', 'Teslim ve hizmet bedeli (aylık)', belirsiz ? null : bedel, { f: `{m20}+{m10}+{m1}${tevSatir ? '+{tevM}' : ''}+${ist || 0}` });
    if (donemlik) K.karsi('KDV-1 matrahı ↔ 600/601/602 (net, dönem)', bedel === null ? null : r2(bedel - dig + (disi || 0)), satisAy, 'Fark: avans/sabit kıymet faturası, 602 KDV\'siz gelir, dönem kayması');
    else { const o = K.iste('oncekiMatrah', 'Önceki ayların KDV-1 teslim ve hizmet bedeli toplamı', { zorunlu: false, ipucu: `Kümülatif kontrol için; Ocak ayındaysan 0. Mizanda ${TL(-H.bak([...SATIS, '610', '611', '612']))} net satış var` }); const vr = !bos(g['kdv1.oncekiMatrah']) || p.ay === 1; K.karsi('KDV-1 kümülatif matrah ↔ 600/601/602 (net)', vr && bedel !== null ? r2(bedel + o - dig + (disi || 0)) : null, r2(-H.bak([...SATIS, '610', '611', '612'])), 'Fark: avans/sabit kıymet faturası, 602 KDV\'siz gelir, iade (610)'); }
    O.kdvOran.forEach((o) => { if (mg(o) === null || mat[o]) K.yer('Matrah › Tevkifat Uygulanmayan İşlemler', `Matrah, KDV oranı %${o}${sinanmadi ? ' (satışla sınanmadı)' : ''}`, mg(o)); }); if (tevM === null || tevM) K.yer('Matrah › Kısmi Tevkifat Uygulanan İşlemler', `İşlem türü kodu + matrah + oran + tevkifat oranı (her tür ayrı satır)${tevP && tevM ? `: ${tevP}` : ''}`, tevM); if (ilave) K.yer('Matrah › Diğer İşlemler', 'İlave edilecek KDV (uygun işlem türü kodu)', ilave);
    K.yer('İndirimler', 'Önceki Dönemden Devreden İndirilecek KDV', dev); K.yer('İndirimler', '108 Yurtiçi Alımlara İlişkin KDV (ithalat payını 110 satırına ayır)', r2(indT - sor)); if (sor) K.yer('İndirimler', '109 Sorumlu Sıfatıyla Beyan Edilen KDV', sor); K.yer('İndirimler', 'Bu Döneme Ait İndirilecek KDV\'nin Oranlara Göre Dağılımı', 'Alış listesinden doldur (toplam 108+109+110)'); if (ist || ihr) K.yer('İstisnalar', 'İstisna kodu + teslim bedeli + yüklenilen KDV', ist); K.yer('Sonuç Hesapları', 'Teslim ve Hizmetlerin Karşılığını Teşkil Eden Bedel (aylık)', belirsiz ? null : bedel); K.yer('Sonuç Hesapları', 'Ödenmesi Gereken KDV', ode); K.yer('Sonuç Hesapları', 'Sonraki Döneme Devreden KDV', yeni); K.yer('Sonuç Hesapları', 'Kredi Kartı ile Tahsil Edilen Bedel (KDV dahil)', 'POS/banka raporundan doldur');
    if (!b.kilit.length) {
      K.fis('KDV mahsup', [['B', '391', 'Hesaplanan KDV', hes], ['A', '191', 'İndirilecek KDV', ind191], ['A', '192', 'Diğer KDV', i192, 'KDV-2 ödendi'], ['A', '198', 'Diğer Çeşitli Dönen Varlıklar', i198, 'KDV-2 ödendi'], ['A', '190', 'Devreden KDV (önceki)', dev], ['A', '360', 'Ödenecek Vergi ve Fonlar – KDV-1', Math.max(0, r2(hes - indT - dev)), `Son gün ${b.sure.son.split('-').reverse().join('.')}`], ['B', '190', 'Devreden KDV (yeni)', Math.max(0, r2(indT + dev - hes))]], aySon(p.yil, p.ay)); if (iade) K.fis('KDV iade alacağı', [['B', '136', 'Diğer Çeşitli Alacaklar – KDV İadesi', iade, 'KDVK 32'], ['A', '190', 'Devreden KDV', iade]], aySon(p.yil, p.ay));
      b.sonuc = ode ? { ad: 'Ödenecek KDV', v: ode } : { ad: 'Devreden KDV', v: yeni };
    }
    K.not('KKEG niteliğindeki giderlerin KDV\'si 191\'de kalmamalı (KDVK 30/d).'); return K.bitir({ bedel });
  }

  const kdv2Yap = (id, adi, hasilat) => (veri, p, g) => {
    const O = p.oran; const K = kurucu(id, adi, p, g, izleyen(p, O.gun.kdv2)); if (hasilat) K.not('KDV2B yalnız hasılat esaslı KDV mükelleflerinin sorumlu sıfatıyla beyanıdır; ödenen KDV indirilemez, gider/maliyet yazılır. Gerçek usulde KDV-2 kullanılır.'); const H = erisim(veri, p); const b = K.b; const l360 = H.sec('360').filter((x) => tur360(x) === 'kdv2'); const miz = r2(l360.reduce((t, x) => t - x.bak, 0)); const z = miz !== 0;
    const km = K.iste('kismiM', 'Kısmi/tam tevkifatlı yurt içi alış matrahı', { zorunlu: z, ipucu: 'Tevkifatlı fatura listesinden' }); const kk = K.iste('kismiK', 'Tevkif edilen KDV (yurt içi)', { zorunlu: z, ipucu: z ? `360 sorumlu KDV alt hesabı ${TL(miz)}` : '' }); const ym = K.iste('ydM', `Yurt dışından alınan hizmet matrahı (KDV %${O.sorumluKdv})`, { zorunlu: z });
    const y10 = K.iste('yd10M', 'Yurt dışından alınan, %10 oranına tabi hizmet matrahı', { zorunlu: false, ipucu: 'Çoğu hizmet %20\'dir; yoksa boş bırak' });
    if (!z && !km && !kk && !ym && !y10) { K.not('360\'ta sorumlu sıfatıyla KDV alt hesabı yok. Tevkifatlı alış ya da yurt dışı hizmet varsa alanları doldur; yoksa KDV-2 verilmez.'); return K.bitir({ gerekmez: true }); }
    const yk = ym === null ? null : r2(ym * O.sorumluKdv / 100); const yk10 = r2(y10 * 0.1); const top = hep(kk, yk) ? r2(kk + yk + yk10) : null; K.satir('kismiM', 'Tevkifatlı yurt içi alış matrahı', km, { kaynak: 'giris' }); K.satir('kismiK', 'Tevkif edilen KDV', kk, { kaynak: 'giris' }); K.satir('ydM', 'Yurt dışı hizmet matrahı', ym, { kaynak: 'giris' }); K.satir('ydK', 'Yurt dışı hizmet KDV\'si', yk, { f: `ROUND({ydM}*${O.sorumluKdv / 100},2)` });
    if (y10) { K.satir('yd10M', 'Yurt dışı hizmet matrahı (%10)', y10, { kaynak: 'giris' }); K.satir('yd10K', 'Yurt dışı hizmet KDV\'si (%10)', yk10, { f: 'ROUND({yd10M}*0.1,2)' }); } K.satir('ode', 'Ödenecek KDV-2', top, { f: `{kismiK}+{ydK}${y10 ? '+{yd10K}' : ''}`, kalin: true });
    if (hep(km, kk) && kk > r2(km * 0.2) + KURUS) K.kilitle('Tevkif edilen KDV, matrahın %20\'sinden büyük olamaz.'); if (hep(km, kk) && !km !== !kk) K.kilitle('Matrah ve tevkif edilen KDV birlikte girilmeli.'); if (!K.karsi('KDV-2 ↔ 360 sorumlu KDV', top, miz, 'Fark: kaydedilmemiş tevkifatlı fatura ya da yanlış alt hesap') && top !== null) K.kilitle('KDV-2 tutarı 360 alt hesabıyla tutmuyor; önce kaydı düzelt.');
    const topla = (l) => r2(l.reduce((t, x) => t + (H.mu ? x.b : x.bak), 0)); const al = H.mu ? H.aySec : H.sec; const s191 = topla(al('191').filter(sartli)); const s19 = r2(kdv192(H, al('192'), (x) => (H.mu ? x.b : x.bak)).sartli + topla(al('198').filter((x) => SARTLI.test(fold(x.ad)) || /kdv/.test(fold(x.ad))))); const sart = r2(s191 + s19);
    if (!hasilat) K.karsi('KDV-2 ↔ ödeme şartlı 191/192/198', top, sart, 'Ödenene kadar ayrı alt hesapta izlenmeli; genel 191\'e yazıldıysa ayır. Ödeme teyidiyle 191\'e aktarıldıysa fark olağandır');
    K.yer('Vergi Bildirimi › Tam Tevkifat Uygulanan İşlemlere Ait Bildirim', 'Yurt dışı hizmet: işlem türü + matrah + oran', ym === null ? null : r2(ym + y10)); K.yer('Vergi Bildirimi › Kısmi Tevkifat Uygulanan İşlemlere Ait Bildirim', 'İşlem türü kodu + matrah + KDV oranı + tevkifat oranı (her tür ayrı satır)', km); K.yer('Ekler', 'Satıcı VKN, ad, fatura matrahı ve tevkif edilen KDV', 'Fatura listesinden doldur'); K.yer('Sonuç', 'Ödenmesi Gereken KDV', top);
    if (!b.kilit.length && top) {
      K.fis('KDV-2 ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar – Sorumlu KDV', top], ['A', '102', 'Bankalar', top]], b.sure.son);
      // 191 içindeki aktarım: ödeme şartlı alt hesap → genel alt hesap. 192/198'deki tutarı KDV-1 mahsup fişi kapatır; burada ayrıca aktarılırsa iki kez indirilir
      if (!hasilat && s191 > 0 && Math.abs(sart - top) <= KURUS) K.fis('Ödeme şartlı KDV\'nin indirime alınması', [['B', '191.01', 'İndirilecek KDV', s191, 'KDV-2 ödendikten sonra; aynı dönemin KDV-1\'inde indirilir'], ['A', '191.ÖŞ', 'İndirilecek KDV – Ödeme Şartlı', s191]], b.sure.son);
      if (!hasilat && s19 > 0) K.not(`192/198'de bekleyen ${TL(s19)}: KDV-2 ödenince KDV-1 mahsup fişi kapatır. 191'e ayrıca aktarma; aynı KDV iki kez indirilmiş olur.`);
      b.sonuc = { ad: `Ödenecek ${hasilat ? 'KDV-2B' : 'KDV-2'}`, v: top };
    }
    return K.bitir();
  };
  const kdv2 = kdv2Yap('kdv2', '2 No.lu KDV Beyannamesi (sorumlu sıfatıyla)', false);
  const kdv2b = kdv2Yap('kdv2b', 'KDV2B – Hasılat Esaslı Mükellefin Sorumlu Sıfatıyla KDV Beyannamesi', true);

  const odemeFisi = (K, ad, v) => { if (!K.b.kilit.length && v) K.fis(`${ad} ödemesi`, [['B', '360', 'Ödenecek Vergi ve Fonlar', v], ['A', '102', 'Bankalar', v]], K.b.sure.son || ''); };
  const sonucYaz = (K, ad, v) => { if (!K.b.kilit.length) K.b.sonuc = { ad, v }; };
  function kdv3(veri, p, g) {
    const O = p.oran; const K = kurucu('kdv3', '3 No.lu KDV Beyannamesi (elektronik hizmet sunucuları)', p, g, izleyen(p, O.gun.kdv3)); const m = {}; O.kdvOran.forEach((o) => { m[o] = K.iste(`m${o}`, `%${o} matrah: KDV mükellefi olmayan gerçek kişilere elektronik hizmet`, { ipucu: 'Yoksa 0' }); K.satir(`m${o}`, `%${o} matrah`, m[o], { kaynak: 'giris' }); K.satir(`k${o}`, `%${o} KDV`, m[o] === null ? null : m[o] * o / 100, { f: `ROUND({m${o}}*${o / 100},2)` }); K.yer('Matrah', `%${o} oranındaki hizmet bedeli (TL)`, m[o]); });
    const ind = K.iste('ind', 'Bu hizmetler için Türkiye\'den alınan mal ve hizmetin KDV\'si', { zorunlu: false }); K.satir('ind', '(−) İndirilecek KDV', ind, { kaynak: 'giris' }); const v = hep(m[20], m[10], m[1]) ? r2(Math.max(0, O.kdvOran.reduce((t, o) => t + r2(m[o] * o / 100), 0) - ind)) : null; K.satir('ode', 'Ödenecek KDV-3', v, { f: 'MAX(0,ROUND({k20}+{k10}+{k1}-{ind},2))', kalin: true }); K.yer('Sonuç', 'Ödenmesi gereken KDV', v); K.not('Türkiye\'de yerleşik olmayan dijital hizmet sağlayıcısı verir. Türkiye\'deki şirket yurt dışından hizmet alırsa KDV-3 değil KDV-2 verir.'); sonucYaz(K, 'Ödenecek KDV-3', v); return K.bitir();
  }
  function kdv4(veri, p, g) {
    const O = p.oran; const K = kurucu('kdv4', '4 No.lu KDV Beyannamesi (hasılat esaslı)', p, g, izleyen(p, O.gun.kdv4)); const H = erisim(veri, p); const h = K.iste('hasilat', 'Aylık hasılat (KDV dahil, destek ve teşvikler dahil)', { ipucu: p.bos ? '' : `600 dönem hareketi ${TL(-H.ay('600'))}${H.mu || p.kapsam === 'donem' ? '' : ' (mizan kümülatif)'}` }); const o = K.iste('oran', 'Hasılat esaslı KDV oranı (%)', { ipucu: `Şehir içi toplu taşımada %${String(O.kdvHasilat).replace('.', ',')}; başka sektörde Cumhurbaşkanı kararına bak` }); if (o !== null && o > 20) K.kilitle('Oran en yüksek KDV oranını (%20) aşamaz.');
    const v = hep(h, o) ? r2(h * o / 100) : null; K.satir('h', 'Hasılat (KDV dahil)', h, { kaynak: 'giris' }); K.satir('o', 'Oran', o === null ? null : 1, { t: 'yuzde', kaynak: 'giris' }); if (o !== null) K.b.satirlar[K.b.satirlar.length - 1].v = o / 100; K.satir('ode', 'Ödenecek KDV-4', v, { f: 'ROUND({h}*{o},2)', kalin: true }); K.karsi('KDV-4 ↔ 360 KDV', v, t360(H, 'kdv1'), 'Fark: tahakkuk kaydı eksik'); K.yer('Matrah', 'Hasılat (KDV dahil)', h); K.yer('Sonuç', 'Ödenmesi gereken KDV', v); K.not('Hasılat esasında alış KDV\'si indirilemez; sorumlu sıfatıyla KDV için KDV2B verilir.'); odemeFisi(K, 'KDV-4', v); sonucYaz(K, 'Ödenecek KDV-4', v); return K.bitir();
  }

  const muhsgkYap = (id, adi, yalnizUcret) => (veri, p, g) => {
    const O = p.oran; const K = kurucu(id, adi, p, g, izleyen(p, O.gun.muhsgk)); const H = erisim(veri, p); const b = K.b; const X = H; const top = (...t) => r2(X.sec('360').filter((x) => t.includes(tur360(x))).reduce((n, x) => n - x.bak, 0)); const m361 = r2(X.sec('361').reduce((t, x) => t - x.bak, 0)); const mgv = top('ucretGv'); const mdv = top('ucretDv'); const mk = top('kira'); const ms = top('smk');
    const n = K.iste('calisan', 'Çalışan sayısı', { ipucu: 'Çalışan yoksa 0; ücret alanları istenmez' }); const v = n !== 0; const I = (k, e, i) => (v ? K.iste(k, e, { ipucu: i }) : 0);
    const br = I('brut', 'Toplam brüt ücret', 'Bordro icmalinden'); const gv = I('gv', 'Kesilen gelir vergisi (asgari ücret istisnası düşülmüş)', mgv ? `360 ücret stopajı ${TL(mgv)}` : ''); const dv = I('dv', 'Kesilen damga vergisi', mdv ? `360 ücret damga ${TL(mdv)}` : ''); const si = I('sgkIsci', 'SGK + işsizlik işçi payı', m361 ? `361 toplamı ${TL(m361)}` : ''); const sv = I('sgkIsveren', 'SGK + işsizlik işveren payı (teşvik düşülmüş)', '');
    const hz = v ? K.iste('hizmet', 'SGK hizmet listesi (TCKN, gün, PEK, meslek kodu, belge türü) bordroyla kontrol edildi mi?', { tur: 'sec', secenek: EH }) : 'evet'; if (hz === 'hayir') K.kilitle('SGK hizmet listesi hazır değil: MUHSGK bu bilgi olmadan verilemez.');
    const S = (k, e, o2) => (yalnizUcret ? 0 : K.iste(k, e, o2)); const kb = S('kira', 'GVK 94/5: brüt işyeri kirası', { ipucu: mk ? `360 kira stopajı ${TL(mk)} → brüt ${TL(mk * 100 / O.stopajKira)}` : 'Yoksa 0' }); const sb = S('smk', 'GVK 94/2: brüt serbest meslek ödemesi', { ipucu: ms ? `360 SMK stopajı ${TL(ms)} → brüt ${TL(ms * 100 / O.stopajSmk)}` : 'Yoksa 0' }); const dm = S('digerM', 'Diğer stopaj matrahı (hakediş, kâr payı, gider pusulası, pazaryeri…)', { ipucu: 'Yoksa 0' }); const ds = S('digerS', 'Diğer stopaj tutarı'); if (hep(dm, ds) && ds > dm) K.kilitle('Diğer stopaj, matrahından büyük olamaz.');
    const ks = kb === null ? null : r2(kb * O.stopajKira / 100); const ss = sb === null ? null : r2(sb * O.stopajSmk / 100); const vergi = hep(gv, dv, ks, ss, ds) ? r2(gv + dv + ks + ss + ds) : null; const prim = hep(si, sv) ? r2(si + sv) : null; const net = hep(br, gv, dv, si) ? r2(br - gv - dv - si) : null; if (net !== null && net < 0) K.kilitle('Kesintiler brüt ücretten büyük.'); if (hep(br, si) && br && si > r2(br * 0.15) + KURUS) K.uyar('İşçi payı brütün %15\'ini aşıyor; bordro icmalini kontrol et.');
    [['brut', 'Brüt ücret', br], ['gv', 'Ücret gelir vergisi stopajı', gv], ['dv', 'Ücret damga vergisi', dv]].forEach((x) => K.satir(...x, { kaynak: 'giris' })); K.satir('kira', 'Brüt kira', kb, { kaynak: 'giris' }); K.satir('kiraS', `Kira stopajı %${O.stopajKira}`, ks, { f: `ROUND({kira}*${O.stopajKira / 100},2)` }); K.satir('smk', 'Brüt serbest meslek ödemesi', sb, { kaynak: 'giris' }); K.satir('smkS', `Serbest meslek stopajı %${O.stopajSmk}`, ss, { f: `ROUND({smk}*${O.stopajSmk / 100},2)` }); K.satir('digerS', 'Diğer stopaj', ds, { kaynak: 'giris' }); K.satir('vergi', 'Ödenecek vergi toplamı', vergi, { f: '{gv}+{dv}+{kiraS}+{smkS}+{digerS}', kalin: true }); K.satir('sgkIsci', 'İşçi primi', si, { kaynak: 'giris' }); K.satir('sgkIsveren', 'İşveren primi', sv, { kaynak: 'giris' }); K.satir('prim', 'Ödenecek SGK primi', prim, { f: '{sgkIsci}+{sgkIsveren}', kalin: true }); K.satir('net', 'Net ücret (335)', net, { f: '{brut}-{gv}-{dv}-{sgkIsci}' });
    // Ücret damgası MUHSGK'da beyan edilir ama çoğunlukla 360 Damga'da izlenir: stopaj karşılaştırmasına girmez, toplam damga kontrolü hazirla()'da yapılır
    const stB = hep(gv, ks, ss, ds) ? r2(gv + ks + ss + ds) : null; const stM = yalnizUcret ? top('ucretGv') : top('ucretGv', 'kira', 'smk', 'diger', 'karpayi'); K.karsi(yalnizUcret ? 'MUHSGK2 ücret stopajı ↔ 360 ücret stopajı' : 'MUHSGK stopaj ↔ 360 stopaj', stB, stM, 'Ücret damgası hariç. Fark: önceki aydan ödenmemiş stopaj, yanlış alt hesap ya da kaydedilmemiş kira/SMM');
    const sk = b.capraz[b.capraz.length - 1]; if (sk && sk.durum === 'hata' && dv > 0 && Math.abs(r2(stM - stB - dv)) <= KURUS && !top('ucretDv')) Object.assign(sk, { durum: 'bilgi', damgaStopajda: true, aciklama: `Uyumlu: fark ücret damga vergisi kadar (${TL(dv)}); damga 360 stopaj hesabında izlenmiş` }); K.karsi('SGK primi ↔ 361', prim, m361, 'Fark: önceki ay borcu, teşvik kaydı ya da Bağ-Kur'); if (v) K.karsi('Net ücret ↔ 335', net, r2(X.sec('335').reduce((t, x) => t - x.bak, 0)), 'Fark: ödenmiş ücret, avans ya da icra kesintisi');
    if (r2(H.bak('335')) === 0 && v) K.not('335 sıfır: ücret ödenmiş görünüyor, fark bundan kaynaklanabilir.'); K.yer('Vergiye Tabi İşlemler / Matrah ve Vergi Bildirimi', 'Ücret: 011 asgari ücretli, 012 diğer ücretler — brüt matrah ve kesilen vergi', gv); if (!yalnizUcret) { K.yer('Matrah ve Vergi Bildirimi', 'Kira ödemeleri GVK 94/5-a (041): brüt tutar', kb); K.yer('Matrah ve Vergi Bildirimi', 'Serbest meslek GVK 94/2-b (022): brüt tutar', sb); } if (dm) K.yer('Matrah ve Vergi Bildirimi', 'Diğer ödemeler: ilgili tür kodu', dm); K.yer('Damga Vergisi', 'Ücret damga vergisi (tür kodu 302)', dv); if (!yalnizUcret) K.yer('Ödemeler / Alıcı Bilgileri', 'Kira ve SMK alanların TCKN/VKN, adı, brüt tutarı', 'Sözleşme ve makbuzlardan doldur'); K.yer('SGK Bildirimleri', 'İşyeri, çalışan listesi, gün, PEK, eksik gün nedeni, meslek kodu', hz === 'evet' ? 'Bordro programından XML aktar' : null); K.yer('Asgari Ücret İstisnası', 'İstisna edilen GV ve DV', 'Bordro icmalinden doldur');
    if (!b.kilit.length) { const s = aySon(p.yil, p.ay); if (v) K.fis('Ücret tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri (720/740/760 dağıtımı ile)', br + sv], ['A', '335', 'Personele Borçlar', net], ['A', '360', 'Ödenecek Vergi ve Fonlar – Ücret', gv + dv], ['A', '361', 'Ödenecek Sosyal Güvenlik Kesintileri', prim]], s); if (kb) K.fis('Kira tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri – Kira', kb], ['A', '360', 'Ödenecek Vergi ve Fonlar – Kira Stopajı', ks], ['A', '320', 'Satıcılar – Mal Sahibi', r2(kb - ks)]], s); if (sb) K.fis('Serbest meslek tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri – Serbest Meslek', sb, 'KDV hariçtir; makbuzdaki KDV (genellikle %20, bazı hizmetlerde %10) ayrıca 191 (B) / 320 (A) olarak eklenir'], ['A', '360', 'Ödenecek Vergi ve Fonlar – Serbest Meslek Stopajı', ss], ['A', '320', 'Satıcılar – Serbest Meslek Erbabı', r2(sb - ss)]], s); if (vergi) K.fis('Stopaj ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar', vergi], ['A', '102', 'Bankalar', vergi]], b.sure.son); if (prim) K.fis('SGK ödemesi', [['B', '361', 'Ödenecek Sosyal Güvenlik Kesintileri', prim], ['A', '102', 'Bankalar', prim]], izleyen(p, 31).son); b.sonuc = { ad: 'Vergi + SGK primi', v: r2(vergi + prim) }; }
    K.not('SGK primi izleyen ayın son günü, vergi 26\'sında ödenir. 10 ve üzeri çalışanda İŞKUR çizelgesi unutulmamalı.'); K.not(yalnizUcret ? 'MUHSGK2 (1003B) ücret gizliliği içindir: ayrı kullanıcı kodu ve şifreyle yalnız ücret ve SGK bildirilir; kira, serbest meslek ve diğer stopajlar MUHSGK (1003A) ile verilir.' : 'Ücretleri MUHSGK2 (1003B) ile ayrı veriyorsan burada çalışan sayısına 0 yaz.'); return K.bitir();
  };
  const muhsgk = muhsgkYap('muhsgk', 'Muhtasar ve Prim Hizmet Beyannamesi (MUHSGK)', false);
  const muhsgk2 = muhsgkYap('muhsgk2', 'Muhtasar ve Prim Hizmet Beyannamesi 2 (MUHSGK2 – ücret gizliliği)', true);

  /* ---------- Ticari kâr → mali kâr (geçici, kurumlar, gelir) ---------- */
  function kazanc(K, H, p) {
    const O = p.oran;
    const f7 = H.bak(['75', '76', '77', '78']); const u7 = H.bak(['70', '71', '72', '73', '74']); const b7 = H.bak('79'); const n6 = r2(-H.bak(['60', '61', '62', '63', '64', '65', '66', '67', '68']));
    if (!H.var(['60', '61', '62', '63', '64', '65', '66', '67', '68']) && H.var(['590', '591', '690', '692'])) K.kilitle('Gelir tablosu hesapları kapanmış. 690 kapanışından ÖNCEKİ mizanı yükle.'); if (Math.abs(b7) > KURUS) K.kilitle(`7/B hesaplarında yansıtılmamış ${TL(b7)} var; 798/799 yansıtmasını yapıp mizanı yeniden al.`);
    K.satir('n6', '600–689 net sonucu', n6, { kaynak: 'mizan', f: H.mu ? '' : '-([60:B]+[61:B]+[62:B]+[63:B]+[64:B]+[65:B]+[66:B]+[67:B]+[68:B])' }); K.satir('f7', '(−) Yansıtılmamış 75–78 giderleri', f7, { kaynak: 'mizan', f: H.mu ? '' : '[75:B]+[76:B]+[77:B]+[78:B]' }); let ur = 0;
    if (Math.abs(u7) > KURUS) { K.uyar(`71–74 hesaplarında yansıtılmamış ${TL(u7)} üretim/hizmet maliyeti var.`); ur = K.iste('uretim', 'Yansıtılmamış 71–74 maliyetinin satılan kısma düşen tutarı', { ipucu: `Mizanda ${TL(u7)}; stokta kalanı dahil etme` }); } K.satir('ur', '(−) Yansıtılmamış üretim maliyetinin satılan kısmı', ur, { kaynak: 'giris' });
    const ds = K.iste('donemSonu', 'Dönem sonu kayıtları (SMM, amortisman, kur değerleme, karşılık, reeskont) yapıldı mı?', { tur: 'sec', secenek: EH }); if (ds === 'hayir') K.kilitle('Dönem sonu kayıtları yapılmadan kâr hesaplanmaz.'); if (H.bak('153') > 0 && H.bak('600') < 0 && !H.bak(['620', '621', '622', '623'])) K.uyar('153 stok var, 621 maliyet yok: SMM kaydını kontrol et.'); if (H.sec(['253', '254', '255', '252']).some((x) => x.bak > 0) && !H.bak(['257', '268'])) K.uyar('Sabit kıymet var, 257 yok: amortisman ayrılmamış olabilir.');
    const kar = ur === null ? null : r2(n6 - f7 - ur); K.satir('kar', 'Ticari bilanço kârı / zararı', kar, { f: '{n6}-{f7}-{ur}', kalin: true });
    const k950 = r2(H.bak('950')); const adli = r2(H.sec(['6', '7']).filter((x) => /kkeg|kanunen kabul|k k e g/.test(fold(x.ad)) && x.bak > 0).reduce((t, x) => t + x.bak, 0)); const krs = r2(H.bak('654')); K.satir('k950', '(+) KKEG (950 nazım)', k950, { kaynak: 'mizan', f: H.mu ? '' : '[950:B]' });
    const bg = K.iste('binek', `950'ye yazılmamış binek oto gideri (yakıt, bakım, sigorta; %${O.binekKkeg}'u eklenir)`, { ipucu: 'Binek yoksa ya da 950\'de ise 0' }); const kd = K.iste('kkeg', '950\'de olmayan diğer KKEG (ceza, karşılık, bağış, ödenmeyen SGK…)', { ipucu: [adli && !k950 ? `Adında KKEG geçen hesaplar ${TL(adli)}` : '', krs ? `654 karşılık ${TL(krs)}: VUK 323/278 şartı yoksa KKEG` : ''].filter(Boolean).join(' · ') || 'Yoksa 0' });
    const yk = r2(-H.bak(['3', '4'])); const oz = r2(-H.bak('5') + (kar || 0)); const fg = r2(H.bak(['66', '78', '656'])); const fk = yk > 0 && yk > oz ? r2(Math.max(0, fg) * (oz > 0 ? (yk - oz) / yk : 1) * O.finansmanKkeg / 100) : 0; const kf = K.iste('kkegFin', 'Finansman gider kısıtlaması KKEG (KVK 11/1-i, GVK 41/9)', { ipucu: yk > oz ? `Yabancı kaynak ${TL(yk)} > öz kaynak ${TL(oz)}; mizandan tahmin ${TL(fk)} (yatırım maliyetine giren ve örtülü sermaye kısmı hariç)` : 'Yabancı kaynak öz kaynağı aşmıyor: 0' }); const kb = bg === null ? null : r2(bg * O.binekKkeg / 100);
    K.satir('binek', 'Binek gideri', bg, { kaynak: 'giris' }); K.satir('kb', `(+) Binek %${O.binekKkeg} KKEG`, kb, { f: `ROUND({binek}*${O.binekKkeg / 100},2)` }); K.satir('kf', '(+) Finansman gider kısıtlaması', kf, { kaynak: 'giris' }); K.satir('kd', '(+) Diğer KKEG', kd, { kaynak: 'giris' }); const kkeg = hep(kb, kd, kf) ? r2(k950 + kb + kd + kf) : null;
    const ist = K.iste('istisna', 'Zarar olsa da düşülen istisnalar (iştirak, yurt dışı inşaat vb.)', { ipucu: 'Yoksa 0' }); K.satir('ist', '(−) İstisnalar', ist, { kaynak: 'giris' }); const ara = hep(kar, kkeg, ist) ? r2(kar + kkeg - ist) : null; K.satir('ara', 'İndirimler öncesi kazanç', ara, { f: '{kar}+{k950}+{kb}+{kf}+{kd}-{ist}', kalin: true });
    const m580 = r2(H.bak('580')); const gz = m580 > 0 ? K.iste('zarar', 'Mahsup edilecek geçmiş yıl MALİ zararı (son 5 yıl)', { ipucu: `580'de ${TL(m580)} ticari zarar var; beyannamelerdeki mali zararı yaz` }) : K.iste('zarar', 'Mahsup edilecek geçmiş yıl mali zararı (son 5 yıl)', { zorunlu: false, ipucu: '580 boş' }); const gzD = hep(gz, ara) ? r2(Math.min(gz, Math.max(0, ara))) : null; K.satir('gz', '(−) Geçmiş yıl zararı', gzD, { f: `MIN(${gz || 0},MAX(0,{ara}))` });
    const id = K.iste('indirim', 'Kazanç varsa düşülen indirimler (KVK 10 / GVK 89: hizmet ihracı 10/1-ğ, nakdi sermaye, Ar-Ge, bağış…)', { ipucu: 'Yoksa 0' }); const idD = hep(id, gzD) ? r2(Math.min(id, Math.max(0, ara - gzD))) : null; K.satir('id', '(−) İndirimler', idD, { f: `MIN(${id || 0},MAX(0,{ara}-{gz}))` }); const mat = idD === null ? null : r2(Math.max(0, ara - gzD - idD)); K.satir('mat', 'Vergi matrahı (mali kâr)', mat, { f: 'MAX(0,ROUND({ara}-{gz}-{id},2))', kalin: true }); if (ara !== null && ara < 0) K.satir('mz', 'Cari yıl mali zararı', -ara, { f: 'MAX(0,-{ara})' });
    if (p.sektor === 'insaat' && H.var(['170', '350'])) K.uyar(`Yıllara sari iş var (170/350): GVK 42 gereği bitmeyen işin kârı matraha girmez; 295'teki %${O.yillaraSari} stopaj işin bittiği yıl mahsup edilir.`); if (ds === 'evet' && kar !== null && kkeg === 0) K.uyar('KKEG hiç yok; ceza, binek ve özel nitelikli giderleri kontrol et.');
    return { kar, kkeg, ara, gz: gzD, mat, ist };
  }
  // T: dilimler [alt sınır, %]. Parametresiz çağrı 2026 tarifesidir; beyanname yılın tarifesini K.had ile alıp verir
  function tarifeDiger(m, T = B26.gvDiger) { let v = 0; T.forEach(([alt, o], i) => { if (m > alt) v += (m - alt) * (o - (i ? T[i - 1][1] : 0)) / 100; }); return r2(v); }
  const tarifeF = (x, T) => `ROUND(${T.map(([alt, o], i) => (i ? `MAX(0,${x}-${alt})*${(o - T[i - 1][1]) / 100}` : `${x}*${o / 100}`)).join('+')},2)`;
  function kurumVergisi(K, p, k) {
    const O = p.oran; const o = p.finans ? O.kvFinans : O.kv; const yeni = O.uretimOran !== null; // 1.1.2027'den itibaren üretim kazancında %12,5 (zirai üretim dahil), önce 1 puan
    const ih = K.iste('ihracat', `Matrahtaki ihracat kazancı (${O.ihracatPuan} puan indirim, KVK 32/7)`, { ipucu: yeni ? 'Alıp ihraç ettiğin malın kazancı. Kendi ürettiğini ihraç ettiysen üretim alanına yaz; yoksa 0' : 'Yoksa 0' });
    const uv = K.iste('uretimK', yeni ? `Sanayi sicil belgeli üretim kazancı (%${yuzde(O.uretimOran)}, KVK 32/8)` : `Sanayi sicil belgeli üretim kazancı (${O.uretimPuan} puan indirim, KVK 32/8)`, { ipucu: 'İhracat kazancına yazdığını buraya yazma' });
    const zr = yeni ? K.iste('ziraiK', `Zirai üretim kazancı (%${yuzde(O.uretimOran)}, KVK 32/8)`, { zorunlu: false, ipucu: 'Şirketin zirai üretim faaliyetinden elde ettiği kazanç; sanayi sicil belgesi aranmaz. Yoksa boş bırak' }) : 0;
    // Kapsam dışı sektör sorusu cevaplanmadan beyanname kilitli kalır; 'evet' ise genel oran uygulanır
    const hd = yeni && (uv > 0 || zr > 0) ? K.iste('uretimDisi', `Bu üretim kapsam dışı mı? (${O.uretimHaric.join(', ')})`, { tur: 'sec', secenek: [['hayir', 'Hayır, kapsamda'], ['evet', 'Evet, kapsam dışı']], ipucu: 'Karma üretimde yukarıya yalnız kapsamdaki kazancı yazıp "Hayır" seç' }) : 'hayir';
    if (hd === 'evet') K.uyar(`Üretim kazancına %${yuzde(O.uretimOran)} uygulanmadı: ${O.uretimHaric.join(', ')} KVK 32/8 kapsamı dışında; genel oran (%${o}) kullanıldı.`);
    const ur = uv === null ? null : hd === 'evet' ? 0 : r2(uv + zr); const ua = yeni ? o - O.uretimOran : O.uretimPuan;
    const ind = hep(k.mat, ih, ur) ? r2(Math.min(k.mat, ih) * O.ihracatPuan / 100 + Math.min(Math.max(0, k.mat - ih), ur) * ua / 100) : null; const nor = ind === null ? null : r2(k.mat * o / 100 - ind); K.satir('oran', 'Vergi oranı', o / 100, { t: 'yuzde', kaynak: 'sabit' }); K.satir('ori', 'Oran indirimi tutarı', ind, { f: `ROUND(MIN({mat},${ih || 0})*${O.ihracatPuan / 100}+MIN(MAX(0,{mat}-${ih || 0}),${ur || 0})*${r2(ua * 1000) / 100000},2)` }); K.satir('nor', 'Hesaplanan kurumlar vergisi', nor, { f: 'ROUND({mat}*{oran}-{ori},2)' });
    const ilk = K.iste('ilk3', 'Şirket ilk defa faaliyete başladığı ilk 3 hesap döneminde mi? (asgari vergi muafiyeti)', { tur: 'sec', secenek: EH }); const ai = ilk === 'evet' ? 0 : K.iste('asgIst', 'Asgari vergi matrahından düşülebilen istisna/indirim (32/C-2: iştirak, 10/1-g,h,i,j, Ar-Ge…)', { ipucu: 'Yukarıdaki istisna ve indirimlerin 32/C-2\'de sayılan kısmı; yoksa 0' });
    const am = ilk === 'evet' ? 0 : hep(ilk, ai, k.kar, k.kkeg, k.gz) ? r2(Math.max(0, k.kar + k.kkeg - ai - k.gz)) : null; const asg = am === null || ind === null ? null : r2(Math.max(0, am * O.kvAsgari / 100 - ind)); K.satir('am', 'Asgari vergi matrahı (32/C)', am, { f: ilk === 'evet' ? '' : `MAX(0,{kar}+{k950}+{kb}+{kf}+{kd}-${ai || 0}-{gz})` }); K.satir('asg', `Asgari kurumlar vergisi %${O.kvAsgari}`, asg, { f: `MAX(0,ROUND({am}*${O.kvAsgari / 100}-{ori},2))` }); if (k.gz > 0 && ilk === 'hayir') K.uyar('Asgari vergide geçmiş yıl zararı düşüldü (Danıştay yürütmeyi durdurma kararı, 10.02.2025); tebliğdeki son durumu kontrol et.');
    const v = hep(nor, asg) ? Math.max(nor, asg) : null; if (v !== null && asg > nor) K.uyar(`Asgari kurumlar vergisi devrede: ${TL(asg)} > ${TL(nor)}.`); K.satir('vergi', 'Ödenmesi gereken vergi (yüksek olan)', v, { f: 'MAX({nor},{asg})', kalin: true }); return v;
  }

  function gecici(veri, p, g) {
    const O = p.oran; const c = Math.ceil(p.ay / 3); const sy = c * 3; const sure = c === 4 ? gunAyarla(p.yil + 1, 2, O.gun.gecici) : gunAyarla(p.yil, sy + 2, O.gun.gecici); const K = kurucu('gecici', `Geçici Vergi Beyannamesi (${c}. dönem)`, p, g, sure); const H = erisim(veri, p, sy); const b = K.b; if (p.ay !== sy) K.kilitle(`Geçici vergi ${c}. dönemi ${sy}. ay sonu mizanıyla hesaplanır; dönemi ${sy}. ay seçip o mizanı yükle.`); if (p.kapsam === 'donem' && !H.mu) K.kilitle('Geçici vergi kümülatif mizan ister (Ocak’tan dönem sonuna).');
    const k = kazanc(K, H, p); let v; if (p.tur === 'sahis') { v = k.mat === null ? null : r2(k.mat * O.geciciSahis / 100); K.satir('vergi', `Hesaplanan geçici vergi %${O.geciciSahis}`, v, { f: `ROUND({mat}*${O.geciciSahis / 100},2)`, kalin: true }); } else v = kurumVergisi(K, p, k);
    const l193 = H.sec('193').filter((x) => x.bak > 0); const st = r2(l193.filter((x) => !/gecici/.test(fold(x.ad))).reduce((t, x) => t + x.bak, 0)); const on = c === 1 ? 0 : K.iste('onceki', 'Önceki dönem beyannamesinde hesaplanan geçici vergi', { ipucu: `193 bakiyesi ${TL(H.bak('193'))}` }); const s = K.iste('stopaj', 'Yıl başından beri kesilen stopaj (banka faizi, pazaryeri, hakediş)', { ipucu: st ? `193'te geçici vergi dışı ${TL(st)}` : 'Yoksa 0' }); K.satir('on', '(−) Önceki dönemde hesaplanan geçici vergi', on, { kaynak: 'giris' }); K.satir('st', '(−) Mahsup edilecek stopaj', s, { kaynak: 'giris' }); const ode = hep(v, on, s) ? r2(Math.max(0, v - on - s)) : null; K.satir('ode', 'Ödenecek geçici vergi', ode, { f: 'MAX(0,ROUND({vergi}-{on}-{st},2))', kalin: true });
    K.yer('Matrah Bildirimi', 'Dönem kârı / zararı (ticari bilanço)', k.kar); K.yer('Matrah Bildirimi', 'Kanunen kabul edilmeyen giderler', k.kkeg); K.yer('Matrah Bildirimi', 'İstisnalar', k.ist); K.yer('Matrah Bildirimi', 'Geçmiş yıl zararları (yıl yıl)', k.gz); K.yer('Matrah Bildirimi', 'Geçici vergi matrahı', k.mat); K.yer('Vergi Bildirimi', 'Hesaplanan geçici vergi', v); if (p.tur !== 'sahis') K.yer('Vergi Bildirimi', 'Yurt içi asgari kurumlar vergisi hesaplama tablosu', 'Çalışma kâğıdındaki "Asgari" satırlarından'); K.yer('Vergi Bildirimi', 'Önceki dönemlerde hesaplanan geçici vergi', on); K.yer('Vergi Bildirimi', 'Tevkif suretiyle ödenen vergiler', s); K.yer('Vergi Bildirimi', 'Ödenmesi gereken geçici vergi', ode); K.yer('Ekler', 'Gelir tablosu', 'Mizandan aktar');
    if (!b.kilit.length) { if (ode) K.fis('Geçici vergi tahakkuku', [['B', '193', 'Peşin Ödenen Vergiler ve Fonlar', ode, '370/371 geçici vergide kullanılmaz'], ['A', '360', 'Ödenecek Vergi ve Fonlar – Geçici Vergi', ode]], b.sure.son); if (ode) K.fis('Geçici vergi ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar – Geçici Vergi', ode], ['A', '102', 'Bankalar', ode]], b.sure.son); b.sonuc = { ad: 'Ödenecek geçici vergi', v: ode }; }
    return K.bitir({ kazanc: k });
  }

  function yillik(veri, p, g) {
    const sh = p.tur === 'sahis'; const sure = sh ? gunAyarla(p.yil + 1, 3, 31) : gunAyarla(p.yil + 1, 4, 30); const K = kurucu(sh ? 'gelir' : 'kurumlar', sh ? 'Yıllık Gelir Vergisi Beyannamesi (ticari kazanç)' : 'Kurumlar Vergisi Beyannamesi', p, g, sure); const H = erisim(veri, p, 12); const b = K.b; if (p.ay !== 12) K.kilitle('Yıllık beyanname Aralık sonu (kesin) mizanla hesaplanır; dönemi Aralık seç.'); if (p.kapsam === 'donem' && !H.mu) K.kilitle('Yıllık beyanname kümülatif mizan ister.');
    const k = kazanc(K, H, p); let v; if (sh) { const T = K.had('gv.tarife', `${p.yil}-12-31`); const bk = K.iste('bagkur', 'Ödenen Bağ-Kur primi ve GVK 89 kişisel indirimleri (yukarıda yazmadıysan)', { ipucu: 'Yoksa 0' }); const m2 = hep(k.mat, bk) ? r2(Math.max(0, k.mat - bk)) : null; K.satir('bk', '(−) Kişisel indirimler', bk, { kaynak: 'giris' }); K.satir('m2', 'Gelir vergisi matrahı', m2, { f: 'MAX(0,{mat}-{bk})', kalin: true }); v = hep(m2, T) ? tarifeDiger(m2, T) : null; K.satir('vergi', 'Tarifeye göre gelir vergisi (GVK 103)', v, { f: T ? tarifeF('{m2}', T) : '', kalin: true }); K.uyar('Yalnız ticari kazanç hesaplandı; kira, ücret, faiz gibi başka gelirin varsa beyannameye ekle.'); } else v = kurumVergisi(K, p, k);
    const b193 = H.bak('193'); const g3 = K.iste('gecici3', '31 Aralık\'a kadar ÖDENEN geçici vergi (ilk 3 dönem)', { ipucu: `193 bakiyesi ${TL(b193)}` }); const g4 = K.iste('gecici4', `4. dönem geçici vergi (17 Şubat ${p.yil + 1}'de ödenen)`, { ipucu: 'Henüz ödenmediyse geçici vergi beyannamesindeki tutar; ödenmezse 0' }); const s = K.iste('stopaj', 'Yıl içinde kesilen stopaj', { ipucu: '193\'ün geçici vergi dışı kısmı' }); const mah = hep(g3, g4, s) ? r2(g3 + g4 + s) : null; K.satir('g3', '(−) Geçici vergi 1–3. dönem', g3, { kaynak: 'giris' }); K.satir('g4', '(−) Geçici vergi 4. dönem', g4, { kaynak: 'giris' }); K.satir('st', '(−) Stopaj', s, { kaynak: 'giris' }); const f = hep(v, mah) ? r2(v - mah) : null; K.satir('ode', 'Ödenecek vergi', f === null ? null : Math.max(0, f), { f: 'MAX(0,ROUND({vergi}-{g3}-{g4}-{st},2))', kalin: true }); K.satir('iade', 'İade / mahsup edilecek vergi', f === null ? null : Math.max(0, -f), { f: 'MAX(0,ROUND({g3}+{g4}+{st}-{vergi},2))' });
    K.karsi('Peşin vergiler ↔ 193 (31 Aralık)', hep(g3, s) ? r2(g3 + s) : null, b193, 'Fark: ödenmemiş geçici vergi ya da kaydedilmemiş stopaj'); const m370 = r2(-H.bak('370')); if (!sh) K.karsi('Vergi karşılığı ↔ 370', v, m370 || null, m370 ? 'Mizandaki karşılıkla fark varsa 691/370 düzeltilir' : 'Mizanda 370 yok; karşılık fişi aşağıda');
    const Y = sh ? 'Ticari Kazançlara İlişkin Bildirim' : 'Kazanç ve İlaveler'; K.yer(Y, 'Ticari bilanço kârı / zararı', k.kar); K.yer(Y, 'Kanunen kabul edilmeyen giderler (tür tür)', k.kkeg); K.yer(sh ? Y : 'Zarar Olsa Dahi İndirilecek İstisna ve İndirimler', 'İstisnalar (kod kod)', k.ist); K.yer(sh ? Y : 'Geçmiş Yıl Zararları', 'Yıl yıl mali zarar', k.gz); K.yer(sh ? 'Gelir Bildirimi / İndirimler' : 'Kazancın Bulunması Hâlinde İndirilecek İstisna ve İndirimler', 'İndirimler (kod kod)', 'Eksik bilgi ekranındaki kırılımdan'); K.yer('Vergi Bildirimi', 'Hesaplanan vergi', v); K.yer('Vergi Bildirimi', 'Mahsup: geçici vergi', hep(g3, g4) ? r2(g3 + g4) : null); K.yer('Vergi Bildirimi', 'Mahsup: yıl içinde kesilen vergiler', s); K.yer('Vergi Bildirimi', 'Ödenmesi gereken / iade', f); K.yer('Ekler', 'Ayrıntılı bilanço, gelir tablosu, performans derecelendirme', 'Kesin mizandan aktar');
    if (!b.kilit.length) {
      const y = `${p.yil}-12-31`; if (sh) K.fis('Peşin vergilerin kapatılması', [['B', '131', 'Ortaklardan Alacaklar – İşletme Sahibi (veya 570)', r2(g3 + s), 'Şahıs işletmesinde 691/370 ayrılmaz; gelir vergisi gider yazılmaz'], ['A', '193', 'Peşin Ödenen Vergiler ve Fonlar', r2(g3 + s)]], y);
      else {
        const m1 = Math.min(v, r2(g3 + s)); const fz = r2(g3 + s - m1); K.fis('Vergi karşılığı (31 Aralık)', [['B', '691', 'Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları (-)', v], ['A', '370', 'Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları', v]], y); K.fis('Peşin vergilerin 371\'e alınması (31 Aralık)', [['B', '371', 'Dönem Kârının Peşin Ödenen Vergi ve Diğer Yükümlülükleri (-)', m1], ['B', '136', 'Diğer Çeşitli Alacaklar – Vergi Dairesi', fz], ['A', '193', 'Peşin Ödenen Vergiler ve Fonlar', r2(m1 + fz)]], y);
        if (!H.bak('7')) { const l = [...new Set(H.sec(['60', '61', '62', '63', '64', '65', '66', '67', '68']).map((x) => x.kod.slice(0, 3)))].map((c) => [c, H.bak(c)]).filter((x) => x[1]); K.fis('Gelir tablosunun kapatılması', [...l.map(([c, t]) => [t < 0 ? 'B' : 'A', c, MUH.tdhpName(c) || c, Math.abs(t)]), [k.kar >= 0 ? 'A' : 'B', '690', 'Dönem Kârı veya Zararı', Math.abs(k.kar)]], y); } else K.not('7\'li hesaplar yansıtılmadığı için 6xx → 690 kapanış fişi üretilmedi; önce yansıtma yap.');
        const n = r2(k.kar - v); K.fis('Net kâra geçiş', [[k.kar >= 0 ? 'B' : 'A', '690', 'Dönem Kârı veya Zararı', Math.abs(k.kar)], ['A', '691', 'Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları (-)', v], [n >= 0 ? 'A' : 'B', '692', 'Dönem Net Kârı veya Zararı', Math.abs(n)]], y); K.fis('Net kârın bilançoya devri', n >= 0 ? [['B', '692', 'Dönem Net Kârı veya Zararı', n], ['A', '590', 'Dönem Net Kârı', n]] : [['B', '591', 'Dönem Net Zararı (-)', -n], ['A', '692', 'Dönem Net Kârı veya Zararı', -n]], y);
        const m4 = Math.min(r2(v - m1), g4); const f4 = r2(g4 - m4); if (g4) K.fis(`4. dönem geçici vergi (Şubat ${p.yil + 1})`, [['B', '371', 'Dönem Kârının Peşin Ödenen Vergi ve Diğer Yükümlülükleri (-)', m4], ['B', '136', 'Diğer Çeşitli Alacaklar – Vergi Dairesi', f4], ['A', '193', 'Peşin Ödenen Vergiler ve Fonlar', g4]], `${p.yil + 1}-02-17`); if (v) K.fis('Beyan tahakkuku (Nisan)', [['B', '370', 'Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları', v], ['A', '371', 'Dönem Kârının Peşin Ödenen Vergi ve Diğer Yükümlülükleri (-)', r2(m1 + m4)], ['A', '360', 'Ödenecek Vergi ve Fonlar – Kurumlar Vergisi', r2(v - m1 - m4)]], sure.son);
      }
      b.sonuc = { ad: f >= 0 ? 'Ödenecek vergi' : 'İade / mahsup', v: Math.abs(f) };
    }
    K.not(sh ? 'Mart ayında beyan; Mart ve Temmuz\'da 2 eşit taksit.' : 'Nisan ayında beyan, ay sonuna kadar tek ödeme.'); return K.bitir({ kazanc: k });
  }

  /* ---------- Sektöre bağlı beyannameler ---------- */
  function damga(veri, p, g) {
    const O = p.oran; const K = kurucu('damga', 'Damga Vergisi Beyannamesi (sürekli mükellef)', p, g, izleyen(p, O.gun.damga)); const b = K.b; const ust = K.had('damga.ust', aySon(p.yil, p.ay)); // yılın tarifesi yayımlanmadan tahakkuk yok
    const s = K.iste('sozlesme', 'Bu ay imzalanan sözleşme/taahhüt tutarı (KDV hariç, damga istisnası olmayan)', { ipucu: 'Yoksa 0' }); const k = K.iste('kira', 'Bu ay imzalanan kira sözleşmelerinin süre boyunca toplam bedeli', { ipucu: 'Yoksa 0' }); const n = K.iste('enBuyuk', 'Kâğıt başına üst sınırı aşan sözleşme var mı?', { tur: 'sec', secenek: EH, ipucu: ust === null ? `${p.yil} üst sınırı kesinleşmedi` : `Üst sınır ${TL(ust)} vergi` }); if (n === 'evet') K.kilitle('Üst sınırı aşan kâğıtlar tek tek hesaplanmalı; bu tutarı elle belirle.');
    const v1 = hep(s, ust) ? r2(s * O.damga.sozlesme / 1000) : null; const v2 = hep(k, ust) ? r2(k * O.damga.kira / 1000) : null; const v = hep(v1, v2) ? r2(v1 + v2) : null; K.satir('s', 'Sözleşme tutarı', s, { kaynak: 'giris' }); K.satir('v1', `Binde ${yuzde(O.damga.sozlesme)}`, v1, { f: `ROUND({s}*${O.damga.sozlesme}/1000,2)` }); K.satir('k', 'Kira toplamı', k, { kaynak: 'giris' }); K.satir('v2', `Binde ${yuzde(O.damga.kira)}`, v2, { f: `ROUND({k}*${O.damga.kira}/1000,2)` }); K.satir('ode', 'Ödenecek damga vergisi', v, { f: '{v1}+{v2}', kalin: true }); K.yer('Matrah', '1 sayılı tablo I/A-1 mukavelename', s); K.yer('Matrah', '1 sayılı tablo I/A-2 kira mukavelenamesi', k); K.yer('Sonuç', 'Ödenecek damga vergisi', v);
    if (!b.kilit.length && v) { K.fis('Damga vergisi tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri – Damga Vergisi', v], ['A', '360', 'Ödenecek Vergi ve Fonlar – Damga', v]], aySon(p.yil, p.ay)); K.fis('Damga vergisi ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar – Damga', v], ['A', '102', 'Bankalar', v]], b.sure.son); b.sonuc = { ad: 'Ödenecek damga vergisi', v }; } return K.bitir();
  }
  // oran(K, p): dönemin oranı; yayımlanmamış ya da süresi dolmuşsa K.had kilitler ve null döner
  function oranli(id, ad, sure, alan, oran, birim, tur, hesap, yer) {
    return (veri, p, g) => {
      const K = kurucu(id, ad, p, g, sure(p)); const H = erisim(veri, p); const b = K.b; const o = oran(K, p); const m = K.iste('matrah', alan, { ipucu: H.mu || p.kapsam === 'donem' ? `600 dönem net satışı ${TL(-H.ay(['600', '610', '611', '612']))}` : `600 kümülatif net satış ${TL(-H.bak(['600', '610', '611', '612']))}; yalnız bu dönemin tutarını yaz` }); const v = hep(m, o) ? r2(m * o / birim) : null;
      K.satir('m', 'Matrah', m, { kaynak: 'giris' }); K.satir('o', birim === 100 ? 'Oran' : 'Oran (binde)', o === null ? null : birim === 100 ? o / 100 : o, { t: birim === 100 ? 'yuzde' : 'katsayi', kaynak: 'sabit' }); if (o !== null && birim !== 100) b.satirlar[b.satirlar.length - 1].v = o; K.satir('ode', 'Ödenecek tutar', v, { f: `ROUND({m}*{o}${birim === 100 ? '' : '/1000'},2)`, kalin: true }); K.karsi(`${ad} ↔ 360`, v, t360(H, tur), 'Fark: tahakkuk kaydı eksik ya da başka alt hesapta'); yer.forEach(([k, s, q]) => K.yer(k, s, q === 'm' ? m : v)); if (id === 'dhv' && o !== null) K.not(`${p.yil} DHV oranı %${String(o).replace('.', ',')} (10767 s. Karar ile kesin).`);
      if (!b.kilit.length && v) { if (hesap) K.fis(`${ad} tahakkuku (kayıtlı değilse)`, [['B', hesap[0], hesap[1], v], ['A', '360', 'Ödenecek Vergi ve Fonlar', v]], aySon(p.yil, p.ay)); K.fis(`${ad} ödemesi`, [['B', '360', 'Ödenecek Vergi ve Fonlar', v], ['A', '102', 'Bankalar', v]], b.sure.son); b.sonuc = { ad: 'Ödenecek tutar', v }; } return K.bitir();
    };
  }
  const oranAl = (anahtar) => (K, p) => K.had(anahtar, aySon(p.yil, p.ay));
  const konaklama = oranli('konaklama', 'Konaklama Vergisi Beyannamesi', (p) => izleyen(p, B26.gun.konaklama), 'Bu ayki geceleme ve birlikte satılan hizmet bedeli (KDV ve konaklama vergisi hariç)', oranAl('konaklama'), 100, 'konaklama', null, [['Matrah', 'Geceleme hizmeti bedeli', 'm'], ['Sonuç', 'Hesaplanan / ödenecek vergi', 'v']]);
  const turizm = oranli('turizm', 'Turizm Payı Beyannamesi', (p) => izleyen(p, 31), 'Dönemdeki net satış ve kira geliri (KDV hariç; kurumlar aylık, diğerleri 3 aylık)', (K, p) => { const t = K.iste('tesis', 'Tesis türü', { tur: 'sec', secenek: [['konaklama', 'Konaklama / bileşik tesis (binde 7,5)'], ['yeme', 'Belgeli yeme-içme, eğlence (binde 7,5)'], ['deniz', 'Deniz turizmi (binde 7,5)'], ['acente', 'Seyahat acentesi (on binde 7,5)']] }); const y = K.iste('tesvik', 'Termal, kış, sağlık, kırsal gibi %50 indirimli tesis mi?', { tur: 'sec', secenek: EH }); return hep(t, y) ? p.oran.turizm[t] * (y === 'evet' ? 0.5 : 1) : null; }, 1000, 'turizm', ['760', 'Pazarlama Satış ve Dağıtım Giderleri – Turizm Payı'], [['Matrah', 'Net satış ve kira geliri (tesis tesis)', 'm'], ['Sonuç', 'Ödenecek turizm payı', 'v']]);
  const bsmv = oranli('bsmv', 'BSMV Beyannamesi', (p) => izleyen(p, B26.gun.bsmv), 'Bu ay lehe alınan faiz, komisyon ve paralar', oranAl('bsmv'), 100, 'bsmv', null, [['Matrah', 'Lehe alınan paralar (oran oran; %1 ve %0 olanları ayır)', 'm'], ['Sonuç', 'Ödenecek BSMV', 'v']]);

  // Miktar × birim tutarlı beyannameler: tarife uygulamada TUTULMAZ, güncel tutarı kullanıcı girer
  function kalemli(id, ad, sureF, ornek, tur, hesap, yerAd) {
    return (veri, p, g) => {
      const K = kurucu(id, ad, p, g, sureF(p)); const H = erisim(veri, p); const b = K.b; if (p.gelecek) K.uyar(`${p.yil} birim tutarları uygulamada tutulmaz. Resmî Gazete'de kesinleşmediyse önceki yılın tutarını ya da tahmin yazma.`); const s = K.iste('kalem', `Kalemler: her satıra "ad; miktar; birim tutar" (${ornek})`, { tur: 'uzun', ipucu: 'Birim tutarı yürürlükteki tarifeden gir; uygulama tahmin etmez. Hiç yoksa "yok; 0; 0" yaz' }); const l = [];
      if (s) s.split(/\r?\n/).filter((x) => x.trim()).slice(0, 60).forEach((x, i) => { const [a, m, t] = x.split(';').map((y) => y.trim()); const mm = sayi(m); const bt = sayi(t); if (!a || !(mm >= 0) || !(bt >= 0)) K.kilitle(`${i + 1}. satır okunamadı: "ad; miktar; birim tutar" biçiminde yaz.`); else l.push({ a: a.slice(0, 60), m: mm, t: bt, v: r2(mm * bt) }); });
      l.forEach((x, i) => { K.satir(`q${i}`, `${x.a} — miktar`, x.m, { t: 'sayi', kaynak: 'giris' }); K.satir(`t${i}`, `${x.a} — birim tutar`, x.t, { t: 'katsayi', kaynak: 'giris' }); b.satirlar[b.satirlar.length - 1].v = x.t; b.satirlar[b.satirlar.length - 2].v = x.m; K.satir(`v${i}`, `${x.a} — tutar`, x.v, { f: `ROUND({q${i}}*{t${i}},2)` }); K.yer(yerAd, `${x.a}: ${x.m.toLocaleString('tr-TR')} × ${x.t.toLocaleString('tr-TR', { maximumFractionDigits: 6 })}`, x.v); }); const v = s === null ? null : r2(l.reduce((n, x) => n + x.v, 0)); K.satir('ode', 'Ödenecek tutar', v, { f: l.length ? l.map((_, i) => `{v${i}}`).join('+') : '', kalin: true }); K.karsi(`${ad} ↔ 360`, v, t360(H, tur), 'Fark: tahakkuk kaydı eksik');
      if (id === 'gekap' && p.ay % 3) K.uyar('GEKAP 3 aylık dönemle verilir: miktarları çeyreğin tamamı için gir.'); if (!b.kilit.length && v) { if (hesap) K.fis(`${ad} tahakkuku (kayıtlı değilse)`, [['B', hesap[0], hesap[1], v], ['A', '360', 'Ödenecek Vergi ve Fonlar', v]], aySon(p.yil, p.ay)); K.fis(`${ad} ödemesi`, [['B', '360', 'Ödenecek Vergi ve Fonlar', v], ['A', '102', 'Bankalar', v]], b.sure.son); b.sonuc = { ad: 'Ödenecek tutar', v }; } return K.bitir();
    };
  }
  const gekap = kalemli('gekap', 'GEKAP Beyannamesi', (p) => izleyen(p, 31, Math.ceil(p.ay / 3) * 3), 'örn. Plastik ambalaj kg; 1.250; tarifedeki TL', 'gekap', ['760', 'Pazarlama Satış ve Dağıtım Giderleri – GEKAP'], 'Bildirim');
  const otvSon = (p) => { const [a, b] = B26.gun.otv1; const i = gunAyarla(p.yil, p.ay, a); const j = izleyen(p, b); return { ...i, metin: `1–15. günler: ${i.son.split('-').reverse().join('.')} · ay sonu dönemi: ${j.son.split('-').reverse().join('.')}` }; };
  const otv = kalemli('otv', 'ÖTV Beyannamesi (I) Sayılı Liste – petrol, doğal gaz', otvSon, 'örn. Motorin; litre; maktu TL', 'otv', null, 'Matrah');
  const otv2a = kalemli('otv2a', 'ÖTV Beyannamesi (II) Sayılı Liste – kayıt ve tescile tabi araçlar (2A)', () => ({ yasal: null, son: null, metin: 'İlk iktisapta, tescil işleminden önce' }), 'örn. Binek araç; matrah; oran 0,80', 'otv', null, 'Matrah');
  const otv2 = kalemli('otv2', 'ÖTV Beyannamesi (II) Sayılı Liste – tescile tabi olmayan taşıtlar', (p) => izleyen(p, B26.gun.otv), 'örn. Taşıt; matrah; oran 0,20', 'otv', null, 'Matrah');
  const otv3 = kalemli('otv3', 'ÖTV Beyannamesi (III) Sayılı Liste – alkollü içecek, tütün, kolalı gazoz', (p) => izleyen(p, B26.gun.otv), 'örn. Bira; litre x derece; asgari maktu TL', 'otv', null, 'Matrah');
  const otv4 = kalemli('otv4', 'ÖTV Beyannamesi (IV) Sayılı Liste – dayanıklı tüketim, kozmetik, elektronik', (p) => izleyen(p, B26.gun.otv), 'örn. Buzdolabı; matrah; oran 0,067', 'otv', null, 'Matrah');
  const etv = oranli('etv', 'Elektrik ve Havagazı Tüketim Vergisi Beyannamesi (belediye)', (p) => izleyen(p, B26.gun.etv), 'Bu ay tahsil edilen, son tüketiciye elektrik satış bedeli (iletim, dağıtım, vergi ve paylar hariç; belediye bazında)', (K, p) => { const O = p.oran; K.not('Yalnız son tüketiciye satış yapan tedarikçi verir; EPİAŞ\'a ya da tedarikçiye satan üretici vermez. Her belediyeye ayrı beyanname gerekir; e-Beyan\'da değildir.'); const t = K.iste('tur', 'Tüketim türü', { tur: 'sec', secenek: [['sanayi', `İmalat, taşıma, soğutma vb. (%${O.etv.sanayi})`], ['diger', `Diğer tüketim (%${O.etv.diger})`]] }); return t ? O.etv[t] : null; }, 100, 'etv', null, [['Belediye beyannamesi', 'Elektrik enerjisi satış bedeli', 'm'], ['Belediye beyannamesi', 'Ödenecek vergi', 'v']]);
  const kkdf = kalemli('kkdf', 'KKDF Kesintisi Bildirimi', (p) => izleyen(p, B26.gun.kkdf), 'örn. Tüketici kredisi faizi; matrah; oran 0,15', 'kkdf', null, 'Bildirim');
  const oiv = oranli('oiv', 'Özel İletişim Vergisi Beyannamesi', (p) => izleyen(p, B26.gun.oiv), 'Bu ayki telekomünikasyon hizmet bedeli (KDV ve ÖİV hariç)', oranAl('oiv'), 100, 'oiv', null, [['Matrah', 'Hizmet bedeli (mobil ilk tesis maktu tutarını ayrı satıra yaz)', 'm'], ['Sonuç', 'Ödenecek ÖİV', 'v']]);
  const dhv = oranli('dhv', 'Dijital Hizmet Vergisi Beyannamesi', (p) => izleyen(p, 31), 'Bu ayki Türkiye dijital hizmet hasılatı (KDV hariç)', oranAl('dhv'), 100, 'dhv', ['760', 'Pazarlama Satış ve Dağıtım Giderleri – DHV'], [['Matrah', 'Hizmet türüne göre hasılat', 'm'], ['Sonuç', 'Ödenecek DHV', 'v']]);
  const sov = oranli('sov', 'Şans Oyunları Vergisi Beyannamesi', (p) => izleyen(p, B26.gun.sov), 'Bu ayki hasılat (KDV hariç, 5602 md. 6)', (K, p) => { const O = p.oran; const t = K.iste('tur', 'Oyun türü', { tur: 'sec', secenek: [['bahis', `Spor müşterek bahis (%${O.sov.bahis})`], ['at', `At yarışı (%${O.sov.at})`], ['diger', `Diğer şans oyunu (%${O.sov.diger})`]] }); return t ? O.sov[t] : null; }, 100, 'sov', null, [['Matrah', 'Hasılat', 'm'], ['Sonuç', 'Ödenecek vergi', 'v']]);

  const gunEkle = (t, n) => { const [y, a, g] = t.split('-').map(Number); const d = new Date(Date.UTC(y, a - 1, g + n)); return gunAyarla(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  const ayEkle = (t, n) => { const [y, a, g] = t.split('-').map(Number); const d = new Date(Date.UTC(y, a - 1 + n, 1)); return gunAyarla(d.getUTCFullYear(), d.getUTCMonth() + 1, g); };
  const TARIHSIZ = (metin) => ({ yasal: null, son: null, metin });
  function damgaM(veri, p, g) {
    const O = p.oran; const K = kurucu('damgaM', 'Damga Vergisi Beyannamesi (münferit – sürekli olmayan mükellef)', p, g, TARIHSIZ(`Kâğıt tarihinden sonraki ${O.gun.damgaMunferit} gün`)); const b = K.b; const t = K.iste('tarih', 'Kâğıdın düzenlenme tarihi', { tur: 'tarih' }); if (t) b.sure = gunEkle(t, O.gun.damgaMunferit); const s = K.iste('tur', 'Kâğıt türü', { tur: 'sec', secenek: [['sozlesme', `Sözleşme / taahhütname (binde ${yuzde(O.damga.sozlesme)})`], ['kira', `Kira sözleşmesi (binde ${yuzde(O.damga.kira)})`]] }); const m = K.iste('tutar', 'Kâğıttaki en yüksek tutar (kirada süre boyunca toplam)');
    const ust = t ? K.had('damga.ust', t) : null; const bin = s && ust !== null ? MUH.hadDegeri(`damga.${s}`, t) : null; // tarife kâğıdın düzenlendiği güne göredir
    const ham = hep(bin, m) ? r2(m * bin / 1000) : null; const v = ham === null ? null : Math.min(ham, ust); if (ham !== null && ham > ust) K.uyar(`Kâğıt başına üst sınır uygulandı: ${TL(ust)}.`); K.satir('m', 'Kâğıt tutarı', m, { kaynak: 'giris' }); K.satir('ode', 'Ödenecek damga vergisi', v, { f: bin === null ? '' : `MIN(${ust},ROUND({m}*${bin}/1000,2))`, kalin: true }); K.yer('Matrah', s === 'kira' ? '1 sayılı tablo I/A-2 kira mukavelenamesi' : '1 sayılı tablo I/A-1 mukavelename', m); K.yer('Sonuç', 'Ödenecek damga vergisi', v); if (!b.kilit.length && v) { K.fis('Damga vergisi (münferit)', [['B', '770', 'Genel Yönetim Giderleri – Damga Vergisi', v], ['A', '360', 'Ödenecek Vergi ve Fonlar – Damga', v]], t); K.fis('Damga vergisi ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar – Damga', v], ['A', '102', 'Bankalar', v]], b.sure.son); } sonucYaz(K, 'Ödenecek damga vergisi', v); return K.bitir();
  }
  function karpayi(veri, p, g) {
    const O = p.oran; const K = kurucu('karpayi', 'Kâr Payı Stopajı (MUHSGK içinde) ve Ek Vergi notu', p, g, izleyen(p, O.gun.muhsgk)); const H = erisim(veri, p); const m = K.iste('brut', 'Bu ay dağıtılan brüt kâr payı (gerçek kişi, dar mükellef, muaf veya mükellef olmayan ortak)', { ipucu: 'Tam mükellef kurum ortağa dağıtımda stopaj yok; o kısmı yazma' }); const s = m === null ? null : r2(m * O.stopajKar / 100); K.satir('m', 'Brüt kâr payı', m, { kaynak: 'giris' }); K.satir('ode', `Stopaj %${O.stopajKar}`, s, { f: `ROUND({m}*${O.stopajKar / 100},2)`, kalin: true }); K.satir('net', 'Ortağa ödenecek net', s === null ? null : r2(m - s), { f: '{m}-{ode}' }); K.karsi('Kâr payı stopajı ↔ 360', s, t360(H, 'karpayi'), 'Fark: dağıtım kaydı eksik ya da başka alt hesapta');
    K.yer('MUHSGK › Matrah ve Vergi Bildirimi', 'Kâr payı ödemesi (GVK 94/6-b; tür kodunu listeden seç)', m); K.yer('MUHSGK › Ödemeler', 'Kesilen vergi', s); K.not('Ayrı beyanname yok: MUHSGK ile beyan edilir. MUHSGK\'daki "Diğer stopaj" alanına aynı tutarı yaz.'); K.not('Ek Vergi (7440 s. Kanun) 2022 kazancına özgü tek seferlikti; güncel dönem için beyanı yok.'); if (!K.b.kilit.length && s) K.fis('Kâr payı dağıtımı', [['B', '570', 'Geçmiş Yıllar Kârları', m], ['A', '360', 'Ödenecek Vergi ve Fonlar – Kâr Payı Stopajı', s], ['A', '331', 'Ortaklara Borçlar', r2(m - s)]], aySon(p.yil, p.ay)); sonucYaz(K, 'Kâr payı stopajı', s); return K.bitir();
  }
  // Tamamlayıcı vergi: max(0, asgari oran − etkin oran) × (kazanç − ekonomik özlük istisnası). Ayrıntılı düzeltmeler kullanıcıdan gelir
  const atvYap = (id, adi, kuresel) => (veri, p, g) => {
    const O = p.oran; const son = kuresel ? gunAyarla(p.yil + 2, 3, 31) : gunAyarla(p.yil + 1, 12, 31); const K = kurucu(id, adi, p, g, son); const b = K.b; const ks = K.iste('kapsam', 'Grubun konsolide hasılatı son 4 hesap döneminin en az ikisinde 750 milyon avroyu aştı mı?', { tur: 'sec', secenek: EH }); if (ks === 'hayir') { K.not('750 milyon avro sınırı aşılmadığı için kapsam dışı; beyanname gerekmez.'); b.kilit = []; return K.bitir({ gerekmez: true }); }
    const k = K.iste('kazanc', 'Net kapsanan kazanç (düzeltilmiş, TL)'); const v0 = K.iste('vergi', 'Düzeltilmiş kapsanan vergiler (TL)'); const si = K.iste('ozluk', 'Maddi varlık ve ücrete dayalı istisna tutarı (TL)', { ipucu: 'Hesaplanmadıysa 0' }); const gl = K.iste('liman', 'Güvenli liman / asgari hadlerle vergi sıfırlanıyor mu?', { tur: 'sec', secenek: EH }); const y = kuresel ? K.iste('yerel', 'Mahsup edilecek yerel tamamlayıcı vergi (TL)', { ipucu: 'Yoksa 0' }) : 0;
    const eo = hep(k, v0) ? (k > 0 ? v0 / k : null) : null; if (k === 0) K.kilitle('Net kazanç sıfır ya da zarar: zarar yılı kuralları ayrıca hesaplanmalı.'); const v = gl === 'evet' && hep(k, v0, si, y) ? 0 : hep(eo, si, gl, y) ? r2(Math.max(0, Math.max(0, O.atv / 100 - eo) * Math.max(0, k - si) - y)) : null;
    K.satir('k', 'Net kazanç', k, { kaynak: 'giris' }); K.satir('v0', 'Kapsanan vergiler', v0, { kaynak: 'giris' }); K.satir('eo', 'Etkin vergi oranı', eo === null ? null : 1, { t: 'yuzde4', f: '{v0}/{k}' }); if (eo !== null) b.satirlar[b.satirlar.length - 1].v = eo; K.satir('si', '(−) Maddi varlık ve ücret istisnası', si, { kaynak: 'giris' }); K.satir('y', '(−) Yerel tamamlayıcı vergi', y, { kaynak: 'giris' }); K.satir('ode', 'Tamamlayıcı vergi', v, { f: gl === 'evet' ? '' : `MAX(0,ROUND(MAX(0,${O.atv / 100}-{eo})*MAX(0,{k}-{si})-{y},2))`, kalin: true });
    K.yer('Hesaplama', 'Net kazanç', k); K.yer('Hesaplama', 'Düzeltilmiş kapsanan vergiler', v0); K.yer('Hesaplama', 'Etkin vergi oranı ve asgari oran (%15) farkı', eo === null ? null : `%${(eo * 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`); K.yer('Sonuç', 'Ödenecek tamamlayıcı vergi', v); K.uyar('Özet hesaptır: kapsam, düzeltme ve güvenli liman için Uygulama Genel Tebliği\'ndeki tabloları kullan.'); K.not(kuresel ? 'Nihai ana işletme düzeyinde verilir. Süre hesap döneminden sonraki 15. ayın sonu (ilk uygulama yılında 18. ay).' : 'Süre hesap döneminden sonraki 12. ayın sonu. 2025 hesap dönemi için son gün 31.12.2026.'); odemeFisi(K, 'Tamamlayıcı vergi', v); sonucYaz(K, 'Tamamlayıcı vergi', v); return K.bitir();
  };
  const yatkv = atvYap('yatkv', 'Yerel Asgari Tamamlayıcı Kurumlar Vergisi Beyannamesi (YATKV)', false);
  const katkv = atvYap('katkv', 'Küresel Asgari Tamamlayıcı Kurumlar Vergisi Beyannamesi (KATKV)', true);
  const dkvHesap = (d, T = B26.dkv) => r2(T.reduce((t, [alt, o], i) => t + Math.max(0, d - alt) * (o - (i ? T[i - 1][1] : 0)) / 1000, 0));
  function dkv(veri, p, g) {
    const K = kurucu('dkv', 'Değerli Konut Vergisi Beyannamesi', p, g, gunAyarla(p.yil, 2, p.oran.gun.dkv)); const T = K.had('dkv', aySon(p.yil, p.ay)); const t = K.iste('tek', 'Kapsama giren başka konutun var mı? (en düşük değerli tek konut muaf)', { tur: 'sec', secenek: EH }); const d = K.iste('deger', 'Vergiye tabi konutun bina vergi değeri (TL)', { ipucu: T ? `Sınır ${TL(T[0][0])}` : `${p.yil} sınırı kesinleşmedi` }); const h = K.iste('hisse', 'Hissen (%)', { ipucu: 'Tamamı seninse 100' }); if (h !== null && (h > 100 || h <= 0)) K.kilitle('Hisse 0 ile 100 arasında olmalı.');
    if (t === 'hayir') { K.not('Kapsama giren tek konut muaftır; beyanname verilmez.'); K.b.kilit = []; return K.bitir({ gerekmez: true }); } const tam = hep(d, T) ? dkvHesap(d, T) : null; const v = hep(tam, h) ? r2(tam * h / 100) : null; K.satir('d', 'Bina vergi değeri', d, { kaynak: 'giris' }); K.satir('tam', 'Konutun toplam vergisi (binde 3 / 6 / 10)', tam, { f: T ? `ROUND(${T.map(([a, o], i) => `MAX(0,{d}-${a})*${(o - (i ? T[i - 1][1] : 0)) / 1000}`).join('+')},2)` : '' }); K.satir('ode', 'Hissene düşen vergi', v, { f: `ROUND({tam}*${h || 0}/100,2)`, kalin: true }); K.satir('tak', 'Taksit (Şubat ve Ağustos sonu)', v === null ? null : r2(v / 2), { f: 'ROUND({ode}/2,2)' }); K.yer('Taşınmaz Bilgileri', 'Bina vergi değeri', d); K.yer('Taşınmaz Bilgileri', 'Hisse oranı', h === null ? null : `%${h}`); K.yer('Vergi Bildirimi', 'Hesaplanan vergi', v); sonucYaz(K, 'Yıllık değerli konut vergisi', v); return K.bitir();
  }
  const vivHesap = (m, tur, V = B26.viv) => { let k = m; let t = 0; V[tur].forEach((o, i) => { const d = i < V.dilim.length ? Math.min(k, V.dilim[i]) : k; t += d * o / 100; k -= d; }); return r2(t); };
  function viv(veri, p, g) {
    const K = kurucu('viv', 'Veraset ve İntikal Vergisi Beyannamesi (kişi başına)', p, g, TARIHSIZ('Türkiye\'de ölümde 4 ay, bağışta 1 ay')); const b = K.b; const s = K.iste('tur', 'İntikal türü', { tur: 'sec', secenek: [['cocukEs', 'Miras: çocuk ya da (çocukla birlikte) eş'], ['tekEs', 'Miras: eş, çocuk/torun yok'], ['mirasDiger', 'Miras: diğer mirasçı'], ['aileBagis', 'Bağış: anne, baba, eş veya çocuktan (evlatlıktan evlat edinene hariç)'], ['bagis', 'Bağış: diğer kişiden']] }); const t = K.iste('tarih', 'Ölüm / bağış tarihi', { tur: 'tarih' }); const m = K.iste('pay', 'Kişiye düşen değer (borç ve cenaze gideri düşülmüş, VUK değerleri)'); const mir = s && !/agis/.test(s);
    const V = t ? K.had('viv', t) : null; if (t && s) /* tarife ölüm ya da bağış gününe göredir */ b.sure = ayEkle(t, mir ? 4 : 1); const is = !s || !V ? null : s === 'cocukEs' ? V.cocukEs : s === 'tekEs' ? V.tekEs : mir ? 0 : V.ivazsizIstisna; const mat = hep(m, is) ? r2(Math.max(0, m - is)) : null; const ham = mat === null ? null : vivHesap(mat, mir ? 'veraset' : 'ivazsiz', V); const v = ham === null ? null : r2(s === 'aileBagis' ? ham / 2 : ham);
    const dl = V ? V.dilim : []; const or = V ? V[mir ? 'veraset' : 'ivazsiz'] : []; let alt = 0; const pr = or.map((o, i) => { const x = i ? `MAX(0,{mat}-${alt})*${r2((o - or[i - 1]) * 100) / 10000}` : `{mat}*${o / 100}`; alt += dl[i] || 0; return x; }); K.satir('m', 'Kişiye düşen değer', m, { kaynak: 'giris' }); K.satir('is', '(−) İstisna', is, { kaynak: 'sabit' }); K.satir('mat', 'Matrah', mat, { f: 'MAX(0,ROUND({m}-{is},2))' }); K.satir('ode', 'Veraset ve intikal vergisi', v, { f: s && V ? `ROUND((${pr.join('+')})${s === 'aileBagis' ? '/2' : ''},2)` : '', kalin: true });
    K.yer('İntikal Bilgileri', 'Kişiye düşen değer', m); K.yer('İntikal Bilgileri', 'İstisna', is); K.yer('Vergi Bildirimi', 'Hesaplanan vergi', v); K.not('Ödeme 3 yılda, her yıl Mayıs ve Kasım\'da eşit taksitle. Ölüm ya da mirasçı yurt dışındaysa beyan süresi değişir.'); sonucYaz(K, 'Veraset ve intikal vergisi', v); return K.bitir();
  }
  function notlar(veri, p, g) {
    const K = kurucu('notlar', 'Münferit ve bağımsız bildirimler (bilgi)', p, g, TARIHSIZ('İşleme göre değişir')); K.b.uyarilar = []; if (p.sektor === 'enerji') [['Enerji (RES/GES): ÖTV', 'Rüzgâr ve güneş santrali elektrik satışı için ÖTV vermez; ÖTV (I) akaryakıt ve doğal gaz içindir'], ['Enerji: Elektrik ve Havagazı Tüketim Vergisi', 'Yalnız son tüketiciye satışta; tahsilatı izleyen ayın 20\'si, belediyeye. Katalogdan ekle'], ['Enerji: RES katkı payı', 'TEİAŞ önceki yılın üretimi için Ocak\'ta faturalar; yıl sonunda 740 / 381 tahakkuk et'], ['Enerji: EPİAŞ satışı', 'KDV nihai uzlaştırma tarihinde doğar, fatura 7 gün içinde'], ['Enerji: elektrik üretimi lisans harcı', 'Yalnız hidrolik santral: önceki yıl hasılatının binde 15\'i; Nisan\'da bildirim, Mayıs\'ta ödeme']].forEach(([a, x]) => K.yer('Sektör', a, x)); [['Gelir vergisi münferit beyanname (dar mükellef)', 'Kazancın doğduğu tarihten itibaren 15 gün'], ['Kurumlar vergisi özel beyanname (dar mükellef)', 'Kazancın elde edildiği tarihten itibaren 15 gün'], ['KDV-5 (icra ve satış daireleri)', 'Bedelin tahsil edildiği günü izleyen gün mesai bitimi'], ['KDV9015 (KDV tevkifatı kodu)', 'e-Beyan\'da ayrı beyannamedir; kapsamını GİB kılavuzundan doğrula'], ['GVK geçici 67 tevkifat muhtasarı', '(1) ve (3). fıkralar üç aylık, diğerleri aylık; izleyen ayın 26\'sı'], ['İlan ve reklam vergisi (belediye)', 'İzleyen ayın 20\'si'], ['Çekiliş ve yarışma ikramiyesi veraset vergisi', 'İzleyen ayın 20\'si'], ['Motorlu taşıtlar vergisi', 'Beyanname yok: Ocak ve Temmuz taksiti'], ['Emlak ve çevre temizlik vergisi', 'Beyanname yok: değer değişirse belediyeye bildirim']].forEach(([a, x]) => K.yer('Bilgi', a, x)); return K.bitir();
  }

  const kurumlar = (v, p, g) => yillik(v, { ...p, tur: 'kurum', finans: p.sektor === 'finans' }, g); const gelir = (v, p, g) => yillik(v, { ...p, tur: 'sahis', finans: false }, g);
  const MOTOR = { kdv1, kdv2, kdv2b, kdv3, kdv4, muhsgk, muhsgk2, gecici, yillik, kurumlar, gelir, yatkv, katkv, karpayi, damga, damgaM, konaklama, turizm, gekap, otv, otv2a, otv2, otv3, otv4, bsmv, oiv, dhv, sov, kkdf, etv, dkv, viv, notlar };
  // Seçicide her zaman görünen katalog. mizan: rakamı yalnız mizandan gelir (mizan yüklenmeden sonuç çıkmaz)
  const KATALOG = [
    { grup: 'KDV', kalem: [['kdv1', 'KDV-1', 1], ['kdv2', 'KDV-2'], ['kdv2b', 'KDV-2B (hasılat esaslı sorumlu)'], ['kdv3', 'KDV-3 (elektronik hizmet)'], ['kdv4', 'KDV-4 (hasılat esaslı)']] },
    { grup: 'Muhtasar ve Prim', kalem: [['muhsgk', 'MUHSGK'], ['muhsgk2', 'MUHSGK2 (ücret gizliliği)']] },
    { grup: 'Gelir ve Kurumlar', kalem: [['gecici', 'Geçici Vergi (Kurum/Gelir)', 1], ['kurumlar', 'Kurumlar Vergisi', 1], ['gelir', 'Yıllık Gelir Vergisi', 1], ['yatkv', 'Yerel Asgari Tamamlayıcı (YATKV)'], ['katkv', 'Küresel Asgari Tamamlayıcı (KATKV)'], ['karpayi', 'Kâr Payı / Ek Vergi']] },
    { grup: 'Özel ve Sektörel', kalem: [['damga', 'Damga (sürekli)'], ['damgaM', 'Damga (münferit)'], ['konaklama', 'Konaklama'], ['turizm', 'Turizm Payı'], ['gekap', 'GEKAP'], ['bsmv', 'BSMV'], ['oiv', 'ÖİV'], ['dhv', 'DHV'], ['sov', 'Şans Oyunları'], ['kkdf', 'KKDF'], ['etv', 'Elektrik Tüketim Vergisi'], ['dkv', 'Değerli Konut'], ['viv', 'Veraset ve İntikal'], ['notlar', 'Münferit bildirim notları']] },
    { grup: 'ÖTV', kalem: [['otv', 'ÖTV I (petrol)'], ['otv2a', 'ÖTV II (tescile tabi)'], ['otv2', 'ÖTV II (tescilsiz)'], ['otv3', 'ÖTV III (alkol, tütün)'], ['otv4', 'ÖTV IV (dayanıklı tüketim)']] }
  ].map((x) => ({ grup: x.grup, kalem: x.kalem.map(([id, ad, mizan]) => ({ id, ad, mizan: !!mizan })) }));
  const MIZANLI = new Set(KATALOG.flatMap((x) => x.kalem.filter((k) => k.mizan).map((k) => k.id)));
  const BOS = Object.freeze({ tur: 'mizan', ad: '', hesaplar: [], uyari: [], bos: true });
  const SEKTOR_EK = { ticaret: ['gekap'], uretim: ['gekap', 'damga'], insaat: ['damga'], yazilim: [], gida: ['gekap', 'turizm'], turizm: ['konaklama', 'turizm', 'gekap'], saglik: ['damga'], enerji: ['damga', 'notlar'], lojistik: ['damga'], tarim: ['gekap'], disticaret: ['gekap', 'otv'], finans: ['bsmv', 'damga', 'kkdf'] };

  // Sektör: önce hesap yapısı, sonra hesap adları; net değilse '' (kullanıcı seçer)
  function sektorBul(veri) {
    const l = veri.tur === 'muavin' ? toplaHareket(veri.hareketler) : veri.hesaplar; const v = (...k) => l.some((x) => k.some((c) => x.kod.startsWith(c)) && (x.b || x.a || x.bak)); const t = (k) => l.filter((x) => x.kod.startsWith(k)).reduce((n, x) => n + x.a, 0);
    if (v('170', '350')) return 'insaat'; if (l.some((x) => x.kod.startsWith('360') && tur360(x) === 'konaklama')) return 'turizm'; const a = SEK.algila(l.map((x) => x.ad).join(' ')); if (a) return a; if (v('710', '720', '730', '151', '152', '620')) return 'uretim'; if (t('601') > t('600')) return 'disticaret'; if (v('153', '621')) return 'ticaret'; return v('622', '740') ? 'yazilim' : '';
  }
  function aktifler(veri, p) {
    const l = veri.tur === 'muavin' ? toplaHareket(veri.hareketler) : veri.hesaplar; const t = new Set(l.filter((x) => x.kod.startsWith('360')).map(tur360)); const s = new Set(['kdv1', 'kdv2', 'muhsgk']); if (p.ay % 3 === 0) s.add('gecici'); if (p.ay === 12) s.add('yillik'); (SEKTOR_EK[p.sektor] || []).forEach((x) => s.add(x)); ['konaklama', 'turizm', 'gekap', 'bsmv', 'damga', 'oiv', 'dhv', 'sov', 'kkdf', 'etv'].forEach((x) => { if (t.has(x)) s.add(x); }); if (p.sektor === 'enerji' && l.some((x) => /^(15|60|62)/.test(x.kod) && /akaryakit|motorin|benzin|lpg|dogal ?gaz|petrol/.test(fold(x.ad)))) s.add('otv'); l.filter((x) => x.kod.startsWith('360') && tur360(x) === 'otv').forEach((x) => s.add(otvListe(x.ad))); if (s.has('gekap') && p.ay % 3 && !t.has('gekap')) s.delete('gekap'); return Object.keys(MOTOR).filter((x) => s.has(x));
  }

  // Toplam damga: MUHSGK'daki ücret damgası + damga beyannameleri ↔ 360 damga hesapları
  function damgaKontrol(beyan, H, capraz) {
    const deger = (b, k) => { const x = b.satirlar.find((y) => y.k === k); return x ? x.v : null; }; const mu = beyan.filter((b) => /^muhsgk2?$/.test(b.id)); const da = beyan.filter((b) => /^damgaM?$/.test(b.id)); if (!mu.length && !da.length) return;
    const ucret = mu.map((b) => deger(b, 'dv')); const diger = da.map((b) => (b.kilitli ? null : deger(b, 'ode'))); const miz = t360(H, 'damga', 'ucretDv'); const topla = (l) => (l.some((x) => x === null) ? null : r2(l.reduce((t, x) => t + x, 0))); const u = topla(ucret); let d = topla(diger); const yalnizU = d === null && u > 0 && Math.abs(r2(miz - u)) <= KURUS; if (yalnizU) d = 0; const beyanT = u === null || d === null ? null : r2(u + d); if (!beyanT && !miz && !da.length && beyanT !== null) return;
    const s = { beyanname: 'MUHSGK + Damga', ad: 'Toplam damga (MUHSGK ücret + Damga beyannamesi) ↔ 360 damga', beyan: beyanT, mizan: miz, fark: beyanT === null ? null : r2(beyanT - miz) }; const ic = capraz.find((c) => c.damgaStopajda);
    if (beyanT === null) Object.assign(s, { durum: 'eksik', aciklama: u === null ? 'MUHSGK\'daki ücret damgası girilince hesaplanır' : `Damga beyannamesini doldur: 360 damgada ücret dışı ${TL(r2(miz - u))} görünüyor` });
    else if (Math.abs(s.fark) <= KURUS) { Object.assign(s, { durum: yalnizU ? 'bilgi' : 'tamam', aciklama: yalnizU ? 'Uyumlu: 360 damganın tamamı ücret damgası. Sözleşme damgası yoksa Damga beyannamesine 0 yaz' : '' }); if (ic) Object.assign(ic, { durum: 'hata', damgaStopajda: false, aciklama: 'Fark ücret damgası kadar, ama damga 360 damga hesabında da var: iki kez kaydedilmiş olabilir' }); }
    else if (ic && Math.abs(r2(s.fark - u)) <= KURUS) Object.assign(s, { durum: 'bilgi', aciklama: `Uyumlu: ücret damgası (${TL(u)}) 360 stopaj hesabında izlenmiş` });
    else Object.assign(s, { durum: 'hata', aciklama: s.fark < 0 && !da.length ? 'Fark: sözleşme/kira damgası olabilir; katalogdan Damga beyannamesini ekle. Ya da önceki aydan ödenmemiş damga' : 'Fark: kaydedilmemiş ücret/sözleşme damgası, yanlış alt hesap ya da önceki aydan ödenmemiş damga' }); capraz.push(s);
  }
  function hazirla(ham0, ham, giris = {}, ek = [], haric = []) {
    const veri = ham0 || BOS; const p = { bos: !!veri.bos, sektor: ham.sektor || sektorBul(veri), tur: ham.tur === 'sahis' ? 'sahis' : 'kurum', yil: Number(ham.yil) || B26.yil, ay: Math.min(12, Math.max(1, Number(ham.ay) || 12)), kapsam: ham.kapsam === 'donem' ? 'donem' : 'kumulatif' }; p.finans = p.sektor === 'finans' && p.tur === 'kurum' && ham.finans !== false;
    if (p.yil < B26.yil) throw new Error(`Oran ve had tablosu 1.1.${B26.yil}'dan başlar; ${p.yil} dönemi hesaplanmaz.`);
    p.oran = Object.freeze({ ...MUH.oranSeti(aySon(p.yil, p.ay)), gun: B26.gun }); const hadler = MUH.hadDurumu(p.yil); p.gelecek = hadler.bekliyor.length > 0 || p.yil > Number(MUH.HAD_KONTROL.slice(0, 4));
    if (veri.tur === 'muavin' && !veri.hareketler.some((x) => x.t.slice(0, 4) === String(p.yil))) throw new Error(`Muavinde ${p.yil} yılına ait hareket yok; yılı kontrol et.`); const s = p.bos ? [] : saglik(veri, p); const dengeli = !s.some((x) => x.ad === 'Borç ≠ Alacak');
    const gorulen = new Set(); const oto = p.bos ? [] : aktifler(veri, p); const sec = new Set([...oto, ...ek.filter((x) => MOTOR[x])]); const beyan = Object.keys(MOTOR).filter((x) => sec.has(x)).map((k) => { const b = MOTOR[k](veri, p, giris); if (gorulen.has(b.id) || haric.includes(b.id)) return null; gorulen.add(b.id); b.otomatik = oto.includes(k); if (p.bos && MIZANLI.has(b.id)) { b.kilit.unshift('Önce mizan ya da muavin yükle.'); b.kilitli = true; b.gerekmez = false; b.fisler = []; b.sonuc = null; } if (!dengeli && !b.gerekmez) { b.kilit.unshift('Mizan dengesiz: Borç ≠ Alacak düzelmeden beyanname kesinleşmez.'); b.kilitli = true; b.fisler = []; b.sonuc = null; } return b; }).filter(Boolean);
    const k1 = beyan.find((b) => b.id === 'kdv1'); const capraz = beyan.flatMap((b) => b.capraz); const H = erisim(veri, p); if (!p.bos) damgaKontrol(beyan, H, capraz); const kd = t360(H, 'kdv1'); if (k1 && kd > KURUS) capraz.push({ beyanname: k1.ad, ad: 'Ödenmemiş önceki KDV (360)', beyan: 0, mizan: kd, fark: r2(-kd), durum: 'uyari', aciklama: 'Mahsup öncesi mizanda 360 KDV bakiyesi: önceki ayın ödenmemiş KDV\'si olabilir' });
    return { p, veri, saglik: s, beyan, capraz, fisler: beyan.flatMap((b) => b.fisler.map((f) => ({ ...f, beyanname: b.ad }))), gelecekYil: p.gelecek, hadler, liste: H.liste };
  }

  // Had kaydının ekranda, raporda ve Excel'de görünen değeri ve geçerlilik aralığı
  function hadMetni(h) {
    if (h.durum !== 'kesin') return 'Bekliyor'; const d = h.deger; const n = (x) => x.toLocaleString('tr-TR', { minimumFractionDigits: h.birim === 'TL' && x % 1 ? 2 : 0, maximumFractionDigits: 2 });
    if (h.anahtar === 'kv.uretim') return d.oran ? `%${n(d.oran)}; zirai üretim dahil, ${d.haric.join(', ')} hariç` : `${d.puan} puan indirim`; if (h.anahtar === 'vuk.earsiv' && !d) return 'Sınır kalktı: tutarına bakılmaksızın e-Arşiv';
    return typeof d === 'string' ? d : typeof d !== 'number' ? 'Tarife' : { TL: `${n(d)} TL`, '%': `%${n(d)}`, puan: `${n(d)} puan`, binde: `binde ${n(d)}` }[h.birim] || n(d);
  }
  const gunTr = (t) => t.split('-').reverse().join('.'); const hadSure = (h) => (h.bitis ? `${gunTr(h.baslangic)} – ${gunTr(h.bitis)}` : `${gunTr(h.baslangic)}'den itibaren`);

  /* ============================ 5) Formüllü çalışma kâğıdı ============================ */
  function excelBelge(s, xy) {
    const T = (ad, tur = 'tl') => ({ ad, tur }); const n = s.liste.length + 1; const kisa = { kdv1: 'KDV-1', kdv2: 'KDV-2', muhsgk: 'MUHSGK', gecici: 'Geçici Vergi', kurumlar: 'Kurumlar', gelir: 'Gelir Vergisi', damga: 'Damga', konaklama: 'Konaklama', turizm: 'Turizm Payı', gekap: 'GEKAP', otv: 'ÖTV I', bsmv: 'BSMV', kdv2b: 'KDV-2B', kdv3: 'KDV-3', kdv4: 'KDV-4', muhsgk2: 'MUHSGK2', yatkv: 'YATKV', katkv: 'KATKV', karpayi: 'Kâr Payı', damgaM: 'Damga Münferit', otv2a: 'ÖTV II Tescilli', otv2: 'ÖTV II', otv3: 'ÖTV III', otv4: 'ÖTV IV', oiv: 'ÖİV', dhv: 'DHV', sov: 'Şans Oyunları', kkdf: 'KKDF', etv: 'Elektrik Tüketim', dkv: 'Değerli Konut', viv: 'Veraset', notlar: 'Notlar' };
    const miz = (k, y) => { const c = (h) => `SUMIFS(Mizan!$${h}$2:$${h}$${n},Mizan!$A$2:$A$${n},"${k}*")`; return y === 'B' ? `(${c('E')}-${c('F')})` : `(${c('F')}-${c('E')})`; };
    const sayfa = (b) => { const yer = new Map(b.satirlar.map((x, i) => [x.k, i + 2])); return { ad: kisa[b.id], sutunlar: [T('Satır', 'metin'), T('Tutar'), T('Kaynak', 'metin')], satirlar: b.satirlar.map((x) => { let f = (b.kilitli && x.v === null) || (!s.liste.length && /\[\d+:/.test(x.f)) ? '' : x.f; if (f) f = f.replace(/\{(\w+)\}/g, (_, k) => (yer.has(k) ? `B${yer.get(k)}` : '0')).replace(/\[(\d+):([AB])\]/g, (_, k, y) => miz(k, y)); return [x.ad, x.v === null ? { v: 'EKSİK BİLGİ', t: 'metin' } : { v: x.v, t: x.t, ...(f ? { f } : {}) }, { mizan: 'Mizan/muavin', giris: 'Kullanıcı girişi', sabit: 'Mevzuat', hesap: 'Formül' }[x.kaynak]]; }) }; };
    const bey = s.beyan.filter((b) => !b.gerekmez); const say = [{ ad: 'Özet', sutunlar: [T('Beyanname', 'metin'), T('Son gün', 'tarih'), T('Durum', 'metin'), T('Sonuç', 'metin'), T('Tutar')], satirlar: bey.map((b) => [b.ad, b.sure.son || null, b.kilitli ? `KİLİTLİ: ${b.kilit.length} eksik/hata` : 'Taslak hazır', b.sonuc ? b.sonuc.ad : '', b.sonuc ? b.sonuc.v : null]) }, ...bey.filter((b) => b.satirlar.length).map(sayfa)];
    if (s.gelecekYil) say.splice(1, 0, { ad: 'Had Durumu', sutunlar: [T('Durum', 'metin'), T('Kural / had', 'metin'), T(`${s.p.yil} değeri`, 'metin'), T('Geçerlilik', 'metin'), T('Kaynak', 'metin')], satirlar: [...s.hadler.kesin.map((h) => ['Kesinleşti', h.ad, hadMetni(h), hadSure(h), h.kaynak]), ...s.hadler.bekliyor.map((h) => ['Bekliyor: hesap yapılmaz', h.ad, '', '', `Beklenen: ${h.kaynak}`])] });
    if (s.fisler.length) { const l = s.fisler.flatMap((f, i) => f.satirlar.map((x) => ({ ...x, fis: `${i + 1} ${f.ad}`, not: [f.tarih, x.not].filter(Boolean).join(' · ') }))); say.push({ ...xy.yevmiyeSayfalari(l, 'Fişler')[0], ad: 'Fişler' }); }
    if (s.capraz.length) say.push({ ad: 'Çapraz Kontrol', sutunlar: [T('Beyanname', 'metin'), T('Kontrol', 'metin'), T('Beyanname tutarı'), T('Mizan tutarı'), T('Fark'), T('Durum', 'metin'), T('Açıklama', 'metin')], satirlar: s.capraz.map((c, i) => [c.beyanname, c.ad, c.beyan, c.mizan, c.fark === null ? null : { v: c.fark, f: `ROUND(C${i + 2}-D${i + 2},2)` }, { tamam: 'Uyumlu', hata: 'FARK VAR', eksik: 'Eksik bilgi', uyari: 'Kontrol et', bilgi: 'Uyumlu (bilgi)' }[c.durum], c.aciklama]) });
    const reh = bey.flatMap((b) => b.rehber.map((r) => [b.ad, r.kulakcik, r.satir, r.v === null ? { v: 'EKSİK', t: 'metin' } : typeof r.v === 'string' ? { v: r.v, t: 'metin' } : { v: r.v, t: 'tl' }])); say.push({ ad: 'BDP Rehberi', sutunlar: [T('Beyanname', 'metin'), T('Kulakçık / tablo', 'metin'), T('Satır', 'metin'), T('Yazılacak değer')], satirlar: reh });
    if (s.liste.length) say.push({ ad: 'Mizan', sutunlar: [T('Hesap Kodu', 'metin'), T('Hesap Adı', 'metin'), T('Borç'), T('Alacak'), T('Borç Bakiye'), T('Alacak Bakiye')], satirlar: s.liste.map((x) => [x.kod, x.ad, x.b, x.a, Math.max(0, x.bak), Math.max(0, -x.bak)]), toplam: [2, 3, 4, 5] });
    return { ad: `Beyanname ${s.p.yil}-${String(s.p.ay).padStart(2, '0')}`, sayfalar: say };
  }

  return { ORAN: B26, metinOku, sutunBul, oku, erisim, saglik, adat, tur360, sektorBul, aktifler, hazirla, excelBelge, hadMetni, hadSure, tarifeDiger, dkvHesap, vivHesap, fis, MOTOR, KATALOG, BOS, SEKTOR_EK };
}));
