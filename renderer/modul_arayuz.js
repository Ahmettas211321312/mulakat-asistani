'use strict';
/* ============================================================
 * Copilot PRO — Yeni modüllerin ortak arayüz parçaları
 *  • Alt sekmeler: mevcut panelin içine "ana" görünümün yanına bölüm ekler. Panelin kendi öğeleri taşınmaz ya da değişmez; başka sekme
 *    seçilince CSS ile gizlenir (index.html [data-alt]). Üst sekme çubuğuna hiçbir şey eklenmez
 *  • Form, tablo, dosya okuma ve ERP aktarım satırı. Hepsi createElement / textContent ile kurulur
 * ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.STUDYO_ARAC) (() => {
  const U = window.STUDYO_ARAC; const { el, dugme } = U; const DEN = window.DENETIM;
  const PANEL = { mevzuat: ['mevzuatPanel', 'mevzuatBtn', 'Duyurular'], beyan: ['beyanPanel', 'beyanBtn', 'Beyanname'], masraf: ['masrafPanel', 'masrafBtn', 'Masraf'], studyo: ['studyoPanel', 'studyoBtn', 'Stüdyo'], prova: ['provaPanel', 'provaBtn', 'Prova'] };
  const kayit = {}; // panel → { cubuk, bolum: { id: { b, kutu, kur, acilinca, kuruldu } } }

  function secAlt(ad, id) {
    const p = kayit[ad]; const panel = $(PANEL[ad][0]); if (!p || (id !== 'ana' && !p.bolum[id])) return false; panel.dataset.alt = id; p.ana.setAttribute('aria-pressed', String(id === 'ana'));
    Object.entries(p.bolum).forEach(([k, x]) => { const a = k === id; x.b.setAttribute('aria-pressed', String(a)); x.kutu.classList.toggle('acik', a); x.kutu.hidden = !a; if (!a) return; if (!x.kuruldu) { x.kuruldu = true; x.kur(x.kutu); } else if (x.acilinca) x.acilinca(); }); panel.scrollTop = 0; return true;
  }
  function altSekme(ad, id, etiket, kur, acilinca) {
    const panel = $(PANEL[ad][0]); let p = kayit[ad];
    if (!p) {
      const cubuk = el('div', 'ms-sekme alt-sekme'); cubuk.setAttribute('role', 'group'); cubuk.setAttribute('aria-label', `${PANEL[ad][2]} bölümleri`); const ana = el('button', '', PANEL[ad][2]); ana.type = 'button'; ana.id = `alt_${ad}`; ana.addEventListener('click', () => secAlt(ad, 'ana')); cubuk.append(ana);
      panel.insertBefore(cubuk, panel.firstElementChild.nextSibling); p = kayit[ad] = { cubuk, ana, bolum: {} }; panel.dataset.alt = 'ana'; ana.setAttribute('aria-pressed', 'true');
    }
    const b = el('button', '', etiket); b.type = 'button'; b.id = `alt_${id}`; b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', () => secAlt(ad, id)); p.cubuk.append(b); const kutu = el('div', 'alt-bolum'); kutu.id = `bolum_${id}`; kutu.hidden = true; panel.append(kutu); p.bolum[id] = { b, kutu, kur, acilinca, kuruldu: false };
  }
  const nerede = (id) => Object.keys(kayit).find((ad) => kayit[ad].bolum[id]) || '';
  // Paneli (kapalıysa) kendi düğmesiyle açar, sonra bölümü seçer
  function ac(ad, id) { const [p, b] = PANEL[ad]; if ($(p).style.display !== 'flex') $(b).click(); return $(p).style.display === 'flex' && secAlt(ad, id); }
  const ana = (ad) => (kayit[ad] ? secAlt(ad, 'ana') : false);

  /* ---------- Form ---------- */
  const alan = (f, ad, i, ipucu) => { const l = el('label'); l.append(el('span', '', ad), i); if (ipucu) l.append(el('small', '', ipucu)); f.append(l); return i; };
  function sec(f, ad, liste, deger, degisti) { const s = el('select'); liste.forEach(([v, m]) => { const o = el('option', '', m); o.value = v; s.append(o); }); s.value = deger; if (degisti) s.addEventListener('change', () => degisti(s.value)); return alan(f, ad, s); }
  function girdi(f, ad, deger, { tip = 'text', ipucu = '', sayi = false, not = '', degisti } = {}) { const i = el(tip === 'uzun' ? 'textarea' : 'input'); if (tip !== 'uzun') { i.type = tip; i.autocomplete = 'off'; } else i.rows = 3; i.value = deger === null || deger === undefined ? '' : String(deger); if (ipucu) i.placeholder = ipucu; if (sayi) i.inputMode = 'decimal'; if (degisti) i.addEventListener('change', () => degisti(i.value)); alan(f, ad, i, not); if (tip === 'uzun') i.parentNode.className = 'genis'; return i; }
  const kimlik = (on) => `${on}${Date.now().toString(36)}${Array.from(crypto.getRandomValues(new Uint32Array(2)), (x) => x.toString(36)).join('')}`;

  /* ---------- Dosya ---------- */
  // .xlsx/.csv → satırlar. En çok başlığı tanınan sayfa alınır; kodlama (UTF-8, UTF-16, Windows-1254) denetim.js'te çözülür
  // bul(satirlar) → { p: eşleşen sütun sayısı } ya da null; verilmezse muhasebe başlıkları aranır
  async function dosyaSatirlari(f, bul = DEN.basliklar, gerekli = 'Tarih, Belge No, Borç, Alacak, Tutar, Bakiye...') {
    if (f.size > 15 * 1024 * 1024) throw new Error('Dosya 15 MB sınırını aşıyor.'); const u = new Uint8Array(await f.arrayBuffer()); if (/\.(csv|txt|tsv)$/i.test(f.name)) return DEN.csvOku(DEN.metinCoz(u));
    const l = (await bridge.invoke('xlsx-read', u)).map((s) => ({ s, b: bul(s.satirlar) })).filter((x) => x.b).sort((p, q) => q.b.p - p.b.p || q.s.satirlar.length - p.s.satirlar.length)[0];
    if (!l) throw new Error(`Hiçbir sayfada tanınan başlık yok (${gerekli}).`); if (l.s.kesik) throw new Error('Sayfa 60.000 satırı aşıyor; dosyayı böl ya da .csv ver.'); return l.s.satirlar;
  }
  // Düğme + gizli dosya seçici + sürükle-bırak. dosyalar: File[]
  // kimlik verilirse giriş `kimlik`, düğme `kimlikBtn` adını alır: "… yükle" sesli komutu düğmeyi bu adla bulur (ana süreçteki sabit liste: index.js SESLI_DOSYA)
  function dosyaAlani({ metin, ipucu, kabul, coklu = false, is, kimlik = '' }) {
    const w = el('div', 'birak'); const i = el('input'); i.type = 'file'; i.accept = kabul; i.multiple = coklu; i.style.display = 'none'; const b = el('button', 'primary', metin); b.type = 'button'; if (kimlik) { i.id = kimlik; b.id = `${kimlik}Btn`; } const calis = async (l) => { const d = [...(l || [])]; if (!d.length || b.disabled) return false; b.disabled = true; try { return await is(coklu ? d : [d[0]]); } catch (e) { return showToast(`Okunamadı: ${U.hataMetni(e)}`, 'err'); } finally { b.disabled = false; } };
    b.addEventListener('click', () => { i.value = ''; i.click(); }); i.addEventListener('change', () => isBildir(i, calis(i.files))); w.append(b, i, el('div', 'hint', ipucu));
    ['dragenter', 'dragover'].forEach((o) => w.addEventListener(o, (e) => { e.preventDefault(); w.classList.add('ustunde'); })); ['dragleave', 'drop'].forEach((o) => w.addEventListener(o, () => w.classList.remove('ustunde'))); w.addEventListener('drop', (e) => { e.preventDefault(); calis(e.dataTransfer && e.dataTransfer.files); }); return w;
  }
  // Panele yanlışlıkla bırakılan dosya pencerede açılmasın
  ['dragover', 'drop'].forEach((o) => document.addEventListener(o, (e) => { if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); }));

  /* ---------- Fiş ve ERP ---------- */
  const YEV = [{ ad: 'Hesap Kodu', tur: 'metin' }, { ad: 'Hesap Adı', tur: 'metin' }, { ad: 'Borç', tur: 'tl' }, { ad: 'Alacak', tur: 'tl' }];
  const fisTablo = (ad, l) => { const d = U.tabloCiz({ ad, sutunlar: YEV, satirlar: l.map((x) => [x.kod, x.ad, x.borc || null, x.alacak || null]), toplam: [2, 3], yevmiye: true }); d.classList.add('fis-tablo'); return d; };
  const kopyala = (metin, mesaj) => { bridge.send('clipboard-write', metin); return showToast(mesaj, 'ok'); };
  // al() → { satirlar, tarih, ad }. Denge kilidi ERP.dosyalar içindedir; tutmayan fişte dosya çıkmaz.
  // Altındaki "Fiş no ve hesap eşleme": başlangıç fiş numarası (aktarımdan sonra kaldığı yerden devam eder) ve program başına hesap kodu eşlemesi; ikisi de bu cihazda saklanır
  const erpAyar = (hedef) => window.ERP.ayarTemiz((store.get('erpAyar', null) || {})[hedef]); const erpAyarYaz = (hedef, ek) => store.set('erpAyar', { ...(store.get('erpAyar', null) || {}), [hedef]: { ...erpAyar(hedef), ...ek } });
  function erpSatiri(al, engel = '') {
    const r = el('div', 'row erp-satir'); const s = el('select'); s.title = 'Muhasebe programı'; s.setAttribute('aria-label', 'Muhasebe programı'); Object.entries(window.ERP.HEDEF).forEach(([k, h]) => { const o = el('option', '', h.ad); o.value = k; s.append(o); }); const son = store.get('erpHedef', 'logo'); s.value = window.ERP.HEDEF[son] ? son : 'logo';
    const t = el('select'); t.setAttribute('aria-label', 'Dosya türü'); [['', 'Önerilen tür'], ['xlsx', '.xlsx'], ['csv', '.csv']].forEach(([v, m]) => { const o = el('option', '', m); o.value = v; t.append(o); }); s.addEventListener('change', () => { store.set('erpHedef', s.value); b.title = window.ERP.HEDEF[s.value].not; });
    const b = dugme('ERP’ye Aktar', '', async (e) => {
      if (engel) return showToast(engel, 'err'); const d = e.currentTarget; let l; let ilk = 1; let adet = 0; try { const x = await al(); if (!x || !x.satirlar || !x.satirlar.length) throw new Error('Aktarılacak fiş yok.'); ilk = no.value.trim() === '' ? erpAyar(s.value).sonraki : Number(no.value.trim()); if (!/^\d*$/.test(no.value.trim())) throw new Error('Başlangıç fiş numarası yalnız rakam olmalı.'); adet = window.ERP.fisSayisi(x.satirlar); l = window.ERP.dosyalar(s.value, x.satirlar, { tarih: x.tarih, ad: x.ad, bicim: t.value, ilkNo: ilk, esleme: erpAyar(s.value).esleme }); } catch (h) { return showToast(U.hataMetni(h), 'err'); }
      let iyi = true; for (const x of l) iyi = (await (x.csv !== undefined ? U.indir('studio-save', { tur: 'csv', ad: x.ad, data: x.csv }, d) : U.indir('xlsx-write', x.belge, d))) && iyi; if (iyi && l.length > 1) showToast(`${l.length} dosya kaydedildi: program bir yüklemede en çok ${window.ERP.HEDEF[s.value].enCokFis} fiş alıyor.`, 'ok');
      if (iyi) { erpAyarYaz(s.value, { sonraki: Math.min(window.ERP.EN_BUYUK_NO, ilk + adet) }); ayarCiz(); } return iyi; // sıradaki aktarım kaldığı numaradan başlar
    }); b.title = window.ERP.HEDEF[s.value].not; r.append(s, t, b);
    const kutu = el('div', 'erp-kutu'); const ay = el('details', 'erp-ayar'); ay.append(el('summary', '', 'Fiş no ve hesap eşleme')); const f = el('div', 'st-form');
    const no = girdi(f, 'Başlangıç fiş no', '', { ipucu: '1', not: 'Programdaki son fişten sonraki numara. Her aktarımdan sonra kendiliğinden ilerler.' }); no.inputMode = 'numeric'; no.className = 'erp-no';
    const es = girdi(f, 'Hesap kodu eşleme (isteğe bağlı)', '', { tip: 'uzun', ipucu: '770.01 = 770.01.001', not: 'Her satıra bir eşleme. Yalnız aktarım dosyasındaki kod değişir.' }); es.className = 'erp-esleme'; const bilgi = el('div', 'hint');
    function ayarCiz() { const a = erpAyar(s.value); no.value = String(a.sonraki); es.value = window.ERP.eslemeYaz(a.esleme); const n = Object.keys(a.esleme).length; bilgi.textContent = `${window.ERP.HEDEF[s.value].ad}: sıradaki fiş ${String(a.sonraki).padStart(5, '0')}${n ? ` · ${n} hesap eşlemesi kayıtlı` : ' · eşleme yok'}`; }
    no.addEventListener('change', () => { const v = no.value.trim(); if (/^\d{1,7}$/.test(v) && Number(v) >= 1) { erpAyarYaz(s.value, { sonraki: Number(v) }); ayarCiz(); } else { showToast('Başlangıç fiş numarası 1 ile 9.999.999 arasında olmalı.', 'err'); ayarCiz(); } });
    const kaydet = dugme('Eşlemeyi Kaydet', '', () => { let c; try { c = window.ERP.eslemeCoz(es.value); } catch (h) { return showToast(U.hataMetni(h), 'err'); } if (c.hata.length) return showToast(`Eşleme okunamadı: ${c.hata.slice(0, 5).join(', ')}. satır. Biçim: 770.01 = 770.01.001`, 'err'); erpAyarYaz(s.value, { esleme: c.harita }); ayarCiz(); return showToast(Object.keys(c.harita).length ? `${Object.keys(c.harita).length} hesap eşlemesi kaydedildi (${window.ERP.HEDEF[s.value].ad}).` : 'Hesap eşlemesi temizlendi.', 'ok'); });
    s.addEventListener('change', ayarCiz); ayarCiz(); ay.append(f, kaydet, bilgi); kutu.append(r, ay); return kutu;
  }
  const acikBolum = (ad) => { const p = kayit[ad]; const x = p && Object.values(p.bolum).find((y) => !y.kutu.hidden); return x ? x.kutu : null; };
  /* ---------- Değer değişince bölümü yeniden kurma ----------
   * Bölümü hemen yeniden kurmak, Tab ile geçilen kutuyu ve fareyle basılmış düğmeyi yok eder: odak sayfaya düşer, tıklama kaybolur.
   * Kurulum bu yüzden bir tur ertelenir; fare basılıysa bırakılması beklenir; sonra odak aynı etiketli kutuya geri verilir */
  let basili = false; let bekleyen = [];
  const birak = () => { basili = false; if (!bekleyen.length) return; const l = bekleyen; bekleyen = []; setTimeout(() => l.forEach((f) => f()), 0); };
  document.addEventListener('pointerdown', () => { basili = true; }, true); document.addEventListener('pointerup', birak, true); document.addEventListener('pointercancel', birak, true);
  function tazele(kok, ciz) {
    const etiket = (l) => { const s = l && l.querySelector('span'); return s ? s.textContent : ''; }; const ayni = (ad) => [...kok.querySelectorAll('label')].filter((x) => etiket(x) === ad);
    const calis = () => {
      const e = document.activeElement; const l = e && kok && kok.contains(e) && e.closest ? e.closest('label') : null; const ad = etiket(l); const sira = ad ? ayni(ad).indexOf(l) : -1;
      ciz(); if (sira < 0) return; const y = ayni(ad)[sira]; const i = y && y.querySelector('input, select, textarea'); if (!i) return; i.focus({ preventScroll: true }); if (i.tagName === 'INPUT' && i.select) i.select();
    };
    setTimeout(() => { if (!basili) { calis(); return; } bekleyen.push(calis); setTimeout(() => { const i = bekleyen.indexOf(calis); if (i >= 0) { bekleyen.splice(i, 1); calis(); } }, 1500); }, 0);
  }
  window.MODUL = { PANEL, altSekme, ac, ana, acikBolum, nerede, el, dugme, alan, sec, girdi, tazele, kimlik, dosyaSatirlari, dosyaAlani, fisTablo, erpSatiri, kopyala, tabloCiz: U.tabloCiz, rozet: U.rozet, indir: U.indir, hataMetni: U.hataMetni, goster: U.goster, ozet(l) { const o = el('div', 'st-ozet'); l.forEach(([ad, v, sinif]) => { const c = el('div', sinif || ''); c.append(el('span', '', ad), el('b', '', typeof v === 'number' ? U.goster(v, 'tl') : v)); o.append(c); }); return o; } };
})();
