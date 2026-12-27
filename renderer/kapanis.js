/* ============================================================
 * Copilot PRO — Dönem sonu kapanış yardımcısı: 180/280, 380/480, 381/481, 181/281
 * TAMAMEN YEREL: ağ, yapay zekâ, DOM ve depolama yok.
 * Dönemsellik (VUK md. 283, 287; Tekdüzen Hesap Planı): gider ve gelir ait olduğu döneme yazılır. Tutar gün ya da ay esasıyla bölünür;
 *   yuvarlama kümülatif yapılır, böylece dönemlerin toplamı sözleşme tutarını kuruşu kuruşuna verir.
 * Fiş, defterdeki bakiyeyi olması gereken bakiyeye getirir. Bakiye gerekenden azsa (fazla gider/gelir yazılmış) fiş ÜRETİLMEZ.
 * Tahakkukta KDV: vergiyi doğuran olay teslim ya da hizmetin ifasıdır (KDVK md. 10), faturayı beklemez. Alıcının indirimi ise fatura ve benzeri belgeye ve deftere kayda bağlıdır (md. 29, 34):
 *   gider tahakkukunda 191 yazılmaz; gelir tahakkukunda ifa edilmiş hizmetin 391'i ayrıca beyan edilir.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = dugum ? factory(require('./finans.js'), require('./beyanname_motoru.js'), require('./tr_muhasebe_2026.js')) : factory(root.FINANS, root.BEYANNAME, root.TR_MUHASEBE_2026);
  if (dugum) module.exports = api; else root.KAPANIS = api;
}(typeof self !== 'undefined' ? self : this, function (F, M, MUH) {
  'use strict';
  const { iso, tarih, sayi, gunFark } = F; const r2 = (n) => F.r2(n) + 0; const TOL = 0.01;
  const bos = (v) => v === null || v === undefined || String(v).trim() === ''; const TL = (n) => `${r2(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`; const gunTr = (t) => t.split('-').reverse().join('.');
  const D = (t) => new Date(`${t}T00:00:00Z`); const gunEk = (t, n) => iso(new Date(D(t).getTime() + n * 864e5)); const aySonu = (t) => { const d = D(t); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
  const ayEk = (t, n) => { const d = D(t); const y = d.getUTCFullYear(); const m = d.getUTCMonth() + n; const son = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), son)))); };
  const ad = (k) => MUH.tdhpName(k); const GIDER = ['770', '760', '730', '740', '750', '780']; const GELIR = ['600', '601', '602', '642', '649'];

  // aktif: hesap borç bakiye verir (180, 181). tahakkuk: tutar dönem boyunca birikir ve ertesi dönem başında ters çevrilir
  const TUR = Object.freeze({
    gider: { ad: 'Peşin ödenen gider', kisa: '180', uzun: '280', karsi: GIDER, aktif: true, tahakkuk: false },
    gelir: { ad: 'Peşin alınan gelir', kisa: '380', uzun: '480', karsi: GELIR, aktif: false, tahakkuk: false },
    giderTah: { ad: 'Gider tahakkuku (faturası gelmeyen)', kisa: '381', uzun: '481', karsi: GIDER, aktif: false, tahakkuk: true },
    gelirTah: { ad: 'Gelir tahakkuku', kisa: '181', uzun: '281', karsi: ['642', '600', '602', '649'], aktif: true, tahakkuk: true }
  });
  const HESAP_TUR = { 180: 'gider', 280: 'gider', 380: 'gelir', 480: 'gelir', 381: 'giderTah', 481: 'giderTah', 181: 'gelirTah', 281: 'gelirTah' };
  /* Bitiş günü: kullanıcı "Dahil" ya da "Hariç" seçtiyse o geçerlidir. Seçmediyse açık kural:
   *   01.11.2026–31.10.2027 → dahil · 15.03.2026–15.03.2027 (tam yıldönümü) → hariç, kural kartta yazar (poliçe öğlen 12.00'de başlar ve biter)
   *   15.01.2027–15.02.2027 (gün numarası aynı, yıldönümü değil) → belirsiz: null döner, seçim istenir ve fiş üretilmez */
  const yildonumu = (bas, bit) => bas !== bit && bas.slice(5) === bit.slice(5);
  const dahilMi = (bas, bit, s) => (s === 'evet' ? true : s === 'hayir' ? bas === bit : bas === bit || bas.slice(8) !== bit.slice(8) ? true : yildonumu(bas, bit) ? false : null);

  /* ============================ 1) Tek kalemin hesabı ============================ */
  // k: { tur, ad, toplam, bas, bit, dahil: ''|'evet'|'hayir', yontem: 'gun'|'ay', karsi, kisa, uzun, vade } (metin ya da sayı). son: dönem sonu (ISO)
  function hesapla(k, son) {
    const tr = TUR[k.tur] || TUR.gider; const S = { k, tur: TUR[k.tur] ? k.tur : 'gider', ad: String(k.ad || '').trim().slice(0, 80) || tr.ad, son, hatalar: [], uyarilar: [], fisler: [], tamam: false }; const hata = (m) => { S.hatalar.push(m); };
    const T = (x, et) => { const d = bos(x) ? null : tarih(String(x).trim()); if (!d) hata(bos(x) ? `Eksik: ${et}` : `${et}: gg.aa.yyyy biçiminde yaz.`); return d ? iso(d) : null; };
    const N = (x, et, zorunlu) => { if (bos(x)) { if (zorunlu) hata(`Eksik: ${et}`); return null; } const v = typeof x === 'number' ? x : sayi(x); if (!Number.isFinite(v) || v < 0 || v > 1e12) { hata(`${et}: geçerli bir tutar değil.`); return null; } return r2(v); };
    const top = N(k.toplam, 'toplam tutar', true); const bas = T(k.bas, 'başlangıç tarihi'); const bit = T(k.bit, 'bitiş tarihi'); const mk = N(k.kisa, `${tr.kisa} bakiyesi`); const mu = N(k.uzun, `${tr.uzun} bakiyesi`); const vade = tr.tahakkuk && !bos(k.vade) ? T(k.vade, 'ödeme / tahsil tarihi') : null; const karsi = tr.karsi.includes(String(k.karsi || '')) ? String(k.karsi) : tr.karsi[0]; Object.assign(S, { karsi, yontem: k.yontem === 'ay' ? 'ay' : 'gun' });
    if (top === 0) hata('Toplam tutar sıfır olamaz.'); if (bas && bit && bit < bas) hata('Bitiş tarihi başlangıçtan önce.'); if (bas && bit && gunFark(D(bas), D(bit)) > 36600) hata('Süre 100 yılı aşıyor; tarihleri kontrol et.'); if (S.hatalar.length) return S;

    /* Süre ve geçen kısım */
    const dahil = dahilMi(bas, bit, k.dahil); if (dahil === null) { hata(`Başlangıç ve bitiş günü aynı (ayın ${Number(bas.slice(8))}'i): son gün süreye dahil mi? "Bitiş günü" alanından Dahil ya da Hariç seç.`); return S; }
    if (!['evet', 'hayir'].includes(k.dahil) && yildonumu(bas, bit)) S.uyarilar.push(`Yıldönümünde biten dönemde (poliçe) ${gunTr(bit)} sayılmadı. Sözleşmede bitiş günü dahilse "Dahil" seç.`); const cikis = dahil ? gunEk(bit, 1) : bit; const son12 = aySonu(son) === son ? aySonu(ayEk(son, 12)) : ayEk(son, 12); let sure; let gec;
    if (S.yontem === 'ay') {
      let n = 0; const [y0, m0] = bas.split('-').map(Number); const [y1, m1] = cikis.split('-').map(Number); n = (y1 - y0) * 12 + m1 - m0; if (!bas.endsWith('-01') || !cikis.endsWith('-01') || n < 1) { hata('Ay yöntemi, ayın 1\'inde başlayıp ay sonunda biten dönem içindir; gün yöntemini seç.'); return S; } if (aySonu(son) !== son) { hata('Ay yönteminde dönem sonu ayın son günü olmalı.'); return S; }
      sure = n; gec = (t) => { const [y, m] = t.split('-').map(Number); return Math.min(n, Math.max(0, (y - y0) * 12 + m - m0 + 1)); };
    } else { sure = gunFark(D(bas), D(cikis)); gec = (t) => Math.min(sure, Math.max(0, gunFark(D(bas), D(t)) + 1)); }
    const kum = (n) => r2(top * n / sure); const g = gec(son); const g12 = gec(son12); const tuk = kum(g); const kisa = r2(kum(g12) - tuk); const uzun = r2(top - kum(g12)); Object.assign(S, { toplam: top, bas, bit, dahil, sure, gecen: g, gecen12: g12, kumulatif: tuk, kalan: r2(top - tuk), kisa, uzun, son12, birim: S.yontem });
    const fis = (ad_, l, t) => { const x = M.fis(ad_, [...l].sort((p, q) => (p[0] === 'B' ? 0 : 1) - (q[0] === 'B' ? 0 : 1)), t); if (x) S.fisler.push(x); }; /* borç satırı önce */ const H = (kod) => `${ad(kod)} – ${S.ad}`; const oran = `${g}/${sure} ${S.yontem === 'ay' ? 'ay' : 'gün'}`;

    if (!tr.tahakkuk) { /* 180/280, 380/480: bakiyeyi kalan tutara indir, süresi 12 ayın altına ineni kısa vadeye al */
      const bilinen = mk !== null || mu !== null; const Mk = bilinen ? mk || 0 : top; const Mu = bilinen ? mu || 0 : 0; if (!bilinen) S.uyarilar.push(`Defterdeki bakiye yazılmadı: tutarın tamamı ${tr.kisa} hesabında sayıldı.`); const kayit = r2(Mk + Mu - S.kalan); const aktarim = r2(kisa - (Mk - kayit)); Object.assign(S, { mevcutKisa: Mk, mevcutUzun: Mu, kayit, aktarim });
      if (Mk + Mu > top + TOL) hata(`Defterdeki bakiye (${TL(Mk + Mu)}) toplam tutarı (${TL(top)}) aşıyor.`); else if (kayit < -TOL) hata(`Defterde ${TL(Mk + Mu)} kalmış, hesaba göre ${TL(S.kalan)} kalmalı: ${TL(-kayit)} fazla ${tr.aktif ? 'gider' : 'gelir'} yazılmış ya da tutar/tarih yanlış. Fiş üretilmedi.`); if (S.hatalar.length) return S;
      const [B, A] = tr.aktif ? ['B', 'A'] : ['A', 'B']; const once = () => { if (kayit > 0) fis(`${tr.aktif ? 'Dönem gideri' : 'Dönem geliri'}: ${S.ad}`, [[B, karsi, H(karsi), kayit, oran], [A, tr.kisa, H(tr.kisa), kayit, `Kalan ${TL(S.kalan)}`]], son); };
      const akt = () => { if (aktarim > 0) fis(`${tr.uzun} → ${tr.kisa} vade aktarımı: ${S.ad}`, [[B, tr.kisa, H(tr.kisa), aktarim, `Süresi ${gunTr(son12)} gününe kadar dolan kısım`], [A, tr.uzun, H(tr.uzun), aktarim]], son); else if (aktarim < 0) fis(`${tr.kisa} → ${tr.uzun} vade ayrımı: ${S.ad}`, [[B, tr.uzun, H(tr.uzun), -aktarim, '12 ayı aşan kısım'], [A, tr.kisa, H(tr.kisa), -aktarim]], son); };
      if (Mk < kayit) { akt(); once(); } else { once(); akt(); } // 180 hiçbir anda alacak bakiye vermesin
      if (!S.fisler.length) S.uyarilar.push('Defterdeki bakiye doğru; fiş gerekmiyor.');
    } else { /* 381/481, 181/281: dönem sonuna kadar biriken tutarı tahakkuk ettir, ertesi dönemin ilk günü ters çevir */
      const Mk = mk || 0; const Mu = mu || 0; const kayit = r2(tuk - Mk - Mu); const hedef = vade && vade > son12 ? tr.uzun : tr.kisa; const diger = hedef === tr.kisa ? tr.uzun : tr.kisa; const yer = hedef === tr.kisa ? Mu : Mk; Object.assign(S, { mevcutKisa: Mk, mevcutUzun: Mu, kayit, aktarim: hedef === tr.kisa ? Mu : -Mk, hedef });
      if (kayit < -TOL) hata(`Defterdeki tahakkuk (${TL(Mk + Mu)}) gereken tutarı (${TL(tuk)}) aşıyor: önceki tahakkuk ters çevrilmemiş ya da faturası gelmiş. Fiş üretilmedi.`); if (vade && vade < son && tuk) S.uyarilar.push(`Ödeme / tahsil tarihi (${gunTr(vade)}) dönem sonundan önce: belge geldiyse tahakkuk değil, belgenin kendisi kaydedilir.`); if (S.hatalar.length) return S;
      const [B, A] = tr.aktif ? ['A', 'B'] : ['B', 'A']; if (yer > 0) fis(`${diger} → ${hedef} vade aktarımı: ${S.ad}`, [[B, diger, H(diger), yer], [A, hedef, H(hedef), yer]], son); if (kayit > 0) fis(`${tr.aktif ? 'Gelir' : 'Gider'} tahakkuku: ${S.ad}`, [[B, karsi, H(karsi), kayit, `${oran}; ${tr.aktif ? (karsi === '642' ? 'mevduat faizinde KDV yoktur; stopaj tahsilde 193\'e alınır' : '391 ayrıca: hizmet ifa edildiyse KDV doğar (KDVK md. 10)') : '191 yazılmaz: indirim fatura ve defter kaydıyla olur (KDVK md. 29, 34)'}`], [A, hedef, H(hedef), kayit]], son);
      if (tuk > 0 && hedef === tr.kisa && k.ters !== 'hayir') { const t = gunEk(son, 1); fis(`Ters kayıt: ${S.ad}`, [[B, hedef, H(hedef), tuk, 'Belge gelince tamamı normal kaydedilir'], [A, karsi, H(karsi), tuk]], t); S.fisler.at(-1).ters = true; S.tersGun = t; } if (!tuk) S.uyarilar.push('Dönem sonuna kadar biriken tutar yok; fiş gerekmiyor.'); else if (!(kayit > 0)) S.uyarilar.push('Tahakkuk zaten doğru tutarda; yeni tahakkuk fişi gerekmiyor.');
    }
    if (g === 0) S.uyarilar.push(`Dönem ${gunTr(bas)} tarihinde başlıyor: bu döneme düşen tutar yok.`); S.tamam = true; return S;
  }

  /* ============================ 2) Mizan / muavinden kalem önerisi ============================ */
  // Adı aynı olan 180.xx ile 280.xx tek kalemdir. Tarih yalnız hesap adında yazıyorsa önerilir; bulunamayan bilgi boş kalır
  function defterKalemleri(veri, p) {
    if (!veri) return []; const H = M.erisim(veri, p); const l = H.sec(Object.keys(HESAP_TUR)).slice(0, 2000); const g = new Map(); const sade = (x) => String(x.ad || '').toLocaleLowerCase('tr-TR').replace(/[^a-zçğıöşü0-9]+/g, ' ').trim();
    l.forEach((x) => { const tur = HESAP_TUR[x.kod.slice(0, 3)]; const tr = TUR[tur]; const y = tr.aktif ? 1 : -1; const s = sade(x); const genel = !s || s === sade({ ad: ad(tr.kisa) }) || s === sade({ ad: ad(tr.uzun) }); const a = genel ? `${tur}|${x.kod}` : `${tur}|${s}`; if (!g.has(a)) g.set(a, { tur, ad: genel ? '' : x.ad, kod: [], kisa: 0, uzun: 0, giren: 0, ters: false }); const o = g.get(a); const u = x.kod.startsWith(tr.uzun); const bak = r2(y * x.bak); o.kod.push(x.kod); if (bak < 0) o.ters = true; if (u) o.uzun = r2(o.uzun + bak); else o.kisa = r2(o.kisa + bak); const [gir, cik] = y > 0 ? [x.b, x.a] : [x.a, x.b]; o.giren = r2(o.giren + gir - (u ? cik : 0)); });
    return [...g.values()].filter((o) => Math.abs(o.kisa) + Math.abs(o.uzun) > TOL).slice(0, 60).map((o) => {
      const tr = TUR[o.tur]; const t = String(o.ad).slice(0, 300).match(/\b\d{1,2}[./]\d{1,2}[./]\d{4}\b/g) || []; const gn = t.slice(0, 2).map((x) => { const d = tarih(x); return d ? gunTr(iso(d)) : ''; }); const cift = gn.length === 2 && gn[0] && gn[1];
      return { kod: o.kod.join(' + '), tur: o.tur, ad: o.ad || `${o.kod[0]} ${ad(tr.kisa)}`, kisa: o.kisa, uzun: o.uzun, ters: o.ters, oneri: { ...(tr.tahakkuk ? {} : { toplam: Math.max(o.giren, r2(o.kisa + o.uzun)) }), ...(cift ? { bas: gn[0], bit: gn[1] } : {}) } };
    });
  }

  /* ============================ 3) Çalışma kâğıdı sayfaları ============================ */
  // Fiş tutarları "Kapanış Hesabı" sayfasındaki formüllü hücrelere bağlıdır; tarih ya da tutar değişince fiş de değişir
  function sayfalar(l, xy) {
    const S = l.filter((x) => x.tamam); if (!S.length) return []; const T = (a, tur = 'tl') => ({ ad: a, tur }); const mt = (a) => T(a, 'metin'); const h = (v, f, t) => ({ v, f, ...(t ? { t } : {}) }); const HS = "'Kapanış Hesabı'!";
    const satir = S.map((x, i) => {
      const n = i + 2; const ayli = x.yontem === 'ay'; const thk = TUR[x.tur].tahakkuk; const sure = ayli ? h(x.sure, `DATEDIF(D${n},E${n}+1,"m")`, 'tam') : h(x.sure, `E${n}-D${n}${x.dahil ? '+1' : ''}`, 'tam'); const gec = (t, s) => (ayli ? h(t, `MIN(H${n},MAX(0,(YEAR(${s})-YEAR(D${n}))*12+MONTH(${s})-MONTH(D${n})+1))`, 'tam') : h(t, `MIN(H${n},MAX(0,${s}-D${n}+1))`, 'tam'));
      return [x.ad, TUR[x.tur].ad, x.toplam, { v: x.bas, t: 'tarih' }, { v: x.bit, t: 'tarih' }, { v: x.son, t: 'tarih' }, ayli ? 'Ay' : x.dahil ? 'Gün (bitiş dahil)' : 'Gün (bitiş hariç)', sure, gec(x.gecen, `F${n}`), h(x.kumulatif, `ROUND(C${n}*I${n}/H${n},2)`), gec(x.gecen12, `EOMONTH(F${n},12)`), thk ? null : h(x.kisa, `ROUND(C${n}*K${n}/H${n}-J${n},2)`), thk ? null : h(x.uzun, `ROUND(C${n}-J${n}-L${n},2)`), x.mevcutKisa, x.mevcutUzun, h(x.kayit, thk ? `ROUND(J${n}-N${n}-O${n},2)` : `ROUND(N${n}+O${n}-L${n}-M${n},2)`), thk ? x.aktarim || null : h(x.aktarim, `ROUND(L${n}-N${n}+P${n},2)`)];
    });
    const hesap = { ad: 'Kapanış Hesabı', sutunlar: [mt('Kalem'), mt('Tür'), T('Toplam tutar'), T('Başlangıç', 'tarih'), T('Bitiş', 'tarih'), T('Dönem sonu', 'tarih'), mt('Yöntem'), T('Süre', 'tam'), T('Geçen', 'tam'), T('Dönem sonuna kadar'), T('12 ay sonra geçen', 'tam'), T('Kalan (12 ay içinde)'), T('Kalan (12 ayı aşan)'), T('Defterde kısa vadeli'), T('Defterde uzun vadeli'), T('Dönem kaydı'), T('Vade aktarımı')], satirlar: satir };
    // Fiş satırı → hesap hücresi: ters kayıt kümülatife (J), vade aktarımı Q'ya, dönem kaydı P'ye bağlanır
    const rows = S.flatMap((x, i) => x.fisler.flatMap((f) => f.satirlar.map((y) => ({ ...y, not: [gunTr(f.tarih), y.not].filter(Boolean).join(' · '), hucre: f.ters ? `J${i + 2}` : /vade a(ktarımı|yrımı): /.test(f.ad) ? `Q${i + 2}` : `P${i + 2}` }))));
    const y = xy.yevmiyeSayfalari(rows)[0]; y.satirlar.forEach((r, i) => { const x = rows[i]; r[x.borc ? 3 : 4] = h(x.borc || x.alacak, x.hucre[0] === 'Q' ? `ABS(${HS}${x.hucre})` : `${HS}${x.hucre}`); });
    return [...(rows.length ? [{ ...y, ad: 'Kapanış Fişleri' }] : []), hesap];
  }

  return { TUR, HESAP_TUR, hesapla, defterKalemleri, sayfalar };
}));
