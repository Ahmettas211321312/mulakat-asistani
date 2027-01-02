/* ============================================================
 * Copilot PRO — Kapanış Listesi'nin otomatik denetimi (Mevzuat → Kapanış Listesi, aylık 12 madde)
 *  • Kaynaklar: Beyan'da yüklü mizan ya da muavin, Kapanış Yardımcısı, Ekstre Mutabakatı, Masraf → e-Fatura XML, sabit kıymet listesi ve GİB beratı
 *  • Sonuç: tamam | fark | bekliyor. Yalnız kanıtlanan madde "tamam" olur; eldeki veri yetmiyorsa nedeniyle "bekliyor" kalır ve tik konmaz
 *  • bos: yüklü defterde maddenin hiç kaydı yok (veri eksik değil); önceki mizanla konmuş otomatik tik artık dayanaksızdır
 *  • Tik kuralı kapanis_liste.js'tedir (otoUygula): elle konan ya da kaldırılan tike dokunulmaz
 *  • TAMAMEN YEREL: dosyalar ve sonuçlar yalnız bellekte durur; depoya, ağa ya da yapay zekâya gönderilmez. Depoya yalnız tikler yazılır
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = factory(...(dugum ? ['./beyanname_motoru.js', './denetim.js', './fis_ortak.js', './amortisman.js', './berat.js', './kapanis_liste.js'].map((f) => require(f)) : [root.BEYANNAME, root.DENETIM, root.FISORTAK, root.AMORTISMAN, root.BERAT, root.KAPANISLISTE]));
  if (dugum) module.exports = api; else root.KAPANISDENETIM = api;
}(typeof self !== 'undefined' ? self : this, function (B, DEN, O, AM, BR, K) {
  'use strict';
  const DURUM = Object.freeze({ tamam: 'Tamam', fark: 'Fark var', bekliyor: 'Veri bekleniyor' }); const ESIK = 0.01; const TOLERANS = 1; // TL: fatura toplamlarında yuvarlama payı
  const TL = O.para; const r2 = (x) => O.tl(O.kr(x)); const sade = (x) => O.fold(x).replace(/[^a-z0-9]+/g, ' ').trim(); const S = (durum, mesaj, ek) => ({ durum, mesaj, ...ek });
  const ayId = (y, m) => K.donemId('ay', y, m); const aySon = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); const notlar = (...l) => l.filter(Boolean).join(' ');

  /* ---------- Dosya adındaki dönem: "Mizan Kasım 2026", "mizan_2026-11", "01.01.2026-30.11.2026". Ay sonu olmayan tek tarih dışa aktarma günü olabilir, sayılmaz ---------- */
  const AYLAR = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
  function dosyaDonemi(ad) {
    const s = O.fold(ad).replace(/\.[a-z]{2,4}$/, ''); const gunlu = [...[...s.matchAll(/(?<!\d)(\d{1,2})[._\- ](\d{1,2})[._\- ](20\d\d)(?!\d)/g)].map((x) => [x[3], x[2], x[1]]), ...[...s.matchAll(/(?<!\d)(20\d\d)[._\- ](\d{1,2})[._\- ](\d{1,2})(?!\d)/g)].map((x) => [x[1], x[2], x[3]])].map((x) => x.map(Number)).filter(([y, m, g]) => m >= 1 && m <= 12 && g === Number(aySon(y, m).slice(8)));
    if (gunlu.length) return gunlu.map(([y, m]) => ayId(y, m)).sort().pop(); if (/(?<!\d)\d{1,2}[._\- ]\d{1,2}[._\- ]20\d\d(?!\d)|(?<!\d)20\d\d[._\- ]\d{1,2}[._\- ]\d{1,2}(?!\d)/.test(s)) return '';
    const a = /(?<!\d)(20\d\d)[._\- ]?(0[1-9]|1[0-2])(?!\d)/.exec(s); if (a) return ayId(Number(a[1]), Number(a[2])); const b = /(?<!\d)(0?[1-9]|1[0-2])[._\- ](20\d\d)(?!\d)/.exec(s); if (b) return ayId(Number(b[2]), Number(b[1]));
    const yil = /(?<!\d)(20\d\d)(?!\d)/.exec(s); const ay = AYLAR.findIndex((x) => new RegExp(`(?<![a-z])${x}(?![a-z])`).test(s)); if (!yil || ay < 0) return ''; const g = new RegExp(`(?<!\\d)(\\d{1,2})[._\\- ]*${AYLAR[ay]}`).exec(s); return g && Number(g[1]) !== Number(aySon(Number(yil[1]), ay + 1).slice(8)) ? '' : ayId(Number(yil[1]), ay + 1);
  }

  /* ---------- Defter: mizan ya da muavinin y/m kapanışındaki görünümü ----------
   * tam: ay sonu bakiyeleri güvenilir mi (açılış dahil) · ayri: yalnız bu ayın hareketi görülebiliyor mu (muavin ya da tek aylık mizan) */
  // 1 Ocak tarihli, hem varlık hem öz kaynak taşıyan, en az dört ana hesaplı fiş açılış fişidir; devir dönemin hareketi sayılmaz
  function acilisFisleri(l, gun) { const g = new Map(); l.forEach((x) => { if (x.t !== gun) return; const s = g.get(x.fis) || new Set(); s.add(x.kod.slice(0, 3)); g.set(x.fis, s); }); return new Set([...g].filter(([, s]) => { const k = [...s]; return k.length >= 4 && k.some((x) => x[0] === '5') && k.some((x) => x[0] === '1' || x[0] === '2'); }).map(([f]) => f)); }
  function defterAc(veri, p, y, m) {
    if (!veri) return { yok: 'Beyan sekmesinde bu ayın mizanını ya da muavinini yükle.' }; const mu = veri.tur === 'muavin'; const bas = `${ayId(y, m)}-01`; const son = aySon(y, m); const ocak = `${y}-01-01`; let ayl = null; let yil = null; let tam;
    if (mu) {
      const ac = acilisFisleri(veri.hareketler, ocak); const l = veri.hareketler.filter((x) => x.t >= ocak && x.t <= son && !x.acilis && !(x.t === ocak && ac.has(x.fis))); ayl = l.filter((x) => x.t >= bas); if (!ayl.length) return { yok: `Muavinde ${K.donemAd(ayId(y, m))} hareketi yok.` };
      const ocaktan = ac.size > 0 || l.some((x) => x.t <= `${y}-01-31`); tam = ocaktan || veri.hareketler.some((x) => x.acilis || x.t < ocak); if (ocaktan) yil = l; // yalnız devir satırı taşıyan aylık muavinde yıl içi hareket bilinmez
    } else { if (p.yil !== y || p.ay !== m) return { yok: `Yüklü mizan ${K.donemAd(ayId(p.yil, p.ay))} dönemine ait.` }; tam = p.kapsam !== 'donem'; }
    const H = B.erisim(veri, { ...p, yil: y, ay: m }); const uy = (on) => (Array.isArray(on) ? on : [on]); const top = (l) => (on) => l.reduce((t, x) => (uy(on).some((k) => x.kod.startsWith(k)) ? { b: r2(t.b + x.b), a: r2(t.a + x.a) } : t), { b: 0, a: 0 }); const ayri = mu || !tam;
    return { H, mu, tam, ayri, y, m, bas, son, veri, bak: (on) => H.bak(on), sec: (on) => H.sec(on), har: top(ayl || H.liste), ayl, yilHar: yil ? top(yil) : null, not: ayri || m === 1 ? '' : 'Kümülatif mizan: hareket yılbaşından beridir, yalnız bu ayı görmek için muavin yükle.' };
  }
  const bakiyeYok = (D) => S('bekliyor', D.mu ? 'Muavin yılbaşından başlamıyor; açılışı içeren muavin ya da kümülatif mizan gerekir.' : 'Mizan yalnız bu ayı kapsıyor; bakiye için "Ocak’tan dönem sonuna" mizan gerekir.');

  /* ---------- Mizan maddeleri ---------- */
  const yon = (k) => ({ 131: 'B', 331: 'A' })[k] || DEN.beklenenYon(k); const tersMi = (k, bak) => { const e = yon(k); return !!e && Math.abs(bak) > ESIK && (bak > 0 ? 'B' : 'A') !== e; }; const taraf = (t) => `${TL(Math.abs(t))} TL ${t > 0 ? 'borç' : 'alacak'}`;
  function tersBakiye(D) {
    if (!D.tam) return bakiyeYok(D); const l = D.H.liste; const fark = r2(l.reduce((t, x) => t + x.bak, 0)) || r2(l.reduce((t, x) => t + x.b - x.a, 0)); if (Math.abs(fark) >= ESIK) return S('fark', `Borç ve alacak toplamı tutmuyor: fark ${TL(Math.abs(fark))} TL.`, { fark: Math.abs(fark) });
    const ana = new Map(); l.forEach((x) => { const k = x.kod.slice(0, 3); ana.set(k, r2((ana.get(k) || 0) + x.bak)); }); const ters = [...ana].filter(([k, t]) => tersMi(k, t)); if (ters.length) return S('fark', `Ters bakiye: ${ters.slice(0, 3).map(([k, t]) => `${k} ${O.hesapAdi(k)} ${taraf(t)}`).join('; ')}${ters.length > 3 ? ` ve ${ters.length - 3} hesap daha` : ''}.`, { fark: r2(ters.reduce((t, x) => t + Math.abs(x[1]), 0)) });
    const alt = l.filter((x) => x.kod.length > 3 && tersMi(x.kod, x.bak)); return S('tamam', `${ana.size} ana hesapta ters bakiye yok.`, { not: alt.length ? `Ana hesaplar doğru; ${alt.length} alt hesap ters: ${alt.slice(0, 2).map((x) => `${x.kod} ${taraf(x.bak)}`).join(', ')}${alt.length > 2 ? '…' : ''}.` : '' });
  }
  function kdvMahsup(D) {
    const l = D.sec(['191', '391']); if (!l.some((x) => x.b || x.a)) return S('bekliyor', '191 ve 391’de kayıt yok. Bu ay KDV işlemi yoksa elle tikle.', { bos: true });
    const bekleyen = r2(D.sec('191').filter((x) => x.bak > 0 && B.bekleyenKdv2(x.ad)).reduce((t, x) => t + x.bak, 0)); const k191 = r2(D.bak('191') - bekleyen); const k391 = r2(-D.bak('391')); const not = bekleyen > ESIK ? `191’de ödeme bekleyen sorumlu KDV ${TL(bekleyen)} TL; KDV-2 ödenince indirilir.` : '';
    const acik = [['391', k391], ['191', k191]].filter(([, t]) => Math.abs(t) > ESIK); if (acik.length) return S('fark', `Mahsup kaydı eksik: ${acik.map(([k, t]) => `${k}’de ${TL(Math.abs(t))} TL`).join(', ')} kapanmamış.`, { fark: Math.max(...acik.map(([, t]) => Math.abs(t))), not });
    const k190 = D.tam ? D.bak('190') : 0; const o360 = r2(D.sec('360').filter((x) => x.bak < 0 && B.tur360(x) === 'kdv1').reduce((t, x) => t - x.bak, 0)); if (k190 < -ESIK) return S('fark', `190 alacak bakiye veriyor: ${TL(-k190)} TL.`, { fark: -k190 });
    if (k190 > ESIK && o360 > ESIK) return S('fark', `Hem 190’da devreden (${TL(k190)}) hem 360’ta ödenecek KDV (${TL(o360)}) var. Önceki aydan ödenmemiş KDV değilse mahsubu düzelt.`, { fark: Math.min(k190, o360) });
    return S('tamam', `191 ve 391 kapanmış; ${o360 > ESIK ? `360’ta ödenecek KDV ${TL(o360)} TL` : k190 > ESIK ? `190’da devreden KDV ${TL(k190)} TL` : 'ödenecek ya da devreden KDV yok'}.`, { not });
  }
  // kapanis: Kapanış Yardımcısı'nın özeti (donem_sonu.js) { kalem, hazir, eksik, hatali, fis, tutar }. Tarihleri yazılmış kalem kesin sonuç verir; yoksa hesapların hareketine bakılır
  const DONEMSEL = [['180', '280', 'a'], ['380', '480', 'b'], ['181', '281', ''], ['381', '481', '']]; // son alan: dönemin payının yazıldığı taraf
  function donemsel(D, kapanis) {
    const k = kapanis; if (k && k.hatali) return S('fark', `Kapanış yardımcısında ${k.hatali} kalem defterle tutmuyor.`); if (k && k.fis) return S('fark', `Kapanış yardımcısına göre ${k.fis} kayıt eksik: ${TL(k.tutar)} TL.`, { fark: k.tutar }); if (k && k.eksik) return S('bekliyor', `Kapanış yardımcısında ${k.eksik} kalemin tarihi ya da tutarı eksik veya hatalı.`); if (k && k.kalem && k.hazir === k.kalem) return S('tamam', `Kapanış yardımcısındaki ${k.kalem} kalem defterle aynı; ek kayıt gerekmiyor.`);
    const l = DONEMSEL.map(([a, b, t]) => { const h = D.har([a, b]); return { kod: a, bak: D.tam ? D.bak([a, b]) : 0, var: (t ? h[t] : h.a + h.b) > ESIK }; }); const acik = l.filter((x) => !x.var && Math.abs(x.bak) > ESIK); const var_ = l.filter((x) => x.var);
    if (acik.length) return S('fark', `${acik.map((x) => `${x.kod}’de ${TL(Math.abs(x.bak))} TL`).join(', ')} duruyor, ${D.ayri ? 'bu ay ' : ''}dönem kaydı yok. Kapanış yardımcısına tarihleri yaz.`, { fark: r2(acik.reduce((t, x) => t + Math.abs(x.bak), 0)) });
    if (!var_.length) return S('bekliyor', '180, 280, 380, 381 ve 181’de kayıt yok. Peşin ya da tahakkuk eden gelir ve gider yoksa elle tikle.', { bos: true }); return S('tamam', `Dönem kaydı var: ${var_.map((x) => x.kod).join(', ')}.`, { not: notlar('Tutar sınanmadı; kesin sonuç için Kapanış yardımcısına tarihleri yaz.', D.not) });
  }
  function ortaklar(D) {
    if (!D.tam) return bakiyeYok(D); const k131 = D.bak('131'); const k331 = r2(-D.bak('331')); if (k131 < -ESIK) return S('fark', `131 alacak bakiye veriyor (${TL(-k131)} TL): 331’e aktar.`, { fark: -k131 }); if (k331 < -ESIK) return S('fark', `331 borç bakiye veriyor (${TL(-k331)} TL): 131’e aktar, adat hesapla.`, { fark: -k331 });
    const o131 = r2(D.sec('131').filter((x) => x.bak > 0).reduce((t, x) => t + x.bak, 0));
    if (o131 > ESIK) { // muavinde 131 borç + 642 alacak aynı fişteyse adat faturası kaydedilmiştir
      const f = new Map(); (D.mu ? D.ayl : []).forEach((x) => { const a = `${x.t}|${x.fis}`; const s = f.get(a) || {}; if (x.kod.startsWith('131') && x.b > 0) s.o = 1; if (x.kod.startsWith('642') && x.a > 0) s.f = 1; f.set(a, s); }); if ([...f.values()].some((s) => s.o && s.f)) return S('tamam', `131’de ${TL(o131)} TL var; bu ay adat faizi kaydedilmiş (642).`, { not: 'Faiz oranı ve tutarı sınanmadı.' });
      const adat = B.adat(D.veri, '131', D.bas, D.son); return S('fark', `Ortaktan alacak ${TL(o131)} TL: adat faizi ve KDV’si hesaplanmalı${adat ? ` (bu ayın günlük bakiye toplamı ${TL(adat)})` : ''}.`, { fark: o131 });
    }
    const oz = r2(-D.bak('5')); if (k331 > ESIK && oz > 0 && k331 > 3 * oz) return S('fark', `331 (${TL(k331)} TL) öz kaynağın 3 katını aşıyor: örtülü sermayeyi kontrol et (KVK 12).`, { fark: r2(k331 - 3 * oz) });
    return S('tamam', k331 > ESIK ? `131 kapalı, 331’de ortağa borç ${TL(k331)} TL.` : '131 ve 331 bakiye vermiyor; adat gerekmiyor.');
  }
  function bordro(D) {
    const t = { 335: D.har('335').a, 361: D.har('361').a }; const ters = D.tam ? D.bak('335') : 0; if (ters > ESIK) return S('fark', `335 borç bakiye veriyor (${TL(ters)} TL): ücret avansıysa 196’ya aktar.`, { fark: ters }); const not360 = D.har('360').a > ESIK ? '' : '360’ta vergi tahakkuku yok; ücretler asgari ücret istisnasını aşıyorsa kontrol et.';
    if (!(t[335] > ESIK) && !(t[361] > ESIK)) return S('bekliyor', `${D.ayri ? 'Bu ay ' : ''}335 ve 361’de tahakkuk yok. Çalışan yoksa elle tikle.`, { bos: true });
    if (!(t[335] > ESIK) || !(t[361] > ESIK)) { const [v, e] = t[335] > ESIK ? ['335', '361'] : ['361', '335']; return S('fark', `${v}’de ${TL(t[v])} TL tahakkuk var, ${e}’de yok.`, { fark: t[v] }); }
    if (D.ayri) return S('tamam', `Bu ay ücret ${TL(t[335])} TL, SGK ${TL(t[361])} TL tahakkuk etmiş.`, { not: not360 });
    const b = r2(-D.bak('361')); if (!(b > ESIK)) return S('fark', '361 bakiye vermiyor: bu ayın SGK primi tahakkuk etmemiş ya da ay bitmeden ödenmiş.'); return S('tamam', `361’de ödenecek SGK ${TL(b)} TL; 335’te ücret tahakkuku var.`, { not: not360 }); // ay sonunda ödenmemiş prim, bu ayın tahakkukudur
  }
  const DOVIZ = /\b(?:usd|eur|euro|avro|gbp|chf|jpy|dolar\w*|sterlin\w*|doviz\w*|yabanci para)\b/;
  function kur(D) {
    const kar = D.har('646').a; const zarar = D.har('656').b; if (kar > ESIK || zarar > ESIK) return S('tamam', `646 kâr ${TL(kar)} TL, 656 zarar ${TL(zarar)} TL yazılmış.`, { not: D.not });
    const d = D.H.liste.filter((x) => /^[1-4]/.test(x.kod) && Math.abs(x.bak) > ESIK && (DOVIZ.test(sade(x.ad)) || /[$€£]/.test(x.ad))); if (d.length) return S('fark', `Dövizli hesapta bakiye var (${d.slice(0, 2).map((x) => `${x.kod} ${x.ad}`.slice(0, 40)).join(', ')}${d.length > 2 ? '…' : ''}), 646 ya da 656 kaydı yok.`);
    return S('bekliyor', '646 ve 656’da kayıt yok; adında döviz geçen hesap da yok. Dövizli varlık ya da borç yoksa elle tikle.', { bos: true });
  }
  function stok(D) {
    const k153 = D.tam ? D.bak('153') : 0; if (k153 < -ESIK) return S('fark', `153 alacak bakiye veriyor (${TL(-k153)} TL): maliyet stoktan fazla yazılmış.`, { fark: -k153 });
    const smm = D.har(['620', '621', '622', '623']).b; if (smm > ESIK) return S('tamam', `Satış maliyeti yazılmış: ${TL(smm)} TL.`, { not: notlar('Fiilî sayım mizandan görülmez.', D.not) });
    const satis = D.har(['600', '601', '602']).a; const s = D.har(['150', '151', '152', '153', '157']); if (s.b <= ESIK && s.a <= ESIK && Math.abs(k153) <= ESIK) return S('bekliyor', '153 ve 621’de kayıt yok. Stok tutmuyorsan elle tikle.', { bos: true });
    return satis > ESIK ? S('fark', `Satış var (${TL(satis)} TL), 621’de maliyet kaydı yok.`) : S('bekliyor', 'Stok var, satış ve maliyet hareketi yok. Sayım tamamsa elle tikle.', { bos: true });
  }

  /* ---------- Ekstre Mutabakatı ----------
   * Dönem, iki dosyadaki son hareketin ayıdır. Hiçbir hareketi eşleşmeyen çift yanlış dosyadır, kaydedilmez. Aynı hesabın ya da aynı yüklemenin (kaynak) yeni sonucu eskisinin yerine geçer;
   * adı aynı olan iki ayrı ekstre, hesap kodu biliniyorsa birbirini ezmez */
  function mutabakatEkle(l, s, { hesap = '', karsi = '', hedef = '', kaynak = null } = {}) {
    const k = String(hesap).slice(0, 3); const madde = k === '102' ? 'banka' : k === '120' || k === '320' ? 'cari' : ['banka', 'cari'].includes(hedef) ? hedef : ''; if (!madde || !s || !s.son || !s.eslesen.length) return l; const id = s.son.slice(0, 7);
    return [...l.filter((x) => !(x.id === id && x.madde === madde && ((kaynak && x.kaynak === kaynak) || (hesap ? x.hesap === String(hesap) : !x.hesap && x.karsi === String(karsi))))), { id, madde, hesap: String(hesap), karsi: String(karsi), kaynak, fark: r2(s.fark), acik: s.farklar.length + s.yalnizBiz.length + s.yalnizKarsi.length }].slice(-500);
  }
  function ekstre(D, mut, id, madde, kodlar) {
    const l = mut.filter((x) => x.id === id && x.madde === madde); if (!l.length) { const b = mut.filter((x) => x.madde === madde).pop(); return b ? S('bekliyor', `Karşılaştırılan ekstre ${K.donemAd(b.id)} içinde bitiyor; bu ayın ekstresini karşılaştır.`) : null; } const f = l.filter((x) => Math.abs(x.fark) >= ESIK); const ad = (x) => x.hesap || x.karsi; if (f.length) return S('fark', `Ekstre farkı ${TL(Math.abs(f[0].fark))} TL (${ad(f[0])})${f.length > 1 ? ` ve ${f.length - 1} hesapta daha` : ''}.`, { fark: r2(f.reduce((t, x) => t + Math.abs(x.fark), 0)) });
    const n = D.yok ? 0 : D.sec(kodlar).filter((x) => Math.abs(x.bak) > ESIK).length; const acik = l.reduce((t, x) => t + x.acik, 0); return S('tamam', `${l.length} hesapta ekstre farkı 0 (${l.slice(0, 3).map(ad).join(', ')}${l.length > 3 ? '…' : ''}).`, { not: notlar(n > l.length ? `Mizanda bakiyeli ${n} hesap var; karşılaştırılan ${l.length}.` : '', acik ? `${acik} hareket eşleşmedi ama toplamları birbirini götürüyor.` : '') });
  }
  function banka(D, mut, id) {
    const kasa = D.yok || !D.tam ? null : D.bak('100'); if (kasa !== null && kasa < -ESIK) return S('fark', `100 Kasa ${TL(-kasa)} TL alacak bakiye veriyor.`, { fark: -kasa });
    const e = ekstre(D, mut, id, 'banka', '102'); if (!e) return S('bekliyor', 'Maddeye tıkla, banka ekstresini Ekstre Mutabakatı’nda karşılaştır.'); return e.durum === 'tamam' && kasa === null ? S('bekliyor', `${e.mesaj} Kasa (100) için bu ayın kümülatif mizanını yükle.`) : e;
  }
  const cari = (D, mut, id) => ekstre(D, mut, id, 'cari', ['120', '320']) || S('bekliyor', 'Maddeye tıkla, cari ekstresini Ekstre Mutabakatı’nda karşılaştır.');

  /* ---------- KDV listeleri ↔ e-Fatura XML ---------- */
  function xmlKdv(belgeler, bas, son) { // fişi çıkan faturaların bu aya düşen 191 ve 391 satırları
    const t = { alis: 0, satis: 0, fissiz: 0, k191: 0, k391: 0 }; const ic = (g) => g >= bas && g <= son;
    belgeler.filter((k) => k.kaynak === 'XML' && k.u).forEach((k) => { const s = k.s; const ayda = ic(k.u.tarih || ''); if (!s || !s.tamam) { if (ayda) t.fissiz++; return; } if (ayda) t[s.yon === 'satis' ? 'satis' : 'alis']++; s.satirlar.forEach((x) => { if (!ic((s.fisTarih && s.fisTarih[x.fis]) || k.u.tarih || '')) return; if (x.kod.startsWith('191')) t.k191 = r2(t.k191 + (x.borc || 0) - (x.alacak || 0)); if (x.kod.startsWith('391')) t.k391 = r2(t.k391 + (x.alacak || 0) - (x.borc || 0)); }); }); return t;
  }
  function kdvListe(D, belgeler, y, m) {
    const t = xmlKdv(belgeler, `${ayId(y, m)}-01`, aySon(y, m)); if (!t.alis && !t.satis && !t.fissiz) return S('bekliyor', 'Maddeye tıkla, bu ayın faturalarını Masraf → e-Fatura XML’den yükle.'); if (t.fissiz) return S('bekliyor', `${t.fissiz} faturanın fişi çıkmadı; e-Fatura XML ekranında tamamla.`);
    if (D.yok) return S('bekliyor', `${t.alis + t.satis} fatura okundu (191: ${TL(t.k191)}, 391: ${TL(t.k391)}). ${D.yok}`); if (!D.ayri && m !== 1) return S('bekliyor', 'Kümülatif mizanda bu ayın 191 ve 391 tutarı ayrılamaz; muavin ya da yalnız bu ayın mizanını yükle.');
    const d = D.mu ? { 191: D.H.ay('191'), 391: r2(-D.H.ay('391')) } : { 191: D.har('191').b, 391: D.har('391').a }; // muavinde mahsup fişi ayrılır; mizanda faturanın yazıldığı taraf alınır
    const l = [['191', t.k191, t.alis, 'alış'], ['391', t.k391, t.satis, 'satış']].map(([kod, xml, adet, ad]) => ({ kod, xml, defter: d[kod], adet, ad, fark: r2(xml - d[kod]) })); const f = l.filter((x) => x.adet && Math.abs(x.fark) > TOLERANS); const e = l.filter((x) => !x.adet && Math.abs(x.defter) > TOLERANS);
    if (f.length) return S('fark', `${f.map((x) => `${x.kod}: XML ${TL(x.xml)}, defter ${TL(x.defter)}, fark ${TL(Math.abs(x.fark))} TL`).join('; ')}.`, { fark: r2(f.reduce((n, x) => n + Math.abs(x.fark), 0)) }); if (e.length) return S('bekliyor', `${e.map((x) => `${x.kod}’de ${TL(x.defter)} TL var, ${x.ad} faturası yüklenmemiş`).join('; ')}.`);
    return S('tamam', `${t.alis} alış, ${t.satis} satış faturası defterle aynı (191: ${TL(d[191])}, 391: ${TL(d[391])}).`);
  }

  /* ---------- Amortisman (257, 268) ---------- */
  const TABI = ['251', '252', '253', '254', '255', '256', '260', '261', '262', '263', '264', '267'];
  function amortismanDefteri(D) { // amortisman.js karsilastir() girdisi
    const al = (f) => Object.fromEntries(['257', '268'].map((k) => { const x = f(k); return [k, { net: r2(x.a - x.b), brut: x.a }]; })); const bak = (k) => { const n = r2(-D.bak(k)); return { net: n, brut: n }; };
    return { donem: D.ayri ? al(D.har) : null, yil: D.yilHar ? al(D.yilHar) : null, birikmis: D.tam ? { 257: bak('257'), 268: bak('268') } : null };
  }
  function amortisman(D, liste, y, m) {
    if (!liste || !liste.varliklar.length) {
      if (D.yok) return S('bekliyor', `Sabit kıymet listesini yükle. ${D.yok}`); const kiymet = D.sec(TABI).some((x) => x.bak > ESIK); const t = D.ayri ? D.har(['257', '268']).a : r2(-D.bak(['257', '268']));
      if (t > ESIK) return S('bekliyor', `257 ve 268’de ${D.ayri ? 'bu ay' : 'birikmiş'} ${TL(t)} TL var. Tutarı sınamak için sabit kıymet listesini yükle.`); if (kiymet) return S('fark', `Sabit kıymet var, 257 ve 268’de ${D.ayri ? 'bu ay ' : ''}amortisman kaydı yok.`);
      return D.tam ? S('tamam', 'Mizanda amortismana tabi kıymet yok.') : S('bekliyor', '257 ve 268’de bu ay kayıt yok. Sabit kıymet listesini yükle.');
    }
    const h = AM.hesapla(liste.varliklar, y, m); const hep = (h.ayri ? ['257', '268'] : ['257/268']).map((kod) => ({ kod, fark: r2(h.satirlar.filter((x) => !h.ayri || x.sinif === kod).reduce((t, x) => t + x.donem, 0)) })); const ozet = `bu ay ${TL(h.toplam.donem)}, birikmiş ${TL(h.toplam.birikmis)} TL`; const not = liste.hatalar.length ? `Listede ${liste.hatalar.length} satır okunamadı.` : '';
    if (D.yok) return S('bekliyor', `Hesaplanan: ${ozet}. ${D.yok}`, { h, k: null, fis: AM.fis(h, hep), fisAd: 'Örnek kayıt: bu ayın amortismanı', not });
    const k = AM.karsilastir(h, amortismanDefteri(D)); const s = k.secili; const t = s.gruplar.reduce((n, x) => ({ h: r2(n.h + x.hesap), d: r2(n.d + x.defter) }), { h: 0, d: 0 }); if (k.tamam) return S('tamam', `${s.ad} amortisman defterle aynı: ${TL(t.h)} TL.`, { h, k, fis: [], fisAd: '', not });
    return S('fark', `${s.ad}: hesaplanan ${TL(t.h)}, defterde ${TL(t.d)}, fark ${TL(s.sapma)} TL.`, { h, k, fark: s.sapma, fis: AM.fis(h, s.gruplar, s.esas), fisAd: s.fark >= 0 ? 'Örnek kayıt: eksik amortisman' : 'Örnek kayıt: fazla amortismanın düzeltmesi', not });
  }

  /* ---------- e-Defter beratı ---------- */
  function berat(r, id) {
    const l = r ? r.beratlar : []; const h = r ? r.hatalar : []; if (!l.length) return h.length ? S('fark', h[0]) : S('bekliyor', 'GİB onaylı beratı (.xml ya da .zip) yükle.'); const ayda = l.filter((x) => x.donem === id);
    if (!ayda.length) return S('fark', `Berat ${[...new Set(l.map((x) => (x.donem ? K.donemAd(x.donem) : `${O.gunTr(x.bas)}–${O.gunTr(x.bit)}`)))].slice(0, 3).join(', ')} dönemine ait; bu listenin dönemi ${K.donemAd(id)}.`);
    const vkn = [...new Set(ayda.map((x) => x.vkn).filter(Boolean))]; if (vkn.length > 1) return S('fark', `Beratlar farklı mükelleflere ait: ${vkn.join(', ')}.`); const onayli = ayda.filter((x) => x.onay.var && x.onay.gib !== false);
    if (!onayli.length) { const y = ayda.find((x) => x.onay.var); return S('fark', y ? `Karşı imza GİB’e ait görünmüyor: ${y.onay.sahip.slice(0, 80)}.` : ayda.some((x) => x.adGib) ? 'Dosya adı GIB- ile başlıyor ama içinde GİB onayı yok.' : 'GİB onayı yok: bu mükellef beratı. e-Defter portalından GİB onaylı beratı indir.'); }
    const tur = [...new Set(onayli.map((x) => x.tur).filter(Boolean))]; const eksik = Object.keys(BR.TUR).filter((t) => !tur.includes(t)); return S('tamam', `GİB onaylı ${tur.map((t) => BR.TUR[t].toLocaleLowerCase('tr-TR')).join(' ve ') || 'berat'} · ${K.donemAd(id)}${vkn.length ? ` · VKN ${vkn[0]}` : ''}.`, { not: tur.length && eksik.length ? `${eksik.map((t) => BR.TUR[t]).join(', ')} yüklenmedi.` : '' });
  }

  // yok: defter henüz bu dönem için kabul edilmediyse nedeni (ör. dönem onaylanmadı); mizana bağlı maddeler bekler
  function denetle({ veri = null, p = {}, y, m, yok = '', kapanis = null, mutabakat = [], belgeler = [], varliklar = null, beratlar = null }) {
    const D = yok ? { yok } : defterAc(veri, p, y, m); const id = ayId(y, m); const miz = (f, ...a) => (D.yok ? S('bekliyor', D.yok, { ortak: true }) : f(D, ...a)); // ortak: hepsinde aynı neden; ekranda düğmenin altında bir kez yazar
    return { banka: banka(D, mutabakat, id), cari: cari(D, mutabakat, id), kur: miz(kur), amortisman: amortisman(D, varliklar, y, m), stok: miz(stok), donemsel: miz(donemsel, kapanis), kdvliste: kdvListe(D, belgeler, y, m), kdvmahsup: miz(kdvMahsup), bordro: miz(bordro), adat: miz(ortaklar), berat: berat(beratlar, id), mizan: miz(tersBakiye) };
  }
  const say = (s) => Object.values(s).reduce((t, x) => ({ ...t, [x.durum]: t[x.durum] + 1 }), { tamam: 0, fark: 0, bekliyor: 0 }); const ozet = (s) => { const n = say(s); return `${n.tamam} tamam, ${n.fark} fark var, ${n.bekliyor} veri bekleniyor`; };
  return { DURUM, dosyaDonemi, defterAc, mutabakatEkle, denetle, ozet };
}));

