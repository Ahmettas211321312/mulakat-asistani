'use strict';
/* ============================================================
 * Copilot PRO — Telefondan belge alma (Masraf → Telefondan Al; yalnız masaüstü). Açılışta yüklenir; masraf motoru (tembel grup) ilk okumada yüklenir.
 * Sunucu ana süreçtedir (main/belge_kopru.js): kullanıcı buradan açmadıkça başlamaz, uygulama her açıldığında KAPALI gelir.
 *  1) Aç / kapat, karekod (renderer/karekod.js) ve adres. Telefon karekodu okutur, "Fiş / Belge Çek"e basar; fotoğraf uçtan uca şifreli gelir
 *  2) Gelen kutusu: belge yalnız ana sürecin belleğindedir. "Masraf Fişi Olarak Oku" belgeyi masraf panelinin KENDİ dosya kutusuna koyar:
 *     okuma, denetim, mükerrer kilidi ve kayıt tek yoldan yürür (telefondaki kamera düğmesiyle aynı yol). "Stüdyo’da Aç" görseli Stüdyo'ya verir
 *  3) Gelen belge kendiliğinden modele GİTMEZ. Ayarlar → "Telefondan gelen fişi kendiliğinden oku" açılırsa (varsayılan kapalı; her belge bir
 *     Gemini okumasıdır) gelen belge sırayla masraf fişi olarak okunur. Dinleme sürerken okunmaz, bildirim de gösterilmez
 * PWA'da (window.electronAPI yok) bölüm hiç kurulmaz: telefonun kendi "Fişi Fotoğrafla" düğmesi vardır.
 * ============================================================ */
