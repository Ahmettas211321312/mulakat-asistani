'use strict';
/* ============================================================
 * Copilot PRO — "Ekrandaki Faturayı / Belgeyi Kaydet" akışı (arayüz)
 * Başlatan: Stüdyo düğmesi ya da Ekran Rehberi'ndeki söz ("ekrandaki faturayı işle"). Canlı mülakat hattına dokunmaz.
 *  1) Görüntü: masaüstünde aktif ekran (uygulama görüntüye girmez), telefonda seçilen fotoğraf → örtüşen yakın planlar
 *  2) Okuma: model yalnız yazanı okur; renderer/fatura.js yeniden hesaplar ve kilitler. Zayıfsa ikinci, yakın plan okuma yapılır
 *  3) Çıktı: sesli okunacak fiş kartı, formüllü .xlsx, ekranda göster/doldur. Tutmayan belgede kırmızı kutu, fiş yok
 * Görüntü yalnız bu komutla Google'a gider; diske yazılmaz.
 * e-Fatura / e-Arşiv .xml dosyaları modele HİÇ gitmez: renderer/ubl.js yerelde okur, aynı motor doğrular. Aynı ETTN ya da aynı VKN + fatura no
 * bu oturumda ikinci kez yüklenirse fiş çıkmaz. İşlenen belgelerin kaydı yalnız bellektedir; uygulama kapanınca silinir.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.FATURA && window.STUDYO_ARAC) (() => {
  const F = window.FATURA; const U = window.STUDYO_ARAC; const XY = window.XLSXYAZ; const X = window.UBL; const { el, dugme } = U;
  const btn = $('faturaBtn'); const durBtn = $('faturaDur'); const durumEl = $('studyoDurum'); if (!btn) return;
  const masaustu = !!window.electronAPI; const SURE = 90000; let calisan = null; let secimBekliyor = false;

  function etiket(gorselVar) {
    btn.textContent = gorselVar ? 'Görseldeki Faturayı / Belgeyi Kaydet' : bridge.mobil ? 'Fatura Fotoğrafı Seç ve Kaydet' : 'Ekrandaki Faturayı / Belgeyi Kaydet';
  }
  etiket(!!U.gorsel());
  window.faturaGorselDegisti = (v) => { etiket(v); if (v && secimBekliyor) { secimBekliyor = false; isle(); } };
  $('studyoGorsel').addEventListener('cancel', () => { secimBekliyor = false; });

  /* ---------- Oturum kaydı: { id, kaynak: 'XML' | 'ekran', dosya, u, secim, s, kart, not } ----------
   * KDV-2 mutabakatı ve mükerrer kilidi bunu okur. Diske VKN, ETTN ya da tutar yazılmaz */
  const kayitlar = []; const dinleyen = []; const defter = X ? X.defter() : null; const EN_COK = 500; let sira = 0; let olaylar = [];
  const haber = () => dinleyen.forEach((f) => f()); const sadeNo = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cikar = (id) => { const i = kayitlar.findIndex((k) => k.id === id); if (i < 0) return; const [k] = kayitlar.splice(i, 1); if (k.u) defter.sil(k); if (k.kart) k.kart.remove(); listeCiz(); haber(); };
  window.BELGELER = { liste: () => [...kayitlar], dinle: (f) => dinleyen.push(f), cikar };
  // Aynı numaralı belge (ekrandan ya da XML'den) iki kez sayılmaz: XML varsa o geçerlidir, ekran okuması yenisiyle değişir
  const ayniNo = (no, t) => { const n = sadeNo(no); return n.length > 4 ? kayitlar.find((k) => sadeNo(k.s && k.s.belge.no) === n && (!t || !k.s.belge.tarih || k.s.belge.tarih === t)) : undefined; };
  function ekranKaydi(s) {
    const b = s.belge; if (!b.var) return null; const e = ayniNo(b.no, b.tarih) || (sadeNo(b.no) ? null : kayitlar.find((k) => !k.u && !sadeNo(k.s.belge.no) && ['tarih', 'satici', 'toplam', 'odenecek'].every((a) => k.s.belge[a] === b[a]))); if (e && e.u) { s.uyarilar.unshift(`${b.no} numaralı belge XML olarak zaten yüklü: fişi ikinci kez kaydetme.`); return null; }
    const k = { id: ++sira, kaynak: 'ekran', dosya: 'Ekran', u: null, secim: {}, s, kart: null, not: [] }; if (e) { k.not.push(`${b.no ? `${b.no} numaralı belge` : 'Aynı tarih ve tutarda bir belge'} bu oturumda ikinci kez okundu: önceki fişi kaydettiysen bunu kaydetme.`); kayitlar.splice(kayitlar.indexOf(e), 1, k); } else { if (kayitlar.length >= EN_COK) return null; kayitlar.push(k); } return k;
  }

  /* ---------- Görüntü → ekranın tamamı + yakın planlar ---------- */
  async function resimAc(g) { const i = new Image(); i.src = `data:${g.mime};base64,${g.data}`; await i.decode(); return i; }
  function parcala(img, g, kutu = null, sinir = Infinity) { // sinir: yakın planın en uzun kenarı (telefon fotoğrafı gereksiz büyük gitmesin)
    const png = g.mime === 'image/png'; const ciz = (mime, kalite) => F.karolar(img.naturalWidth, img.naturalHeight, kutu).map((r, n) => {
      const k = Math.min(1, (n === 0 ? 2048 : sinir) / Math.max(r.w, r.h)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(r.w * k)); c.height = Math.max(1, Math.round(r.h * k));
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height); return { mime, data: c.toDataURL(mime, kalite).split(',')[1] };
    });
    let l = ciz(png ? 'image/png' : 'image/jpeg', 0.95); if (l.reduce((t, x) => t + x.data.length, 0) > 13e6) l = ciz('image/jpeg', 0.88); // istek sınırı
    return l;
  }

  window.FATURA_GORSEL = { resimAc, parcala }; // masraf fişi fotoğrafı da aynı yoldan hazırlanır (masraf_akis.js)

  /* ---------- Akış ---------- → true: fiş üretildi · false: okunamadı, tutmadı ya da başlamadı */
  async function isle(istek = {}) {
    if (calisan || U.mesgul()) { showToast('Okuma sürüyor; önce durdur.', 'info'); return false; }
    if (!store.get('gmKey', '')) return showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err');
    let g = istek.ekran ? null : U.gorsel();
    if (!g && bridge.mobil) { secimBekliyor = true; U.gorselSec(); return false; }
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
      durum(''); sonucKarti(s, {}, null, ekranKaydi(s)); if (serit) setAnswerText(serit.ansEl, s.tamam ? s.okuma : `Kayıt yazılmadı. ${s.hatalar.map((x) => x.mesaj).join(' ')}`);
      if (s.tamam && istek.excel) excel(s); if (s.tamam && istek.doldur) doldur(s, {}, true); if (s.tamam && istek.doldurIstendi) showToast('Fişi programa yazmak için "Windows, fişi doldur" de ya da kartın düğmesine bas.', 'info');
      return !!s.tamam;
    } catch (e) {
      durum(e.name === 'AbortError' ? (sure ? 'Zaman aşımı. "Alan Kırp" ile yalnız belgeyi seçip yeniden dene.' : 'Okuma durduruldu.') : `Belge okunamadı: ${U.hataMetni(e)}`);
      return false;
    } finally { clearTimeout(t); calisan = null; btn.disabled = false; durBtn.style.display = 'none'; }
  }
  btn.addEventListener('click', () => isBildir(btn, isle()));
  durBtn.addEventListener('click', () => { if (calisan) calisan.abort(); });
  // Ekran Rehberi'ndeki sesli komut (ana süreç yalnız ana pencereye gönderir)
  bridge.on('belge-isle', (o) => { const y = o && typeof o === 'object' ? o : {}; isle({ ekran: true, komut: String(y.komut || '').slice(0, 300), yon: ['alis', 'satis'].includes(y.yon) ? y.yon : '', excel: !!y.excel, doldur: !!y.doldur, doldurIstendi: !!y.doldurIstendi }); }); // doldur yalnız "Windows ..." diye söylendiyse true gelir (main/rehber_pencere.js)

  /* ---------- Çıktılar ---------- */
  const dosyaAd = (s) => `Yevmiye Fişi ${s.belge.no || s.turAd}`.slice(0, 50);
  function excel(s, b = {}, u = null) { const l = F.excelSayfalari(s, XY); if (u) { l[3].satirlar.push(...X.bilgi(u), ['İmza', 'Mali mühür / e-imza bu uygulamada doğrulanmadı']); l.push(X.satirSayfasi([u])); } return U.indir('xlsx-write', { ad: dosyaAd(s), sayfalar: l }, b); }
  // sesli: düğmeye elle basılmadı; ana süreç "Windows ..." iznini arar (index.js fis-ekran)
  async function doldur(s, b = {}, sesli = false) {
    b.disabled = true;
    // KDV-2 ödeme fişi başka tarihlidir: ekrandaki fişe karışmasın diye gönderilmez
    try { await bridge.invoke('fis-ekran', { ...(sesli ? { sesli } : {}), tarih: s.belge.tarih, satirlar: s.satirlar.filter((x) => !s.fisTarih[x.fis]).map(({ fis, kod, ad, borc, alacak, not }) => ({ fis, kod, ad, borc, alacak, not })) }); return true; } catch (e) { return showToast(`Ekranda gösterilemedi: ${U.hataMetni(e)}`, 'err'); } finally { b.disabled = false; }
  }

  /* ---------- Yevmiye fişi kartı ---------- */
  const secenek = (sec, v, m, secili) => { const o = el('option', '', m); o.value = v; o.selected = v === secili; sec.appendChild(o); };
  const turler = (sec, secili) => [['alis', 'Alış / gider'], ['satis', 'Satış']].forEach(([y, ad]) => { const g = el('optgroup'); g.label = ad; Object.entries(F.TUR).filter(([, x]) => x.yon === y).forEach(([id, x]) => secenek(g, id, x.ad, secili)); sec.appendChild(g); });
  function sonucKarti(s, secim, k = null, kyt = null) {
    const baslik = s.tamam ? `Yevmiye Fişi — ${s.turAd}` : 'Kayıt yazılmadı'; const b = s.belge;
    if (!k) k = U.kart(baslik); else { k.firstElementChild.firstElementChild.textContent = baslik; while (k.children.length > 1) k.lastElementChild.remove(); }
    if (kyt) { Object.assign(kyt, { s, secim, kart: k }); if (kyt.u) listeCiz(); haber(); }
    k.classList.toggle('fis-red', !s.tamam); const ekle = (x) => { k.appendChild(x); return x; };
    const bilgi = [[b.satici, b.alici].filter(Boolean).join(' → '), b.no, b.tarih && b.tarih.split('-').reverse().join('.'), b.pb && b.pb !== 'TRY' ? `${b.pb}${b.kur ? ` × ${b.kur.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}` : ''}` : ''].filter(Boolean).join(' · '); if (bilgi) ekle(el('div', 'hint', bilgi));
    if (s.tamam) {
      ekle(el('div', 'fis-oku', s.okuma));
      [...new Set(s.satirlar.map((x) => x.fis))].forEach((n) => ekle(U.tabloCiz({ ad: n === '1' ? 'Yevmiye fişi' : n === '2' ? 'Nazım kayıt (KKEG)' : `KDV-2 ödendi: indirim fişi, ${s.fisTarih[n].split('-').reverse().join('.')}`, sutunlar: [{ ad: 'Hesap Kodu', tur: 'metin' }, { ad: 'Hesap Adı', tur: 'metin' }, { ad: 'Borç', tur: 'tl' }, { ad: 'Alacak', tur: 'tl' }], satirlar: s.satirlar.filter((x) => x.fis === n).map((x) => [x.kod, x.ad, x.borc || null, x.alacak || null]), toplam: [2, 3], yevmiye: true })).classList.add('fis-tablo'));
      s.satirlar.filter((x) => s.fisTarih[x.fis] && x.not).forEach((x) => ekle(el('div', 'hint', `${x.kod}: ${x.not}`)));
      U.rozet(k, true, `Toplam Borç = Toplam Alacak: ${F.para(s.borc)} TL`); if (s.kanit.length) U.rozet(k, true, `Belgeyle tutuyor: ${s.kanit.join(' · ')}`);
      const d = ekle(el('div', 'fis-dayanak')); s.dayanak.forEach((x) => d.appendChild(el('div', '', x)));
    } else {
      const h = ekle(el('div', 'fis-hata')); h.setAttribute('role', 'alert'); h.appendChild(el('b', '', 'Fiş üretilmedi. Net olmayan:')); const u = el('ul'); s.hatalar.forEach((x) => u.appendChild(el('li', '', x.mesaj))); h.appendChild(u);
    }
    [...s.uyarilar, ...(kyt ? notlar(kyt) : [])].forEach((x) => U.rozet(k, false, x));
    if (kyt && kyt.u) { const x = ekle(el('details')); x.appendChild(el('summary', '', `XML bilgileri ve ${kyt.u.satirlar.length} fatura satırı`)); x.append(U.tabloCiz({ ad: kyt.dosya, sutunlar: [{ ad: 'Alan', tur: 'metin' }, { ad: 'Bilgi', tur: 'metin' }], satirlar: X.bilgi(kyt.u) }), U.tabloCiz(X.satirSayfasi([kyt.u])), el('div', 'hint', 'Yerelde okundu. Mali mühür / e-imza doğrulanmaz; belgenin aslını entegratörden ya da GİB\'den kontrol et.')); }
    if (!b.var && !b.elle) { ekle(el('div', 'hint', bridge.mobil ? 'Belgenin tamamı görünen, net bir fotoğraf seç.' : 'Belge başka monitördeyse fareyi o ekrana götürüp Ctrl+Shift+R ile "ekrandaki faturayı işle" de ya da "Alan Kırp" ile belgeyi seç.')); k.scrollIntoView({ block: 'nearest' }); return; }

    // Tür ve karşı hesap: değişince model çağrılmadan yeniden hesaplanır
    const yeniden = (degisen) => sonucKarti(F.isle(b, { ...secim, ...degisen }), { ...secim, ...degisen }, k, kyt); const f = ekle(el('div', 'st-form'));
    const alan = (ad, i) => { const l = el('label'); l.appendChild(el('span', '', ad)); l.appendChild(i); f.appendChild(l); return i; };
    const tur = el('select'); if (!s.tur) secenek(tur, '', 'Seç...', ''); turler(tur, s.tur);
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
    // Belgede yalnız vergi/ödeme kuru varsa kullanıcı onaylamadan TL'ye çevrilmez
    const ka = !s.tamam && kotu.has('kur') && !b.kur && kyt && kyt.u && kyt.u.kurAday; if (ka) d.appendChild(dugme(`${ka.ad[0].toLocaleUpperCase('tr-TR')}${ka.ad.slice(1)} ${ka.v.toLocaleString('tr-TR', { maximumFractionDigits: 6 })}: doğru, bununla hesapla`, 'purple', () => { kyt.not.unshift(`Kur, belgedeki ${ka.ad} alanından senin onayınla alındı.`); const y = F.duzelt(b, { kur: String(ka.v).replace('.', ',') }); sonucKarti(F.isle(y, secim), secim, k, kyt); }));
    const yl = el('label', 'chk'); const yok = el('input'); yok.type = 'checkbox'; yok.checked = b.kdvYok; yl.append(yok, ' Belgede KDV yok'); d.appendChild(yl);
    d.appendChild(dugme('Düzelt ve Yeniden Hesapla', 'teal', () => { try { const y = F.duzelt(b, Object.fromEntries(Object.entries(giris).map(([a, i]) => [a, i.value])), yok.checked); sonucKarti(F.isle(y, secim), secim, k, kyt); return true; } catch (e) { return showToast(e.message, 'err'); } }));

    if (s.tamam) {
      const r = ekle(el('div', 'row st-dugme')); r.appendChild(dugme('Formüllü .xlsx İndir', 'teal', (e) => excel(s, e.currentTarget, kyt && kyt.u)));
      if (masaustu) { const e = dugme('Ekranda Göster / Doldur', 'purple', (x) => doldur(s, x.currentTarget, x.isTrusted === false)); e.title = 'Öndeki Excel ya da muhasebe ekranında satırların yerini işaretler; sen onaylayınca yazar. Ekran görüntüsü Gemini\'ye gider, kaydetmeyi sen yaparsın'; r.appendChild(e); }
      if (window.vakaDugme) r.appendChild(window.vakaDugme(() => ({ tur: 'fatura', s })));
    }
    k.scrollIntoView({ block: 'nearest' });
  }
  window.FATURA_ISLE = isle;

  /* ---------- e-Fatura / e-Arşiv .xml: tek ya da çok dosya, tamamen yerel ---------- */
  const xBtn = $('xmlBtn'); const xSec = $('xmlDosya'); const xYon = $('xmlYon'); const xFirma = $('xmlFirma'); let yukleniyor = false; let tahmin = '';
  const xmller = () => kayitlar.filter((k) => k.u); const firmaYaz = () => xFirma.value.replace(/\s+/g, '');
  // Sıra: yazılan VKN → seçilen yön → bütün belgelerde geçen tek numara. Sonuncusu tahmindir: hangi firmanın esas alındığı her kartta ve listede söylenir
  function yonBilgi() { if (X.vknGecerli(firmaYaz())) return { f: firmaYaz(), not: '' }; if (xYon.value) return { f: '', not: '' }; const l = xmller(); const f = X.firmaBul(l.map((k) => k.u)); if (!f) return { f, not: '' }; const u = l[0].u; const ad = (u.satici.vkn === f ? u.satici : u.alici).ad; return { f, not: `Yön belgelerden bulundu: ${ad || 'adsız firma'} (${f}) kaydı tutulan firma sayıldı. Yanlışsa VKN'yi yaz ya da yönü seç.` }; }
  const notlar = (k) => [...(k.u && !k.secim.tur && k.yonNot ? [k.yonNot] : []), ...k.not];
  // Tür elle seçilmediyse yön (alış/satış) ve tür her yüklemede yeniden bulunur; elle düzeltilen belgeye dokunulmaz
  function hesapla() {
    const { f, not } = yonBilgi(); tahmin = not; xmller().forEach((k) => {
      if (k.s && (k.secim.tur || k.s.belge.elle)) return; const y = X.yonBul(k.u, f, xYon.value); const t = X.turBul(k.u, y.yon); k.yonNot = y.yon ? [not, t.not].filter(Boolean).join(' ') : y.neden; k.s = F.isle(F.coz(X.json(k.u, y.yon)), k.secim);
      if (k.kart && k.kart.isConnected) sonucKarti(k.s, k.secim, k.kart, k);
    }); listeCiz(); haber();
  }
  const kartAc = (k) => { if (k.kart && k.kart.isConnected) k.kart.scrollIntoView({ block: 'nearest' }); else sonucKarti(k.s, k.secim, null, k); };
  const xDurum = (k) => (k.s.tamam ? 'Fiş hazır' : !k.s.tur ? 'Tür seç' : 'Tutmuyor'); const gunTr = (t) => (t ? t.split('-').reverse().join('.') : '');
  function listeCiz() {
    const kok = X ? $('xmlListe') : null; if (!kok) return; kok.textContent = ''; const l = xmller().filter((x) => x.s); if (!l.length && !olaylar.length) return;
    const k = el('div', 'st-kart'); const u = el('div', 'st-ust'); u.append(el('b', '', `XML belgeleri (${l.length})`), dugme('Listeyi Temizle', 'mini', () => { xmller().forEach((x) => { if (x.kart) x.kart.remove(); kayitlar.splice(kayitlar.indexOf(x), 1); }); defter.temizle(); olaylar = []; tahmin = ''; listeCiz(); haber(); })); k.appendChild(u);
    const say = (f) => l.filter(f).length; const mk = olaylar.filter((x) => x.mukerrer).length; const ht = olaylar.length - mk; const ts = l.filter((x) => !x.s.tur); const tz = l.length - say((x) => x.s.tamam) - ts.length;
    if (l.length) U.rozet(k, !tz && !ts.length, [`${say((x) => x.s.tamam)} fiş hazır`, ts.length ? `${ts.length} belgenin türünü seç` : '', tz ? `${tz} belge tutmuyor, fiş üretilmedi` : ''].filter(Boolean).join(' · ')); if (tahmin && l.length) U.rozet(k, false, tahmin); if (mk) U.rozet(k, false, `${mk} mükerrer belge: fiş üretilmedi.`); if (ht) U.rozet(k, false, `${ht} dosya okunamadı.`);
    const w = el('div', 'st-tablo xml-tablo'); w.tabIndex = 0; const t = el('table'); const h = el('tr'); ['Durum', 'Fatura', 'Karşı taraf', 'Ödenecek', 'Kayıt türü', ''].forEach((x, i) => h.appendChild(el('th', i === 3 ? 'sayi' : '', x))); const th = el('thead'); th.appendChild(h); t.appendChild(th); const g = el('tbody');
    const satir = (snf, ...hc) => { const r = el('tr', snf); hc.forEach((x, i) => { const d = el('td', i === 3 ? 'sayi' : ''); if (typeof x === 'string') d.textContent = x; else if (x) d.append(...x); r.appendChild(d); }); g.appendChild(r); };
    olaylar.slice(-40).forEach((x) => satir('xml-red', x.mukerrer ? 'Mükerrer' : 'Okunamadı', x.u ? `${x.u.no} · ${gunTr(x.u.tarih)}` : x.dosya, x.mukerrer ? `Aynı ${x.neden}: ${x.kayit.dosya} dosyasında zaten yüklü` : x.hata, '', x.mukerrer ? 'Fiş üretilmedi' : '', x.mukerrer && kayitlar.includes(x.kayit) ? [dugme('Öncekini Aç', 'mini', () => kartAc(x.kayit))] : ''));
    l.slice(0, 200).forEach((x) => { const v = x.u; const p = v.toplam.odenecek === null ? v.toplam.dahil : v.toplam.odenecek; satir(x.s.tamam ? '' : 'xml-bekle', xDurum(x), `${v.no} · ${gunTr(v.tarih)}`, (x.s.yon === 'satis' ? v.alici.ad : v.satici.ad) || '-', p === null ? '' : `${F.para(p)} ${v.pb === 'TRY' ? 'TL' : v.pb}`, x.s.turAd || '-', [dugme('Aç', 'mini', () => kartAc(x)), dugme('Çıkar', 'mini', () => cikar(x.id))]); });
    t.appendChild(g); w.appendChild(t); k.appendChild(w); if (l.length > 200) k.appendChild(el('div', 'hint', `İlk 200 belge gösteriliyor; Excel dosyasında ${l.length} belgenin tamamı var.`));
    const r = el('div', 'row st-dugme'); if (ts.length > 1) { const s = el('select'); s.title = 'Türü belli olmayan bütün belgelere uygulanır; tek tek değiştirebilirsin'; secenek(s, '', `Türü belli olmayan ${ts.length} belgeye uygula...`, ''); turler(s, ''); s.addEventListener('change', () => { if (!s.value) return; ts.forEach((x) => { x.secim = { ...x.secim, tur: s.value }; x.s = F.isle(x.s.belge, x.secim); if (x.kart && x.kart.isConnected) sonucKarti(x.s, x.secim, x.kart, x); }); listeCiz(); haber(); }); r.appendChild(s); }
    if (l.length) r.appendChild(dugme('Tümünü .xlsx İndir', 'teal', (e) => U.indir('xlsx-write', { ad: 'e-Fatura Fişleri', sayfalar: X.topluSayfalar([...l.map((x) => ({ dosya: x.dosya, u: x.u, s: x.s, durum: x.s.tamam ? 'Fiş hazır' : x.s.hatalar.map((y) => y.mesaj).join(' ') })), ...olaylar.map((x) => ({ dosya: x.dosya, u: x.u, mukerrer: x.mukerrer, durum: x.mukerrer ? `Mükerrer (${x.neden}): fiş üretilmedi` : x.hata }))], XY) }, e.currentTarget))); if (r.children.length) k.appendChild(r);
    k.appendChild(el('div', 'hint', 'Dosyalar bu cihazdan çıkmaz ve kaydedilmez. Mükerrer kontrolü bu oturumu kapsar; liste temizlenince ya da uygulama kapanınca sıfırlanır.')); kok.appendChild(k);
  }
  async function xmlYukle(dosyalar, sessiz = false) {
    const l = [...dosyalar]; if (!l.length) return false; if (yukleniyor) { showToast('XML dosyaları okunuyor; bitmesini bekle.', 'info'); return false; } yukleniyor = true; xBtn.disabled = true; const yeni = []; let mukerrer = 0; let okunamayan = 0; const f0 = firmaYaz(); if (f0 && !X.vknGecerli(f0)) showToast('Firmanın VKN/TCKN\'si hatalı görünüyor; yön belgelerden bulunacak.', 'info');
    try {
      for (let i = 0; i < l.length; i++) {
        const d = l[i]; const ad = String(d.name || 'dosya.xml').slice(0, 80); durumEl.textContent = `XML okunuyor: ${i + 1} / ${l.length}`; const red = (o) => { if (olaylar.length < EN_COK) olaylar.push({ dosya: ad, ...o }); };
        try {
          if (d.size > X.MAX.bayt) throw new Error('XML dosyası 5 MB sınırını aşıyor.');
          X.oku(new Uint8Array(await d.arrayBuffer())).forEach((u) => {
            const m = defter.bak(u); if (m) { mukerrer++; red({ u, mukerrer: true, neden: m.neden, kayit: m.kayit }); return; } if (kayitlar.length >= EN_COK) throw new Error(`Bir oturumda en çok ${EN_COK} belge işlenir; listeyi temizleyip devam et.`);
            const k = { id: ++sira, kaynak: 'XML', dosya: ad, u, secim: {}, s: null, kart: null, not: u.uyari.filter((x) => !u.kotu.some((y) => y.alan === 'kimlik') || !/VKN\/TCKN (?:okunamadı|kontrol)|^ETTN yok/.test(x)) }; /* kimlik hatası kartta zaten kilit olarak yazar */ const e = ayniNo(u.no, u.tarih); if (e && !e.u) { k.not.unshift('Bu belge ekrandan da okunmuştu: XML kaydı geçerli sayıldı, fişi bir kez kaydet.'); kayitlar.splice(kayitlar.indexOf(e), 1); } defter.ekle(u, k); kayitlar.push(k); yeni.push(k);
          });
        } catch (e) { okunamayan++; red({ hata: U.hataMetni(e) }); }
        if (i % 4 === 3) await new Promise((r) => { setTimeout(r, 0); }); // çok dosyada pencere donmasın
      }
    } finally { yukleniyor = false; xBtn.disabled = false; durumEl.textContent = ''; }
    hesapla(); const sorun = [mukerrer ? `${mukerrer} mükerrer belge: ikinci kez fiş üretilmedi.` : '', okunamayan && (yeni.length || mukerrer) ? `${okunamayan} dosya okunamadı; nedeni listede.` : ''].filter(Boolean).join(' '); if (sorun) showToast(sorun, 'err'); if (yeni.length === 1 && !sessiz) kartAc(yeni[0]);
    if (!mukerrer && !yeni.length) return showToast('Seçilen dosyalardan hiçbiri okunamadı; nedeni listede.', 'err'); return !mukerrer && !okunamayan; // mükerrer ya da okunamayan dosya sesli zinciri durdurur; geçerli belgeler listede kalır
  }
  // Masraf → e-Fatura XML (renderer/ubl_toplu.js) aynı okuyucuyu, mükerrer kilidini ve fiş motorunu kullanır; belge listesi ortaktır
  if (X) window.XML_FATURA = { yukle: (l) => xmlYukle(l, true), liste: () => xmller().filter((k) => k.s), olaylar: () => [...olaylar], turler, cikar, ac: (id) => { const k = kayitlar.find((x) => x.id === id); if (k) kartAc(k); }, turAta(id, tur) { const k = kayitlar.find((x) => x.id === id); if (!k || !k.s) return; k.secim = { ...k.secim, tur }; k.s = F.isle(k.s.belge, k.secim); if (k.kart && k.kart.isConnected) sonucKarti(k.s, k.secim, k.kart, k); listeCiz(); haber(); } };
  if (X && xBtn) { xBtn.addEventListener('click', () => { xSec.value = ''; xSec.click(); }); xSec.addEventListener('change', (e) => isBildir(e.target, xmlYukle(e.target.files || []))); [xYon, xFirma].forEach((x) => x.addEventListener('change', () => { if (xmller().length) hesapla(); })); }
})();
