'use strict';
/* ============================================================
 * Prova ölçümleri ve zayıf nokta haritası (29.12.2026) — saf mantık; DOM, ağ, depo, model çağrısı YOK. Arayüzü prova_akis.js çizer.
 *  olc({ metin, soru, sureMs, yazmaMs }) → tek prova cevabının ölçüleri:
 *     kelime, süre, konuşma hızı (kelime/dk; yalnız dikte edilmiş gibi hızlıysa yorumlanır), dolgu sözcükler, cümle uzunluğu,
 *     en çok yinelenen kelime ve davranışsal soruda STAR adımları (Durum / Görev / Eylem / Sonuç). uyarilar: kısa, uygulanabilir öneriler.
 *  kayit(o) → provaHistory satırına eklenecek sayısal alanlar (metin saklanmaz).
 *  harita({ gecmis, havuz, izler, simdi }) → konu başına: prova sayısı, son 3 puanın ortalaması, eğilim, dolgu ortalaması, canlı mülakatta
 *     kısaltılan / düzeltilen cevap sayısı, durum (zayif | gelisiyor | hazir | denenmedi) ve aralıklı tekrar vadesi. En öncelikli konu başta.
 *  agirlik(satir) → soru seçiminde konunun ağırlığı · ilerleme(gecmis) → son provaların puan ve dolgu serisi (grafik.js biçimi)
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PROVA_OLCUM = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const GUN = 86400000;
  const HIZ = { dikte: 70, yavas: 105, hizli: 170 };   // kelime/dk: 70'in altı klavyeyle yazılmıştır, hız yorumlanmaz
  const DOLGU_ESIK = 4;                                 // % : üstü dinleyenin fark ettiği düzey
  const UZUN_CUMLE = 32;                                // kelime
  const HAZIR = 85; const GELISIYOR = 70;               // son 3 provanın ortalaması
  const IZ_GUN = 30;                                    // canlı izler bu kadar gün sayılır
  const IZ_MAX = 200;
  const DAVRANISSAL = 'Davranışsal (STAR)';

  const kucuk = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[’‘]/g, "'");
  const kelimeler = (s) => kucuk(s).replace(/[^\p{L}\p{N}'%-]+/gu, ' ').replace(/(^|\s)-+|-+(?=\s|$)/g, '$1').trim().split(' ').filter(Boolean); // "KDV-1" tek kelimedir
  const yuvarla = (v, n = 0) => { const k = 10 ** n; return Math.round(v * k) / k; };
  const ort = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);

  // Tek başına anlam taşımayan, konuşurken araya giren sözler. Çok kelimeli olanlar önce sayılır
  const DOLGU = ['şöyle ki', 'bir nevi', 'bir şekilde', 'açıkçası', 'aslında', 'yani', 'şey', 'işte', 'hani', 'falan', 'filan', 'ııı', 'ıı', 'eee', 'ee', 'hmm', 'ımm',
    'you know', 'i mean', 'kind of', 'sort of', 'basically', 'actually', 'um', 'uh', 'like', 'well'];
  const BOS = new Set(['olarak', 'ancak', 'çünkü', 'sonra', 'önce', 'kadar', 'için', 'gibi', 'daha', 'bunu', 'şekilde', 'ayrıca', 'which', 'their', 'there', 'about', 'would', 'these', 'those', 'because']);

  function dolguSay(metin) {
    let t = ` ${kelimeler(metin).map((k) => (k === 'ı' ? 'i' : k)).join(' ')} `; // "I mean" → "ı mean" olmasın
    const liste = [];
    for (const d of DOLGU) {
      const parca = t.split(` ${d} `);
      if (parca.length > 1) { liste.push([d, parca.length - 1]); t = parca.join('  '); }
      // art arda yinelenen dolgu ("yani yani") ayırıcıyı paylaşır: bir kez daha bak
      const kalan = t.split(` ${d} `);
      if (kalan.length > 1) { const s = liste.find((x) => x[0] === d); if (s) s[1] += kalan.length - 1; else liste.push([d, kalan.length - 1]); t = kalan.join('  '); }
    }
    liste.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'));
    return { adet: liste.reduce((a, x) => a + x[1], 0), liste };
  }

  /* ---------- STAR ---------- */
  // Kelime başı \b ile aranmaz: JavaScript'te \b yalnız ASCII harfleri tanır, "çıkardım" ve "şirkette" kaçar
  const DAVRANIS_SORU = /(?<![\p{L}\p{N}])(?:bir (?:örnek|durum|an[ıi]|olay)|örnek ver|anlat[ıi]r m[ıi]s[ıi]n|anlat[ıi]n[ıi]z|nas[ıi]l (?:başa ç[ıi]kt[ıi]n|çözdün|davrand[ıi]n|tepki verdin|yönettin)|zorland[ıi]ğ[ıi]n|hata yapt[ıi]ğ[ıi]n|başar[ıi]s[ıi]z olduğun|anlaşmazl[ıi]k|çat[ıi]şma|en (?:büyük|zor) (?:başar|hata|proje|zorluk)|tell (?:me|us) about a time|describe a (?:time|situation)|give (?:me|us) an example|how did you (?:handle|deal|manage|solve))/u;
  const STAR = {
    S: [/(?<![\p{L}\p{N}])(?:çal[ıi]ş[ıi]rken|çal[ıi]şt[ıi]ğ[ıi]m|döneminde|dönemde|geçen (?:y[ıi]l|ay|dönem)|önceki (?:iş|şirket)|şirkette|firmada|projede|bir gün|o s[ıi]rada|when i (?:was|worked)|at my (?:previous|last)|last (?:year|quarter)|in my (?:previous|last) (?:role|job))/u],
    T: [/(?<![\p{L}\p{N}])(?:görevim|sorumluluğum|sorumluydum|hedef(?:im|imiz)?|amac[ıi]m|gerekiyordu|laz[ıi]md[ıi]|benden istenen|yapmam gereken|my (?:task|goal|responsibility)|i was (?:responsible|asked|in charge)|needed to|had to)/u],
    A: [/(?<![\p{L}\p{N}])(?:\p{L}{3,}(?:d[ıiuü]m|t[ıiuü]m)|i (?:did|built|created|prepared|led|fixed|reviewed|reconciled|proposed|analy[sz]ed|contacted|set up|implemented|organi[sz]ed))(?![\p{L}])/u],
    R: [/(?<![\p{L}\p{N}])(?:sonuç(?:ta| olarak)?|sonunda|böylece|sayesinde|bu sayede|azald[ıi]|artt[ıi]|düştü|kazand[ıi]k?|tamamland[ıi]|çözüldü|kapand[ıi]|önledik|önlendi|as a result|resulted in|which (?:led|saved|reduced)|reduced|increased|saved|on time)(?![\p{L}])/u, /(?:%\s?\d|\d\s?%|yüzde \d|\d[\d.,]*\s(?:lira|tl|gün|saat|hafta|ay|days?|hours?|weeks?))/u]
  };
  const STAR_AD = { S: 'Durum', T: 'Görev', A: 'Eylem', R: 'Sonuç' };
  // Türkçe küçültme "I" harfini "ı" yapar ("I was" → "ı was"): İngilizce kalıplar için düz küçültme de denenir
  const ikiHal = (s) => [kucuk(s), String(s || '').toLowerCase()];
  const davranissalMi = (soru) => ikiHal(soru).some((t) => DAVRANIS_SORU.test(t));
  function starBak(metin) {
    const t = ikiHal(metin);
    const var_ = {};
    for (const k of Object.keys(STAR)) var_[k] = STAR[k].some((r) => t.some((x) => r.test(x)));
    return { ...var_, eksik: Object.keys(STAR).filter((k) => !var_[k]) };
  }

  function olc({ metin, soru = '', sureMs = 0, yazmaMs = 0 } = {}) {
    const l = kelimeler(metin);
    const kelime = l.length;
    const sn = sureMs > 0 ? Math.round(sureMs / 1000) : 0;
    const hiz = yazmaMs >= 5000 && kelime >= 8 ? Math.round(kelime / (yazmaMs / 60000)) : 0;
    const sesli = hiz >= HIZ.dikte; // dikteyle söylenmiş: hız konuşma hızı sayılır
    const d = dolguSay(metin);
    const dolguOran = kelime ? yuvarla(d.adet / kelime * 100, 1) : 0;
    const cumleler = String(metin || '').split(/[.!?…]+\s+|\n+/).map((c) => kelimeler(c).length).filter((n) => n > 0);
    const enUzun = cumleler.length ? Math.max(...cumleler) : 0;
    const sayim = new Map();
    l.forEach((k) => { if (k.length >= 5 && !BOS.has(k) && !/^\d/.test(k)) { const g = k.slice(0, 6); sayim.set(g, [(sayim.get(g) || [0])[0] + 1, (sayim.get(g) || [0, k])[1]]); } });
    const [tekrarAdet, tekrarKelime] = [...sayim.values()].sort((a, b) => b[0] - a[0])[0] || [0, ''];
    const tekrar = tekrarAdet >= 4 && tekrarAdet / Math.max(1, kelime) > 0.04 ? { kelime: tekrarKelime, adet: tekrarAdet } : null;
    const gerekli = davranissalMi(soru);
    const star = gerekli ? { gerekli, ...starBak(metin) } : { gerekli: false, eksik: [] };

    const uyarilar = [];
    if (sesli && hiz > HIZ.hizli) uyarilar.push(`Hızlı konuşuyorsun (${hiz} kelime/dk). Cümle sonlarında bir nefes dur; hedef 110–160.`);
    else if (sesli && hiz < HIZ.yavas) uyarilar.push(`Yavaş ve duraksayarak ilerliyorsun (${hiz} kelime/dk). Cevabın iskeletini önce içinden say; hedef 110–160.`);
    if (d.adet >= 2 && dolguOran >= DOLGU_ESIK) uyarilar.push(`Dolgu sözcük çok: ${d.liste.slice(0, 3).map(([k, n]) => `“${k}” ×${n}`).join(', ')}. Yerine kısa bir sessizlik bırak.`);
    if (enUzun > UZUN_CUMLE) uyarilar.push(`En uzun cümlen ${enUzun} kelime. İkiye böl: dinleyen sonunu beklerken başını unutur.`);
    if (tekrar) uyarilar.push(`“${tekrar.kelime}” ${tekrar.adet} kez geçti; bir kısmını eş anlamlısıyla ya da zamirle değiştir.`);
    if (gerekli && star.eksik.length) uyarilar.push(`STAR’da eksik adım: ${star.eksik.map((k) => STAR_AD[k]).join(', ')}.${star.eksik.includes('R') ? ' Sonucu bir rakamla bitir (süre, tutar ya da oran).' : ''}`);
    return { kelime, sn, hiz, sesli, dolgu: { adet: d.adet, oran: dolguOran, liste: d.liste }, cumle: { adet: cumleler.length, ort: yuvarla(ort(cumleler), 1), enUzun }, tekrar, star, uyarilar };
  }

  const sure = (sn) => (sn >= 60 ? `${Math.floor(sn / 60)} dk ${String(sn % 60).padStart(2, '0')} sn` : `${sn} sn`);
  // Sonuç kutusunda gösterilen kısa etiketler: [metin, 'iyi' | 'uyari' | '']
  function etiketler(o) {
    const l = [];
    if (o.sn) l.push([sure(o.sn), '']);
    if (o.hiz) l.push([`${o.hiz} kelime/dk${o.sesli ? '' : ' (yazılı)'}`, !o.sesli ? '' : o.hiz > HIZ.hizli || o.hiz < HIZ.yavas ? 'uyari' : 'iyi']);
    l.push([`dolgu %${String(o.dolgu.oran).replace('.', ',')}`, o.dolgu.adet >= 2 && o.dolgu.oran >= DOLGU_ESIK ? 'uyari' : 'iyi']);
    if (o.cumle.adet) l.push([`cümle ort. ${String(o.cumle.ort).replace('.', ',')} kelime`, o.cumle.enUzun > UZUN_CUMLE ? 'uyari' : '']);
    if (o.star.gerekli) l.push([o.star.eksik.length ? `STAR: ${o.star.eksik.map((k) => STAR_AD[k]).join(', ')} eksik` : 'STAR tam', o.star.eksik.length ? 'uyari' : 'iyi']);
    return l;
  }
  // provaHistory satırına eklenen alanlar: yalnız sayı ve kısa kod; cevap metni saklanmaz
  function kayit(o, konu) {
    const k = { kelime: o.kelime, dolgu: o.dolgu.oran };
    if (konu) k.konu = String(konu).slice(0, 80);
    if (o.sn) k.sn = o.sn;
    if (o.sesli) k.hiz = o.hiz;
    if (o.star.gerekli) k.star = o.star.eksik.join('') || 'tam';
    return k;
  }

  /* ---------- Zayıf nokta haritası ---------- */
  const izTemizle = (l) => (Array.isArray(l) ? l : []).filter((x) => x && typeof x.konu === 'string' && x.konu && ['kisalt', 'duzelt'].includes(x.tur) && Number.isFinite(x.ts))
    .map((x) => ({ konu: x.konu.slice(0, 80), tur: x.tur, ts: x.ts })).slice(-IZ_MAX);
  const aralikGun = (puan) => (puan >= 90 ? 7 : puan >= HAZIR ? 4 : puan >= GELISIYOR ? 2 : 0); // aralıklı tekrar: iyi bilinen konu daha seyrek sorulur

  function harita({ gecmis = [], havuz = [], izler = [], simdi = Date.now() } = {}) {
    const konuOf = new Map(havuz.filter((g) => g && g.id && g.konu).map((g) => [g.id, g.konu]));
    const satir = new Map();
    const al = (konu) => { if (!satir.has(konu)) satir.set(konu, { konu, puanlar: [], dolgular: [], sonTs: 0, canli: 0, soru: 0 }); return satir.get(konu); };
    havuz.forEach((g) => { if (g && g.konu) al(g.konu).soru++; });
    (Array.isArray(gecmis) ? gecmis : []).forEach((h) => {
      if (!h || typeof h.score !== 'number') return;
      const konu = (typeof h.konu === 'string' && h.konu) || konuOf.get(h.id);
      if (!konu) return;
      const s = al(konu);
      s.puanlar.push(h.pass === false ? Math.min(h.score, GELISIYOR - 1) : h.score); // "KALDI" denen prova hazır sayılmaz
      if (typeof h.dolgu === 'number') s.dolgular.push(h.dolgu);
      s.sonTs = Math.max(s.sonTs, Number(h.ts) || 0);
    });
    izTemizle(izler).forEach((x) => { if (simdi - x.ts <= IZ_GUN * GUN) al(x.konu).canli++; });
    const sira = { zayif: 0, denenmedi: 1, gelisiyor: 2, hazir: 3 };
    return [...satir.values()].map((s) => {
      const adet = s.puanlar.length;
      const son = adet ? Math.round(ort(s.puanlar.slice(-3))) : null;
      const egilim = adet >= 4 ? Math.round(ort(s.puanlar.slice(-3)) - ort(s.puanlar.slice(0, Math.min(3, adet - 3)))) : 0;
      const durum = !adet ? (s.canli ? 'zayif' : 'denenmedi') : son < GELISIYOR || s.canli >= 2 ? 'zayif' : son < HAZIR ? 'gelisiyor' : 'hazir';
      const vade = adet ? s.sonTs + aralikGun(son) * GUN : 0;
      return { konu: s.konu, adet, son, egilim, dolgu: s.dolgular.length ? yuvarla(ort(s.dolgular.slice(-3)), 1) : null, canli: s.canli, sonTs: s.sonTs, durum, vade, zamani: simdi >= vade, soru: s.soru };
    }).sort((a, b) => sira[a.durum] - sira[b.durum] || (a.son ?? 50) - (b.son ?? 50) || b.canli - a.canli || a.vade - b.vade || a.konu.localeCompare(b.konu, 'tr'));
  }
  // Soru torbasında SORU başına ağırlık. Önce konunun payı belirlenir (zayıf en sık; vadesi gelmemiş hazır konu en seyrek ama hiç sıfır değil),
  // sonra konudaki soru sayısına bölünür: 30 sorusu olan konu, tek sorusu olan zayıf konuyu bastırmaz
  function agirlik(s) {
    if (!s) return 2;
    const pay = s.durum === 'zayif' ? 20 : s.durum === 'gelisiyor' ? (s.zamani ? 5 : 3) : s.durum === 'denenmedi' ? 2 : (s.zamani ? 2 : 1);
    return Math.max(1, Math.round(pay * 4 / Math.max(1, s.soru)));
  }
  // Canlı sorunun prova konusu: adı soruda geçen konu (en uzun ad kazanır). Uzun kelimeler ilk 5 harfiyle karşılaştırılır: "Kur Değerlemesi" ↔ "kur değerlemesini"
  function konuBul(soru, konular) {
    const kok = (k) => (k.length > 5 ? k.slice(0, 5) : k);
    const s = new Set(kelimeler(soru).map(kok));
    let en = ''; let enAdet = 0;
    for (const konu of konular || []) {
      const k = kelimeler(konu).filter((x) => x.length >= 3 && !['ve', 'ile', 'and'].includes(x));
      if (k.length && k.every((x) => s.has(kok(x))) && (k.length > enAdet || (k.length === enAdet && konu.length > en.length))) { en = konu; enAdet = k.length; }
    }
    return en;
  }
  const DURUM_AD = { zayif: 'zayıf', denenmedi: 'denenmedi', gelisiyor: 'gelişiyor', hazir: 'hazır' };
  function ozet(l) {
    const say = (d) => l.filter((x) => x.durum === d).length;
    return `${say('zayif')} zayıf · ${say('gelisiyor')} gelişiyor · ${say('hazir')} hazır · ${say('denenmedi')} denenmedi`;
  }
  // Son provalar: puan ve dolgu oranı (grafik.js "cizgi" biçimi). En az 2 kayıt yoksa null
  function ilerleme(gecmis, n = 20) {
    const l = (Array.isArray(gecmis) ? gecmis : []).filter((h) => h && typeof h.score === 'number').slice(-n);
    if (l.length < 2) return null;
    const seriler = [{ ad: 'Puan', degerler: l.map((h) => h.score) }];
    if (l.some((h) => typeof h.dolgu === 'number')) seriler.push({ ad: 'Dolgu %', degerler: l.map((h) => (typeof h.dolgu === 'number' ? h.dolgu : null)) });
    return { tur: 'cizgi', baslik: `Son ${l.length} prova`, etiketler: l.map((_, i) => String(i + 1)), seriler };
  }

  return { olc, etiketler, kayit, harita, agirlik, konuBul, ozet, ilerleme, izTemizle, dolguSay, starBak, davranissalMi, sure, DURUM_AD, STAR_AD, DAVRANISSAL, HIZ, HAZIR, GELISIYOR, IZ_MAX };
}));