/* ============================ Ekran: Kapanış Listesi'ne rozet, açıklama ve yükleme alanları ============================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.KAPANIS_EKRAN && window.BEYAN_ARAC) (() => {
  const D = window.KAPANISDENETIM; const K = window.KAPANISLISTE; const E = window.KAPANIS_EKRAN; const M = window.MODUL; const A = window.BEYAN_ARAC; const AM = window.AMORTISMAN; const BR = window.BERAT; const { el, dugme } = M; const ayId = (y, m) => K.donemId('ay', y, m);
  const sonuclar = new Map(); // dönem → { madde: { durum, mesaj, not, … } }
  let mut = []; let liste = null; let berat = null; let hedef = ''; let tabloAcik = false; let sira = new Map(); let zaman = null;
  /* Bir mizan tek döneme aittir: dosya, yüklendiği anda Beyan'da seçili dönemle kabul edilir. Dönem sonradan değişirse yeni döneme kendiliğinden tik konmaz; "Kapanışı Denetle"
   * basışı yeni dönemi onaylar ve bu dosyanın eski dönemde değiştirdiği tikleri geri alır. Muavinin satırları tarihlidir, onay gerekmez */
  let onay = null; let iz = null; // { veri, id } · { id, degisen }
  const donemUyar = (y, m) => { const v = A.veri(); const p = A.p(); return !!v && (v.tur === 'muavin' || (p.yil === y && p.ay === m)); };
  function onayYok(y, m) { const v = A.veri(); if (!v || v.tur === 'muavin' || !donemUyar(y, m) || (onay && onay.veri === v && onay.id === ayId(y, m))) return ''; const ad = D.dosyaDonemi(v.ad); const buAy = K.donemAd(ayId(y, m)); return `${onay && onay.veri === v ? `Bu mizan ${K.donemAd(onay.id)} olarak denetlendi, Beyan’da şimdi ${buAy} seçili.` : `Dosya adı ${ad ? K.donemAd(ad) : 'başka dönem'} gösteriyor, Beyan’da ${buAy} seçili.`} Doğruysa Kapanışı Denetle’ye bas.`; }
  function izGeri() { if (!iz) return; const r = K.otoGeri(E.kayit(), E.oto(), iz.id, iz.degisen); iz = null; E.yaz(r.kayit, r.oto); }

  function denet(y, m) {
    const id = ayId(y, m); const v = A.veri(); const p = A.p(); const yok = onayYok(y, m); const s = D.denetle({ veri: v, p, y, m, yok, kapanis: window.DONEM_SONU && p.yil === y && p.ay === m ? window.DONEM_SONU.kapanis() : null, mutabakat: mut, belgeler: window.BELGELER ? window.BELGELER.liste() : [], varliklar: liste, beratlar: berat });
    sonuclar.set(id, s); const r = K.otoUygula(E.kayit(), E.oto(), id, s, Date.now()); if (r.degisen.length) E.yaz(r.kayit, r.oto); if (v && v.tur === 'mizan' && !yok && donemUyar(y, m)) iz = { id, degisen: [...(iz && iz.id === id ? iz.degisen : []), ...r.degisen] }; E.ciz(); return s;
  }
  // Aynı anda gelen olaylar (dosya + dönem + yardımcı) tek denetimde toplanır
  const yenile = () => { if (A.veri()) beyanAy(); if (sonuclar.size) ekranAy(); }; // yalnız bir kez denetlenmiş liste kendiliğinden tazelenir
  const planla = (y, m) => { sira.set(ayId(y, m), [y, m]); if (!zaman) zaman = setTimeout(() => { zaman = null; const l = [...sira.values()]; sira = new Map(); l.forEach(([a, b]) => denet(a, b)); }, 0); }; const ekranAy = () => { const d = E.donem(); planla(d.y, d.m); }; const beyanAy = () => { if (A.veri()) { const p = A.p(); planla(p.yil, p.ay); } };
  A.dinle((olay) => {
    const v = A.veri(); if (olay === 'temizle' || !v) { onay = null; iz = null; const vardi = sonuclar.size > 0; sonuclar.clear(); if (vardi) ekranAy(); return; } const p = A.p(); const id = ayId(p.yil, p.ay);
    if (olay === 'donem') {
      if (v.tur === 'mizan' && onay && onay.veri === v) { if (onay.id === id) izGeri(); } // aynı dönemde mizan kapsamı değişti: eski yorumla konan tikler geri alınır
      else if (v.tur === 'mizan' && D.dosyaDonemi(v.ad) === id) onay = { veri: v, id }; // seçim, dosya adındaki döneme getirildi
    }
    else { const d = v.tur === 'mizan' ? D.dosyaDonemi(v.ad) : ''; onay = !d || d === id ? { veri: v, id } : null; iz = null; }
    sonuclar.clear(); E.git(p.yil, p.ay); planla(p.yil, p.ay);
  });
  if (window.BELGELER) window.BELGELER.dinle(yenile); if (window.DONEM_SONU) window.DONEM_SONU.dinle(beyanAy);

  // Düğme. Aynı mizan yeni bir aya alındıysa eski ayın tikleri geri alınır ve o ay yeniden denetlenir: mizana dayanmayan maddeler (cari, berat) tikli kalır
  function denetle() {
    const { y, m } = E.donem(); const v = A.veri(); if (v && v.tur === 'mizan' && donemUyar(y, m)) { const id = ayId(y, m); const eski = onay && onay.veri === v && onay.id !== id ? onay.id : ''; if (eski) izGeri(); onay = { veri: v, id }; if (eski) denet(...eski.split('-').map(Number)); } const s = denet(y, m); const t = `${K.donemAd(ayId(y, m))}: ${D.ozet(s)}.`;
    return showToast(v ? t : `${t} Mizan yüklü değil; Beyan sekmesinde yükle.`, v ? 'ok' : 'info');
  }
  function durum(kutu, y, m) { // düğmenin altındaki satır: hangi dosya, hangi dönem, sonuç
    const v = A.veri(); const p = A.p(); const s = sonuclar.get(ayId(y, m)); const r = el('div', 'row kl-durum'); const yaz = (t, d) => { r.append(el('span', 'hint esnek', t)); if (d) r.append(d); kutu.append(r); };
    if (!v) return yaz('Mizan yüklü değil. Dosyalar bu cihazda okunur, hiçbir yere gönderilmez.', dugme('Mizan Yükle', 'mini', () => M.ac('beyan', 'ana'))); if (!donemUyar(y, m)) { const ad = K.donemAd(ayId(p.yil, p.ay)); return yaz(`Yüklü mizan ${ad} dönemine ait: ${v.ad}`, dugme(`${ad} Listesi`, 'mini', () => { E.git(p.yil, p.ay); planla(p.yil, p.ay); return true; })); }
    return yaz(onayYok(y, m) || `${v.ad}${s ? ` · ${D.ozet(s)}` : ''}${s && s.mizan.ortak ? `. ${s.mizan.mesaj}` : ''}`);
  }

  /* ---------- Yükleme alanları ---------- */
  function amortismanEk(r) {
    const k = el('div', 'kl-ek'); k.append(M.dosyaAlani({ metin: 'Sabit Kıymet Listesi Yükle', ipucu: '.xlsx ya da .csv. Sütunlar: Ad/Kod, Alış Tarihi, Maliyet, Faydalı Ömür, Yöntem (Normal/Azalan), Kıst/Binek; varsa Hesap Kodu.', kabul: '.xlsx,.csv,.txt,.tsv', is: async ([f]) => { liste = AM.oku(await M.dosyaSatirlari(f, AM.baslik, 'Alış Tarihi, Maliyet, Faydalı Ömür'), f.name); const { y, m } = E.donem(); const s = denet(y, m); return showToast(`${liste.varliklar.length} kıymet okundu. ${s.amortisman.mesaj}`, s.amortisman.durum === 'fark' ? 'info' : 'ok'); } }));
    if (!liste) return k; const u = el('div', 'row'); u.append(el('span', 'hint esnek', `${liste.ad} · ${liste.varliklar.length} kıymet`), dugme('Listeyi Kaldır', 'mini', () => { liste = null; ekranAy(); return true; })); k.append(u); [...liste.uyari, ...liste.hatalar.slice(0, 5).map((x) => x.mesaj), ...(liste.hatalar.length > 5 ? [`${liste.hatalar.length - 5} satır daha okunamadı.`] : [])].forEach((x) => M.rozet(k, false, x)); if (!r || !r.h) return k;
    if (r.k) k.append(M.tabloCiz({ ad: 'Defterle karşılaştırma', sutunlar: [{ ad: 'Dönem', tur: 'metin' }, { ad: 'Hesap', tur: 'metin' }, { ad: 'Hesaplanan', tur: 'tl' }, { ad: 'Defter', tur: 'tl' }, { ad: 'Fark', tur: 'tl' }], satirlar: r.k.esaslar.flatMap((x) => x.gruplar.map((g) => [x.ad, g.kod, g.hesap, g.defter, g.fark])) }));
    if (r.fis.length) k.append(M.fisTablo(r.fisAd, r.fis), el('div', 'hint', 'Gider hesabını kıymetin kullanıldığı yere göre seç: üretim 730, yönetim 770.')); if (r.h.satirlar.some((x) => x.kist)) k.append(el('div', 'hint', 'Binek otoda GVK 40/7 haddini aşan maliyetin amortismanı KKEG’dir; ayrıca izle.'));
    const d = el('details'); d.open = tabloAcik; d.addEventListener('toggle', () => { tabloAcik = d.open; }); const yontem = (x) => `${x.yontem === 'azalan' ? 'Azalan' : 'Normal'}${x.kist ? ', kıst' : ''}`; const tek = ['donem', 'yil', 'birikmis', 'net']; d.append(el('summary', '', `Kıymet kıymet hesap (${r.h.satirlar.length})${r.h.cikan ? ` · ${r.h.cikan} satılmış` : ''}${r.h.gelecek ? ` · ${r.h.gelecek} sonraki dönemde alınmış` : ''}`)); k.append(d);
    d.append(M.tabloCiz({ ad: 'Amortisman tablosu', sutunlar: [{ ad: 'Kıymet', tur: 'metin' }, { ad: 'Alış', tur: 'tarih' }, { ad: 'Ömür', tur: 'metin' }, { ad: 'Maliyet', tur: 'tl' }, { ad: 'Bu ay', tur: 'tl' }, { ad: 'Yıl içi', tur: 'tl' }, { ad: 'Birikmiş', tur: 'tl' }, { ad: 'Net değer', tur: 'tl' }], satirlar: r.h.satirlar.slice(0, 100).map((x) => [x.ad, x.tarih, `${x.omur} yıl, ${yontem(x)}`, x.maliyet, ...tek.map((t) => x[t])]) })); if (r.h.satirlar.length > 100) d.append(el('div', 'hint', `İlk 100 kıymet gösteriliyor; hesap ${r.h.satirlar.length} kıymetin tamamıyla yapıldı.`)); return k;
  }
  function ekstreEk(madde) { const { y, m } = E.donem(); const ic = (x) => x.id === ayId(y, m) && x.madde === madde; if (!mut.some(ic)) return null; const k = el('div', 'kl-ek'); const r = el('div', 'row'); r.append(dugme('Ekstre Sonuçlarını Sil', 'mini', () => { mut = mut.filter((x) => !ic(x)); planla(y, m); return true; })); k.append(r); return k; }
  function beratEk() {
    const k = el('div', 'kl-ek'); k.append(M.dosyaAlani({ metin: 'GİB Onaylı Berat Yükle', ipucu: '.xml ya da .zip (GIB-…-YB ve GIB-…-KB). Dönem ve GİB onay düğümü bu cihazda okunur; imzanın geçerliliğini GİB e-Defter Görüntüleyici sınar.', kabul: '.xml,.zip', coklu: true, is: async (l) => {
      const d = []; for (const f of l) { if (f.size > BR.MAX.dosya) throw new Error(`${f.name} 20 MB sınırını aşıyor.`); d.push({ ad: f.name, u: new Uint8Array(await f.arrayBuffer()) }); } const r = await BR.dosyalariOku(d); const anahtar = (x) => `${x.dosya}|${x.vkn}|${x.donem}|${x.tur}`; const yeni = new Set(r.beratlar.map(anahtar)); berat = { beratlar: [...(berat ? berat.beratlar : []).filter((x) => !yeni.has(anahtar(x))), ...r.beratlar].slice(-500), hatalar: r.hatalar };
      const { y, m } = E.donem(); const s = denet(y, m).berat; return showToast(s.mesaj, s.durum === 'tamam' ? 'ok' : 'err');
    } }));
    if (berat) { berat.hatalar.slice(0, 5).forEach((x) => M.rozet(k, false, x)); berat.beratlar.slice(-12).forEach((x) => { const o = x.onay.var && x.onay.gib !== false; M.rozet(k, o, [BR.TUR[x.tur] || 'Berat', x.donem ? K.donemAd(x.donem) : `${x.bas} – ${x.bit}`, x.vkn ? `VKN ${x.vkn}` : '', o ? 'GİB onaylı' : 'GİB onayı yok'].filter(Boolean).join(' · ')); }); const r = el('div', 'row'); r.append(dugme('Beratları Kaldır', 'mini', () => { berat = null; ekranAy(); return true; })); k.append(r); } return k;
  }

  window.KAPANIS_OTO = {
    denetle, durum, sonuc: (id) => sonuclar.get(id) || null, ek: (madde, r) => (madde === 'amortisman' ? amortismanEk(r) : madde === 'berat' ? beratEk() : madde === 'banka' || madde === 'cari' ? ekstreEk(madde) : null),
    // Kapanış Listesi'nden araca gidilirken hangi madde için gidildiği: hesap kodu yazmayan ekstre bu maddeye sayılır
    hedefSec: (madde) => { hedef = madde; }, mutabakat(s, b) { const yeni = D.mutabakatEkle(mut, s, { ...b, hedef }); if (yeni === mut) return; mut = yeni; const [y, m] = s.son.split('-').map(Number); planla(y, m); }
  };
})();