(() => {
  const M = typeof window !== 'undefined' ? window.MODUL : null; const K = typeof window !== 'undefined' ? window.KAREKOD : null;
  if (typeof document === 'undefined' || !window.electronAPI || typeof bridge === 'undefined' || typeof store === 'undefined' || !M || !K || !document.getElementById('masrafPanel') || !document.getElementById('masrafDosya')) return;
  const { el, dugme } = M; const SVG = 'http://www.w3.org/2000/svg'; const BOS = { acik: false, adresler: [], bekleyen: 0, alinan: 0, liste: [] };
  let kok = null; let durum = BOS; let secili = 0; let calisan = false; let hata = '';
  const otoAcik = () => store.get('kopruOto', false) === true; const dinliyor = () => isListening || isStarting; const boyYaz = (b) => (b >= 1048576 ? `${(b / 1048576).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const saat = (an) => new Date(an).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  window.KOPRU_BEKLEYEN = () => durum.liste.length;

  function uygula(b) {
    const o = b && typeof b === 'object' ? b : {}; durum = { acik: !!o.acik, adresler: o.acik && Array.isArray(o.adresler) ? o.adresler.filter((x) => typeof x === 'string') : [], bekleyen: Number(o.bekleyen) || 0, alinan: Number(o.alinan) || 0, liste: Array.isArray(o.liste) ? o.liste.filter((x) => x && typeof x.id === 'string') : durum.liste };
    if (secili >= durum.adresler.length) secili = 0; ciz(); return durum;
  }
  const yenile = () => bridge.invoke('kopru-bilgi').then(uygula, () => durum);
  async function ac() { hata = ''; try { uygula({ ...(await bridge.invoke('kopru-ac')), liste: durum.liste }); await yenile(); return showToast('Telefondan belge alma açıldı: karekodu telefonunla okut.', 'ok'); } catch (e) { hata = M.hataMetni(e); ciz(); return showToast(hata, 'err'); } }
  async function kapat() { try { uygula({ ...(await bridge.invoke('kopru-kapat')), liste: durum.liste }); await yenile(); return showToast('Telefondan belge alma kapatıldı.', 'ok'); } catch (e) { return showToast(M.hataMetni(e), 'err'); } }

  // Ana süreçten gelen baytlar → dosya nesnesi → hedef dosya kutusu. Kutunun kendi işleyicisi çalışır; sonucu (app.js isBildir) döner
  function dosyaKoy(giris, d) {
    const u = d.veri instanceof Uint8Array ? d.veri : new Uint8Array(d.veri || []);
    const f = typeof File === 'function' ? new File([u], d.ad, { type: d.tur }) : { name: d.ad, type: d.tur, size: u.length, arrayBuffer: async () => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) };
    if (typeof DataTransfer === 'function') { const t = new DataTransfer(); t.items.add(f); giris.files = t.files; } else giris.files = [f];
    isSonuclari.delete(giris); giris.dispatchEvent(new Event('change', { bubbles: true })); return isSonuclari.get(giris);
  }
  async function belgeAl(id) { const d = await bridge.invoke('kopru-al', id); if (!d || !d.veri) throw new Error('Belge gelen kutusunda yok.'); return d; }
  const sil = async (id) => uygula(await bridge.invoke('kopru-sil', id));
  // Masraf fişi olarak oku: başarılıysa belge kutudan çıkar; okunamadıysa kutuda kalır (yeniden denenebilir ya da Stüdyo'da açılabilir)
  async function masrafOku(id, sessiz) {
    if (calisan) return showToast('Bir belge okunuyor; bitmesini bekle.', 'info') && false; if (dinliyor()) return showToast('Fiş okumak için önce Dinlemeyi durdur.', 'info') && false;
    if (!store.get('gmKey', '')) return showToast('Fiş okumak için Ayarlar (⚙) kısmından Gemini API anahtarını gir. Belge gelen kutusunda bekliyor.', 'err');
    calisan = true; ciz();
    try { if (window.TEMBEL && !window.TEMBEL.hazir('masraf')) await window.TEMBEL.yukle('masraf'); const d = await belgeAl(id); if (!sessiz) M.ana('masraf'); const iyi = await dosyaKoy($('masrafDosya'), d); if (iyi) await sil(id); return !!iyi; } catch (e) { return showToast(`Belge okunamadı: ${M.hataMetni(e)}`, 'err'); } finally { calisan = false; ciz(); }
  }
  async function hepsiniOku() { let n = 0; for (const x of durum.liste.slice()) { if (!(await masrafOku(x.id, true))) break; n++; } if (n) M.ana('masraf'); return n > 0; }
  async function studyodaAc(id) {
    if (calisan) return false; const x = durum.liste.find((y) => y.id === id); if (!x || !/^image\//.test(x.tur)) return showToast('Stüdyo yalnız görsel açar; PDF için "Masraf Fişi Olarak Oku"yu kullan.', 'info') && false;
    try { const d = await belgeAl(id); if (window.STUDYO_ARAC) window.STUDYO_ARAC.ac(); const iyi = await dosyaKoy($('studyoGorsel'), d); if (iyi) { await sil(id); showToast('Görsel Stüdyo’ya alındı: "Çöz" ya da "Görseldeki Faturayı / Belgeyi Kaydet" ile işle.', 'ok'); } return !!iyi; } catch (e) { return showToast(`Belge açılamadı: ${M.hataMetni(e)}`, 'err'); }
  }

  function karekodCiz(adres) {
    const m = K.matris(adres); const y = K.yol(m, 4); const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${y.boyut} ${y.boyut}`); svg.setAttribute('width', '168'); svg.setAttribute('height', '168'); svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Telefondan belge gönderme adresinin karekodu');
    const zemin = document.createElementNS(SVG, 'rect'); zemin.setAttribute('width', String(y.boyut)); zemin.setAttribute('height', String(y.boyut)); zemin.setAttribute('fill', '#fff');
    const yol = document.createElementNS(SVG, 'path'); yol.setAttribute('d', y.d); yol.setAttribute('fill', '#000'); svg.append(zemin, yol); return svg;
  }
  function ciz() {
    if (!kok) return; kok.textContent = '';
    kok.append(el('div', 'hint', 'Telefonla çektiğin fiş ya da fatura fotoğrafı tek dokunuşla bu bilgisayarın gelen kutusuna düşer; okuma ve kayıt burada yapılır. Telefon ve bilgisayar aynı Wi-Fi ağında olmalı. Fotoğraf uçtan uca şifreli gelir; sen işleyene kadar yalnız bellekte durur, diske yazılmaz ve uygulama kapanınca silinir.'));
    const r = el('div', 'row'); r.append(durum.acik ? dugme('Belge Almayı Kapat', 'auto-on', kapat) : dugme('Telefondan Belge Almayı Aç', 'primary', ac), el('span', 'hint', durum.acik ? `Açık · bu oturumda ${durum.alinan} belge geldi` : 'Kapalı')); kok.append(r);
    if (hata) kok.append(el('div', 'st-rozet bad', `⚠ ${hata}`));
    if (durum.acik) {
      const g = el('div', 'ekran2-govde');
      if (!durum.adresler.length) g.append(el('div', 'hint', 'Yerel ağ adresi bulunamadı: bilgisayar bir Wi-Fi ya da kablolu ağa bağlı değil.'));
      else {
        const adres = durum.adresler[Math.min(secili, durum.adresler.length - 1)]; const kare = el('div', 'ekran2-kare'); try { kare.append(karekodCiz(adres)); } catch (e) { kare.textContent = 'Karekod çizilemedi; adresi telefona elle yaz.'; }
        const yan = el('div', 'ekran2-yan'); yan.append(el('div', '', 'Telefonun kamerasıyla karekodu okut, açılan sayfada "Fiş / Belge Çek"e bas. Sayfa açık kaldıkça art arda belge gönderebilirsin.')); const a = el('div', 'ekran2-adres', adres); a.title = 'Adresin "#" sonrasındaki bölüm şifre anahtarıdır; kimseyle paylaşma'; yan.append(a);
        if (durum.adresler.length > 1) { const d = el('div', 'row'); d.append(el('span', 'hint', 'Bağlanamıyorsa başka ağ adresini dene:')); durum.adresler.forEach((x, i) => { const b = el('button', i === secili ? 'auto-on' : ''); b.type = 'button'; b.textContent = (x.match(/^http:\/\/([^:/]+)/) || [])[1] || `adres ${i + 1}`; b.addEventListener('click', () => { secili = i; ciz(); }); d.append(b); }); yan.append(d); }
        g.append(kare, yan);
      }
      kok.append(g, el('div', 'hint', 'Windows güvenlik duvarı sorarsa "Özel ağlar" için izin ver. Karekodu yalnız kendi telefonuna göster; güvenmediğin (ortak, misafir) ağlarda kullanma. Telefon bu bilgisayara komut gönderemez: yalnız belge gelir ve sen işlemeden hiçbir yere gitmez.'));
    }
    kok.append(el('div', 'st-alt', `Gelen kutusu (${durum.liste.length})`));
    if (!durum.liste.length) kok.append(el('div', 'bos', durum.acik ? 'Henüz belge gelmedi. Telefondan gönderilen belge burada görünür.' : 'Gelen kutusu boş. Telefondan belge almak için yukarıdan aç.'));
    if (durum.liste.length > 1) kok.append(dugme('Hepsini Masraf Fişi Olarak Oku', '', hepsiniOku));
    const l = el('div', 'tk-liste'); durum.liste.forEach((x) => {
      const c = el('article', 'tk-kalem'); const u = el('div', 'tk-ust'); u.append(el('b', '', x.ad), el('span', 'ms-durum', /pdf$/.test(x.tur) ? 'PDF' : 'Görsel')); c.append(u, el('div', 'hint', `${boyYaz(x.boy)} · ${saat(x.an)}`));
      const s = el('div', 'row'); const oku = dugme('Masraf Fişi Olarak Oku', 'primary', () => masrafOku(x.id)); const st = dugme('Stüdyo’da Aç', '', () => studyodaAc(x.id)); const sl = dugme('Belgeyi Sil', 'warn', () => sil(x.id).then(() => true)); oku.disabled = st.disabled = calisan; s.append(oku, st, sl); c.append(s); l.append(c);
    }); kok.append(l);
    kok.append(el('div', 'hint', otoAcik() ? 'Otomatik okuma AÇIK: gelen belge sırayla masraf fişi olarak okunur (her belge bir Gemini okuması). Ayarlar’dan kapatılır.' : 'Gelen belge sen işleyene kadar hiçbir yere gönderilmez. Kendiliğinden okunması için Ayarlar → "Telefondan gelen fişi kendiliğinden oku" (varsayılan kapalı).'));
  }
  M.altSekme('masraf', 'telefon', 'Telefondan Al', (k) => { kok = k; ciz(); yenile(); }, () => { ciz(); yenile(); });

  // Ana süreçten: belge geldi / sunucu durumu değişti. Dinleme sürerken bildirim ve otomatik okuma yok
  let otoSirada = false;
  async function otoOku() { if (otoSirada || !otoAcik() || dinliyor() || calisan) return false; otoSirada = true; try { await yenile(); return await hepsiniOku(); } finally { otoSirada = false; } }
  bridge.on('kopru-olay', (o) => {
    const e = o && typeof o === 'object' ? o : {}; if (typeof e.neden === 'string' && e.neden) { hata = e.neden.slice(0, 300); showToast(hata, 'err'); }
    if (e.son && typeof e.son.ad === 'string' && !dinliyor()) showToast(`Telefondan belge geldi: ${e.son.ad.slice(0, 60)} (${boyYaz(Number(e.son.boy) || 0)}). Masraf → Telefondan Al.`, 'ok');
    yenile().then(() => { if (e.son) otoOku(); });
  });
  window.KOPRU_OTO = otoOku;
  const chk = document.getElementById('kopruOtoChk'); if (chk) { chk.checked = otoAcik(); chk.addEventListener('change', () => { store.set('kopruOto', !!chk.checked); ciz(); }); }
  yenile();
})();
