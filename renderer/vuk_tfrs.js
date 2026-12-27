/* ============================================================
 * Copilot PRO — VUK–TFRS fark tablosu ve ertelenmiş vergi (TMS 12)
 * TAMAMEN YEREL: ağ, yapay zekâ, DOM ve depolama yok.
 *   Geçici fark = TFRS defter değeri − vergi değeri (VUK)
 *   Varlıkta fark artıysa, borçta eksiyse vergiye tabi   → ertelenmiş vergi yükümlülüğü (EVY)
 *   Varlıkta fark eksiyse, borçta artıysa indirilebilir → ertelenmiş vergi varlığı (EVA)
 * Oran, farkın kapanacağı yılın KESİNLEŞMİŞ oranıdır (tr_muhasebe_2026.js → HADLER; TMS 12.47). Kesinleşmemiş oran ya da yanıtlanmamış kapsam
 * sorusu varsa vergi hesaplanmaz. Kalıcı farklar (KKEG) tabloya girmez. Ertelenmiş verginin Tekdüzen Hesap Planı'nda hesabı yoktur; kaydı TFRS tablosundadır.
 * ============================================================ */
(function (root, factory) {
  const dugum = typeof module === 'object' && module.exports;
  const api = dugum ? factory(require('./finans.js'), require('./tr_muhasebe_2026.js'), require('./beyanname_motoru.js')) : factory(root.FINANS, root.TR_MUHASEBE_2026, root.BEYANNAME);
  if (dugum) module.exports = api; else root.VUKTFRS = api;
}(typeof self !== 'undefined' ? self : this, function (F, MUH, M) {
  'use strict';
  const { iso, tarih, sayi, gunFark } = F; const r2 = (n) => F.r2(n) + 0; const bos = (v) => v === null || v === undefined || String(v).trim() === ''; const D = (t) => new Date(`${t}T00:00:00Z`);
  const TL = (n) => `${r2(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`; const yz = (n) => `%${String(n).replace('.', ',')}`;
  const ayEk = (t, n) => { const d = D(t); const y = d.getUTCFullYear(); const m = d.getUTCMonth() + n; return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())))); };
  const A = (k, ad, ek = {}) => ({ k, ad, tur: 'sayi', zorunlu: true, ...ek }); const EH = [['hayir', 'Hayır'], ['evet', 'Evet']]; const SIFIR = { zorunlu: false, ipucu: 'Boşsa 0' };

  /* Kalemler. isaret -1: varlığı ya da borcu AZALTAN tutar (karşılık, iskonto) tabloda eksi yazılır. alan: formda sorulanlar */
  const KALEM = Object.freeze({
    amortisman: { ad: 'Amortisman: faydalı ömür farkı', std: 'TMS 16 / VUK md. 313-320', taraf: 'varlik', alan: [A('maliyet', 'Maliyet'), A('alis', 'Kullanıma hazır olduğu tarih', { tur: 'tarih' }), A('vukOmur', 'VUK faydalı ömrü (yıl)', { ust: 50 }), A('tfrsOmur', 'TFRS faydalı ömrü (yıl)', { ust: 100 }), A('kalinti', 'TFRS kalıntı değeri', SIFIR), A('kist', 'Binek otomobil (kıst amortisman)', { tur: 'sec', secenek: EH, zorunlu: false })] },
    mdv: { ad: 'Duran varlık: net değerleri biliyorum', std: 'TMS 16 / TMS 38', taraf: 'varlik', alan: [A('tfrs', 'TFRS net defter değeri'), A('vuk', 'VUK net değeri')] },
    kidem: { ad: 'Kıdem tazminatı karşılığı', std: 'TMS 19', taraf: 'borc', alan: [A('tfrs', 'TFRS karşılığı (372 + 472)'), A('oci', 'Dönemin aktüeryal kaybı (+) / kazancı (−)', { zorunlu: false, negatif: true, ipucu: 'Diğer kapsamlı gelire gider' })] },
    izin: { ad: 'Kullanılmamış izin karşılığı', std: 'TMS 19', taraf: 'borc', alan: [A('tfrs', 'TFRS karşılığı')] },
    stok: { ad: 'Stok değer düşüklüğü', std: 'TMS 2 / VUK md. 274, 278', taraf: 'varlik', isaret: -1, alan: [A('tfrs', 'TFRS değer düşüklüğü (158)'), A('vuk', 'VUK\'ça kabul edilen kısım', SIFIR)] },
    tfrs16v: { ad: 'Kiralama: kullanım hakkı varlığı', std: 'TFRS 16', taraf: 'varlik', alan: [A('tfrs', 'Kullanım hakkı varlığı (net)'), A('vuk', 'VUK\'taki varlık', SIFIR)] },
    tfrs16b: { ad: 'Kiralama: kira yükümlülüğü', std: 'TFRS 16', taraf: 'borc', alan: [A('tfrs', 'Kira yükümlülüğü'), A('vuk', 'VUK\'taki borç', SIFIR)] },
    tfrs9: { ad: 'Beklenen kredi zararı / şüpheli alacak', std: 'TFRS 9 / VUK md. 323', taraf: 'varlik', isaret: -1, alan: [A('tfrs', 'TFRS 9 beklenen zarar karşılığı'), A('vuk', 'VUK md. 323 karşılığı (129)', SIFIR)] },
    reeskontA: { ad: 'Alacak reeskontu', std: 'TFRS 9 / VUK md. 281', taraf: 'varlik', isaret: -1, alan: [A('tfrs', 'TFRS iskontosu'), A('vuk', 'VUK reeskontu (122)', SIFIR)] },
    reeskontB: { ad: 'Borç reeskontu', std: 'TFRS 9 / VUK md. 285', taraf: 'borc', isaret: -1, alan: [A('tfrs', 'TFRS iskontosu'), A('vuk', 'VUK reeskontu (322)', SIFIR)] },
    zarar: { ad: 'İndirilebilir geçmiş yıl mali zararı', std: 'TMS 12.34 / KVK md. 9', taraf: 'zarar', alan: [A('tfrs', 'Kullanılması beklenen mali zarar')] },
    diger: { ad: 'Diğer geçici fark', std: 'TMS 12', taraf: '', alan: [A('aciklama', 'Açıklama', { tur: 'metin' }), A('taraf', 'Varlık mı, borç mu?', { tur: 'sec', secenek: [['varlik', 'Varlık'], ['borc', 'Borç / karşılık']] }), A('tfrs', 'TFRS değeri'), A('vuk', 'VUK değeri', SIFIR)] }
  });

  /* ============================ 1) Oran: farkın kapanacağı yılın kesinleşmiş oranı ============================ */
  // o: { tur: 'genel' | 'uretim' | 'finans' | 'ozel', yil, haric: '' | 'evet' | 'hayir', ozel }
  function oranBul(o) {
    const y = Number(o.yil); const gun = `${y}-12-31`; const al = (a) => { const h = y >= 2026 && y < 2100 ? MUH.hadBul(a, gun) : null; return h && h.durum === 'kesin' ? h : null; }; const yok = { oran: null, neden: `${y || '?'} yılı kurumlar vergisi oranı uygulamada kesinleşmiş olarak yok.` }; const g = al('kv.genel');
    if (o.tur === 'ozel') { const v = bos(o.ozel) ? NaN : sayi(o.ozel); return v >= 0 && v <= 60 ? { oran: r2(v), kaynak: 'Kullanıcı seçimi' } : { oran: null, neden: 'Özel oranı 0 ile 60 arasında yaz.' }; }
    if (o.tur === 'finans') { const h = al('kv.finans'); return h ? { oran: h.deger, kaynak: h.kaynak } : yok; } if (!g) return yok; if (o.tur !== 'uretim') return { oran: g.deger, kaynak: g.kaynak };
    const u = al('kv.uretim'); if (!u) return yok; const d = u.deger; if (!d.oran) return { oran: r2(g.deger - d.puan), kaynak: u.kaynak, not: `${y} yılında üretim kazancında ${d.puan} puan indirim uygulanır.` };
    if (o.haric === 'evet') return { oran: g.deger, kaynak: g.kaynak, not: `Kapsam dışı üretim (${d.haric.join(', ')}): genel oran uygulandı.` }; if (o.haric !== 'hayir') return { oran: null, neden: `${yz(d.oran)} için önce kapsam sorusunu yanıtla: ${d.haric.join(', ')} hariçtir.` };
    return { oran: d.oran, kaynak: u.kaynak, not: 'Yalnız üretim kazancına ait farklarda uygulanır; diğer kazanç payı için kalemin oranını ayrıca yaz.' };
  }

  /* ============================ 2) Amortisman: VUK normal yöntem ↔ TFRS doğrusal ============================ */
  function amortisman(g, son) {
    const [y0, m0] = g.alis.split('-').map(Number); const [y1, m1] = son.split('-').map(Number); const i = y1 - y0; const C = g.maliyet; const n = g.vukOmur; let v = 0;
    if (g.alis <= son) {
      if (!g.kist) v = C * Math.min(1, (i * 12 + m1) / (n * 12)); // yılın hangi ayında alınırsa alınsın o yılın tam amortismanı
      else { const N = C / n; const K = N * (13 - m0) / 12; const ilk = i === 0; const L = C - K - N * (n - 2); v = i >= n ? C : ilk ? (n === 1 ? C * (m1 - m0 + 1) / (13 - m0) : N * (m1 - m0 + 1) / 12) : i === n - 1 ? K + N * (n - 2) + L * m1 / 12 : K + N * (i - 1) + N * m1 / 12; } // ayrılmayan kısım son yılda yok edilir (VUK md. 320)
    }
    const ay = Math.round(g.tfrsOmur * 12); const sure = gunFark(D(g.alis), D(ayEk(g.alis, ay))); const gec = Math.min(sure, Math.max(0, gunFark(D(g.alis), D(son)) + 1)); const t = (C - g.kalinti) * gec / sure; return { vukBirikmis: r2(v), tfrsBirikmis: r2(t), sure, gec, ay, vukAy: i * 12 + m1 };
  }

  const SEBEP = {
    amortisman: (e) => (e ? 'VUK amortismanı daha hızlı: TFRS net değeri yüksek, ileride vergi matrahı artar.' : 'TFRS amortismanı daha hızlı: VUK net değeri yüksek, kalan amortisman ileride vergi matrahını azaltır.'), mdv: (e) => (e ? 'TFRS net değeri vergi değerinden yüksek; fark ileride vergilenir.' : 'Vergi değeri daha yüksek; kalan kısım ileride indirilir.'),
    kidem: () => 'Kıdem tazminatı VUK\'ta karşılık ayrılınca değil, ödenince gider yazılır.', izin: () => 'İzin ücreti vergi için hak edilip ödenince gider olur; karşılık o güne kadar geçici farktır.', stok: () => 'VUK değer düşüklüğünü ancak emsal bedel ya da takdir komisyonu kararıyla kabul eder (md. 274, 278).',
    tfrs16v: () => 'VUK faaliyet kiralamasında varlık tanımaz, kira faturası gider yazılır. Varlık ve yükümlülüğün vergisi ayrı hesaplanır (TMS 12.22A).', tfrs16b: () => 'VUK kira yükümlülüğü tanımaz; kira ödendikçe gider olur. Bilançoda netleştirme için cari vergi varlığı ile borcunu mahsup etmeye hukuken uygulanabilir hak ve aynı vergi idaresi birlikte aranır (TMS 12.74).',
    tfrs9: (e) => (e ? 'VUK karşılığı TFRS karşılığından yüksek.' : 'VUK md. 323: dava ya da icra aşamasındaki alacak veya protestoya ya da birden fazla yazılı isteğe rağmen ödenmeyen, yıllık haddi aşmayan küçük alacak için karşılık ayrılır. Beklenen zararın bunu aşan kısmı henüz vergi gideri değildir.'), reeskontA: (e) => (e ? 'VUK reeskontu TFRS iskontosundan yüksek.' : 'VUK yalnız senetli alacağa reeskont kabul eder; TFRS vade farkını bütün alacaklarda ayırır.'), reeskontB: (e) => (e ? 'TFRS iskontosu borcu vergi değerinin altına indirir; fark ileride vergilenir.' : 'VUK borç reeskontu TFRS iskontosundan yüksek.'),
    zarar: () => 'Mali zarar 5 yıl indirilebilir; EVA yalnız yeterli vergi kârı bekleniyorsa yazılır.', diger: (e) => (e ? 'Fark ileride vergi matrahını artırır.' : 'Fark ileride vergi matrahını azaltır.')
  };

  /* ============================ 3) Tek satır ============================ */
  // k: { tur, …alanlar, oran: '' (üstteki oran) | özel yüzde, onceki: önceki dönemin ertelenmiş vergisi (EVA +, EVY −) }
  function satir(k, son, ust) {
    const t = KALEM[k.tur]; const S = { k, tur: k.tur, tamam: false, hatalar: [], uyarilar: [] }; if (!t) { S.hatalar.push('Kalem türünü seç.'); return S; } S.ad = t.ad; S.std = t.std; const g = {}; const hata = (m) => { S.hatalar.push(m); };
    const oku = (a) => {
      const h = k[a.k]; if (a.tur === 'sec') { const v = a.secenek.some((x) => x[0] === h) ? h : ''; if (!v && a.zorunlu) hata(`Eksik: ${a.ad}`); return v; } if (a.tur === 'metin') { const v = String(h || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 80); if (!v && a.zorunlu) hata(`Eksik: ${a.ad}`); return v; }
      if (bos(h)) { if (a.zorunlu) hata(`Eksik: ${a.ad}`); return a.tur === 'tarih' ? null : 0; } if (a.tur === 'tarih') { const d = tarih(String(h).trim()); if (!d) hata(`${a.ad}: gg.aa.yyyy biçiminde yaz.`); return d ? iso(d) : null; }
      const v = typeof h === 'number' ? h : sayi(h); if (!Number.isFinite(v) || Math.abs(v) > 1e12 || (v < 0 && !a.negatif) || (a.ust && (v > a.ust || v <= 0))) { hata(`${a.ad}: geçerli bir ${a.ust ? 'süre' : 'tutar'} değil.`); return 0; } return a.ust ? v : r2(v);
    };
    t.alan.forEach((a) => { g[a.k] = oku(a); }); const onceki = oku(A('onceki', 'Önceki dönem ertelenmiş vergisi', { zorunlu: false, negatif: true })); let oran = ust; if (!bos(k.oran)) { oran = oranBul({ tur: 'ozel', ozel: k.oran }); } if (!oran || oran.oran === null) hata(oran ? oran.neden : 'Vergi oranını seç.');
    if (k.tur === 'amortisman' && !S.hatalar.length) { g.kist = g.kist === 'evet'; if (g.kist && !Number.isInteger(g.vukOmur)) hata('Kıst amortismanda VUK ömrü tam yıl olmalı.'); if (g.kalinti > g.maliyet) hata('Kalıntı değer maliyeti aşıyor.'); if (g.maliyet === 0) hata('Maliyet sıfır olamaz.'); if (!S.hatalar.length) { S.amortisman = amortisman(g, son); g.tfrs = r2(g.maliyet - S.amortisman.tfrsBirikmis); g.vuk = r2(g.maliyet - S.amortisman.vukBirikmis); if (g.alis > son) S.uyarilar.push('Varlık dönem sonunda henüz kullanıma hazır değil: amortisman yok.'); } }
    if (S.hatalar.length) return S; const taraf = t.taraf || g.taraf; const z = t.isaret || 1; const tfrs = r2(z * g.tfrs) + 0; const vuk = r2(z * (g.vuk || 0)) + 0; const fark = r2(tfrs - vuk); const evy = taraf === 'varlik' ? fark > 0 : taraf === 'borc' ? fark < 0 : false; const v = r2(Math.abs(fark) * oran.oran / 100); const net = fark === 0 ? 0 : evy ? -v : v; const oci = r2((g.oci || 0) * oran.oran / 100);
    Object.assign(S, { g, taraf, tfrs, vuk, fark, evy, nitelik: fark === 0 ? 'Fark yok' : evy ? 'Vergiye tabi' : 'İndirilebilir', oran: oran.oran, oranOzel: !bos(k.oran), eva: evy ? 0 : v, evyT: evy ? v : 0, net, onceki, oci, etki: r2(net - onceki - oci), etiket: k.tur === 'diger' ? g.aciklama : t.ad, aciklama: fark === 0 ? 'TFRS ve VUK değeri aynı; ertelenmiş vergi doğmaz.' : SEBEP[k.tur](evy), tamam: true });
    S.oncekiYok = bos(k.onceki) && fark !== 0; if (k.tur === 'zarar' && fark) S.uyarilar.push('Yeterli vergi kârı beklentisini (bütçe, projeksiyon) belgele.'); return S;
  }

  /* p: { son: dönem sonu (ISO), oran: oranBul girdisi, kazanc, mahsup: '' | 'evet' | 'hayir' }
   * kazanc: gelecekte yeterli vergiye tabi kâr bekleniyor mu (EVA'nın tanınma koşulu) · mahsup: TMS 12.74'ün iki koşulu birlikte sağlanıyor mu */
  function tablo(kalemler, p) {
    const ust = oranBul(p.oran); const l = kalemler.map((k) => satir(k, p.son, ust)); const ok = l.filter((x) => x.tamam); const top = (f) => r2(ok.reduce((t, x) => t + f(x), 0)); const eva = top((x) => x.eva); const evy = top((x) => x.evyT);
    const s = { p, ust, satirlar: l, hazir: ok.length > 0 && ok.length === l.length, ozet: { eva, evy, net: r2(eva - evy), onceki: top((x) => x.onceki), oci: top((x) => x.oci), etki: top((x) => x.etki), eksik: l.length - ok.length } };
    // Varlık ve yükümlülük ayrı izlenir: netleri aynı kalsa da hareketleri kayda girer
    const oncEva = top((x) => Math.max(0, x.onceki)); const oncEvy = top((x) => Math.max(0, -x.onceki)); const red = p.kazanc === 'hayir' && eva > 0; s.hareket = red ? [] : hareketler(r2(eva - oncEva), r2(evy - oncEvy), s.ozet); s.kosullar = [];
    if (eva > 0 && p.kazanc !== 'evet') s.kosullar.push(red ? 'Yeterli vergiye tabi kâr beklenmiyor: EVA yalnız aynı dönemlerde kapanacak EVY kadar tanınır (TMS 12.28-29), kalanı dipnotta açıklanır. Kayıt önerilmedi.' : 'EVA, gelecekte yeterli vergiye tabi kâr elde edilmesi olasıysa tanınır (TMS 12.24, 12.27-29). Yukarıdaki soruyu yanıtla ve beklentiyi bütçe ya da projeksiyonla belgele.');
    if (eva > 0 && evy > 0) s.kosullar.push(p.mahsup === 'evet' ? 'TMS 12.74 koşulları sağlanıyor: EVA ve EVY bilançoda net gösterilir.' : 'EVA ve EVY bilançoda ayrı gösterilir. Netleştirme için cari vergi varlığı ile borcunu mahsup etmeye hukuken uygulanabilir hak ve aynı vergi idaresi birlikte aranır (TMS 12.74).');
    s.kayit = red ? 'EVA için yeterli vergiye tabi kâr beklenmiyor; kayıt önerilmedi. Tanınacak kısmı TMS 12.28-29\'a göre belirle.' : kayitMetni(s.hareket); const yok = ok.filter((x) => x.oncekiYok).length; s.uyarilar = yok ? [`${yok} kalemde önceki dönemin ertelenmiş vergisi yazılmadı ve 0 sayıldı: dönem etkisi açılış bakiyesini de içerir.`] : []; return s;
  }
  // Ertelenmiş verginin TDHP'de hesabı yoktur: kod uydurulmaz, TFRS kaydı metinle söylenir
  // Diğer kapsamlı gelire giden vergi kâr veya zarardan ayrı yazılır (TMS 12.61A): bilançodaki net tutar hiç değişmese bile ikisi ayrı harekettir
  function hareketler(dEva, dEvy, o) {
    const s = (ad, v) => ({ ad, borc: v > 0 ? v : 0, alacak: v < 0 ? r2(-v) : 0 }); // v: borç +, alacak −
    return [s('Ertelenmiş Vergi Varlığı', dEva), s('Ertelenmiş Vergi Yükümlülüğü', r2(-dEvy)), s(o.etki > 0 ? 'Ertelenmiş Vergi Geliri' : 'Ertelenmiş Vergi Gideri', r2(-o.etki)), s('Diğer Kapsamlı Gelir vergi etkisi', r2(-o.oci))].filter((x) => x.borc || x.alacak).sort((a, b) => (a.borc ? 0 : 1) - (b.borc ? 0 : 1));
  }
  function kayitMetni(l) {
    if (!l.length) return 'Dönemde ertelenmiş vergi kaydı gerekmiyor.'; const net = l.some((x) => /Varlığı|Yükümlülüğü/.test(x.ad)); return `TFRS kaydı: ${l.map((x) => `${x.ad} (${x.borc ? 'B' : 'A'}) ${TL(x.borc || x.alacak)}`).join(' / ')}.${net ? '' : ' Bilançodaki tutar değişmez; kâr/zarar ile diğer kapsamlı gelir ayrı gösterilir (TMS 12.61A).'} Tekdüzen Hesap Planı'nda hesabı yoktur; VUK defterine yazılmaz.`;
  }

  // Mizandan öneri: yalnız adı belli hesaplar. Alan kendiliğinden dolmaz, kullanıcı "Öneriyi yaz"a basar
  function defterOneri(veri, p) {
    if (!veri) return {}; const H = M.erisim(veri, p); const a = (...k) => { const t = r2(-H.bak(k)); return t > 0 ? t : undefined; }; const b = (k) => { const t = r2(H.bak(k)); return t > 0 ? t : undefined; };
    return { kidem: { tfrs: a('372', '472') }, stok: { tfrs: a('158') }, tfrs9: { vuk: a('129') }, reeskontA: { vuk: a('122') }, reeskontB: { vuk: b('322') } };
  }

  /* ============================ 4) Canlı formüllü çalışma kitabı ============================ */
  function excelBelge(s) {
    const T = (ad, tur = 'tl') => ({ ad, tur }); const mt = (ad) => T(ad, 'metin'); const h = (v, f, t) => ({ v, f, ...(t ? { t } : {}) }); const l = s.satirlar.filter((x) => x.tamam); const am = l.filter((x) => x.amortisman); const AS = "'Amortisman Hesabı'!"; const son = "'Varsayımlar'!$B$2"; const or = "'Varsayımlar'!$B$3";
    const yer = new Map(am.map((x, i) => [x, i + 2])); const gunTr = (t) => t.split('-').reverse().join('.');
    const ana = { ad: 'VUK-TFRS Fark', sutunlar: [mt('Kalem'), mt('Standart / madde'), mt('Taraf'), T('TFRS değeri'), T('VUK değeri'), T('Geçici fark'), mt('Farkın niteliği'), T('Vergi oranı', 'yuzde'), T('EVA'), T('EVY'), T('Önceki dönem net (EVA +, EVY −)'), T('Diğer kapsamlı gelire giden'), T('Dönem kâr/zarar etkisi (gelir +)'), mt('Açıklama')], toplam: [8, 9, 10, 11, 12], satirlar: l.map((x, i) => {
      const n = i + 2; const y = yer.get(x); const dg = `OR(AND(C${n}="Varlık",F${n}>0),AND(C${n}="Borç",F${n}<0))`;
      return [x.etiket, x.std, { varlik: 'Varlık', borc: 'Borç', zarar: 'Mali zarar' }[x.taraf], y ? h(x.tfrs, `${AS}K${y}`) : x.tfrs, y ? h(x.vuk, `${AS}L${y}`) : x.vuk, h(x.fark, `ROUND(D${n}-E${n},2)`), h(x.nitelik, `IF(F${n}=0,"Fark yok",IF(${dg},"Vergiye tabi","İndirilebilir"))`, 'metin'), x.oranOzel ? { v: x.oran / 100, t: 'yuzde' } : h(x.oran / 100, or, 'yuzde'), h(x.eva, `IF(G${n}="İndirilebilir",ROUND(ABS(F${n})*H${n},2),0)`), h(x.evyT, `IF(G${n}="Vergiye tabi",ROUND(ABS(F${n})*H${n},2),0)`), x.onceki, x.g.oci ? h(x.oci, `ROUND(${x.g.oci}*H${n},2)`) : 0, h(x.etki, `ROUND(I${n}-J${n}-K${n}-L${n},2)`), x.aciklama];
    }) };
    const o = s.ozet; const N = l.length + 1; const q = "'VUK-TFRS Fark'!"; const say = (c) => `ROUND(SUM(${q}${c}2:${c}${N}),2)`; const var_ = { ad: 'Varsayımlar', sutunlar: [mt('Varsayım'), mt('Değer'), mt('Kaynak / açıklama')], satirlar: [['Dönem sonu', { v: s.p.son, t: 'tarih' }, ''], ['Vergi oranı', { v: s.ust.oran === null ? null : s.ust.oran / 100, t: 'yuzde' }, [s.ust.kaynak, s.ust.not].filter(Boolean).join(' · ')], ['Farkın kapanacağı yıl', { v: Number(s.p.oran.yil), t: 'metin' }, 'TMS 12.47: farkın kapanacağı dönemde geçerli, raporlama tarihinde yasalaşmış oran']] };
    var_.satirlar[2][1] = String(s.p.oran.yil); const oz = { ad: 'Özet', sutunlar: [mt('Kalem'), T('Tutar')], satirlar: [['Toplam ertelenmiş vergi varlığı (EVA)', h(o.eva, say('I'))], ['Toplam ertelenmiş vergi yükümlülüğü (EVY)', h(o.evy, say('J'))], ['Net ertelenmiş vergi (EVA +, EVY −)', h(o.net, 'ROUND(B2-B3,2)')], ['Önceki dönem net', h(o.onceki, say('K'))], ['Diğer kapsamlı gelire giden', h(o.oci, say('L'))], ['Dönem kâr/zarar etkisi (gelir +, gider −)', h(o.etki, 'ROUND(B4-B5-B6,2)')], [s.kayit, null]] };
    // TFRS kaydı satır satır: borç +, alacak −. Varlık, yükümlülük, kâr/zarar ve diğer kapsamlı gelir ayrı; toplamı sıfırdır
    if (s.hareket.length) { const v = (ad) => r2(s.hareket.filter((x) => ad.test(x.ad)).reduce((t, x) => t + x.borc - x.alacak, 0)) + 0; oz.satirlar.push(['Kayıt (borç +, alacak −): Ertelenmiş vergi varlığı', h(v(/Varlığı/), `ROUND(B2-SUMIF(${q}K2:K${N},">0"),2)`)], ['Kayıt: Ertelenmiş vergi yükümlülüğü', h(v(/Yükümlülüğü/), `ROUND(-B3-SUMIF(${q}K2:K${N},"<0"),2)`)], ['Kayıt: Ertelenmiş vergi geliri / gideri (kâr veya zarar)', h(v(/Geliri|Gideri/), 'ROUND(-B7,2)')], ['Kayıt: Diğer kapsamlı gelir vergi etkisi', h(v(/Kapsamlı/), 'ROUND(-B6,2)')], ['Kontrol: borç − alacak', h(0, 'ROUND(SUM(B9:B12),2)')]); }
    var_.satirlar.push(['Yeterli vergiye tabi kâr beklentisi', { evet: 'Var', hayir: 'Yok' }[s.p.kazanc] || 'Yanıtlanmadı', 'TMS 12.24, 12.27-29: EVA\'nın tanınma koşulu'], ['Hukuken uygulanabilir mahsup hakkı ve aynı vergi idaresi', { evet: 'Sağlanıyor', hayir: 'Sağlanmıyor' }[s.p.mahsup] || 'Yanıtlanmadı', 'TMS 12.74: iki koşul birlikte yoksa EVA ve EVY ayrı gösterilir']);
    const ah = am.length ? [{ ad: 'Amortisman Hesabı', sutunlar: [mt('Varlık'), T('Maliyet'), T('Kullanıma hazır', 'tarih'), T('VUK ömrü (yıl)', 'sayi'), T('TFRS ömrü (yıl)', 'sayi'), T('Kalıntı değer'), T('Geçen gün (TFRS)', 'tam'), T('Toplam gün (TFRS)', 'tam'), T('Birikmiş amortisman TFRS'), T('Birikmiş amortisman VUK'), T('Net değer TFRS'), T('Net değer VUK'), mt('Yöntem')], satirlar: am.map((x, i) => {
      const n = i + 2; const g = x.g; const a = x.amortisman; return [x.etiket, g.maliyet, { v: g.alis, t: 'tarih' }, g.vukOmur, g.tfrsOmur, g.kalinti, h(a.gec, `MIN(H${n},MAX(0,${son}-C${n}+1))`, 'tam'), h(a.sure, `EDATE(C${n},ROUND(E${n}*12,0))-C${n}`, 'tam'), h(a.tfrsBirikmis, `ROUND((B${n}-F${n})*G${n}/H${n},2)`), g.kist || g.alis > s.p.son ? a.vukBirikmis : h(a.vukBirikmis, `ROUND(B${n}*MIN(1,((YEAR(${son})-YEAR(C${n}))*12+MONTH(${son}))/(D${n}*12)),2)`), h(x.tfrs, `ROUND(B${n}-I${n},2)`), h(x.vuk, `ROUND(B${n}-J${n},2)`), g.kist ? 'VUK kıst (binek otomobil), TFRS doğrusal gün' : 'VUK normal, TFRS doğrusal gün'];
    }) }] : [];
    return { ad: `VUK-TFRS Fark ${gunTr(s.p.son)}`, sayfalar: [ana, oz, ...ah, var_] };
  }

  return { KALEM, oranBul, amortisman, satir, tablo, kayitMetni, defterOneri, excelBelge };
}));
