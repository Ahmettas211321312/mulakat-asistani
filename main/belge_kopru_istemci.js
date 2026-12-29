'use strict';
/* ============================================================
 * Telefondan belge gönderme: TELEFONDA çalışan sayfa betiği. Ana süreç (main/belge_kopru.js) bu dosyayı olduğu gibi sunar; uygulamanın kendi
 * penceresinde yüklenmez.
 *  • Tek dokunuş: "Fiş / Belge Çek" telefonun kamerasını açar; çekilen fotoğraf küçültülür (uzun kenar 2000 px, JPEG), parçalara bölünür,
 *    her parça ayrı şifrelenir (main/ikinci_ekran_sifre.js; anahtar adresin "#" sonrasındadır, tarayıcı onu ağa hiç göndermez) ve yalnız
 *    bu sayfanın geldiği bilgisayara gönderilir. Başka adrese istek yoktur.
 *  • Fotoğraf ve anahtar telefonda saklanmaz: depo, çerez ya da önbellek kullanılmaz; sayfa kapanınca iz kalmaz.
 *  • Sunucudan gelen hiçbir metin işaretleme ya da kod olarak yorumlanmaz: ekrana yalnız textContent ile yazılır.
 * ============================================================ */
(function (root) {
  if (typeof document === 'undefined') return;
  const $ = (id) => document.getElementById(id);
  const SIFRE = root.EKRAN2_SIFRE;
  const PARCA = 96 * 1024;             // main/belge_kopru.js SINIR.parca ile aynı olmalı: son parça dışındakiler tam bu boydadır
  const EN_BUYUK = 8 * 1024 * 1024;    // SINIR.dosya
  const KENAR = 2000; const KALITE = 0.86; const KUCUK = 900 * 1024; // bundan küçük görsel yeniden sıkıştırılmaz
  const TUR = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'application/pdf': 1 };
  const cekBtn = $('cekBtn'); const secBtn = $('secBtn'); const kamera = $('kamera'); const dosya = $('dosya'); const durum = $('durum'); const baglanti = $('baglanti');
  const ilerleme = $('ilerleme'); const cubuk = $('cubuk'); const liste = $('liste');
  const durumYaz = (metin, sinif) => { durum.textContent = metin; durum.className = sinif || ''; };
  const baglantiYaz = (metin, sinif) => { baglanti.textContent = metin; baglanti.className = sinif || ''; };
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

  if (typeof BigInt !== 'function' || typeof root.fetch !== 'function' || typeof TextEncoder !== 'function' || !root.crypto || typeof root.crypto.getRandomValues !== 'function' || !SIFRE) {
    durumYaz('Bu tarayıcı desteklenmiyor. Telefonun tarayıcısını güncelleyip karekodu yeniden okut.', 'hata'); baglantiYaz('Desteklenmiyor', 'hata'); return;
  }
  const EK = new TextEncoder().encode('copilot-belge-v1');
  let anahtar = null;
  try { anahtar = SIFRE.b64(root.location.hash.slice(1)); } catch (e) { anahtar = null; }
  if (!anahtar || anahtar.length !== 32) { durumYaz('Adres eksik: bilgisayardaki karekodu yeniden okut.', 'hata'); baglantiYaz('Anahtar yok', 'hata'); return; }

  const HATA = {
    anahtar: 'Karekod eski ya da köprü yeniden açılmış: bilgisayardaki karekodu yeniden okut.', dolu: 'Bilgisayardaki gelen kutusu dolu: önce oradaki belgeleri işle ya da sil.',
    tur: 'Bu dosya türü kabul edilmiyor (JPEG, PNG, WebP ya da PDF olmalı).', boy: 'Dosya 8 MB sınırını aşıyor.', sira: 'Aktarım yarıda kesildi; belgeyi yeniden gönder.', bitmis: 'Bu belge zaten gönderilmiş.',
    kapali: 'Bilgisayarda telefondan belge alma kapalı.', sunucu: 'Bilgisayar belgeyi alamadı; yeniden dene.'
  };
  const rastgele = (n) => { const b = new Uint8Array(n); root.crypto.getRandomValues(b); return b; };
  const onalti = (b) => Array.prototype.map.call(b, (x) => (x < 16 ? '0' : '') + x.toString(16)).join('');
  const istek = (govde) => root.fetch('b', { method: 'POST', body: govde, headers: { 'Content-Type': 'application/octet-stream' }, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });

  // Tek parça: başlık boyu (2 bayt) | başlık JSON | veri → şifreli paket. Meşgul / hız yanıtında kısa bekleyip üç kez dener
  async function parcaGonder(baslik, veri) {
    const b = new TextEncoder().encode(JSON.stringify(baslik));
    const acik = new Uint8Array(2 + b.length + veri.length); acik[0] = b.length >> 8; acik[1] = b.length & 255; acik.set(b, 2); acik.set(veri, 2 + b.length);
    const paket = SIFRE.muhurle(anahtar, rastgele(12), acik, EK);
    for (let deneme = 0; ; deneme++) {
      let r;
      try { r = await istek(paket); } catch (e) { throw new Error('Bilgisayara ulaşılamıyor: telefon aynı Wi-Fi ağında mı, köprü açık mı?'); }
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      if (r.ok && j && j.tamam === true) return j.bitti === true;
      const kod = j && typeof j.hata === 'string' ? j.hata : '';
      if ((kod === 'mesgul' || kod === 'hiz') && deneme < 3) { await bekle(1500); continue; }
      throw new Error(HATA[kod] || (r.status === 404 ? HATA.kapali : 'Belge gönderilemedi (' + r.status + ').'));
    }
  }
  async function gonder(veri, tur, ad, ilerle) {
    if (!veri.length) throw new Error('Dosya boş.'); if (veri.length > EN_BUYUK) throw new Error(HATA.boy);
    const n = Math.ceil(veri.length / PARCA); const k = onalti(rastgele(8)); let bitti = false;
    for (let i = 0; i < n; i++) {
      bitti = await parcaGonder({ k: k, i: i, n: n, b: veri.length, tur: tur, ad: ad }, veri.subarray(i * PARCA, Math.min(veri.length, (i + 1) * PARCA)));
      ilerle((i + 1) / n);
    }
    if (!bitti) throw new Error(HATA.sira);
  }

  /* ---------- Görseli küçült: uzun kenar 2000 px, JPEG. Açılamayan ya da zaten küçük görsel olduğu gibi gider ---------- */
  const baytlar = (blob) => new Promise((coz, red) => { const r = new FileReader(); r.onload = () => coz(new Uint8Array(r.result)); r.onerror = () => red(new Error('Dosya okunamadı.')); r.readAsArrayBuffer(blob); });
  async function hazirla(f) {
    const tur = f.type || (/\.pdf$/i.test(f.name || '') ? 'application/pdf' : ''); const ad = String(f.name || 'belge').slice(0, 80);
    if (tur === 'application/pdf') { if (f.size > EN_BUYUK) throw new Error(HATA.boy); return { veri: await baytlar(f), tur: tur, ad: ad }; }
    if (!/^image\//.test(tur)) throw new Error(HATA.tur);
    if (TUR[tur] && f.size <= KUCUK) return { veri: await baytlar(f), tur: tur, ad: ad };
    let resim = null;
    try { resim = typeof root.createImageBitmap === 'function' ? await root.createImageBitmap(f) : null; } catch (e) { resim = null; }
    if (!resim) { if (TUR[tur] && f.size <= EN_BUYUK) return { veri: await baytlar(f), tur: tur, ad: ad }; throw new Error('Görsel açılamadı; telefonun kamerasıyla JPEG olarak çek.'); }
    const oran = Math.min(1, KENAR / Math.max(resim.width, resim.height)); const tuval = document.createElement('canvas');
    tuval.width = Math.max(1, Math.round(resim.width * oran)); tuval.height = Math.max(1, Math.round(resim.height * oran));
    tuval.getContext('2d').drawImage(resim, 0, 0, tuval.width, tuval.height); if (typeof resim.close === 'function') resim.close();
    const blob = await new Promise((coz) => tuval.toBlob(coz, 'image/jpeg', KALITE));
    tuval.width = tuval.height = 0;
    if (!blob) throw new Error('Görsel hazırlanamadı.');
    if (TUR[tur] && blob.size >= f.size && f.size <= EN_BUYUK) return { veri: await baytlar(f), tur: tur, ad: ad };
    return { veri: await baytlar(blob), tur: 'image/jpeg', ad: ad };
  }

  /* ---------- Kuyruk: dosyalar sırayla gider ---------- */
  let mesgul = false;
  function satir(ad) {
    const li = document.createElement('li'); const a = document.createElement('span'); a.textContent = ad; const s = document.createElement('span'); s.textContent = 'Hazırlanıyor…';
    li.appendChild(a); li.appendChild(s); liste.insertBefore(li, liste.firstChild); while (liste.children.length > 30) liste.removeChild(liste.lastChild);
    return (metin, sinif) => { s.textContent = metin; s.className = sinif || ''; };
  }
  async function hepsi(dosyalar) {
    const l = Array.prototype.slice.call(dosyalar || []); if (!l.length || mesgul) return;
    mesgul = true; cekBtn.disabled = secBtn.disabled = true; ilerleme.hidden = false; let iyi = 0; let kotu = '';
    for (let i = 0; i < l.length; i++) {
      const yaz = satir(String(l[i].name || 'belge').slice(0, 60)); cubuk.style.width = '0%'; durumYaz(l.length > 1 ? 'Gönderiliyor: ' + (i + 1) + ' / ' + l.length : 'Gönderiliyor…');
      try {
        const h = await hazirla(l[i]);
        await gonder(h.veri, h.tur, h.ad, (o) => { cubuk.style.width = Math.round(o * 100) + '%'; yaz('%' + Math.round(o * 100)); });
        yaz('Gönderildi ✓', 'iyi'); iyi++;
      } catch (e) { kotu = e && e.message ? e.message : 'Belge gönderilemedi.'; yaz('Gönderilemedi', 'hata'); if (/karekodu yeniden okut/.test(kotu)) break; }
    }
    mesgul = false; cekBtn.disabled = secBtn.disabled = false; ilerleme.hidden = true;
    if (kotu) durumYaz(kotu, 'hata'); else durumYaz(iyi > 1 ? iyi + ' belge bilgisayara gönderildi. Sıradakini çekebilirsin.' : 'Belge bilgisayara gönderildi. Sıradakini çekebilirsin.', 'iyi');
    if (iyi && root.navigator && typeof root.navigator.vibrate === 'function') { try { root.navigator.vibrate(40); } catch (e) { /* izin yok */ } }
  }
  cekBtn.addEventListener('click', () => { kamera.value = ''; kamera.click(); });
  secBtn.addEventListener('click', () => { dosya.value = ''; dosya.click(); });
  kamera.addEventListener('change', () => { hepsi(kamera.files); });
  dosya.addEventListener('change', () => { hepsi(dosya.files); });

  // Bilgisayar duyuluyor mu? Yalnız bu sayfanın kendi stil dosyası istenir (anahtar gerektirmez, veri taşımaz)
  async function yokla() {
    try { const r = await root.fetch('s.css', { cache: 'no-store', credentials: 'omit', redirect: 'error' }); baglantiYaz(r.ok ? 'Bilgisayara bağlı' : 'Köprü kapalı', r.ok ? 'iyi' : 'hata'); return r.ok; } catch (e) { baglantiYaz('Bağlantı yok', 'hata'); return false; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') yokla(); });
  yokla().then((var_) => { cekBtn.disabled = secBtn.disabled = false; if (!var_) durumYaz('Bilgisayara ulaşılamıyor: telefon aynı Wi-Fi ağında mı, köprü açık mı?', 'hata'); });
}(typeof self !== 'undefined' ? self : this));
