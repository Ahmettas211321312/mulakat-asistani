/* ============================================================
 * Copilot PRO — Başvuru ve mülakat takip panosu (Prova → Başvurular)
 * Kayıt: store 'basvurular' → [{ id, sirket, pozisyon, asama, tarih, beklenti, teklif, ilan, sorular, notlar, ts }]
 * "Canlı / Prova'ya Yükle" yeni bir istem ya da bağlam üretmez: şirketi, ilanı ve notu mevcut Şirket Hafızası kayıtlarına yazıp o şirketi seçer.
 * ============================================================ */
(function (root, factory) {
  const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.BASVURU = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ASAMA = Object.freeze({ basvuru: 'Başvuru', ik: 'İK', teknik: 'Teknik', teklif: 'Teklif', ret: 'Ret' }); const EN_COK = 300; const met = (x, n) => String(x === null || x === undefined ? '' : x).replace(/\r\n/g, '\n').trim().slice(0, n); const YASAK = /^(?:__proto__|prototype|constructor|genel)$/i;
  function temiz(x, an) { const s = met(x && x.sirket, 80); if (!s || YASAK.test(s)) throw new Error('Şirket adını yaz.'); return { id: met(x.id, 40), sirket: s, pozisyon: met(x.pozisyon, 100), asama: ASAMA[x.asama] ? x.asama : 'basvuru', tarih: /^\d{4}-\d{2}-\d{2}$/.test(x.tarih || '') ? x.tarih : '', beklenti: met(x.beklenti, 60), teklif: met(x.teklif, 60), ilan: met(x.ilan, 12000), sorular: met(x.sorular, 6000), notlar: met(x.notlar, 6000), ts: an }; }
  function kaydet(l, x, an) { const y = temiz(x, an); if (!y.id) throw new Error('Kayıt kimliği yok.'); const i = l.findIndex((z) => z.id === y.id); if (i < 0 && l.length >= EN_COK) throw new Error(`En çok ${EN_COK} başvuru tutulur; eski bir kaydı sil.`); return i < 0 ? [...l, y] : l.map((z) => (z.id === y.id ? y : z)); }
  const suz = (l, asama) => l.filter((x) => !asama || x.asama === asama).sort((a, b) => (b.tarih || '').localeCompare(a.tarih || '') || (b.ts || 0) - (a.ts || 0)); const say = (l) => Object.fromEntries(Object.keys(ASAMA).map((a) => [a, l.filter((x) => x.asama === a).length]));
  const BAS = '— Başvuru panosu —'; const SON = '— Pano sonu —';
  // Şirketin mevcut notuna dokunmaz: yalnız panodan gelen işaretli bölüm yenilenir. Satır başındaki "!" ve "@" her cevaba eklenen özel satır anlamına geldiği için kaldırılır
  function notBirlestir(eski, x) {
    const g = [x.pozisyon && `Pozisyon: ${x.pozisyon}`, `Aşama: ${ASAMA[x.asama]}`, x.beklenti && `Maaş beklentisi: ${x.beklenti}`, x.teklif && `Teklif: ${x.teklif}`, x.notlar, x.sorular && `Sorulan sorular:\n${x.sorular}`].filter(Boolean).join('\n').split('\n').map((s) => s.replace(/^\s*[!@]+\s*/, '')).join('\n'); const e = String(eski || ''); const a = e.indexOf(BAS); const b = e.indexOf(SON, a); const kalan = (a >= 0 && b > a ? e.slice(0, a) + e.slice(b + SON.length) : e).trim(); return `${kalan}${kalan ? '\n\n' : ''}${BAS}\n${g}\n${SON}`;
  }
  return { ASAMA, EN_COK, temiz, kaydet, suz, say, notBirlestir };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('provaPanel')) (() => {
  const B = window.BASVURU; const M = window.MODUL; const { el, dugme } = M; let kok = null; let suzgec = ''; let acik = ''; const liste = () => { const l = store.get('basvurular', null); return Array.isArray(l) ? l : []; };
  function yukle(x) {
    if (isListening || isStarting) return showToast('Şirket değiştirmek için önce Dinlemeyi durdur.', 'info') && false; flushAllPendingSaves(); const jd = getProfilesObj(); if (x.ilan) jd[x.sirket] = x.ilan; else if (!(x.sirket in jd)) jd[x.sirket] = x.pozisyon ? `Pozisyon: ${x.pozisyon}` : ''; const n = store.get('companyNotes', null) || {};
    store.merge({ jdProfiles: jd, companyNotes: { ...n, [x.sirket]: B.notBirlestir(n[x.sirket], x) } }); loadProfiles(); profileSelect.value = x.sirket; profileSelect.onchange(); if (activeCompanyKey !== x.sirket) return showToast('Şirket seçilemedi.', 'err'); return showToast(`${x.sirket} Canlı ve Prova için yüklendi${x.ilan ? '' : ' (ilan metni boş)'}.`, 'ok');
  }
  function form(x) {
    const k = el('div', 'st-kart'); const f = el('div', 'st-form'); const g = {}; const y = (a, ad, o) => { g[a] = M.girdi(f, ad, x[a] || '', o); }; y('sirket', 'Şirket adı'); y('pozisyon', 'Pozisyon'); g.asama = M.sec(f, 'Aşama', Object.entries(B.ASAMA), x.asama || 'basvuru'); y('tarih', 'Tarih', { tip: 'date' }); y('beklenti', 'Maaş beklentisi'); y('teklif', 'Teklif'); y('ilan', 'İlan metni', { tip: 'uzun' }); y('sorular', 'Sorulan sorular', { tip: 'uzun' }); y('notlar', 'Notlar', { tip: 'uzun' });
    const r = el('div', 'row'); r.append(dugme('Başvuruyu Kaydet', 'primary', () => { try { store.set('basvurular', B.kaydet(liste(), { id: x.id || M.kimlik('p'), ...Object.fromEntries(Object.entries(g).map(([a, i]) => [a, i.value])) }, Date.now())); } catch (e) { return showToast(e.message, 'err'); } acik = ''; ciz(); return showToast('Başvuru kaydedildi.', 'ok'); }), dugme('Kapat', '', () => { acik = ''; ciz(); return true; })); if (x.id) { const s = el('button', 'warn', 'Başvuruyu Sil'); s.type = 'button'; armConfirm(s, 'Başvuruyu Sil', () => { store.set('basvurular', liste().filter((z) => z.id !== x.id)); acik = ''; ciz(); }); r.append(s); } k.append(f, r); return k;
  }
  function ciz() {
    if (!kok) return; kok.textContent = ''; const l = liste(); const n = B.say(l); const c = el('div', 'by-cip'); [['', `Tümü ${l.length}`], ...Object.entries(B.ASAMA).map(([a, ad]) => [a, `${ad} ${n[a]}`])].forEach(([a, ad]) => { const b = el('button', '', ad); b.type = 'button'; b.setAttribute('aria-pressed', String(a === suzgec)); b.addEventListener('click', () => { suzgec = a; ciz(); }); c.append(b); }); kok.append(c, dugme('Yeni Başvuru', 'primary', () => { acik = 'yeni'; ciz(); return true; })); if (acik === 'yeni') kok.append(form({ tarih: window.TAKVIM.bugun(Date.now()) }));
    const s = B.suz(l, suzgec); if (!s.length) kok.append(el('div', 'bos', l.length ? 'Bu aşamada başvuru yok.' : 'Henüz başvuru yok.')); const g = el('div', 'tk-liste'); s.forEach((x) => { if (acik === x.id) { g.append(form(x)); return; } const k = el('article', `tk-kalem bv-${x.asama}`); const u = el('div', 'tk-ust'); u.append(el('b', '', x.sirket), el('span', 'ms-durum', B.ASAMA[x.asama])); k.append(u, el('div', 'hint', [x.pozisyon, window.FISORTAK.gunTr(x.tarih), x.beklenti && `beklenti ${x.beklenti}`, x.teklif && `teklif ${x.teklif}`].filter(Boolean).join(' · '))); if (x.notlar) k.append(el('div', 'bv-not', x.notlar.slice(0, 160))); const r = el('div', 'row'); r.append(dugme('Canlı / Prova’ya Yükle', 'primary', () => yukle(x)), dugme('Başvuruyu Düzenle', '', () => { acik = x.id; ciz(); return true; })); k.append(r); g.append(k); }); kok.append(g);
  }
  M.altSekme('prova', 'basvuru', 'Başvurular', (k) => { kok = k; ciz(); }, ciz);
})();
