'use strict';
/* ============================================================
 * Copilot PRO — XML belge defteri ve yevmiye fişi kartı (arayüz)
 * e-Fatura / e-Arşiv .xml dosyaları Masraf → e-Fatura XML'den yüklenir (renderer/ubl_toplu.js); burada okunur, doğrulanır ve kaydı tutulur.
 *  1) Okuma: dosyalar modele HİÇ gitmez, renderer/ubl.js yerelde okur
 *  2) Denetim: renderer/fatura.js yeniden hesaplar ve kilitler. Tutmayan belgede kırmızı kutu, fiş yok
 *  3) Kart ("Fişi Gör", Stüdyo sonuç alanında): okunacak metin, fiş, formüllü .xlsx, ekranda göster/doldur; tür, karşı hesap ve okunanlar düzeltilir
 * Aynı ETTN ya da aynı VKN + fatura no bu oturumda ikinci kez yüklenirse fiş çıkmaz. İşlenen belgelerin kaydı yalnız bellektedir; uygulama
 * kapanınca silinir. Masraf fişi fotoğrafını bölen yardımcılar da buradadır (FATURA_GORSEL). Canlı mülakat hattına dokunmaz.
 * ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.FATURA && window.UBL && window.STUDYO_ARAC) (() => {
  const F = window.FATURA; const U = window.STUDYO_ARAC; const XY = window.XLSXYAZ; const X = window.UBL; const { el, dugme } = U; const masaustu = !!window.electronAPI;

  /* ---------- Oturum kaydı: { id, kaynak: 'XML', dosya, u, secim, s, kart, not } ----------
   * Masraf listesi, KDV-2 mutabakatı ve mükerrer kilidi bunu okur. Diske VKN, ETTN ya da tutar yazılmaz */
  const kayitlar = []; const dinleyen = []; const defter = X.defter(); const EN_COK = 500; let sira = 0; let olaylar = []; let yukleniyor = false;
  const haber = () => dinleyen.forEach((f) => f()); const kartAcik = (k) => !!k.kart && k.kart.isConnected;
  const cikar = (id) => { const i = kayitlar.findIndex((k) => k.id === id); if (i < 0) return; const [k] = kayitlar.splice(i, 1); defter.sil(k); if (k.kart) k.kart.remove(); haber(); };
  window.BELGELER = { liste: () => [...kayitlar], dinle: (f) => dinleyen.push(f), cikar };

  /* ---------- Masraf fişi fotoğrafı → görüntünün tamamı + yakın planlar (masraf_akis.js) ---------- */
  async function resimAc(g) { const i = new Image(); i.src = `data:${g.mime};base64,${g.data}`; await i.decode(); return i; }
  function parcala(img, g, kutu = null, sinir = Infinity) { // sinir: yakın planın en uzun kenarı (telefon fotoğrafı gereksiz büyük gitmesin)
    const png = g.mime === 'image/png'; const ciz = (mime, kalite) => F.karolar(img.naturalWidth, img.naturalHeight, kutu).map((r, n) => {
      const k = Math.min(1, (n === 0 ? 2048 : sinir) / Math.max(r.w, r.h)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(r.w * k)); c.height = Math.max(1, Math.round(r.h * k));
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height); return { mime, data: c.toDataURL(mime, kalite).split(',')[1] };
    });
    let l = ciz(png ? 'image/png' : 'image/jpeg', 0.95); if (l.reduce((t, x) => t + x.data.length, 0) > 13e6) l = ciz('image/jpeg', 0.88); // istek sınırı
    return l;
  }
  window.FATURA_GORSEL = { resimAc, parcala };

  /* ---------- Çıktılar ---------- */
  function excel(s, u, b) { const l = F.excelSayfalari(s, XY); l[3].satirlar.push(...X.bilgi(u), ['İmza', 'Mali mühür / e-imza bu uygulamada doğrulanmadı']); l.push(X.satirSayfasi([u])); return U.indir('xlsx-write', { ad: `Yevmiye Fişi ${s.belge.no || s.turAd}`.slice(0, 50), sayfalar: l }, b); }
  // sesli: düğmeye elle basılmadı; ana süreç "Windows ..." iznini arar (index.js fis-ekran)
  async function doldur(s, b, sesli = false) {
    b.disabled = true;
    // KDV-2 ödeme fişi başka tarihlidir: ekrandaki fişe karışmasın diye gönderilmez
    try { await bridge.invoke('fis-ekran', { ...(sesli ? { sesli } : {}), tarih: s.belge.tarih, satirlar: s.satirlar.filter((x) => !s.fisTarih[x.fis]).map(({ fis, kod, ad, borc, alacak, not }) => ({ fis, kod, ad, borc, alacak, not })) }); return true; } catch (e) { return showToast(`Ekranda gösterilemedi: ${U.hataMetni(e)}`, 'err'); } finally { b.disabled = false; }
  }

  /* ---------- Yevmiye fişi kartı ---------- */
  const secenek = (sec, v, m, secili) => { const o = el('option', '', m); o.value = v; o.selected = v === secili; sec.appendChild(o); };
  const turler = (sec, secili) => [['alis', 'Alış / gider'], ['satis', 'Satış']].forEach(([y, ad]) => { const g = el('optgroup'); g.label = ad; Object.entries(F.TUR).filter(([, x]) => x.yon === y).forEach(([id, x]) => secenek(g, id, x.ad, secili)); sec.appendChild(g); });
  const notlar = (k) => [...(!k.secim.tur && k.yonNot ? [k.yonNot] : []), ...k.not];
  // Kartta değişen seçim ya da rakam: fiş kayda yazılır, kart yerinde yenilenir
  function fisYaz(kyt, s, secim = kyt.secim) { Object.assign(kyt, { s, secim }); kartCiz(kyt); haber(); }
  function kartCiz(kyt) {
    const { s, secim } = kyt; const b = s.belge; const baslik = s.tamam ? `Yevmiye Fişi — ${s.turAd}` : 'Kayıt yazılmadı';
    if (kartAcik(kyt)) { kyt.kart.firstElementChild.firstElementChild.textContent = baslik; while (kyt.kart.children.length > 1) kyt.kart.lastElementChild.remove(); } else kyt.kart = U.kart(baslik);
    const k = kyt.kart; k.classList.toggle('fis-red', !s.tamam); const ekle = (x) => { k.appendChild(x); return x; };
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
    [...s.uyarilar, ...notlar(kyt)].forEach((x) => U.rozet(k, false, x));
    const x = ekle(el('details')); x.appendChild(el('summary', '', `XML bilgileri ve ${kyt.u.satirlar.length} fatura satırı`)); x.append(U.tabloCiz({ ad: kyt.dosya, sutunlar: [{ ad: 'Alan', tur: 'metin' }, { ad: 'Bilgi', tur: 'metin' }], satirlar: X.bilgi(kyt.u) }), U.tabloCiz(X.satirSayfasi([kyt.u])), el('div', 'hint', 'Yerelde okundu. Mali mühür / e-imza doğrulanmaz; belgenin aslını entegratörden ya da GİB\'den kontrol et.'));

    // Tür ve karşı hesap: değişince model çağrılmadan yeniden hesaplanır
    const yeniden = (degisen) => { const y = { ...secim, ...degisen }; fisYaz(kyt, F.isle(b, y), y); }; const f = ekle(el('div', 'st-form'));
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
    const ka = !s.tamam && kotu.has('kur') && !b.kur && kyt.u.kurAday; if (ka) d.appendChild(dugme(`${ka.ad[0].toLocaleUpperCase('tr-TR')}${ka.ad.slice(1)} ${ka.v.toLocaleString('tr-TR', { maximumFractionDigits: 6 })}: doğru, bununla hesapla`, 'purple', () => { kyt.not.unshift(`Kur, belgedeki ${ka.ad} alanından senin onayınla alındı.`); fisYaz(kyt, F.isle(F.duzelt(b, { kur: String(ka.v).replace('.', ',') }), secim)); }));
    const yl = el('label', 'chk'); const yok = el('input'); yok.type = 'checkbox'; yok.checked = b.kdvYok; yl.append(yok, ' Belgede KDV yok'); d.appendChild(yl);
    d.appendChild(dugme('Düzelt ve Yeniden Hesapla', 'teal', () => { try { const y = F.duzelt(b, Object.fromEntries(Object.entries(giris).map(([a, i]) => [a, i.value])), yok.checked); fisYaz(kyt, F.isle(y, secim)); return true; } catch (e) { return showToast(e.message, 'err'); } }));

    if (s.tamam) {
      const r = ekle(el('div', 'row st-dugme')); r.appendChild(dugme('Formüllü .xlsx İndir', 'teal', (e) => excel(s, kyt.u, e.currentTarget)));
      if (masaustu) { const e = dugme('Ekranda Göster / Doldur', 'purple', (x) => doldur(s, x.currentTarget, x.isTrusted === false)); e.title = 'Öndeki Excel ya da muhasebe ekranında satırların yerini işaretler; sen onaylayınca yazar. Ekran görüntüsü Gemini\'ye gider, kaydetmeyi sen yaparsın'; r.appendChild(e); }
      if (window.vakaDugme) r.appendChild(window.vakaDugme(() => ({ tur: 'fatura', s })));
    }
    k.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- .xml okuma: tek ya da çok dosya, tamamen yerel ---------- */
  // Yön, bütün belgelerde geçen tek numaradan bulunur. Bu bir tahmindir: hangi firmanın esas alındığı her kartta söylenir; bulunamazsa kayıt türü sorulur
  function yonBilgi() { const f = X.firmaBul(kayitlar.map((k) => k.u)); if (!f) return { f, not: '' }; const u = kayitlar[0].u; const ad = (u.satici.vkn === f ? u.satici : u.alici).ad; return { f, not: `Yön belgelerden bulundu: ${ad || 'adsız firma'} (${f}) kaydı tutulan firma sayıldı. Yanlışsa kayıt türünü değiştir.` }; }
  // Tür elle seçilmediyse yön (alış/satış) ve tür her yüklemede yeniden bulunur; elle düzeltilen belgeye dokunulmaz
  function hesapla() {
    const { f, not } = yonBilgi(); kayitlar.forEach((k) => {
      if (k.s && (k.secim.tur || k.s.belge.elle)) return; const y = X.yonBul(k.u, f); const t = X.turBul(k.u, y.yon); k.yonNot = y.yon ? [not, t.not].filter(Boolean).join(' ') : y.neden; k.s = F.isle(F.coz(X.json(k.u, y.yon)), k.secim);
      if (kartAcik(k)) kartCiz(k);
    }); haber();
  }
  async function xmlYukle(dosyalar) {
    const l = [...dosyalar]; if (!l.length) return false; if (yukleniyor) { showToast('XML dosyaları okunuyor; bitmesini bekle.', 'info'); return false; } yukleniyor = true; olaylar = []; let yeni = 0; let mukerrer = 0; let okunamayan = 0; // olaylar: son yüklemenin okunamayan ve mükerrer dosyaları
    try {
      for (let i = 0; i < l.length; i++) {
        const d = l[i]; const ad = String(d.name || 'dosya.xml').slice(0, 80); const red = (o) => { if (olaylar.length < EN_COK) olaylar.push({ dosya: ad, ...o }); };
        try {
          if (d.size > X.MAX.bayt) throw new Error('XML dosyası 5 MB sınırını aşıyor.');
          X.oku(new Uint8Array(await d.arrayBuffer())).forEach((u) => {
            const m = defter.bak(u); if (m) { mukerrer++; red({ mukerrer: true, neden: m.neden }); return; } if (kayitlar.length >= EN_COK) throw new Error(`Bir oturumda en çok ${EN_COK} belge işlenir; listeden belge çıkar ya da uygulamayı yeniden başlat.`);
            const k = { id: ++sira, kaynak: 'XML', dosya: ad, u, secim: {}, s: null, kart: null, not: u.uyari.filter((x) => !u.kotu.some((y) => y.alan === 'kimlik') || !/VKN\/TCKN (?:okunamadı|kontrol)|^ETTN yok/.test(x)) }; /* kimlik hatası kartta zaten kilit olarak yazar */ defter.ekle(u, k); kayitlar.push(k); yeni++;
          });
        } catch (e) { okunamayan++; red({ hata: U.hataMetni(e) }); }
        if (i % 4 === 3) await new Promise((r) => { setTimeout(r, 0); }); // çok dosyada pencere donmasın
      }
    } finally { yukleniyor = false; }
    hesapla(); const sorun = [mukerrer ? `${mukerrer} mükerrer belge: ikinci kez fiş üretilmedi.` : '', okunamayan && (yeni || mukerrer) ? `${okunamayan} dosya okunamadı; nedeni listede.` : ''].filter(Boolean).join(' '); if (sorun) showToast(sorun, 'err');
    if (!mukerrer && !yeni) return showToast('Seçilen dosyalardan hiçbiri okunamadı; nedeni listede.', 'err'); return !mukerrer && !okunamayan; // mükerrer ya da okunamayan dosya sesli zinciri durdurur; geçerli belgeler listede kalır
  }
  window.XML_FATURA = {
    yukle: xmlYukle, liste: () => kayitlar.filter((k) => k.s), olaylar: () => [...olaylar], turler, cikar,
    ac(id) { const k = kayitlar.find((x) => x.id === id); if (!k) return; if (kartAcik(k)) k.kart.scrollIntoView({ block: 'nearest' }); else kartCiz(k); },
    turAta(id, tur) { const k = kayitlar.find((x) => x.id === id); if (!k || !k.s) return; k.secim = { ...k.secim, tur }; k.s = F.isle(k.s.belge, k.secim); if (kartAcik(k)) kartCiz(k); haber(); }
  };
})();
