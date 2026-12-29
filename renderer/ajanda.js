/* ============================================================
 * Copilot PRO — Ajanda ve takvim aktarımı (Mevzuat → Ajanda; sesle: "ajandayı aç", "takvim dosyasını indir")
 * TAMAMEN YEREL: ağ ve yapay zekâ yok. Dağınık duran tarihler tek zaman çizgisinde toplanır ve telefonun / Outlook'un takvimine aktarılır.
 *  • Vergi son günleri burada HESAPLANMAZ: vergi_takvimi.js'ten (kanuni gün, VUK md. 18 kaydırması, kayıtlı süre uzatımları) gelir.
 *    Mükellef panosunda şirket varsa onların yükümlülükleri (mukellef.js kalemler: yükümlülük, berat ve takip başlangıcı süzgeci), yoksa
 *    Vergi Takvimi sekmesindeki genel ayar kullanılır. Verildi / Ödendi işaretli kalem ajandaya girmez; aynı gün ve aynı beyan tek satırdır
 *  • Başvuru panosundaki görüşme / aşama tarihleri (Ret hariç) ve nakit planında kasanın ilk kez eksiye düştüğü gün de aynı listededir
 *  • ics(): RFC 5545 takvim dosyası. Olaylar tam gündür; kimlik (UID) kalemden türetilir ve sabittir: aynı dosya yeniden içe aktarılınca
 *    takvim uygulaması olayı çoğaltmak yerine tanır. Satırlar 75 bayttan katlanır, metin kaçışlanır; hatırlatma isteğe bağlıdır
 *  • Geçmişte kalan (gecikmiş) yükümlülük takvime olay olarak yazılmaz; sayısı ekranda ayrıca gösterilir
 * Kayıt: store 'ajandaAyar' → { gun, vergi, basvuru, nakit, hatirlat } (yalnız bu cihazın görünüm tercihi)
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./vergi_takvimi.js') : root.TAKVIM, d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.AJANDA = api;
}(typeof self !== 'undefined' ? self : this, function (T, O) {
  'use strict';
  const { para, gunTr } = O; const EN_COK = 400; const GUNLER = [30, 60, 90]; const HAFTA = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const TUR = Object.freeze({ vergi: 'Vergi', basvuru: 'Görüşme', nakit: 'Nakit' }); const SIRA = Object.keys(TUR);
  // Hatırlatma seçenekleri: olaydan kaç gün önce, saat 09:00'da (0: aynı gün 09:00)
  const HATIRLAT = Object.freeze({ yok: ['Hatırlatma yok', []], gun0: ['Aynı gün 09:00', [0]], gun1: ['1 gün önce 09:00', [1]], gun13: ['1 ve 3 gün önce', [1, 3]], gun137: ['1, 3 ve 7 gün önce', [1, 3, 7]] });
  const ASAMA = Object.freeze({ basvuru: 'Başvuru', ik: 'İK görüşmesi', teknik: 'Teknik görüşme', teklif: 'Teklif' });
  const met = (x, n) => String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n); const isoMu = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  const dizi = (x) => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') : []);
  const ayarTemiz = (a) => { const o = a && typeof a === 'object' ? a : {}; return { gun: GUNLER.includes(o.gun) ? o.gun : 60, vergi: o.vergi !== false, basvuru: o.basvuru !== false, nakit: o.nakit !== false, hatirlat: Object.hasOwn(HATIRLAT, o.hatirlat) ? o.hatirlat : 'gun1' }; };
  const kisa = (l, n = 6) => l.slice(0, n).join(', ') + (l.length > n ? ` (+${l.length - n})` : '');

  /* girdi: { genel: [takvim kalemi], mukellefler: [{ m, kalemler }], gecikmis, basvurular, nakit: [{ anahtar, ad, ilk: { tarih, tutar } }] }
   * genel ve mukellefler[].kalemler, vergi_takvimi.js kalemleridir (son, kalan, ad, donem...). Mükellef varsa genel takvim kullanılmaz */
  function topla(girdi, { an = Date.now(), ayar } = {}) {
    const g = girdi && typeof girdi === 'object' ? girdi : {}; const a = ayarTemiz(ayar); const b = T.bugun(an); const ufuk = T.ek(b, a.gun); const l = []; const icinde = (t) => isoMu(t) && t >= b && t <= ufuk;
    const muk = dizi(g.mukellefler).filter((x) => x.m && Array.isArray(x.kalemler));
    if (a.vergi && muk.length) {
      const m = new Map(); // aynı beyan, aynı son gün → tek satır; bekleyen şirketler ayrıntıda
      muk.forEach((x) => x.kalemler.forEach((k) => { if (k.bitti || !icinde(k.son)) return; const id = `v:${k.id}:${k.son}`; const e = m.get(id) || { id, tarih: k.son, baslik: `${k.ad} · ${k.donem}`, tur: 'vergi', kim: [], not: k.uzatma ? 'Süre uzatımı işlendi.' : k.kaydi ? 'Tatil nedeniyle kaydı (VUK md. 18).' : '' }; e.kim.push(met(x.m.ad, 60)); m.set(id, e); }));
      m.forEach((e) => l.push({ id: e.id, tarih: e.tarih, baslik: e.baslik, tur: e.tur, ayrinti: [`Bekleyen: ${kisa(e.kim.sort((p, q) => p.localeCompare(q, 'tr')))}`, e.not].filter(Boolean).join(' ') }));
    } else if (a.vergi) {
      dizi(g.genel).forEach((k) => { if (!icinde(k.son)) return; l.push({ id: `v:${k.id}:${k.son}`, tarih: k.son, baslik: `${k.ad} · ${k.donem}`, tur: 'vergi', ayrinti: k.uzatma ? `Süre uzatımı: ${met(k.uzatma.not, 120) || 'elle girildi'}` : k.kaydi ? `Kanuni gün ${gunTr(k.yasal)}; tatil nedeniyle kaydı (VUK md. 18).` : '' }); });
    }
    if (a.basvuru) dizi(g.basvurular).forEach((x) => { if (x.asama === 'ret' || !icinde(x.tarih) || !met(x.sirket, 80) || !/^[\w-]{1,40}$/.test(x.id || '')) return; l.push({ id: `b:${x.id}`, tarih: x.tarih, baslik: `${ASAMA[x.asama] || ASAMA.basvuru}: ${met(x.sirket, 80)}`, tur: 'basvuru', ayrinti: met(x.pozisyon, 100) }); });
    if (a.nakit) dizi(g.nakit).forEach((x) => { const i = x.ilk; if (!i || !icinde(i.tarih) || !(Number(i.tutar) < 0)) return; const ad = met(x.ad, 60); l.push({ id: `n:${met(x.anahtar, 40) || 'genel'}`, tarih: i.tarih, baslik: `Nakit açığı${ad && ad !== 'Genel' ? ` (${ad})` : ''}`, tur: 'nakit', ayrinti: `Nakit planına göre kasa bu tarihte ${para(-i.tutar)} TL eksiye düşüyor.` }); });
    l.sort((x, y) => (x.tarih < y.tarih ? -1 : x.tarih > y.tarih ? 1 : SIRA.indexOf(x.tur) - SIRA.indexOf(y.tur) || x.baslik.localeCompare(y.baslik, 'tr')));
    const kalemler = l.slice(0, EN_COK).map((x) => ({ ...x, kalan: Math.round((new Date(`${x.tarih}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000) }));
    const say = Object.fromEntries(SIRA.map((t) => [t, kalemler.filter((x) => x.tur === t).length]));
    return { bugun: b, ufuk, ayar: a, kalemler, say, hafta: kalemler.filter((x) => x.kalan <= 7).length, gecikmis: muk.length && a.vergi ? Math.max(0, Math.floor(Number(g.gecikmis)) || 0) : 0, kesildi: l.length > EN_COK, kaynak: muk.length ? 'mukellef' : 'genel' };
  }
  const gunAdi = (t) => HAFTA[new Date(`${t}T00:00:00Z`).getUTCDay()];
  const kalanMetin = (x) => (x.kalan === 0 ? 'Bugün' : x.kalan === 1 ? 'Yarın' : `${x.kalan} gün`);
  // Gün gün gruplanmış liste: [{ tarih, kalemler }]
  const gunler = (r) => { const m = new Map(); r.kalemler.forEach((x) => { const l = m.get(x.tarih) || []; l.push(x); m.set(x.tarih, l); }); return [...m.entries()].map(([tarih, kalemler]) => ({ tarih, kalemler })); };
  // Panoya kopyalanan düz metin
  function metin(r) {
    if (!r.kalemler.length) return ''; const s = [`Ajanda: ${gunTr(r.bugun)} – ${gunTr(r.ufuk)}`];
    gunler(r).forEach((g) => { s.push(`${gunTr(g.tarih)} ${gunAdi(g.tarih)}`); g.kalemler.forEach((x) => s.push(`  • [${TUR[x.tur]}] ${x.baslik}${x.ayrinti ? ` — ${x.ayrinti}` : ''}`)); });
    return s.join('\r\n');
  }

  /* ---------- iCalendar (RFC 5545) ---------- */
  const kacis = (s) => String(s === null || s === undefined ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  const baytSay = (c) => { const k = c.codePointAt(0); return k < 0x80 ? 1 : k < 0x800 ? 2 : k < 0x10000 ? 3 : 4; };
  // İçerik satırı en çok 75 bayt; devamı CRLF + boşlukla sürer. Çok baytlı harf (ş, ğ, İ) ve vekil çift bölünmez
  function katla(satir) {
    const o = []; let parca = ''; let n = 0;
    for (const c of satir) { const b = baytSay(c); if (n + b > (o.length ? 74 : 75)) { o.push(parca); parca = ''; n = 0; } parca += c; n += b; }
    o.push(parca); return o.join('\r\n ');
  }
  const duzGun = (t) => t.replace(/-/g, ''); const damga = (an) => new Date(an).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const tetik = (n) => (n === 0 ? 'PT9H' : n === 1 ? '-PT15H' : `-P${n - 1}DT15H`); // tam gün olay 00:00'da başlar: n gün önce 09:00
  // → { metin, adet }. Kalem yoksa hata: boş takvim dosyası yazılmaz
  function ics(kalemler, { an = Date.now(), hatirlat = 'gun1' } = {}) {
    const l = dizi(kalemler).filter((x) => isoMu(x.tarih) && met(x.baslik, 200)).slice(0, EN_COK); if (!l.length) throw new Error('Takvime aktarılacak tarih yok.');
    const gunlerOnce = (HATIRLAT[hatirlat] || HATIRLAT.yok)[1]; const z = damga(an); const s = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Copilot PRO//Ajanda//TR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Copilot PRO Ajanda'];
    const gorulen = new Set();
    l.forEach((x) => {
      const uid = `${String(x.id || '').replace(/[^A-Za-z0-9.:-]/g, '-').slice(0, 80) || 'kalem'}@copilotpro.local`; if (gorulen.has(uid)) return; gorulen.add(uid);
      const baslik = met(x.baslik, 200); const ayrinti = met(x.ayrinti, 600);
      s.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${z}`, `DTSTART;VALUE=DATE:${duzGun(x.tarih)}`, `DTEND;VALUE=DATE:${duzGun(T.ek(x.tarih, 1))}`, `SUMMARY:${kacis(baslik)}`);
      if (ayrinti) s.push(`DESCRIPTION:${kacis(ayrinti)}`); s.push(`CATEGORIES:${kacis(TUR[x.tur] || 'Copilot PRO')}`, 'TRANSP:TRANSPARENT');
      gunlerOnce.forEach((n) => s.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${kacis(baslik)}`, `TRIGGER:${tetik(n)}`, 'END:VALARM'));
      s.push('END:VEVENT');
    });
    s.push('END:VCALENDAR'); return { metin: `${s.map(katla).join('\r\n')}\r\n`, adet: gorulen.size };
  }
  return { EN_COK, GUNLER, TUR, HATIRLAT, ASAMA, ayarTemiz, topla, gunler, gunAdi, kalanMetin, metin, ics, katla, kacis, tetik };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.AJANDA && document.getElementById('mevzuatPanel')) (() => {
  const A = window.AJANDA; const M = window.MODUL; const { el, dugme } = M; const T = window.TAKVIM; const O = window.FISORTAK; let kok = null;
  const ayar = () => A.ayarTemiz(store.get('ajandaAyar', null)); const ayarYaz = (ek) => store.set('ajandaAyar', { ...ayar(), ...ek });
  const nesne = (k) => { const v = store.get(k, null); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }; const liste = (k) => { const v = store.get(k, null); return Array.isArray(v) ? v : []; };
  // Ekrandaki kaynaklar → saf girdi. Mükellef kalemleri panonun kendi süzgeciyle, ajandanın ufkuna kadar alınır
  function girdi(an, a) {
    const uz = nesne('vergiUzatma'); const muk = liste('mukellefler'); const K = window.MUKELLEF; const durum = nesne('mukellefDurum');
    const mukellefler = K && muk.length ? muk.map((m) => ({ m, kalemler: K.kalemler(m, durum, an, uz, { geri: 0, ileri: a.gun }) })) : [];
    const pano = mukellefler.length && typeof window.MUKELLEF_PANO === 'function' ? window.MUKELLEF_PANO() : null;
    const nakit = typeof window.NAKIT_OZET === 'function' ? window.NAKIT_OZET().map((x) => ({ anahtar: x.anahtar, ad: x.ad, ilk: x.r && x.r.ozet ? x.r.ozet.ilk : null })) : [];
    return { genel: mukellefler.length ? [] : T.tumu(an, { mukellef: 'kurum', berat: 'ay', ...nesne('takvimAyar') }, uz).filter((k) => k.kalan >= 0), mukellefler, gecikmis: pano ? pano.ozet.gecikmis : 0, basvurular: liste('basvurular'), nakit };
  }
  const hesap = (an = Date.now()) => { const a = ayar(); return A.topla(girdi(an, a), { an, ayar: a }); };
  window.AJANDA_OZET = hesap;

  function ciz() {
    if (!kok) return; kok.textContent = ''; const r = hesap(); const a = r.ayar;
    kok.append(el('div', 'hint', `Vergi son günleri, görüşme tarihleri ve nakit açığı tek zaman çizgisinde. Son günler Vergi Takvimi ile aynı motordan gelir (tatil kaydırması ve kayıtlı uzatmalar dahil)${r.kaynak === 'mukellef' ? '; kaynak: Mükellefler sekmesindeki şirketler, verilen ve ödenen kalemler listelenmez' : '; kaynak: Vergi Takvimi sekmesindeki genel ayar'}. Dosya ve liste bu cihazda üretilir.`));
    const f = el('div', 'st-form'); M.sec(f, 'Ufuk', A.GUNLER.map((g) => [String(g), `Önümüzdeki ${g} gün`]), String(a.gun), (v) => { ayarYaz({ gun: Number(v) }); M.tazele(kok, ciz); });
    M.sec(f, 'Takvim hatırlatması', Object.entries(A.HATIRLAT).map(([k, v]) => [k, v[0]]), a.hatirlat, (v) => { ayarYaz({ hatirlat: v }); M.tazele(kok, ciz); }); kok.append(f);
    const s = el('div', 'sn-bolum'); [['vergi', 'Vergi son günleri'], ['basvuru', 'Görüşme / başvuru tarihleri'], ['nakit', 'Nakit açığı günü']].forEach(([k, ad]) => { const l = el('label', 'chk'); const c = el('input'); c.type = 'checkbox'; c.checked = a[k]; c.addEventListener('change', () => { ayarYaz({ [k]: c.checked }); M.tazele(kok, ciz); }); l.append(c, ` ${ad}`); s.append(l); }); kok.append(s);
    kok.append(M.ozet([['Toplam tarih', String(r.kalemler.length)], ['Bu hafta', String(r.hafta), r.hafta ? 'ms-uyar' : ''], ['Vergi', String(r.say.vergi)], ['Görüşme', String(r.say.basvuru)], ['Nakit uyarısı', String(r.say.nakit), r.say.nakit ? 'ms-kotu' : '']]));
    if (r.gecikmis) { const u = el('div', 'fis-hata'); u.setAttribute('role', 'status'); u.append(el('b', '', `${r.gecikmis} gecikmiş yükümlülük takvime yazılmaz`), el('div', '', 'Son günü geçmiş kalemler Mükellefler sekmesinde durur; verildiyse orada işaretle.')); kok.append(u); }
    if (r.kesildi) kok.append(el('div', 'hint', `Liste ${A.EN_COK} kalemle sınırlıdır; ufku kısalt ya da bir kaynağı kapat.`));
    const d = el('div', 'row');
    d.append(dugme('Takvim Dosyası (.ics)', 'teal', (e) => { let c; try { c = A.ics(hesap().kalemler, { an: Date.now(), hatirlat: ayar().hatirlat }); } catch (h) { return showToast(M.hataMetni(h), 'err'); } return M.indir('studio-save', { tur: 'ics', ad: 'Ajanda', data: c.metin }, e.currentTarget); }),
      dugme('Ajandayı Kopyala', '', () => { const m = A.metin(hesap()); return m ? M.kopyala(m, 'Ajanda panoya kopyalandı.') : showToast('Kopyalanacak tarih yok.', 'err'); }));
    kok.append(d, el('div', 'hint', bridge.mobil ? 'Dosya İndirilenler’e iner: dokununca telefonun takvimi "içe aktar" diye sorar.' : 'Dosya Masaüstüne yazılır: çift tıklayınca Outlook / Takvim içe aktarır; telefona gönderip Google Takvim’e de eklenebilir.'));
    if (!r.kalemler.length) { kok.append(el('div', 'bos', 'Bu ufukta tarih yok. Mükellef ya da başvuru ekleyince, nakit planı açık verince burada görünür.')); return; }
    const g = el('div', 'aj-liste');
    A.gunler(r).forEach((x) => {
      const b = el('div', `aj-gun${x.kalemler[0].kalan <= T.ACIL ? ' aj-acil' : ''}`); const u = el('div', 'aj-bas'); u.append(el('b', '', `${O.gunTr(x.tarih)} ${A.gunAdi(x.tarih)}`), el('span', 'tk-kalan', A.kalanMetin(x.kalemler[0]))); b.append(u);
      x.kalemler.forEach((k) => { const s2 = el('div', 'aj-kalem'); s2.append(el('span', `aj-tur aj-${k.tur}`, A.TUR[k.tur]), el('span', 'aj-ad', k.baslik)); if (k.ayrinti) s2.append(el('span', 'hint', k.ayrinti)); b.append(s2); }); g.append(b);
    });
    kok.append(g);
  }
  M.altSekme('mevzuat', 'ajanda', 'Ajanda', (k) => { kok = k; ciz(); }, ciz);
})();
