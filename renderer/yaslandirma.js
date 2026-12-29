/* ============================================================
 * Copilot PRO — Alacak / borç yaşlandırma ve tahsilat önceliği (Stüdyo → Yaşlandırma; sesle: "yaşlandırma raporunu aç")
 * TAMAMEN YEREL: dosya bu cihazdan çıkmaz ve kaydedilmez; ağ ve yapay zekâ yok.
 *  • Girdi: cari hesap ekstresi / muavin ya da açık fatura listesi (.xlsx, .csv). Sütunlar başlıktan tanınır: Cari (ad ya da kod), Tarih, Vade,
 *    Belge No, Borç / Alacak ya da Tutar, varsa "Kalan / Açık tutar". Vade sütunu yoksa vade = belge tarihi + girilen gün sayısıdır
 *  • Kapama: önce aynı belge numarasını taşıyan ödeme o belgeyi kapatır; kalan ödemeler en eski belgeden başlayarak düşülür (ilk giren ilk çıkar).
 *    Açık belgesi kalmayan carideki fazla ödeme "avans / fazla ödeme" olarak ayrı gösterilir, yaşlandırılmaz
 *  • Yaş: rapor tarihi − vade. Dilimler: vadesi gelmemiş, 1–30, 31–60, 61–90, 91–180, 180+ gün. Bütün toplamlar kuruş (tam sayı) ile yapılır
 *  • Denetim kilidi: dilimlerin toplamı = açık belgelerin toplamı = (belgeler − ödemeler) + fazla ödeme. Tutmazsa sonuç gösterilmez
 *  • Belge tarihi okunamayan satır tahminle yaşlandırılmaz: dosya okunmaz ve satırlar söylenir
 *  • Takip raporudur: şüpheli alacak karşılığı ya da değersiz alacak kararı vermez; o koşullar mevzuata göre ayrıca değerlendirilir
 *  • "Nakit Planına Aktar": vadesi GELMEMİŞ açık tutarlar, vade haftasına göre toplanıp Nakit Akışı planına yazılır. Gecikmiş tutar aktarılmaz
 *    (ne zaman tahsil edileceği bilinmez). Yeniden aktarınca önceki aktarımın kalemleri yenilenir, elle girilen kalemlere dokunulmaz
 *  • Vade farkı (isteğe bağlı): kullanıcı yıllık oranı yazarsa gecikmiş her açık belge için rapor tarihine kadar işleyen basit faiz hesaplanır.
 *    Oran VARSAYILMAZ ve mevzuattan okunmaz: boşsa hiçbir faiz tutarı gösterilmez
 * Kayıt: store 'yaslandirmaAyar' → { yon, vadeGun, faiz, esas } (yalnız görünüm tercihi; dosya ve sonuç saklanmaz)
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./finans.js') : root.FINANS, d ? require('./fis_ortak.js') : root.FISORTAK, d ? require('./vergi_takvimi.js') : root.TAKVIM); if (d) module.exports = api; else root.YASLANDIRMA = api;
}(typeof self !== 'undefined' ? self : this, function (FIN, O, T) {
  'use strict';
  const { kr, tl, para, fold, gunTr } = O; const EN_COK = 20000; const GUN = 86400000; const bos = (v) => v === null || v === undefined || String(v).trim() === '';
  const YON = Object.freeze({ alacak: 'Alacaklar (müşteri)', borc: 'Borçlar (satıcı)' });
  // [anahtar, ad, alt, üst] gecikme günü aralığı (dahil)
  const DILIM = Object.freeze([['vadesiz', 'Vadesi gelmemiş', -Infinity, 0], ['g30', '1–30 gün', 1, 30], ['g60', '31–60 gün', 31, 60], ['g90', '61–90 gün', 61, 90], ['g180', '91–180 gün', 91, 180], ['g181', '180+ gün', 181, Infinity]]);
  const dilimBul = (gun) => DILIM.find((d) => gun >= d[2] && gun <= d[3])[0];
  const KURAL = [
    ['vade', /vade|due/], ['kalan', /kalan|acik (tutar|bakiye)|^open/], ['borc', /^borc(?! bakiye)|^debit|borc (tutar|toplam)/], ['alacak', /^alacak(?! bakiye)|^credit|alacak (tutar|toplam)/],
    ['kod', /(cari|hesap|musteri|satici|tedarikci) ?(kod|kodu|no|numarasi)|^(kod|kodu)$/], ['cari', /^(cari|musteri|firma|satici|tedarikci|unvan)|hesap (ad|isim)|^(ad|adi|hesap)$|customer|vendor|supplier/],
    ['belge', /(belge|fatura|evrak|fis|dekont|islem|referans).*(no|numara)|^(belge|fatura|ref|invoice)$/], ['tarih', /tarih|^date/], ['tutar', /tutar|^amount|meblag/], ['aciklama', /aciklama|description|izahat/]
  ];
  // En çok başlığı tanınan satır (ilk 25 satırda). Vade, tarihten önce denenir: "Vade Tarihi" belge tarihi sanılmasın
  function basliklar(satirlar) {
    let iyi = null;
    satirlar.slice(0, 25).forEach((r, i) => {
      const m = {}; r.forEach((h, k) => { const n = typeof h === 'string' ? fold(h).replace(/[^a-z0-9]+/g, ' ').trim() : ''; if (!n || n.length > 40) return; const kural = KURAL.find(([ad, re]) => m[ad] === undefined && re.test(n)); if (kural) m[kural[0]] = k; });
      const p = Object.keys(m).length; if (m.tarih !== undefined && (m.kalan !== undefined || m.tutar !== undefined || (m.borc !== undefined && m.alacak !== undefined)) && (!iyi || p > iyi.p)) iyi = { i, m, p };
    });
    return iyi;
  }
  const tarihMi = (x) => x instanceof Date || Object.prototype.toString.call(x) === '[object Date]'; // Excel tarihi başka pencere bağlamından gelebilir
  const tarihOku = (x) => { if (tarihMi(x)) return Number.isNaN(x.getTime()) ? '' : FIN.iso(x); const d = FIN.tarih(String(bos(x) ? '' : x).trim().split(/[ T]/)[0]); return d ? FIN.iso(d) : ''; };
  const belgeSade = (s) => fold(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const gunEkle = (t, n) => FIN.iso(new Date(new Date(`${t}T00:00:00Z`).getTime() + n * GUN)); const gunFark = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / GUN);

  /* Satırlar → { kayitlar: [{ no, cari, tarih, vade, belge, borc, alacak, kalan }], vadeVar, kalanVar, uyari } (tutarlar kuruş).
   * Toplam / ara toplam satırı alınmaz. Tutarı olan ama belge tarihi okunamayan satır varsa hata: yaş uydurulmaz */
  function oku(satirlar, ad = 'Dosya') {
    const l = (satirlar || []).filter((r) => Array.isArray(r) && r.some((x) => !bos(x))); const b = basliklar(l);
    if (!b) throw new Error(`${ad}: başlık satırı bulunamadı. "Tarih" ile birlikte "Borç" ve "Alacak" ya da "Tutar" (ya da "Kalan") sütunu olmalı.`);
    const m = b.m; const govde = l.slice(b.i + 1); if (govde.length > EN_COK) throw new Error(`${ad}: en çok ${EN_COK.toLocaleString('tr-TR')} satır yaşlandırılır; dosyayı böl.`);
    const v = (r, k) => (m[k] === undefined ? null : r[m[k]]); const uyari = []; let okunamayan = 0; const tarihsiz = []; const kayitlar = [];
    const say = (r, k) => { const x = v(r, k); if (bos(x)) return 0; const n = FIN.sayi(x); if (Number.isNaN(n)) { okunamayan++; return 0; } return kr(n); };
    govde.forEach((r, i) => {
      if (r.some((x) => typeof x === 'string' && /^(?:genel |ara |alt )?(?:toplam|yekun|nakli yekun)/.test(fold(x).trim()) && x.length < 30)) return;
      let borc = 0; let alacak = 0; let kalan = null;
      if (m.kalan !== undefined) kalan = say(r, 'kalan');
      if (m.borc !== undefined && m.alacak !== undefined) { borc = say(r, 'borc'); alacak = say(r, 'alacak'); if (borc < 0) { alacak -= borc; borc = 0; } if (alacak < 0) { borc -= alacak; alacak = 0; } } else if (m.tutar !== undefined) { const t = say(r, 'tutar'); borc = Math.max(0, t); alacak = Math.max(0, -t); } else if (kalan !== null) { borc = Math.max(0, kalan); alacak = Math.max(0, -kalan); }
      if (!borc && !alacak && !kalan) return;
      const cari = String(bos(v(r, 'cari')) ? (bos(v(r, 'kod')) ? '' : v(r, 'kod')) : v(r, 'cari')).replace(/\s+/g, ' ').trim().slice(0, 80) || 'Cari belirtilmemiş'; const tarih = tarihOku(v(r, 'tarih')); if (!tarih) tarihsiz.push(b.i + i + 2);
      kayitlar.push({ no: b.i + i + 2, cari, tarih, vade: m.vade === undefined ? '' : tarihOku(v(r, 'vade')), belge: String(bos(v(r, 'belge')) ? '' : v(r, 'belge')).trim().slice(0, 40), borc, alacak, kalan });
    });
    if (!kayitlar.length) throw new Error(`${ad}: tutarı olan satır bulunamadı.`);
    if (tarihsiz.length) throw new Error(`${ad}: ${tarihsiz.length} satırda belge tarihi okunamadı (satır ${tarihsiz.slice(0, 5).join(', ')}${tarihsiz.length > 5 ? ' …' : ''}). Tarihler gg.aa.yyyy ya da yyyy-aa-gg olmalı; yaş tahminle hesaplanmaz.`);
    if (okunamayan) uyari.push(`${okunamayan} hücrede tutar okunamadı ve 0 sayıldı; dosyayı kontrol et.`);
    if (m.cari === undefined && m.kod === undefined) uyari.push('Cari adı ya da kodu sütunu yok: bütün satırlar tek cari sayıldı.');
    return { ad, kayitlar, vadeVar: m.vade !== undefined, kalanVar: m.kalan !== undefined, uyari };
  }

  /* veri: oku() sonucu · yon: 'alacak' (belge = borç, ödeme = alacak) | 'borc' (tersi) · vadeGun: vade sütunu yoksa ya da hücre boşsa belge tarihine eklenir
   * rapor: yaşın hesaplandığı gün (yyyy-aa-gg) → { cariler, acik, toplam, ozet, uyari } (tutarlar TL) */
  function yaslandir(veri, { yon = 'alacak', vadeGun = 30, rapor } = {}) {
    if (!Object.hasOwn(YON, yon)) throw new Error('Yön geçersiz.'); if (!/^\d{4}-\d{2}-\d{2}$/.test(rapor || '') || !FIN.tarih(rapor)) throw new Error('Rapor tarihini seç.');
    const gun = Number.isInteger(vadeGun) && vadeGun >= 0 && vadeGun <= 365 ? vadeGun : NaN; if (Number.isNaN(gun)) throw new Error('Vade günü 0 ile 365 arasında tam sayı olmalı.');
    const m = new Map(); const uyari = [...veri.uyari]; let ileri = 0; let belgeTop = 0; let odemeTop = 0;
    veri.kayitlar.forEach((x) => {
      const c = m.get(x.cari) || { ad: x.cari, belgeler: [], odemeler: [] }; m.set(x.cari, c);
      const belge = yon === 'alacak' ? x.borc : x.alacak; const odeme = yon === 'alacak' ? x.alacak : x.borc;
      if (veri.kalanVar && x.kalan !== null) { // açık kalem listesi: kalan tutar doğrudan açıktır; işareti yöne göre okunur
        const k = Math.abs(x.kalan); const ters = x.kalan < 0; if (!k) return; if (ters) { c.odemeler.push({ no: x.no, tarih: x.tarih, belge: x.belge, tutar: k }); odemeTop += k; } else { c.belgeler.push({ no: x.no, tarih: x.tarih, vade: x.vade || gunEkle(x.tarih, gun), belge: x.belge, tutar: k, kalan: k }); belgeTop += k; } return;
      }
      if (belge) { c.belgeler.push({ no: x.no, tarih: x.tarih, vade: x.vade || gunEkle(x.tarih, gun), belge: x.belge, tutar: belge, kalan: belge }); belgeTop += belge; }
      if (odeme) { c.odemeler.push({ no: x.no, tarih: x.tarih, belge: x.belge, tutar: odeme }); odemeTop += odeme; }
    });
    const cariler = []; const acik = [];
    m.forEach((c) => {
      c.belgeler.sort((p, q) => (p.tarih < q.tarih ? -1 : p.tarih > q.tarih ? 1 : (p.vade < q.vade ? -1 : p.vade > q.vade ? 1 : p.no - q.no)));
      let fazla = 0; const artan = [];
      // 1) Aynı belge numarası
      c.odemeler.forEach((o) => { let t = o.tutar; const k = o.belge ? belgeSade(o.belge) : ''; if (k) c.belgeler.filter((f) => f.kalan > 0 && f.belge && belgeSade(f.belge) === k).forEach((f) => { const d = Math.min(f.kalan, t); f.kalan -= d; t -= d; }); if (t > 0) artan.push(t); });
      // 2) Kalan ödemeler en eski açık belgeden başlayarak
      artan.forEach((t0) => { let t = t0; for (const f of c.belgeler) { if (!t) break; if (f.kalan <= 0) continue; const d = Math.min(f.kalan, t); f.kalan -= d; t -= d; } fazla += t; });
      const d = Object.fromEntries(DILIM.map((x) => [x[0], 0])); let toplam = 0; let gecikmis = 0; let agirlik = 0; let enEski = 0; let adet = 0;
      c.belgeler.filter((f) => f.kalan > 0).forEach((f) => {
        const g = gunFark(f.vade, rapor); const dl = dilimBul(g); d[dl] += f.kalan; toplam += f.kalan; adet++; if (g > 0) { gecikmis += f.kalan; agirlik += f.kalan * g; enEski = Math.max(enEski, g); } if (f.tarih > rapor) ileri++;
        acik.push({ cari: c.ad, belge: f.belge, tarih: f.tarih, vade: f.vade, tutar: tl(f.tutar), kalan: tl(f.kalan), gun: g, dilim: dl });
      });
      if (!toplam && !fazla) return;
      cariler.push({ ad: c.ad, dilim: Object.fromEntries(Object.entries(d).map(([k, x]) => [k, tl(x)])), toplam: tl(toplam), gecikmis: tl(gecikmis), fazla: tl(fazla), enEski, ortGun: gecikmis ? Math.round(agirlik / gecikmis) : 0, adet, puan: agirlik });
    });
    // Denetim kilidi (kuruş): dilimler = açık belgeler = belgeler − ödemeler + fazla ödeme
    const top = (f) => cariler.reduce((s, c) => s + kr(f(c)), 0); const acikTop = acik.reduce((s, x) => s + kr(x.kalan), 0); const dilimTop = DILIM.reduce((s, x) => s + top((c) => c.dilim[x[0]]), 0); const fazlaTop = top((c) => c.fazla);
    if (dilimTop !== acikTop || acikTop !== belgeTop - odemeTop + fazlaTop) throw new Error('Yaşlandırma denetimi tutmadı; sonuç gösterilmedi.');
    cariler.sort((p, q) => q.puan - p.puan || kr(q.toplam) - kr(p.toplam) || p.ad.localeCompare(q.ad, 'tr')); acik.sort((p, q) => q.gun - p.gun || kr(q.kalan) - kr(p.kalan) || p.cari.localeCompare(q.cari, 'tr'));
    const toplam = Object.fromEntries(DILIM.map((x) => [x[0], tl(top((c) => c.dilim[x[0]]))])); const gecikmis = top((c) => c.gecikmis); const agirlik = cariler.reduce((s, c) => s + c.puan, 0);
    const buyukler = [...cariler].sort((p, q) => kr(q.toplam) - kr(p.toplam)).slice(0, 5); const ilk5 = buyukler.reduce((s, c) => s + kr(c.toplam), 0);
    const ozet = { yon, rapor, vadeGun: gun, toplam: tl(acikTop), vadesiz: toplam.vadesiz, gecikmis: tl(gecikmis), gecikmisOran: acikTop ? gecikmis / acikTop : 0, eski: tl(kr(toplam.g180) + kr(toplam.g181)), fazla: tl(fazlaTop), cari: cariler.filter((c) => kr(c.toplam) > 0).length, belge: acik.length, ortGun: gecikmis ? Math.round(agirlik / gecikmis) : 0, ilk5Oran: acikTop ? ilk5 / acikTop : 0 };
    if (!veri.vadeVar) uyari.push(`Dosyada vade sütunu yok: vade, belge tarihi + ${gun} gün alındı.`); if (ileri) uyari.push(`${ileri} açık belgenin tarihi rapor tarihinden sonra; rapor tarihini kontrol et.`);
    if (kr(ozet.fazla) > 0) uyari.push(`${para(ozet.fazla)} TL ${yon === 'alacak' ? 'fazla tahsilat / alınan avans' : 'fazla ödeme / verilen avans'} belgeyle eşleşmedi; yaşlandırmaya girmedi.`);
    return { ad: veri.ad, cariler, acik, toplam, ozet, uyari };
  }
  const dilimAdi = (k) => DILIM.find((d) => d[0] === k)[1];
  // Takip önceliği: gecikmiş tutarı olan cariler, gecikmiş tutar × gecikme günü büyüklüğüne göre
  const oncelik = (r, n = 5) => r.cariler.filter((c) => kr(c.gecikmis) > 0).slice(0, n);

  /* Vade farkı (isteğe bağlı): gecikmiş her açık belge için rapor tarihine kadar işleyen BASİT faiz = kalan × oran × gecikme günü / (gün esası × 100).
   * oran: yıllık %, kullanıcı girer (sözleşmedeki ya da kararlaştırılan oran); uygulama oran VARSAYMAZ. esas: 360 ya da 365. Tutar belge belge kuruşa yuvarlanır */
  const ESAS = Object.freeze([360, 365]);
  function vadeFarki(r, { oran, esas = 360 } = {}) {
    const o = typeof oran === 'number' ? oran : FIN.sayi(String(oran === null || oran === undefined ? '' : oran)); if (!Number.isFinite(o) || o <= 0 || o > 1000) throw new Error('Yıllık faiz oranı 0 ile 1000 arasında bir yüzde olmalı.'); if (!ESAS.includes(esas)) throw new Error('Gün esası 360 ya da 365 olmalı.');
    const belgeler = r.acik.filter((x) => x.gun > 0).map((x) => ({ cari: x.cari, belge: x.belge, vade: x.vade, kalan: x.kalan, gun: x.gun, k: Math.round(kr(x.kalan) * o * x.gun / (esas * 100)) })); const m = new Map();
    belgeler.forEach((x) => { const e = m.get(x.cari) || { ad: x.cari, k: 0, adet: 0 }; e.k += x.k; e.adet++; m.set(x.cari, e); }); const top = belgeler.reduce((t, x) => t + x.k, 0);
    return { oran: o, esas, toplam: tl(top), cariler: [...m.values()].sort((p, q) => q.k - p.k || p.ad.localeCompare(q.ad, 'tr')).map((e) => ({ ad: e.ad, tutar: tl(e.k), adet: e.adet })), belgeler: belgeler.map((x) => ({ cari: x.cari, belge: x.belge, vade: x.vade, kalan: x.kalan, gun: x.gun, tutar: tl(x.k) })) };
  }
  const oranYazi = (o) => o.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
  function excelBelge(r, vf) {
    const kol = (ad, tur = 'tl') => ({ ad, tur }); const harf = (i) => String.fromCharCode(65 + i); const son = DILIM.length; // B..G dilimler, H toplam
    const fark = vf ? [{ ad: 'Vade Farkı', sutunlar: [kol('Cari', 'metin'), kol('Belge no', 'metin'), kol('Vade', 'tarih'), kol('Kalan'), kol('Gecikme (gün)', 'tam'), kol('Vade farkı')], satirlar: vf.belgeler.map((x, i) => [x.cari, x.belge, x.vade, x.kalan, x.gun, { v: x.tutar, f: `ROUND(D${i + 2}*${vf.oran}*E${i + 2}/${vf.esas * 100},2)` }]), toplam: [3, 5] }] : [];
    return { ad: `Yaşlandırma ${r.ozet.yon === 'alacak' ? 'Alacak' : 'Borç'} ${r.ozet.rapor}`, sayfalar: [
      { ad: 'Yaşlandırma', sutunlar: [kol('Cari', 'metin'), ...DILIM.map((d) => kol(d[1])), kol('Toplam açık'), kol('Gecikmiş'), kol('En eski gecikme (gün)', 'tam'), kol('Avans / fazla ödeme')], satirlar: r.cariler.map((c, i) => { const s = i + 2; return [c.ad, ...DILIM.map((d) => c.dilim[d[0]]), { v: c.toplam, f: `SUM(B${s}:${harf(son)}${s})` }, { v: c.gecikmis, f: `SUM(C${s}:${harf(son)}${s})` }, c.enEski, c.fazla]; }), toplam: [...DILIM.map((d, i) => i + 1), son + 1, son + 2, son + 4] },
      { ad: 'Açık Belgeler', sutunlar: [kol('Cari', 'metin'), kol('Belge no', 'metin'), kol('Belge tarihi', 'tarih'), kol('Vade', 'tarih'), kol('Belge tutarı'), kol('Kalan'), kol('Gecikme (gün)', 'tam'), kol('Dilim', 'metin')], satirlar: r.acik.map((x) => [x.cari, x.belge, x.tarih, x.vade, x.tutar, x.kalan, Math.max(0, x.gun), dilimAdi(x.dilim)]), toplam: [5] },
      { ad: 'Özet', sutunlar: [kol('Gösterge', 'metin'), kol('Değer', 'metin')], satirlar: [['Rapor tarihi', gunTr(r.ozet.rapor)], ['Yön', YON[r.ozet.yon]], ['Toplam açık', `${para(r.ozet.toplam)} TL`], ['Vadesi gelmemiş', `${para(r.ozet.vadesiz)} TL`], ['Gecikmiş', `${para(r.ozet.gecikmis)} TL`], ['Gecikmiş oranı', `%${Math.round(r.ozet.gecikmisOran * 1000) / 10}`], ['90 günü aşan', `${para(r.ozet.eski)} TL`], ['Ağırlıklı ortalama gecikme', `${r.ozet.ortGun} gün`], ['İlk 5 carinin payı', `%${Math.round(r.ozet.ilk5Oran * 1000) / 10}`], ['Cari sayısı', String(r.ozet.cari)], ['Açık belge sayısı', String(r.ozet.belge)], ...(vf ? [['Vade farkı', `${para(vf.toplam)} TL (yıllık %${oranYazi(vf.oran)} basit faiz, ${vf.esas} gün esası, rapor tarihine kadar)`]] : []), ...r.uyari.map((u) => ['Uyarı', u])] }].flatMap((x) => (x.ad === 'Özet' ? [...fark, x] : [x])) };
  }
  // Panoya kopyalanan kısa özet
  function metin(r, vf) {
    const o = r.ozet; const s = [`${YON[o.yon]} yaşlandırma — ${gunTr(o.rapor)}`, `Toplam açık: ${para(o.toplam)} TL (${o.cari} cari, ${o.belge} belge)`, `Vadesi gelmemiş: ${para(o.vadesiz)} TL · Gecikmiş: ${para(o.gecikmis)} TL (%${Math.round(o.gecikmisOran * 100)}) · 90 günü aşan: ${para(o.eski)} TL`];
    const l = oncelik(r); if (l.length) { s.push('Takip önceliği:'); l.forEach((c, i) => s.push(`${i + 1}. ${c.ad}: ${para(c.gecikmis)} TL gecikmiş, en eski ${c.enEski} gün`)); }
    if (vf && vf.belgeler.length) s.push(`Vade farkı (yıllık %${oranYazi(vf.oran)} basit faiz, ${vf.esas} gün esası): ${para(vf.toplam)} TL — ${vf.cariler.slice(0, 5).map((c) => `${c.ad} ${para(c.tutar)} TL`).join(', ')}`); return s.join('\r\n');
  }
  /* Vadesi gelmemiş açık tutarlar → nakit planı kalemleri (hafta hafta, en çok `hafta` hafta ileri). Alacakta haftanın SON vadesi, borçta İLK vadesi
   * alınır (tahsilat geç, ödeme erken varsayılır). Kimlik sabittir: yeniden aktarım aynı kalemi yeniler */
  function nakitKalemleri(r, bugun, { hafta = 13, an = 0 } = {}) {
    const pzt = (t) => gunEkle(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7)); const ufuk = gunEkle(pzt(bugun), 7 * hafta - 1); const m = new Map(); const alacak = r.ozet.yon === 'alacak';
    r.acik.forEach((x) => { if (x.vade < bugun || x.vade > ufuk) return; const h = pzt(x.vade); const e = m.get(h) || { hafta: h, tutar: 0, adet: 0, tarih: x.vade }; e.tutar += kr(x.kalan); e.adet++; e.tarih = alacak ? (x.vade > e.tarih ? x.vade : e.tarih) : (x.vade < e.tarih ? x.vade : e.tarih); m.set(h, e); });
    return [...m.values()].sort((p, q) => (p.hafta < q.hafta ? -1 : 1)).map((e) => ({ id: `ys-${r.ozet.yon}-${e.hafta}`, ad: `Yaşlandırma: vadesi gelen ${alacak ? 'alacaklar' : 'borçlar'} (${e.adet} belge)`, yon: alacak ? 'giris' : 'cikis', tutar: tl(e.tutar), tarih: e.tarih, tekrar: 'yok', bitis: '', ts: Number(an) || 0 }));
  }
  const NAKIT_ON_EK = (yon) => `ys-${yon}-`;
  return { YON, DILIM, ESAS, EN_COK, basliklar, oku, yaslandir, oncelik, dilimAdi, vadeFarki, excelBelge, metin, nakitKalemleri, NAKIT_ON_EK };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.YASLANDIRMA && document.getElementById('studyoPanel')) (() => {
  const Y = window.YASLANDIRMA; const M = window.MODUL; const DEN = window.DENETIM; const { el, dugme } = M; const O = window.FISORTAK; const T = window.TAKVIM; const para = O.para; let kok = null; let veri = null; let hata = '';
  const ayar = () => { const a = store.get('yaslandirmaAyar', null); const o = a && typeof a === 'object' ? a : {}; return { yon: Object.hasOwn(Y.YON, o.yon) ? o.yon : 'alacak', vadeGun: Number.isInteger(o.vadeGun) && o.vadeGun >= 0 && o.vadeGun <= 365 ? o.vadeGun : 30, faiz: typeof o.faiz === 'number' && o.faiz > 0 && o.faiz <= 1000 ? o.faiz : 0, esas: Y.ESAS.includes(o.esas) ? o.esas : 360 }; };
  const farkHesap = (r) => { const a = ayar(); return a.faiz && r ? Y.vadeFarki(r, { oran: a.faiz, esas: a.esas }) : null; }; // oran girilmediyse hesap yok
  let rapor = ''; let hedef = 'genel'; const bugun = () => T.bugun(Date.now());
  const mukellefler = () => { const l = store.get('mukellefler', null); return Array.isArray(l) ? l : []; }; const planlar = () => { const p = store.get('nakitPlan', null); return p && typeof p === 'object' && !Array.isArray(p) ? p : {}; };
  const hesap = () => { if (!veri) return null; const a = ayar(); return Y.yaslandir(veri, { yon: a.yon, vadeGun: a.vadeGun, rapor: rapor || bugun() }); };
  // .csv doğrudan; .xlsx'te sayfa bu modülün KENDİ başlık kuralıyla seçilir (Cari, Vade, Kalan sütunlarını yalnız o tanır): kapak ya da özet sayfası olan dosyada doğru sayfa bulunur
  async function dosyaOku(d) {
    if (d.size > 15 * 1024 * 1024) throw new Error('Dosya 15 MB sınırını aşıyor.'); const u = new Uint8Array(await d.arrayBuffer()); if (/\.(csv|txt|tsv)$/i.test(d.name)) return Y.oku(DEN.csvOku(DEN.metinCoz(u)), d.name);
    const uy = (await bridge.invoke('xlsx-read', u)).map((s) => ({ s, b: Y.basliklar(s.satirlar) })).filter((x) => x.b).sort((p, q) => q.b.p - p.b.p || q.s.satirlar.length - p.s.satirlar.length)[0];
    if (!uy) throw new Error('Hiçbir sayfada tarih ve tutar sütunu bulunamadı (Cari, Tarih, Vade, Belge No, Borç ve Alacak ya da Tutar).'); if (uy.s.kesik) throw new Error('Sayfa 60.000 satırı aşıyor; dosyayı böl ya da .csv ver.'); return Y.oku(uy.s.satirlar, d.name);
  }
  function aktar(r) {
    const N = window.NAKIT; if (!N) return showToast('Nakit Akışı bölümü yüklenemedi.', 'err'); const b = bugun(); const yeni = Y.nakitKalemleri(r, b, { an: Date.now() }); const on = Y.NAKIT_ON_EK(r.ozet.yon);
    if (!yeni.length) return showToast('Önümüzdeki 13 haftada vadesi gelecek açık belge yok; aktarılacak tutar bulunamadı.', 'info') && false;
    const p = N.planTemiz(planlar()[hedef]); const kalan = p.kalemler.filter((k) => !k.id.startsWith(on)); if (kalan.length + yeni.length > N.EN_COK) return showToast(`Nakit planında en çok ${N.EN_COK} kalem tutulur; önce eski kalemleri sil.`, 'err');
    let l; try { l = yeni.map((k) => N.kalemTemiz(k, Date.now())); } catch (e) { return showToast(M.hataMetni(e), 'err'); }
    store.set('nakitPlan', { ...planlar(), [hedef]: { ...p, kalemler: [...kalan, ...l], ts: Date.now() } }); const top = yeni.reduce((s, k) => s + O.kr(k.tutar), 0);
    return showToast(`${yeni.length} haftalık kalem Nakit Akışı planına yazıldı: ${para(O.tl(top))} TL ${r.ozet.yon === 'alacak' ? 'beklenen tahsilat' : 'beklenen ödeme'}. Gecikmiş tutar aktarılmadı.`, 'ok');
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const a = ayar();
    kok.append(el('div', 'hint', 'Cari ekstre ya da açık fatura listesinden vade yaşlandırması. Ödemeler önce aynı belge numarasına, sonra en eski belgeye düşülür. Dosya bu cihazdan çıkmaz ve kaydedilmez. Takip raporudur; şüpheli alacak karşılığı kararı vermez.'));
    const f = el('div', 'st-form'); M.sec(f, 'Yön', Object.entries(Y.YON), a.yon, (v) => { store.set('yaslandirmaAyar', { ...ayar(), yon: v }); M.tazele(kok, ciz); });
    M.girdi(f, 'Vade günü (vade sütunu yoksa)', String(a.vadeGun), { sayi: true, not: 'Belge tarihine eklenir.', degisti: (v) => { const n = Number(String(v).trim()); if (!/^\d{1,3}$/.test(String(v).trim()) || n > 365) { showToast('Vade günü 0 ile 365 arasında tam sayı olmalı.', 'err'); } else store.set('yaslandirmaAyar', { ...ayar(), vadeGun: n }); M.tazele(kok, ciz); } });
    M.girdi(f, 'Rapor tarihi', rapor || bugun(), { tip: 'date', not: 'Yaş bu güne göre hesaplanır.', degisti: (v) => { rapor = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; M.tazele(kok, ciz); } }); kok.append(f);
    kok.append(M.dosyaAlani({ metin: 'Cari Ekstre / Açık Fatura Listesi Seç', ipucu: '.xlsx ya da .csv; sürükleyip de bırakabilirsin. Sütunlar: Cari, Tarih, (Vade), Belge No, Borç ve Alacak ya da Tutar.', kabul: '.xlsx,.csv,.txt,.tsv', is: async ([d]) => { veri = await dosyaOku(d); hata = ''; ciz(); return showToast(`${d.name}: ${veri.kayitlar.length} satır okundu.`, 'ok'); } }));
    if (!veri) { kok.append(el('div', 'bos', 'Henüz dosya yok. Muhasebe programından cari hesap ekstresini (120 / 320) ya da açık fatura listesini Excel olarak al ve seç.')); return; }
    let r; try { r = hesap(); hata = ''; } catch (e) { hata = M.hataMetni(e); }
    if (hata) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'alert'); u.append(el('b', '', 'Yaşlandırma yapılamadı'), el('div', '', hata)); kok.append(u); return; }
    const o = r.ozet; kok.append(el('div', 'st-alt', `${r.ad} · ${Y.YON[o.yon]} · ${O.gunTr(o.rapor)}`));
    kok.append(M.ozet([['Toplam açık', o.toplam, 'ms-net'], ['Vadesi gelmemiş', o.vadesiz], ['Gecikmiş', o.gecikmis, O.kr(o.gecikmis) ? 'ms-uyar' : 'ms-iyi'], ['Gecikmiş oranı', `%${Math.round(o.gecikmisOran * 100)}`, o.gecikmisOran >= 0.5 ? 'ms-kotu' : ''], ['90 günü aşan', o.eski, O.kr(o.eski) ? 'ms-kotu' : 'ms-iyi'], ['Ort. gecikme', `${o.ortGun} gün`], ['Cari / belge', `${o.cari} / ${o.belge}`]]));
    if (r.uyari.length) { const u = el('div', 'ms-uyarilar'); r.uyari.forEach((x) => u.append(el('div', 'ms-ihlal', x))); kok.append(u); }
    const l = Y.oncelik(r); if (l.length) { const k = el('div', 'st-kart'); k.append(el('div', 'st-alt', 'Takip önceliği (gecikmiş tutar × gecikme günü)')); l.forEach((c, i) => k.append(el('div', 'ys-oncelik', `${i + 1}. ${c.ad}: ${para(c.gecikmis)} TL gecikmiş · en eski ${c.enEski} gün · ortalama ${c.ortGun} gün`))); kok.append(k); }
    const b = Y.excelBelge(r); kok.append(M.tabloCiz(b.sayfalar[0]), M.tabloCiz(b.sayfalar[1]));
    // Vade farkı: oran yazılırsa hesaplanır; yazılmadıkça hiçbir faiz tutarı gösterilmez
    const v = el('div', 'st-kart'); v.append(el('div', 'st-alt', 'Vade farkı (isteğe bağlı)')); const vfF = el('div', 'st-form');
    M.girdi(vfF, 'Yıllık faiz oranı (%)', a.faiz ? String(a.faiz).replace('.', ',') : '', { sayi: true, ipucu: 'Sözleşmedeki oran', not: 'Boş bırakılırsa hesaplanmaz.', degisti: (x) => { const m = String(x).trim(); const n = m ? window.FINANS.sayi(m) : 0; if (m && !(Number.isFinite(n) && n > 0 && n <= 1000)) showToast('Yıllık faiz oranı 0 ile 1000 arasında bir yüzde olmalı.', 'err'); else store.set('yaslandirmaAyar', { ...ayar(), faiz: n }); M.tazele(kok, ciz); } });
    M.sec(vfF, 'Gün esası', Y.ESAS.map((g) => [String(g), `${g} gün`]), String(a.esas), (x) => { store.set('yaslandirmaAyar', { ...ayar(), esas: Number(x) }); M.tazele(kok, ciz); }); v.append(vfF);
    const vf = farkHesap(r); if (vf) { v.append(M.ozet([['Vade farkı toplamı', vf.toplam, 'ms-net'], ['Gecikmiş belge', String(vf.belgeler.length)]])); vf.cariler.slice(0, 8).forEach((c) => v.append(el('div', 'ys-fark', `${c.ad}: ${para(c.tutar)} TL (${c.adet} belge)`))); }
    v.append(el('div', 'hint', 'Basit faiz: kalan × oran × gecikme günü / (gün esası × 100); rapor tarihine kadar işleyen tutardır. Oranı sözleşmedeki ya da kararlaştırılan orandan gir; uygulama oran varsaymaz.')); kok.append(v);
    const d = el('div', 'row'); d.append(dugme('Yaşlandırma Raporu (.xlsx)', 'teal', (e) => { const h = hesap(); return M.indir('xlsx-write', Y.excelBelge(h, farkHesap(h)), e.currentTarget); }), dugme('Yaşlandırma Özetini Kopyala', '', () => { const h = hesap(); return M.kopyala(Y.metin(h, farkHesap(h)), 'Yaşlandırma özeti panoya kopyalandı.'); })); kok.append(d);
    const n = el('div', 'st-kart'); n.append(el('div', 'st-alt', 'Nakit Akışı planına aktar')); const nf = el('div', 'st-form'); const gecerli = hedef === 'genel' || mukellefler().some((m) => m.id === hedef) ? hedef : 'genel'; hedef = gecerli;
    M.sec(nf, 'Nakit planı', [['genel', 'Genel'], ...mukellefler().map((m) => [m.id, m.ad])], hedef, (v) => { hedef = v; }); n.append(nf, el('div', 'hint', 'Yalnız vadesi gelmemiş açık tutarlar, vade haftasına göre toplanıp plana yazılır. Gecikmiş tutar aktarılmaz; önceki aktarımın kalemleri yenilenir.'), dugme('Nakit Planına Aktar', '', () => aktar(hesap())));
    kok.append(n, dugme('Dosyayı Kapat', '', () => { veri = null; hata = ''; ciz(); return true; }));
  }
  window.YASLANDIRMA_DURUM = () => ({ dosya: veri ? veri.ad : '', satir: veri ? veri.kayitlar.length : 0 });
  M.altSekme('studyo', 'yaslandirma', 'Yaşlandırma', (k) => { kok = k; ciz(); }, ciz);
})();
