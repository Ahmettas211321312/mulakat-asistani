/* ============================================================
 * Copilot PRO — Teklif karşılaştırma ve pazarlık simülatörü (Prova → Teklif)
 * TAMAMEN YEREL: ağ, yapay zekâ ve DOM yok (saf bölüm). İsteğe bağlı "Pazarlık Provası" yalnız Ayarlar'dan açılınca Gemini'ye istek gönderir.
 *  • Bordro motoru finans.js ile aynıdır ve ay ay yürür: SGK tavanı, kümülatif gelir vergisi dilimi, asgari ücret istisnası, damga vergisi.
 *    Sabit brütte sonuç finans.js "Brütten nete bordro" şablonuyla kuruşu kuruşuna aynıdır (test/teklif.test.js).
 *  • İkramiye, yıllık prim ve işe giriş primi ödendiği ayın matrahına girer: dilim atlaması ve SGK tavanı gerçek ayında görünür. Tavanı aşan
 *    ücret dışı ödeme, izleyen iki ayın prime esas kazancına devreder (5510 s.K. md. 80).
 *  • Net anlaşmada her ay istenen neti veren brüt kuruşu kuruşuna aranır: dilim yükseldikçe brüt ve işveren maliyeti artar.
 *  • Oran ve hadler tr_muhasebe_2026.js → HADLER'den gelir. Tarifesi tabloya işlenmemiş yıl için hesap yapılmaz; tahmin yazılmaz.
 *  • Ekran, tarifesi işlenmiş güncel yılla açılır (finans.js aktifYil; 1.1.2027'den beri 2027). Başka bir yıl elle seçilince seçim saklanır (yilElle);
 *    açılış yılına dönülünce işaret kalkar ve ekran sonraki yıl yine takvimi izler.
 *  • Yan haklar (yemek, yol, sağlık sigortası) girilen tutarla sayılır: vergi ve SGK istisna sınırı hesaplanmaz, sonuçta ayrı gösterilir.
 * Kayıt: store 'teklifler' → [{ id, ad, tur, maas, maasSayisi, prim, primAy, imza, yanAylik, yanYillik, uzaktan, not, ts }] · 'teklifAyar' → { yil, yilElle, bas, devir, mevcut, hedef, alt }
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./finans.js') : root.FINANS, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.TEKLIF = api;
}(typeof self !== 'undefined' ? self : this, function (FIN, O) {
  'use strict';
  const { kr, tl, para, fold } = O; const r2 = FIN.r2; const ORAN = FIN.ORAN; const EN_COK = 12; const YASAK = /^(?:__proto__|prototype|constructor)$/i;
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const IKRAMIYE = Object.freeze({ 12: [], 13: [12], 14: [6, 12], 15: [4, 8, 12], 16: [3, 6, 9, 12] }); // yılda 12'den fazla maaş: fazlası bu ayların sonunda
  const TUR = Object.freeze({ brut: 'Brüt', net: 'Net (net maaş anlaşması)' }); const TESVIK = Object.freeze({ yok: 0, genel: 0.02, imalat: 0.05 });
  const met = (x, n) => String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
  const say = (x, ust = 1e9) => { const v = typeof x === 'number' ? x : FIN.sayi(String(x === null || x === undefined ? '' : x)); return Number.isFinite(v) && v >= 0 && v <= ust ? tl(kr(v)) : null; };
  const tam = (x, alt, ust, yoksa) => { const v = Math.round(Number(x)); return Number.isInteger(v) && v >= alt && v <= ust ? v : yoksa; };
  const yuvarla = (x, adim) => Math.ceil(x / adim - 1e-9) * adim;

  /* ---------- Kayıt ---------- */
  function temiz(x, an) {
    const o = x && typeof x === 'object' ? x : {}; const ad = met(o.ad, 60); if (!ad || YASAK.test(ad)) throw new Error('Teklifin adını (şirket) yaz.');
    const maas = say(o.maas, 1e8); if (!maas) throw new Error(`${ad}: aylık maaş sıfırdan büyük bir tutar olmalı.`);
    const alan = (k, etiket, ust) => { const v = o[k] === undefined || o[k] === null || o[k] === '' ? 0 : say(o[k], ust); if (v === null) throw new Error(`${ad}: ${etiket} geçersiz.`); return v; };
    return { id: met(o.id, 40), ad, tur: o.tur === 'net' ? 'net' : 'brut', maas, maasSayisi: tam(o.maasSayisi, 12, 16, 12), prim: alan('prim', 'yıllık prim', 1e9), primAy: tam(o.primAy, 1, 12, 3), imza: alan('imza', 'işe giriş primi', 1e9),
      yanAylik: alan('yanAylik', 'aylık yan haklar', 1e7), yanYillik: alan('yanYillik', 'yıllık yan haklar', 1e8), uzaktan: tam(o.uzaktan, 0, 5, 0), not: met(o.not, 300), ts: Number(an) || Number(o.ts) || 0 };
  }
  function ayarTemiz(a) {
    const o = a && typeof a === 'object' ? a : {}; const s = (k, ust) => say(o[k] === undefined || o[k] === '' ? 0 : o[k], ust) || 0;
    return { yil: tam(o.yil, 2026, 2040, 2026), bas: tam(o.bas, 1, 12, 1), devir: s('devir', 1e9), mevcut: s('mevcut', 1e8), hedef: s('hedef', 1e8), alt: s('alt', 1e8), tesvik: Object.hasOwn(TESVIK, o.tesvik) ? o.tesvik : 'genel' };
  }
  // Ekran ayarı: yıl elle seçilmediyse (yilElle) kayıttaki yıl yerine tarifesi işlenmiş güncel yıl gelir; seçildiyse kullanıcının yılı kalır
  const varsayilanYil = (bugun) => FIN.aktifYil(bugun);
  function ekranAyari(ham, bugun) { const a = ayarTemiz(ham); const elle = !!ham && typeof ham === 'object' && ham.yilElle === true; return { ...a, yil: elle ? a.yil : varsayilanYil(bugun), yilElle: elle }; }
  // Seçilebilir yıllar: 2026'dan bugünün yılına (en az 2027); tarifesi işlenmemiş yıl listede durur ama hesaplanmaz
  const yillar = (bugun) => { const son = Math.max(2027, Math.min(2040, Number(String(bugun || '').slice(0, 4)) || 2027)); return Array.from({ length: son - 2025 }, (_, i) => 2026 + i); };
  function kaydet(liste, x, an) {
    const l = Array.isArray(liste) ? liste : []; const y = temiz(x, an); if (!y.id) throw new Error('Kayıt kimliği yok.'); const i = l.findIndex((z) => z.id === y.id);
    if (i < 0 && l.length >= EN_COK) throw new Error(`En çok ${EN_COK} teklif karşılaştırılır; eski bir teklifi sil.`); return i < 0 ? [...l, y] : l.map((z) => (z.id === y.id ? y : z));
  }
  // Başvuru panosundaki serbest metin: "120.000 brüt", "95 bin net", "110k" → { maas, tur } | null
  function tutarOku(metin) {
    const s = fold(metin).replace(/₺|tl\b|lira\w*/g, ' '); const m = /(\d[\d.]*(?:,\d+)?)\s*(bin|k|milyon|m)?\b/.exec(s); if (!m) return null;
    const v = FIN.sayi(m[1]) * (m[2] === 'bin' || m[2] === 'k' ? 1000 : m[2] === 'milyon' || m[2] === 'm' ? 1e6 : 1); const maas = say(v, 1e8); if (!maas || maas < 1000) return null;
    return { maas, tur: /\bnet\b/.test(s) && !/\bbrut\b/.test(s) ? 'net' : 'brut' };
  }

  /* ---------- Bordro: ay ay ---------- */
  function yilVerisi(yil) {
    const Y = FIN.yilOran(yil);
    if (!Y.gvUcret) throw new Error(`${yil} ücret gelir vergisi tarifesi (GVK md. 103) uygulamaya henüz işlenmedi: teklif hesaplanmadı, önceki yılın tarifesi kullanılmadı. Yılı ${FIN.aktifYil(`${yil}-01-01`)} seçerek o yılın kesinleşmiş parametreleriyle karşılaştırabilirsin.`);
    if (!(Y.asgariBrut > 0) || !(Y.sgkTavan > 0) || !(Y.asgariMatrah > 0) || Y.damga === null || Y.asgariDamga === null) throw new Error(`${yil} asgari ücret ya da SGK tavanı uygulamaya henüz işlenmedi: teklif hesaplanmadı.`);
    return Y;
  }
  // Prime esas kazanç: ücret + ücret dışı ödeme tavana kadar; tavanı aşan ÜCRET DIŞI ödeme izleyen iki aya devreder (md. 80). Kuyruk değişmez, yenisi döner
  function sgkMatrahi(ucret, ek, kuyruk, tavan) {
    const bu = r2(ucret + ek); const eski = kuyruk.map((x) => ({ ...x }));
    if (bu >= tavan) { const tasan = r2(Math.min(ek, bu - tavan)); return { sm: tavan, kuyruk: [...eski.map((x) => ({ t: x.t, kalan: x.kalan - 1 })).filter((x) => x.kalan > 0), ...(tasan > 0 ? [{ t: tasan, kalan: 2 }] : [])] }; }
    let yer = r2(tavan - bu); let ek2 = 0; eski.forEach((x) => { const k = Math.min(yer, x.t); x.t = r2(x.t - k); yer = r2(yer - k); ek2 = r2(ek2 + k); });
    return { sm: r2(bu + ek2), kuyruk: eski.map((x) => ({ t: x.t, kalan: x.kalan - 1 })).filter((x) => x.kalan > 0 && x.t > 0) };
  }
  // i: takvim ayı (0 = Ocak). Asgari ücret istisnası takvim ayının kümülatif asgari matrahına göredir; finans.js bordro() ile aynı formül
  function kesinti(brut, sm, onceKum, i, Y, isv) {
    const sgk = r2(sm * ORAN.sgkIsci); const iss = r2(sm * ORAN.issizlikIsci); const mat = r2(brut - sgk - iss); const kum = r2(onceKum + mat);
    const gv = r2(FIN.gelirVergisi(kum, Y.gvUcret) - FIN.gelirVergisi(onceKum, Y.gvUcret)); const ist = Math.min(gv, r2(FIN.gelirVergisi(Y.asgariMatrah * (i + 1), Y.gvUcret) - FIN.gelirVergisi(Y.asgariMatrah * i, Y.gvUcret)));
    const kes = r2(gv - ist); const dv = r2(Math.max(0, brut * Y.damga - Y.asgariDamga)); const is1 = r2(sm * isv); const is2 = r2(sm * ORAN.issizlikIsveren);
    return { brut, sm, sgk, iss, mat, kum, gv, ist, kes, dv, net: r2(brut - sgk - iss - kes - dv), isveren: r2(brut + is1 + is2) };
  }
  function hesapla(t, ayar) {
    const x = temiz(t); const a = ayarTemiz(ayar); const Y = yilVerisi(a.yil); const isv = r2(ORAN.sgkIsveren * 10000 - TESVIK[a.tesvik] * 10000) / 10000; const netAsgari = Y.asgariMatrah;
    if (x.tur === 'brut' && x.maas < Y.asgariBrut) throw new Error(`${x.ad}: ${a.yil} brüt asgari ücreti ${para(Y.asgariBrut)} TL; altında teklif hesaplanamaz.`);
    if (x.tur === 'net' && x.maas < netAsgari) throw new Error(`${x.ad}: ${a.yil} net asgari ücreti ${para(netAsgari)} TL; altında teklif hesaplanamaz.`);
    let kum = a.devir; let kuyruk = []; const aylar = [];
    for (let i = a.bas - 1; i < 12; i++) {
      const ikr = IKRAMIYE[x.maasSayisi].includes(i + 1) ? 1 : 0; const ek = r2(x.maas * ikr + (i + 1 === x.primAy ? x.prim : 0) + (i === a.bas - 1 ? x.imza : 0)); let s;
      if (x.tur === 'brut') { const m = sgkMatrahi(x.maas, ek, kuyruk, Y.sgkTavan); s = { ...kesinti(r2(x.maas + ek), m.sm, kum, i, Y, isv), kuyruk: m.kuyruk }; } else {
        // Net anlaşma: bu ayın neti = maaş + ek. O neti veren en küçük brüt, kuruş kuruş ikiye bölerek bulunur (net, brütle birlikte artar)
        const hedef = kr(x.maas + ek); const pay = x.maas / (x.maas + ek); const dene = (b) => { const brut = tl(b); const m = sgkMatrahi(r2(brut * pay), r2(brut - r2(brut * pay)), kuyruk, Y.sgkTavan); return { ...kesinti(brut, m.sm, kum, i, Y, isv), kuyruk: m.kuyruk }; };
        let alt = hedef; let ust = Math.ceil(hedef * 2.6); while (alt < ust) { const o = Math.floor((alt + ust) / 2); if (kr(dene(o).net) < hedef) alt = o + 1; else ust = o; } s = dene(alt);
      }
      kum = s.kum; kuyruk = s.kuyruk; aylar.push({ ay: i + 1, ad: AY[i], ek: x.tur === 'brut' ? ek : r2(s.brut - r2(s.brut * (x.maas / (x.maas + ek)))), brut: s.brut, sgkMatrah: s.sm, sgk: s.sgk, issizlik: s.iss, matrah: s.mat, kum: s.kum, gv: s.gv, istisna: s.ist, kesilen: s.kes, damga: s.dv, net: s.net, isveren: s.isveren });
    }
    const n = aylar.length; const top = (k) => tl(aylar.reduce((s, y) => s + kr(y[k]), 0)); const net = top('net'); const brut = top('brut'); const yan = r2(x.yanAylik * n + x.yanYillik * n / 12);
    return { teklif: x, ayar: a, aylar, ozet: { ay: n, brut, net, netOrt: tl(Math.round(kr(net) / n)), ilkNet: aylar[0].net, sonNet: aylar[n - 1].net, enDusukNet: Math.min(...aylar.map((y) => y.net)), yan, paket: r2(net + yan), paketAylik: tl(Math.round(kr(net + yan) / n)), isveren: top('isveren'), gv: top('kesilen'), sgk: tl(kr(top('sgk')) + kr(top('issizlik'))), kesintiOrani: brut > 0 ? Math.round((1 - net / brut) * 10000) / 10000 : 0, devirKalan: kuyruk.reduce((s, y) => r2(s + y.t), 0) } };
  }
  // En yüksek yıllık paket başta; fark en iyiye göredir. Hesaplanamayan teklif nedeniyle birlikte ayrı döner
  function karsilastir(liste, ayar) {
    const iyi = []; const hata = []; (Array.isArray(liste) ? liste : []).slice(0, EN_COK).forEach((t) => { try { iyi.push(hesapla(t, ayar)); } catch (e) { hata.push({ id: t && t.id, ad: met(t && t.ad, 60), mesaj: e.message }); } });
    iyi.sort((p, q) => q.ozet.paket - p.ozet.paket || q.ozet.net - p.ozet.net); const en = iyi[0] || null;
    return { satirlar: iyi.map((r) => ({ ...r, fark: en ? r2(r.ozet.paket - en.ozet.paket) : 0, farkAylik: en ? tl(Math.round(kr(r.ozet.paket - en.ozet.paket) / r.ozet.ay)) : 0 })), hata, enIyi: en, ayar: ayarTemiz(ayar) };
  }
  // Teklifin bir alanı (maas | prim | imza) kaç olursa ölçü (o) hedefe ulaşır? Ölçü alanla birlikte artar: ikiye bölme, kuruş kesinliği
  function gereken(t, ayar, alan, olcu, hedef, ust = 5e6) {
    const f = (v) => olcu(hesapla({ ...t, [alan]: tl(v) }, ayar).ozet); const Y = yilVerisi(ayarTemiz(ayar).yil); let a = alan === 'maas' ? kr(temiz(t).tur === 'net' ? Y.asgariMatrah : Y.asgariBrut) : 0; let b = kr(ust);
    if (f(b) < hedef) throw new Error('Hedef, hesaplanabilir sınırın üstünde.'); if (f(a) >= hedef) return tl(a); while (a < b) { const o = Math.floor((a + b) / 2); if (f(o) < hedef) a = o + 1; else b = o; } return tl(a);
  }
  const esdegerMaas = (t, ayar, hedefPaket) => gereken(t, ayar, 'maas', (o) => o.paket, hedefPaket); // başka teklifin paketini yakalamak için gereken aylık maaş

  /* ---------- Pazarlık planı ---------- */
  function pazarlik(t, ayar) {
    const r = hesapla(t, ayar); const a = r.ayar; const x = r.teklif; const n = r.ozet.ay; const teklifNet = r.ozet.netOrt; const birim = x.tur === 'net' ? 'net' : 'brüt'; const uyari = [];
    let hedef = a.hedef > 0 ? a.hedef : yuvarla(teklifNet * 1.1, 500); if (!(a.hedef > 0)) uyari.push('Hedef net yazılmadı: teklifin %10 üstü alındı. Kendi hedefini "Hedef aylık net" kutusuna yaz.');
    const alt = a.alt > 0 ? a.alt : Math.max(teklifNet, a.mevcut > 0 ? a.mevcut : 0); if (hedef < alt) { hedef = alt; uyari.push('Hedef alt sınırın altındaydı: alt sınıra çekildi.'); }
    const capa = yuvarla(hedef * 1.07, 1000); const zaten = teklifNet >= hedef;
    // Mevcut maaş tekliften düşükse karşı tarafa söylenmez (çapayı aşağı çeker): cümlelere girmez, kullanıcı ayrıca uyarılır
    const mevcutSoyle = a.mevcut > 0 && a.mevcut >= teklifNet; if (a.mevcut > 0 && !mevcutSoyle) uyari.push('Mevcut maaşın tekliften düşük: görüşmede mevcut maaşını söyleme, beklentini rolün kapsamı ve piyasa üzerinden kur. Sorulursa yalnız beklentini yinele.');
    const maasIcin = (net) => (net <= teklifNet ? x.maas : gereken(x, a, 'maas', (o) => kr(o.netOrt), kr(net)));
    const seviye = [['İlk söyleyeceğin rakam (çapa)', capa], ['Hedef', hedef], ['Alt sınır (bunun altını kabul etme)', alt]].map(([ad, net]) => { const maas = maasIcin(net); return { ad, net, maas, birim, artis: a.mevcut > 0 ? Math.round((net / a.mevcut - 1) * 1000) / 10 : null }; });
    const acik = zaten ? 0 : r2((hedef - teklifNet) * n); const takas = [];
    if (acik > 0) {
      const netHedef = kr(r.ozet.net + acik); const dene = (alan, ad, aciklama) => { try { const v = gereken(x, a, alan, (o) => kr(o.net), netHedef, 2e7); takas.push({ ad, tutar: r2(v - x[alan]), birim, aciklama }); } catch { /* bu yolla kapanmıyor */ } };
      dene('imza', 'İşe giriş primi', 'Maaş bandı sabitse tek seferlik ödeme en kolay onaylanan kalemdir.'); if (x.primAy >= a.bas) dene('prim', 'Yıllık prim artışı', `${AY[x.primAy - 1]} ayında ödenecek garanti prim olarak yazdır.`);
      takas.push({ ad: 'Aylık yan hak', tutar: tl(Math.round(kr(acik) / n)), birim: 'net', aciklama: 'Yemek kartı, özel sağlık sigortası ya da yol desteği olarak istenir.' });
    }
    // Cümlelerde yuvarlak rakam söylenir; tablo kuruşu kuruşuna kalır
    const p = (v) => Math.round(v).toLocaleString('tr-TR'); const pe = (v) => Math.round(v).toLocaleString('en-US'); const mv = a.mevcut > 0; const imza = takas.find((y) => y.ad === 'İşe giriş primi'); const yan = takas.find((y) => y.ad === 'Aylık yan hak');
    const imzaSoz = imza ? yuvarla(imza.tutar, 1000) : 0; const yanSoz = yan ? yuvarla(yan.tutar, 100) : 0;
    const tr = zaten ? [`Teklif hedefinin üstünde: aylık ortalama net ${p(teklifNet)} TL. Rakamı zorlamak yerine yan hakları, unvanı ve ilk maaş revizyonunun tarihini yazılı iste.`] : [
      `Açılış: "Teklif için teşekkür ederim. Rolün sorumluluklarını ve piyasayı değerlendirdiğimde beklentim aylık net ${p(capa)} TL seviyesinde."`,
      `Bütçe sınırlı denirse: "Anlıyorum. Maaş bandında esneklik yoksa aradaki farkı ${imza ? `${p(imzaSoz)} TL ${imza.birim} işe giriş primiyle ya da ` : ''}aylık ${p(yanSoz)} TL yan hakla kapatabilir miyiz?"`,
      `Kapanış: "Aylık net ${p(hedef)} TL'de anlaşırsak teklifi bugün kabul etmeye hazırım."`,
      `Alt sınır: "${mevcutSoyle ? `Şu an aylık net ${p(a.mevcut)} TL alıyorum; ` : ''}${mevcutSoyle ? 'net' : 'Net'} ${p(alt)} TL'nin altı benim için ileri bir adım olmuyor."`];
    const en = zaten ? [`The offer already exceeds your target (average net ${pe(teklifNet)} TRY per month). Ask for the benefits, title and first salary review date in writing instead.`] : [
      `Opening: "Thank you for the offer. Considering the scope of the role and the market, my expectation is around ${pe(capa)} TRY net per month."`,
      `If the budget is fixed: "I understand. If the salary band is not flexible, could we close the gap with ${imza ? `a ${pe(imzaSoz)} TRY ${imza.birim === 'net' ? 'net' : 'gross'} sign-on bonus or ` : ''}${pe(yanSoz)} TRY of monthly benefits?"`,
      `Closing: "If we can agree on ${pe(hedef)} TRY net per month, I am ready to accept today."`,
      `Walk-away point: "${mevcutSoyle ? `I currently earn ${pe(a.mevcut)} TRY net per month; below` : 'Below'} ${pe(alt)} TRY net, this would not be a step forward for me."`];
    return { teklif: x, ay: n, teklifNet, mevcut: a.mevcut, artis: mv ? Math.round((teklifNet / a.mevcut - 1) * 1000) / 10 : null, capa, hedef, alt, zaten, acik, seviye, takas, cumle: { tr, en }, uyari };
  }
  const planMetni = (pz) => [`Pazarlık planı: ${pz.teklif.ad}`, `Teklifin aylık ortalama neti: ${para(pz.teklifNet)} TL${pz.artis !== null ? ` (mevcut maaşa göre %${pz.artis.toLocaleString('tr-TR')})` : ''}`, ...pz.seviye.map((s) => `${s.ad}: net ${para(s.net)} TL → ${s.birim} ${para(s.maas)} TL`), ...pz.takas.map((y) => `Takas: ${y.ad} ${para(y.tutar)} TL (${y.birim})`), '', ...pz.cumle.tr, '', ...pz.cumle.en].join('\n');

  /* ---------- Excel ---------- */
  function excelBelge(k) {
    const kol = (ad, tur = 'tl') => ({ ad, tur }); const sayfaAdi = (ad, i) => `${i + 1}-${ad.replace(/[[\]:*?/\\']/g, ' ').trim().slice(0, 24)}`;
    const ozet = { ad: 'Karşılaştırma', sutunlar: [kol('Teklif', 'metin'), kol('Tür', 'metin'), kol('Aylık maaş'), kol('Ay', 'tam'), kol('Yıllık brüt'), kol('Yıllık net'), kol('Aylık ort. net'), kol('İlk ay net'), kol('Son ay net'), kol('Yan haklar'), kol('Yıllık paket'), kol('En iyiye fark'), kol('İşveren maliyeti'), kol('Kesinti oranı', 'yuzde')],
      satirlar: k.satirlar.map((r) => [r.teklif.ad, TUR[r.teklif.tur], r.teklif.maas, r.ozet.ay, r.ozet.brut, r.ozet.net, r.ozet.netOrt, r.ozet.ilkNet, r.ozet.sonNet, r.ozet.yan, r.ozet.paket, r.fark, r.ozet.isveren, r.ozet.kesintiOrani]) };
    const bordro = k.satirlar.map((r, i) => ({ ad: sayfaAdi(r.teklif.ad, i), sutunlar: [kol('Ay', 'metin'), kol('Brüt'), kol('Ücret dışı ödeme'), kol('SGK matrahı'), kol('SGK işçi'), kol('İşsizlik işçi'), kol('GV matrahı'), kol('Kümülatif matrah'), kol('Hesaplanan GV'), kol('Asgari ücret istisnası'), kol('Kesilen GV'), kol('Damga vergisi'), kol('Net'), kol('İşveren maliyeti')],
      satirlar: r.aylar.map((y) => [y.ad, y.brut, y.ek, y.sgkMatrah, y.sgk, y.issizlik, y.matrah, y.kum, y.gv, y.istisna, y.kesilen, y.damga, y.net, y.isveren]), toplam: [1, 2, 4, 5, 6, 8, 9, 10, 11, 12, 13] }));
    return { ad: `Teklif Karşılaştırma ${k.ayar.yil}`, sayfalar: [ozet, ...bordro] };
  }
  const grafik = (k) => (k.satirlar.length ? { tur: 'cizgi', baslik: 'Aylara göre net ücret (TL)', etiketler: k.satirlar[0].aylar.map((y) => y.ad.slice(0, 3)), seriler: k.satirlar.slice(0, 6).map((r) => ({ ad: r.teklif.ad, degerler: r.aylar.map((y) => y.net) })) } : null);

  /* ---------- Pazarlık provası (isteğe bağlı model): yalnız istem ve yanıt denetimi; çağrı arayüzdedir ---------- */
  const PROVA = Object.freeze({ tur: 6, cevap: 600, yanit: 500 });
  function provaIstemi(pz, gecmis, en) {
    const p = (v) => para(v); const g = (Array.isArray(gecmis) ? gecmis : []).slice(-PROVA.tur * 2).map((m) => `${m.kim === 'ik' ? 'İK' : 'ADAY'}: ${met(m.metin, PROVA.cevap)}`).join('\n');
    return [`Sen ${met(pz.teklif.ad, 60)} şirketinin deneyimli İK iş ortağısın ve adayla maaş pazarlığı yapıyorsun. ${en ? 'Bütün yanıtı İngilizce yaz.' : 'Bütün yanıtı Türkçe yaz.'}`,
      `Şirketin teklifi: aylık ${pz.teklif.tur === 'net' ? 'net' : 'brüt'} ${p(pz.teklif.maas)} TL (adayın eline geçen aylık ortalama net ${p(pz.teklifNet)} TL). Onay yetkin teklifin en çok %8 üstüne kadar; üstü için yan hak ya da tek seferlik ödeme önerebilirsin.`,
      'Gerçekçi davran: önce bütçe gerekçesiyle diren, adayın gerekçesi somutsa kademeli esne. Adayın yerine konuşma, yeni rakam uydurma, vergi hesabı yapma.',
      'YALNIZ şu JSON nesnesini yaz, başka hiçbir şey yazma: {"ik":"İK\'nın 1-3 cümlelik yanıtı","not":"adaya tek cümlelik koçluk notu","bitti":true|false}',
      g ? `Görüşme:\n${g}` : 'Görüşmeyi sen başlat: teklifi kısaca yinele ve adayın düşüncesini sor.'].join('\n\n');
  }
  // Modelin yazdığı her şey veridir: yalnız beklenen alanlar, türü ve uzunluğuyla alınır
  function provaCoz(metin) {
    const s = String(metin || ''); const a = s.indexOf('{'); const b = s.lastIndexOf('}'); if (a < 0 || b <= a || s.length > 20000) throw new Error('Model beklenen biçimde yanıt vermedi; yeniden dene.');
    let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { throw new Error('Model beklenen biçimde yanıt vermedi; yeniden dene.'); }
    const ik = met(j && j.ik, PROVA.yanit); if (!ik) throw new Error('Model boş yanıt verdi; yeniden dene.'); return { ik, not: met(j.not, 240), bitti: j.bitti === true };
  }
  return { AY, TUR, EN_COK, IKRAMIYE, PROVA, temiz, ayarTemiz, ekranAyari, varsayilanYil, yillar, kaydet, tutarOku, hesapla, karsilastir, gereken, esdegerMaas, pazarlik, planMetni, excelBelge, grafik, sgkMatrahi, provaIstemi, provaCoz };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.TEKLIF && document.getElementById('provaPanel')) (() => {
  const T = window.TEKLIF; const M = window.MODUL; const { el, dugme } = M; const O = window.FISORTAK; const para = O.para; let kok = null; let acik = ''; let secili = ''; let prova = null; // prova: { id, gecmis: [{ kim, metin }], mesgul, bitti }
  const liste = () => { const l = store.get('teklifler', null); return Array.isArray(l) ? l : []; }; const bugun = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); /* Türkiye saati */ const ayar = () => T.ekranAyari(store.get('teklifAyar', null), bugun()); const provaAcik = () => store.get('pazarlikProva', false) === true;
  const sayiYaz = (v) => (v ? para(v).replace(/,00$/, '') : '');

  function ayarFormu() {
    const a = ayar(); const f = el('div', 'st-form'); const yaz = (k) => (v) => { const a0 = ayar(); store.set('teklifAyar', { ...T.ayarTemiz({ ...a0, [k]: v }), yilElle: k === 'yil' ? Number(v) !== T.varsayilanYil(bugun()) : a0.yilElle }); /* açılış yılına dönülürse işaret kalkar: ekran sonraki yıl yine takvimi izler */ prova = null; M.tazele(kok, ciz); }; // kurulum ertelenir: Tab ile geçilen kutu ve basılan düğme yerinde kalır
    M.sec(f, 'Yıl', T.yillar(bugun()).map((y) => [String(y), String(y)]), String(a.yil), yaz('yil')); M.sec(f, 'İşe başlama ayı', T.AY.map((ad, i) => [String(i + 1), ad]), String(a.bas), yaz('bas'));
    M.girdi(f, 'Mevcut aylık net (TL)', sayiYaz(a.mevcut), { sayi: true, ipucu: 'isteğe bağlı', degisti: yaz('mevcut') }); M.girdi(f, 'Hedef aylık net (TL)', sayiYaz(a.hedef), { sayi: true, ipucu: 'boşsa teklif + %10', degisti: yaz('hedef') }); M.girdi(f, 'Alt sınır net (TL)', sayiYaz(a.alt), { sayi: true, ipucu: 'boşsa teklifin neti', degisti: yaz('alt') });
    M.girdi(f, 'Devreden vergi matrahı (TL)', sayiYaz(a.devir), { sayi: true, ipucu: '0', not: 'Yıl içinde iş değiştiriyorsan önceki işyerindeki kümülatif gelir vergisi matrahın.', degisti: yaz('devir') }); return f;
  }
  function form(x) {
    const k = el('div', 'st-kart'); const f = el('div', 'st-form'); const g = {}; const y = (a, ad, o) => { g[a] = M.girdi(f, ad, typeof x[a] === 'number' ? sayiYaz(x[a]) : x[a] || '', o); };
    y('ad', 'Şirket / teklif adı'); g.tur = M.sec(f, 'Tutarlar', Object.entries(T.TUR), x.tur || 'brut'); y('maas', 'Aylık maaş (TL)', { sayi: true }); g.maasSayisi = M.sec(f, 'Yılda kaç maaş', [12, 13, 14, 15, 16].map((n) => [String(n), n === 12 ? '12 (ikramiye yok)' : `${n} maaş`]), String(x.maasSayisi || 12));
    y('prim', 'Yıllık prim (TL)', { sayi: true, ipucu: '0' }); g.primAy = M.sec(f, 'Prim ayı', T.AY.map((ad, i) => [String(i + 1), ad]), String(x.primAy || 3)); y('imza', 'İşe giriş primi (TL)', { sayi: true, ipucu: '0' });
    y('yanAylik', 'Aylık yan haklar (TL)', { sayi: true, ipucu: '0', not: 'Yemek kartı, yol, internet: eline geçen değer.' }); y('yanYillik', 'Yıllık yan haklar (TL)', { sayi: true, ipucu: '0', not: 'Özel sağlık sigortası, BES katkısı.' });
    g.uzaktan = M.sec(f, 'Uzaktan çalışma', [0, 1, 2, 3, 4, 5].map((n) => [String(n), n ? `Haftada ${n} gün` : 'Yok']), String(x.uzaktan || 0)); y('not', 'Not', { tip: 'uzun' });
    const r = el('div', 'row'); r.append(dugme('Teklifi Kaydet', 'primary', () => { try { store.set('teklifler', T.kaydet(liste(), { id: x.id || M.kimlik('t'), ...Object.fromEntries(Object.entries(g).map(([a, i]) => [a, i.value])) }, Date.now())); } catch (e) { return showToast(e.message, 'err'); } acik = ''; prova = null; ciz(); return showToast('Teklif kaydedildi.', 'ok'); }), dugme('Kapat', '', () => { acik = ''; ciz(); return true; }));
    if (x.id) { const s = el('button', 'warn', 'Teklifi Sil'); s.type = 'button'; armConfirm(s, 'Teklifi Sil', () => { store.set('teklifler', liste().filter((z) => z.id !== x.id)); acik = ''; if (secili === x.id) { secili = ''; prova = null; } ciz(); }); r.append(s); } k.append(f, r); return k;
  }
  // Başvuru panosunda "Teklif" aşamasında olup tutarı okunabilen ve henüz eklenmemiş kayıtlar
  const adaylar = () => { const var_ = new Set(liste().map((t) => O.fold(t.ad))); const l = store.get('basvurular', null); return (Array.isArray(l) ? l : []).filter((b) => b && b.asama === 'teklif' && b.sirket && !var_.has(O.fold(b.sirket))).map((b) => ({ b, o: T.tutarOku(b.teklif) })).filter((x) => x.o); };
  function basvurudanAl() {
    let l = liste(); let n = 0; for (const { b, o } of adaylar()) { try { l = T.kaydet(l, { id: M.kimlik('t'), ad: b.sirket, tur: o.tur, maas: o.maas, not: b.pozisyon || '' }, Date.now()); n++; } catch (e) { showToast(e.message, 'err'); break; } }
    if (!n) return false; store.set('teklifler', l); ciz(); return showToast(`${n} teklif başvuru panosundan alındı; prim ve yan hakları "Teklifi Düzenle" ile tamamla.`, 'ok');
  }

  /* ---------- Pazarlık planı ve isteğe bağlı model provası ---------- */
  function provaKutusu(k, pz) {
    if (!provaAcik()) { k.append(el('div', 'hint', 'Model destekli pazarlık provası kapalı. Ayarlar → Prova ve hız → "Pazarlık provası" ile açılır; her tur bir Gemini isteğidir.')); return; }
    const d = el('div', 'tk-liste-tek'); const p = prova && prova.id === pz.teklif.id ? prova : null; if (p) p.gecmis.forEach((m) => { const s = el('div', m.kim === 'ik' ? 'pz-ik' : 'pz-aday'); s.append(el('b', '', m.kim === 'ik' ? 'İK: ' : 'Sen: '), m.metin); d.append(s); if (m.not) d.append(el('div', 'hint', `Koç: ${m.not}`)); }); k.append(el('div', 'st-alt', 'Pazarlık provası (model İK rolünde)'), d);
    const sor = async (cevap) => {
      if (isListening || isStarting) return showToast('Prova için önce Dinlemeyi durdur.', 'info') && false; if (!store.get('gmKey', '')) return showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err');
      const o = prova && prova.id === pz.teklif.id ? prova : (prova = { id: pz.teklif.id, gecmis: [], mesgul: false, bitti: false }); if (o.mesgul) return false; if (cevap) o.gecmis.push({ kim: 'aday', metin: cevap.slice(0, T.PROVA.cevap) }); o.mesgul = true; ciz();
      try { const y = T.provaCoz((await geminiGenerateText({ timeoutMs: 30000, background: true, raw: true, body: { contents: [{ role: 'user', parts: [{ text: T.provaIstemi(pz, o.gecmis, $('lang') && $('lang').value === 'en') }] }], generationConfig: { maxOutputTokens: 500, temperature: 0.7 } } })).text); o.gecmis.push({ kim: 'ik', metin: y.ik, not: y.not }); o.bitti = y.bitti || o.gecmis.filter((m) => m.kim === 'aday').length >= T.PROVA.tur; return true; } catch (e) { if (cevap) o.gecmis.pop(); return showToast(`Prova yanıtı alınamadı: ${M.hataMetni(e)}`, 'err'); } finally { o.mesgul = false; ciz(); }
    };
    if (!p) { k.append(dugme('Provayı Başlat', 'primary', () => sor(''))); return; } if (p.mesgul) { k.append(el('div', 'hint', 'İK yanıtı bekleniyor...')); return; }
    if (p.bitti) { k.append(el('div', 'st-rozet ok', '✓ Prova bitti. Koç notlarını oku; yeniden denemek için "Provayı Sıfırla"ya bas.')); } else { const t = el('textarea'); t.rows = 2; t.placeholder = 'Cevabını yaz (yukarıdaki cümleleri kullanabilirsin)...'; t.className = 'pz-cevap'; k.append(t, dugme('Cevabı İK’ya Gönder', 'primary', () => { const v = t.value.trim(); if (!v) return showToast('Önce cevabını yaz.', 'info') && false; return sor(v); })); }
    k.append(dugme('Provayı Sıfırla', '', () => { prova = null; ciz(); return true; }));
  }
  function pazarlikKarti(x) {
    const k = el('div', 'st-kart'); let pz; try { pz = T.pazarlik(x, ayar()); } catch (e) { const h = el('div', 'fis-hata'); h.append(el('b', '', 'Pazarlık planı kurulamadı: '), e.message); k.append(h); return k; }
    const u = el('div', 'st-ust'); u.append(el('b', '', `Pazarlık planı: ${x.ad}`), el('span', '', `${pz.ay} ay · teklifin ortalama neti ${para(pz.teklifNet)} TL${pz.artis !== null ? ` · mevcuda göre %${pz.artis.toLocaleString('tr-TR')}` : ''}`)); k.append(u);
    pz.uyari.forEach((m) => M.rozet(k, false, m));
    k.append(M.tabloCiz({ ad: 'Rakamlar', sutunlar: [{ ad: 'Seviye', tur: 'metin' }, { ad: 'Aylık ort. net', tur: 'tl' }, { ad: `Gereken aylık maaş (${pz.seviye[0].birim})`, tur: 'tl' }, { ad: 'Mevcuda göre', tur: 'metin' }], satirlar: pz.seviye.map((s) => [s.ad, s.net, s.maas, s.artis === null ? '' : `%${s.artis.toLocaleString('tr-TR')}`]) }));
    if (pz.takas.length) k.append(M.tabloCiz({ ad: 'Maaş bandı sabitse aynı farkı kapatan seçenekler', sutunlar: [{ ad: 'Seçenek', tur: 'metin' }, { ad: 'Tutar', tur: 'tl' }, { ad: 'Birim', tur: 'metin' }, { ad: 'Not', tur: 'metin' }], satirlar: pz.takas.map((y) => [y.ad, y.tutar, y.birim, y.aciklama]) }));
    const c = el('div', 'pz-cumle'); [...pz.cumle.tr, ...pz.cumle.en].forEach((m) => c.append(el('div', '', m))); k.append(el('div', 'st-alt', 'Hazır cümleler'), c);
    k.append(dugme('Planı Kopyala', '', () => M.kopyala(T.planMetni(pz), 'Pazarlık planı panoya kopyalandı.'))); provaKutusu(k, pz); return k;
  }

  function ciz() {
    if (!kok) return; kok.textContent = ''; const l = liste(); const a = ayar();
    kok.append(el('div', 'hint', 'Teklifleri ay ay bordroyla karşılaştırır: SGK tavanı, kümülatif vergi dilimi ve asgari ücret istisnası her ay ayrı hesaplanır. Hesap bu cihazda yapılır; yan haklar yazdığın tutarla sayılır.'), ayarFormu());
    const r = el('div', 'row'); r.append(dugme('Yeni Teklif', 'primary', () => { acik = 'yeni'; ciz(); return true; })); if (adaylar().length) r.append(dugme('Başvurulardan Al', '', basvurudanAl)); kok.append(r); if (acik === 'yeni') kok.append(form({}));
    if (!l.length) { kok.append(el('div', 'bos', 'Henüz teklif yok. "Yeni Teklif" ile en az iki teklif ekle ya da mevcut maaşını ilk teklif olarak yaz.')); return; }
    const k = T.karsilastir(l, a); if (k.hata.length) { const h = el('div', 'fis-hata'); h.setAttribute('role', 'alert'); h.append(el('b', '', 'Hesaplanamayan teklif:')); const ul = el('ul'); k.hata.forEach((x) => ul.append(el('li', '', x.mesaj))); h.append(ul); kok.append(h); }
    if (k.enIyi) {
      const e = k.enIyi; kok.append(M.ozet([['En yüksek paket', e.teklif.ad, 'ms-net'], ['Yıllık paket', e.ozet.paket, 'ms-iyi'], ['Aylık ortalama net', e.ozet.netOrt], ['İşverene maliyet', e.ozet.isveren]]));
      kok.append(M.tabloCiz({ ad: `${a.yil} · ${T.AY[a.bas - 1]}–Aralık (${e.ozet.ay} ay)`, sutunlar: [{ ad: 'Teklif', tur: 'metin' }, { ad: 'Aylık maaş', tur: 'tl' }, { ad: 'Ort. net', tur: 'tl' }, { ad: 'İlk ay net', tur: 'tl' }, { ad: 'Son ay net', tur: 'tl' }, { ad: 'Yıllık net', tur: 'tl' }, { ad: 'Yan haklar', tur: 'tl' }, { ad: 'Yıllık paket', tur: 'tl' }, { ad: 'En iyiye fark', tur: 'tl' }],
        satirlar: k.satirlar.map((x) => [`${x.teklif.ad}${x.teklif.tur === 'net' ? ' (net)' : ''}`, x.teklif.maas, x.ozet.netOrt, x.ozet.ilkNet, x.ozet.sonNet, x.ozet.net, x.ozet.yan, x.ozet.paket, x.fark]) }));
      const gv = T.grafik(k); const g = gv && window.GRAFIK ? window.GRAFIK.ciz(gv) : null; if (g) kok.append(g);
      kok.append(dugme('Karşılaştırma (.xlsx)', 'teal', (o) => M.indir('xlsx-write', T.excelBelge(k), o.currentTarget)));
      if (a.bas > 1) kok.append(el('div', 'hint', 'Başlangıç ayı Ocak olmadığı için yalnız kalan aylar hesaplandı; prim ayı başlangıçtan önceyse o yıl prim sayılmaz.'));
    }
    const g = el('div', 'tk-liste'); l.forEach((x) => {
      if (acik === x.id) { g.append(form(x)); return; } const c = el('article', 'tk-kalem'); const u = el('div', 'tk-ust'); u.append(el('b', '', x.ad), el('span', 'ms-durum', x.tur === 'net' ? 'Net' : 'Brüt')); c.append(u);
      c.append(el('div', 'hint', [`${para(x.maas)} TL × ${x.maasSayisi}`, x.prim && `prim ${para(x.prim)}`, x.imza && `giriş primi ${para(x.imza)}`, x.yanAylik && `yan hak ${para(x.yanAylik)}/ay`, x.yanYillik && `${para(x.yanYillik)}/yıl`, x.uzaktan && `uzaktan ${x.uzaktan} gün`].filter(Boolean).join(' · '))); if (x.not) c.append(el('div', 'bv-not', x.not.slice(0, 160)));
      const s = el('div', 'row'); s.append(dugme('Pazarlık Planı', secili === x.id ? 'auto-on' : 'primary', () => { secili = secili === x.id ? '' : x.id; ciz(); return true; }), dugme('Teklifi Düzenle', '', () => { acik = x.id; ciz(); return true; })); c.append(s); g.append(c);
    }); kok.append(g);
    const sec = l.find((x) => x.id === secili); if (sec) kok.append(pazarlikKarti(sec));
  }
  M.altSekme('prova', 'teklif', 'Teklif', (k) => { kok = k; ciz(); }, ciz);
  // Ayarlar'daki anahtar: model destekli pazarlık provası (varsayılan kapalı; her tur bir Gemini isteği)
  const chk = document.getElementById('pazarlikChk'); if (chk) { chk.checked = provaAcik(); chk.addEventListener('change', () => { store.set('pazarlikProva', !!chk.checked); prova = null; ciz(); }); }
  window.TEKLIF_CIZ = ciz;
})();
