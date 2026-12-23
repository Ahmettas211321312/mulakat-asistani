/* ============================================================
 * Copilot PRO — Otomatik Beyanname & Mizan/Muavin Motoru
 * TAMAMEN YEREL: bu dosyada ağ, yapay zekâ ya da depolama çağrısı yoktur; mizan verisi cihazdan çıkmaz.
 * İlkeler:
 *   - Mizandan bulunamayan bilgi UYDURULMAZ: "Eksik Bilgi Girişi" alanı olur; zorunlu alan boşken sonuç ve fiş KİLİTLİDİR (0 yazmak da bir cevaptır)
 *   - Yevmiye fişleri Borç = Alacak değilse üretilmez
 *   - Oran ve hadler tek kaynaktan gelir: tr_muhasebe_2026.js → BEYAN
 * Çıktı taslaktır; beyanı veren mali müşavir kontrol eder.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = dugum ? factory(require('./finans.js'), require('./denetim.js'), require('./tr_muhasebe_2026.js'), require('./hesap.js'), require('./tr_sektor_yevmiye.js'))
    : factory(root.FINANS, root.DENETIM, root.TR_MUHASEBE_2026, root.HESAP, root.SEKTOR);
  if (dugum) module.exports = api; else root.BEYANNAME = api;
}(typeof self !== 'undefined' ? self : this, function (F, D, MUH, HES, SEK) {
  'use strict';
  const O = MUH.BEYAN;
  const { sayi, tarih, iso } = F; const r2 = (n) => F.r2(n) + 0; // -0 → 0
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s === null || s === undefined ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]).replace(/[^a-z0-9%]+/g, ' ').trim();
  const bos = (v) => v === null || v === undefined || String(v).trim() === '';
  const TL = (n) => `${r2(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  const KURUS = 1; // yuvarlama toleransı (TL)

  /* ============================ 1) Mizan / muavin okuma ============================ */
  // .txt raporu: ayraç yoksa bütün satırlarda boş kalan sütun aralıklarından (≥ 2 boşluk) bölünür
  function metinOku(metin) {
    const t = String(metin || '').replace(/^\uFEFF/, '').replace(/\f/g, '\n'); const l = t.split(/\r?\n/).map((x) => x.replace(/\s+$/, ''));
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
      r.forEach((h, k) => { const n = fold(h); if (!n || n.length > 45) return; const x = KURAL.find(([ad, re]) => re.test(n) && (m[ad] === undefined || ad === 'b' || ad === 'a')); if (!x) return; if (cift[x[0]]) cift[x[0]].push(k); if (m[x[0]] === undefined) m[x[0]] = k; });
      // İki satırlı başlık: "Toplam (Borç, Alacak) | Bakiye (Borç, Alacak)"
      if (cift.b.length >= 2 && cift.a.length >= 2 && m.bb === undefined) { m.bb = cift.b[cift.b.length - 1]; m.ab = cift.a[cift.a.length - 1]; }
      const tam = (m.b !== undefined && m.a !== undefined) || (m.bb !== undefined && m.ab !== undefined) || m.bak !== undefined; const p = tam ? Object.keys(m).length : 0;
      if (p >= 2 && (!iyi || p > iyi.p)) iyi = { i, m, p };
    });
    if (iyi && iyi.m.kod === undefined && iyi.m.tarih === undefined) { // "Kod" başlığı üst satırda kalmış iki satırlı raporlar
      const v = satirlar.slice(iyi.i + 1, iyi.i + 60); const say = (k) => v.filter((r) => /^\d{1,3}([.\- ]?\d+)*$/.test(String(r[k] === null || r[k] === undefined ? '' : r[k]).trim())).length;
      const k = [0, 1, 2].find((x) => x !== iyi.m.b && x !== iyi.m.a && say(x) > v.length * 0.6); if (k !== undefined) { iyi.m.kod = k; if (iyi.m.ad === undefined && iyi.m.b !== k + 1) iyi.m.ad = k + 1; }
    }
    return iyi;
  }
  const kodSade = (x) => String(x === null || x === undefined ? '' : x).trim().replace(/\s*[-/ ]\s*/g, '.').replace(/\.+$/, '');

  function oku(satirlar, ad = '') {
    const s = (satirlar || []).filter((r) => Array.isArray(r) && r.some((x) => !bos(x))); const h = sutunBul(s);
    if (!h) throw new Error('Sütunlar eşleştirilemedi. Başlıklarda "Hesap Kodu", "Borç" ve "Alacak" (muavinde ayrıca "Tarih") bulunmalı.');
    const m = h.m; const uyari = []; const val = (r, k) => (m[k] === undefined ? null : r[m[k]]); let okunmayan = 0;
    const num = (r, k) => { const x = val(r, k); if (bos(x)) return 0; if (/\s*\((B|A)\)$/i.test(String(x))) { const n = sayi(String(x).replace(/\s*\((B|A)\)$/i, '')); return Number.isNaN(n) ? (okunmayan++, 0) : /\(A\)$/i.test(x) ? -n : n; } const n = sayi(x); if (Number.isNaN(n)) { okunmayan++; return 0; } return n; };
    const muavin = m.tarih !== undefined; const govde = s.slice(h.i + 1);
    if (muavin) {
      const har = []; let akt = null; let yil = null;
      govde.forEach((r) => {
        const td = val(r, 'tarih'); const d = td instanceof Date ? td : tarih(String(bos(td) ? '' : td).trim().split(/[ T]/)[0]); const metin = r.map((x) => (x instanceof Date ? '' : bos(x) ? '' : String(x).trim())).filter(Boolean).join(' ');
        if (/^(genel |ara |ay |gunluk )?(toplam|yekun)|nakl?i yekun|sayfa toplam/.test(fold(metin))) return;
        if (!d) { // hesap başlığı: "120.01 ABC Ltd" ya da "Hesap: 120.01 ABC Ltd"
          const x = metin.match(/^(?:hesap\s*(?:kodu|no)?\s*[:=]?\s*)?(\d{3}(?:[.\-/ ]\d+)*|\d{6,12})\s*[-:]?\s*(.*)$/i); const tut = m.b !== undefined && !bos(val(r, 'b')) && !Number.isNaN(sayi(val(r, 'b')));
          if (x && !(m.kod !== undefined && tut)) { akt = { kod: kodSade(x[1]), ad: x[2].replace(/[\d.,\s]+$/, '').trim() }; if (!/devir|devreden/.test(fold(metin))) return; }
          if (!/devir|devreden|acilis/.test(fold(metin))) { if (m.kod === undefined || bos(val(r, 'kod'))) return; }
        }
        const kod = m.kod !== undefined && !bos(val(r, 'kod')) ? kodSade(val(r, 'kod')) : akt && akt.kod; if (!kod || !/^\d{3}/.test(kod)) return;
        const t = d && !Number.isNaN(d.getTime()) ? iso(d) : ''; if (t && !yil) yil = t.slice(0, 4);
        const b = r2(num(r, 'b')); const a = r2(num(r, 'a')); if (!b && !a) return;
        har.push({ t, fis: bos(val(r, 'fis')) ? '' : String(val(r, 'fis')).trim(), kod, ad: m.ad !== undefined && !bos(val(r, 'ad')) ? String(val(r, 'ad')).trim() : (akt && akt.kod === kod && akt.ad) || '', b, a });
      });
      if (!har.length) throw new Error('Muavinde hareket satırı bulunamadı.'); if (har.length > 200000) throw new Error('En çok 200.000 hareket okunur; dosyayı böl.');
      har.forEach((x) => { if (!x.t) x.t = `${yil || O.yil}-01-01`; }); if (okunmayan) uyari.push(`${okunmayan} hücredeki sayı okunamadı ve 0 sayıldı.`);
      return { tur: 'muavin', ad, hareketler: har, uyari };
    }
    if (m.kod === undefined) throw new Error('Hesap kodu sütunu bulunamadı.');
    const ham = new Map(); let tekrar = 0;
    govde.forEach((r) => {
      const kod = kodSade(val(r, 'kod')); if (!/^\d{1,3}(\.|\d|$)/.test(kod) || /toplam|yekun/.test(fold(kod))) return; // 120.A01 gibi harfli alt hesaplar da okunur
      const bb = num(r, 'bb'); const ab = num(r, 'ab'); let b = num(r, 'b'); let a = num(r, 'a'); let bak = m.bb !== undefined || m.ab !== undefined ? bb - ab : m.bak !== undefined ? num(r, 'bak') : b - a;
      if (m.b === undefined) { b = Math.max(0, bak); a = Math.max(0, -bak); }
      bak = r2(bak); const x = ham.get(kod); if (x) tekrar++; ham.set(kod, x ? { ...x, b: r2(x.b + b), a: r2(x.a + a), bak: r2(x.bak + bak) } : { kod, ad: bos(val(r, 'ad')) ? '' : String(val(r, 'ad')).trim(), b: r2(b), a: r2(a), bak });
    });
    const l = [...ham.values()].sort((x, y) => (x.kod < y.kod ? -1 : 1)); if (!l.length) throw new Error('Mizanda hesap satırı bulunamadı.');
    // Üst hesaplar (1, 10, 120) alt kırılımla birlikte gelirse yalnız en alt düzey toplanır
    const ust = new Set(); l.forEach((x, i) => { const y = l[i + 1]; if (x.kod.length < 3 || (y && y.kod.startsWith(x.kod) && (x.kod.length === 3 || y.kod[x.kod.length] === '.'))) ust.add(x.kod); });
    const hesaplar = l.filter((x) => !ust.has(x.kod)); if (!hesaplar.length) throw new Error('Mizanda ana hesap düzeyi (100, 120...) yok; daha ayrıntılı mizan al.');
    l.filter((x) => ust.has(x.kod) && x.kod.length >= 3).forEach((x) => { const t = r2(hesaplar.filter((y) => y.kod.startsWith(x.kod)).reduce((n, y) => n + y.bak, 0)); if (Math.abs(t - x.bak) > KURUS) uyari.push(`${x.kod} ana hesabı ${TL(x.bak)}, alt hesap toplamı ${TL(t)}: eksik alt hesap olabilir.`); });
    if (tekrar) uyari.push(`${tekrar} tekrar eden hesap kodu birleştirildi.`); if (okunmayan) uyari.push(`${okunmayan} hücredeki sayı okunamadı ve 0 sayıldı.`);
    return { tur: 'mizan', ad, hesaplar, uyari };
  }

  /* ---------- Hesap erişimi (mizan ya da muavinden türetilen mizan) ---------- */
  const ayBas = (y, a) => `${y}-${String(a).padStart(2, '0')}-01`; const aySon = (y, a) => iso(new Date(Date.UTC(y, a, 0)));
  function toplaHareket(har) { const g = new Map(); har.forEach((x) => { const k = g.get(x.kod) || { kod: x.kod, ad: '', b: 0, a: 0 }; k.b = r2(k.b + x.b); k.a = r2(k.a + x.a); if (!k.ad) k.ad = x.ad; g.set(x.kod, k); }); return [...g.values()].map((x) => ({ ...x, bak: r2(x.b - x.a) })).sort((x, y) => (x.kod < y.kod ? -1 : 1)); }
  function erisim(veri, p, sonAy = p.ay) {
    const mu = veri.tur === 'muavin'; const l = mu ? toplaHareket(veri.hareketler.filter((x) => x.t <= aySon(p.yil, sonAy))) : veri.hesaplar;
    const uy = (on) => (Array.isArray(on) ? on : [on]); const sec = (on) => l.filter((x) => uy(on).some((k) => x.kod.startsWith(k)));
    let ayL = null;
    if (mu) { // aylık hareket; KDV mahsup fişleri (391 borç + 191 alacak) ayrılır
      const ay = veri.hareketler.filter((x) => x.t >= ayBas(p.yil, p.ay) && x.t <= aySon(p.yil, p.ay)); const f = new Map(); ay.forEach((x) => { const k = `${x.t}|${x.fis}`; if (!f.has(k)) f.set(k, {}); const y = f.get(k); if (x.kod.startsWith('391') && x.b) y.p = 1; if (/^19[018]/.test(x.kod) && x.a) y.q = 1; });
      ayL = toplaHareket(ay.filter((x) => { const y = f.get(`${x.t}|${x.fis}`); return !(x.fis && y.p && y.q); }));
    }
    const onc = mu ? toplaHareket(veri.hareketler.filter((x) => x.t < ayBas(p.yil, p.ay))) : null;
    const top = (d, on) => r2(d.filter((x) => uy(on).some((k) => x.kod.startsWith(k))).reduce((t, x) => t + x.bak, 0));
    return { mu, liste: l, sec, bak: (on) => top(l, on), aySec: (on) => (ayL || l).filter((x) => uy(on).some((k) => x.kod.startsWith(k)) && x.bak), ay: (on) => top(ayL || l, on), once: (on) => (onc ? top(onc, on) : null), var: (on) => sec(on).some((x) => x.bak) };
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
    if (/konaklama/.test(n)) return 'konaklama'; if (/ otv | ozel tuketim/.test(n)) return 'otv'; if (/gekap|geri kazanim/.test(n)) return 'gekap'; if (/turizm pay/.test(n)) return 'turizm'; if (/ bsmv |banka ve sigorta/.test(n)) return 'bsmv';
    if (/ kdv|katma deger/.test(n)) return /sorumlu|tevkif| 2 |kdv2|2 no/.test(n) ? 'kdv2' : 'kdv1'; if (/gecici|kurumlar vergisi/.test(n)) return 'gecici';
    if (/damga/.test(n)) return /ucret|bordro|personel|maas/.test(n) ? 'ucretDv' : 'damga'; if (/kira|gmsi/.test(n)) return 'kira'; if (/serbest meslek| smk | smm | sm /.test(n)) return 'smk'; if (/ucret|bordro|personel|maas|gelir vergisi| gv |stopaj|muhtasar/.test(n)) return 'ucretGv'; return 'diger';
  }
  const t360 = (H, ...tur) => r2(H.sec('360').filter((x) => tur.includes(tur360(x))).reduce((t, x) => t - x.bak, 0));
  const SARTLI = /odeme sart|sorumlu|tevkif|kdv ?2|2 no/;
  function gunAyarla(y, ay, gun) { const son = new Date(Date.UTC(y, ay, 0)).getUTCDate(); const d = new Date(Date.UTC(y, ay - 1, Math.min(gun || 31, son))); const n = HES.nextBusinessDay(d); return { yasal: iso(d), son: iso(n), tatilBilinir: n.getUTCFullYear() <= 2027 }; }
  const izleyen = (p, gun, ay = p.ay) => (ay === 12 ? gunAyarla(p.yil + 1, 1, gun) : gunAyarla(p.yil, ay + 1, gun));
  function fis(ad, satirlar, tarih_ = '') {
    const l = satirlar.map(([ba, kod, hesap, tutar, not]) => ({ fis: ad, kod, ad: hesap, borc: ba === 'B' ? r2(tutar) : 0, alacak: ba === 'A' ? r2(tutar) : 0, not: not || '' })).filter((x) => x.borc || x.alacak);
    if (l.some((x) => x.borc < 0 || x.alacak < 0)) throw new Error(`${ad}: negatif tutar`); const d = SEK.denge(l); if (l.length && !d.denk) throw new Error(`${ad}: Borç ≠ Alacak`); // kilit
    return l.length ? { ad, tarih: tarih_, satirlar: l } : null;
  }

  // Beyanname kurucusu: iste() eksik alanı kaydeder; değer yoksa null döner ve sonuç kilitlenir
  function kurucu(id, ad, p, giris, sure) {
    const b = { id, ad, sure, satirlar: [], alanlar: [], kilit: [], uyarilar: [], fisler: [], rehber: [], notlar: [], capraz: [], sonuc: null };
    const K = {
      b,
      iste(k, etiket, o = {}) {
        const ham = giris[`${id}.${k}`]; const a = { k: `${id}.${k}`, ad: etiket, tur: o.tur || 'sayi', secenek: o.secenek, ipucu: o.ipucu || '', zorunlu: o.zorunlu !== false, eksik: false }; let v;
        if (a.tur === 'sec') v = o.secenek.some((x) => x[0] === ham) ? ham : null; else if (a.tur === 'uzun') v = bos(ham) ? null : String(ham); else { v = bos(ham) ? null : sayi(ham); if (Number.isNaN(v) || (v !== null && v < 0 && !o.negatif)) { b.kilit.push(`${etiket}: geçerli bir sayı değil.`); v = null; } }
        a.eksik = v === null; b.alanlar.push(a); if (a.eksik && a.zorunlu) b.kilit.push(`Eksik: ${etiket}`); return v === null && !a.zorunlu && a.tur === 'sayi' ? 0 : v;
      },
      satir(k, etiket, v, o = {}) { b.satirlar.push({ k, ad: etiket, v: v === null || v === undefined ? null : typeof v === 'number' ? r2(v) : v, t: o.t || 'tl', kaynak: o.kaynak || 'hesap', f: o.f || '', kalin: !!o.kalin }); return v; },
      yer(kulakcik, satir, v) { b.rehber.push({ kulakcik, satir, v: v === undefined ? null : v }); },
      kilitle(m) { b.kilit.push(m); }, uyar(m) { b.uyarilar.push(m); }, not(m) { b.notlar.push(m); },
      fis(ad_, l, t) { const x = fis(ad_, l, t); if (x) b.fisler.push(x); },
      karsi(ad_, beyan, mizan, aciklama, tol = KURUS) { const e = beyan === null || mizan === null; const fark = e ? null : r2(beyan - mizan); b.capraz.push({ beyanname: ad, ad: ad_, beyan: e && beyan === null ? null : r2(beyan), mizan: mizan === null ? null : r2(mizan), fark, durum: e ? 'eksik' : Math.abs(fark) <= tol ? 'tamam' : 'hata', aciklama: aciklama || '' }); return !e && Math.abs(fark) <= tol; },
      bitir(ek) { b.kilitli = b.kilit.length > 0; if (b.kilitli) { b.fisler = []; b.sonuc = null; b.rehber = b.rehber.map((x) => (x.sabit ? x : { ...x })); } if (ek) Object.assign(b, ek); return b; }
    };
    if (p.yil > O.yil) { K.uyar(`${p.yil} had ve oranları kesinleşmedi: ${O.yil} oranları kullanıldı. Yıl başı tebliğleri yayımlanınca güncellenmeden beyan etme.`); } else if (p.yil < O.yil) K.uyar(`${p.yil} için ${O.yil} oranları kullanıldı; o yılın oranlarını doğrula.`);
    return K;
  }
  const EH = [['evet', 'Evet'], ['hayir', 'Hayır']];
  const hep = (...x) => x.every((v) => v !== null && v !== undefined);

  /* ============================ 4) Beyannameler ============================ */
  function kdv1(veri, p, g) {
    const K = kurucu('kdv1', '1 No.lu KDV Beyannamesi', p, g, izleyen(p, O.gun.kdv1)); const H = erisim(veri, p); const b = K.b;
    const hes = r2(-H.ay('391')); const ind = H.ay('191'); const t198 = r2(H.aySec('198').filter((x) => /kdv/.test(fold(x.ad))).reduce((t, x) => t + x.bak, 0)); const dev = H.mu ? H.once('190') : H.bak('190'); const M = (s) => (H.mu ? {} : { f: s });
    const satisAy = r2(-H.ay(['600', '601', '602', '610', '611', '612'])); const ihr = r2(-H.ay('601'));
    if (!H.mu && !hes && !ind && H.bak(['600', '601', '602']) < 0) K.kilitle('191 ve 391 sıfır: KDV mahsubu yapılmış mizan. Mahsuptan ÖNCEKİ mizanı ya da muavini yükle.'); if (hes < 0 || ind < 0 || dev < 0) K.kilitle('191/391/190 ters bakiyeli; önce mizanı düzelt.');
    // Oran kırılımı yalnız alt hesap ADINDAN okunur (kod sonundaki 01, 10, 20 sıra numarası olabilir)
    const l = H.aySec('391'); const oran = (x) => { const m = x.ad.match(/%\s*(\d{1,2})(?!\d)/); return m && O.kdvOran.includes(Number(m[1])) && !/tevkif|ilave|iade|duzelt|sorumlu/.test(fold(x.ad)) ? Number(m[1]) : 0; };
    const oto = l.length > 0 && l.every(oran); const mat = {}; let tevM = 0; let tevK = 0; let ilave = 0;
    if (oto) O.kdvOran.forEach((o) => { mat[o] = r2(l.filter((x) => oran(x) === o).reduce((t, x) => t - x.bak, 0) * 100 / o); });
    else { O.kdvOran.forEach((o) => { mat[o] = K.iste(`m${o}`, `%${o} KDV'li teslim ve hizmet matrahı`, { ipucu: `391'in alt hesap adlarında oran yok; 391 toplamı ${TL(hes)}` }); }); tevM = K.iste('tevM', 'Kısmi tevkifatlı satış matrahı'); tevK = K.iste('tevK', 'Kısmi tevkifatlı satışta senin beyan edeceğin KDV', { ipucu: 'Tevkifattan sonra kalan kısım' }); ilave = K.iste('ilave', 'İlave edilecek KDV (KKEG, zayi mal, iade)'); }
    const ist = K.iste('istisna', 'İstisna kapsamındaki teslim ve hizmet (ihracat dahil)', { zorunlu: ihr > 0, ipucu: ihr > 0 ? `601 dönem tutarı ${TL(ihr)}` : 'Yoksa boş bırak' }); const dig = K.iste('diger', 'Sabit kıymet satışı ve hasılat dışı KDV\'li işlem (matrahın içinde olan)', { zorunlu: false, ipucu: 'Çapraz kontrolde 600 ile farkı açıklar' });
    O.kdvOran.forEach((o) => { K.satir(`m${o}`, `%${o} matrah`, mat[o], { kaynak: oto ? 'mizan' : 'giris' }); K.satir(`k${o}`, `%${o} hesaplanan KDV`, mat[o] === null ? null : mat[o] * o / 100, { f: `ROUND({m${o}}*${o / 100},2)` }); }); if (!oto) { K.satir('tevM', 'Kısmi tevkifatlı işlem matrahı', tevM, { kaynak: 'giris' }); K.satir('tevK', 'Kısmi tevkifatlı işlem KDV\'si (satıcı payı)', tevK, { kaynak: 'giris' }); K.satir('ilave', 'İlave edilecek KDV', ilave, { kaynak: 'giris' }); } else { K.satir('tevK', 'Tevkifatlı / ilave KDV', 0, { kaynak: 'mizan' }); K.satir('ilave', 'İlave edilecek KDV', 0, { kaynak: 'mizan' }); }
    const hv = O.kdvOran.map((o) => mat[o]); const hesB = hep(...hv, tevK, ilave) ? r2(O.kdvOran.reduce((t, o) => t + r2(mat[o] * o / 100), 0) + tevK + ilave) : null; K.satir('hes', 'Toplam hesaplanan KDV', hesB, { f: 'ROUND({k20}+{k10}+{k1}+{tevK}+{ilave},2)', kalin: true });
    if (!K.karsi('Hesaplanan KDV ↔ 391', hesB, hes, 'Oran kırılımı 391 ile aynı olmalı') && hesB !== null) K.kilitle(`Hesaplanan KDV (${TL(hesB)}) 391 ile (${TL(hes)}) tutmuyor.`);
    const sart = r2(H.aySec('191').filter((x) => SARTLI.test(fold(x.ad))).reduce((t, x) => t + (H.mu ? x.b : x.bak), 0) + t198); let od = 'evet'; if (sart > 0) od = K.iste('kdv2Odendi', `KDV-2 ayın ${O.gun.kdv2}'inde ödendi mi? (${TL(sart)} ödeme şartlı)`, { tur: 'sec', secenek: EH, ipucu: 'Ödenmeden 191\'de indirilemez (KDVK 9, 29)' });
    const dus = od === 'hayir' ? sart : 0; const ind191 = r2(ind - (od === 'hayir' ? sart - t198 : 0)); const i198 = od === 'hayir' ? 0 : t198; const sor = od === 'evet' ? sart : 0;
    K.satir('i108', 'Yurt içi alım ve ithalat KDV\'si (191)', r2(ind191 + i198 - sor), { kaynak: 'mizan' }); K.satir('i109', 'Sorumlu sıfatıyla ödenen KDV', od === null ? null : sor, { kaynak: 'mizan' }); K.satir('dev', 'Önceki dönemden devreden KDV (190)', dev, { kaynak: 'mizan', ...M('[190:B]') });
    const topI = od === null ? null : r2(ind191 + i198 + dev); K.satir('ind', 'Toplam indirimler', topI, { f: '{i108}+{i109}+{dev}', kalin: true }); if (dus) K.uyar(`${TL(dus)} ödeme şartlı KDV bu ay indirilmedi; KDV-2 ödenince indirilir.`);
    const fark = hep(hesB, topI) ? r2(hesB - topI) : null; const iadeUst = fark === null ? null : Math.max(0, -fark); const iade = ihr > 0 || ist > 0 ? K.iste('iade', 'Bu dönem iadesi istenen KDV (KDVK 11, 32)', { ipucu: 'Yüklenilen KDV listesinden; istemiyorsan 0' }) : 0; if (hep(iade, iadeUst) && iade > iadeUst) K.kilitle(`İade tutarı devreden KDV'yi (${TL(iadeUst)}) aşamaz.`);
    const ode = fark === null ? null : Math.max(0, fark); const yeni = hep(fark, iade) ? r2(Math.max(0, -fark) - iade) : null; K.satir('iade', 'İade edilecek KDV', iade, { kaynak: 'giris' }); K.satir('ode', 'Ödenecek KDV (360)', ode, { f: 'MAX(0,ROUND({hes}-{ind},2))', kalin: true }); K.satir('yeni', 'Sonraki döneme devreden KDV (190)', yeni, { f: 'MAX(0,ROUND({ind}-{hes},2))-{iade}', kalin: true });
    const bedel = hep(...hv, tevM, ist) ? r2(hv.reduce((t, x) => t + x, 0) + tevM + ist) : null; K.satir('bedel', 'Teslim ve hizmet bedeli (aylık)', bedel, { f: `{m20}+{m10}+{m1}${oto ? '' : '+{tevM}'}+${ist || 0}` });
    if (H.mu || p.kapsam === 'donem') K.karsi('KDV-1 matrahı ↔ 600/601/602 (net, dönem)', bedel === null ? null : r2(bedel - dig), satisAy, 'Fark: avans/sabit kıymet faturası, 602 KDV\'siz gelir, dönem kayması');
    else { const o = K.iste('oncekiMatrah', 'Önceki ayların KDV-1 teslim ve hizmet bedeli toplamı', { zorunlu: false, ipucu: `Kümülatif kontrol için; Ocak ayındaysan 0. Mizanda ${TL(-H.bak(['600', '601', '602', '610', '611', '612']))} net satış var` }); const vr = !bos(g['kdv1.oncekiMatrah']) || p.ay === 1; K.karsi('KDV-1 kümülatif matrah ↔ 600/601/602 (net)', vr && bedel !== null ? r2(bedel + o - dig) : null, r2(-H.bak(['600', '601', '602', '610', '611', '612'])), 'Fark: avans/sabit kıymet faturası, 602 KDV\'siz gelir, iade (610)'); }
    O.kdvOran.forEach((o) => { if (mat[o] === null || mat[o]) K.yer('Matrah › Tevkifat Uygulanmayan İşlemler', `Matrah, KDV oranı %${o}`, mat[o]); }); if (tevM === null || tevM) K.yer('Matrah › Kısmi Tevkifat Uygulanan İşlemler', 'İşlem türü kodu + matrah + oran + tevkifat oranı (her tür ayrı satır)', tevM); if (ilave) K.yer('Matrah › Diğer İşlemler', 'İlave edilecek KDV (uygun işlem türü kodu)', ilave);
    K.yer('İndirimler', 'Önceki Dönemden Devreden İndirilecek KDV', dev); K.yer('İndirimler', '108 Yurtiçi Alımlara İlişkin KDV (ithalat payını 110 satırına ayır)', r2(ind191 + i198 - sor)); if (sor) K.yer('İndirimler', '109 Sorumlu Sıfatıyla Beyan Edilen KDV', sor); K.yer('İndirimler', 'Bu Döneme Ait İndirilecek KDV\'nin Oranlara Göre Dağılımı', 'Alış listesinden doldur (toplam 108+109+110)'); if (ist || ihr) K.yer('İstisnalar', 'İstisna kodu + teslim bedeli + yüklenilen KDV', ist); K.yer('Sonuç Hesapları', 'Teslim ve Hizmetlerin Karşılığını Teşkil Eden Bedel (aylık)', bedel); K.yer('Sonuç Hesapları', 'Ödenmesi Gereken KDV', ode); K.yer('Sonuç Hesapları', 'Sonraki Döneme Devreden KDV', yeni); K.yer('Sonuç Hesapları', 'Kredi Kartı ile Tahsil Edilen Bedel (KDV dahil)', 'POS/banka raporundan doldur');
    if (!b.kilit.length) {
      K.fis('KDV mahsup', [['B', '391', 'Hesaplanan KDV', hes], ['A', '191', 'İndirilecek KDV', ind191], ['A', '198', 'Diğer KDV', i198], ['A', '190', 'Devreden KDV (önceki)', dev], ['A', '360', 'Ödenecek Vergi ve Fonlar – KDV-1', Math.max(0, r2(hes - ind191 - i198 - dev)), `Son gün ${b.sure.son.split('-').reverse().join('.')}`], ['B', '190', 'Devreden KDV (yeni)', Math.max(0, r2(ind191 + i198 + dev - hes))]], aySon(p.yil, p.ay)); if (iade) K.fis('KDV iade alacağı', [['B', '136', 'Diğer Çeşitli Alacaklar – KDV İadesi', iade, 'KDVK 32'], ['A', '190', 'Devreden KDV', iade]], aySon(p.yil, p.ay));
      b.sonuc = ode ? { ad: 'Ödenecek KDV', v: ode } : { ad: 'Devreden KDV', v: yeni };
    }
    K.not('KKEG niteliğindeki giderlerin KDV\'si 191\'de kalmamalı (KDVK 30/d).'); return K.bitir({ bedel });
  }

  function kdv2(veri, p, g) {
    const K = kurucu('kdv2', '2 No.lu KDV Beyannamesi (sorumlu sıfatıyla)', p, g, izleyen(p, O.gun.kdv2)); const H = erisim(veri, p); const b = K.b; const l360 = H.sec('360').filter((x) => tur360(x) === 'kdv2'); const miz = r2(l360.reduce((t, x) => t - x.bak, 0)); const z = miz !== 0;
    const km = K.iste('kismiM', 'Kısmi/tam tevkifatlı yurt içi alış matrahı', { zorunlu: z, ipucu: 'Tevkifatlı fatura listesinden' }); const kk = K.iste('kismiK', 'Tevkif edilen KDV (yurt içi)', { zorunlu: z, ipucu: z ? `360 sorumlu KDV alt hesabı ${TL(miz)}` : '' }); const ym = K.iste('ydM', `Yurt dışından alınan hizmet matrahı (KDV %${O.sorumluKdv})`, { zorunlu: z });
    if (!z && !km && !kk && !ym) { K.not('360\'ta sorumlu sıfatıyla KDV alt hesabı yok. Tevkifatlı alış ya da yurt dışı hizmet varsa alanları doldur; yoksa KDV-2 verilmez.'); return K.bitir({ gerekmez: true }); }
    const yk = ym === null ? null : r2(ym * O.sorumluKdv / 100); const top = hep(kk, yk) ? r2(kk + yk) : null; K.satir('kismiM', 'Tevkifatlı yurt içi alış matrahı', km, { kaynak: 'giris' }); K.satir('kismiK', 'Tevkif edilen KDV', kk, { kaynak: 'giris' }); K.satir('ydM', 'Yurt dışı hizmet matrahı', ym, { kaynak: 'giris' }); K.satir('ydK', 'Yurt dışı hizmet KDV\'si', yk, { f: `ROUND({ydM}*${O.sorumluKdv / 100},2)` }); K.satir('ode', 'Ödenecek KDV-2', top, { f: '{kismiK}+{ydK}', kalin: true });
    if (hep(km, kk) && kk > r2(km * 0.2) + KURUS) K.kilitle('Tevkif edilen KDV, matrahın %20\'sinden büyük olamaz.'); if (hep(km, kk) && !km !== !kk) K.kilitle('Matrah ve tevkif edilen KDV birlikte girilmeli.'); if (!K.karsi('KDV-2 ↔ 360 sorumlu KDV', top, miz, 'Fark: kaydedilmemiş tevkifatlı fatura ya da yanlış alt hesap') && top !== null) K.kilitle('KDV-2 tutarı 360 alt hesabıyla tutmuyor; önce kaydı düzelt.');
    const sart = r2((H.mu ? H.aySec(['191', '198']) : H.sec(['191', '198'])).filter((x) => SARTLI.test(fold(x.ad)) || (x.kod.startsWith('198') && /kdv/.test(fold(x.ad)))).reduce((t, x) => t + (H.mu ? x.b : x.bak), 0)); K.karsi('KDV-2 ↔ ödeme şartlı 191/198', top, sart, 'Ödenene kadar ayrı alt hesapta izlenmeli; genel 191\'e yazıldıysa ayır');
    K.yer('Vergi Bildirimi › Tam Tevkifat Uygulanan İşlemlere Ait Bildirim', 'Yurt dışı hizmet: işlem türü + matrah + oran', ym); K.yer('Vergi Bildirimi › Kısmi Tevkifat Uygulanan İşlemlere Ait Bildirim', 'İşlem türü kodu + matrah + KDV oranı + tevkifat oranı (her tür ayrı satır)', km); K.yer('Ekler', 'Satıcı VKN, ad, fatura matrahı ve tevkif edilen KDV', 'Fatura listesinden doldur'); K.yer('Sonuç', 'Ödenmesi Gereken KDV', top);
    if (!b.kilit.length && top) { K.fis('KDV-2 ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar – Sorumlu KDV', top], ['A', '102', 'Bankalar', top]], b.sure.son); if (sart > 0 && Math.abs(sart - top) <= KURUS) K.fis('Ödeme şartlı KDV\'nin indirime alınması', [['B', '191.01', 'İndirilecek KDV', sart, 'KDV-2 ödendikten sonra; aynı dönemin KDV-1\'inde indirilir'], ['A', '191.ÖŞ', 'İndirilecek KDV – Ödeme Şartlı (veya 198)', sart]], b.sure.son); b.sonuc = { ad: 'Ödenecek KDV-2', v: top }; }
    return K.bitir();
  }

  function muhsgk(veri, p, g) {
    const K = kurucu('muhsgk', 'Muhtasar ve Prim Hizmet Beyannamesi (MUHSGK)', p, g, izleyen(p, O.gun.muhsgk)); const H = erisim(veri, p); const b = K.b; const X = H; const top = (...t) => r2(X.sec('360').filter((x) => t.includes(tur360(x))).reduce((n, x) => n - x.bak, 0)); const m361 = r2(X.sec('361').reduce((t, x) => t - x.bak, 0)); const mgv = top('ucretGv'); const mdv = top('ucretDv'); const mk = top('kira'); const ms = top('smk');
    const n = K.iste('calisan', 'Çalışan sayısı', { ipucu: 'Çalışan yoksa 0; ücret alanları istenmez' }); const v = n !== 0; const I = (k, e, i) => (v ? K.iste(k, e, { ipucu: i }) : 0);
    const br = I('brut', 'Toplam brüt ücret', 'Bordro icmalinden'); const gv = I('gv', 'Kesilen gelir vergisi (asgari ücret istisnası düşülmüş)', mgv ? `360 ücret stopajı ${TL(mgv)}` : ''); const dv = I('dv', 'Kesilen damga vergisi', mdv ? `360 ücret damga ${TL(mdv)}` : ''); const si = I('sgkIsci', 'SGK + işsizlik işçi payı', m361 ? `361 toplamı ${TL(m361)}` : ''); const sv = I('sgkIsveren', 'SGK + işsizlik işveren payı (teşvik düşülmüş)', '');
    const hz = v ? K.iste('hizmet', 'SGK hizmet listesi (TCKN, gün, PEK, meslek kodu, belge türü) bordroyla kontrol edildi mi?', { tur: 'sec', secenek: EH }) : 'evet'; if (hz === 'hayir') K.kilitle('SGK hizmet listesi hazır değil: MUHSGK bu bilgi olmadan verilemez.');
    const kb = K.iste('kira', 'GVK 94/5: brüt işyeri kirası', { ipucu: mk ? `360 kira stopajı ${TL(mk)} → brüt ${TL(mk * 100 / O.stopajKira)}` : 'Yoksa 0' }); const sb = K.iste('smk', 'GVK 94/2: brüt serbest meslek ödemesi', { ipucu: ms ? `360 SMK stopajı ${TL(ms)} → brüt ${TL(ms * 100 / O.stopajSmk)}` : 'Yoksa 0' }); const dm = K.iste('digerM', 'Diğer stopaj matrahı (hakediş, kâr payı, gider pusulası, pazaryeri…)', { ipucu: 'Yoksa 0' }); const ds = K.iste('digerS', 'Diğer stopaj tutarı'); if (hep(dm, ds) && ds > dm) K.kilitle('Diğer stopaj, matrahından büyük olamaz.');
    const ks = kb === null ? null : r2(kb * O.stopajKira / 100); const ss = sb === null ? null : r2(sb * O.stopajSmk / 100); const vergi = hep(gv, dv, ks, ss, ds) ? r2(gv + dv + ks + ss + ds) : null; const prim = hep(si, sv) ? r2(si + sv) : null; const net = hep(br, gv, dv, si) ? r2(br - gv - dv - si) : null; if (net !== null && net < 0) K.kilitle('Kesintiler brüt ücretten büyük.'); if (hep(br, si) && br && si > r2(br * 0.15) + KURUS) K.uyar('İşçi payı brütün %15\'ini aşıyor; bordro icmalini kontrol et.');
    [['brut', 'Brüt ücret', br], ['gv', 'Ücret gelir vergisi stopajı', gv], ['dv', 'Ücret damga vergisi', dv]].forEach((x) => K.satir(...x, { kaynak: 'giris' })); K.satir('kira', 'Brüt kira', kb, { kaynak: 'giris' }); K.satir('kiraS', `Kira stopajı %${O.stopajKira}`, ks, { f: `ROUND({kira}*${O.stopajKira / 100},2)` }); K.satir('smk', 'Brüt serbest meslek ödemesi', sb, { kaynak: 'giris' }); K.satir('smkS', `Serbest meslek stopajı %${O.stopajSmk}`, ss, { f: `ROUND({smk}*${O.stopajSmk / 100},2)` }); K.satir('digerS', 'Diğer stopaj', ds, { kaynak: 'giris' }); K.satir('vergi', 'Ödenecek vergi toplamı', vergi, { f: '{gv}+{dv}+{kiraS}+{smkS}+{digerS}', kalin: true }); K.satir('sgkIsci', 'İşçi primi', si, { kaynak: 'giris' }); K.satir('sgkIsveren', 'İşveren primi', sv, { kaynak: 'giris' }); K.satir('prim', 'Ödenecek SGK primi', prim, { f: '{sgkIsci}+{sgkIsveren}', kalin: true }); K.satir('net', 'Net ücret (335)', net, { f: '{brut}-{gv}-{dv}-{sgkIsci}' });
    K.karsi('MUHSGK vergi ↔ 360 stopaj hesapları', vergi, top('ucretGv', 'ucretDv', 'kira', 'smk', 'diger'), 'Fark: önceki aydan ödenmemiş stopaj, yanlış alt hesap ya da kaydedilmemiş kira/SMK'); K.karsi('SGK primi ↔ 361', prim, m361, 'Fark: önceki ay borcu, teşvik kaydı ya da Bağ-Kur'); if (v) K.karsi('Net ücret ↔ 335', net, r2(X.sec('335').reduce((t, x) => t - x.bak, 0)), 'Fark: ödenmiş ücret, avans ya da icra kesintisi');
    if (r2(H.bak('335')) === 0 && v) K.not('335 sıfır: ücret ödenmiş görünüyor, fark bundan kaynaklanabilir.'); K.yer('Vergiye Tabi İşlemler / Matrah ve Vergi Bildirimi', 'Ücret (tür kodu 011/012): brüt matrah ve kesilen vergi', gv); K.yer('Matrah ve Vergi Bildirimi', 'Kira ödemeleri GVK 94/5-a (041): brüt tutar', kb); K.yer('Matrah ve Vergi Bildirimi', 'Serbest meslek GVK 94/2-b (022): brüt tutar', sb); if (dm) K.yer('Matrah ve Vergi Bildirimi', 'Diğer ödemeler: ilgili tür kodu', dm); K.yer('Damga Vergisi', 'Ücret damga vergisi', dv); K.yer('Ödemeler / Alıcı Bilgileri', 'Kira ve SMK alanların TCKN/VKN, adı, brüt tutarı', 'Sözleşme ve makbuzlardan doldur'); K.yer('SGK Bildirimleri', 'İşyeri, çalışan listesi, gün, PEK, eksik gün nedeni, meslek kodu', hz === 'evet' ? 'Bordro programından XML aktar' : null); K.yer('Asgari Ücret İstisnası', 'İstisna edilen GV ve DV', 'Bordro icmalinden doldur');
    if (!b.kilit.length) { const s = aySon(p.yil, p.ay); if (v) K.fis('Ücret tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri (720/740/760 dağıtımı ile)', br + sv], ['A', '335', 'Personele Borçlar', net], ['A', '360', 'Ödenecek Vergi ve Fonlar – Ücret', gv + dv], ['A', '361', 'Ödenecek Sosyal Güvenlik Kesintileri', prim]], s); if (kb) K.fis('Kira tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri – Kira', kb], ['A', '360', 'Ödenecek Vergi ve Fonlar – Kira Stopajı', ks], ['A', '320', 'Satıcılar – Mal Sahibi', r2(kb - ks)]], s); if (vergi) K.fis('Stopaj ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar', vergi], ['A', '102', 'Bankalar', vergi]], b.sure.son); if (prim) K.fis('SGK ödemesi', [['B', '361', 'Ödenecek Sosyal Güvenlik Kesintileri', prim], ['A', '102', 'Bankalar', prim]], izleyen(p, 31).son); b.sonuc = { ad: 'Vergi + SGK primi', v: r2(vergi + prim) }; }
    K.not('SGK primi izleyen ayın son günü, vergi 26\'sında ödenir. 10 ve üzeri çalışanda İŞKUR çizelgesi unutulmamalı.'); return K.bitir();
  }

  /* ---------- Ticari kâr → mali kâr (geçici, kurumlar, gelir) ---------- */
  function kazanc(K, H, p) {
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
  function tarifeDiger(m) { let v = 0; O.gvDiger.forEach(([alt, o], i) => { if (m > alt) v += (m - alt) * (o - (i ? O.gvDiger[i - 1][1] : 0)) / 100; }); return r2(v); }
  const tarifeF = (x) => `ROUND(${O.gvDiger.map(([alt, o], i) => (i ? `MAX(0,${x}-${alt})*${(o - O.gvDiger[i - 1][1]) / 100}` : `${x}*${o / 100}`)).join('+')},2)`;
  function kurumVergisi(K, p, k) {
    const o = p.finans ? O.kvFinans : O.kv; const ih = K.iste('ihracat', `Matrahtaki ihracat kazancı (${O.ihracatPuan} puan indirim, KVK 32/7)`, { ipucu: 'Yoksa 0' }); const ur = K.iste('uretimK', p.yil > O.yil ? `Sanayi sicil belgeli üretim kazancı (%${O.uretimOran2027}, KVK 32/8)` : `Sanayi sicil belgeli üretim kazancı (${O.uretimPuan} puan indirim, KVK 32/8)`, { ipucu: 'İhracat kazancına yazdığını buraya yazma' }); const ua = p.yil > O.yil ? o - O.uretimOran2027 : O.uretimPuan;
    const ind = hep(k.mat, ih, ur) ? r2(Math.min(k.mat, ih) * O.ihracatPuan / 100 + Math.min(Math.max(0, k.mat - ih), ur) * ua / 100) : null; const nor = ind === null ? null : r2(k.mat * o / 100 - ind); K.satir('oran', 'Vergi oranı', o / 100, { t: 'yuzde', kaynak: 'sabit' }); K.satir('ori', 'Oran indirimi tutarı', ind, { f: `ROUND(MIN({mat},${ih || 0})*${O.ihracatPuan / 100}+MIN(MAX(0,{mat}-${ih || 0}),${ur || 0})*${r2(ua * 1000) / 100000},2)` }); K.satir('nor', 'Hesaplanan kurumlar vergisi', nor, { f: 'ROUND({mat}*{oran}-{ori},2)' });
    const ilk = K.iste('ilk3', 'Şirket ilk defa faaliyete başladığı ilk 3 hesap döneminde mi? (asgari vergi muafiyeti)', { tur: 'sec', secenek: EH }); const ai = ilk === 'evet' ? 0 : K.iste('asgIst', 'Asgari vergi matrahından düşülebilen istisna/indirim (32/C-2: iştirak, 10/1-g,h,i,j, Ar-Ge…)', { ipucu: 'Yukarıdaki istisna ve indirimlerin 32/C-2\'de sayılan kısmı; yoksa 0' });
    const am = ilk === 'evet' ? 0 : hep(ilk, ai, k.kar, k.kkeg, k.gz) ? r2(Math.max(0, k.kar + k.kkeg - ai - k.gz)) : null; const asg = am === null || ind === null ? null : r2(Math.max(0, am * O.kvAsgari / 100 - ind)); K.satir('am', 'Asgari vergi matrahı (32/C)', am, { f: ilk === 'evet' ? '' : `MAX(0,{kar}+{k950}+{kb}+{kf}+{kd}-${ai || 0}-{gz})` }); K.satir('asg', `Asgari kurumlar vergisi %${O.kvAsgari}`, asg, { f: `MAX(0,ROUND({am}*${O.kvAsgari / 100}-{ori},2))` }); if (k.gz > 0 && ilk === 'hayir') K.uyar('Asgari vergide geçmiş yıl zararı düşüldü (Danıştay yürütmeyi durdurma kararı, 10.02.2025); tebliğdeki son durumu kontrol et.');
    const v = hep(nor, asg) ? Math.max(nor, asg) : null; if (v !== null && asg > nor) K.uyar(`Asgari kurumlar vergisi devrede: ${TL(asg)} > ${TL(nor)}.`); K.satir('vergi', 'Ödenmesi gereken vergi (yüksek olan)', v, { f: 'MAX({nor},{asg})', kalin: true }); return v;
  }

  function gecici(veri, p, g) {
    const c = Math.ceil(p.ay / 3); const sy = c * 3; const sure = c === 4 ? gunAyarla(p.yil + 1, 2, O.gun.gecici) : gunAyarla(p.yil, sy + 2, O.gun.gecici); const K = kurucu('gecici', `Geçici Vergi Beyannamesi (${c}. dönem)`, p, g, sure); const H = erisim(veri, p, sy); const b = K.b; if (p.ay !== sy) K.kilitle(`Geçici vergi ${c}. dönemi ${sy}. ay sonu mizanıyla hesaplanır; dönemi ${sy}. ay seçip o mizanı yükle.`); if (p.kapsam === 'donem' && !H.mu) K.kilitle('Geçici vergi kümülatif mizan ister (Ocak’tan dönem sonuna).');
    const k = kazanc(K, H, p); let v; if (p.tur === 'sahis') { v = k.mat === null ? null : r2(k.mat * O.geciciSahis / 100); K.satir('vergi', `Hesaplanan geçici vergi %${O.geciciSahis}`, v, { f: `ROUND({mat}*${O.geciciSahis / 100},2)`, kalin: true }); } else v = kurumVergisi(K, p, k);
    const l193 = H.sec('193').filter((x) => x.bak > 0); const st = r2(l193.filter((x) => !/gecici/.test(fold(x.ad))).reduce((t, x) => t + x.bak, 0)); const on = c === 1 ? 0 : K.iste('onceki', 'Önceki dönem beyannamesinde hesaplanan geçici vergi', { ipucu: `193 bakiyesi ${TL(H.bak('193'))}` }); const s = K.iste('stopaj', 'Yıl başından beri kesilen stopaj (banka faizi, pazaryeri, hakediş)', { ipucu: st ? `193'te geçici vergi dışı ${TL(st)}` : 'Yoksa 0' }); K.satir('on', '(−) Önceki dönemde hesaplanan geçici vergi', on, { kaynak: 'giris' }); K.satir('st', '(−) Mahsup edilecek stopaj', s, { kaynak: 'giris' }); const ode = hep(v, on, s) ? r2(Math.max(0, v - on - s)) : null; K.satir('ode', 'Ödenecek geçici vergi', ode, { f: 'MAX(0,ROUND({vergi}-{on}-{st},2))', kalin: true });
    K.yer('Matrah Bildirimi', 'Dönem kârı / zararı (ticari bilanço)', k.kar); K.yer('Matrah Bildirimi', 'Kanunen kabul edilmeyen giderler', k.kkeg); K.yer('Matrah Bildirimi', 'İstisnalar', k.ist); K.yer('Matrah Bildirimi', 'Geçmiş yıl zararları (yıl yıl)', k.gz); K.yer('Matrah Bildirimi', 'Geçici vergi matrahı', k.mat); K.yer('Vergi Bildirimi', 'Hesaplanan geçici vergi', v); if (p.tur !== 'sahis') K.yer('Vergi Bildirimi', 'Yurt içi asgari kurumlar vergisi hesaplama tablosu', 'Çalışma kâğıdındaki "Asgari" satırlarından'); K.yer('Vergi Bildirimi', 'Önceki dönemlerde hesaplanan geçici vergi', on); K.yer('Vergi Bildirimi', 'Tevkif suretiyle ödenen vergiler', s); K.yer('Vergi Bildirimi', 'Ödenmesi gereken geçici vergi', ode); K.yer('Ekler', 'Gelir tablosu', 'Mizandan aktar');
    if (!b.kilit.length) { if (ode) K.fis('Geçici vergi tahakkuku', [['B', '193', 'Peşin Ödenen Vergiler ve Fonlar', ode, '370/371 geçici vergide kullanılmaz'], ['A', '360', 'Ödenecek Vergi ve Fonlar – Geçici Vergi', ode]], b.sure.son); if (ode) K.fis('Geçici vergi ödemesi', [['B', '360', 'Ödenecek Vergi ve Fonlar – Geçici Vergi', ode], ['A', '102', 'Bankalar', ode]], b.sure.son); b.sonuc = { ad: 'Ödenecek geçici vergi', v: ode }; }
    return K.bitir({ kazanc: k });
  }

  function yillik(veri, p, g) {
    const sh = p.tur === 'sahis'; const sure = sh ? gunAyarla(p.yil + 1, 3, 31) : gunAyarla(p.yil + 1, 4, 30); const K = kurucu(sh ? 'gelir' : 'kurumlar', sh ? 'Yıllık Gelir Vergisi Beyannamesi (ticari kazanç)' : 'Kurumlar Vergisi Beyannamesi', p, g, sure); const H = erisim(veri, p, 12); const b = K.b; if (p.ay !== 12) K.kilitle('Yıllık beyanname Aralık sonu (kesin) mizanla hesaplanır; dönemi Aralık seç.'); if (p.kapsam === 'donem' && !H.mu) K.kilitle('Yıllık beyanname kümülatif mizan ister.');
    const k = kazanc(K, H, p); let v; if (sh) { if (p.yil > O.yil) K.kilitle(`${p.yil} gelir vergisi tarifesi yayımlanmadı; hesap yapılmadı.`); const bk = K.iste('bagkur', 'Ödenen Bağ-Kur primi ve GVK 89 kişisel indirimleri (yukarıda yazmadıysan)', { ipucu: 'Yoksa 0' }); const m2 = hep(k.mat, bk) ? r2(Math.max(0, k.mat - bk)) : null; K.satir('bk', '(−) Kişisel indirimler', bk, { kaynak: 'giris' }); K.satir('m2', 'Gelir vergisi matrahı', m2, { f: 'MAX(0,{mat}-{bk})', kalin: true }); v = m2 === null ? null : tarifeDiger(m2); K.satir('vergi', 'Tarifeye göre gelir vergisi (GVK 103)', v, { f: tarifeF('{m2}'), kalin: true }); K.uyar('Yalnız ticari kazanç hesaplandı; kira, ücret, faiz gibi başka gelirin varsa beyannameye ekle.'); } else v = kurumVergisi(K, p, k);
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
    const K = kurucu('damga', 'Damga Vergisi Beyannamesi (sürekli mükellef)', p, g, izleyen(p, O.gun.damga)); const H = erisim(veri, p); const b = K.b; const s = K.iste('sozlesme', 'Bu ay imzalanan sözleşme/taahhüt tutarı (KDV hariç, damga istisnası olmayan)', { ipucu: 'Yoksa 0' }); const k = K.iste('kira', 'Bu ay imzalanan kira sözleşmelerinin süre boyunca toplam bedeli', { ipucu: 'Yoksa 0' }); const n = K.iste('enBuyuk', 'Kâğıt başına üst sınırı aşan sözleşme var mı?', { tur: 'sec', secenek: EH, ipucu: `Üst sınır ${TL(O.damga.ust)} vergi` }); if (n === 'evet') K.kilitle('Üst sınırı aşan kâğıtlar tek tek hesaplanmalı; bu tutarı elle belirle.');
    const v1 = s === null ? null : r2(s * O.damga.sozlesme / 1000); const v2 = k === null ? null : r2(k * O.damga.kira / 1000); const v = hep(v1, v2) ? r2(v1 + v2) : null; K.satir('s', 'Sözleşme tutarı', s, { kaynak: 'giris' }); K.satir('v1', `Binde ${String(O.damga.sozlesme).replace('.', ',')}`, v1, { f: `ROUND({s}*${O.damga.sozlesme}/1000,2)` }); K.satir('k', 'Kira toplamı', k, { kaynak: 'giris' }); K.satir('v2', `Binde ${String(O.damga.kira).replace('.', ',')}`, v2, { f: `ROUND({k}*${O.damga.kira}/1000,2)` }); K.satir('ode', 'Ödenecek damga vergisi', v, { f: '{v1}+{v2}', kalin: true }); K.karsi('Damga beyannamesi ↔ 360 damga', v, t360(H, 'damga'), 'Fark: kayda alınmamış sözleşme'); K.yer('Matrah', '1 sayılı tablo I/A-1 mukavelename', s); K.yer('Matrah', '1 sayılı tablo I/A-2 kira mukavelenamesi', k); K.yer('Sonuç', 'Ödenecek damga vergisi', v);
    if (!b.kilit.length && v) { K.fis('Damga vergisi tahakkuku (kayıtlı değilse)', [['B', '770', 'Genel Yönetim Giderleri – Damga Vergisi', v], ['A', '360', 'Ödenecek Vergi ve Fonlar – Damga', v]], aySon(p.yil, p.ay)); b.sonuc = { ad: 'Ödenecek damga vergisi', v }; } return K.bitir();
  }
  function oranli(id, ad, sure, alan, oran, birim, tur, hesap, yer) {
    return (veri, p, g) => {
      const K = kurucu(id, ad, p, g, sure(p)); const H = erisim(veri, p); const b = K.b; const o = typeof oran === 'function' ? oran(K) : oran; const m = K.iste('matrah', alan, { ipucu: H.mu || p.kapsam === 'donem' ? `600 dönem net satışı ${TL(-H.ay(['600', '610', '611', '612']))}` : `600 kümülatif net satış ${TL(-H.bak(['600', '610', '611', '612']))}; yalnız bu dönemin tutarını yaz` }); const v = hep(m, o) ? r2(m * o / birim) : null;
      K.satir('m', 'Matrah', m, { kaynak: 'giris' }); K.satir('o', birim === 100 ? 'Oran' : 'Oran (binde)', o === null ? null : birim === 100 ? o / 100 : o, { t: birim === 100 ? 'yuzde' : 'katsayi', kaynak: 'sabit' }); if (o !== null && birim !== 100) b.satirlar[b.satirlar.length - 1].v = o; K.satir('ode', 'Ödenecek tutar', v, { f: `ROUND({m}*{o}${birim === 100 ? '' : '/1000'},2)`, kalin: true }); K.karsi(`${ad} ↔ 360`, v, t360(H, tur), 'Fark: tahakkuk kaydı eksik ya da başka alt hesapta'); yer.forEach(([k, s, q]) => K.yer(k, s, q === 'm' ? m : v));
      if (id === 'konaklama' && `${p.yil}-${String(p.ay).padStart(2, '0')}-31` > O.konaklamaBitis) K.kilitle('Konaklama vergisinde %1 oranı 31.12.2027\'de bitiyor; güncel oranı doğrula.'); if (!b.kilit.length && v) { if (hesap) K.fis(`${ad} tahakkuku (kayıtlı değilse)`, [['B', hesap[0], hesap[1], v], ['A', '360', 'Ödenecek Vergi ve Fonlar', v]], aySon(p.yil, p.ay)); K.fis(`${ad} ödemesi`, [['B', '360', 'Ödenecek Vergi ve Fonlar', v], ['A', '102', 'Bankalar', v]], b.sure.son); b.sonuc = { ad: 'Ödenecek tutar', v }; } return K.bitir();
    };
  }
  const konaklama = oranli('konaklama', 'Konaklama Vergisi Beyannamesi', (p) => izleyen(p, O.gun.konaklama), 'Bu ayki geceleme ve birlikte satılan hizmet bedeli (KDV ve konaklama vergisi hariç)', O.konaklama, 100, 'konaklama', null, [['Matrah', 'Geceleme hizmeti bedeli', 'm'], ['Sonuç', 'Hesaplanan / ödenecek vergi', 'v']]);
  const turizm = oranli('turizm', 'Turizm Payı Beyannamesi', (p) => izleyen(p, 31), 'Dönemdeki net satış ve kira geliri (KDV hariç; kurumlar aylık, diğerleri 3 aylık)', (K) => { const t = K.iste('tesis', 'Tesis türü', { tur: 'sec', secenek: [['konaklama', 'Konaklama / bileşik tesis (binde 7,5)'], ['yeme', 'Belgeli yeme-içme, eğlence (binde 7,5)'], ['deniz', 'Deniz turizmi (binde 7,5)'], ['acente', 'Seyahat acentesi (on binde 7,5)']] }); const y = K.iste('tesvik', 'Termal, kış, sağlık, kırsal gibi %50 indirimli tesis mi?', { tur: 'sec', secenek: EH }); return hep(t, y) ? O.turizm[t] * (y === 'evet' ? 0.5 : 1) : null; }, 1000, 'turizm', ['760', 'Pazarlama Satış ve Dağıtım Giderleri – Turizm Payı'], [['Matrah', 'Net satış ve kira geliri (tesis tesis)', 'm'], ['Sonuç', 'Ödenecek turizm payı', 'v']]);
  const bsmv = oranli('bsmv', 'BSMV Beyannamesi', (p) => izleyen(p, O.gun.bsmv), 'Bu ay lehe alınan faiz, komisyon ve paralar', O.bsmv, 100, 'bsmv', null, [['Matrah', 'Lehe alınan paralar (oran oran; %1 ve %0 olanları ayır)', 'm'], ['Sonuç', 'Ödenecek BSMV', 'v']]);

  // Miktar × birim tutarlı beyannameler: tarife uygulamada TUTULMAZ, güncel tutarı kullanıcı girer
  function kalemli(id, ad, sureF, ornek, tur, hesap, yerAd) {
    return (veri, p, g) => {
      const K = kurucu(id, ad, p, g, sureF(p)); const H = erisim(veri, p); const b = K.b; const s = K.iste('kalem', `Kalemler: her satıra "ad; miktar; birim tutar" (${ornek})`, { tur: 'uzun', ipucu: 'Birim tutarı yürürlükteki tarifeden gir; uygulama tahmin etmez. Hiç yoksa "yok; 0; 0" yaz' }); const l = [];
      if (s) s.split(/\r?\n/).filter((x) => x.trim()).slice(0, 60).forEach((x, i) => { const [a, m, t] = x.split(';').map((y) => y.trim()); const mm = sayi(m); const bt = sayi(t); if (!a || !(mm >= 0) || !(bt >= 0)) K.kilitle(`${i + 1}. satır okunamadı: "ad; miktar; birim tutar" biçiminde yaz.`); else l.push({ a: a.slice(0, 60), m: mm, t: bt, v: r2(mm * bt) }); });
      l.forEach((x, i) => { K.satir(`q${i}`, `${x.a} — miktar`, x.m, { t: 'sayi', kaynak: 'giris' }); K.satir(`t${i}`, `${x.a} — birim tutar`, x.t, { t: 'katsayi', kaynak: 'giris' }); b.satirlar[b.satirlar.length - 1].v = x.t; b.satirlar[b.satirlar.length - 2].v = x.m; K.satir(`v${i}`, `${x.a} — tutar`, x.v, { f: `ROUND({q${i}}*{t${i}},2)` }); K.yer(yerAd, `${x.a}: ${x.m.toLocaleString('tr-TR')} × ${x.t.toLocaleString('tr-TR', { maximumFractionDigits: 6 })}`, x.v); }); const v = s === null ? null : r2(l.reduce((n, x) => n + x.v, 0)); K.satir('ode', 'Ödenecek tutar', v, { f: l.length ? l.map((_, i) => `{v${i}}`).join('+') : '', kalin: true }); K.karsi(`${ad} ↔ 360`, v, t360(H, tur), 'Fark: tahakkuk kaydı eksik');
      if (id === 'gekap' && p.ay % 3) K.uyar('GEKAP 3 aylık dönemle verilir: miktarları çeyreğin tamamı için gir.'); if (!b.kilit.length && v) { if (hesap) K.fis(`${ad} tahakkuku (kayıtlı değilse)`, [['B', hesap[0], hesap[1], v], ['A', '360', 'Ödenecek Vergi ve Fonlar', v]], aySon(p.yil, p.ay)); K.fis(`${ad} ödemesi`, [['B', '360', 'Ödenecek Vergi ve Fonlar', v], ['A', '102', 'Bankalar', v]], b.sure.son); b.sonuc = { ad: 'Ödenecek tutar', v }; } return K.bitir();
    };
  }
  const gekap = kalemli('gekap', 'GEKAP Beyannamesi', (p) => izleyen(p, 31, Math.ceil(p.ay / 3) * 3), 'örn. Plastik ambalaj kg; 1.250; tarifedeki TL', 'gekap', ['760', 'Pazarlama Satış ve Dağıtım Giderleri – GEKAP'], 'Bildirim');
  const otv = kalemli('otv', 'ÖTV Beyannamesi', (p) => izleyen(p, 15), 'örn. (II) sayılı liste araç; matrah; 0,80 ya da litre; maktu TL', 'otv', null, 'Matrah');

  const MOTOR = { kdv1, kdv2, muhsgk, gecici, yillik, damga, konaklama, turizm, gekap, otv, bsmv };
  const SEKTOR_EK = { ticaret: ['gekap'], uretim: ['gekap', 'damga'], insaat: ['damga'], yazilim: [], gida: ['gekap', 'turizm'], turizm: ['konaklama', 'turizm', 'gekap'], saglik: ['damga'], enerji: ['otv', 'damga'], lojistik: ['damga'], tarim: ['gekap'], disticaret: ['gekap', 'otv'], finans: ['bsmv', 'damga'] };

  // Sektör: önce hesap yapısı, sonra hesap adları; net değilse '' (kullanıcı seçer)
  function sektorBul(veri) {
    const l = veri.tur === 'muavin' ? toplaHareket(veri.hareketler) : veri.hesaplar; const v = (...k) => l.some((x) => k.some((c) => x.kod.startsWith(c)) && (x.b || x.a || x.bak)); const t = (k) => l.filter((x) => x.kod.startsWith(k)).reduce((n, x) => n + x.a, 0);
    if (v('170', '350')) return 'insaat'; if (l.some((x) => x.kod.startsWith('360') && tur360(x) === 'konaklama')) return 'turizm'; const a = SEK.algila(l.map((x) => x.ad).join(' ')); if (a) return a; if (v('710', '720', '730', '151', '152', '620')) return 'uretim'; if (t('601') > t('600')) return 'disticaret'; if (v('153', '621')) return 'ticaret'; return v('622', '740') ? 'yazilim' : '';
  }
  function aktifler(veri, p) {
    const l = veri.tur === 'muavin' ? toplaHareket(veri.hareketler) : veri.hesaplar; const t = new Set(l.filter((x) => x.kod.startsWith('360')).map(tur360)); const s = new Set(['kdv1', 'kdv2', 'muhsgk']); if (p.ay % 3 === 0) s.add('gecici'); if (p.ay === 12) s.add('yillik'); (SEKTOR_EK[p.sektor] || []).forEach((x) => s.add(x)); ['konaklama', 'turizm', 'gekap', 'otv', 'bsmv', 'damga'].forEach((x) => { if (t.has(x)) s.add(x); }); if (s.has('gekap') && p.ay % 3 && !t.has('gekap')) s.delete('gekap'); return Object.keys(MOTOR).filter((x) => s.has(x));
  }

  function hazirla(veri, ham, giris = {}, ek = []) {
    const p = { sektor: ham.sektor || sektorBul(veri), tur: ham.tur === 'sahis' ? 'sahis' : 'kurum', yil: Number(ham.yil) || O.yil, ay: Math.min(12, Math.max(1, Number(ham.ay) || 12)), kapsam: ham.kapsam === 'donem' ? 'donem' : 'kumulatif' }; p.finans = p.sektor === 'finans' && p.tur === 'kurum' && ham.finans !== false;
    if (veri.tur === 'muavin' && !veri.hareketler.some((x) => x.t.slice(0, 4) === String(p.yil))) throw new Error(`Muavinde ${p.yil} yılına ait hareket yok; yılı kontrol et.`); const s = saglik(veri, p); const dengeli = !s.some((x) => x.ad === 'Borç ≠ Alacak');
    const beyan = [...new Set([...aktifler(veri, p), ...ek.filter((x) => MOTOR[x])])].map((k) => { const b = MOTOR[k](veri, p, giris); if (!dengeli && !b.gerekmez) { b.kilit.unshift('Mizan dengesiz: Borç ≠ Alacak düzelmeden beyanname kesinleşmez.'); b.kilitli = true; b.fisler = []; b.sonuc = null; } return b; });
    const k1 = beyan.find((b) => b.id === 'kdv1'); const capraz = beyan.flatMap((b) => b.capraz); const H = erisim(veri, p); const kd = t360(H, 'kdv1'); if (k1 && kd > KURUS) capraz.push({ beyanname: k1.ad, ad: 'Ödenmemiş önceki KDV (360)', beyan: 0, mizan: kd, fark: r2(-kd), durum: 'uyari', aciklama: 'Mahsup öncesi mizanda 360 KDV bakiyesi: önceki ayın ödenmemiş KDV\'si olabilir' });
    return { p, veri, saglik: s, beyan, capraz, fisler: beyan.flatMap((b) => b.fisler.map((f) => ({ ...f, beyanname: b.ad }))), gelecekYil: p.yil > O.yil, liste: H.liste };
  }

  /* ============================ 5) Formüllü çalışma kâğıdı ============================ */
  function excelBelge(s, xy) {
    const T = (ad, tur = 'tl') => ({ ad, tur }); const n = s.liste.length + 1; const kisa = { kdv1: 'KDV-1', kdv2: 'KDV-2', muhsgk: 'MUHSGK', gecici: 'Geçici Vergi', kurumlar: 'Kurumlar', gelir: 'Gelir Vergisi', damga: 'Damga', konaklama: 'Konaklama', turizm: 'Turizm Payı', gekap: 'GEKAP', otv: 'ÖTV', bsmv: 'BSMV' };
    const miz = (k, y) => { const c = (h) => `SUMIFS(Mizan!$${h}$2:$${h}$${n},Mizan!$A$2:$A$${n},"${k}*")`; return y === 'B' ? `(${c('E')}-${c('F')})` : `(${c('F')}-${c('E')})`; };
    const sayfa = (b) => { const yer = new Map(b.satirlar.map((x, i) => [x.k, i + 2])); return { ad: kisa[b.id], sutunlar: [T('Satır', 'metin'), T('Tutar'), T('Kaynak', 'metin')], satirlar: b.satirlar.map((x) => { let f = b.kilitli && x.v === null ? '' : x.f; if (f) f = f.replace(/\{(\w+)\}/g, (_, k) => (yer.has(k) ? `B${yer.get(k)}` : '0')).replace(/\[(\d+):([AB])\]/g, (_, k, y) => miz(k, y)); return [x.ad, x.v === null ? { v: 'EKSİK BİLGİ', t: 'metin' } : { v: x.v, t: x.t, ...(f ? { f } : {}) }, { mizan: 'Mizan/muavin', giris: 'Kullanıcı girişi', sabit: 'Mevzuat', hesap: 'Formül' }[x.kaynak]]; }) }; };
    const bey = s.beyan.filter((b) => !b.gerekmez); const say = [{ ad: 'Özet', sutunlar: [T('Beyanname', 'metin'), T('Son gün', 'tarih'), T('Durum', 'metin'), T('Sonuç', 'metin'), T('Tutar')], satirlar: bey.map((b) => [b.ad, b.sure.son, b.kilitli ? `KİLİTLİ: ${b.kilit.length} eksik/hata` : 'Taslak hazır', b.sonuc ? b.sonuc.ad : '', b.sonuc ? b.sonuc.v : null]) }, ...bey.map(sayfa)];
    if (s.fisler.length) { const l = s.fisler.flatMap((f, i) => f.satirlar.map((x) => ({ ...x, fis: `${i + 1} ${f.ad}`, not: [f.tarih, x.not].filter(Boolean).join(' · ') }))); say.push({ ...xy.yevmiyeSayfalari(l, 'Fişler')[0], ad: 'Fişler' }); }
    if (s.capraz.length) say.push({ ad: 'Çapraz Kontrol', sutunlar: [T('Beyanname', 'metin'), T('Kontrol', 'metin'), T('Beyanname tutarı'), T('Mizan tutarı'), T('Fark'), T('Durum', 'metin'), T('Açıklama', 'metin')], satirlar: s.capraz.map((c, i) => [c.beyanname, c.ad, c.beyan, c.mizan, c.fark === null ? null : { v: c.fark, f: `ROUND(C${i + 2}-D${i + 2},2)` }, { tamam: 'Uyumlu', hata: 'FARK VAR', eksik: 'Eksik bilgi', uyari: 'Kontrol et' }[c.durum], c.aciklama]) });
    const reh = bey.flatMap((b) => b.rehber.map((r) => [b.ad, r.kulakcik, r.satir, r.v === null ? { v: 'EKSİK', t: 'metin' } : typeof r.v === 'string' ? { v: r.v, t: 'metin' } : { v: r.v, t: 'tl' }])); say.push({ ad: 'BDP Rehberi', sutunlar: [T('Beyanname', 'metin'), T('Kulakçık / tablo', 'metin'), T('Satır', 'metin'), T('Yazılacak değer')], satirlar: reh });
    say.push({ ad: 'Mizan', sutunlar: [T('Hesap Kodu', 'metin'), T('Hesap Adı', 'metin'), T('Borç'), T('Alacak'), T('Borç Bakiye'), T('Alacak Bakiye')], satirlar: s.liste.map((x) => [x.kod, x.ad, x.b, x.a, Math.max(0, x.bak), Math.max(0, -x.bak)]), toplam: [2, 3, 4, 5] });
    return { ad: `Beyanname ${s.p.yil}-${String(s.p.ay).padStart(2, '0')}`, sayfalar: say.slice(0, 16) };
  }

  return { ORAN: O, metinOku, sutunBul, oku, erisim, saglik, adat, tur360, sektorBul, aktifler, hazirla, excelBelge, tarifeDiger, fis, MOTOR, SEKTOR_EK };
}));
