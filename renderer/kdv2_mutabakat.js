/* ============================================================
 * Copilot PRO — KDV-2 ödeme mutabakatı: belge ↔ 360 ↔ 192 ↔ 191 ↔ banka
 * TAMAMEN YEREL: ağ, yapay zekâ, DOM ve depolama yok.
 * Kural (KDVK md. 9, 29/1; KDVGUT III/C-1.1): sorumlu sıfatıyla beyan edilen KDV ancak ödenince indirilir.
 *   süresinde beyan edilip süresinde (izleyen ayın 25'i, tatilse ilk iş günü) ödenen → belgenin ayı · geç beyan edilen ya da geç ödenen → ödemenin yapıldığı ay
 *   kısmi ödeme → ödenen kısım kadar · indirim hakkı, belgenin yılını izleyen yılın sonunda biter (KDVK md. 29/3): sonrası için fiş önerilmez
 * Ödeme sayılan: 360 borcunun karşısında kasa/banka/kredi varsa ya da kullanıcı mahsubu "; mahsup" yazarak doğruladıysa. 360 → 368 virmanı ödeme değildir. Bugünden ileri tarih hiçbir kaynakta sayılmaz.
 * Dört risk: (a) ödenmeden 191'e alınan · (b) iki kez indirilen · (c) 360–192–banka farkı · (d) yanlış dönemde indirilen
 * Ödemesi görünmeyen tutar "ödenmedi" sayılmaz: kaynağın bittiği tarih söylenir ve ödeme kaydı istenir.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = dugum ? factory(require('./finans.js'), require('./hesap.js'), require('./beyanname_motoru.js')) : factory(root.FINANS, root.HESAP, root.BEYANNAME);
  if (dugum) module.exports = api; else root.KDV2MUT = api;
}(typeof self !== 'undefined' ? self : this, function (F, HES, M) {
  'use strict';
  const { iso, tarih, sayi } = F; const r2 = (n) => F.r2(n) + 0; const TOL = 0.05; const OLUR = (a, b) => Math.abs(r2(a - b)) <= TOL + 1e-9;
  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s === null || s === undefined ? '' : s).toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]);
  const TL = (n) => `${r2(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`; const gun = (t) => t.split('-').reverse().join('.');
  const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']; const AYF = AYLAR.map(fold);
  const ayOf = (t) => t.slice(0, 7); const ayAd = (a) => `${AYLAR[Number(a.slice(5)) - 1]} ${a.slice(0, 4)}`; const parca = (a) => a.split('-').map(Number);
  const aySonu = (a) => { const [y, m] = parca(a); return iso(new Date(Date.UTC(y, m, 0))); }; const ayArti = (a, n) => { const [y, m] = parca(a); return iso(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7); };
  const sonHak = (a) => `${Number(a.slice(0, 4)) + 1}-12`; // indirim hakkının son ayı (KDVK md. 29/3)
  // 2 No.lu beyannamenin son günü: izleyen ayın 25'i; hafta sonu ya da resmî tatilse ilk iş günü (VUK md. 18)
  const sonGun = (a) => { const [y, m] = parca(a); return iso(HES.nextBusinessDay(new Date(Date.UTC(y, m, 25)))); };

  /* ============================ 1) Ödeme kayıtları: "dönem; ödeme tarihi; tutar" (isteğe bağlı: "; beyan gg.aa.yyyy", "; mahsup") ============================ */
  const donemOku = (x) => { let m = /^(\d{1,2})[./-](\d{4})$/.exec(x); let y; let a; if (m) [, a, y] = m; else { m = /^(\d{4})[./-](\d{1,2})$/.exec(x); if (m) [, y, a] = m; } const n = Number(a); return m && n >= 1 && n <= 12 && Number(y) >= 2000 && Number(y) < 2100 ? `${y}-${String(n).padStart(2, '0')}` : ''; };
  function odemeOku(metin) {
    const liste = []; const hatalar = []; const l = String(metin || '').slice(0, 20000).split(/\r?\n/); if (l.length > 200) hatalar.push('En çok 200 ödeme satırı okunur.');
    l.slice(0, 200).forEach((s, i) => {
      let beyan = ''; const t = s.trim().slice(0, 300).replace(/beyan(?:name)?(?: tarihi)?[ ]{0,3}[:=]?[ ]{0,3}(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2})/i, (h, g) => { const d = tarih(g); if (!d) return h; beyan = iso(d); return ' '; }).replace(/([A-Za-zÇĞİÖŞÜçğıöşü]{3,8})\s+(\d{4})\b/g, (h, ad, y) => { const k = AYF.indexOf(fold(ad)); return k < 0 ? h : `${k + 1}.${y}`; }); if (!t) return;
      let p = t.split(/[;\t|]/); if (p.length < 2) p = t.split(/\s+/); const o = { donem: '', t: '', tutar: null, mahsup: false, satir: i + 1, ...(beyan ? { beyan } : {}) }; let kotu = '';
      p.map((x) => x.trim()).filter(Boolean).forEach((x) => { const n = fold(x); if (/mahsup/.test(n)) { o.mahsup = true; return; } if (/^(?:tl|try|kdv-?2|odeme|banka|eft|havale|₺)$/.test(n)) return; const d = o.donem ? '' : donemOku(x); if (d) { o.donem = d; return; } const g = !o.t && /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/.test(x) ? tarih(x) : null; if (g) { o.t = iso(g); return; } const v = sayi(x.replace(/\s*(?:TL|TRY|₺)$/i, '')); if (o.tutar === null && Number.isFinite(v)) o.tutar = r2(v); else kotu = x; });
      if (!o.t || !(o.tutar > 0) || kotu) { hatalar.push(`${i + 1}. satır okunamadı${kotu ? ` ("${kotu.slice(0, 20)}")` : ''}: "dönem; ödeme tarihi; tutar" yaz (örnek 10.2026; 25.11.2026; 9.000,00).`); return; }
      if (o.donem && ayOf(o.t) <= o.donem) { hatalar.push(`${i + 1}. satır: ${ayAd(o.donem)} dönemi ${gun(o.t)} tarihinde ödenmiş olamaz; 2 No.lu beyanname izleyen ay verilir.`); return; } if (o.donem && beyan && ayOf(beyan) <= o.donem) { hatalar.push(`${i + 1}. satır: ${ayAd(o.donem)} dönemi ${gun(beyan)} tarihinde beyan edilmiş olamaz.`); return; } liste.push(o);
    }); return { liste, hatalar };
  }

  /* ============================ 2) Defter: fiş fiş 360, 192, 191 ve banka ============================ */
  const PARA = /^(?:10[0238]|300|303|309)/; // kasa, banka, çek, POS, kredi, kredi kartı
  function defterOku(veri) {
    const D = { mu: veri.tur === 'muavin', ad: veri.ad, tah: [], odeme: [], ind: [], bek: [], teyit: [], acilis: null, son: '', uyari: [] };
    const tecil = (x) => /tecil|ihrac|terkin/.test(fold(x.ad)); const adli = (x) => /^36[08]/.test(x.kod) && M.tur360(x) === 'kdv2'; const d19 = (x) => /^19[28]/.test(x.kod) && !tecil(x);
    if (!D.mu) {
      const l = veri.hesaplar; const k = l.filter(adli); const w = l.filter((x) => d19(x) && (x.kod.startsWith('192') || M.bekleyenKdv2(x.ad))); const t = (y, f) => r2(y.reduce((n, x) => n + f(x), 0)); D.var = k.length > 0 || w.some((x) => M.bekleyenKdv2(x.ad));
      D.miz = { a360: t(k, (x) => x.a), b360: t(k, (x) => x.b), acik: t(k, (x) => -x.bak), w192: t(w, (x) => x.bak), v368: t(l.filter((x) => x.kod.startsWith('368') && !adli(x)), (x) => x.a) }; if (w.some((x) => x.bak && !M.bekleyenKdv2(x.ad))) D.uyari.push('192 hesabının adı türünü göstermiyor; bakiyesi ödeme bekleyen 2 No.lu KDV sayıldı. İhraç kayıtlı satışın tecil KDV\'si ise alt hesap adına "tecil" yaz.'); return D;
    }
    const f = new Map(); veri.hareketler.forEach((x) => { const k = x.acilis ? `${x.t}|\u0000acilis` : `${x.t}|${x.fis}`; if (!f.has(k)) f.set(k, []); f.get(k).push(x); if (x.t > D.son) D.son = x.t; }); if (veri.hareketler.some((x) => !x.fis && !x.acilis)) D.uyari.push('Muavinde fiş numarası olmayan satır var; aynı günün satırları tek fiş sayıldı.');
    /* 360'ın alt hesap adı türünü göstermiyorsa satır satır bakılır: aynı fişte 192'ye ya da 191'e aynı tutarda borç yazılmış 360 alacağı sorumlu sıfatıyla KDV'dir;
     * 360 borcu ancak böyle bir tutara ya da ayın toplamına eşitse onun ödemesi sayılır (aynı hesaptaki stopaj ve damga karışmasın) */
    const s2 = new Set(veri.hareketler.filter(adli)); D.adsiz = !s2.size;
    if (D.adsiz) {
      const bel = (x) => x.kod.startsWith('360') && M.tur360(x) === 'diger'; const tut = new Set(); const ayT = new Map(); const kr = (v) => Math.round(v * 100);
      f.forEach((l) => { const brc = new Set(l.filter((y) => y.b > 0 && (d19(y) || y.kod.startsWith('191'))).map((y) => kr(y.b))); if (!brc.size) return; const esit = (v) => { for (let i = -5; i <= 5; i++) if (brc.has(kr(v) + i)) return true; return false; }; l.filter((x) => bel(x) && x.a > 0 && esit(x.a)).forEach((x) => { s2.add(x); tut.add(kr(x.a)); ayT.set(ayOf(x.t), r2((ayT.get(ayOf(x.t)) || 0) + x.a)); }); }); ayT.forEach((v) => tut.add(kr(v)));
      if (s2.size) { veri.hareketler.filter((x) => bel(x) && x.b > 0 && tut.has(kr(x.b))).forEach((x) => s2.add(x)); D.uyari.push(`360 alt hesabının adı 2 No.lu KDV'yi göstermiyor: ${[...new Set([...s2].map((x) => x.kod))].slice(0, 3).join(', ')} hesabındaki kayıtlar fişlerdeki eşit tutardan bulundu. Alt hesap adına "sorumlu sıfatıyla KDV" yazarsan sonuç kesinleşir.`); }
    }
    const k2 = (x) => s2.has(x); const top = (l, q, z) => r2(l.filter(q).reduce((t, x) => t + x[z], 0)); const k1 = (x) => x.kod.startsWith('191'); D.var = s2.size > 0;
    // İhraç kayıtlı satışın tecil KDV'si de 192'dedir (120 B, 192 B / 600 A, 391 A). Alt hesabın adı söylemiyorsa fişten anlaşılır
    const ihrac = (l) => l.some((x) => x.kod.startsWith('391') && x.a > 0) && l.some((x) => /^60/.test(x.kod) && x.a > 0); const tKod = new Set(); const bKod = new Set(); f.forEach((l) => { const i = ihrac(l); const s = l.some((x) => k2(x) && x.a > 0); l.filter((x) => d19(x) && x.b > 0).forEach((x) => { if (i) tKod.add(x.kod); if (s) bKod.add(x.kod); }); });
    if ([...tKod].some((k) => bKod.has(k))) D.uyari.push(`192 hesabında hem ihraç kayıtlı satışın tecil KDV'si hem 2 No.lu KDV var (${[...tKod].filter((k) => bKod.has(k)).slice(0, 3).join(', ')}): ayrı alt hesaplarda izle, sonuç yanıltabilir.`); const bekler = (x) => d19(x) && (!tKod.has(x.kod) || bKod.has(x.kod));
    const gecmis = (x) => x.kod.startsWith('368') && !k2(x); const ode368 = []; // 368'e virman edilen borcun sonradan ödenmesi
    f.forEach((l) => {
      const { t, fis } = l[0]; const y = { t, fis }; const e = r2(top(l, k2, 'a') - top(l, k2, 'b')); const w = ihrac(l) ? 0 : r2(top(l, bekler, 'b') - top(l, bekler, 'a')); const i = r2(top(l, k1, 'b') - top(l, k1, 'a'));
      if (l[0].acilis || (t.endsWith('-01-01') && l.some((x) => /^5/.test(x.kod)))) { if (!D.acilis) D.acilis = { t, a: 0, w: 0 }; D.acilis.a = r2(D.acilis.a + e); D.acilis.w = r2(D.acilis.w + w); return; } // açılış fişi ya da devir satırı
      const kasa = top(l, (x) => PARA.test(x.kod), 'a'); const mahsup = l.some((x) => x.kod.startsWith('391') && x.b > 0);
      if (kasa > TOL) l.filter((x) => gecmis(x) && x.b > 0).forEach((x) => ode368.push({ ...y, kod: x.kod, tutar: x.b }));
      if (e > TOL) { D.tah.push({ ...y, tutar: e }); const dog = r2(Math.min(e - Math.max(0, w), i)); if (dog > TOL) D.ind.push({ ...y, tutar: dog, yol: 'dogrudan' }); } else if (e < -TOL) { // 360 borç: ödeme, mahsup ya da iptal
        const v = l.filter((x) => gecmis(x) && x.a > 0); const v368 = r2(v.reduce((n, x) => n + x.a, 0)); const nakit = kasa > TOL ? r2(Math.max(0, Math.min(-e, kasa, -e - v368))) : 0; const kal = r2(-e - nakit); // karşısında para hareketi olmayan 360 borcu ödeme değildir
        const teyit = () => D.teyit.push({ ...y, tutar: kal, tur: v.length ? 'virman' : l.some((x) => /^(?:136|19[0135]|295)/.test(x.kod) && x.a > 0) ? 'mahsup' : 'diger', kod: [...new Set(l.filter((x) => !k2(x) && x.a > 0 && !PARA.test(x.kod)).map((x) => x.kod))].slice(0, 3), v: v.map((x) => ({ kod: x.kod, tutar: x.a })) });
        if (kasa > TOL) { if (nakit > TOL) D.odeme.push({ ...y, tutar: kal > TOL ? nakit : -e, mahsup: false }); if (kal > TOL) teyit(); } else if (w < -TOL && i <= TOL && !mahsup) { D.tah.push({ ...y, tutar: e }); D.bek.push({ ...y, tutar: w, iptal: true }); return; } else if (i < -TOL && !mahsup) { D.tah.push({ ...y, tutar: e }); D.ind.push({ ...y, tutar: Math.max(i, e), yol: 'iptal' }); return; } else teyit();
      }
      if (w > TOL) { D.bek.push({ ...y, tutar: w }); if (e <= TOL && i < -TOL && !mahsup) D.ind.push({ ...y, tutar: -Math.min(w, -i), yol: 'duzeltme' }); } else if (w < -TOL) { D.bek.push({ ...y, tutar: w }); if (i > TOL || mahsup) D.ind.push({ ...y, tutar: mahsup ? -w : Math.min(-w, i), yol: mahsup ? 'mahsup' : 'aktarim' }); }
      else if (i > TOL && kasa > TOL && Math.abs(e) <= TOL && l.every((x) => k1(x) || PARA.test(x.kod))) { const a = l.filter((x) => k1(x) && x.b > 0); if (!a.some((x) => /ithal|gumruk/.test(fold(x.ad)))) D.ind.push({ ...y, tutar: i, yol: 'odemeden', adli: a.some((x) => M.bekleyenKdv2(x.ad)) }); } // ödeme 360 yerine 191'e yazılmış olabilir
    });
    // Virman edilen tutarın aynısı 368'den kasa/banka karşılığı ödendiyse 2 No.lu KDV o gün ödenmiştir
    D.teyit.filter((x) => x.tur === 'virman' && x.v.length === 1).forEach((x) => { const i = ode368.findIndex((o) => o.kod === x.v[0].kod && o.t >= x.t && OLUR(o.tutar, x.v[0].tutar)); if (i < 0) return; const [o] = ode368.splice(i, 1); x.odendi = true; D.odeme.push({ t: o.t, fis: o.fis, tutar: x.tutar, mahsup: false }); }); return D;
  }

  /* ============================ 3) Dönem dönem mutabakat ============================ */
  // girdi: { belgeler:[{ no, tarih, taraf, tur, tutar, odeme }], veri: BEYANNAME.oku() ya da null, odemeler: odemeOku().liste, p: { yil, ay }, bugun }
  function mutabakat({ belgeler = [], veri = null, odemeler = [], p = null, bugun = '', eksikler = [] } = {}) {
    const bg = bugun || iso(new Date(Date.now() + 3 * 3600000)); const D = veri ? defterOku(veri) : null; const mu = !!(D && D.mu); const S = { donemler: [], bulgular: [], fisler: [], uyarilar: D ? [...D.uyari] : [], eksik: [...eksikler], beyanYok: [], kaynak: { belge: belgeler.length, defter: D ? (mu ? 'muavin' : 'mizan') : '', ad: D ? D.ad : '', odeme: odemeler.length } };
    const P = new Map(); const al = (a) => { if (!P.has(a)) P.set(a, { ay: a, son: sonGun(a), belge: 0, belgeler: [], tah: 0, w192: 0, banka: [], defter: [], ind: [], kayit: [], t: { banka: 0, defter: 0, ind: 0 }, kr: { banka: new Set(), defter: new Set(), ind: new Set() } }); if (P.size > 240) throw new Error('Muavinde 20 yıldan uzun bir dönem var; tarih sütununu kontrol et.'); return P.get(a); };
    // Toplamlar ve tutar aramaları birikimli tutulur: on binlerce ödeme satırında da süre doğrusal kalır
    const kr = (v) => Math.round(v * 100); const koy = (x, k, o) => { x[k].push(o); x.t[k] = r2(x.t[k] + o.tutar); x.kr[k].add(kr(o.tutar)); x.kr[k].add(`${ayOf(o.t)}|${kr(o.tutar)}`); }; const varMi = (x, k, v, a = '') => { for (let i = -5; i <= 5; i++) if (x.kr[k].has(a ? `${a}|${kr(v) + i}` : kr(v) + i)) return true; return false; };
    const bulgu = (risk, durum, a, tutar, mesaj, oneri = '', ek = {}) => S.bulgular.push({ risk, durum, ay: a, tutar: r2(tutar), mesaj, oneri, ...ek }); const uyar = (m) => { if (!S.uyarilar.includes(m)) S.uyarilar.push(m); }; const eksik = (m) => { if (!S.eksik.includes(m)) S.eksik.push(m); }; // eksik: kontrolün bitmesini engelleyen neden
    const ileri = (o) => { if (o.t <= bg) return false; uyar(`${gun(o.t)} tarihli ödeme ileri bir gün: ödeme yapılmadan indirim yazılmaz, sayılmadı.`); return true; }; // elle, belge ya da muavin: bütün kaynaklar için aynı kapı
    belgeler.forEach((b) => { if (!b.tarih) { uyar(`${b.no || 'Adsız belge'}: tarihi okunamadığı için mutabakata alınmadı.`); eksik('Tarihi okunamayan belge var.'); return; } const x = al(ayOf(b.tarih)); x.belge = r2(x.belge + b.tutar); x.belgeler.push(b); });
    // Belge kartına yazılan ödeme tarihi, ayrı ödeme kaydı yoksa ödeme sayılır
    const yazili = new Set(odemeler.map((o) => o.donem)); const elle = [...odemeler.map((o) => ({ ...o })), ...(yazili.has('') ? [] : belgeler.filter((b) => b.tarih && b.odeme && !yazili.has(ayOf(b.tarih))).map((b) => ({ donem: ayOf(b.tarih), t: b.odeme, tutar: b.tutar, mahsup: false })))].filter((o) => !ileri(o));
    if (mu) {
      if (D.acilis && D.acilis.a > TOL) { const a = ayArti(ayOf(D.acilis.t), -1); const x = al(a); x.acilis = true; x.tah = D.acilis.a; x.w192 = Math.max(0, D.acilis.w); const i = r2(D.acilis.a - x.w192); if (i > TOL) koy(x, 'ind', { t: aySonu(a), fis: 'açılış', tutar: i, yol: 'acilis' }); }
      D.tah.forEach((x) => { const y = al(ayOf(x.t)); y.tah = r2(y.tah + x.tutar); y.kayit.push(x); }); D.bek.filter((x) => x.tutar > 0 || x.iptal).forEach((x) => { const y = P.get(ayOf(x.t)); if (y) y.w192 = r2(y.w192 + x.tutar); });
    }
    const sirali = () => [...P.values()].sort((a, b) => (a.ay < b.ay ? -1 : 1));
    /* Belge ile 360 kaydı tutar tutar eşlenir. Kendi ayında karşılığı olmayan belge komşu ayda aynı tutarla duruyorsa vergi yanlış dönemde beyan edilmiştir:
     * hesap belgenin gerçek dönemine göre yapılır */
    if (mu) {
      sirali().forEach((x) => { const kul = new Set(); x.kayip = OLUR(x.belge, x.tah) ? [] : x.belgeler.filter((b) => { const k = x.kayit.find((y) => !kul.has(y) && OLUR(y.tutar, b.tutar)); if (k) kul.add(k); return !k; }); x.sahipsiz = OLUR(x.belge, x.tah) ? [] : x.kayit.filter((y) => !kul.has(y) && y.tutar > 0); });
      sirali().forEach((x) => { x.kayip = x.kayip.filter((b) => {
        const y = [1, -1, 2, -2].map((n) => P.get(ayArti(x.ay, n))).find((z) => z && !z.acilis && z.sahipsiz.some((k) => OLUR(k.tutar, b.tutar))); if (!y) return true; const k = y.sahipsiz.find((z) => OLUR(z.tutar, b.tutar)); y.sahipsiz = y.sahipsiz.filter((z) => z !== k); y.kayit = y.kayit.filter((z) => z !== k); x.kayit.push(k); y.tah = r2(y.tah - k.tutar); x.tah = r2(x.tah + k.tutar);
        const w = D.bek.find((z) => z.t === k.t && z.fis === k.fis && z.tutar > 0); if (w) { const v = Math.min(w.tutar, k.tutar); y.w192 = r2(y.w192 - v); x.w192 = r2(x.w192 + v); } D.ind.filter((z) => z.yol === 'dogrudan' && z.t === k.t && z.fis === k.fis).forEach((z) => { z.donem = x.ay; });
        bulgu('d', 'hata', x.ay, b.tutar, `${b.no || 'Belge'} ${gun(b.tarih)} tarihli, 360 kaydı ${ayAd(ayOf(k.t))} ayında: ${TL(b.tutar)} yanlış dönemin 2 No.lu beyannamesinde.`, `${ayAd(x.ay)} için 2 No.lu beyannameyi düzelt; vergi belgenin ait olduğu ayda doğar.`); return false;
      }); });
    }
    sirali().forEach((x) => { x.borc = x.tah > TOL ? x.tah : x.belge; });

    /* Ödemeler dönemlere dağıtılır: yazılan dönem → birebir tutar (aynı gün parça parça ödendiyse günün toplamı) → olağan dönem (önceki ay) → en eski açık dönem */
    const dagit = (l, k) => l.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0)).forEach((o, i) => {
      let r = o.tutar; const acik = (x) => r2(x.borc - x.t[k]); if (!o.donem && (!i || l[i - 1].t !== o.t)) { const g = l.filter((y) => y.t === o.t && !y.donem); const top = r2(g.reduce((t, y) => t + y.tutar, 0)); const x = g.length > 1 && sirali().find((y) => y.ay < ayOf(o.t) && acik(y) > TOL && OLUR(acik(y), top)); if (x) g.forEach((y) => { y.donem = x.ay; }); } const yaz = (x, v) => { koy(x, k, { t: o.t, fis: o.fis || '', tutar: r2(v), mahsup: !!o.mahsup, ...(o.beyan ? { beyan: o.beyan } : {}) }); r = r2(r - v); };
      if (o.donem) { const x = P.get(o.donem); if (x) { const v = Math.min(r, acik(x)); if (v > 0) yaz(x, v); } else if (D && !mu) return; else { bulgu('c', 'uyari', o.donem, o.tutar, `${ayAd(o.donem)} dönemi için ${TL(o.tutar)} ödeme yazılmış, ama bu döneme ait belge ya da 360 kaydı yok.`, 'Dönemi ve belge listesini kontrol et.'); return; } }
      else { const aday = sirali().filter((x) => x.ay < ayOf(o.t) && acik(x) > TOL); const tam = aday.find((x) => acik(x) === r) || aday.find((x) => OLUR(acik(x), r)); const olagan = P.get(ayArti(ayOf(o.t), -1)); if (tam) yaz(tam, Math.min(r, acik(tam))); else if (olagan && acik(olagan) >= r) yaz(olagan, r); else aday.forEach((x) => { if (r > TOL) yaz(x, Math.min(r, acik(x))); }); }
      if (r > TOL) bulgu('c', 'uyari', o.donem || ayOf(o.t), r, `${gun(o.t)} tarihli ${TL(o.tutar)} ödemenin ${TL(r)} tutarı açık 2 No.lu KDV'yi aşıyor.`, 'Gecikme zammı ya da faizi ise indirilmez (KKEG); başka vergiyse 360\'ın ilgili alt hesabına al.');
    });
    dagit(elle, 'banka'); if (mu) {
      // Kasa/banka karşılığı olmayan 360 borcu, ancak kullanıcı aynı tutarı "; mahsup" ile yazdıysa ödeme olur
      const kul = new Set(); const dogrulanan = []; D.teyit.filter((y) => !y.odendi).forEach((y) => {
        const o = elle.find((z) => z.mahsup && !kul.has(z) && OLUR(z.tutar, y.tutar)); if (o) { kul.add(o); dogrulanan.push({ t: o.t, fis: y.fis, tutar: y.tutar, mahsup: true, ...(o.donem ? { donem: o.donem } : {}) }); return; }
        const kr_ = y.kod.join(', ') || 'karşı hesap yok'; bulgu('c', 'uyari', ayOf(y.t), y.tutar, y.tur === 'virman' ? `${gun(y.t)} tarihinde ${TL(y.tutar)} 2 No.lu KDV ${kr_} hesabına virman edilmiş: ödeme değildir, 191 indirimi açılmadı.` : `${gun(y.t)} tarihli ${TL(y.tutar)} 360 borcunun karşısında kasa ya da banka yok (${kr_}): ödeme sayılmadı, 191 indirimi açılmadı.`, y.tur === 'virman' ? '368\'den ödenince ödeme kaydını "dönem; ödeme tarihi; tutar" olarak yaz; indirim ödemenin yapıldığı ayda yapılır.' : 'Vergi dairesine verilmiş mahsup talebi varsa ödeme kaydına "dönem; tarih; tutar; mahsup" yaz. Belgesi yoksa kaydı düzelt.');
      });
      dagit([...D.odeme.filter((o) => !ileri(o)).map((o) => ({ ...o })), ...dogrulanan], 'defter');
    }

    /* 191'e alınanlar: doğrudan kayıt kendi ayına, 192'den aktarım birebir tutara ya da en eski açık döneme */
    if (mu) {
      const iTop = (x) => x.t.ind; const ode = (x) => (x.banka.length ? 'banka' : 'defter');
      D.ind.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : (a.yol === 'dogrudan' ? 0 : 1) - (b.yol === 'dogrudan' ? 0 : 1))).forEach((i) => {
        const a = ayOf(i.t); const oncesi = sirali().filter((x) => x.ay <= a && x.borc > TOL); let r = i.tutar; const yaz = (x, v) => { koy(x, 'ind', { ...i, tutar: r2(v) }); r = r2(r - v); };
        if (i.yol === 'dogrudan' && P.has(i.donem || a)) { yaz(P.get(i.donem || a), r); return; }
        if (r < 0) { const x = [...oncesi].reverse().find((y) => varMi(y, 'ind', -r)) || [...oncesi].reverse().find((y) => iTop(y) > TOL); if (x) yaz(x, r); return; }
        const acik = (x) => r2(x.borc - iTop(x)); const aday = oncesi.filter((x) => acik(x) > TOL);
        if (i.yol === 'odemeden' && ileri(i)) return; if (i.yol === 'odemeden') { const x = oncesi.find((y) => OLUR(y.borc, r) && y.ay < a) || (i.adli ? aday[0] || oncesi.at(-1) : null); if (!x) return; if (!x.banka.length && r2(x.borc - x.t.defter) >= r - TOL) koy(x, 'defter', { t: i.t, fis: i.fis, tutar: r, mahsup: false, yol191: true }); yaz(x, r); return; }
        const tam = aday.find((x) => varMi(x, ode(x), r, a)) || aday.find((x) => acik(x) === r) || aday.find((x) => OLUR(acik(x), r)); if (tam) { yaz(tam, r); return; }
        const cift = oncesi.find((x) => acik(x) <= TOL && (OLUR(x.borc, r) || varMi(x, ode(x), r))) || (aday.length ? null : oncesi.at(-1)); if (cift) { yaz(cift, r); return; } aday.forEach((x) => { if (r > TOL) yaz(x, Math.min(r, acik(x))); }); if (r > TOL && oncesi.length) yaz(oncesi.at(-1), r);
        if (r > TOL) bulgu('b', 'hata', a, r, `${ayAd(a)}: 192'den 191'e ${TL(r)} aktarılmış, ama karşılığında 2 No.lu KDV tahakkuku yok.`, 'Fişi kontrol et; karşılıksız indirim 192 (B) / 191 (A) ile geri alınır.');
      });
    }

    const N191 = 'İndirilecek KDV – 2 No.lu KDV ödendi'; const N192 = 'Diğer KDV – ödeme bekleyen 2 No.lu KDV'; const aday = []; const fisEk = (ad, l, t) => { const x = M.fis(ad, l, t); if (x) S.fisler.push(x); };
    const aktar = (v, t, a, not) => fisEk(`KDV-2 indirimi: ${ayAd(a)} dönemi`, [['B', '191', N191, v, not], ['A', '192', N192, v]], t); const geri = (v, t, ad, not) => fisEk(ad, [['B', '192', N192, v, not], ['A', '191', 'İndirilecek KDV', v]], t);
    const DUZELT = 'O ayın KDV-1\'i verildiyse düzeltme beyannamesi gerekir.';
    sirali().forEach((x) => {
      if (x.borc <= TOL && !x.belge) return; const ad = ayAd(x.ay); const od = x.banka.length ? x.banka : x.defter; const varOdeme = elle.length > 0 || mu; const sinir = x.banka.length || (elle.length && !mu) ? bg : mu ? (D.son < bg ? D.son : bg) : bg; // ödeme bilgisinin bilindiği son gün
      const dogru = new Map(); const fiili = new Map(); const art = (m, k, v) => m.set(k, r2((m.get(k) || 0) + v)); let kal = x.borc; x.zamaninda = 0; x.gec = 0; const gunler = new Map();
      const hak = sonHak(x.ay); const gecti = ayOf(bg) > hak; const HAK = `indirim hakkı ${ayAd(hak)} sonunda doldu (KDVK md. 29/3)`; const OZEL = 'İndirim fişi önerilmedi. Süresinde verilmiş beyanname düzeltilebiliyor mu, mali müşavirinle değerlendir.'; let asan = 0;
      // Süresinde sayılmak için beyan da ödeme de son güne kadar yapılmış olmalı. Geç beyanda indirim ayı, ödeme ile beyandan sonra olanın ayıdır
      x.beyan = od.reduce((t, o) => (o.beyan && o.beyan > t ? o.beyan : t), '');
      od.sort((a, b) => (a.t < b.t ? -1 : 1)).forEach((o) => { const v = r2(Math.min(kal, o.tutar)); if (v <= 0) return; kal = r2(kal - v); const gecBeyan = !!x.beyan && x.beyan > x.son; const iyi = o.t <= x.son && !gecBeyan; const et = x.beyan > o.t ? x.beyan : o.t; if (iyi) x.zamaninda = r2(x.zamaninda + v); else x.gec = r2(x.gec + v); const m = iyi ? x.ay : ayOf(et); if (m > hak) { asan = r2(asan + v); return; } art(dogru, m, v); gunler.set(m, iyi ? aySonu(x.ay) : et); });
      if (x.zamaninda > TOL && !x.beyan) S.beyanYok.push(x.ay); if (x.beyan > x.son && x.odenen !== 0) bulgu('bilgi', 'uyari', x.ay, x.borc, `${ad}: 2 No.lu beyanname ${gun(x.beyan)} tarihinde, son günden (${gun(x.son)}) sonra verilmiş.`, 'Süresinde beyan edilmeyen vergi, ödemenin yapıldığı ayda indirilir (KDVGUT III/C-1.1).');
      x.asan = asan; x.odenen = r2(x.zamaninda + x.gec); x.odenmeyen = r2(x.borc - x.odenen); x.ind.forEach((i) => art(fiili, ayOf(i.t), i.tutar)); x.indirilen = mu ? r2([...fiili.values()].reduce((t, v) => t + v, 0)) : null; x.gereken = r2(x.odenen - asan); x.dogru = [...dogru]; x.fiili = [...fiili];
      if (asan > TOL) bulgu('d', mu && x.indirilen > x.gereken + TOL ? 'hata' : 'uyari', x.ay, asan, `${ad}: ${TL(asan)} ödendiğinde ${HAK}.`, mu && x.indirilen > x.gereken + TOL ? `Bu tutar 191'e alınmış görünüyor: indirimi yeniden incele. ${OZEL}` : OZEL);
      // (c) kaynaklar arası tutar farkı
      if (mu && x.belgeler.length && !OLUR(x.belge, x.tah)) {
        const { kayip } = x; const fark = r2(x.belge - x.tah);
        bulgu('c', fark > 0 ? 'hata' : 'uyari', x.ay, Math.abs(fark), fark > 0 ? `${ad}: belgelerdeki 2 No.lu KDV ${TL(x.belge)}, 360'taki ${TL(x.tah)}: ${TL(fark)} deftere işlenmemiş${kayip.length ? ` (${kayip.slice(0, 3).map((b) => b.no || gun(b.tarih)).join(', ')})` : ''}.` : `${ad}: 360'taki 2 No.lu KDV ${TL(x.tah)}, yüklenen belgeler ${TL(x.belge)}: ${TL(-fark)} için belge yüklenmemiş olabilir.`, fark > 0 ? 'Eksik belgenin fişini işle ve 2 No.lu beyannameye ekle.' : 'Eksik belgeyi yükle ya da 360 kaydının dayanağını bul.');
      }
      if (mu && !x.acilis && x.tah > TOL) { const dog = r2(x.ind.filter((i) => i.yol === 'dogrudan').reduce((t, i) => t + i.tutar, 0)); const f = r2(x.tah - x.w192 - dog); if (Math.abs(f) > TOL) bulgu('c', 'uyari', x.ay, Math.abs(f), `${ad}: 360'a ${TL(x.tah)} yazılmış, karşılığında 192'ye ${TL(x.w192)}${dog ? ` ve 191'e ${TL(dog)}` : ''} alınmış: ${TL(Math.abs(f))} fark.`, f > 0 ? 'Fark gider ya da maliyete yazılmış olabilir: indirilebilecek KDV ise 192\'ye al.' : '192\'deki fazlalığın dayanağını bul.'); }
      const bT = r2(x.banka.reduce((t, o) => t + o.tutar, 0)); const dT = r2(x.defter.reduce((t, o) => t + o.tutar, 0)); if (mu && x.banka.length && !OLUR(bT, dT)) bulgu('c', 'hata', x.ay, Math.abs(r2(bT - dT)), `${ad}: ödeme kaydı ${TL(bT)}, defterde 360 borcu ${TL(dT)}: ${TL(Math.abs(r2(bT - dT)))} fark.`, bT > dT ? 'Ödeme 360 (B) / 102 (A) olarak işlenmemiş ya da başka hesaba yazılmış.' : 'Defterdeki ödemenin banka dekontunu bul.');
      if (x.defter.some((o) => o.yol191) && mu) { const v = r2(x.defter.filter((o) => o.yol191).reduce((t, o) => t + o.tutar, 0)); bulgu('c', 'hata', x.ay, v, `${ad}: ${TL(v)} ödeme 360 yerine doğrudan 191'e yazılmış; 360 açık kalmış.`, '360 (B) / 191 (A) ile düzelt; indirim yalnız bir kez kalmalı.', { ters360: true }); }
      if (x.odenmeyen > TOL) {
        if (!varOdeme) { x.durum = 'odeme yok'; eksik(`${ad} için ödeme bilgisi yok.`); } else if (sinir <= x.son) x.durum = 'bekliyor'; else { x.durum = 'odenmedi'; bulgu('c', 'hata', x.ay, x.odenmeyen, `${ad}: ${TL(x.odenmeyen)} 2 No.lu KDV'nin son günü ${gun(x.son)} geçti, ödeme görünmüyor.`, 'Ödendiyse ödeme kaydını gir; ödenmediyse gecikme zammıyla öde, indirimi ödediğin ayda yap.'); }
        if (varOdeme && x.durum === 'bekliyor') bulgu('bilgi', 'uyari', x.ay, x.odenmeyen, sinir < bg && bg > x.son ? `${ad}: ${TL(x.odenmeyen)} için ödeme görünmüyor; muavin ${gun(D.son)} tarihinde bitiyor.` : `${ad}: ${TL(x.odenmeyen)} 2 No.lu KDV'nin son günü ${gun(x.son)}.`, sinir < bg && bg > x.son ? 'Ödeme tarihini ve tutarını ödeme kayıtlarına yaz.' : 'Süresinde ödenirse belge ayının KDV-1\'inde indirilir.');
      } else x.durum = x.gec > TOL ? 'gec' : 'tamam';
      if (!mu) { x.dogru.forEach(([a, v]) => { if (gecti) { bulgu('d', 'uyari', x.ay, v, `${ad}: ${TL(v)} ödenmiş, ama ${HAK}.`, OZEL); return; } aday.push({ v, t: gunler.get(a), ay: x.ay, not: a === x.ay ? `Süresinde ödendi: ${ad} KDV-1'inde indirilir${x.beyan ? '' : `; beyannamenin de ${gun(x.son)} gününe kadar verildiğini doğrula`}` : `Geç ödendi (son gün ${gun(x.son)}): ${ayAd(a)} KDV-1'inde indirilir` }); }); return; }
      // (a) (b) (d): fiilen 191'e alınan ay ile olması gereken ay karşılaştırılır
      const fazla = [...fiili].map(([a, v]) => [a, r2(v - (dogru.get(a) || 0))]).filter((y) => y[1] > TOL).sort((a, b) => (a[0] < b[0] ? -1 : 1)); const eks = [...dogru].map(([a, v]) => [a, r2(v - (fiili.get(a) || 0))]).filter((y) => y[1] > TOL).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const kes = (v, l) => { const o = []; l.forEach((y) => { const k = r2(Math.min(v, y[1])); if (k > 0) { o.push([y[0], k]); y[1] = r2(y[1] - k); v = r2(v - k); } }); return o; }; const T = x.indirilen;
      const muk = r2(Math.max(0, T - x.borc)); const erken = r2(Math.max(0, Math.min(T, x.borc) - x.odenen));
      if (muk > TOL) { const l = kes(muk, [...fazla].reverse()); const y191 = x.defter.some((o) => o.yol191); bulgu('b', 'hata', x.ay, muk, `${ad}: 2 No.lu KDV ${TL(x.borc)}, 191'e alınan toplam ${TL(T)}. ${TL(muk)} ${l.map((y) => ayAd(y[0])).join(' ve ')} ayında ikinci kez indirilmiş.`, `İkinci indirimi geri al. ${DUZELT}`); l.forEach(([a, v]) => (y191 ? fisEk(`Mükerrer KDV-2 indirimi düzeltmesi: ${ad} dönemi`, [['B', '360', 'Ödenecek Vergi ve Fonlar – sorumlu sıfatıyla KDV', v, 'Ödeme 191\'e yazılmıştı; 360 kapatılır'], ['A', '191', 'İndirilecek KDV', v]], aySonu(a)) : geri(v, aySonu(a), `Mükerrer KDV-2 indirimi düzeltmesi: ${ad} dönemi`, `${ayAd(a)} ayındaki ikinci indirim geri alınır`))); }
      if (erken > TOL) { const l = kes(erken, fazla.filter((y) => y[0] <= hak || !asan)); const bek = x.durum === 'bekliyor'; bulgu('a', bek ? 'uyari' : 'hata', x.ay, erken, `${ad}: ${TL(erken)} 2 No.lu KDV ödenmeden ${l.map((y) => ayAd(y[0])).join(' ve ')} ayında 191'e alınmış.`, bek ? `${gun(x.son)} gününe kadar ödenirse indirim yerinde kalır; ödenmezse aşağıdaki fişle 192'ye al.` : `Ödenene kadar 192'de bekletilir (KDVK md. 9, 29/1). ${DUZELT}`); l.forEach(([a, v]) => geri(v, aySonu(a), `Ödenmeden indirilen KDV-2 düzeltmesi: ${ad} dönemi`, bek ? `Yalnız ${gun(x.son)} gününe kadar ödenmezse kaydet` : 'KDVK md. 9, 29/1: ödenmeden indirilmez')); }
      fazla.forEach((y) => { eks.forEach((z) => { const v = r2(Math.min(y[1], z[1])); if (v <= TOL) return; y[1] = r2(y[1] - v); z[1] = r2(z[1] - v); const gecOd = y[0] < z[0]; if (y[0] > hak) { bulgu('d', 'hata', x.ay, v, `${ad}: ${TL(v)} ${ayAd(y[0])} ayında indirilmiş; ${HAK}.`, `İndirim ${ayAd(z[0])} dönemine aitti. ${OZEL}`); return; } bulgu('d', gecOd ? 'hata' : 'uyari', x.ay, v, gecOd ? `${ad}: ${TL(v)} geç ödendi (${gun(gunler.get(z[0]))}, son gün ${gun(x.son)}); ${ayAd(z[0])} KDV-1'inde indirilir, ${ayAd(y[0])} ayında indirilmiş.` : `${ad}: ${TL(v)} süresinde ödendi; ${ayAd(z[0])} KDV-1'inde indirilebilirdi, ${ayAd(y[0])} ayında indirilmiş.`, gecOd ? `İndirimi ${ayAd(z[0])} ayına taşı. ${DUZELT}` : 'Vergi kaybı yok, indirim geç kullanılmış; takvim yılını izleyen yılın sonuna kadar kullanılabilir (KDVK md. 29/3).'); if (gecOd) { geri(v, aySonu(y[0]), `KDV-2 dönem düzeltmesi (çıkış): ${ad} dönemi`, `${ayAd(y[0])} KDV-1'inden çıkarılır`); aktar(v, gunler.get(z[0]), x.ay, `Geç ödendi: ${ayAd(z[0])} KDV-1'inde indirilir`); } }); });
      eks.filter((z) => z[1] > TOL).forEach(([a, v]) => { if (gecti) { bulgu('d', 'uyari', x.ay, v, `${ad}: ${TL(v)} ödenmiş ama 191'e alınmamış; ${HAK}.`, OZEL); return; } bulgu('bilgi', 'uyari', x.ay, v, `${ad}: ${TL(v)} ödenmiş ama 191'e alınmamış; 192'de bekliyor.`, `${ayAd(a)} KDV-1'inde indirilir; o beyanname verildiyse kaydı bu ay yap (KDVK md. 29/3).`); aktar(v, gunler.get(a), x.ay, a === x.ay ? `Süresinde ödendi: ${ad} KDV-1'inde indirilir` : `Geç ödendi: ${ayAd(a)} KDV-1'inde indirilir`); });
    });
    if (D && !mu) mizanKontrol(S, D, p, elle, bg, { bulgu, geri, aktar, al: (a) => P.get(a), DUZELT, aday }); else aday.forEach((c) => aktar(c.v, c.t, c.ay, c.not));
    if (D && !D.var) uyar('Defterde sorumlu sıfatıyla KDV hesabı bulunamadı. 360 alt hesabının adına "sorumlu sıfatıyla KDV", 192 alt hesabının adına "ödeme bekleyen" yaz.'); if (D && !D.var && belgeler.length) eksik('Belgelerdeki 2 No.lu KDV defterde bulunamadı.'); if (S.uyarilar.some((x) => /ileri bir gün/.test(x))) eksik('İleri tarihli ödeme sayılmadı.');
    if (!D && belgeler.length) uyar('Mizan ya da muavin yüklenmedi: 360, 192 ve 191 kayıtları karşılaştırılmadı. Aşağıdaki fişler belge ve ödeme kayıtlarına göredir.'); if (D && !mu) { uyar('Mizanda fiş ve tarih yok: mükerrer indirim ve dönem kayması ancak muavinle bulunur.'); if (p && p.kapsam === 'donem') uyar('Mizan yalnız bu ayı kapsıyor: önceki aylardan devreden 360 ve 192 bakiyesi görünmez. Ocak\'tan dönem sonuna kadar olan mizanı yükle.'); }
    S.donemler = sirali().filter((x) => x.borc > TOL || x.belge); const top = (k) => r2(S.donemler.reduce((t, x) => t + (x[k] || 0), 0)); const kd = { hata: 0, uyari: 1 }; S.bulgular.sort((a, b) => kd[a.durum] - kd[b.durum] || (a.ay < b.ay ? -1 : a.ay > b.ay ? 1 : 0));
    S.ozet = { borc: top('borc'), zamaninda: top('zamaninda'), gec: top('gec'), odenmeyen: top('odenmeyen'), gereken: top('gereken'), indirilen: mu ? top('indirilen') : null, fark: mu ? r2(top('indirilen') - top('gereken')) : null, hata: S.bulgular.filter((x) => x.durum === 'hata').length, uyari: S.bulgular.filter((x) => x.durum === 'uyari').length }; S.bos = !S.donemler.length && !(D && !mu && D.var); S.tamam = !S.eksik.length && !S.ozet.hata && !S.ozet.uyari; return S;
  }

  // Mizanda yalnız bakiye vardır: ödenmemiş 360 ile 192'de bekleyen tutar aynı olmalıdır
  // aday: belge ve ödeme kaydından doğan 191 (B) / 192 (A) önerileri. Mizanla birlikte tek süzgeçten geçer: 192'de bekleyenden fazlası yazılmaz, aynı tutar iki kez önerilmez
  function mizanKontrol(S, D, p, elle, bg, { bulgu, geri, aktar, al, DUZELT, aday }) {
    const yaz = (c, v = c.v) => aktar(v, c.t, c.ay, c.not); if (!p) { aday.forEach((c) => yaz(c)); return; } if (!D.var) return; const a = `${p.yil}-${String(p.ay).padStart(2, '0')}`; const { acik, w192, b360 } = D.miz; const son = sonGun(a); const x = al(a); S.miz = { ...D.miz, ay: a, son }; const buAy = elle.filter((o) => o.donem === a || (!o.donem && ayOf(o.t) > a)); const zam = r2(buAy.filter((o) => o.t <= son).reduce((t, o) => t + o.tutar, 0));
    const f = acik - w192 > TOL ? r2(Math.max(0, acik - w192 - zam)) : r2(acik - w192); if (acik - w192 > TOL && zam > TOL) bulgu('bilgi', 'uyari', a, Math.min(zam, r2(acik - w192)), `Dönem sonundan sonra süresinde ${TL(zam)} 2 No.lu KDV ödenmiş; o kısmın ${ayAd(a)} indirimi yerinde.`);
    const sonra = elle.filter((o) => ayOf(o.t) > a && (!o.donem || o.donem <= a)).reduce((t, o) => t + o.tutar, 0); const ger = w192 < -TOL ? -w192 : f > TOL ? f : 0; let bos = r2(Math.max(0, w192 + ger - Math.max(0, acik - sonra))); // 192'de olup ödemesi yapılmış, indirilebilir tutar
    aday.sort((c, d) => (c.ay < d.ay ? -1 : c.ay > d.ay ? 1 : c.t < d.t ? -1 : 1)).forEach((c) => { if (c.ay > a) { yaz(c); return; } const v = r2(Math.min(c.v, bos)); if (v > TOL) { yaz(c, v); bos = r2(bos - v); } const k = r2(c.v - v); if (k > TOL) bulgu('bilgi', 'uyari', c.ay, k, `${ayAd(c.ay)}: ödenen ${TL(k)} mizanda 192'de beklemiyor; daha önce 191'e alınmış olabilir.`, 'Aynı tutar için ikinci fiş önerilmedi. Muavinle doğrula.'); });
    if (w192 < -TOL) { bulgu('b', 'hata', a, -w192, `192 alacak bakiye veriyor (${TL(-w192)}): aynı 2 No.lu KDV iki kez indirime alınmış.`, `192 (B) / 191 (A) ile düzelt. ${DUZELT}`); geri(-w192, aySonu(a), 'Mükerrer KDV-2 indirimi düzeltmesi', '192 alacak bakiye veremez'); } else if (f > TOL) { // ödeme kaydı yoksa hata denmez: süresinde ödendiyse bu indirim yerindedir
      const gecti = bg > son; const sor = !gecti || !buAy.length; bulgu('a', sor ? 'uyari' : 'hata', a, f, `360'ta ödenmemiş 2 No.lu KDV ${TL(acik)}, 192'de bekleyen ${TL(w192)}: ${TL(f)} ödenmeden 191'e alınmış görünüyor.`, !gecti ? `${gun(son)} gününe kadar ödenirse indirim yerinde kalır; ödenmezse 192'ye al.` : sor ? `${gun(son)} gününe kadar ödendiyse indirim yerindedir: ödeme kaydını yaz. Ödenmediyse 192'ye al. ${DUZELT}` : `Ödenene kadar 192'de bekletilir. ${DUZELT}`); geri(f, aySonu(a), 'Ödenmeden indirilen KDV-2 düzeltmesi', sor ? `Yalnız ${gun(son)} gününe kadar ödenmediyse kaydet` : 'KDVK md. 9, 29/1: ödenmeden indirilmez'); }
    else if (f < -TOL) {
      const v = r2(Math.min(-f, b360)); const onay = r2(elle.filter((o) => ayOf(o.t) <= a).reduce((t, o) => t + o.tutar, 0)); const kapali = D.miz.v368 > TOL && onay < v - TOL; const dolu = ayOf(bg) > sonHak(a); const y = kapali || dolu ? 0 : r2(Math.min(v, bos)); bulgu('c', 'uyari', a, -f, `192'de bekleyen ${TL(w192)}, 360'ta ödenmemiş ${TL(acik)}: ${TL(-f)} ${v > TOL ? 'ödenmiş ama 191\'e alınmamış' : 'için 360 tahakkuku yok'}.`, kapali ? 'Mizanda 368 hareketi var: 360 borcu virman olabilir, bu ödeme değildir. Ödeme kaydını yazmadan 191\'e alma.' : dolu ? `İndirim hakkı ${ayAd(sonHak(a))} sonunda doldu (KDVK md. 29/3); fiş önerilmedi.` : v > TOL ? 'Ödeme tarihini doğrula, sonra 191 (B) / 192 (A) fişini kaydet.' : '192 kaydının dayanağını bul.'); if (y > TOL) aktar(y, aySonu(a), a, 'Yalnız ödeme dekontu ya da mahsup yazısı varsa kaydet. Ödeme tarihini doğrula: süresinde ise belge ayı, geç ise ödeme ayı'); }
    if (x && x.belge > acik + TOL) bulgu('c', 'uyari', a, r2(x.belge - acik), `${ayAd(a)} belgelerindeki 2 No.lu KDV ${TL(x.belge)}, 360'ta açık görünen ${TL(acik)}.`, 'Belge deftere işlenmemiş ya da dönem içinde ödenmiş olabilir; muavinle kontrol et.'); const od = r2(elle.filter((o) => ayOf(o.t) <= a).reduce((t, o) => t + o.tutar, 0)); if (od > b360 + TOL) bulgu('c', 'hata', a, r2(od - b360), `Ödeme kayıtları ${TL(od)}, 360 borç toplamı ${TL(b360)}: ${TL(r2(od - b360))} deftere işlenmemiş.`, 'Ödemeyi 360 (B) / 102 (A) olarak kaydet.');
  }

  /* ============================ 4) Çalışma kâğıdı sayfaları ============================ */
  const RISK = { a: 'Ödenmeden indirim', b: 'Mükerrer indirim', c: '360–192–banka farkı', d: 'Dönem kayması', bilgi: 'Bilgi' }; const DURUM = { tamam: 'Süresinde ödendi', gec: 'Geç ödendi', bekliyor: 'Süresi dolmadı / ödeme görünmüyor', odenmedi: 'Ödenmedi', 'odeme yok': 'Ödeme bilgisi yok' };
  function sayfalar(S, xy) {
    if (S.bos) return []; const T = (ad, tur = 'tl') => ({ ad, tur }); const mt = (ad) => T(ad, 'metin'); const l = S.donemler; const h = (v, f) => ({ v, f }); const mu = S.ozet.indirilen !== null;
    const satir = l.map((x, i) => { const n = i + 2; return [ayAd(x.ay), x.son, x.belge || null, x.tah || null, x.w192 || null, x.borc, x.zamaninda, x.gec, h(x.odenmeyen, `ROUND(F${n}-G${n}-H${n},2)`), h(x.gereken, `ROUND(G${n}+H${n},2)`), mu ? x.indirilen : null, mu ? h(r2(x.indirilen - x.gereken), `ROUND(K${n}-J${n},2)`) : null, DURUM[x.durum] || '', x.dogru.map(([a, v]) => `${ayAd(a)}: ${TL(v)}`).join('; '), x.fiili.map(([a, v]) => `${ayAd(a)}: ${TL(v)}`).join('; '), x.beyan ? gun(x.beyan) : x.zamaninda > TOL ? 'Yazılmadı: son güne kadar verildiğini doğrula' : '']; });
    const say = [{ ad: 'KDV-2 Mutabakat', sutunlar: [mt('Dönem'), T('Son gün', 'tarih'), T('Belgeler'), T('360 tahakkuk'), T('192\'ye alınan'), T('2 No.lu KDV'), T('Süresinde ödenen'), T('Geç ödenen'), T('Ödenmeyen'), T('İndirilebilir'), T('191\'e alınan'), T('Fark'), mt('Ödeme durumu'), mt('İndirilmesi gereken ay'), mt('İndirilen ay'), mt('Beyan tarihi')], satirlar: satir, toplam: l.length ? [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [] }];
    say.push({ ad: 'KDV-2 Farklar', sutunlar: [mt('Dönem'), mt('Kontrol'), mt('Önem'), T('Tutar'), mt('Bulgu'), mt('Yapılacak')], satirlar: S.bulgular.length ? S.bulgular.map((x) => [ayAd(x.ay), RISK[x.risk], x.durum === 'hata' ? 'Hata' : 'Uyarı', x.tutar, x.mesaj, x.oneri]) : S.eksik.length ? [['', 'Kontrol tamamlanamadı', '', null, S.eksik.join(' '), 'Eksikleri giderip yeniden hesapla.']] : [['', 'Fark yok', '', null, 'Karşılaştırılan kaynaklar tutuyor.', '']] });
    if (S.fisler.length) { const y = xy.yevmiyeSayfalari(S.fisler.flatMap((f, i) => f.satirlar.map((x) => ({ ...x, fis: `${i + 1}. ${f.ad}`, not: [f.tarih ? gun(f.tarih) : '', x.not].filter(Boolean).join(' · ') }))))[0]; say.push({ ...y, ad: 'KDV-2 Fişleri' }); }
    const b = l.flatMap((x) => x.belgeler.map((z) => [ayAd(x.ay), z.no, z.tarih, z.taraf, z.tur === 'hizmet' ? 'Yurt dışı hizmet' : 'Tevkifatlı alış', z.tutar, z.kaynak || ''])); if (b.length) say.push({ ad: 'KDV-2 Belgeler', sutunlar: [mt('Dönem'), mt('Belge no'), T('Tarih', 'tarih'), mt('Satıcı'), mt('Tür'), T('2 No.lu KDV'), mt('Kaynak')], satirlar: b, toplam: [5] }); return say;
  }

  return { RISK, DURUM, AYLAR, ayAd, sonGun, sonHak, odemeOku, defterOku, mutabakat, sayfalar };
}));
