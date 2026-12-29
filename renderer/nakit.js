/* ============================================================
 * Copilot PRO — 13 haftalık nakit akışı ve vergi projeksiyonu (Stüdyo → Nakit Akışı)
 * TAMAMEN YEREL: ağ ve yapay zekâ yok.
 *  • Hareketler: tek seferlik, haftalık ya da aylık tekrarlı giriş ve çıkışlar. Bugünden önceki tarih açılış bakiyesine girmiş sayılır
 *  • Vergiler: son günleri vergi_takvimi.js'ten gelir (tatil kaydırması ve kayıtlı uzatmalar dahil); tutarı kullanıcının dönemlik tahminidir.
 *    Tahmin yazılmayan vergi projeksiyona GİRMEZ ve ayrıca bildirilir: tutar uydurulmaz. Mükellef panosunda "Ödendi" işaretli kalem düşülür
 *  • Bütün toplamlar kuruş (tam sayı) ile yapılır; haftalık kapanış = açılış + giriş − çıkış − vergi, Excel'de aynı formülle yazılır
 *  • Kasanın ilk kez eksiye düştüğü gün ve en derin nokta gün gün aranır (aynı gün önce çıkışlar düşülür): hafta sonu artıda kapanan ama
 *    hafta içinde eksiye düşen kasa da yakalanır
 *  • Senaryo: tahsilatlar N gün gecikirse ve / veya %X eksik gelirse. Yalnız girişlere uygulanır; ufkun dışına kayan tahsilat ayrıca yazılır
 * Kayıt: store 'nakitPlan' → { [genel | mükellef kimliği]: { acilis, kalemler[{ id, ad, yon, tutar, tarih, tekrar, bitis, ts }], vergi{ kdv1, kdv2, muhsgk, gecici, yillik }, gecikme, kesinti, ts } }
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./vergi_takvimi.js') : root.TAKVIM, d ? require('./fis_ortak.js') : root.FISORTAK, d ? require('./finans.js') : root.FINANS); if (d) module.exports = api; else root.NAKIT = api;
}(typeof self !== 'undefined' ? self : this, function (T, O, FIN) {
  'use strict';
  const { kr, tl, para, gunTr } = O; const HAFTA = 13; const EN_COK = 300; const GUN = 86400000;
  const YON = Object.freeze({ giris: 'Giriş', cikis: 'Çıkış' }); const TEKRAR = Object.freeze({ yok: 'Tek sefer', hafta: 'Her hafta', ay: 'Her ay' });
  const VERGI = Object.freeze({ kdv1: 'KDV-1 (aylık ödenecek)', kdv2: 'KDV-2 (aylık)', muhsgk: 'MUHSGK (aylık)', gecici: 'Geçici vergi (dönemlik)', yillik: 'Kurumlar / gelir vergisi (yıllık)' });
  const met = (x, n) => String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n); const isoMu = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  const say = (x, alt, ust) => { const v = typeof x === 'number' ? x : FIN.sayi(String(x === null || x === undefined ? '' : x)); return Number.isFinite(v) && v >= alt && v <= ust ? tl(kr(v)) : null; };
  const gun = (s) => new Date(`${s}T00:00:00Z`); const iso = (d) => d.toISOString().slice(0, 10); const pazartesi = (s) => T.ek(s, -((gun(s).getUTCDay() + 6) % 7));
  const ayEkle = (s, n) => { const [y, m, g] = s.split('-').map(Number); const son = new Date(Date.UTC(y, m - 1 + n + 1, 0)); return iso(new Date(Date.UTC(son.getUTCFullYear(), son.getUTCMonth(), Math.min(g, son.getUTCDate())))); };
  const yukAnahtari = (tur) => (tur === 'kurumlar' || tur === 'gelir' ? 'yillik' : tur);

  /* ---------- Kayıt ---------- */
  function kalemTemiz(x, an) {
    const o = x && typeof x === 'object' ? x : {}; const ad = met(o.ad, 60); if (!ad) throw new Error('Kalemin adını yaz (ör. Maaşlar, Kira, X tahsilatı).');
    const tutar = say(o.tutar, 0.01, 1e11); if (!tutar) throw new Error(`${ad}: tutar sıfırdan büyük olmalı.`); if (!isoMu(o.tarih)) throw new Error(`${ad}: tarihi seç.`);
    const tekrar = Object.hasOwn(TEKRAR, o.tekrar) ? o.tekrar : 'yok'; const bitis = tekrar !== 'yok' && isoMu(o.bitis) ? o.bitis : ''; if (bitis && bitis < o.tarih) throw new Error(`${ad}: bitiş tarihi başlangıçtan önce olamaz.`);
    return { id: met(o.id, 40), ad, yon: o.yon === 'giris' ? 'giris' : 'cikis', tutar, tarih: o.tarih, tekrar, bitis, ts: Number(an) || Number(o.ts) || 0 };
  }
  function planTemiz(p) {
    const o = p && typeof p === 'object' ? p : {}; const kalemler = []; (Array.isArray(o.kalemler) ? o.kalemler : []).slice(0, EN_COK).forEach((x) => { try { const y = kalemTemiz(x); if (y.id) kalemler.push(y); } catch { /* bozuk kalem atlanır */ } });
    const vergi = {}; Object.keys(VERGI).forEach((k) => { const v = say(o.vergi && o.vergi[k], 0, 1e11); if (v) vergi[k] = v; });
    return { acilis: say(o.acilis, -1e11, 1e11) || 0, kalemler, vergi, gecikme: Math.min(120, Math.max(0, Math.round(Number(o.gecikme)) || 0)), kesinti: Math.min(100, Math.max(0, Math.round(Number(o.kesinti)) || 0)), ts: Number(o.ts) || 0 };
  }
  function kalemKaydet(plan, x, an) {
    const p = planTemiz(plan); const y = kalemTemiz(x, an); if (!y.id) throw new Error('Kayıt kimliği yok.'); const i = p.kalemler.findIndex((z) => z.id === y.id);
    if (i < 0 && p.kalemler.length >= EN_COK) throw new Error(`Bir planda en çok ${EN_COK} kalem tutulur.`); return { ...p, kalemler: i < 0 ? [...p.kalemler, y] : p.kalemler.map((z) => (z.id === y.id ? y : z)), ts: Number(an) || p.ts };
  }
  const kalemSil = (plan, id, an) => { const p = planTemiz(plan); return { ...p, kalemler: p.kalemler.filter((z) => z.id !== id), ts: Number(an) || p.ts }; };

  /* ---------- Hareketler ---------- */
  // Kalemin [bas, bit] aralığındaki günleri (tekrar dahil). En çok 400 tekrar bakılır
  function gunler(k, bas, bit) {
    const son = k.bitis && k.bitis < bit ? k.bitis : bit; const l = [];
    for (let i = 0; i < 400; i++) { const t = k.tekrar === 'hafta' ? T.ek(k.tarih, 7 * i) : k.tekrar === 'ay' ? ayEkle(k.tarih, i) : k.tarih; if (t > son) break; if (t >= bas) l.push(t); if (k.tekrar === 'yok') break; }
    return l;
  }
  // → { hareketler: [{ tarih, ad, yon, tutar, tur }], kayan } · kayan: senaryoda ufkun dışına kayan tahsilat toplamı
  function hareketler(plan, bas, bit) {
    const p = planTemiz(plan); const l = []; let kayan = 0;
    p.kalemler.forEach((k) => gunler(k, bas, bit).forEach((t) => {
      if (k.yon === 'cikis') { l.push({ tarih: t, ad: k.ad, yon: 'cikis', tutar: k.tutar, tur: k.tekrar === 'yok' ? 'tek' : 'tekrar' }); return; }
      const tutar = tl(Math.round(kr(k.tutar) * (100 - p.kesinti) / 100)); const g = p.gecikme ? T.ek(t, p.gecikme) : t; if (tutar <= 0) return; if (g > bit) { kayan += kr(tutar); return; }
      l.push({ tarih: g, ad: k.ad, yon: 'giris', tutar, tur: k.tekrar === 'yok' ? 'tek' : 'tekrar' });
    }));
    return { hareketler: l, kayan: tl(kayan) };
  }
  // takvim: TAKVIM.tumu() kalemleri · odendi(kalem) → true ise düşülür. Tahmini olmayan vergi "eksik" listesine girer
  function vergiler(plan, takvim, bas, bit, odendi) {
    const p = planTemiz(plan); const l = []; const eksik = new Set();
    (Array.isArray(takvim) ? takvim : []).forEach((k) => { const a = yukAnahtari(k.tur); if (!Object.hasOwn(VERGI, a) || k.son < bas || k.son > bit || (odendi && odendi(k))) return; if (!p.vergi[a]) { eksik.add(a); return; } l.push({ tarih: k.son, ad: `${k.ad} · ${k.donem}`, yon: 'cikis', tutar: p.vergi[a], tur: 'vergi', vergi: a }); });
    return { vergiler: l, eksik: [...eksik] };
  }

  /* ---------- Projeksiyon ---------- */
  function projeksiyon(plan, { an = Date.now(), takvim = [], odendi = null, hafta = HAFTA } = {}) {
    const p = planTemiz(plan); const b = T.bugun(an); const p0 = pazartesi(b); const ufuk = T.ek(p0, 7 * hafta - 1); const h = hareketler(p, b, ufuk); const v = vergiler(p, takvim, b, ufuk, odendi);
    const hepsi = [...h.hareketler, ...v.vergiler].sort((x, y) => (x.tarih < y.tarih ? -1 : x.tarih > y.tarih ? 1 : (x.yon === 'cikis' ? 0 : 1) - (y.yon === 'cikis' ? 0 : 1) || x.ad.localeCompare(y.ad, 'tr')));
    let bakiye = kr(p.acilis); const haftalar = [];
    for (let i = 0; i < hafta; i++) {
      const bas = T.ek(p0, 7 * i); const bit = T.ek(bas, 6); const l = hepsi.filter((x) => x.tarih >= bas && x.tarih <= bit); const top = (f) => l.filter(f).reduce((s, x) => s + kr(x.tutar), 0);
      const giris = top((x) => x.yon === 'giris'); const vergi = top((x) => x.tur === 'vergi'); const cikis = top((x) => x.yon === 'cikis' && x.tur !== 'vergi'); const acilis = bakiye; bakiye = acilis + giris - cikis - vergi;
      haftalar.push({ no: i + 1, bas: i === 0 ? b : bas, bit, acilis: tl(acilis), giris: tl(giris), cikis: tl(cikis), vergi: tl(vergi), kapanis: tl(bakiye), kalemler: l });
    }
    // Açık ve en düşük nokta GÜN SONU bakiyesine göredir. Aynı gün ödeme tahsilattan önce çıkarsa oluşan eksi (sıralama: önce çıkışlar) "gün içi sıkışma" olarak ayrıca bildirilir
    let yuruyen = kr(p.acilis); let dip = { tarih: b, tutar: yuruyen }; let ilk = yuruyen < 0 ? { tarih: b, tutar: yuruyen } : null; let gunIci = null;
    for (let i = 0; i < hepsi.length;) {
      const t = hepsi[i].tarih; let alt = yuruyen; for (; i < hepsi.length && hepsi[i].tarih === t; i++) { yuruyen += hepsi[i].yon === 'giris' ? kr(hepsi[i].tutar) : -kr(hepsi[i].tutar); if (yuruyen < alt) alt = yuruyen; }
      if (yuruyen < dip.tutar) dip = { tarih: t, tutar: yuruyen }; if (yuruyen < 0 && !ilk) ilk = { tarih: t, tutar: yuruyen }; if (alt < 0 && yuruyen >= 0 && !ilk && !gunIci) gunIci = { tarih: t, tutar: alt, gunSonu: yuruyen };
    }
    const haftaNo = (t) => Math.min(hafta, Math.floor((gun(t) - gun(p0)) / (7 * GUN)) + 1); const dipHafta = haftaNo(dip.tarih); const topla = (k) => tl(haftalar.reduce((s, x) => s + kr(x[k]), 0)); const ay = {};
    v.vergiler.forEach((x) => { const a = x.tarih.slice(0, 7); const e = ay[a] || (ay[a] = { ay: a, toplam: 0 }); e[x.vergi] = tl(kr(e[x.vergi] || 0) + kr(x.tutar)); e.toplam = tl(kr(e.toplam) + kr(x.tutar)); });
    const ozet = { bugun: b, ufuk, acilis: p.acilis, giris: topla('giris'), cikis: topla('cikis'), vergi: topla('vergi'), son: haftalar[hafta - 1].kapanis, dip: { tarih: dip.tarih, tutar: tl(dip.tutar), hafta: dipHafta }, ilk: ilk ? { tarih: ilk.tarih, tutar: tl(ilk.tutar), hafta: haftaNo(ilk.tarih) } : null, gunIci: gunIci ? { tarih: gunIci.tarih, tutar: tl(gunIci.tutar), gunSonu: tl(gunIci.gunSonu), hafta: haftaNo(gunIci.tarih) } : null, acikHafta: haftalar.filter((x) => x.kapanis < 0).length, kayan: h.kayan };
    const uyari = []; const cikisToplam = kr(ozet.cikis) + kr(ozet.vergi);
    if (ozet.ilk) {
      const w = haftalar[ozet.ilk.hafta - 1]; const buyuk = w.kalemler.filter((x) => x.yon === 'cikis').sort((x, y) => y.tutar - x.tutar).slice(0, 3).map((x) => `${x.ad} ${para(x.tutar)} TL`); const tek = ozet.ilk.tarih === ozet.dip.tarih;
      uyari.push({ tur: 'acik', mesaj: `${tek ? `Kasa ${gunTr(ozet.dip.tarih)} tarihinde ${para(-ozet.dip.tutar)} TL açık veriyor (${dipHafta}. hafta).` : `Kasa ilk kez ${gunTr(ozet.ilk.tarih)} tarihinde eksiye düşüyor (${ozet.ilk.hafta}. hafta, ${para(-ozet.ilk.tutar)} TL açık); en derin nokta ${gunTr(ozet.dip.tarih)}: ${para(-ozet.dip.tutar)} TL (${dipHafta}. hafta).`} O güne kadar ek kaynak, erken tahsilat ya da erteleme gerekir.${buyuk.length ? ` ${tek ? 'Haftanın' : 'İlk açık haftasının'} en büyük çıkışları: ${buyuk.join(', ')}.` : ''}` });
    }
    if (ozet.gunIci) uyari.push({ tur: 'gunici', mesaj: `Gün içi sıkışma: ${gunTr(ozet.gunIci.tarih)} günü ödemeler tahsilattan önce çıkarsa kasa ${para(-ozet.gunIci.tutar)} TL eksiye düşer; gün sonu bakiyesi ${para(ozet.gunIci.gunSonu)} TL. Tahsilatın saatini teyit et ya da ödemeyi tahsilattan sonraya al.` });
    if (kr(ozet.vergi) > 0 && cikisToplam > 0) uyari.push({ tur: 'vergi', mesaj: `${hafta} haftada ${para(ozet.vergi)} TL vergi ödemesi var: toplam çıkışın %${Math.round(kr(ozet.vergi) * 100 / cikisToplam)}'i.` });
    if (v.eksik.length) uyari.push({ tur: 'eksik', mesaj: `Tahmini yazılmadığı için projeksiyona girmeyen vergiler: ${v.eksik.map((k) => VERGI[k].split(' (')[0]).join(', ')}. Tutarı "Vergi tahminleri" bölümüne yaz.` });
    if (kr(h.kayan) > 0) uyari.push({ tur: 'kayan', mesaj: `Senaryoda ${para(h.kayan)} TL tahsilat ${hafta} haftalık ufkun dışına kayıyor.` });
    return { plan: p, haftalar, hareketler: hepsi, vergiAy: Object.values(ay).sort((x, y) => (x.ay < y.ay ? -1 : 1)), ozet, uyari };
  }
  const haftaAdi = (w) => `${w.no}. hafta (${gunTr(w.bas).slice(0, 5)}–${gunTr(w.bit).slice(0, 5)})`;
  function excelBelge(r, ad = 'Genel') {
    const kol = (a, tur = 'tl') => ({ ad: a, tur }); const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    return { ad: `Nakit Akışı ${met(ad, 40)} ${r.ozet.bugun}`, sayfalar: [
      { ad: 'Haftalık Nakit', sutunlar: [kol('Hafta', 'metin'), kol('Açılış'), kol('Giriş'), kol('Çıkış'), kol('Vergi'), kol('Kapanış')], satirlar: r.haftalar.map((w, i) => { const s = i + 2; return [haftaAdi(w), i ? { v: w.acilis, f: `F${s - 1}` } : w.acilis, w.giris, w.cikis, w.vergi, { v: w.kapanis, f: `B${s}+C${s}-D${s}-E${s}` }]; }), toplam: [2, 3, 4] },
      { ad: 'Hareketler', sutunlar: [kol('Tarih', 'tarih'), kol('Açıklama', 'metin'), kol('Yön', 'metin'), kol('Tutar'), kol('Tür', 'metin')], satirlar: r.hareketler.map((x) => [x.tarih, x.ad, YON[x.yon], x.tutar, x.tur === 'vergi' ? 'Vergi' : x.tur === 'tekrar' ? 'Tekrarlı' : 'Tek sefer']) },
      { ad: 'Vergi Projeksiyonu', sutunlar: [kol('Ay', 'metin'), kol('KDV-1'), kol('KDV-2'), kol('MUHSGK'), kol('Geçici vergi'), kol('Kurumlar / gelir'), kol('Toplam')], satirlar: r.vergiAy.map((x) => [`${AYLAR[Number(x.ay.slice(5)) - 1]} ${x.ay.slice(0, 4)}`, x.kdv1 || 0, x.kdv2 || 0, x.muhsgk || 0, x.gecici || 0, x.yillik || 0, x.toplam]), toplam: [1, 2, 3, 4, 5, 6] }] };
  }
  const grafik = (r) => ({ tur: 'cizgi', baslik: 'Hafta sonu kasa ve banka bakiyesi (TL)', etiketler: r.haftalar.map((w) => `${w.no}`), seriler: [{ ad: 'Kapanış', degerler: r.haftalar.map((w) => w.kapanis) }] });
  return { HAFTA, EN_COK, YON, TEKRAR, VERGI, kalemTemiz, planTemiz, kalemKaydet, kalemSil, gunler, hareketler, vergiler, projeksiyon, haftaAdi, excelBelge, grafik, pazartesi, ayEkle };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.NAKIT && document.getElementById('studyoPanel')) (() => {
  const N = window.NAKIT; const M = window.MODUL; const { el, dugme } = M; const O = window.FISORTAK; const T = window.TAKVIM; const para = O.para; let kok = null; let acik = ''; let secili = 'genel'; let vergiAcik = null; // null: tahmin yoksa açık başlar; kullanıcı açıp kapadıysa onun seçimi
  const planlar = () => { const p = store.get('nakitPlan', null); return p && typeof p === 'object' && !Array.isArray(p) ? p : {}; }; const mukellefler = () => { const l = store.get('mukellefler', null); return Array.isArray(l) ? l : []; };
  const plan = () => N.planTemiz(planlar()[secili]); const yaz = (p) => store.set('nakitPlan', { ...planlar(), [secili]: { ...N.planTemiz(p), ts: Date.now() } }); const sayiYaz = (v) => (v ? para(v).replace(/,00$/, '') : '');
  // Seçili planın vergi takvimi: mükellefe bağlıysa onun türü ve yükümlülükleri; "Genel" ise Vergi Takvimi sekmesindeki ayar
  function takvim(an) {
    const m = mukellefler().find((x) => x.id === secili); const uz = store.get('vergiUzatma', null) || {};
    if (!m) return { l: T.tumu(an, { mukellef: 'kurum', berat: 'ay', ...(store.get('takvimAyar', null) || {}) }, uz).filter((k) => k.tur !== 'berat'), odendi: null };
    const d = store.get('mukellefDurum', null) || {}; return { l: window.MUKELLEF.kalemler(m, d, an, uz).filter((k) => k.tur !== 'berat'), odendi: (k) => window.MUKELLEF.durumOku(d, m.id, k.id) === 'odendi' };
  }
  const hesap = (an = Date.now()) => { const t = takvim(an); return N.projeksiyon(plan(), { an, takvim: t.l, odendi: t.odendi }); };
  window.NAKIT_OZET = () => { const eski = secili; try { return Object.keys(planlar()).filter((k) => k === 'genel' || mukellefler().some((m) => m.id === k)).map((k) => { secili = k; const m = mukellefler().find((x) => x.id === k); return { anahtar: k, ad: m ? m.ad : 'Genel', r: hesap() }; }); } finally { secili = eski; } };

  function form(x) {
    const k = el('div', 'st-kart'); const f = el('div', 'st-form'); const ad = M.girdi(f, 'Kalem', x.ad || '', { ipucu: 'Maaşlar, kira, X tahsilatı' }); const yon = M.sec(f, 'Yön', Object.entries(N.YON), x.yon || 'cikis'); const tutar = M.girdi(f, 'Tutar (TL)', sayiYaz(x.tutar), { sayi: true });
    const tarih = M.girdi(f, 'Tarih', x.tarih || T.bugun(Date.now()), { tip: 'date' }); const tekrar = M.sec(f, 'Tekrar', Object.entries(N.TEKRAR), x.tekrar || 'yok'); const bitis = M.girdi(f, 'Bitiş (isteğe bağlı)', x.bitis || '', { tip: 'date' });
    const r = el('div', 'row'); r.append(dugme('Kalemi Kaydet', 'primary', () => { try { yaz(N.kalemKaydet(plan(), { id: x.id || M.kimlik('n'), ad: ad.value, yon: yon.value, tutar: tutar.value, tarih: tarih.value, tekrar: tekrar.value, bitis: bitis.value }, Date.now())); } catch (e) { return showToast(e.message, 'err'); } acik = ''; ciz(); return showToast('Nakit kalemi kaydedildi.', 'ok'); }), dugme('Kapat', '', () => { acik = ''; ciz(); return true; }));
    if (x.id) { const s = el('button', 'warn', 'Kalemi Sil'); s.type = 'button'; armConfirm(s, 'Kalemi Sil', () => { yaz(N.kalemSil(plan(), x.id, Date.now())); acik = ''; ciz(); }); r.append(s); } k.append(f, r); return k;
  }
  function ayarFormu(p) {
    // Değer hemen kaydedilir, bölüm bir tur sonra kurulur (M.tazele): Tab ile geçilen kutu ve basılan düğme yerinde kalır
    const f = el('div', 'st-form'); const m = mukellefler(); if (m.length) M.sec(f, 'Plan', [['genel', 'Genel'], ...m.map((x) => [x.id, x.ad])], secili, (v) => { secili = v; acik = ''; vergiAcik = null; M.tazele(kok, ciz); });
    const deg = (k) => (v) => { yaz({ ...plan(), [k]: v }); M.tazele(kok, ciz); }; M.girdi(f, 'Açılış bakiyesi: kasa + banka (TL)', p.acilis ? para(p.acilis).replace(/,00$/, '') : '', { sayi: true, ipucu: '0', degisti: deg('acilis') });
    M.girdi(f, 'Tahsilat gecikmesi senaryosu (gün)', p.gecikme || '', { ipucu: '0', degisti: deg('gecikme') }); M.girdi(f, 'Eksik tahsilat senaryosu (%)', p.kesinti || '', { ipucu: '0', degisti: deg('kesinti') }); return f;
  }
  function vergiFormu(p) {
    const d = el('details'); if (vergiAcik === null) vergiAcik = !Object.keys(p.vergi).length; d.open = vergiAcik; d.addEventListener('toggle', () => { vergiAcik = d.open; }); d.append(el('summary', '', 'Vergi tahminleri (son günler takvimden gelir)')); const f = el('div', 'st-form');
    Object.entries(N.VERGI).forEach(([k, etiket]) => M.girdi(f, `${etiket} (TL)`, sayiYaz(p.vergi[k]), { sayi: true, ipucu: 'boş: projeksiyona girmez', degisti: (v) => { yaz({ ...plan(), vergi: { ...plan().vergi, [k]: v } }); M.tazele(kok, ciz); } })); d.append(f); return d;
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; if (secili !== 'genel' && !mukellefler().some((m) => m.id === secili)) secili = 'genel'; const p = plan(); const r = hesap(); const o = r.ozet;
    kok.append(el('div', 'hint', `Bugünden başlayan ${N.HAFTA} haftalık kasa projeksiyonu. Vergilerin son günü Vergi Takvimi motorundan, tutarı senin tahmininden gelir. Kayıtlar bu cihazda tutulur; hiçbir veri gönderilmez.`), ayarFormu(p), vergiFormu(p));
    kok.append(M.ozet([[`${N.HAFTA}. hafta sonu bakiye`, o.son, o.son < 0 ? 'ms-kotu' : 'ms-iyi'], [`En düşük gün sonu bakiyesi (${O.gunTr(o.dip.tarih)})`, o.dip.tutar, o.dip.tutar < 0 ? 'ms-kotu' : ''], ...(o.ilk && o.ilk.tarih !== o.dip.tarih ? [[`İlk açık (${O.gunTr(o.ilk.tarih)})`, o.ilk.tutar, 'ms-kotu']] : []), ['Toplam vergi', o.vergi, 'ms-uyar'], ['Giriş − çıkış', O.tl(O.kr(o.giris) - O.kr(o.cikis) - O.kr(o.vergi)), 'ms-net']]));
    const acikUyari = r.uyari.find((u) => u.tur === 'acik'); if (acikUyari) { const h = el('div', 'fis-hata'); h.setAttribute('role', 'alert'); h.append(el('b', '', 'Nakit açığı: '), acikUyari.mesaj); kok.append(h); } else if (p.kalemler.length || Object.keys(p.vergi).length) kok.append(el('div', 'st-rozet ok', `✓ ${N.HAFTA} hafta boyunca kasa gün sonunda eksiye düşmüyor.`));
    r.uyari.filter((u) => u.tur !== 'acik').forEach((u) => kok.append(el('div', 'st-rozet bad', `⚠ ${u.mesaj}`)));
    kok.append(M.tabloCiz({ ad: 'Haftalık nakit', sutunlar: [{ ad: 'Hafta', tur: 'metin' }, { ad: 'Açılış', tur: 'tl' }, { ad: 'Giriş', tur: 'tl' }, { ad: 'Çıkış', tur: 'tl' }, { ad: 'Vergi', tur: 'tl' }, { ad: 'Kapanış', tur: 'tl' }], satirlar: r.haftalar.map((w) => [N.haftaAdi(w), w.acilis, w.giris, w.cikis, w.vergi, w.kapanis]) }));
    const g = window.GRAFIK ? window.GRAFIK.ciz(N.grafik(r)) : null; if (g) kok.append(g);
    if (r.hareketler.length) kok.append(M.tabloCiz({ ad: `Hareketler (${r.hareketler.length})`, sutunlar: [{ ad: 'Tarih', tur: 'tarih' }, { ad: 'Açıklama', tur: 'metin' }, { ad: 'Giriş', tur: 'tl' }, { ad: 'Çıkış', tur: 'tl' }], satirlar: r.hareketler.slice(0, 60).map((x) => [x.tarih, `${x.ad}${x.tur === 'vergi' ? ' (vergi)' : ''}`, x.yon === 'giris' ? x.tutar : null, x.yon === 'cikis' ? x.tutar : null]) }));
    const s = el('div', 'row'); s.append(dugme('Yeni Nakit Kalemi', 'primary', () => { acik = 'yeni'; ciz(); return true; }), dugme('Nakit Planı (.xlsx)', 'teal', (e) => { const m = mukellefler().find((x) => x.id === secili); return M.indir('xlsx-write', N.excelBelge(hesap(), m ? m.ad : 'Genel'), e.currentTarget); })); kok.append(s); if (acik === 'yeni') kok.append(form({}));
    if (!p.kalemler.length) kok.append(el('div', 'bos', 'Henüz nakit kalemi yok. Maaş, kira, kredi taksiti gibi tekrarlı çıkışları ve beklenen tahsilatları ekle.'));
    const l = el('div', 'tk-liste'); p.kalemler.slice().sort((a, b) => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0)).forEach((x) => {
      if (acik === x.id) { l.append(form(x)); return; } const c = el('article', 'tk-kalem'); const u = el('div', 'tk-ust'); u.append(el('b', '', x.ad), el('b', `tk-kalan nk-${x.yon}`, `${x.yon === 'giris' ? '+' : '−'}${para(x.tutar)} TL`)); c.append(u, el('div', 'hint', [O.gunTr(x.tarih), N.TEKRAR[x.tekrar], x.bitis && `bitiş ${O.gunTr(x.bitis)}`].filter(Boolean).join(' · ')), dugme('Kalemi Düzenle', '', () => { acik = x.id; ciz(); return true; })); l.append(c);
    }); kok.append(l);
  }
  M.altSekme('studyo', 'nakit', 'Nakit Akışı', (k) => { kok = k; ciz(); }, ciz);
})();
