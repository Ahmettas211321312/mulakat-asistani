/* ============================================================
 * Copilot PRO — Güncellemeleri Denetle (Ayarlar → Güncellemeler): tek tıkla iki denetim
 *  1) Uygulama sürümü: ana süreçte electron-updater (updater.js). Sürüm satırı, indirme yüzdesi ve sürüm notu ozellikler.js'te çizilir.
 *  2) Mevzuat tutarları: ana süreç Gemini + Google Arama ile resmî kaynakları tarar (main/mevzuat_denetim.js) ve öneri listesi döndürür.
 *     Hiçbir değer kendiliğinden uygulanmaz: "Mevcut → Yeni" farkı ve resmî kaynağı gösterilir, yalnız işaretlenip onaylanan satırlar yazılır.
 *     Sayfa ana sürece değer değil, satır kimliği gönderir.
 * Yalnız masaüstü: telefonda kullanıcı klasörü yoktur, uygulamayla gelen tutarlar geçerlidir.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof bridge !== 'undefined' && !bridge.mobil && document.getElementById('guncelleDenetleBtn')) (() => {
  const btn = $('guncelleDenetleBtn'); const sifirlaBtn = $('mevzuatSifirlaBtn'); const kutu = $('guncelleSonuc'); const tablo = $('mevzuatTabloDurum');
  const AD = btn.textContent; const ONAYLI = (window.TR_MUHASEBE_2026 && window.TR_MUHASEBE_2026.HAD_ONAYLI) || { var: false, hata: '', uygulanan: [], atlanan: [], guncelleme: '' };
  const KONTROL = (window.TR_MUHASEBE_2026 && window.TR_MUHASEBE_2026.HAD_KONTROL) || ''; const SON = 'mevzuatSonDenetim'; // her bölümü denetlenip bulgu kalmayan son denetim: "tablonun günü denetimin günü"
  const temizGun = () => { const [t, g] = String(store.get(SON, '') || '').split(' '); return t === KONTROL && g ? g : ''; }; // yeni sürüm tabloyu değiştirdiyse önceki temiz denetim bir şey söylemez
  const yeniOnay = (x) => !x.tabloda && x.onay > KONTROL && x.onay > temizGun(); // kullanılmayan onay hem uygulamanın tablosundan hem son temiz denetimden yeni: tablodaki değer eski olabilir
  const el = (t, c, m) => { const e = document.createElement(t); if (c) e.className = c; if (m !== undefined) e.textContent = m; return e; };
  const gunTr = (s) => String(s || '').split('-').reverse().join('.'); const mesgul = () => isListening || isStarting;
  const ayrinti = (baslik, satirlar) => { const d = el('details'); d.append(el('summary', '', baslik)); const g = el('div', 'gn-liste'); g.append(...satirlar); d.append(g); return d; };
  const kaynakBagi = (url, metin) => { let h = ''; try { h = new URL(url).hostname.replace(/^www\./, ''); } catch { /* adres yok */ } return window.MEVZUAT_BAG(url, h ? `${metin} (${h})` : metin, 'mv-link'); };
  let suruyor = false; let sonuc = null; let secim = []; // secim: [{ kutu, kimlik: [] }]
  let yazildi = false; let dosya = ONAYLI.var; let onayListesi = null; // yazildi: dosya değişti ama sayfa henüz yenilenmedi

  /* ---------- Sayfa yenilenince silinecek iş var mı? ---------- */
  // STAR kutusu yalnız "Kaydet ve Kapat" ile kaydedilir; ilan kutusu da şirket adı kutusu açık şirketle aynı değilken kendiliğinden kaydedilmez. Otomatik senkron depoyu kutudan habersiz değiştirir: yüklendiği değerde duran kutu, kaydedilmemiş yazı sayılmaz
  const duz = (v) => String(v || '').replace(/\r\n?/g, '\n').trim(); const ALAN = ['starStories', 'jdText']; const yuklenen = Object.fromEntries(ALAN.map((id) => [id, duz($(id).value)]));
  $('saveSettings').addEventListener('click', () => ALAN.forEach((id) => { if (duz($(id).value) === duz(store.get(id, ''))) yuklenen[id] = duz($(id).value); }));
  const kayitsiz = () => ALAN.some((id) => ![store.get(id, ''), yuklenen[id], ...(id === 'jdText' ? [getProfilesObj()[activeCompanyKey]] : [])].map(duz).includes(duz($(id).value))) || ($('companyName').value.trim() || 'Genel') !== activeCompanyKey;
  // Panellerdeki işin bir bölümü yalnız bellektedir (yüklü mizan ya da ekstre, Stüdyo sonucu, yarım form). Oturumda bir panel kullanıldıysa sayfa sormadan yenilenmez; panelin ✕ düğmesi kullanım sayılmaz
  const PANELLER = '#beyanPanel, #studyoPanel, #masrafPanel, #mevzuatPanel, #provaPanel'; const KAPAT = '#beyanKapat, #studyoKapat, #masrafKapat, #mevzuatKapat'; let kullanildi = false;
  ['click', 'input', 'change', 'drop', 'paste'].forEach((o) => document.addEventListener(o, (e) => { const h = e.target; if (h && h.closest && h.closest(PANELLER) && !h.closest(KAPAT)) kullanildi = true; }, true));
  // Panele dokunmadan başlayan iş: süren "Mevzuatı Kontrol Et" ve önerileri, kısayol ya da sesle okutulan belge, kırpılan görsel, süren STAR taslağı, siteden çekme ve sektör profili, akan cevap, cevap kartında yarım düzeltme,
  // şirket adı yokken yazılan şirket bilgisi (kaydedilecek yeri yoktur: "Kaydet ve Kapat" da kurtarmaz, bu yüzden onayı engellemez), yalnız ekranda duran rapor kartı (özet, 2. Tur, Sorularım, teşekkür e-postası: soru-cevap kartları gibi geçmişe yazılmaz)
  const acikIs = () => kullanildi || mzRunning || mzSuggestions.length > 0 || liveRequestPending() || Object.keys(sectorBusy).length > 0 || (!profileTargetName() && !!$('companyInfoText').value.trim()) || ['faturaBtn', 'starDraftBtn', 'fetchJdBtn', 'fetchCompanyBtn'].some((id) => $(id).disabled) || !!answerBox.querySelector('.edit-box, .qa-card.screen') || ['studyoSonuc', 'studyoOnizleme'].some((id) => $(id).childNodes.length > 0);

  /* ---------- Geçerli tablo: uygulamayla gelen tutarlar ya da üzerine onaylananlar ---------- */
  function tabloCiz() {
    const n = ONAYLI.uygulanan.length; tablo.textContent = ''; tablo.classList.toggle('mv-hata', !!ONAYLI.hata); sifirlaBtn.disabled = !dosya;
    tablo.append(el('div', '', ONAYLI.hata ? `Onaylı mevzuat dosyası geçersiz, kullanılmıyor: ${ONAYLI.hata}` : n ? `Mevzuat tutarları: ${n} onaylı güncelleme geçerli (${gunTr(ONAYLI.guncelleme)}).` : `Mevzuat tutarları: uygulamayla gelen tablo (son kontrol ${gunTr(KONTROL)}).`));
    ONAYLI.atlanan.forEach((x) => tablo.append(el('div', x.tabloda ? '' : 'mv-uyari', `Onaylı kayıt kullanılmıyor: ${x.ad}, ${gunTr(x.baslangic)} (${x.neden}).${yeniOnay(x) ? ' Onayın uygulamanın tablosundan daha yeni: Güncellemeleri yeniden denetle.' : ''}`)));
    if (onayListesi) onayListesi.remove(); onayListesi = !n ? null : ayrinti('Onaylı güncellemeler', ONAYLI.uygulanan.map((x) => { const s = el('div'); s.append(el('b', '', `${x.ad}: ${x.metin}`), ` · ${gunTr(x.baslangic)}${x.bitis ? ` – ${gunTr(x.bitis)}` : '\'den itibaren'} `, kaynakBagi(x.url, x.kaynak)); return s; })); if (onayListesi) tablo.parentElement.insertAdjacentElement('afterend', onayListesi);
  }

  /* ---------- Fark listesi ---------- */
  const tekler = (l) => [...new Set(l.filter(Boolean))];
  function kart(l) { // birlikte onaylanan satırlar tek kutudur: asgari ücret değişince SGK tavanı da değişir
    const k = el('article', 'mv-madde'); const ust = el('label', 'chk gn-bas'); const c = el('input'); c.type = 'checkbox'; c.checked = l.every((x) => x.secili); secim.push({ kutu: c, kimlik: l.map((x) => x.id) });
    ust.append(c, el('b', '', l.length > 1 ? `${l[0].grupAd} (${l.length} kalem birlikte)` : l[0].ad)); k.append(ust);
    l.forEach((x) => { const s = el('div', 'gn-fark'); if (l.length > 1) s.append(el('span', 'hint', `${x.ad}${x.hesap ? ` (hesaplandı: ${x.hesap})` : ''}`)); s.append(el('span', '', `Mevcut: ${x.eski}`), el('span', '', '→'), el('b', '', `Yeni: ${x.yeni}`)); k.append(s); });
    k.append(el('div', 'hint', `Geçerlilik: ${tekler(l.map((x) => x.gecerlilik)).join(' / ')}`)); new Map(l.map((x) => [x.url, x.kaynak])).forEach((ad, url) => k.append(kaynakBagi(url, `Resmî kaynak: ${ad}`)));
    const kanit = l.filter((x) => x.kanit); const tek = tekler(kanit.map((x) => x.kanit)).length < 2; (tek ? kanit.slice(0, 1) : kanit).forEach((x) => k.append(el('div', x.dogrulandi ? 'gn-tamam' : 'mv-uyari', tek ? x.kanit : `${x.ad}: ${x.kanit}`))); tekler(l.map((x) => x.uyari)).forEach((m) => k.append(el('div', 'mv-uyari', m))); tekler([...l.map((x) => x.bilgi), ...l.map((x) => x.not)]).forEach((m) => k.append(el('div', 'hint', m))); return k;
  }
  function ciz() {
    kutu.textContent = ''; secim = []; const bitti = !!sonuc && sonuc.durum === 'tamam'; guncelleRozeti(!!ONAYLI.hata || yazildi || (bitti ? sonuc.oneriler.length > 0 : ONAYLI.atlanan.some(yeniOnay)));
    if (yazildi) {
      const r = el('div', 'row'); const y = el('button', 'primary esnek', 'Şimdi Yenile'); y.type = 'button'; y.addEventListener('click', () => isBildir(y, engel() ? false : yenile('Mevzuat değişikliği yazılı.', false))); r.append(y);
      kutu.append(el('div', 'mv-uyari', 'Mevzuat değişikliği yazıldı; hesaplar uygulama yenilenince yeni değeri kullanır. Yenileme, kaydedilmemiş işi siler (yüklü mizan ya da ekstre, Stüdyo sonucu, yarım form, ekrandaki rapor, süren cevap ya da sektör profili, şirket adı olmadan yazılan şirket bilgisi, açık cevap düzeltmesi, bekleyen "Mevzuatı Kontrol Et" önerileri): önce onu bitir.'), r);
    }
    if (!sonuc) return;
    if (!bitti) { kutu.append(el('div', sonuc.durum === 'hata' ? 'mv-hata' : 'hint', sonuc.durum === 'hata' ? `Mevzuat denetlenemedi: ${sonuc.mesaj}` : sonuc.mesaj)); return; }
    const gruplar = new Map(); sonuc.oneriler.forEach((x) => gruplar.set(x.grup, [...(gruplar.get(x.grup) || []), x])); const n = gruplar.size; const kalan = sonuc.uygulanmayan.length;
    kutu.append(el('div', '', n ? `Mevzuat: ${n} değişiklik bulundu. Sen onaylamadan hiçbir değer değişmez.` : kalan ? `Mevzuat: onaylanabilecek değişiklik yok ama ${kalan} bulgu uygulanamadı; kaynağını açıp kontrol et.` : `Mevzuat: denetlenen ${sonuc.kalem} kalemde farklı bir resmî değer bulunmadı.`));
    sonuc.bolumler.filter((b) => b.hata).forEach((b) => kutu.append(el('div', 'mv-uyari', `${b.ad} denetlenemedi: ${b.hata}`))); kutu.append(...[...gruplar.values()].map(kart));
    if (n) {
      const r = el('div', 'row'); const u = el('button', 'primary esnek', 'Onayla ve Uygula'); const v = el('button', '', 'İptal'); u.type = v.type = 'button'; u.addEventListener('click', () => isBildir(u, uygula([u, v]))); v.addEventListener('click', () => { sonuc = null; ciz(); showToast('Mevzuat değişiklikleri uygulanmadı.', 'info'); });
      r.append(u, v); kutu.append(r, el('div', 'hint', 'İşaretli satırlar bu bilgisayara yazılır ve uygulama yeniden yüklenir; hesap, fiş ve beyannameler yeni değeri kullanır. Bu oturumda bir panelde çalıştıysan ya da açık işin varsa yükleme sana bırakılır, işin silinmez. İşaretsizler listeden düşer, yeniden denetleyince gelir. Hazır cevap metinleri değişmez: onlar için "Mevzuatı Kontrol Et" düğmesini kullan.'));
    }
    if (kalan) { const a = ayrinti(`Uygulanamayan bulgular (${kalan})`, sonuc.uygulanmayan.map((x) => { const s = el('div'); s.append(el('b', '', `${x.ad}: ${x.yeni}`), ` — ${x.neden} `); if (x.url) s.append(kaynakBagi(x.url, 'Kaynağı aç')); return s; })); a.open = !n; kutu.append(a); }
    if (sonuc.kaynaklar.length) { const k = el('div', 'mv-kaynak'); k.append(el('span', 'hint', 'Google’ın kullandığı resmî kaynaklar:'), ...sonuc.kaynaklar.map((x) => window.MEVZUAT_BAG(x.uri, x.ad, 'mv-link'))); kutu.append(k); }
  }

  /* ---------- Onay ve sıfırlama ---------- */
  // Görüşme sürerken ya da Ayarlar'da kaydedilmemiş yazı varken ne yazılır ne yenilenir
  function engel() {
    if (mesgul()) { showToast('Önce Dinlemeyi durdur; mevzuat değeri görüşme sırasında değiştirilmez.', 'info'); return true; }
    flushAllPendingSaves(); if (!kayitsiz()) return false;
    showToast('Ayarlar’da kaydedilmemiş STAR, şirket ya da ilan metni var. Önce "Kaydet ve Kapat"a bas, sonra yeniden dene.', 'err'); return true;
  }
  // Had tablosu sayfa açılırken kurulur: değişiklik ancak yeniden yüklemeyle geçerli olur. Bekleyen kayıtlar önce diske yazılır. sor: açık iş varsa yenileme kullanıcıya bırakılır
  async function yenile(mesaj, sor = true) {
    flushAllPendingSaves(); const d = await bridge.invoke('db-flush').catch(() => null); const olmaz = !d || d.readOnly || d.writeFailed || d.pending || mesgul();
    if (olmaz || (sor && acikIs())) { yazildi = true; sonuc = null; ciz(); return showToast(`${mesaj} ${olmaz ? 'Uygulamayı yeniden açınca geçerli olur.' : 'Açık işin olabileceği için uygulama yenilenmedi: işin bitince Ayarlar → Güncellemeler’de "Şimdi Yenile"ye bas.'}`, 'info'); }
    showToast(`${mesaj} Uygulama yeniden yükleniyor...`, 'ok'); bridge.send('reload-app'); return true;
  }
  async function yaz(kanal, istek, dugmeler, mesaj) {
    if (engel()) return false;
    dugmeler.forEach((b) => { b.disabled = true; });
    try { const r = await bridge.invoke(kanal, ...istek); if (!r || r.tamam !== true) throw new Error((r && r.mesaj) || 'Değişiklik yazılamadı.'); dosya = kanal === 'mevzuat-uygula'; sifirlaBtn.disabled = !dosya; return await yenile(mesaj(r)); } catch (e) { dugmeler.forEach((b) => { b.disabled = false; }); return showToast(stripIpcPrefix(e.message), 'err'); }
  }
  function uygula(dugmeler) {
    const secilen = secim.filter((x) => x.kutu.checked).flatMap((x) => x.kimlik); if (!secilen.length) return showToast('Önce kaynağını kontrol ettiğin satırı işaretle.', 'err');
    return yaz('mevzuat-uygula', [{ liste: sonuc.liste, secilen }], dugmeler, (r) => `${r.adet} mevzuat değeri uygulandı.`);
  }
  armConfirm(sifirlaBtn, sifirlaBtn.textContent, () => isBildir(sifirlaBtn, yaz('mevzuat-sifirla', [], [sifirlaBtn], () => 'Uygulamayla gelen mevzuat değerlerine dönüldü.')));

  /* ---------- Denetim ---------- */
  async function denetle() {
    if (suruyor) { bridge.invoke('mevzuat-denetim-durdur').catch(() => false); showToast('Mevzuat denetimi durduruluyor...', 'info'); return false; }
    if (mesgul()) { showToast('Güncellemeleri görüşme dışında denetle (önce Dinlemeyi durdur).', 'info'); return false; }
    suruyor = true; btn.dataset.suruyor = '1'; /* sesli komut süren denetimi durdurmasın */ sonuc = null; ciz(); btn.textContent = 'Mevzuat Denetimini Durdur'; kutu.textContent = 'Mevzuat denetimi başlıyor...'; flushAllPendingSaves(); // az önce yazılan anahtar ana sürece ulaşsın
    bridge.invoke('update-check').then(onUpdateStatus, () => {}); // iki denetim birbirini beklemez: sürüm satırı kendi sonucunu yazar
    try { const r = await bridge.invoke('mevzuat-denetle', { birincil: primaryModel(), yedek: fallbackModel() }); sonuc = r && r.durum ? r : { durum: 'hata', mesaj: 'Ana süreç yanıt vermedi.' }; } catch (e) { sonuc = { durum: 'hata', mesaj: stripIpcPrefix(e.message) }; }
    suruyor = false; btn.dataset.suruyor = ''; btn.textContent = AD; ciz(); if (sonuc.durum === 'durduruldu') { showToast(sonuc.mesaj, 'info'); return false; } if (sonuc.durum !== 'tamam') return showToast(`Mevzuat denetlenemedi: ${sonuc.mesaj}`, 'err');
    if (sonuc.oneriler.length) return showToast('Mevzuat değişikliği bulundu: Ayarlar → Güncellemeler’de onayını bekliyor.', 'info');
    const kalan = sonuc.uygulanmayan.length; const bos = sonuc.bolumler.filter((b) => b.hata).length; const eksik = [kalan && `${kalan} bulgu uygulanamadı`, bos && `${bos} bölüm denetlenemedi`].filter(Boolean).join(', ');
    if (eksik) return showToast(`Denetim bitti: ${eksik}. Ayrıntısı Ayarlar → Güncellemeler’de.`, 'info');
    store.set(SON, `${KONTROL} ${new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)}`); tabloCiz(); return showToast('Denetim bitti: yeni bir resmî tutar bulunmadı.', 'ok'); // onay günü gibi Türkiye günü
  }
  btn.addEventListener('click', (e) => { if (!(e && e.detail > 1)) isBildir(btn, denetle()); }); // çift tıklamanın ikincisi, başlayan denetimi durdurmasın
  bridge.on('mevzuat-denetim-durum', (m) => { if (suruyor && typeof m === 'string') kutu.textContent = m; });

  tabloCiz(); ciz(); if (ONAYLI.hata) showToast('Onaylı mevzuat dosyası geçersiz; uygulamayla gelen tutarlar kullanılıyor (Ayarlar → Güncellemeler).', 'err');
})();
