'use strict';
/* Beyanname & Mizan Motoru arayüzü. Veri yalnız bellekte durur: store'a, ağa ya da yapay zekâya gönderilmez. */
(() => {
  const panel = $('beyanPanel'); const M = window.BEYANNAME; const XY = window.XLSXYAZ; const DEN = window.DENETIM; if (!panel || !M) return;
  const btn = $('beyanBtn'); const kok = $('beyanSonuc'); const el = (t, c, m) => { const e = document.createElement(t); if (c) e.className = c; if (m !== undefined) e.textContent = m; return e; };
  const dugme = (m, c, f) => { const b = el('button', c, m); b.type = 'button'; b.addEventListener('click', (e) => isBildir(b, f(e))); return b; }; const hata = (e) => stripIpcPrefix(e && e.message ? e.message : e);
  const TL = (v) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); const gun = (d) => (d ? d.split('-').reverse().join('.') : '');
  const goster = (v, t) => (v === null || v === undefined ? 'EKSİK' : typeof v !== 'number' ? v : t === 'yuzde' ? `%${(v * 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}` : t === 'katsayi' ? v.toLocaleString('tr-TR', { maximumFractionDigits: 6 }) : TL(v));
  const durum = (m, kotu) => { $('beyanDurum').textContent = m; $('beyanDurum').classList.toggle('by-hata', !!kotu); };
  let veri = null; let giris = {}; let ek = []; let haric = []; let son = null; let acik = new Set(); let surum = 0;
  const dinleyen = []; const haber = (olay) => dinleyen.forEach((f) => f(olay)); // donem_sonu.js: 'dosya' | 'degisti' (önceki dosyanın yerine geçti) | 'temizle' | 'donem'

  /* ---------- Panel ---------- */
  function kapat() { panel.style.display = 'none'; btn.classList.remove('auto-on'); }
  function ac() { closePanels(); panel.style.display = 'flex'; btn.classList.add('auto-on'); }
  btn.addEventListener('click', () => { if (panel.style.display === 'flex') kapat(); else ac(); }); $('beyanKapat').addEventListener('click', kapat);
  ['settingsBtn', 'notesBtn', 'provaBtn', 'studyoBtn', 'screenBtn'].forEach((id) => { if ($(id)) $(id).addEventListener('click', kapat); }); document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.style.display === 'flex') kapat(); });
  const onceki = window.closeStudyoPanel; window.closeStudyoPanel = () => { if (onceki) onceki(); kapat(); }; // closePanels() bunu çağırır

  window.SEKTOR.SEKTORLER.forEach((s) => { const o = el('option', '', s.ad); o.value = s.id; $('beyanSektor').appendChild(o); });
  // Katalog mizan yüklenmeden de görünür; seçilenler mizanla otomatik gelenlere eklenir, basılan otomatik beyanname gizlenir
  const cipler = new Map();
  M.KATALOG.forEach((g) => {
    $('beyanKatalogIc').appendChild(el('div', 'by-grup', g.grup)); const s = el('div', 'by-cip');
    g.kalem.forEach((k) => { const b = dugme(k.ad, '', () => { if (son && son.beyan.some((x) => x.id === k.id)) { ek = ek.filter((x) => x !== k.id); if (!haric.includes(k.id)) haric.push(k.id); } else { haric = haric.filter((x) => x !== k.id); ek.push(k.id); acik.add(k.id); } hesapla(); }); b.setAttribute('aria-pressed', 'false'); b.dataset.beyan = k.id; cipler.set(k.id, b); s.appendChild(b); }); $('beyanKatalogIc').appendChild(s);
  });
  const cipYenile = () => cipler.forEach((b, id) => b.setAttribute('aria-pressed', String(!!son && son.beyan.some((x) => x.id === id))));
  // Bildirimin dönemi cihazın saat diliminden bağımsız, Türkiye saatine göre seçilir.
  const bugun = new Date(Date.now() + 3 * 3600000);
  const gec = new Date(Date.UTC(bugun.getUTCFullYear(), bugun.getUTCMonth() - 1, 1));
  $('beyanAy').value = String(gec.getUTCMonth() + 1);
  $('beyanYil').value = String(Math.min(2027, Math.max(2026, gec.getUTCFullYear())));

  /* ---------- Dosya ---------- */
  $('beyanDosyaBtn').addEventListener('click', () => { $('beyanDosya').value = ''; $('beyanDosya').click(); });
  const dosyaOku = async (f) => {
    if (!f) return false; const b = $('beyanDosyaBtn'); b.disabled = true; const no = ++surum;
    try {
      if (f.size > 15 * 1024 * 1024) throw new Error('Dosya 15 MB sınırını aşıyor.'); const u = new Uint8Array(await f.arrayBuffer()); let v;
      if (/\.(csv|txt|tsv)$/i.test(f.name)) v = M.oku(M.metinOku(DEN.metinCoz(u)), f.name);
      else { const ss = await bridge.invoke('xlsx-read', u); const uy = ss.map((s) => ({ s, h: M.sutunBul(s.satirlar) })).filter((x) => x.h).sort((p, q) => q.h.p - p.h.p || q.s.satirlar.length - p.s.satirlar.length)[0]; if (uy && uy.s.kesik) throw new Error(`Sayfada ${uy.s.kesik.toLocaleString('tr-TR')} satır var, sınır 60.000: eksik okumamak için dosyayı böl ya da .csv ver.`); if (!uy) throw new Error('Hiçbir sayfada "Hesap Kodu, Borç, Alacak" başlıkları bulunamadı.'); v = M.oku(uy.s.satirlar, f.name); }
      if (no !== surum) return false;
      // Yeni mizan önceki dosyanın elle girilmiş tutarlarını veya ek beyannamelerini devralmasın. İlk mizandan önce katalogdan seçilenler durur
      const olay = veri ? 'degisti' : 'dosya';
      if (veri) { giris = {}; ek = []; acik.clear(); }
      veri = v; haric = []; son = null;
      $('beyanYazdir').textContent = ''; $('beyanKatalog').open = false; if (v.tur === 'muavin') { const t = v.hareketler.map((x) => x.t).sort().pop(); if (t && ['2026', '2027'].includes(t.slice(0, 4))) { $('beyanYil').value = t.slice(0, 4); $('beyanAy').value = String(Number(t.slice(5, 7))); } }
      hesapla(); haber(olay); if (son) $('beyanDurum').scrollIntoView({ block: 'start' }); return true; // sonuçlar, dönem seçimlerinin altında kaybolmaz
    } catch (err) { if (no === surum) { showToast(`Okunamadı: ${hata(err)}`, 'err'); durum(`⚠ ${f.name} okunamadı: ${hata(err)}${veri ? ' Ekrandaki taslak önceki dosyaya ait.' : ''}`, true); } return false; } finally { b.disabled = false; } // bildirim kapanınca neden okunmadığı panelde kalır
  };
  $('beyanDosya').addEventListener('change', (e) => isBildir(e.target, dosyaOku(e.target.files[0])));
  $('beyanTemizle').addEventListener('click', () => { surum++; veri = null; giris = {}; ek = []; haric = []; son = null; acik = new Set(); cipYenile(); kok.textContent = ''; $('beyanYazdir').textContent = ''; durum(''); $('beyanCikti').style.display = 'none'; haber('temizle'); });
  ['beyanAy', 'beyanYil', 'beyanTur', 'beyanKapsam', 'beyanSektor'].forEach((id) => $(id).addEventListener('change', () => { if (['beyanAy', 'beyanYil', 'beyanTur', 'beyanKapsam'].includes(id)) giris = {}; hesapla(); haber('donem'); })); // dönem değişince eski dönemin elle girilen tutarları taşınmaz

  /* ---------- Çizim ---------- */
  function tablo(bas, sat, sayisal) { const w = el('div', 'st-tablo'); w.tabIndex = 0; const t = el('table'); const h = el('thead'); const r = el('tr'); bas.forEach((x, i) => r.appendChild(el('th', sayisal.includes(i) ? 'sayi' : '', x))); h.appendChild(r); t.appendChild(h); const b = el('tbody'); sat.forEach((s) => { const y = el('tr', s.top ? 'top' : ''); s.h.forEach((x, i) => y.appendChild(el('td', sayisal.includes(i) ? 'sayi' : `${String(x).length > 18 ? 'uzun' : ''}${s.alacakli && i === 1 ? ' alacakli' : ''}`.trim(), x))); b.appendChild(y); }); t.appendChild(b); w.appendChild(t); return w; }
  const TB = {
    satir: (b) => tablo(['Satır', 'Tutar'], b.satirlar.map((x) => ({ h: [x.ad, goster(x.v, x.t)], top: x.kalin })), [1]),
    rehber: (b) => tablo(['Kulakçık › satır', 'Yazılacak değer'], b.rehber.map((x) => ({ h: [`${x.kulakcik} › ${x.satir}`, goster(x.v)] })), b.rehber.some((x) => typeof x.v === 'string') ? [] : [1]),
    fis: (f, notsuz) => { const n = notsuz ? 4 : 5; return tablo(['Kod', 'Hesap', 'Borç', 'Alacak', 'Not'].slice(0, n), [...f.satirlar.map((x) => ({ alacakli: !!x.alacak, h: [x.kod, x.ad, x.borc ? TL(x.borc) : '', x.alacak ? TL(x.alacak) : '', x.not].slice(0, n) })), { top: true, h: ['', 'Toplam', TL(f.satirlar.reduce((t, x) => t + x.borc, 0)), TL(f.satirlar.reduce((t, x) => t + x.alacak, 0)), ''].slice(0, n) }], [2, 3]); },
    capraz: (l) => tablo(['Kontrol', 'Durum', 'Fark', 'Beyanname', 'Mizan', 'Açıklama'], l.map((c) => ({ h: [c.ad, { tamam: '✓ Uyumlu', hata: '⚠ Fark var', eksik: 'Eksik bilgi', uyari: '⚠ Kontrol et', bilgi: '✓ Uyumlu (bilgi)' }[c.durum], c.fark === null ? '-' : TL(c.fark), goster(c.beyan), c.mizan === null ? '-' : TL(c.mizan), c.durum === 'tamam' ? '' : c.aciklama] })), [2, 3, 4])
  };
  function bolum(anahtar, baslik, ic, varsayilan) { const d = el('details'); if (acik.has(anahtar) || (varsayilan && !acik.has(`-${anahtar}`))) d.open = true; d.appendChild(el('summary', '', baslik)); ic.forEach((x) => x && d.appendChild(x)); d.addEventListener('toggle', () => { if (d.open) { acik.add(anahtar); acik.delete(`-${anahtar}`); } else { acik.delete(anahtar); acik.add(`-${anahtar}`); } }); return d; }
  const rozet = (iyi, m) => el('div', `st-rozet ${iyi ? 'ok' : 'bad'}`, `${iyi ? '✓' : '⚠'} ${m}`);

  const ust = (m) => { const u = el('div', 'st-ust'); u.appendChild(el('b', '', m)); return u; };

  function form(b) {
    const f = el('div', 'st-form');
    b.alanlar.forEach((a) => {
      const l = el('label', `${a.tur === 'uzun' ? 'genis ' : ''}${a.eksik && a.zorunlu ? 'by-eksik' : ''}`); l.appendChild(el('span', '', `${a.ad}${a.zorunlu ? ' *' : ''}`)); let i;
      if (a.tur === 'sec') { i = el('select'); [['', 'Seç...'], ...a.secenek].forEach(([v, m]) => { const o = el('option', '', m); o.value = v; i.appendChild(o); }); } else if (a.tur === 'uzun') { i = el('textarea'); i.rows = 3; } else { i = el('input'); i.type = 'text'; i.inputMode = a.tur === 'tarih' ? 'text' : 'decimal'; if (a.tur === 'tarih') i.placeholder = 'gg.aa.yyyy'; }
      i.value = giris[a.k] || ''; i.dataset.k = a.k; i.addEventListener('change', () => { giris[a.k] = i.value; setTimeout(() => { const s = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : ''; hesapla(); if (s) { const y = [...kok.querySelectorAll('[data-k]')].find((x) => x.dataset.k === s); if (y) y.focus({ preventScroll: true }); } }, 0); }); l.appendChild(i); if (a.ipucu) l.appendChild(el('small', '', a.ipucu)); f.appendChild(l);
      if (typeof a.oneri === 'number' && a.eksik) l.appendChild(dugme(`Öneriyi yaz: ${TL(a.oneri)}`, 'by-oneri', (e) => { e.preventDefault(); giris[a.k] = TL(a.oneri); hesapla(); })); // kullanıcı basmadan alan dolmaz
    }); return f;
  }
  const sonGun = (b) => b.sure.metin || gun(b.sure.son);
  function beyanKart(b) {
    const k = el('div', `st-kart ${b.kilitli ? 'by-kilit' : 'by-hazir'}`); k.dataset.beyan = b.id; const u = el('div', 'st-ust'); u.appendChild(el('b', '', b.ad)); u.appendChild(el('span', '', `Son gün ${sonGun(b)}`)); k.appendChild(u);
    if (b.gerekmez) k.appendChild(rozet(true, 'Mizana göre gerekmiyor')); else if (b.kilitli) k.appendChild(rozet(false, `Kilitli — ${b.kilit.length} eksik/hata: ${b.kilit.slice(0, 3).join(' · ')}${b.kilit.length > 3 ? ' …' : ''}`)); else k.appendChild(rozet(true, b.sonuc ? `${b.sonuc.ad}: ${TL(b.sonuc.v)} TL` : b.id === 'notlar' ? 'Bilgi listesi' : 'Ödenecek tutar yok'));
    b.uyarilar.forEach((x) => k.appendChild(rozet(false, x)));
    if (b.alanlar.length) { const bosS = b.alanlar.filter((a) => a.eksik && a.zorunlu && a.tur === 'sayi'); const n = b.alanlar.filter((a) => a.eksik && a.zorunlu).length; k.appendChild(bolum(b.id, `Eksik Bilgi Girişi${n ? ` (${n} zorunlu alan boş)` : ' ✓'}`, [form(b), bosS.length > 1 ? dugme(`Boş ${bosS.length} tutar bende yok (0 yaz)`, '', () => { bosS.forEach((a) => { giris[a.k] = '0'; }); hesapla(); }) : null])); }
    if (!b.gerekmez) { if (b.satirlar.length) k.appendChild(bolum(`${b.id}-t`, 'Taslak tablo', [TB.satir(b)], !b.kilitli)); k.appendChild(bolum(`${b.id}-r`, 'BDP / e-Beyanname doldurma rehberi', [TB.rehber(b), el('div', 'hint', 'e-Beyan ekranında kulakçık adı biraz farklı olabilir. "EKSİK" yazan satırı doldurmadan onaylama.')])); }
    if (b.fisler.length) k.appendChild(bolum(`${b.id}-f`, `Yevmiye fişleri (${b.fisler.length})`, b.fisler.flatMap((f) => [el('div', 'st-alt', `${f.ad}${f.tarih ? ` · ${gun(f.tarih)}` : ''}`), TB.fis(f, true), ...f.satirlar.filter((x) => x.not).map((x) => el('div', 'hint', `${x.kod}: ${x.not}`))]).concat(window.MODUL ? [window.MODUL.erpSatiri(() => ({ satirlar: b.fisler.flatMap((f, i) => f.satirlar.map((x) => ({ ...x, fis: String(i + 1), tarih: f.tarih || '' }))), tarih: new Date(Date.UTC(son.p.yil, son.p.ay, 0)).toISOString().slice(0, 10), ad: b.ad }))] : []))); b.notlar.forEach((x) => k.appendChild(el('div', 'hint', x))); return k;
  }
  // Yılın kesinleşen kuralları ile Resmî Gazete'de bekleyen hadleri ayrı tablolardadır; bekleyen için rakam gösterilmez
  const hadTablo = (h) => ({
    kesin: tablo(['Kural', 'Değer', 'Geçerlilik', 'Kaynak'], h.kesin.map((x) => ({ h: [x.ad, M.hadMetni(x), M.hadSure(x), x.kaynak] })), []),
    bekliyor: tablo(['Had', 'Durum', 'Beklenen düzenleme'], h.bekliyor.map((x) => ({ h: [x.ad, 'Bekliyor', x.kaynak] })), [])
  });
  const hadMesaj = (h) => `${h.yil} için ${h.bekliyor.length} had Resmî Gazete'de henüz kesinleşmedi: tahmin yazılmaz, bunlara bağlı tahakkuk ve fiş kilitli kalır.`;
  function hadKart(h) {
    const k = el('div', 'st-kart'); k.appendChild(ust(`${h.yil} oran ve hadleri`)); const t = hadTablo(h); k.appendChild(rozet(true, `${h.kesin.length} kural kesinleşti`)); if (h.bekliyor.length) k.appendChild(rozet(false, hadMesaj(h)));
    k.appendChild(bolum('had-kesin', `Kesinleşen ${h.yil} kuralları (${h.kesin.length})`, [t.kesin])); if (h.bekliyor.length) k.appendChild(bolum('had-bekliyor', `Resmî Gazete'de bekleyen ${h.yil} hadleri (${h.bekliyor.length})`, [t.bekliyor])); k.appendChild(el('div', 'hint', window.HESAP.PLAN_NOTU.tr)); return k;
  }
  // Mizan bulguları maskelenip yuvarlanarak Prova'ya soru olarak eklenebilir (vaka_akis.js)
  function vakaSatiri(l) { const v = l.filter((x) => x.vaka).slice(0, 8); if (!window.vakaDugme || !v.length) return null; const r = el('div', 'row st-dugme'); v.forEach((x) => r.appendChild(window.vakaDugme(() => ({ tur: 'mizan', vaka: x.vaka }), `Provaya ekle: ${x.vaka.tip === 'ters' ? `${x.vaka.kod} ters bakiye` : x.ad}`))); return r; }
  function hesapla() {
    if (!veri && !ek.length) { son = null; kok.textContent = ''; durum(''); $('beyanCikti').style.display = 'none'; cipYenile(); return; } const ad = window.SEKTOR.bul;
    try { son = M.hazirla(veri, { sektor: $('beyanSektor').value, tur: $('beyanTur').value, yil: $('beyanYil').value, ay: $('beyanAy').value, kapsam: $('beyanKapsam').value }, giris, ek, haric); } catch (e) { son = null; kok.textContent = ''; $('beyanCikti').style.display = 'none'; durum(hata(e), true); cipYenile(); return; } cipYenile();
    const y = panel.scrollTop; kok.textContent = ''; const s = son.p.sektor && ad(son.p.sektor); durum(!veri ? 'Mizan yüklenmedi: elle girilen bilgilerle taslak. KDV-1, geçici ve yıllık vergi için mizan gerekir.' : `${veri.ad} · ${veri.tur === 'muavin' ? `muavin, ${veri.hareketler.length} hareket` : `mizan, ${veri.hesaplar.length} hesap`} · sektör: ${s ? s.ad : 'belirlenemedi, listeden seç'}`); $('beyanCikti').style.display = '';
    if (son.gelecekYil) kok.appendChild(hadKart(son.hadler));
    if (veri) { const sk = el('div', 'st-kart'); const hs = son.saglik.filter((x) => x.durum === 'hata').length; const us = son.saglik.filter((x) => x.durum === 'uyari').length; sk.appendChild(ust('Mizan sağlığı')); sk.appendChild(rozet(!hs && !us, hs || us ? `${hs} hata, ${us} uyarı` : 'Sorun bulunmadı')); sk.appendChild(bolum('saglik', 'Ayrıntı', [tablo(['Durum', 'Kontrol', 'Açıklama'], son.saglik.map((x) => ({ h: [{ hata: '⚠ Hata', uyari: 'Uyarı', tamam: '✓' }[x.durum], x.ad, x.mesaj] })), []), vakaSatiri(son.saglik)], hs > 0));
    if (veri.tur === 'muavin') { const p = son.p; const a = M.adat(veri, '131', `${p.yil}-01-01`, new Date(Date.UTC(p.yil, p.ay, 0)).toISOString().slice(0, 10)); if (a) sk.appendChild(el('div', 'hint', `131 adat toplamı (Σ günlük bakiye): ${TL(a)}. Faiz = adat × TCMB avans oranı / 36.500; üzerine %20 KDV.`)); } kok.appendChild(sk); }
    son.beyan.forEach((b) => kok.appendChild(beyanKart(b))); if (!son.capraz.length) { panel.scrollTop = y; return; } const c = el('div', 'st-kart'); const f = son.capraz.filter((x) => x.durum === 'hata').length; c.appendChild(ust('Çapraz kontrol raporu')); c.appendChild(rozet(!f, f ? `${f} fark var` : 'Hesaplanabilen kontrollerde fark yok')); c.appendChild(bolum('capraz', 'Ayrıntı', [TB.capraz(son.capraz)], true)); kok.appendChild(c); panel.scrollTop = y;
  }

  /* ---------- Çıktı ---------- */
  async function indir(b, f, ok) { b.disabled = true; try { const ad = await f(); if (ad) showToast(`${bridge.mobil ? 'İndirilenler’e' : 'Masaüstüne'} kaydedildi: ${ad}`, 'ok'); else if (ok) showToast(ok, 'info'); return true; } catch (e) { return showToast(`Kaydedilemedi: ${hata(e)}`, 'err'); } finally { b.disabled = false; } }
  // Çalışma kâğıdına dönem sonu araçlarının sayfaları da eklenir: KDV-2 Mutabakat, Kapanış Fişleri…
  $('beyanXlsx').addEventListener('click', (e) => { if (!son) { isBildir(e.currentTarget, false); return; } const b = M.excelBelge(son, XY); try { if (window.DONEM_SONU) b.sayfalar = [...b.sayfalar, ...window.DONEM_SONU.sayfalar()].slice(0, XY.MAX.sayfa); } catch (x) { showToast(`Dönem sonu sayfaları eklenemedi: ${hata(x)}`, 'err'); } isBildir(e.currentTarget, indir(e.currentTarget, () => bridge.invoke('xlsx-write', b))); });
  window.BEYAN_ARAC = { el, dugme, tablo, TB, rozet, ust, TL, gun, hata, indir, veri: () => veri, p: () => ({ yil: Number($('beyanYil').value), ay: Number($('beyanAy').value), kapsam: $('beyanKapsam').value }), dinle: (f) => dinleyen.push(f) };
  function rapor() {
    const r = $('beyanYazdir'); r.textContent = ''; const p = son.p; r.appendChild(el('h1', '', `Beyanname Taslak Raporu — ${$('beyanAy').selectedOptions[0].textContent} ${p.yil}`)); r.appendChild(el('div', 'not', `Kaynak: ${veri ? veri.ad : 'elle giriş (mizansız)'} · ${new Date().toLocaleString('tr-TR')} · Taslaktır, resmi beyanname yerine geçmez.`)); const T = (x) => x.firstChild;
    if (son.gelecekYil) { if (son.hadler.bekliyor.length) r.appendChild(el('div', 'not', `UYARI: ${hadMesaj(son.hadler)} Liste raporun sonunda.`)); r.appendChild(el('div', 'not', window.HESAP.PLAN_NOTU.tr)); }
    r.appendChild(el('h2', '', 'Özet')); r.appendChild(T(tablo(['Beyanname', 'Son gün', 'Durum', 'Tutar (TL)'], son.beyan.filter((b) => !b.gerekmez).map((b) => ({ h: [b.ad, sonGun(b), b.kilitli ? `Kilitli: ${b.kilit.join('; ')}` : b.sonuc ? b.sonuc.ad : 'Tutar yok', b.sonuc ? TL(b.sonuc.v) : ''] })), [3]))); if (veri) r.appendChild(el('h2', '', 'Mizan sağlığı')); son.saglik.forEach((x) => r.appendChild(el('div', '', `${{ hata: 'HATA', uyari: 'Uyarı', tamam: 'Tamam' }[x.durum]} — ${x.ad}: ${x.mesaj}`)));
    son.beyan.filter((b) => !b.gerekmez).forEach((b) => { r.appendChild(el('h2', '', b.ad)); b.uyarilar.forEach((x) => r.appendChild(el('div', 'not', `Uyarı: ${x}`))); if (b.satirlar.length) r.appendChild(T(TB.satir(b))); r.appendChild(el('h3', '', 'Doldurma rehberi')); r.appendChild(T(TB.rehber(b))); b.fisler.forEach((f) => { r.appendChild(el('h3', '', `Fiş: ${f.ad} ${gun(f.tarih)}`)); const t = T(TB.fis(f)); t.className = 'fis'; r.appendChild(t); }); }); if (son.capraz.length) { r.appendChild(el('h2', '', 'Çapraz kontrol')); r.appendChild(T(TB.capraz(son.capraz))); }
    if (son.gelecekYil) { const h = son.hadler; const t = hadTablo(h); r.appendChild(el('h2', '', `Kesinleşen ${h.yil} kuralları`)); r.appendChild(T(t.kesin)); if (h.bekliyor.length) { r.appendChild(el('h2', '', `Resmî Gazete'de bekleyen ${h.yil} hadleri`)); r.appendChild(T(t.bekliyor)); } }
  }
  $('beyanPdf').addEventListener('click', (e) => { if (!son) { isBildir(e.currentTarget, false); return; } rapor(); isBildir(e.currentTarget, indir(e.currentTarget, () => bridge.invoke('rapor-pdf', `Beyanname Raporu ${son.p.yil}-${String(son.p.ay).padStart(2, '0')}`), 'Yazdırma ekranından "PDF olarak kaydet"i seç.')); });
})();
