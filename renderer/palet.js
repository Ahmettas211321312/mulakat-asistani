/* ============================================================
 * Copilot PRO — Komut Paleti (Ctrl+K; telefonda üst başlıktaki büyüteç düğmesi)
 * Sesli komut defterinin (renderer/sesli_komut.js KAYIT) klavye ve dokunma yüzü: aynı komutlar, aynı çözümleyici, aynı onay kuralları.
 *  • Arama tamamen yereldir: ağ, model ve depo okuması yoktur. Satırlar defterdeki ÖRNEK sözlerdir; liste ayrıca elle tutulmaz
 *  • Çalıştırma tek yoldan yürür: seçilen ya da yazılan söz window.sesliKomutYaz ile komut motoruna gider. Burada hiçbir düğmeye basılmaz,
 *    hiçbir ayar değiştirilmez; silen ve kapatan komutlar yine motorun onayını ister, bilgisayar komutu yine başında "Windows" ister
 *  • Serbest metin ("şirket adı", "not") isteyen komut çalıştırılmaz, kutuya yazılır: örnekteki ad düzeltilip Enter'a basılır
 *  • Canlı görüşme hattına dokunmaz: yazılan söz transkripte, görüşme hafızasına ve modele girmez
 * Kayıt: store 'paletSon' → son çalıştırılan en çok 8 söz (yalnız bu cihazda; yedeğe ve senkrona girmez)
 * ============================================================ */
