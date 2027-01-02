/* ============================================================
 * Copilot PRO — Onaylı mevzuat güncellemeleri (mevzuat-override.json)
 * Kurulu uygulamanın dosyaları salt okunurdur (app.asar). Kullanıcının onayladığı yeni tutarlar bu yüzden kullanıcı klasöründeki dosyada durur;
 * had tablosu (tr_muhasebe_2026.js → HADLER) her açılışta önce bu dosyayı yerleşik değerlerin üzerine birleştirir.
 *   Dosya: { sema, guncelleme, kayitlar: [{ anahtar, deger, baslangic, bitis, kaynak, url, onay, temel, parca? }] }
 *   - Dosya ya bütünüyle geçerlidir ya da hiç kullanılmaz: yarısı uygulanmış mevzuat, eski mevzuattan daha tehlikelidir.
 *   - Tür ve mantık sınırı tablonun kendisinden çıkar: yeni değer, o kalemin kesinleşmiş son değeriyle aynı biçimde olmalıdır.
 *   - temel: onay anındaki yerleşik değer. Uygulamanın yeni sürümü o kalemi güncellediyse onay eskimiştir, o kayıt atlanır.
 *   - parca: sonraki bir onayın böldüğü eski onayın kalan günleri (true); yeni bir karar sayılmaz.
 *   - Bir güne birden çok onay düşüyorsa en geç başlayanı geçerlidir; süresi bitince öncekine dönülür. Yerleşik tablonun ileri tarihli kaydı yerinde kalır.
 *     Bir satırı onaylamak yalnız gösterdiği günleri değiştirir: eski onayların yeri dosya yazılırken düzenlenir (main/mevzuat_denetim.js, ekle).
 *   - 2026 kayıtları değişmez. Metin kuralları ve oranı fiş şablonlarına gömülü kalemler bu yolla değiştirilemez (kilit).
 * Saf işlevler: ana süreç (main/mevzuat_denetim.js) yazmadan önce, sayfa da açılışta aynı denetimden geçirir. Telefonda dosya yoktur.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MEVZUAT_OVERRIDE = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SEMA = 1; const ILK_GUN = '2027-01-01';
  const EN_COK = { metin: 500000, kayit: 300, ileri: 400, bitis: '2099-12-31' }; // ileri: önerinin yürürlük günü denetimden en çok bu kadar gün sonra olabilir; bitis: bu gün ve sonrası bitiş günü değildir, "süresiz" demektir

  /* ---------- Yardımcılar ---------- */
  const gunMu = (s) => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(`${s}T00:00:00Z`); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s; };
  const gunEkle = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const gunTr = (s) => (gunMu(s) ? s.split('-').reverse().join('.') : '');
  const duz = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const sahip = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const r2 = (x) => Math.round((x + 1e-9) * 100) / 100;
  // Alan sırasından bağımsız karşılaştırma
  const ozet = (x) => JSON.stringify(x === undefined ? null : x, (k, v) => (duz(v) ? Object.fromEntries(Object.keys(v).sort().map((a) => [a, v[a]])) : v));
  const esit = (a, b) => ozet(a) === ozet(b);
  const gecerli = (kayit, gun) => kayit.find((x) => gun >= x.baslangic && (!x.bitis || gun <= x.bitis)) || null;
  const kesinDeger = (hadler, anahtar, gun) => { const k = sahip(hadler, anahtar) ? gecerli(hadler[anahtar].kayit, gun) : null; return k && k.durum === 'kesin' ? k.deger : null; };

  /* ---------- Hangi kalem değiştirilebilir ---------- */
  const KILITLI = Object.freeze({
    'kdv.oranlar': 'hesap kodları (191.20, 391.20) ve fiş şablonları bu orana bağlı', 'kdv.sorumlu': 'fiş şablonları bu orana bağlı', 'binek.kkeg': 'fiş açıklamaları %30 oranına göre yazılı',
    'sgk.imalatPuan': 'bordro ve teklif şablonlarının teşvik seçenekleri bu puana göre yazılı', 'sgk.genelPuan': 'bordro ve teklif şablonlarının teşvik seçenekleri bu puana göre yazılı'
  });
  const SIFIR = new Set(['vuk.earsiv', 'kv.ihracatPuan', 'stopaj.karPayi', 'konaklama', 'dhv', 'ibkb.satis']); // 0 burada anlamlıdır: sınır, indirim ya da vergi kalktı
  const sayisal = (x) => typeof x === 'number' || (Array.isArray(x) ? x.length > 0 && x.every(sayisal) : duz(x) && Object.values(x).every(sayisal));
  // Yeni değerin karşılaştırılacağı örnek: o güne kadarki son kesin değer; hiç yoksa tablodaki sayısal öneri
  function ornek(h, gun) {
    const l = h.kayit.filter((x) => x.durum === 'kesin' && x.deger !== 0); const once = l.filter((x) => x.baslangic <= gun); const k = once[once.length - 1] || l[0];
    if (k) return k.deger; const o = h.kayit.find((x) => typeof x.oneri === 'number'); return o ? o.oneri : null;
  }
  // Değiştirilemiyorsa nedeni, değiştirilebiliyorsa boş metin
  const kilit = (anahtar, h) => (sahip(KILITLI, anahtar) ? KILITLI[anahtar] : sayisal(ornek(h, '9999-12-31')) ? '' : 'değeri sayı değil, kural metni');

  /* ---------- Birim ve yazım ---------- */
  const BIRIM = { TL: { enCok: 1e12, kat: [0.4, 4], olagan: [1, 1.6] }, '%': { enCok: 60, kat: [0.2, 5], olagan: [0.67, 1.5] }, puan: { enCok: 100, kat: [0.2, 5], olagan: [0.67, 1.5] }, binde: { enCok: 100, kat: [0.2, 5], olagan: [0.67, 1.5] } };
  const SINIR = { 'vuk.ydo': { enCok: 500 }, 'ibkb.satis': { enCok: 100 }, 'vuk.tevsik': { kat: [0.2, 10] } }; // ilk ikisi vergi oranı değildir (yeniden değerleme 2022'de %122,93 oldu); üçüncüsü her yıl artmaz, arttığında çok artar
  const anaBirim = (h) => (sahip(BIRIM, h.birim) ? h.birim : 'TL'); // "dilim" ve "had" biriminde tutarlar TL'dir
  const oranBirimi = (anahtar) => (anahtar === 'dkv' ? 'binde' : '%'); // [tutar, oran] çiftinin ikinci sayısı
  const alanBirimi = (h, alan) => (['veraset', 'ivazsiz'].includes(alan) ? '%' : anaBirim(h));
  const ALAN = { alis: 'alış', satis: 'satış', hizmet: 'hizmet', konaklama: 'konaklama', yeme: 'yeme-içme', deniz: 'deniz turizmi', acente: 'seyahat acentesi', sanayi: 'sanayi', diger: 'diğer', bahis: 'bahis', at: 'at yarışı', dilim: 'dilim sınırları', veraset: 'veraset oranları', ivazsiz: 'ivazsız intikal oranları', cocukEs: 'çocuk ve eş istisnası', tekEs: 'eş istisnası (çocuk yoksa)', ivazsizIstisna: 'ivazsız intikal istisnası' };
  const alanAdi = (a) => (sahip(ALAN, a) ? ALAN[a] : a);
  const sayiMetni = (n, birim) => { const s = n.toLocaleString('tr-TR', { minimumFractionDigits: birim === 'TL' && !Number.isInteger(n) ? 2 : 0, maximumFractionDigits: 2 }); return birim === 'TL' ? `${s} TL` : birim === '%' ? `%${s}` : birim === 'binde' ? `binde ${s}` : `${s} puan`; };
  // Değerin tamamı, okunur biçimde (fark listesi): tarife ve çok alanlı hadler de açık yazılır
  function degerMetni(anahtar, h, v) {
    if (v === null || v === undefined) return 'tutarı işlenmedi'; if (!sayisal(v)) return typeof v === 'string' ? v : 'kural metni';
    if (typeof v === 'number') return sayiMetni(v, anaBirim(h));
    if (Array.isArray(v) && Array.isArray(v[0])) {
      const o = oranBirimi(anahtar); if (v[0][0] !== 0) return v.map(([t, x]) => `${sayiMetni(t, 'TL')} üzeri ${sayiMetni(x, o)}`).join('; ');
      return v.map(([, x], i) => (v[i + 1] ? `${sayiMetni(v[i + 1][0], 'TL')}'ye kadar ${sayiMetni(x, o)}` : `üzeri ${sayiMetni(x, o)}`)).join('; ');
    }
    if (Array.isArray(v)) return v.map((x) => sayiMetni(x, anaBirim(h))).join(', ');
    return Object.keys(v).map((a) => `${alanAdi(a)} ${[].concat(v[a]).map((x) => sayiMetni(x, alanBirimi(h, a))).join(', ')}`).join('; ');
  }

  // Denetim isteminde kalemin birimi (main/mevzuat_denetim.js): tek sayı, [alt sınır, oran] çiftleri ya da alan adlı değer
  function birimMetni(anahtar, h) {
    const ad = (b) => (b === '%' ? 'yüzde' : b); const o = ornek(h, '9999-12-31');
    if (Array.isArray(o) && Array.isArray(o[0])) return `[alt sınır TL, oran ${ad(oranBirimi(anahtar))}] çiftleri`;
    return duz(o) ? Object.keys(o).map((a) => `${a}: ${ad(alanBirimi(h, a))}`).join(', ') : ad(anaBirim(h));
  }
  // Değerin içindeki bütün sayılar ve birimleri: resmî sayfanın metninde bunlar aranır
  function sayilar(anahtar, h, v) {
    if (typeof v === 'number') return [{ n: v, birim: anaBirim(h) }];
    if (Array.isArray(v)) return v.flatMap((x) => (Array.isArray(x) ? [{ n: x[0], birim: 'TL' }, { n: x[1], birim: oranBirimi(anahtar) }] : [{ n: x, birim: anaBirim(h) }]));
    return Object.keys(v).flatMap((a) => [].concat(v[a]).map((n) => ({ n, birim: alanBirimi(h, a) })));
  }

  /* ---------- Tür ve mantık denetimi ---------- */
  const turAdi = (v) => (v === null || v === undefined ? 'boş değer' : typeof v === 'string' ? 'metin' : typeof v === 'number' ? 'geçersiz sayı' : typeof v === 'boolean' ? 'doğru/yanlış değeri' : Array.isArray(v) ? 'liste' : 'nesne');
  // → { hata, uyari, deger }: hata doluysa değer kullanılamaz; uyari yalnız dikkat çeker (kararı kullanıcı verir)
  function degerDenetle(anahtar, h, deger, gun) {
    const olagan = [];
    const sayi = (ad, v, r, birim) => {
      const b = { ...BIRIM[birim], ...(sahip(SINIR, anahtar) ? SINIR[anahtar] : {}) }; if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${ad}: sayı olmalı, ${turAdi(v)} geldi.`);
      if (v < 0 || (v === 0 && !SIFIR.has(anahtar))) throw new Error(`${ad}: sıfırdan büyük olmalı.`); if (v === 0) { olagan.push(`${ad} sıfırlanıyor`); return 0; }
      if (v > b.enCok) throw new Error(`${ad}: ${sayiMetni(v, birim)} olamaz.`); if (Number(v.toFixed(2)) !== v) throw new Error(`${ad}: en çok iki ondalık basamak olabilir.`);
      if (v < r * b.kat[0] || v > r * b.kat[1]) throw new Error(`${ad}: ${sayiMetni(v, birim)}, önceki ${sayiMetni(r, birim)} yanında mantıksız.`);
      if (v < r * b.olagan[0] || v > r * b.olagan[1]) olagan.push(`${ad} ${sayiMetni(r, birim)} iken ${sayiMetni(v, birim)}`); return v;
    };
    const artan = (ad, l) => { if (l.some((x, i) => i > 0 && x <= l[i - 1])) throw new Error(`${ad}: küçükten büyüğe sıralı olmalı.`); return l; };
    const boy = (ad, v, r) => { if (!Array.isArray(v)) throw new Error(`${ad}: liste olmalı, ${turAdi(v)} geldi.`); if (v.length !== r.length) throw new Error(`${ad}: ${r.length} basamak olmalı, ${v.length} geldi.`); };
    const gez = (ad, v, r, birim) => {
      if (typeof r === 'number') return sayi(ad, v, r, birim);
      if (Array.isArray(r) && Array.isArray(r[0])) {
        boy(ad, v, r); const l = v.map((x, i) => {
          boy(`${ad}, ${i + 1}. basamak`, x, r[i]); if (r[i][0] === 0 && x[0] !== 0) throw new Error(`${ad}: ilk basamak 0'dan başlamalı.`);
          return [r[i][0] === 0 ? 0 : sayi(`${i + 1}. basamak tutarı`, x[0], r[i][0], 'TL'), sayi(`${i + 1}. basamak oranı`, x[1], r[i][1], oranBirimi(anahtar))];
        });
        artan(`${ad}, tutarlar`, l.map((x) => x[0])); artan(`${ad}, oranlar`, l.map((x) => x[1])); return l;
      }
      if (Array.isArray(r)) { boy(ad, v, r); return artan(ad, v.map((x, i) => sayi(`${ad}, ${i + 1}. sayı`, x, r[i], birim))); }
      if (!duz(v)) throw new Error(`${ad}: alanlı değer olmalı, ${turAdi(v)} geldi.`); const alanlar = Object.keys(r);
      if (Object.keys(v).length !== alanlar.length || !alanlar.every((a) => sahip(v, a))) throw new Error(`${ad}: alanlar ${alanlar.map(alanAdi).join(', ')} olmalı.`);
      return Object.fromEntries(alanlar.map((a) => [a, gez(alanAdi(a), v[a], r[a], alanBirimi(h, a))]));
    };
    try {
      const neden = kilit(anahtar, h); if (neden) throw new Error(`${h.ad} bu yolla değiştirilemez: ${neden}.`);
      const v = gez(h.ad, deger, ornek(h, gun), anaBirim(h)); return { hata: '', uyari: olagan.length ? `Olağan dışı değişim: ${olagan.slice(0, 2).join('; ')}. Resmî metni açıp kontrol et.` : '', deger: v };
    } catch (e) { return { hata: e.message, uyari: '', deger: null }; }
  }

  /* ---------- Birlikte değişen kalemler ---------- */
  const yakin = (a, b) => Math.abs(a - b) < 0.011; // kuruş yuvarlaması
  const ILISKI = [
    { ad: 'Asgari ücret ve SGK sınırları', kalem: ['ucret.brut', 'ucret.net', 'ucret.gunluk', 'sgk.taban', 'sgk.tavan'], bak: ([brut, net, gunluk, taban, tavan]) => (!yakin(net, brut * 0.85) ? 'net ücret brütün %85\'i değil' : !yakin(gunluk, brut / 30) ? 'günlük ücret brütün 30\'da biri değil' : !yakin(taban, brut) ? 'SGK tabanı brüt ücrete eşit değil' : tavan < brut * 5 || tavan > brut * 15 ? 'SGK tavanı brüt ücretle orantısız' : '') },
    { ad: 'Gelir vergisi tarifeleri', kalem: ['gv.tarife', 'gv.tarifeUcret'], bak: ([genel, ucret]) => (genel.some((x, i) => x[1] !== ucret[i][1]) ? 'iki tarifenin oranları farklı' : genel.some((x, i) => (i === 3 ? ucret[i][0] < x[0] : ucret[i][0] !== x[0])) ? 'iki tarifenin dilim sınırları uyuşmuyor' : '') }, // GVK md. 103: ücrette yalnız üçüncü dilim daha geniştir
    { ad: 'Fatura sınırı ve KDV tevkifat alt sınırı', kalem: ['vuk.fatura', 'kdv.tevkifatAlt'], bak: ([fatura, tevkifat]) => (fatura === tevkifat ? '' : 'tevkifat alt sınırı VUK md. 232 haddine eşit değil') }
  ];
  const GRUP = ILISKI.map(({ ad, kalem }) => ({ ad, kalem }));
  // Mevzuatta başka bir kalemden hesaplanan tutarlar
  const TURET = [
    { anahtar: 'ucret.net', kok: 'ucret.brut', ad: 'brüt ücretten %14 SGK ve %1 işsizlik payı düşüldü', hesap: (b) => r2(b * 0.85) }, { anahtar: 'ucret.gunluk', kok: 'ucret.brut', ad: 'brüt ücret ÷ 30', hesap: (b) => r2(b / 30) },
    { anahtar: 'sgk.taban', kok: 'ucret.brut', ad: 'brüt ücrete eşit', hesap: (b) => b }, { anahtar: 'sgk.tavan', kok: 'ucret.brut', ad: 'brüt ücret × 9 (5510 md. 82)', hesap: (b) => r2(b * 9) },
    { anahtar: 'kdv.tevkifatAlt', kok: 'vuk.fatura', ad: 'VUK md. 232 haddine eşit', hesap: (b) => b }
  ];
  // Birlikte değişmesi gereken kalemlerden biri tek başına değişmişse nedeni; uyumluysa boş metin
  function iliskiHatasi(hadler) {
    for (const g of ILISKI) {
      if (!g.kalem.every((k) => sahip(hadler, k))) continue;
      const gunler = [...new Set(g.kalem.flatMap((k) => hadler[k].kayit.flatMap((x) => (x.bitis ? [x.baslangic, gunEkle(x.bitis, 1)] : [x.baslangic]))))].filter((t) => t >= ILK_GUN);
      for (const gun of gunler) {
        const d = g.kalem.map((k) => kesinDeger(hadler, k, gun)); const bos = d.filter((x) => x === null).length; if (bos === d.length) continue;
        const s = bos ? `${g.kalem.filter((_, i) => d[i] === null).map((k) => hadler[k].ad).join(', ')} eksik` : g.bak(d); if (s) return `${g.ad} ${gunTr(gun)} günü uyuşmuyor: ${s}. Bu kalemler birlikte değişir.`;
      }
    }
    return '';
  }

  /* ---------- Birleştirme ---------- */
  // Onay, yerleşik tablonun ileri tarihli kaydının üzerine binmez: ondan önceki gün biter
  const sinirla = (yerlesik, baslangic, bitis) => { const s = yerlesik.find((x) => x.baslangic > baslangic); return s && (!bitis || bitis >= s.baslangic) ? gunEkle(s.baslangic, -1) : bitis; };
  // Kaydın, verilen aralığın dışında kalan parçaları (en çok iki)
  function disinda(x, baslangic, bitis) {
    const parca = (ek) => { const y = { ...x, ...ek }; y.yil = Number(y.baslangic.slice(0, 4)); return y; }; const l = [];
    if (x.baslangic < baslangic) l.push(x.bitis && x.bitis < baslangic ? x : parca({ bitis: gunEkle(baslangic, -1) }));
    if (bitis && (!x.bitis || x.bitis > bitis)) l.push(x.baslangic > bitis ? x : parca({ baslangic: gunEkle(bitis, 1) }));
    return l;
  }
  // Kaydı tarih sıralı, çakışmayan listeye yerleştirir: aralığına düşen bütün kayıtlar kesilir, süresi bitince öncekiler geri gelir.
  // Sınır yalnız yerleşik listeden alınır: önceki bir onayın bitişinde geri gelen eski değer, ileri tarihli bir karar değildir
  function yerlestir(kayit, r, yerlesik) {
    const bitis = sinirla(yerlesik, r.baslangic, r.bitis); const l = kayit.flatMap((x) => disinda(x, r.baslangic, bitis));
    // ilk, asil: onayın kendi ilk ve son günü. Araya giren süreli bir onay bitince geri gelen parçanın baslangic'ı daha geç, sonraki bir onayın kestiği parçanın bitis'i daha erkendir
    l.push({ deger: r.deger, yil: Number(r.baslangic.slice(0, 4)), baslangic: r.baslangic, bitis, durum: 'kesin', kaynak: `${r.kaynak} · onaylı güncelleme`, onayli: true, ilk: r.baslangic, asil: bitis, parca: r.parca === true }); return l.sort((a, b) => (a.baslangic < b.baslangic ? -1 : 1));
  }
  // Bitiş günü verilmemişse yerleşik tablodaki günün kaydıyla birlikte biter. Kayıt yoksa yıllık tutar yıl sonunda biter: sonraki yıla taşınmaz. h: yerleşik kalem
  // bilinen: değerin geçerli olduğu bilinen daha geç bir gün (kaynağa göre hâlâ sürüyorsa bugün). Kayda o gün bakılır: aradaki kaydın sonu bu değeri bitirmemiştir
  function bitisOner(h, baslangic, bitis, bilinen = '') {
    const gun = bilinen > baslangic ? bilinen : baslangic; const k = gecerli(h.kayit, gun); const son = h.kayit[h.kayit.length - 1];
    return sinirla(h.kayit, baslangic, bitis || (k ? k.bitis : son && son.bitis && son.bitis.endsWith('-12-31') ? `${gun.slice(0, 4)}-12-31` : null));
  }
  // → { hadler, uygulanan, atlanan, hata }. hata doluysa hiçbir kayıt uygulanmamıştır (hadler = yerleşik tablo)
  function birlestir(yerlesik, kayitlar) {
    try {
      const T = { ...yerlesik }; const uygulanan = []; const atlanan = [];
      [...kayitlar].sort((a, b) => (a.baslangic < b.baslangic ? -1 : a.baslangic > b.baslangic ? 1 : 0)).forEach((r) => {
        const h = sahip(T, r.anahtar) ? T[r.anahtar] : null; const ad = h ? h.ad : r.anahtar; const atla = (neden, tabloda = false) => { atlanan.push({ anahtar: r.anahtar, ad, baslangic: r.baslangic, onay: r.onay, neden, tabloda }); }; // tabloda: onaylanan değer artık uygulamanın kendi tablosunda, kayıp yok
        if (!h) { atla('uygulamanın bu sürümünde böyle bir kalem yok'); return; }
        const simdi = kesinDeger(yerlesik, r.anahtar, r.baslangic); if (!esit(simdi, r.temel)) { if (esit(simdi, r.deger)) atla('değer artık uygulamanın kendi tablosunda', true); else atla('uygulamanın yeni sürümü bu kalemi güncelledi'); return; }
        let d = degerDenetle(r.anahtar, h, r.deger, r.baslangic); if (d.hata) { const y = degerDenetle(r.anahtar, yerlesik[r.anahtar], r.deger, r.baslangic); if (y.hata) throw new Error(d.hata); d = y; } // önceki yanlış bir onay, doğru değeri mantıksız gösteremez
        T[r.anahtar] = { ...h, kayit: yerlestir(h.kayit, { ...r, deger: d.deger }, yerlesik[r.anahtar].kayit) }; uygulanan.push({ anahtar: r.anahtar, ad, metin: degerMetni(r.anahtar, h, d.deger), baslangic: r.baslangic, bitis: r.bitis, kaynak: r.kaynak, url: r.url, onay: r.onay });
      });
      const s = iliskiHatasi(T); if (s) throw new Error(s); return { hadler: T, uygulanan, atlanan, hata: '' };
    } catch (e) { return { hadler: yerlesik, uygulanan: [], atlanan: [], hata: e.message }; }
  }

  /* ---------- Dosya ---------- */
  const metinMi = (s, n) => typeof s === 'string' && s.trim().length > 0 && s.length <= n && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(s);
  function kayitOku(x, i) {
    const dur = (m) => { throw new Error(`${i + 1}. kayıt: ${m}.`); }; if (!duz(x)) dur('nesne olmalı'); if (!metinMi(x.anahtar, 60)) dur('"anahtar" yazılmamış');
    if (!gunMu(x.onay)) dur('"onay" günü geçersiz'); if (!gunMu(x.baslangic) || x.baslangic < ILK_GUN || x.baslangic > EN_COK.bitis) dur('"baslangic" günü geçersiz'); if (x.bitis !== null && (!gunMu(x.bitis) || x.bitis < x.baslangic || x.bitis >= EN_COK.bitis)) dur('"bitis" günü geçersiz');
    if (!metinMi(x.kaynak, 300)) dur('"kaynak" yazılmamış'); if (!metinMi(x.url, 600) || !x.url.startsWith('https://')) dur('"url" geçersiz'); if (!sahip(x, 'deger')) dur('"deger" yok'); if (!sahip(x, 'temel')) dur('"temel" yok');
    return { anahtar: x.anahtar, deger: x.deger, baslangic: x.baslangic, bitis: x.bitis, kaynak: x.kaynak, url: x.url, onay: x.onay, temel: x.temel, ...(x.parca === true ? { parca: true } : {}) };
  }
  // Dosya metni → { kayitlar, guncelleme, hata }. Değerler burada yalnız taşınır; türleri birlestir içinde tabloya göre denetlenir
  function coz(metin) {
    try {
      if (typeof metin !== 'string' || !metin.trim()) throw new Error('Dosya boş ya da okunamıyor.'); if (metin.length > EN_COK.metin) throw new Error('Dosya beklenenden büyük.');
      let j; try { j = JSON.parse(metin.replace(/^\uFEFF/, '')); } catch { throw new Error('JSON okunamadı.'); }
      if (!duz(j) || j.sema !== SEMA) throw new Error(`Şema sürümü ${SEMA} olmalı.`); if (!Array.isArray(j.kayitlar) || j.kayitlar.length > EN_COK.kayit) throw new Error('"kayitlar" listesi geçersiz.');
      const gor = new Set(); const kayitlar = j.kayitlar.map(kayitOku); kayitlar.forEach((k) => { const a = `${k.anahtar} ${k.baslangic}`; if (gor.has(a)) throw new Error(`${a}: aynı kalem ve gün iki kez yazılmış.`); gor.add(a); });
      return { kayitlar, guncelleme: gunMu(j.guncelleme) ? j.guncelleme : '', hata: '' };
    } catch (e) { return { kayitlar: [], guncelleme: '', hata: e.message }; }
  }
  const dosyaMetni = (kayitlar, gun) => `${JSON.stringify({ sema: SEMA, guncelleme: gun, kayitlar }, null, 2)}\n`;
  // Açılışta çağrılır ve hiçbir durumda fırlatmaz. metin null: dosya yok
  function yukle(yerlesik, metin) {
    const bos = { hadler: yerlesik, var: false, hata: '', guncelleme: '', uygulanan: [], atlanan: [] }; if (metin === null || metin === undefined) return bos;
    const d = coz(metin); return d.hata ? { ...bos, var: true, hata: d.hata } : { ...bos, ...birlestir(yerlesik, d.kayitlar), var: true, guncelleme: d.guncelleme };
  }
  // Dosyanın ham metni, sayfa açılırken ana süreçten eşzamanlı alınır (preload.js). Telefonda ve Node'da köprü yoktur: null
  function acilis(kok) { try { const f = kok && kok.copilot && kok.copilot.mevzuatOverrideSync; const m = typeof f === 'function' ? f() : null; return typeof m === 'string' ? m : null; } catch { return null; } }

  return { SEMA, ILK_GUN, EN_COK, GRUP, TURET, gunMu, gunEkle, gunTr, esit, sayisal, kilit, ornek, kesinDeger, degerMetni, birimMetni, sayilar, degerDenetle, iliskiHatasi, bitisOner, disinda, birlestir, coz, dosyaMetni, yukle, acilis };
}));
