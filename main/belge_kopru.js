'use strict';
/* ============================================================
 * Telefondan belge alma köprüsü: yerel ağ sunucusu (ana süreç). Telefonla çekilen fiş / fatura fotoğrafı bu bilgisayarın gelen kutusuna düşer;
 * okuma, denetim ve kayıt bu bilgisayarda, kullanıcının seçtiği akışta (Masraf ya da Stüdyo) yapılır.
 *
 * GÜVENLİK
 *  • Kullanıcı Masraf → "Telefondan Al" sekmesinden açmadıkça bu dosya yüklenmez, port dinlenmez. Uygulama her açıldığında KAPALI gelir;
 *    "Kapat" denince ya da uygulama kapanınca sunucu durur. Gelen kutusu yalnız bellektedir: işlenen ya da silinen belge o an,
 *    kalanlar uygulama kapanınca silinir (diske hiç yazılmaz).
 *  • Adres her açılışta yenidir: rastgele 128 bitlik yol + rastgele port. Yolu bilmeyen her isteğe boş 404 döner.
 *  • Uçtan uca şifreli ve kimlik doğrulamalı (ChaCha20-Poly1305, main/ikinci_ekran_sifre.js; her parça için rastgele nonce). 256 bitlik anahtar
 *    adresin "#" sonrasındadır: tarayıcı o bölümü ağa göndermez, anahtar yalnız karekodda ve telefonun belleğinde durur. Etiketi tutmayan
 *    parça HİÇ işlenmez: karekodu okutmamış biri kutuya belge koyamaz, yoldaki biri içeriği okuyamaz. (Sayfa http ile gelir: ağdaki
 *    trafiği DEĞİŞTİREBİLEN birine karşı koruma yoktur; güvenilmeyen ağda kullanılmaz.)
 *  • Telefon bilgisayara KOMUT gönderemez: tek yazma ucu belge parçası kabul eder. Gelen bayt çalıştırılmaz, diske yazılmaz, kendiliğinden
 *    modele gönderilmez; yalnız bellekteki gelen kutusuna konur ve kullanıcı bu bilgisayarda elle işler.
 *  • Yalnız JPEG, PNG, WebP ve PDF: tür, dosyanın ilk baytlarıyla doğrulanır. Sınırlar: dosya 8 MB, kutuda 20 belge / 64 MB, eşzamanlı 3 aktarım,
 *    dakikada 240 parça. Yeniden oynatma: biten aktarımın kimliği ve sırası dışı parça reddedilir. Art arda geçersiz istek gelirse sunucu kendini kapatır.
 *
 * olustur({ kok, bildir, bagla }) → { ac(), kapat(), temizle(), durum(), liste(), al(id), sil(id) }
 * ============================================================ */
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const SIFRE = require('./ikinci_ekran_sifre.js');