(function (root, factory) {
  const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.PALET = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SATIR = 12; const SON_EN_COK = 8; const SOZ_EN_COK = 160; const SERBEST = /<(?:ad|metin)>/;
  const kalip = (x) => (Array.isArray(x) ? x[0] : x);
  // Defter → satırlar: her örnek söz bir satır. doldur: söz serbest metin taşır (çalıştırılmaz, kutuya yazılır) · onay: motor onay ister
  function dizin(S, ortam) {
    const l = [];
    S.yardim(ortam).forEach((g) => g.komutlar.forEach((x) => {
      const k = S.KAYIT.find((y) => y.id === x.id); if (!k) return; const doldur = [...k.tr, ...k.en].some((y) => SERBEST.test(kalip(y)));
      const sozcuk = (m) => S.katla(m).split(/[^a-z0-9]+/).filter(Boolean); const es = (k.es || []).map(kalip).join(' ');
      // ara: örnek sözün sözcükleri (asıl eşleşme) · ek: komutun adı ve eş söyleyişleri; yalnız ilk örnekte durur ki çok örnekli komut listeyi doldurmasın
      const ad = x.ad.length > 60 && x.ad.includes(':') ? x.ad.slice(0, x.ad.indexOf(':')) : x.ad; // çok seçenekli komutun uzun dökümü satırda yazılmaz ("Alt sekmeyi aç: takvim, ..."); aramada yine geçerlidir
      x.ornek.forEach((soz, i) => l.push({ id: x.id, ad, grup: g.ad, soz, kisayol: x.kisayol || '', doldur, onay: !!k.requiresConfirmation || k.risk === 'yikici', ilk: i === 0, ara: sozcuk(soz), ek: i === 0 ? sozcuk(`${x.ad} ${es}`) : [] }));
    }));
    return l;
  }
  // Sorgunun her sözcüğü satırda geçmeli: tam sözcük 3, sözcük başı 2, içinde 1. Türkçe ek, sözcük başı eşleşmesiyle karşılanır ("akisi" → "akisini").
  // Örnek sözdeki eşleşme iki kat sayılır; komutun adında ya da eş söyleyişinde geçen sözcük de bulur ama geride kalır
  const enIyi = (l, s) => { let en = 0; for (const w of l) { const p = w === s ? 3 : w.startsWith(s) ? 2 : s.length >= 3 && w.includes(s) ? 1 : 0; if (p > en) en = p; if (en === 3) break; } return en; };
  // → [puan, asil]: asil = sorgunun bütün sözcükleri örnek sözün kendisinde bulundu (komutun adına ya da eş söyleyişine başvurulmadı)
  function puan(x, sozcukler, bas) {
    let t = 0; let asil = true;
    for (const s of sozcukler) { const a = enIyi(x.ara, s); const p = a ? a * 2 : enIyi(x.ek, s); if (!p) return [0, false]; if (!a) asil = false; t += p; }
    return [t + (bas && x.ara.slice(0, sozcukler.length).join(' ').startsWith(bas) ? 4 : 0), asil];
  }
  /* → en çok SATIR satır. Boş sorguda önce son kullanılanlar, sonra her komutun ilk örneği (defter sırasıyla).
   * Aynı söz iki kez listelenmez; eşit puanda defter sırası korunur.
   * Bir komutun kendi örneği sorguyu karşılıyorsa, aynı komutun yalnız uzun adı sayesinde eşleşen öbür örneği listelenmez:
   * "nakit" yazınca "Nakit akışını göster" gelir; adında bütün alt sekmeler sayıldığı için "Hesaplayıcıyı aç" gelmez */
  function ara(l, sorgu, katla, son = []) {
    const sozcukler = katla(String(sorgu || '').slice(0, SOZ_EN_COK)).split(/[^a-z0-9]+/).filter(Boolean); const gorulen = new Set(); const o = [];
    const ekle = (x, ek) => { if (gorulen.has(x.soz) || o.length >= SATIR) return; gorulen.add(x.soz); o.push(ek ? { ...x, ...ek } : x); };
    const sonlar = sonTemiz(son);
    if (!sozcukler.length) { sonlar.forEach((s) => { const x = l.find((y) => y.soz === s); if (x) ekle(x, { son: true }); }); l.filter((x) => x.ilk).forEach((x) => ekle(x)); return o; }
    const bas = sozcukler.join(' ');
    const uyan = l.map((x, i) => { const [p, asil] = puan(x, sozcukler, bas); return [p, i, x, asil]; }).filter((y) => y[0] > 0); const asilVar = new Set(uyan.filter((y) => y[3]).map((y) => y[2].id));
    uyan.filter((y) => y[3] || !asilVar.has(y[2].id)).map((y) => [y[0] + (sonlar.includes(y[2].soz) ? 2 : 0), y[1], y[2]]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach((y) => ekle(y[2], sonlar.includes(y[2].soz) ? { son: true } : null));
    return o;
  }
  const sonTemiz = (son) => (Array.isArray(son) ? son : []).filter((x, i, d) => typeof x === 'string' && x.trim() && x.length <= SOZ_EN_COK && d.indexOf(x) === i).slice(0, SON_EN_COK);
  const sonEkle = (son, metin) => { const m = String(metin || '').replace(/\s+/g, ' ').trim().slice(0, SOZ_EN_COK); return m ? sonTemiz([m, ...sonTemiz(son)]) : sonTemiz(son); };
  return { SATIR, SON_EN_COK, SOZ_EN_COK, dizin, ara, sonTemiz, sonEkle };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.PALET && document.getElementById('paletKutu')) (() => {
  const P = window.PALET; const kutu = $('paletKutu'); const girdi = $('paletGirdi'); const liste = $('paletListe'); const ipucu = $('paletIpucu'); const dugme = $('paletBtn'); const kok = document.documentElement;
  const mobil = !window.electronAPI; let dz = null; let satirlar = []; let secili = 0;
  const S = () => window.SESLI_KOMUT; // defter en son yüklenir (sesli_komut.js): ilk açılışta okunur
  const acikMi = () => !kutu.hidden; const son = () => P.sonTemiz(store.get('paletSon', null));
  const el = (t, c, m) => { const e = document.createElement(t); if (c) e.className = c; if (m !== undefined) e.textContent = m; return e; };
  // Yazılan metin, olduğu gibi bir komut mu? (kesin kalıp). Öyleyse listede en üstte durur: Enter onu çalıştırır
  const komutMu = (m) => { const r = S().coz(m); return !!(r && r.adimlar && r.adimlar.length); };

  function ciz() {
    const m = girdi.value.replace(/\s+/g, ' ').trim(); const bulunan = P.ara(dz, m, S().katla, son()); const ayni = bulunan.some((x) => x.soz === m); const serbest = m && !ayni ? { serbest: true, soz: m, ad: 'Yazdığını komut olarak çalıştır', grup: '', kisayol: '' } : null;
    satirlar = serbest && komutMu(m) ? [serbest, ...bulunan.slice(0, P.SATIR - 1)] : serbest ? [...bulunan.slice(0, P.SATIR - 1), serbest] : bulunan; secili = Math.min(secili, Math.max(0, satirlar.length - 1));
    liste.textContent = '';
    satirlar.forEach((x, i) => {
      const r = el('div', `pl-satir${x.serbest ? ' pl-serbest' : ''}`); r.id = `paletSatir${i}`; r.setAttribute('role', 'option'); r.setAttribute('aria-selected', String(i === secili));
      const ust = el('div', 'pl-ust'); ust.append(el('b', '', x.serbest ? `“${x.soz}”` : x.soz)); if (x.kisayol) ust.append(el('kbd', '', x.kisayol)); if (x.onay) ust.append(el('span', 'pl-onay', 'onay ister')); if (x.son) ust.append(el('span', 'pl-son', 'son kullanılan'));
      r.append(ust, el('span', 'pl-alt', x.serbest ? x.ad : `${x.ad}${!x.doldur ? '' : x.soz === m ? ' · Enter: çalıştırır' : ' · Enter: kutuya yazar, adı düzelt'}`));
      r.addEventListener('click', () => { secili = i; sec(); }); liste.append(r);
    });
    if (!satirlar.length) liste.append(el('div', 'hint', 'Eşleşen komut yok.'));
    girdi.setAttribute('aria-activedescendant', satirlar.length ? `paletSatir${secili}` : '');
    ipucu.textContent = mobil ? 'Dokun: çalıştır · Komutları "ve" ile bağlayabilirsin: "provayı aç ve sonraki soru"' : '↑ ↓ seç · Enter çalıştır · Tab kutuya yaz · Esc kapat · "ve" ile bağla: "hızı yavaşa al ve yazıyı büyüt"';
  }
  function isaretle(i) {
    if (!satirlar.length) return; secili = (i + satirlar.length) % satirlar.length;
    [...liste.children].forEach((r, k) => { if (r.getAttribute('role') === 'option') r.setAttribute('aria-selected', String(k === secili)); });
    girdi.setAttribute('aria-activedescendant', `paletSatir${secili}`); const r = liste.children[secili]; if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
  }
  const doldur = (soz) => { girdi.value = soz; secili = 0; ciz(); girdi.focus(); if (girdi.setSelectionRange) girdi.setSelectionRange(soz.length, soz.length); return true; };
  // → true: komut motoruna verildi · false: yalnız kutu dolduruldu ya da çalıştıracak söz yok.
  // Serbest metinli örnek önce kutuya yazılır (ad düzeltilsin diye); kutudaki söz zaten o örnekse ikinci Enter çalıştırır
  function sec() {
    const x = satirlar[secili]; if (!x) return false; if (x.doldur && !x.serbest && girdi.value.replace(/\s+/g, ' ').trim() !== x.soz) { doldur(x.soz); return false; }
    return calistir(x.soz);
  }
  function calistir(soz) {
    const m = String(soz || '').replace(/\s+/g, ' ').trim(); if (!m) return false;
    if (typeof window.sesliKomutYaz !== 'function') { showToast('Komut motoru yüklenemedi; uygulamayı yeniden aç.', 'err'); return false; }
    kapat(false); store.set('paletSon', P.sonEkle(son(), m)); window.sesliKomutYaz(m); return true;
  }
  function ac(metin = '') {
    if (!S()) { showToast('Komut motoru yüklenemedi; uygulamayı yeniden aç.', 'err'); return false; }
    if (!dz) dz = P.dizin(S(), mobil ? 'pwa' : 'masaustu');
    kutu.hidden = false; dugme.setAttribute('aria-expanded', 'true'); kok.classList.add('palet-acik'); girdi.value = String(metin || ''); secili = 0; ciz(); girdi.focus(); if (girdi.select) girdi.select(); return true;
  }
  function kapat(odak = true) {
    if (!acikMi()) return false; kutu.hidden = true; dugme.setAttribute('aria-expanded', 'false'); kok.classList.remove('palet-acik'); liste.textContent = ''; satirlar = [];
    if (odak && dugme.focus && !dugme.hidden) dugme.focus({ preventScroll: true }); return true;
  }
  const degistir = () => (acikMi() ? kapat() : ac());

  dugme.addEventListener('click', () => isBildir(dugme, degistir()));
  girdi.addEventListener('input', () => { secili = 0; ciz(); });
  girdi.addEventListener('keydown', (e) => {
    if (e.isComposing) return; // Çince / Japonca girişte Enter önce yazımı tamamlar
    if (e.key === 'ArrowDown') isaretle(secili + 1); else if (e.key === 'ArrowUp') isaretle(secili - 1);
    else if (e.key === 'Enter') sec();
    else if (e.key === 'Tab' && !e.shiftKey && satirlar[secili]) doldur(satirlar[secili].soz);
    else if (e.key === 'Escape') kapat();
    else { e.stopPropagation(); return; } // yazı: alttaki panelin tuş dinleyicileri (ok tuşuyla kaydırma, Esc) karışmasın
    e.preventDefault(); e.stopPropagation();
  });
  // Ctrl+K (Mac klavyesinde ⌘K): odak nerede olursa olsun. Yakalama aşamasında dinlenir; soru kutusu tuşları kendine saklar
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'k') return;
    e.preventDefault(); if (e.stopPropagation) e.stopPropagation();
    // Göz Teması şeridine kutu sığmaz: "komut paletini aç" sözüyle aynı yoldan gidilir (motor önce şeritten çıkar, sonra paleti açar)
    if (kok.classList.contains('goz') && !acikMi() && typeof window.sesliKomutYaz === 'function') { window.sesliKomutYaz('komut paletini aç'); return; }
    degistir();
  }, true);
  // Esc: odak arama kutusundan çıkmış olsa da önce paleti kapatır; alttaki panel ve bekleyen onay kartı yerinde kalır
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !acikMi()) return; e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); kapat(); }, true);
  // Kutunun dışına basış kapatır; odak düğmeye taşınmaz (basılan yer odağı alır)
  document.addEventListener('pointerdown', (e) => { if (acikMi() && e.target && !kutu.contains(e.target) && !dugme.contains(e.target)) kapat(false); }, true);
  window.PALET_AC = ac; window.PALET_KAPAT = kapat; window.PALET_ACIK = acikMi; window.PALET_CALISTIR = calistir;
})();
