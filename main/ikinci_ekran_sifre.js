'use strict';
/* ============================================================
 * İkinci ekran şifrelemesi: ChaCha20-Poly1305 (RFC 8439), saf JavaScript (29.12.2026). DOM, ağ, depo YOK.
 * İki yerde aynı dosya çalışır: ana süreç iletiyi mühürler (main/ikinci_ekran.js), telefondaki sayfa açar (ana süreç bu dosyayı sunar).
 * Neden elle yazıldı: (1) Electron'un Node'u (BoringSSL) "chacha20-poly1305" adını tanımaz; (2) telefondaki sayfa yerel ağda http ile
 * açıldığı için tarayıcının kendi şifreleme arayüzü (crypto.subtle) kullanılamaz. Doğruluğu testlerde Node'un OpenSSL'iyle iki yönde ve
 * RFC 8439 örneğiyle karşılaştırılır (test/ikinci_ekran.test.js).
 *  muhurle(anahtar32bayt, nonce12bayt, acikBayt, ekBayt) → nonce | şifreli metin | etiket (16)
 *  coz(anahtar32bayt, paket, ekBayt) → açık bayt ya da null (etiket tutmuyorsa metin çözülmez)
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EKRAN2_SIFRE = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  const don = (v, n) => (v << n) | (v >>> (32 - n));

  // 64 baytlık anahtar akışı bloğu. anahtar32: 8 sözcük, nonce32: 3 sözcük (küçük uçlu)
  function chacha20Blok(anahtar32, sayac, nonce32) {
    const s = new Uint32Array(16);
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    for (let i = 0; i < 8; i++) s[4 + i] = anahtar32[i];
    s[12] = sayac; s[13] = nonce32[0]; s[14] = nonce32[1]; s[15] = nonce32[2];
    const x = new Uint32Array(s);
    const ceyrek = (a, b, c, d) => {
      x[a] += x[b]; x[d] = don(x[d] ^ x[a], 16);
      x[c] += x[d]; x[b] = don(x[b] ^ x[c], 12);
      x[a] += x[b]; x[d] = don(x[d] ^ x[a], 8);
      x[c] += x[d]; x[b] = don(x[b] ^ x[c], 7);
    };
    for (let i = 0; i < 10; i++) {
      ceyrek(0, 4, 8, 12); ceyrek(1, 5, 9, 13); ceyrek(2, 6, 10, 14); ceyrek(3, 7, 11, 15);
      ceyrek(0, 5, 10, 15); ceyrek(1, 6, 11, 12); ceyrek(2, 7, 8, 13); ceyrek(3, 4, 9, 14);
    }
    const out = new Uint8Array(64);
    for (let i = 0; i < 16; i++) { const v = (x[i] + s[i]) >>> 0; out[4 * i] = v & 255; out[4 * i + 1] = (v >>> 8) & 255; out[4 * i + 2] = (v >>> 16) & 255; out[4 * i + 3] = v >>> 24; }
    return out;
  }

  // BigInt sabitleri bilerek "0n" biçiminde yazılmaz: eski tarayıcı dosyayı hiç okuyamaz, kullanıcı anlamlı bir uyarı da göremezdi
  function poly1305(anahtar, veri) {
    const B = BigInt;
    const sayi = (b, bas, n) => { let v = B(0); for (let i = n - 1; i >= 0; i--) v = (v << B(8)) | B(b[bas + i]); return v; };
    const r = sayi(anahtar, 0, 16) & B('0x0ffffffc0ffffffc0ffffffc0fffffff');
    const s = sayi(anahtar, 16, 16);
    const P = (B(1) << B(130)) - B(5);
    let toplam = B(0);
    for (let i = 0; i < veri.length; i += 16) {
      const n = Math.min(16, veri.length - i);
      toplam = ((toplam + sayi(veri, i, n) + (B(1) << B(8 * n))) * r) % P;
    }
    let etiket = (toplam + s) & ((B(1) << B(128)) - B(1));
    const out = new Uint8Array(16);
    for (let i = 0; i < 16; i++) { out[i] = Number(etiket & B(255)); etiket >>= B(8); }
    return out;
  }

  const sozcukler = (b, adet, bas = 0) => { const w = new Uint32Array(adet); for (let i = 0; i < adet; i++) w[i] = le32(b, bas + 4 * i); return w; };
  // Etiket: ek | dolgu | şifreli | dolgu | uzunluklar (64 bit küçük uçlu); tek kullanımlık anahtar ChaCha20'nin 0. bloğundan
  function etiketle(anahtar32, nonce32, sifreli, ek) {
    const dolgu = (n) => (16 - (n % 16)) % 16;
    const mac = new Uint8Array(ek.length + dolgu(ek.length) + sifreli.length + dolgu(sifreli.length) + 16);
    mac.set(ek, 0);
    mac.set(sifreli, ek.length + dolgu(ek.length));
    const son = mac.length - 16;
    for (let i = 0, v = ek.length; i < 4; i++) { mac[son + i] = v & 255; v = Math.floor(v / 256); }      // 4 GB üstü ileti yok
    for (let i = 0, v = sifreli.length; i < 4; i++) { mac[son + 8 + i] = v & 255; v = Math.floor(v / 256); }
    return poly1305(chacha20Blok(anahtar32, 0, nonce32).subarray(0, 32), mac);
  }
  function akisla(anahtar32, nonce32, girdi) {
    const out = new Uint8Array(girdi.length);
    for (let i = 0; i < girdi.length; i += 64) {
      const akis = chacha20Blok(anahtar32, 1 + i / 64, nonce32);
      for (let j = 0; j < 64 && i + j < girdi.length; j++) out[i + j] = girdi[i + j] ^ akis[j];
    }
    return out;
  }

  function muhurle(anahtar, nonce, acik, ek) {
    if (!anahtar || anahtar.length !== 32 || !nonce || nonce.length !== 12) throw new Error('Anahtar 32, nonce 12 bayt olmalı.');
    const anahtar32 = sozcukler(anahtar, 8); const nonce32 = sozcukler(nonce, 3);
    const sifreli = akisla(anahtar32, nonce32, acik);
    const paket = new Uint8Array(12 + sifreli.length + 16);
    paket.set(nonce, 0); paket.set(sifreli, 12); paket.set(etiketle(anahtar32, nonce32, sifreli, ek), 12 + sifreli.length);
    return paket;
  }
  function coz(anahtar, paket, ek) {
    if (!anahtar || anahtar.length !== 32 || !paket || paket.length < 28) return null;
    const anahtar32 = sozcukler(anahtar, 8); const nonce32 = sozcukler(paket, 3);
    const sifreli = paket.subarray(12, paket.length - 16);
    const etiket = paket.subarray(paket.length - 16);
    const beklenen = etiketle(anahtar32, nonce32, sifreli, ek);
    let fark = 0; for (let i = 0; i < 16; i++) fark |= beklenen[i] ^ etiket[i];
    return fark ? null : akisla(anahtar32, nonce32, sifreli);
  }

  // base64 ve base64url → bayt
  function b64(metin) {
    const t = String(metin || '').replace(/-/g, '+').replace(/_/g, '/');
    const ikili = atob(t + '==='.slice((t.length + 3) % 4));
    const out = new Uint8Array(ikili.length);
    for (let i = 0; i < ikili.length; i++) out[i] = ikili.charCodeAt(i);
    return out;
  }

  const EK = new Uint8Array([99, 111, 112, 105, 108, 111, 116, 45, 101, 107, 114, 97, 110, 50, 45, 118, 49]); // "copilot-ekran2-v1": iletiye bağlı sabit ek veri
  return { muhurle, coz, chacha20Blok, poly1305, b64, EK };
}));