const SINIR = Object.freeze({ parca: 96 * 1024, parcaSayisi: 96, baslik: 600, dosya: 8 * 1024 * 1024, kutu: 20, kutuBayt: 64 * 1024 * 1024, aktarim: 3, bekleMs: 60000, dakikada: 240, gecersiz: 24, baglanti: 16, ad: 80, biten: 400 });
const EK = Buffer.from('copilot-belge-v1'); // iletiye bağlı sabit ek veri: ikinci ekran iletileriyle karışmaz
const TURLER = Object.freeze({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const SAYFA = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#121216">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<title>Belge Gönder</title>
<link rel="stylesheet" href="s.css">
</head>
<body>
<div id="ust"><b>Copilot PRO</b><span id="baglanti" role="status">Hazırlanıyor…</span></div>
<div id="orta">
<button id="cekBtn" type="button" disabled>Fiş / Belge Çek</button>
<button id="secBtn" type="button" disabled>Galeriden ya da Dosyadan Seç</button>
<input id="kamera" type="file" accept="image/*" capture="environment" hidden>
<input id="dosya" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden>
<div id="durum" role="status" aria-live="polite">Karekodu okuttuğun bilgisayara belge gönderir.</div>
<div id="ilerleme" hidden><i id="cubuk"></i></div>
</div>
<ul id="liste" aria-label="Gönderilenler"></ul>
<div id="alt">Fotoğraf uçtan uca şifreli gider ve yalnız bilgisayarın belleğinde durur. Bu sayfa kapanınca telefonda iz kalmaz.</div>
<script src="k.js"></script>
<script src="i.js"></script>
</body>
</html>
`;

const STIL = `:root { color-scheme: dark; }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
[hidden] { display: none !important; }
html, body { min-height: 100%; background: #121216; color: #eceef2; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-text-size-adjust: 100%; }
body { display: flex; flex-direction: column; gap: 14px; padding: calc(12px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left)); }
#ust { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 14px; color: #b0b6c2; }
#ust b { color: #94b9ff; font-weight: 600; } #baglanti.iyi { color: #5bcb8d; } #baglanti.hata { color: #f47f87; }
#orta { display: flex; flex-direction: column; gap: 12px; }
button { min-height: 56px; border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 14px; background: #202127; color: #eceef2; font: inherit; font-size: 17px; }
#cekBtn { min-height: 132px; background: #2f6be0; border-color: transparent; color: #fff; font-size: 22px; font-weight: 600; }
button:disabled { opacity: 0.45; } button:active { filter: brightness(1.15); }
#durum { min-height: 22px; font-size: 15px; line-height: 1.45; color: #b0b6c2; } #durum.hata { color: #f47f87; } #durum.iyi { color: #5bcb8d; }
#ilerleme { height: 6px; border-radius: 3px; background: #2a2c34; overflow: hidden; } #cubuk { display: block; height: 100%; width: 0; background: #3d7aef; transition: width 0.15s; }
#liste { list-style: none; display: flex; flex-direction: column; gap: 6px; }
#liste li { display: flex; justify-content: space-between; gap: 10px; padding: 9px 12px; border: 1px solid rgba(255, 255, 255, 0.075); border-radius: 10px; background: #18191e; font-size: 14px; }
#liste li span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } #liste li .iyi { flex: 0 0 auto; color: #5bcb8d; } #liste li .hata { flex: 0 0 auto; color: #f47f87; }
#alt { margin-top: auto; font-size: 12.5px; line-height: 1.5; color: #8a919f; }
`;

/* ---------- Yerel ağ adresleri: önce ev / ofis ağı, sanal bağdaştırıcılar sona (main/ikinci_ekran.js ile aynı kural) ---------- */
const OZEL = (ip) => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
const SANAL = /virtual|vmware|vbox|virtualbox|hyper-v|vethernet|wsl|docker|loopback|tailscale|zerotier|bluetooth|vpn|tap-|tun/i;
function adresler(arayuzler = os.networkInterfaces()) {
  const l = [];
  Object.keys(arayuzler || {}).forEach((ad) => (arayuzler[ad] || []).forEach((a) => {
    const v4 = a && (a.family === 'IPv4' || a.family === 4);
    if (!v4 || a.internal || !a.address || /^169\.254\./.test(a.address)) return;
    l.push({ ip: a.address, puan: (OZEL(a.address) ? 0 : 2) + (SANAL.test(ad) ? 1 : 0), ad });
  }));
  return [...new Map(l.sort((a, b) => a.puan - b.puan || a.ad.localeCompare(b.ad)).map((x) => [x.ip, x])).values()].map((x) => x.ip);
}

/* ---------- Parça: nonce (12) | şifreli [başlık boyu (2, büyük uçlu) | başlık JSON | veri] | etiket (16) ---------- */
function parcaKur(anahtar, baslik, veri, nonce = crypto.randomBytes(12)) {
  const b = Buffer.from(JSON.stringify(baslik), 'utf8'); if (b.length > SINIR.baslik) throw new Error('Başlık çok uzun.');
  const acik = Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b, Buffer.from(veri)]);
  return Buffer.from(SIFRE.muhurle(anahtar, nonce, acik, EK));
}
// → { baslik, veri } | null (etiket tutmuyor ya da biçim bozuk). Etiket doğrulanmadan hiçbir alan okunmaz
function parcaAc(anahtar, paket) {
  if (!Buffer.isBuffer(paket) || paket.length < 12 + 2 + 2 + 16 || paket.length > 12 + 2 + SINIR.baslik + SINIR.parca + 16) return null;
  const acik = SIFRE.coz(anahtar, paket, EK); if (!acik || acik.length < 4) return null;
  const n = (acik[0] << 8) | acik[1]; if (n < 2 || n > SINIR.baslik || 2 + n > acik.length) return null;
  let baslik; try { baslik = JSON.parse(Buffer.from(acik.subarray(2, 2 + n)).toString('utf8')); } catch { return null; }
  if (!baslik || typeof baslik !== 'object' || Array.isArray(baslik)) return null;
  return { baslik, veri: Buffer.from(acik.subarray(2 + n)) };
}
// Başlığın yalnız beklenen alanları, türü ve sınırıyla
function baslikTemiz(h) {
  const tam = (v, alt, ust) => Number.isInteger(v) && v >= alt && v <= ust;
  if (typeof h.k !== 'string' || !/^[0-9a-f]{16}$/.test(h.k) || !tam(h.n, 1, SINIR.parcaSayisi) || !tam(h.i, 0, h.n - 1) || !tam(h.b, 1, SINIR.dosya) || !Object.hasOwn(TURLER, h.tur)) return null;
  return { k: h.k, i: h.i, n: h.n, b: h.b, tur: h.tur, ad: adTemiz(h.ad, h.tur) };
}
// Dosya adı: yol ayırıcı, denetim karakteri ve Windows'un yasak karakterleri atılır; uzantı türden gelir
function adTemiz(ad, tur) {
  const govde = String(typeof ad === 'string' ? ad : '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/^[\s.]+|[\s.]+$/g, '').replace(/\s+/g, ' ').slice(0, SINIR.ad - 6);
  return `${govde || 'belge'}.${TURLER[tur]}`;
}
// Tür, içeriğin ilk baytlarıyla doğrulanır: uzantı ya da telefonun beyanı yetmez
function turDogru(tur, b) {
  if (!b || b.length < 12) return false;
  if (tur === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (tur === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (tur === 'image/webp') return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
  if (tur === 'application/pdf') return b.subarray(0, 5).toString('latin1') === '%PDF-';
  return false;
}

function olustur({ kok, bildir = () => {}, bagla = '0.0.0.0', simdi = () => Date.now() } = {}) {
  let sunucu = null; let yol = ''; let anahtar = null; let port = 0; let aciliyor = null; let alinan = 0; let gecersiz = 0; let pencere = []; // pencere: son bir dakikadaki parça zamanları
  const aktarimlar = new Map(); // kimlik → { n, b, tur, ad, parcalar, sonraki, bayt, zaman }
  const bitenler = new Set(); // tamamlanan ya da düşen aktarım kimlikleri: aynı kimlik yeniden kabul edilmez
  let kutu = []; // { id, ad, tur, boy, an, veri }
  const onbellek = new Map();
  const dosya = (ad) => { if (!onbellek.has(ad)) onbellek.set(ad, fs.readFileSync(path.join(kok, ad))); return onbellek.get(ad); };
  const basliklar = (tur) => ({ 'Content-Type': tur, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP });
  const yanit = (res, kod, tur = 'text/plain; charset=utf-8', govde = '') => { if (res.headersSent) return; res.writeHead(kod, basliklar(tur)); res.end(govde); };
  const json = (res, kod, o) => yanit(res, kod, 'application/json; charset=utf-8', JSON.stringify(o));
  const kutuBayt = () => kutu.reduce((t, x) => t + x.boy, 0);
  const ozet = (x) => ({ id: x.id, ad: x.ad, tur: x.tur, boy: x.boy, an: x.an });
  const bilgi = () => {
    if (!sunucu) return { acik: false, adresler: [], port: 0, bekleyen: kutu.length, alinan };
    const ipler = bagla === '127.0.0.1' ? ['127.0.0.1'] : adresler();
    return { acik: true, port, bekleyen: kutu.length, alinan, adresler: ipler.map((ip) => `http://${ip}:${port}/${yol}/#${b64url(anahtar)}`) };
  };
  const haber = (ek = {}) => { try { bildir({ acik: !!sunucu, bekleyen: kutu.length, alinan, ...ek }); } catch { /* pencere kapanmış olabilir */ } };
  const bitir = (k) => { aktarimlar.delete(k); bitenler.add(k); if (bitenler.size > SINIR.biten) bitenler.delete(bitenler.values().next().value); };
  const eskileriAt = () => { const t = simdi(); for (const [k, a] of aktarimlar) if (t - a.zaman > SINIR.bekleMs) bitir(k); };

  // Açılmış ve başlığı temizlenmiş parça → { kod, govde }. Sıra dışı, tekrar eden ya da sınırı aşan parça aktarımı düşürür
  function parcaIsle(h, veri) {
    eskileriAt();
    if (bitenler.has(h.k)) return { kod: 409, govde: { hata: 'bitmis' } };
    let a = aktarimlar.get(h.k);
    if (!a) {
      if (h.i !== 0) return { kod: 409, govde: { hata: 'sira' } };
      if (aktarimlar.size >= SINIR.aktarim) return { kod: 429, govde: { hata: 'mesgul' } };
      const aktif = [...aktarimlar.values()].reduce((t, x) => t + x.b, 0);
      if (kutu.length + aktarimlar.size >= SINIR.kutu || kutuBayt() + aktif + h.b > SINIR.kutuBayt) return { kod: 507, govde: { hata: 'dolu' } };
      a = { n: h.n, b: h.b, tur: h.tur, ad: h.ad, parcalar: [], sonraki: 0, bayt: 0, zaman: simdi() }; aktarimlar.set(h.k, a);
    }
    const son = h.i === a.n - 1;
    if (h.n !== a.n || h.b !== a.b || h.tur !== a.tur || h.i !== a.sonraki || !veri.length || veri.length > SINIR.parca || a.bayt + veri.length > a.b || (!son && veri.length !== SINIR.parca)) { bitir(h.k); return { kod: 409, govde: { hata: 'sira' } }; }
    a.parcalar.push(veri); a.bayt += veri.length; a.sonraki++; a.zaman = simdi();
    if (!son) return { kod: 200, govde: { tamam: true, bitti: false } };
    bitir(h.k);
    if (a.bayt !== a.b) return { kod: 400, govde: { hata: 'boy' } };
    const tum = Buffer.concat(a.parcalar, a.bayt);
    if (!turDogru(a.tur, tum)) return { kod: 415, govde: { hata: 'tur' } };
    kutu.push({ id: h.k, ad: a.ad, tur: a.tur, boy: a.bayt, an: simdi(), veri: tum }); alinan++;
    haber({ son: { ad: a.ad, boy: a.bayt } });
    return { kod: 200, govde: { tamam: true, bitti: true } };
  }
  function yukle(req, res) {
    const t = simdi(); pencere = pencere.filter((x) => t - x < 60000); if (pencere.length >= SINIR.dakikada) return json(res, 429, { hata: 'hiz' }); pencere.push(t);
    const ust = 12 + 2 + SINIR.baslik + SINIR.parca + 16; const beyan = Number(req.headers['content-length']);
    if (!Number.isInteger(beyan) || beyan < 32 || beyan > ust) { req.resume(); return json(res, 413, { hata: 'boy' }); }
    const l = []; let boy = 0; let bitti = false;
    req.on('data', (c) => { if (bitti) return; boy += c.length; if (boy > ust) { bitti = true; json(res, 413, { hata: 'boy' }); req.destroy(); return; } l.push(c); });
    req.on('error', () => { bitti = true; });
    req.on('end', () => {
      if (bitti) return; bitti = true;
      try {
        if (!anahtar) return json(res, 503, { hata: 'kapali' });
        const p = parcaAc(anahtar, Buffer.concat(l, boy)); const h = p && baslikTemiz(p.baslik);
        if (!h) { // etiket tutmuyor ya da başlık bozuk: anahtarı bilmeyen biri. Sayı aşılırsa sunucu kendini kapatır
          gecersiz++; json(res, 403, { hata: 'anahtar' });
          if (gecersiz >= SINIR.gecersiz) { kapat(); haber({ neden: 'Çok sayıda geçersiz istek geldi; telefondan belge alma kapatıldı. Güvendiğin bir ağda yeniden aç.' }); }
          return undefined;
        }
        const r = parcaIsle(h, p.veri); return json(res, r.kod, r.govde);
      } catch (err) {
        console.error('[Belge köprüsü]', err && err.message); return json(res, 500, { hata: 'sunucu' });
      }
    });
    return undefined;
  }
  function istek(req, res) {
    try {
      const adres = String(req.url || '').split('?')[0];
      if (req.method === 'GET' && adres === '/favicon.ico') { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
      const parca = adres.split('/'); // "", yol, dosya
      const gelen = Buffer.from(String(parca[1] || '')); const beklenen = Buffer.from(yol);
      if (!yol || parca.length !== 3 || gelen.length !== beklenen.length || !crypto.timingSafeEqual(gelen, beklenen)) { req.resume(); return yanit(res, 404); }
      if (req.method === 'POST') { if (parca[2] === 'b') return yukle(req, res); req.resume(); return yanit(res, 404); }
      if (req.method !== 'GET') { req.resume(); return yanit(res, 405); }
      switch (parca[2]) {
        case '': return yanit(res, 200, 'text/html; charset=utf-8', SAYFA);
        case 's.css': return yanit(res, 200, 'text/css; charset=utf-8', STIL);
        case 'i.js': return yanit(res, 200, 'text/javascript; charset=utf-8', dosya('main/belge_kopru_istemci.js'));
        case 'k.js': return yanit(res, 200, 'text/javascript; charset=utf-8', dosya('main/ikinci_ekran_sifre.js'));
        default: return yanit(res, 404);
      }
    } catch (err) {
      console.error('[Belge köprüsü]', err && err.message);
      try { yanit(res, 500); } catch { /* yanıt başlamış */ }
      return undefined;
    }
  }

  function ac() {
    if (sunucu) return Promise.resolve(bilgi());
    if (aciliyor) return aciliyor;
    aciliyor = new Promise((resolve, reject) => {
      const s = http.createServer(istek);
      // İsteğini bitirmeyen (yavaş başlık / gövde) bağlantı kapatılır
      s.maxConnections = SINIR.baglanti; s.headersTimeout = 8000; s.requestTimeout = 20000; s.keepAliveTimeout = 5000; s.maxHeadersCount = 60;
      s.once('error', (err) => { aciliyor = null; reject(new Error(`Telefondan belge alma başlatılamadı: ${err && err.code ? err.code : err}`)); });
      s.listen(0, bagla, () => {
        sunucu = s; port = s.address().port; yol = b64url(crypto.randomBytes(16)); anahtar = crypto.randomBytes(32); gecersiz = 0; pencere = [];
        s.on('error', (err) => console.error('[Belge köprüsü]', err && err.message));
        aciliyor = null; haber();
        resolve(bilgi());
      });
    });
    return aciliyor;
  }
  function kapat() {
    const s = sunucu;
    sunucu = null; yol = ''; port = 0; pencere = [];
    if (anahtar) { anahtar.fill(0); anahtar = null; }
    for (const a of aktarimlar.values()) a.parcalar.forEach((p) => p.fill(0));
    aktarimlar.clear(); bitenler.clear(); // gelen kutusu durur: bekleyen belge sunucu kapalıyken de işlenebilir
    if (s) { try { s.close(); if (typeof s.closeAllConnections === 'function') s.closeAllConnections(); } catch (err) { console.error('[Belge köprüsü]', err && err.message); } }
    haber();
    return bilgi();
  }
  // Uygulama kapanırken: sunucu durur, gelen kutusu da bellekten silinir
  function temizle() { kutu.forEach((x) => x.veri.fill(0)); kutu = []; alinan = 0; return kapat(); }
  const liste = () => kutu.map(ozet);
  // Belgenin baytları arayüze kopya olarak gider; kutudan yalnız sil() ile çıkar
  function al(id) { const x = kutu.find((y) => y.id === id); if (!x) throw new Error('Belge gelen kutusunda yok (silinmiş ya da köprü kapatılmış).'); return { ...ozet(x), veri: new Uint8Array(x.veri) }; }
  function sil(id) { const i = kutu.findIndex((y) => y.id === id); if (i >= 0) { kutu[i].veri.fill(0); kutu.splice(i, 1); haber(); } return { ...bilgi(), liste: liste() }; }

  return { ac, kapat, temizle, durum: bilgi, liste, al, sil };
}

module.exports = { olustur, parcaKur, parcaAc, baslikTemiz, adTemiz, turDogru, adresler, SINIR, TURLER, CSP, EK };
