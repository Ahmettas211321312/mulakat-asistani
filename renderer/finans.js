/* ============================================================
 * Copilot PRO — Ortak sayı, tarih ve yuvarlama işlevleri ile üç hesap şablonu: bordro ve kıdem (Stüdyo → Hesaplayıcı), oranlar (Beyan → Mali
 * Tablolar). Canlı mülakat hattı kullanmaz. Saf işlevler: girdi → özet + tablo + grafik. Her tablo hücresi { v: değer, f: Excel formülü } taşıyabilir;
 * indirilen .xlsx dosyasında sabit sayı yerine bu formüller yazılır ve Excel yeniden hesaplar.
 * Yıla bağlı tutarlar tek kaynaktan gelir: tr_muhasebe_2026.js → HADLER (tarihli ve kesinleşme durumlu). yilOran(yıl) o yılın KESİNLEŞMİŞ
 * tutarlarını verir; tabloya işlenmemiş tutar null'dır ve ona bağlı şablon hesap yapmaz (önceki yıl ya da tahmin kullanılmaz).
 * ORAN 2026 görünümüdür (geriye dönük hesap ve testler); ekranların açılış yılı aktifYil(bugün) ile seçilir.
 * ============================================================ */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./tr_muhasebe_2026.js') : root.TR_MUHASEBE_2026);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FINANS = api;
}(typeof self !== 'undefined' ? self : this, function (MUH) {
  'use strict';

  // Büyük tutarlarda sabit epsilon kaybolur. Ondalık basamakları çarpmadan kaydır.
  function r2(x) {
    const a = Math.abs(x);
    if (a >= 1e14) return Number(x); // bu büyüklükte Number'ın çözünürlüğü bir kuruştan büyük
    const y = Math.round(a >= 1e7 ? Number(String(a) + 'e2') : (a + 1e-9) * 100) / 100;
    return x < 0 ? -y : y;
  }

  function yilOran(yil) {
    const d = (k) => MUH.hadDegeri(k, `${yil}-01-01`); const tarife = d('gv.tarifeUcret'); const brut = d('ucret.brut'); const damga = Math.round(d('damga.ucret') * 100) / 1e5;
    return {
      yil, gvUcret: tarife && tarife.map(([alt, oran]) => [alt, oran / 100]), damga,
      asgariBrut: brut, asgariMatrah: d('ucret.net'), asgariDamga: brut === null ? null : r2(brut * damga), // asgari ücretin matrahı (brüt − %15) netine eşittir: vergisi istisna
      sgkTavan: d('sgk.tavan')
    };
  }
  // Bordro o yıl için hesaplanabilir mi? Tarife, asgari ücret ve SGK tavanı ayrı ayrı onaylanabilir: biri eksikse yıl hazır değildir
  const yilHazir = (yil) => ['gv.tarifeUcret', 'ucret.brut', 'sgk.tavan'].every((k) => MUH.hadDegeri(k, `${yil}-01-01`));
  // Ekranların açılış yılı: bugünün yılı, tutarları o yıl için işlendiyse; değilse hazır olan son yıl (en eski: 2026)
  function aktifYil(bugun) { const y = Number(String(bugun || '').slice(0, 4)); if (!(y >= 2026)) return 2026; for (let x = y; x >= 2026; x--) if (yilHazir(x)) return x; return 2026; }
  const ORAN = {
    ...yilOran(2026),
    sgkIsci: 0.14, issizlikIsci: 0.01, sgkIsveren: 0.2175, issizlikIsveren: 0.02,             // 7566 s.K. sonrası
    kidemTavan: [['2026-01-01', '2026-06-30', 64948.77], ['2026-07-01', '2026-12-31', 73729.87]]
  };

  // Türkçe sayı: "1.234,56" · "1.234" → 1234 · "3.5" → 3,5 · "%4" · "(120)" → -120. Okunamazsa NaN
  function sayi(raw) {
    if (typeof raw === 'number') return raw;
    let s = String(raw === null || raw === undefined ? '' : raw).replace(/[\s\u00a0₺%$€£]|TL|TRY/gi, '');
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/^[-−–]/.test(s)) { neg = !neg; s = s.slice(1); } else if (/[-−–]$/.test(s)) { neg = !neg; s = s.slice(0, -1); }
    let n = NaN;
    if (/^\d+$/.test(s)) n = Number(s);
    else if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));
    else if (/^[1-9]\d{0,2}(,\d{3})+\.\d+$/.test(s) || /^[1-9]\d{0,2}(,\d{3}){2,}$/.test(s)) n = Number(s.replace(/,/g, ''));
    else if (/^\d*,\d+$/.test(s)) n = Number('0' + s.replace(',', '.'));
    else if (/^\d*\.\d+$/.test(s)) n = Number('0' + s);
    return neg ? -n : n;
  }
  // Değeri olmayan Excel hücresi: sonucu dosyaya kaydedilmemiş formül (xlsx_yaz.js işaretler) ya da hata değeri (Türkçe Excel'in CSV'si dahil). 0 sayılamaz
  const HATA_HUCRE = /^\s*#(?:FORMÜL SONUCU YOK|NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!|FIELD!|BLOCKED!|CONNECT!|UNKNOWN!|GETTING_DATA|BOŞ!|SAYI\/0!|DEĞER!|BAŞV!|AD\?|SAYI!|YOK|##+)\s*$/;
  const hataHucre = (x) => typeof x === 'string' && x.length < 60 && HATA_HUCRE.test(x);

  /* ---------- Tarih (UTC; saat dilimi kayması yok) ---------- */
  function tarih(s) {
    const t = String(s || '').trim();
    const a = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const b = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    const [y, m, g] = a ? [+a[1], +a[2], +a[3]] : b ? [+b[3], +b[2], +b[1]] : [0, 0, 0];
    const d = new Date(Date.UTC(y, m - 1, g));
    return y && d.getUTCMonth() === m - 1 && d.getUTCDate() === g ? d : null;
  }
  const iso = (d) => d.toISOString().slice(0, 10);
  const gunEkle = (d, n) => new Date(d.getTime() + n * 86400000);
  const gunFark = (a, b) => Math.round((b - a) / 86400000);
  function ayEkle(d, n) { // Excel EDATE ile aynı: ay sonu taşarsa ayın son günü
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + n;
    const son = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), son)));
  }

  function gelirVergisi(matrah, T = ORAN.gvUcret) {
    let v = 0;
    T.forEach(([alt, oran], i) => { if (matrah > alt) v += (matrah - alt) * (oran - (i ? T[i - 1][1] : 0)); });
    return v;
  }
  // Aynı tarifenin Excel karşılığı (x: hücre ya da ifade)
  const gvF = (x, T = ORAN.gvUcret) => T.map(([alt, oran], i) => (i ? `MAX(0,${x}-${alt})*${Number((oran - T[i - 1][1]).toFixed(6))}` : `(${x})*${oran}`)).join('+');
  // Yılın tutarı neden yok: tabloya işlenmedi ya da tabloda o yıl hiç yok
  const hadYok = (anahtar, yil) => { const h = MUH.hadBul(anahtar, `${yil}-01-01`); return h ? `uygulamaya henüz işlenmedi (dayanak: ${h.kaynak})` : Number(yil) < 2026 ? 'uygulamada yok (tablo 1.1.2026\'dan başlar)' : `uygulamada yok (tablo ${yil} yılını henüz içermiyor)`; };
  const paraTL = (x) => `${x.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

  /* ---------- Ortak kurucular ---------- */
  const c = (v, f, t) => ({ v, ...(f ? { f } : {}), ...(t ? { t } : {}) });
  const col = (ad, tur = 'tl') => ({ ad, tur });
  function gerek(kosul, mesaj) { if (!kosul) throw new Error(mesaj); }
  function poz(p, k, ad, sifirOlur = false) { gerek(Number.isFinite(p[k]) && (sifirOlur ? p[k] >= 0 : p[k] > 0), `${ad} ${sifirOlur ? 'sıfır veya pozitif' : 'pozitif'} bir sayı olmalı.`); }
  // "Girdiler" sayfası: girdiler B sütununda; diğer sayfalar Girdiler!$B$n ile bunlara bağlanır
  function girdiler(rows) {
    const ref = {};
    const satirlar = rows.map((r, i) => { if (r[3]) ref[r[3]] = `Girdiler!$B$${i + 2}`; return [r[0], r[1] !== null && typeof r[1] === 'object' ? r[1] : c(r[1], null, r[2])]; });
    return { sayfa: { ad: 'Girdiler', sutunlar: [col('Kalem', 'metin'), col('Değer', 'sayi')], satirlar }, ref };
  }
  const oz = (ad, v, t = 'tl') => ({ ad, v, t });

  /* ---------- 1) Kıdem / ihbar / fazla mesai ---------- */
  function kidemTavani(d) { const s = iso(d); const x = ORAN.kidemTavan.find((t) => s >= t[0] && s <= t[1]); return x ? x[2] : null; }
  function kidem(p) {
    const gir = tarih(p.giris); const cik = tarih(p.cikis);
    gerek(gir && cik && cik >= gir, 'İşe giriş ve son çalışma gününü gir (çıkış girişten önce olamaz).');
    poz(p, 'giydirilmis', 'Giydirilmiş brüt ücret'); poz(p, 'ciplak', 'Çıplak brüt ücret'); poz(p, 'mesai', 'Fazla mesai saati', true); poz(p, 'kumulatif', 'Kümülatif vergi matrahı', true);
    const tavan = Number.isFinite(p.tavan) && p.tavan > 0 ? p.tavan : kidemTavani(cik);
    gerek(tavan, `Bu tarihin kıdem tavanı uygulamada yok (yalnız ${ORAN.yil}); tavanı elle gir.`);
    const cy = cik.getUTCFullYear(); const Y = yilOran(cy); const T = Y.gvUcret; gerek(T, `${cy} ücret tarifesi (GVK md. 103) ${hadYok('gv.tarifeUcret', cy)}: ihbar tazminatının gelir vergisi hesaplanamaz, önceki yılın tarifesi kullanılmadı.`);
    const bit = gunEkle(cik, 1); // son gün dahil
    let y = 0; while (ayEkle(gir, 12 * (y + 1)) <= bit) y++;
    const artik = gunFark(ayEkle(gir, 12 * y), bit);
    const hafta = bit < ayEkle(gir, 6) ? 2 : bit < ayEkle(gir, 18) ? 4 : bit <= ayEkle(gir, 36) ? 6 : 8;
    const esas = Math.min(p.giydirilmis, tavan);
    const kb = y >= 1 ? r2(esas * (y + artik / 365)) : 0; const kd = r2(kb * Y.damga);
    const ib = r2(p.giydirilmis / 30 * 7 * hafta); const ig = r2(gelirVergisi(p.kumulatif + ib, T) - gelirVergisi(p.kumulatif, T)); const idv = r2(ib * Y.damga);
    const fm = r2(p.ciplak / 225 * 1.5 * p.mesai);
    const B = (n) => `$B$${n}`;
    const g = girdiler([
      ['İşe giriş', iso(gir), 'tarih'], ['Son çalışma günü (dahil)', iso(cik), 'tarih'], ['Giydirilmiş brüt ücret', p.giydirilmis, 'tl'], ['Çıplak brüt ücret', p.ciplak, 'tl'], ['Kıdem tavanı', tavan, 'tl'], ['Kümülatif GV matrahı', p.kumulatif, 'tl'], ['Fazla mesai saati', p.mesai, 'sayi'],
      ['Tam yıl', c(y, `DATEDIF(${B(2)},${B(3)}+1,"Y")`, 'tam')],                                  // 9
      ['Artan gün', c(artik, `${B(3)}+1-EDATE(${B(2)},12*${B(9)})`, 'tam')],                       // 10
      ['Kıdeme esas ücret', c(esas, `MIN(${B(4)},${B(6)})`, 'tl')],                                // 11
      ['Kıdem tazminatı (brüt)', c(kb, `IF(${B(9)}<1,0,ROUND(${B(11)}*(${B(9)}+${B(10)}/365),2))`, 'tl')], // 12
      ['Kıdem damga vergisi', c(kd, `ROUND(${B(12)}*${Y.damga},2)`, 'tl')],                     // 13
      ['Kıdem tazminatı (net)', c(r2(kb - kd), `${B(12)}-${B(13)}`, 'tl')],                         // 14
      ['İhbar süresi (hafta)', c(hafta, `IF(${B(3)}+1<EDATE(${B(2)},6),2,IF(${B(3)}+1<EDATE(${B(2)},18),4,IF(${B(3)}+1<=EDATE(${B(2)},36),6,8)))`, 'tam')], // 15
      ['İhbar tazminatı (brüt)', c(ib, `ROUND(${B(4)}/30*7*${B(15)},2)`, 'tl')],                   // 16
      ['İhbar gelir vergisi', c(ig, `ROUND((${gvF(`(${B(7)}+${B(16)})`, T)})-(${gvF(B(7), T)}),2)`, 'tl')], // 17
      ['İhbar damga vergisi', c(idv, `ROUND(${B(16)}*${Y.damga},2)`, 'tl')],                    // 18
      ['İhbar tazminatı (net)', c(r2(ib - ig - idv), `${B(16)}-${B(17)}-${B(18)}`, 'tl')],          // 19
      ['Fazla mesai (brüt, %50 zamlı)', c(fm, `ROUND(${B(5)}/225*1.5*${B(8)},2)`, 'tl')]            // 20
    ]);
    g.sayfa.ad = 'Kıdem İhbar';
    return {
      ozet: [oz('Hizmet', `${y} yıl ${artik} gün`, 'metin'), oz('Kıdem net', r2(kb - kd)), oz('İhbar süresi', `${hafta} hafta`, 'metin'), oz('İhbar net', r2(ib - ig - idv)), oz('Fazla mesai brüt', fm)],
      tablolar: [g.sayfa],
      grafik: { tur: 'sutun', baslik: 'Net tazminatlar (TL)', etiketler: ['Kıdem', 'İhbar'], seriler: [{ ad: 'Net tutar', degerler: [r2(kb - kd), r2(ib - ig - idv)] }] },
      notlar: ['Kıdem için en az 1 yıl hizmet ve hak kazandıran fesih gerekir (1475 md. 14); burada yalnız tutar hesaplanır.', 'Kıdemden yalnız damga vergisi, ihbardan gelir ve damga vergisi kesilir; ikisinden de SGK primi kesilmez.', 'İhbar süresi 4857 md. 17; fazla mesai saat ücreti aylık brüt / 225 × 1,5 (md. 41, yılda en çok 270 saat).']
    };
  }

  /* ---------- 2) Brütten nete bordro ---------- */
  function bordro(p) {
    poz(p, 'brut', 'Aylık brüt ücret');
    const yil = Number(p.yil) || ORAN.yil; const Y = yilOran(yil); const T = Y.gvUcret;
    gerek(T, `${yil} ücret tarifesi (GVK md. 103) ${hadYok('gv.tarifeUcret', yil)}: bordro hesaplanmadı, önceki yılın tarifesi kullanılmadı.${Y.asgariBrut ? ` Kesinleşenler: brüt asgari ücret ${paraTL(Y.asgariBrut)}, net ${paraTL(Y.asgariMatrah)}, SGK tavanı ${paraTL(Y.sgkTavan)}.` : ''}`);
    gerek(Y.asgariBrut && Y.sgkTavan, `${yil} asgari ücret ya da SGK tavanı uygulamaya henüz işlenmedi: bordro hesaplanmadı, önceki yılın tutarı kullanılmadı.`);
    gerek(p.brut >= Y.asgariBrut, `${yil} brüt asgari ücret ${Y.asgariBrut.toLocaleString('tr-TR')} TL; altında tam ay bordro yapılamaz.`);
    const indirim = p.tesvik === 'imalat' ? 0.05 : p.tesvik === 'genel' ? 0.02 : 0;
    const isv = r2(ORAN.sgkIsveren * 10000 - indirim * 10000) / 10000;
    const g = girdiler([['Aylık brüt ücret', p.brut, 'tl', 'B'], ['SGK tavanı', Y.sgkTavan, 'tl', 'T'], ['İşveren SGK oranı (teşvik sonrası)', isv, 'yuzde', 'I']]);
    const R = g.ref; const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const sm = Math.min(p.brut, Y.sgkTavan);
    let kum = 0;
    const satirlar = AY.map((ay, i) => {
      const s = i + 2;
      const sgk = r2(sm * ORAN.sgkIsci); const iss = r2(sm * ORAN.issizlikIsci); const mat = r2(p.brut - sgk - iss);
      const once = kum; kum = r2(kum + mat);
      const gv = r2(gelirVergisi(kum, T) - gelirVergisi(once, T));
      const ist = Math.min(gv, r2(gelirVergisi(Y.asgariMatrah * (i + 1), T) - gelirVergisi(Y.asgariMatrah * i, T)));
      const kes = r2(gv - ist); const dv = r2(Math.max(0, p.brut * Y.damga - Y.asgariDamga));
      const net = r2(p.brut - sgk - iss - kes - dv); const is1 = r2(sm * isv); const is2 = r2(sm * ORAN.issizlikIsveren);
      return [ay, c(p.brut, R.B), c(sgk, `ROUND(MIN(B${s},${R.T})*${ORAN.sgkIsci},2)`), c(iss, `ROUND(MIN(B${s},${R.T})*${ORAN.issizlikIsci},2)`), c(mat, `B${s}-C${s}-D${s}`),
        c(kum, `SUM(E$2:E${s})`), c(gv, `ROUND((${gvF(`F${s}`, T)})-(${i ? gvF(`F${s - 1}`, T) : '0'}),2)`),
        c(ist, `MIN(G${s},ROUND((${gvF(`(${Y.asgariMatrah}*${i + 1})`, T)})-(${gvF(`(${Y.asgariMatrah}*${i})`, T)}),2))`), c(kes, `G${s}-H${s}`),
        c(dv, `ROUND(MAX(0,B${s}*${Y.damga}-${Y.asgariDamga}),2)`), c(net, `B${s}-C${s}-D${s}-I${s}-J${s}`),
        c(is1, `ROUND(MIN(B${s},${R.T})*${R.I},2)`), c(is2, `ROUND(MIN(B${s},${R.T})*${ORAN.issizlikIsveren},2)`), c(r2(p.brut + is1 + is2), `B${s}+L${s}+M${s}`)];
    });
    const ty = (k) => r2(satirlar.reduce((t, x) => t + x[k].v, 0));
    return {
      ozet: [oz('Ocak net', satirlar[0][10].v), oz('Aralık net', satirlar[11][10].v), oz('Yıllık net', ty(10)), oz('Yıllık işveren maliyeti', ty(13)), oz('Yıllık kesilen gelir vergisi', ty(8))],
      tablolar: [g.sayfa, { ad: 'Bordro', sutunlar: [col('Ay', 'metin'), col('Brüt'), col('SGK İşçi %14'), col('İşsizlik İşçi %1'), col('GV Matrahı'), col('Kümülatif Matrah'), col('Hesaplanan GV'), col('Asgari Ücret İstisnası'), col('Kesilen GV'), col('Damga Vergisi'), col('Net Ücret'), col('SGK İşveren'), col('İşsizlik İşveren %2'), col('Toplam Maliyet')], satirlar, toplam: [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13] }],
      grafik: { tur: 'cizgi', baslik: 'Aylara göre net ücret (TL)', etiketler: AY.map((a) => a.slice(0, 3)), seriler: [{ ad: 'Net ücret', degerler: satirlar.map((x) => x[10].v) }] },
      notlar: [`${yil} parametreleri: ücret tarifesi ${MUH.hadBul('gv.tarifeUcret', `${yil}-01-01`).kaynak}, SGK tavanı ${Y.sgkTavan.toLocaleString('tr-TR')} TL.`, 'BES, engellilik indirimi, yemek/yol ve özel sigorta dahil değildir.', 'Kayıt: 770 (B) / 335 + 360 + 361 (A).']
    };
  }

  /* ---------- 3) Oranlar / DuPont ---------- */
  function oranlar(p) {
    [['donen', 'Dönen varlıklar'], ['stok', 'Stoklar'], ['hazir', 'Hazır değerler'], ['kvyk', 'KVYK'], ['aktif', 'Toplam aktif'], ['ozkaynak', 'Özkaynak'], ['satis', 'Net satışlar'], ['smm', 'SMM'], ['alacak', 'Ticari alacaklar'], ['fgider', 'Finansman gideri']].forEach(([k, ad]) => poz(p, k, ad, true));
    ['fvok', 'netkar'].forEach((k) => gerek(Number.isFinite(p[k]), 'FVÖK ve net kâr sayı olmalı.'));
    poz(p, 'aktif', 'Toplam aktif'); poz(p, 'satis', 'Net satışlar');
    gerek(p.ozkaynak <= p.aktif && p.donen <= p.aktif, 'Dönen varlık ve özkaynak toplam aktiften büyük olamaz.');
    const K = ['donen', 'stok', 'hazir', 'kvyk', 'aktif', 'ozkaynak', 'satis', 'smm', 'alacak', 'fgider', 'fvok', 'netkar'];
    const AD = ['Dönen varlıklar', 'Stoklar', 'Hazır değerler', 'Kısa vadeli yabancı kaynaklar', 'Toplam aktif', 'Özkaynak', 'Net satışlar', 'Satışların maliyeti', 'Ticari alacaklar', 'Finansman gideri', 'FVÖK', 'Net kâr'];
    const g = girdiler(K.map((k, i) => [AD[i], p[k], 'tl', k])); const R = g.ref;
    const bol = (a, b) => (b ? a / b : null);
    const O = [
      ['Cari oran', bol(p.donen, p.kvyk), `${R.donen}/${R.kvyk}`, 'sayi', '1,5-2 genel kabul'], ['Asit-test oranı', bol(p.donen - p.stok, p.kvyk), `(${R.donen}-${R.stok})/${R.kvyk}`, 'sayi', '≈ 1'], ['Nakit oranı', bol(p.hazir, p.kvyk), `${R.hazir}/${R.kvyk}`, 'sayi', '≈ 0,20'],
      ['Borç / aktif', bol(p.aktif - p.ozkaynak, p.aktif), `(${R.aktif}-${R.ozkaynak})/${R.aktif}`, 'yuzde', '≈ %50'], ['Faiz karşılama', bol(p.fvok, p.fgider), `${R.fvok}/${R.fgider}`, 'sayi', '> 3'],
      ['Stok devir hızı', bol(p.smm, p.stok), `${R.smm}/${R.stok}`, 'sayi', 'Sektöre göre'], ['Stokta kalma (gün)', p.smm ? 365 * p.stok / p.smm : null, `365*${R.stok}/${R.smm}`, 'sayi', 'Düşük iyi'], ['Alacak tahsil süresi (gün)', 365 * p.alacak / p.satis, `365*${R.alacak}/${R.satis}`, 'sayi', 'Vadeyle karşılaştır'],
      ['Brüt kâr marjı', (p.satis - p.smm) / p.satis, `(${R.satis}-${R.smm})/${R.satis}`, 'yuzde', 'Sektöre göre'],
      ['DuPont 1: net kâr marjı', p.netkar / p.satis, `${R.netkar}/${R.satis}`, 'yuzde', ''], ['DuPont 2: aktif devir hızı', p.satis / p.aktif, `${R.satis}/${R.aktif}`, 'sayi', ''], ['DuPont 3: özkaynak çarpanı', bol(p.aktif, p.ozkaynak), `${R.aktif}/${R.ozkaynak}`, 'sayi', ''],
      ['ROA', p.netkar / p.aktif, `${R.netkar}/${R.aktif}`, 'yuzde', ''], ['ROE (DuPont çarpımı)', bol(p.netkar, p.ozkaynak), 'B11*B12*B13', 'yuzde', '']
    ];
    return {
      ozet: [oz('Cari oran', O[0][1], 'sayi'), oz('Borç / aktif', O[3][1], 'yuzde'), oz('Net kâr marjı', O[9][1], 'yuzde'), oz('Aktif devir hızı', O[10][1], 'sayi'), oz('Özkaynak çarpanı', O[11][1], 'sayi'), oz('ROE', O[13][1], 'yuzde')],
      tablolar: [g.sayfa, { ad: 'Oranlar', sutunlar: [col('Oran', 'metin'), col('Değer', 'sayi'), col('Kaba ölçü', 'metin')], satirlar: O.map((x) => [x[0], x[1] === null ? 'Hesaplanamaz' : c(x[1], x[2], x[3]), x[4]]) }],
      grafik: { tur: 'pasta', baslik: 'Kaynak yapısı (TL)', etiketler: ['KVYK', 'UVYK', 'Özkaynak'], seriler: [{ ad: 'Kaynak', degerler: [p.kvyk, Math.max(0, r2(p.aktif - p.ozkaynak - p.kvyk)), p.ozkaynak] }] },
      notlar: ['Kaba ölçüler sektöre göre değişir; önceki dönem ve sektör ortalamasıyla karşılaştır (TCMB sektör bilançoları).', 'ROE = net kâr marjı × aktif devir hızı × özkaynak çarpanı.']
    };
  }

  const S = (k, ad, v, tur = 'sayi') => ({ k, ad, v, tur });
  const sec = (k, ad, v, secenek) => ({ k, ad, v, tur: 'sec', secenek });
  const YIL = Array.from({ length: 15 }, (_, i) => 2026 + i).filter(yilHazir).map((y) => [String(y), String(y)]); // tutarları onaylanan yeni yıl listeye kendiliğinden girer
  const SABLONLAR = [
    { id: 'kidem', ad: 'Kıdem / İhbar / Fazla mesai', hesapla: kidem, alanlar: [S('giris', 'İşe giriş', '2021-03-15', 'tarih'), S('cikis', 'Son çalışma günü', '2026-11-30', 'tarih'), S('giydirilmis', 'Giydirilmiş brüt (TL)', '65.000'), S('ciplak', 'Çıplak brüt (TL)', '55.000'), S('kumulatif', 'Kümülatif GV matrahı (TL)', '0'), S('mesai', 'Fazla mesai (saat)', '0'), S('tavan', 'Kıdem tavanı (boş: 2026 otomatik)', '')] },
    { id: 'bordro', ad: 'Brütten nete bordro', hesapla: bordro, alanlar: [sec('yil', 'Yıl', '2026', YIL), S('brut', 'Aylık brüt (TL)', '60.000'), sec('tesvik', 'İşveren teşviki', 'genel', [['yok', 'Yok'], ['genel', '2 puan'], ['imalat', 'İmalat 5 puan']])] },
    { id: 'oranlar', ad: 'Finansal oran / DuPont', hesapla: oranlar, alanlar: [S('donen', 'Dönen varlıklar', '4.000.000'), S('stok', 'Stoklar', '1.200.000'), S('hazir', 'Hazır değerler', '600.000'), S('kvyk', 'KVYK', '2.500.000'), S('aktif', 'Toplam aktif', '8.000.000'), S('ozkaynak', 'Özkaynak', '3.500.000'), S('satis', 'Net satışlar', '12.000.000'), S('smm', 'SMM', '8.400.000'), S('alacak', 'Ticari alacaklar', '1.800.000'), S('fgider', 'Finansman gideri', '500.000'), S('fvok', 'FVÖK', '1.900.000'), S('netkar', 'Net kâr', '1.050.000')] }
  ];

  // Ham form değerleri → sayıya çevir → hesapla
  function calistir(id, ham = {}) {
    const s = SABLONLAR.find((x) => x.id === id);
    if (!s) throw new Error('Şablon bulunamadı.');
    const p = {};
    s.alanlar.forEach((a) => { const v = ham[a.k] === undefined ? a.v : ham[a.k]; p[a.k] = a.tur === 'sayi' ? sayi(v) : v; });
    const r = s.hesapla(p);
    return { id, ad: s.ad, ...r };
  }

  return { ORAN, yilOran, aktifYil, SABLONLAR, calistir, sayi, hataHucre, r2, tarih, iso, gunFark, gelirVergisi };
}));
