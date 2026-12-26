'use strict';
/* ============================================================
 * Copilot PRO — "Ekrandaki Faturayı / Belgeyi Kaydet" akışı (arayüz)
 * Başlatan: Stüdyo düğmesi ya da Ekran Rehberi'ndeki söz ("ekrandaki faturayı işle"). Canlı mülakat hattına dokunmaz.
 *  1) Görüntü: masaüstünde aktif ekran (uygulama görüntüye girmez), telefonda seçilen fotoğraf → örtüşen yakın planlar
 *  2) Okuma: model yalnız yazanı okur; renderer/fatura.js yeniden hesaplar ve kilitler. Zayıfsa ikinci, yakın plan okuma yapılır
 *  3) Çıktı: sesli okunacak fiş kartı, formüllü .xlsx, ekranda göster/doldur. Tutmayan belgede kırmızı kutu, fiş yok
 * Görüntü yalnız bu komutla Google'a gider; diske yazılmaz.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.FATURA && window.STUDYO_ARAC) (() => {
  const F = window.FATURA; const U = window.STUDYO_ARAC; const XY = window.XLSXYAZ; const { el, dugme } = U;
  const btn = $('faturaBtn'); const durBtn = $('faturaDur'); const durumEl = $('studyoDurum'); if (!btn) return;
  const masaustu = !!window.electronAPI; const SURE = 90000; let calisan = null; let secimBekliyor = false;

  function etiket(gorselVar) {
    btn.textContent = gorselVar ? 'Görseldeki Faturayı / Belgeyi Kaydet' : bridge.mobil ? 'Fatura Fotoğrafı Seç ve Kaydet' : 'Ekrandaki Faturayı / Belgeyi Kaydet';
  }
  etiket(!!U.gorsel());
  window.faturaGorselDegisti = (v) => { etiket(v); if (v && secimBekliyor) { secimBekliyor = false; isle(); } };
  $('studyoGorsel').addEventListener('cancel', () => { secimBekliyor = false; });

  /* ---------- Görüntü → ekranın tamamı + yakın planlar ---------- */
  async function resimAc(g) { const i = new Image(); i.src = `data:${g.mime};base64,${g.data}`; await i.decode(); return i; }
  function parcala(img, g, kutu = null) {
    const png = g.mime === 'image/png'; const ciz = (mime, kalite) => F.karolar(img.naturalWidth, img.naturalHeight, kutu).map((r, n) => {
      const k = n === 0 ? Math.min(1, 2048 / Math.max(r.w, r.h)) : 1; const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(r.w * k)); c.height = Math.max(1, Math.round(r.h * k));
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height); return { mime, data: c.toDataURL(mime, kalite).split(',')[1] };
    });
    let l = ciz(png ? 'image/png' : 'image/jpeg', 0.95); if (l.reduce((t, x) => t + x.data.length, 0) > 13e6) l = ciz('image/jpeg', 0.88); // istek sınırı
    return l;
  }

  /* ---------- Akış ---------- */
  async function isle(istek = {}) {
    if (calisan || U.mesgul()) return showToast('Okuma sürüyor; önce durdur.', 'info');
    if (!store.get('gmKey', '')) return showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err');
    let g = istek.ekran ? null : U.gorsel();
    if (!g && bridge.mobil) { secimBekliyor = true; U.gorselSec(); return; }
    // Göz Teması şeridinde panel görünmez: okunacak metin şeride yazılır, tam kart Stüdyo'da bekler
    const serit = document.documentElement.classList.contains('goz') ? showCard('Fatura kaydı', 'Ekran alınıyor...', 'screen', 'FİŞ', 'yok') : null; if (!serit) U.ac();
    const durum = (m) => { durumEl.textContent = m; if (serit) setAnswerText(serit.ansEl, m); };
    const ctrl = new AbortController(); let sure = false; const t = setTimeout(() => { sure = true; ctrl.abort(); }, SURE); calisan = ctrl; btn.disabled = true; durBtn.style.display = '';
    try {
      if (!g) { durum('Ekran alınıyor...'); g = await bridge.invoke('belge-yakala'); }
      const img = await resimAc(g); const gonder = (m, b) => U.gonder(m, b, ctrl.signal); const ortak = { komut: istek.komut || '', yon: istek.yon || '' };
      durum('Belge okunuyor...');
      const a = await F.oku({ gonder, modeller: U.modeller(), istek: { ...ortak, gorseller: parcala(img, g) } }); let s = F.isle(a.belge);
      if (a.belge.var && F.ikinciGerek(s)) {
        durum('Rakamlar yakın plandan ikinci kez okunuyor...'); let b = null;
        try { b = await F.oku({ gonder, modeller: U.modeller(), dusunme: 'medium', istek: { ...ortak, gorseller: parcala(img, g, a.belge.kutu) } }); } catch (e) { if (e.name === 'AbortError') throw e; }
        s = F.uzlastir(a.belge, b && b.belge); if (!b && s.tamam) s.uyarilar.unshift('İkinci okuma yapılamadı; tutarları belgeyle göz ucuyla karşılaştır.');
      }
      durum(''); sonucKarti(s, {}); if (serit) setAnswerText(serit.ansEl, s.tamam ? s.okuma : `Kayıt yazılmadı. ${s.hatalar.map((x) => x.mesaj).join(' ')}`);
      if (s.tamam && istek.excel) excel(s); if (s.tamam && istek.doldur) doldur(s);
    } catch (e) {
      durum(e.name === 'AbortError' ? (sure ? 'Zaman aşımı. "Alan Kırp" ile yalnız belgeyi seçip yeniden dene.' : 'Okuma durduruldu.') : `Belge okunamadı: ${U.hataMetni(e)}`);
    } finally { clearTimeout(t); calisan = null; btn.disabled = false; durBtn.style.display = 'none'; }
  }
  btn.addEventListener('click', () => isle());
  durBtn.addEventListener('click', () => { if (calisan) calisan.abort(); });
  // Ekran Rehberi'ndeki sesli komut (ana süreç yalnız ana pencereye gönderir)
  bridge.on('belge-isle', (o) => { const y = o && typeof o === 'object' ? o : {}; isle({ ekran: true, komut: String(y.komut || '').slice(0, 300), yon: ['alis', 'satis'].includes(y.yon) ? y.yon : '', excel: !!y.excel, doldur: !!y.doldur }); });

  /* ---------- Çıktılar ---------- */
  const dosyaAd = (s) => `Yevmiye Fişi ${s.belge.no || s.turAd}`.slice(0, 50);
  function excel(s, b = {}) { return U.indir('xlsx-write', { ad: dosyaAd(s), sayfalar: F.excelSayfalari(s, XY) }, b); }
  async function doldur(s, b = {}) {
    b.disabled = true;
    // KDV-2 ödeme fişi başka tarihlidir: ekrandaki fişe karışmasın diye gönderilmez
    try { await bridge.invoke('fis-ekran', { tarih: s.belge.tarih, satirlar: s.satirlar.filter((x) => !s.fisTarih[x.fis]).map(({ fis, kod, ad, borc, alacak, not }) => ({ fis, kod, ad, borc, alacak, not })) }); } catch (e) { showToast(`Ekranda gösterilemedi: ${U.hataMetni(e)}`, 'err'); } finally { b.disabled = false; }
  }

  /* ---------- Yevmiye fişi kartı ---------- */
  const secenek = (sec, v, m, secili) => { const o = el('option', '', m); o.value = v; o.selected = v === secili; sec.appendChild(o); };
  function sonucKarti(s, secim, k = null) {
    const baslik = s.tamam ? `Yevmiye Fişi — ${s.turAd}` : 'Kayıt yazılmadı'; const b = s.belge;
    if (!k) k = U.kart(baslik); else { k.firstElementChild.firstElementChild.textContent = baslik; while (k.children.length > 1) k.lastElementChild.remove(); }
    k.classList.toggle('fis-red', !s.tamam); const ekle = (x) => { k.appendChild(x); return x; };
    const bilgi = [[b.satici, b.alici].filter(Boolean).join(' → '), b.no, b.tarih && b.tarih.split('-').reverse().join('.'), b.pb && b.pb !== 'TRY' ? `${b.pb}${b.kur ? ` × ${b.kur.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}` : ''}` : ''].filter(Boolean).join(' · '); if (bilgi) ekle(el('div', 'hint', bilgi));
    if (s.tamam) {
      ekle(el('div', 'fis-oku', s.okuma));
      [...new Set(s.satirlar.map((x) => x.fis))].forEach((n) => ekle(U.tabloCiz({ ad: n === '1' ? 'Yevmiye fişi' : n === '2' ? 'Nazım kayıt (KKEG)' : `KDV-2 ödendi: indirim fişi, ${s.fisTarih[n].split('-').reverse().join('.')}`, sutunlar: [{ ad: 'Hesap Kodu', tur: 'metin' }, { ad: 'Hesap Adı', tur: 'metin' }, { ad: 'Borç', tur: 'tl' }, { ad: 'Alacak', tur: 'tl' }], satirlar: s.satirlar.filter((x) => x.fis === n).map((x) => [x.kod, x.ad, x.borc || null, x.alacak || null]), toplam: [2, 3] })).classList.add('fis-tablo'));
      s.satirlar.filter((x) => s.fisTarih[x.fis] && x.not).forEach((x) => ekle(el('div', 'hint', `${x.kod}: ${x.not}`)));
      U.rozet(k, true, `Toplam Borç = Toplam Alacak: ${F.para(s.borc)} TL`); if (s.kanit.length) U.rozet(k, true, `Belgeyle tutuyor: ${s.kanit.join(' · ')}`);
      const d = ekle(el('div', 'fis-dayanak')); s.dayanak.forEach((x) => d.appendChild(el('div', '', x)));
    } else {
      const h = ekle(el('div', 'fis-hata')); h.setAttribute('role', 'alert'); h.appendChild(el('b', '', 'Fiş üretilmedi. Net olmayan:')); const u = el('ul'); s.hatalar.forEach((x) => u.appendChild(el('li', '', x.mesaj))); h.appendChild(u);
    }
    s.uyarilar.forEach((x) => U.rozet(k, false, x));
    if (!b.var && !b.elle) { ekle(el('div', 'hint', bridge.mobil ? 'Belgenin tamamı görünen, net bir fotoğraf seç.' : 'Belge başka monitördeyse fareyi o ekrana götürüp Ctrl+Shift+R ile "ekrandaki faturayı işle" de ya da "Alan Kırp" ile belgeyi seç.')); k.scrollIntoView({ block: 'nearest' }); return; }

    // Tür ve karşı hesap: değişince model çağrılmadan yeniden hesaplanır
    const yeniden = (degisen) => sonucKarti(F.isle(b, { ...secim, ...degisen }), { ...secim, ...degisen }, k); const f = ekle(el('div', 'st-form'));
    const alan = (ad, i) => { const l = el('label'); l.appendChild(el('span', '', ad)); l.appendChild(i); f.appendChild(l); return i; };
    const tur = el('select'); if (!s.tur) secenek(tur, '', 'Seç...', ''); [['alis', 'Alış / gider'], ['satis', 'Satış']].forEach(([y, ad]) => { const g = el('optgroup'); g.label = ad; Object.entries(F.TUR).filter(([, x]) => x.yon === y).forEach(([id, x]) => secenek(g, id, x.ad, s.tur)); tur.appendChild(g); });
    alan('Kayıt türü', tur).addEventListener('change', () => { if (tur.value) yeniden({ tur: tur.value, karsi: '', hesap: '', adet: '', butun: '', kdvOran: '', kdv2Odeme: '' }); });
    if (s.tamam && s.karsiSecenek) { const ks = el('select'); Object.entries(s.karsiSecenek).forEach(([kod, ad]) => secenek(ks, kod, `${kod} ${ad}`, s.karsi)); alan('Karşı hesap', ks).addEventListener('change', () => yeniden({ karsi: ks.value })); }
    // Fişin kendi seçimleri (hesap, KDV oranı, adet, KDV-2 ödeme tarihi): hangilerinin sorulacağını fatura.js belirler
    s.girdi.forEach((x) => {
      const i = el(x.tur === 'sec' ? 'select' : 'input'); if (x.tur === 'sec') x.liste.forEach(([v, ad]) => secenek(i, v, ad, x.v)); else { i.type = x.tur === 'sayi' ? 'number' : 'text'; if (x.tur === 'sayi') { i.min = '1'; i.max = String(x.ust); } else i.placeholder = 'gg.aa.yyyy'; i.value = String(x.v); }
      if (x.ipucu) i.title = x.ipucu; alan(x.ad, i).addEventListener('change', () => yeniden({ [x.k]: i.value })); if (x.ipucu && x.tur === 'tarih') f.lastElementChild.appendChild(el('small', '', x.ipucu));
    });

    // Belge alanları: okunamayan rakam elle girilir, aynı kilitten yeniden geçer
    const d = ekle(el('details')); d.open = !s.tamam; d.appendChild(el('summary', '', s.tamam ? 'Belgeden okunanlar (düzelt)' : 'Doğru rakamı gir ve yeniden hesapla')); const df = el('div', 'st-form'); d.appendChild(df); const giris = {}; const kotu = new Set(s.hatalar.map((x) => x.alan));
    F.formAlanlari(b).forEach((x) => { const l = el('label'); l.appendChild(el('span', '', x.ad)); const i = el('input'); i.type = 'text'; i.value = x.v; if (!s.tamam && kotu.has(x.alan)) i.className = 'fis-kotu'; giris[x.k] = i; l.appendChild(i); df.appendChild(l); });
    const yl = el('label', 'chk'); const yok = el('input'); yok.type = 'checkbox'; yok.checked = b.kdvYok; yl.append(yok, ' Belgede KDV yok'); d.appendChild(yl);
    d.appendChild(dugme('Düzelt ve Yeniden Hesapla', 'teal', () => { try { const y = F.duzelt(b, Object.fromEntries(Object.entries(giris).map(([a, i]) => [a, i.value])), yok.checked); sonucKarti(F.isle(y, secim), secim, k); } catch (e) { showToast(e.message, 'err'); } }));

    if (s.tamam) {
      const r = ekle(el('div', 'row st-dugme')); r.appendChild(dugme('Formüllü .xlsx İndir', 'teal', (e) => excel(s, e.currentTarget)));
      if (masaustu) { const e = dugme('Ekranda Göster / Doldur', 'purple', (x) => doldur(s, x.currentTarget)); e.title = 'Öndeki Excel ya da muhasebe ekranında satırların yerini işaretler; sen onaylayınca yazar. Ekran görüntüsü Gemini\'ye gider, kaydetmeyi sen yaparsın'; r.appendChild(e); }
    }
    k.scrollIntoView({ block: 'nearest' });
  }
  window.FATURA_ISLE = isle;
})();
