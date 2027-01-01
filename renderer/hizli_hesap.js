/* ============================================================
 * Copilot PRO — Hızlı muhasebe hesaplayıcı (Stüdyo → Hesaplayıcı; sesli: "65 bin brütün neti", "100 bin 9/10 tevkifat")
 *  • Bordro, kıdem ve ihbar formülleri finans.js'tedir; burada yalnız çağrılır. Oran ve hadler tr_muhasebe_2026.js'ten tarihe göre gelir
 *  • cozumle(söz): yalnız sözün TAMAMI anlaşılırsa sonuç döner; fazladan tek sözcük bile varsa null (yanlış hesap yapılmaz)
 *  • Kur: TCMB günlük XML'i. Çevrimdışıysa son kaydedilen kur, tarihi ve uyarısıyla kullanılır; kur uydurulmaz
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./hesap.js') : root.HESAP, d ? require('./finans.js') : root.FINANS, d ? require('./tr_muhasebe_2026.js') : root.TR_MUHASEBE_2026, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.HIZLI = api;
}(typeof self !== 'undefined' ? self : this, function (HES, FIN, MUH, O) {
  'use strict';
  const { kr, tl, para, fold } = O; const oran = (tutar, yuzde) => tl(kr(tutar * yuzde / 100)); const yuzde = (x) => `%${Number(x).toLocaleString('tr-TR', { maximumFractionDigits: 4 })}`;
  const PAY = [2, 3, 4, 5, 7, 9, 10]; const KDV = [20, 10, 1]; const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const poz = (x, ad) => { if (!Number.isFinite(x) || x <= 0 || x >= 1e12) throw new Error(`${ad} sıfırdan büyük bir sayı olmalı.`); return x; };

  /* ---------- Brüt ↔ net ---------- */
  const bordro = (brut, yil) => FIN.calistir('bordro', { yil: String(yil), brut, tesvik: 'genel' }).tablolar.find((t) => t.ad === 'Bordro').satirlar; const h = (x) => (x && typeof x === 'object' ? x.v : x);
  function brutNet(brut, { ay = 1, yil = 2026 } = {}) {
    poz(brut, 'Brüt ücret'); const s = bordro(tl(kr(brut)), yil); const r = s[ay - 1].map(h); return { baslik: `${para(brut)} TL brütün neti`, sonuc: r[10], ozet: `${AY[ay - 1]} ${yil} neti ${para(r[10])} TL`, satirlar: [['Brüt ücret', r[1]], ['SGK işçi payı (%14)', -r[2]], ['İşsizlik işçi payı (%1)', -r[3]], ['Gelir vergisi (istisna sonrası)', -r[8]], ['Damga vergisi', -r[9]], ['Net ücret', r[10], true], ['İşveren maliyeti (2 puan teşvikli)', r[13]], ['Aralık neti', h(s[11][10])], ['12 ay ortalama net', tl(Math.round(s.reduce((t, x) => t + kr(h(x[10])), 0) / 12))]], notlar: [`${yil} tarifesi; kümülatif matrah Ocak'tan başlar. BES ve özel kesintiler dahil değildir.`] };
  }
  function netBrut(net, { ay = 1, yil = 2026 } = {}) { // bordro artandır: kuruşa kadar ikiye bölme
    poz(net, 'Net ücret'); const f = (b) => kr(h(bordro(tl(b), yil)[ay - 1][10])); const taban = kr(FIN.yilOran(yil).asgariBrut || 0); if (!taban) brutNet(net, { ay, yil }); if (kr(net) < f(taban)) throw new Error(`${yil} net asgari ücreti ${para(tl(f(taban)))} TL; bunun altında tam ay hesap yapılamaz.`);
    let a = taban; let b = Math.max(taban, kr(net) * 3); while (a < b) { const o = Math.floor((a + b) / 2); if (f(o) < kr(net)) a = o + 1; else b = o; } const r = brutNet(tl(a), { ay, yil }); return { ...r, baslik: `${para(net)} TL netin brütü`, sonuc: tl(a), ozet: `${AY[ay - 1]} ${yil} için brüt ${para(tl(a))} TL` };
  }
  /* ---------- KDV ve tevkifat ---------- */
  function kdv(tutar, { oran: o = 20, pay = 0, dahil = false } = {}) {
    poz(tutar, 'Tutar'); if (!KDV.includes(o)) throw new Error('KDV oranı %1, %10 ya da %20 olmalı.'); if (pay && !PAY.includes(pay)) throw new Error('Tevkifat oranı 2, 3, 4, 5, 7, 9 ya da 10/10 olmalı.');
    const m = dahil ? tl(kr(tutar / (1 + o / 100))) : tl(kr(tutar)); const v = dahil ? tl(kr(tutar) - kr(m)) : oran(m, o); const t = pay ? tl(Math.round(kr(v) * pay / 10)) : 0; const top = tl(kr(m) + kr(v)); const od = tl(kr(top) - kr(t));
    return { baslik: `${para(tutar)} TL ${dahil ? 'KDV dahil' : 'KDV hariç'}, ${yuzde(o)}${pay ? `, ${pay}/10 tevkifat` : ''}`, sonuc: pay ? od : dahil ? m : top, ozet: pay ? `KDV ${para(v)}, tevkifat ${para(t)}, satıcıya ödenecek ${para(od)} TL` : dahil ? `Matrah ${para(m)}, KDV ${para(v)} TL` : `KDV ${para(v)}, toplam ${para(top)} TL`,
      satirlar: [['Matrah', m], [`KDV ${yuzde(o)}`, v], ['KDV dahil toplam', top, !pay], ...(pay ? [[`Tevkif edilen KDV (${pay}/10, KDV-2)`, t], ['Satıcının beyan edeceği KDV', tl(kr(v) - kr(t))], ['Satıcıya ödenecek', od, true]] : [])], notlar: pay ? ['Tevkifat oranı işin türüne göre KDVGUT I/C-2.1.3’ten seçilir; KDV dahil alt sınırı ayrıca kontrol et.'] : [] };
  }
  function iskonto(tutar, oranlar, { kdvOran = 20 } = {}) {
    let m = kr(poz(tutar, 'Tutar')); const l = (Array.isArray(oranlar) ? oranlar : [oranlar]).filter((x) => x !== '' && x !== null); if (!l.length || !l.every((x) => x > 0 && x < 100)) throw new Error('İskonto oranı 0 ile 100 arasında olmalı.'); const s = [['Liste tutarı', tl(m)]]; l.forEach((x, i) => { const d = Math.round(m * x / 100); m -= d; s.push([`${l.length > 1 ? `${i + 1}. ` : ''}iskonto ${yuzde(x)}`, -tl(d)]); }); const v = oran(tl(m), kdvOran);
    return { baslik: `${para(tutar)} TL, ${l.map(yuzde).join(' + ')} iskonto`, sonuc: tl(m), ozet: `İskonto sonrası ${para(tl(m))} TL`, satirlar: [...s, ['Net tutar (KDV matrahı)', tl(m), true], [`KDV ${yuzde(kdvOran)}`, v], ['KDV dahil', tl(m + kr(v))]], notlar: ['Faturada gösterilen iskonto KDV matrahından düşülür (KDVK md. 25).'] };
  }
  function komisyon(tutar, o, { kdvOran = 20 } = {}) { poz(tutar, 'Tutar'); if (!(o > 0 && o < 100)) throw new Error('Komisyon oranı 0 ile 100 arasında olmalı.'); const k = oran(tutar, o); const v = oran(k, kdvOran); return { baslik: `${para(tutar)} TL, ${yuzde(o)} komisyon`, sonuc: k, ozet: `Komisyon ${para(k)}, KDV dahil ${para(tl(kr(k) + kr(v)))} TL`, satirlar: [['İşlem tutarı', tl(kr(tutar))], ['Komisyon', k, true], [`Komisyon KDV ${yuzde(kdvOran)}`, v], ['KDV dahil komisyon', tl(kr(k) + kr(v))], ['Komisyon sonrası kalan (KDV’siz)', tl(kr(tutar) - kr(k))]], notlar: ['Banka komisyonunda KDV yerine BSMV olur.'] }; }
  function kidem(o) { // o: { giris, cikis, giydirilmis, ciplak, kumulatif, tavan }
    const r = FIN.calistir('kidem', { mesai: '0', kumulatif: '0', tavan: '', ...o }); const v = (ad) => { const s = r.tablolar[0].satirlar.find((x) => x[0] === ad); return s ? h(s[1]) : 0; }; const net = tl(kr(v('Kıdem tazminatı (net)')) + kr(v('İhbar tazminatı (net)')));
    return { baslik: 'Kıdem ve ihbar tazminatı', sonuc: net, ozet: `Kıdem net ${para(v('Kıdem tazminatı (net)'))}, ihbar net ${para(v('İhbar tazminatı (net)'))} TL`, satirlar: [['Hizmet', r.ozet[0].v], ['Kıdem tavanı', v('Kıdem tavanı')], ['Kıdem (brüt)', v('Kıdem tazminatı (brüt)')], ['Kıdem damga vergisi', -v('Kıdem damga vergisi')], ['Kıdem (net)', v('Kıdem tazminatı (net)'), true], ['İhbar süresi', r.ozet[2].v], ['İhbar (brüt)', v('İhbar tazminatı (brüt)')], ['İhbar gelir vergisi', -v('İhbar gelir vergisi')], ['İhbar damga vergisi', -v('İhbar damga vergisi')], ['İhbar (net)', v('İhbar tazminatı (net)'), true], ['Toplam net', net, true]], notlar: r.notlar.slice(0, 2) };
  }
  /* ---------- TCMB kuru ---------- */
  const PB = { USD: 'ABD doları', EUR: 'Euro', GBP: 'İngiliz sterlini', CHF: 'İsviçre frangı' };
  function tcmbCoz(xml) {
    const x = String(xml || ''); if (x.length > 400000 || /<!(?:DOCTYPE|ENTITY)/i.test(x)) throw new Error('TCMB yanıtı okunamadı.'); const t = /<Tarih_Date[^>]*\sTarih="(\d{2})\.(\d{2})\.(\d{4})"/.exec(x); if (!t) throw new Error('TCMB yanıtında tarih yok.'); const kur = {};
    for (const pb of Object.keys(PB)) { const b = new RegExp(`<Currency[^>]*\\sCurrencyCode="${pb}"[^>]*>([\\s\\S]{0,1500}?)</Currency>`).exec(x); if (!b) continue; const al = (ad) => { const m = new RegExp(`<${ad}>\\s*([\\d.]+)\\s*</${ad}>`).exec(b[1]); return m ? Number(m[1]) : 0; }; const birim = al('Unit') || 1; const a = al('ForexBuying') / birim; const s = al('ForexSelling') / birim; if (a > 0 && s >= a) kur[pb] = { alis: a, satis: s }; }
    if (!kur.USD && !kur.EUR) throw new Error('TCMB yanıtında kur yok.'); return { tarih: `${t[3]}-${t[2]}-${t[1]}`, kur };
  }
  function doviz(miktar, pb, kayit, { bugun = '' } = {}) {
    poz(miktar, 'Miktar'); const k = kayit && kayit.kur && kayit.kur[pb]; if (!k) throw new Error('Kayıtlı kur yok. İnternet varken "Kuru Güncelle"ye bas ya da kuru elle yaz.'); const n = (v) => v.toLocaleString('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 6 }); const eski = bugun && kayit.tarih ? Math.round((new Date(bugun) - new Date(kayit.tarih)) / 86400000) : 0; const g = O.gunTr(kayit.tarih);
    return { baslik: `${para(miktar)} ${pb}`, sonuc: tl(kr(miktar * k.alis)), ozet: `Döviz alış ${n(k.alis)}: ${para(tl(kr(miktar * k.alis)))} TL (${g})`, satirlar: [['Döviz alış kuru', n(k.alis)], ['Alış kuruyla', tl(kr(miktar * k.alis)), true], ['Döviz satış kuru', n(k.satis)], ['Satış kuruyla', tl(kr(miktar * k.satis))]], notlar: [`${kayit.elle ? 'Elle girilen kur' : 'TCMB gösterge kuru'}, ${g}.`, ...(eski > 4 ? [`UYARI: kur ${eski} gün eski; işlem gününün kuruyla kontrol et.`] : [])] };
  }

  /* ---------- Söz → hesap ---------- */
  const SAYI = { iki: 2, uc: 3, dort: 4, bes: 5, yedi: 7, dokuz: 9, on: 10 };
  const TUTAR = '(\\d[\\d.]*(?:,\\d+)?)(?: (bin|milyon))?(?: (\\d{1,3}))?(?: (?:tl|lira|liranin|liralik|lirayi|liraya|turk lirasi))?'; const SORU = '(?: (?:ne|nedir|kac|kadar|eder|tl|lira|olur|hesapla\\w*|bul|tutar\\w*|yap))*'; const YZ = '(?:%|yuzde) ?(\\d{1,2}(?:,\\d+)?)'; const MAAS = '(?: (?:maas\\w*|ucret\\w*))?';
  const R = (s) => new RegExp(`^${s}${SORU}$`);
  const DOV = { dolar: 'USD', usd: 'USD', euro: 'EUR', avro: 'EUR', eur: 'EUR', sterlin: 'GBP', gbp: 'GBP', frank: 'CHF', chf: 'CHF' }; const DOVIZ = '(dolar|usd|euro|avro|eur|sterlin|gbp|frank|chf)(?:in|un|nun|i|u|yu)?';
  const KALIP = [
    ['brutnet', R(`${TUTAR}(?: aylik)? (?:brut(?:un|u|ten)?|gross)${MAAS} (?:net(?:i|e|in|ini)?|to net)`), (m, t) => ({ tutar: t })], ['brutnet', R(`(?:brut|gross) ${TUTAR}${MAAS} (?:net(?:i|e|ini)?|to net)`), (m, t) => ({ tutar: t })],
    ['netbrut', R(`${TUTAR}(?: aylik)? (?:net(?:in|i|ten)?|net)${MAAS} (?:brut(?:u|e|unu)?|to gross)`), (m, t) => ({ tutar: t })], ['netbrut', R(`net ${TUTAR}${MAAS} (?:brut(?:u|e|unu)?|to gross)`), (m, t) => ({ tutar: t })],
    ['kdv', R(`${TUTAR}(?: ${YZ} kdv(?:li)?)? (\\d{1,2})/10 (?:kdv )?tevkifat\\w*`), (m, t) => ({ tutar: t, oran: m[4] ? Number(m[4]) : 20, pay: Number(m[5]) })],
    ['kdv', R(`${TUTAR} ${YZ} kdv\\w*(?: (dahil|haric))?`), (m, t) => ({ tutar: t, oran: Number(m[4]), dahil: m[5] === 'dahil' })], ['kdv', R(`${TUTAR} kdv\\w*(?: (dahil|haric))?`), (m, t) => ({ tutar: t, oran: 20, dahil: m[4] === 'dahil' })],
    ['iskonto', R(`${TUTAR} ${YZ}(?: (?:arti|ve) ${YZ})? (?:iskonto|indirim)\\w*`), (m, t) => ({ tutar: t, oranlar: [m[4], m[5]].filter(Boolean).map((x) => Number(x.replace(',', '.'))) })], ['komisyon', R(`${TUTAR} ${YZ} komisyon\\w*`), (m, t) => ({ tutar: t, oran: Number(m[4].replace(',', '.')) })],
    ['doviz', R(`${TUTAR} ${DOVIZ}`), (m, t) => ({ tutar: t, pb: DOV[m[4]] })]
  ];
  function cozumle(soz) {
    const ham = String(soz || ''); if (ham.length > 160) return null; let s = fold(ham).replace(/[’'`´‘]/g, ' ').replace(/[?!;:"]/g, ' '); s = s.replace(/\bonda (iki|uc|dort|bes|yedi|dokuz)\b/g, (_, x) => `${SAYI[x]}/10`).replace(/\b(\d|iki|uc|dort|bes|yedi|dokuz) bolu (?:10|on)\b/g, (_, x) => `${SAYI[x] || x}/10`).replace(/\s*\/\s*/g, '/');
    const pay = /(\d{1,2}\/10)/.exec(s); if (pay) s = s.replace(pay[1], ' payyeri '); s = fold(HES.sozRakam(s)); if (pay) s = s.replace('payyeri', pay[1]);
    s = s.replace(/(\d+) (bin|milyon) bucuk/g, (_, a, b) => `${a},5 ${b}`).replace(/(\d+) bucuk/g, '$1,5').replace(/%\s+/g, '%').replace(/[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
    const kur = new RegExp(`^${DOVIZ}(?: kur(?:u|unu)?)?${SORU}$`).exec(s); if (kur && /kur|kac|ne kadar/.test(s)) return { tur: 'doviz', tutar: 1, pb: DOV[kur[1]] };
    for (const [tur, re, f] of KALIP) { const m = re.exec(s); if (!m) continue; const taban = FIN.sayi(m[1]); const t = taban * ({ bin: 1000, milyon: 1e6 }[m[2]] || 1) + (m[3] ? (m[2] === 'milyon' ? Number(m[3]) * 1000 : Number(m[3])) : 0); if (!(t > 0) || (m[3] && !m[2])) return null; const p = f(m, t); if (tur === 'kdv' && (!KDV.includes(p.oran) || (p.pay && !PAY.includes(p.pay)))) return null; if ((tur === 'brutnet' || tur === 'netbrut') && t < 1000) return null; return { tur, ...p }; }
    return null;
  }
  // Yılın ücret tarifesi, asgari ücreti ya da SGK tavanı uygulamaya işlenmediyse hazır olan son yıl kullanılır ama sonuçta açıkça söylenir (kural: finans.js aktifYil)
  const bordroYili = (bugun) => FIN.aktifYil(bugun);
  function hesapla(c, { bugun = '', kur = null } = {}) {
    const ay = Number(String(bugun).slice(5, 7)) || 1; const yil = bordroYili(bugun); const eski = bugun && yil !== Number(bugun.slice(0, 4)); const ek = (r) => (eski ? { ...r, notlar: [`UYARI: ${bugun.slice(0, 4)} ${FIN.yilOran(bugun.slice(0, 4)).gvUcret ? 'asgari ücreti ya da SGK tavanı' : 'ücret tarifesi'} uygulamaya henüz işlenmedi; ${yil} parametreleri kullanıldı.`, ...r.notlar] } : r);
    if (c.tur === 'brutnet') return ek(brutNet(c.tutar, { ay, yil })); if (c.tur === 'netbrut') return ek(netBrut(c.tutar, { ay, yil })); if (c.tur === 'kdv') return kdv(c.tutar, c); if (c.tur === 'iskonto') return iskonto(c.tutar, c.oranlar); if (c.tur === 'komisyon') return komisyon(c.tutar, c.oran); if (c.tur === 'doviz') return doviz(c.tutar, c.pb, kur, { bugun }); throw new Error('Hesap türü bilinmiyor.');
  }
  return { AY, KDV, PAY, PB, brutNet, netBrut, kdv, iskonto, komisyon, kidem, tcmbCoz, doviz, cozumle, hesapla, bordroYili };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('studyoPanel')) (() => {
  const H = window.HIZLI; const M = window.MODUL; const { el, dugme } = M; const say = (x) => window.FINANS.sayi(x); const bugun = () => window.TAKVIM.bugun(Date.now()); let sonucEl = null; let kurEl = null; let hizli = null;
  const kayitliKur = () => { const k = store.get('hizliKur', null); return k && k.kur ? k : null; };
  function yaz(r) { if (!sonucEl) return r; sonucEl.textContent = ''; const k = el('div', 'st-kart'); k.append(el('div', 'st-alt', r.baslik), el('div', 'hh-sonuc', r.ozet), M.tabloCiz({ ad: 'Döküm', sutunlar: [{ ad: 'Kalem', tur: 'metin' }, { ad: 'Tutar (TL)', tur: 'tl' }], satirlar: r.satirlar.map((x) => [x[0], x[1]]) })); r.notlar.forEach((n) => (/^UYARI/.test(n) ? M.rozet(k, false, n.replace(/^UYARI: /, '')) : k.append(el('div', 'hint', n)))); k.append(dugme('Sonucu Kopyala', 'mini', () => M.kopyala([r.baslik, ...r.satirlar.map((x) => `${x[0]}: ${typeof x[1] === 'number' ? M.goster(x[1], 'tl') : x[1]}`)].join('\n'), 'Hesap kopyalandı.'))); sonucEl.append(k); k.scrollIntoView({ block: 'nearest' }); return r; }
  const dene = (f) => { try { yaz(f()); return true; } catch (e) { return showToast(M.hataMetni(e), 'err'); } };
  async function kurGuncelle(sessiz) {
    if (bridge.mobil) return sessiz ? false : showToast('TCMB sitesi telefondan doğrudan okumaya izin vermiyor: kuru elle yaz ya da bilgisayardaki kuru senkronizasyonla al.', 'info'); if (navigator.onLine === false) return sessiz ? false : showToast(kayitliKur() ? 'İnternet yok; son kaydedilen kur kullanılıyor.' : 'İnternet yok ve kayıtlı kur bulunmuyor.', 'err');
    try { const k = H.tcmbCoz(await bridge.invoke('tcmb-kur')); store.set('hizliKur', { ...k, an: Date.now() }); kurCiz(); return sessiz ? true : showToast(`TCMB kuru güncellendi (${window.FISORTAK.gunTr(k.tarih)}).`, 'ok'); } catch (e) { return sessiz ? false : showToast(`Kur alınamadı: ${M.hataMetni(e)}${kayitliKur() ? ' Son kaydedilen kur kullanılıyor.' : ''}`, 'err'); }
  }
  function kurCiz() { if (!kurEl) return; const k = kayitliKur(); kurEl.textContent = k ? `${k.elle ? 'Elle girilen kur' : 'TCMB'} ${window.FISORTAK.gunTr(k.tarih)}: ${Object.entries(k.kur).map(([pb, x]) => `${pb} ${x.alis.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}`).join(' · ')}${navigator.onLine === false ? ' · çevrimdışı, son kayıt' : ''}` : 'Kayıtlı kur yok.'; }
  function calistirSoz(m) { const c = H.cozumle(m); if (!c) throw new Error('Hesabı anlamadım. Örnek: "65 bin brütün neti", "100 bin 9/10 tevkifat".'); return H.hesapla(c, { bugun: bugun(), kur: kayitliKur() }); }
  function kur(kok) {
    const ust = el('div', 'st-form'); hizli = M.girdi(ust, 'Yaz ya da söyle', '', { ipucu: '65 bin brütün neti · 100 bin 9/10 tevkifat · 100 dolar' }); const git = () => dene(() => calistirSoz(hizli.value)); hizli.addEventListener('keydown', (e) => { if (e.key === 'Enter') git(); }); hizli.parentNode.className = 'genis'; kok.append(ust, dugme('Sözü Hesapla', 'primary', git)); sonucEl = el('div', 'alt-ic'); kok.append(sonucEl);
    const bolum = (ad, f) => { const d = el('details'); d.append(el('summary', '', ad)); const fo = el('div', 'st-form'); const [is, etiket] = f(fo); d.append(fo, dugme('Hesapla', '', () => dene(is), etiket)); kok.append(d); return d; }; const yil = H.bordroYili(bugun()); const ayS = String(Number(bugun().slice(5, 7)));
    bolum('Brüt ↔ net maaş', (f) => { const y = M.sec(f, 'Yön', [['brutNet', 'Brütten nete'], ['netBrut', 'Netten brüte']], 'brutNet'); const t = M.girdi(f, 'Aylık tutar (TL)', '65.000', { sayi: true }); const a = M.sec(f, 'Ay', H.AY.map((x, i) => [String(i + 1), x]), ayS); f.append(el('div', 'hint', `${yil} ücret tarifesi`)); return [() => H[y.value](say(t.value), { ay: Number(a.value), yil })]; }).open = true;
    bolum('KDV ve tevkifat', (f) => { const t = M.girdi(f, 'Tutar (TL)', '100.000', { sayi: true }); const d = M.sec(f, 'Tutar', [['', 'KDV hariç'], ['1', 'KDV dahil']], ''); const o = M.sec(f, 'KDV oranı', H.KDV.map((x) => [String(x), `%${x}`]), '20'); const p = M.sec(f, 'Tevkifat', [['0', 'Yok'], ...H.PAY.map((x) => [String(x), `${x}/10`])], '0'); return [() => H.kdv(say(t.value), { oran: Number(o.value), pay: Number(p.value), dahil: !!d.value })]; });
    bolum('İskonto ve komisyon', (f) => { const t = M.girdi(f, 'Tutar (TL)', '100.000', { sayi: true }); const n = M.sec(f, 'Hesap', [['iskonto', 'İskonto'], ['komisyon', 'Komisyon']], 'iskonto'); const o = M.girdi(f, 'Oran (%)', '10', { sayi: true, not: 'Kademeli iskonto: 10+5' }); const k = M.sec(f, 'KDV oranı', H.KDV.map((x) => [String(x), `%${x}`]), '20'); return [() => (n.value === 'iskonto' ? H.iskonto(say(t.value), o.value.split('+').map(say), { kdvOran: Number(k.value) }) : H.komisyon(say(t.value), say(o.value), { kdvOran: Number(k.value) }))]; });
    bolum('Kıdem ve ihbar tazminatı', (f) => { const g = M.girdi(f, 'İşe giriş', '', { tip: 'date' }); const c = M.girdi(f, 'Son çalışma günü', bugun(), { tip: 'date' }); const b = M.girdi(f, 'Giydirilmiş brüt (TL)', '65.000', { sayi: true }); const k = M.girdi(f, 'Kümülatif GV matrahı', '0', { sayi: true }); const t = M.girdi(f, 'Kıdem tavanı', '', { sayi: true, ipucu: 'boşsa tarihe göre' }); return [() => H.kidem({ giris: g.value, cikis: c.value, giydirilmis: b.value, ciplak: b.value, kumulatif: k.value || '0', tavan: t.value })]; });
    const dv = bolum('Döviz (TCMB)', (f) => { const t = M.girdi(f, 'Miktar', '1.000', { sayi: true }); const p = M.sec(f, 'Para birimi', Object.entries(H.PB).map(([k, x]) => [k, `${k} ${x}`]), 'USD'); const e = M.girdi(f, 'Kuru elle yaz', '', { sayi: true, ipucu: 'isteğe bağlı' }); return [() => { const v = say(e.value); return H.doviz(say(t.value), p.value, v > 0 ? { tarih: bugun(), elle: true, kur: { [p.value]: { alis: v, satis: v } } } : kayitliKur(), { bugun: bugun() }); }]; }); kurEl = el('div', 'hint'); dv.append(kurEl, dugme('Kuru Güncelle', 'mini', () => kurGuncelle(false))); kurCiz(); if (!kayitliKur() || kayitliKur().tarih < bugun()) kurGuncelle(true);
  }
  M.altSekme('studyo', 'hesaplayici', 'Hesaplayıcı', kur, kurCiz);
  // Sesli komut: hesaplayıcıyı açar, sonucu ekrana yazar ve okunacak kısa özeti döndürür
  window.HIZLI_SOYLE = async (m) => { const c = H.cozumle(m); if (!c) return null; if (c.tur === 'doviz' && (!kayitliKur() || kayitliKur().tarih < bugun())) await kurGuncelle(true); if (!M.ac('studyo', 'hesaplayici')) return null; hizli.value = m; return yaz(calistirSoz(m)); };
})();
