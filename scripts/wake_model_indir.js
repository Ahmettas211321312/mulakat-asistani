#!/usr/bin/env node
/* ============================================================
 * npm run wake:indir → "Hey Copilot" modelini assets/wake/sherpa-kws/ klasörüne kurar (bir kez, ~17 MB indirir)
 * - Kaynak: k2-fsa/sherpa-onnx GitHub sürümü (Apache-2.0). Çıkan her dosyanın SHA-256 özeti aşağıdaki değerlerle karşılaştırılır
 * - keywords.txt, tokens.txt'e karşı doğrulanarak yazılır; sonunda motor ayrı bir süreçte gerçekten açılır
 * - Harici paket ve araç yok: .tar.bz2 burada açılır
 * - İnternet kısıtlıysa arşivi elle indirip yolunu ver: npm run wake:indir -- C:\yol\model.tar.bz2
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const U = require('../main/uyandirma.js');

const AD = 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01';
const URL_ = `https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/${AD}.tar.bz2`;
const OZET = {
  [U.DOSYA.encoder]: '1e721676515bcd42a186979733981213c66c80db680e1cc582dfedf3be76e678',
  [U.DOSYA.decoder]: 'e40ff43297abe815e8898494c17e71bba2152d9d40fa3eb803f75d0f7533329a',
  [U.DOSYA.joiner]: 'eae9da0c7e1e6c6a3f4cc42d167899c388f6c6701b94cb96320e4f55df79624c',
  [U.DOSYA.tokens]: 'fd2ded4050a55d2b1578870ba8697d02371980217806b7558bd0a5cc60f3ba53'
};
const ozet = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ---------- bzip2 ---------- */
const EN_COK_ACIK = 100 * 1024 * 1024; // açılan arşiv sınırı (gerçek model arşivi açılınca ~19 MB)
function bz2Ac(girdi) {
  let konum = 0; let tut = 0; let bit = 0;
  const al = (n) => { // n ≤ 24
    while (bit < n) { if (konum >= girdi.length) throw new Error('Arşiv eksik inmiş.'); tut = ((tut << 8) | girdi[konum++]) >>> 0; bit += 8; }
    bit -= n; const v = (tut >>> bit) & ((1 << n) - 1); tut &= (1 << bit) - 1; return v;
  };
  if (al(8) !== 0x42 || al(8) !== 0x5a || al(8) !== 0x68) throw new Error('Dosya .tar.bz2 değil.');
  const sinir = (al(8) - 0x30) * 100000; if (!(sinir >= 100000 && sinir <= 900000)) throw new Error('Dosya .tar.bz2 değil.');
  const cikti = []; let acik = 0; const tt = new Uint32Array(sinir);
  for (;;) {
    const im = [al(24), al(24)]; al(16); al(16); // blok imi ve denetim toplamı (bütünlük SHA-256 ile denetlenir)
    if (im[0] === 0x177245 && im[1] === 0x385090) break;
    if (im[0] !== 0x314159 || im[1] !== 0x265359) throw new Error('Arşiv bozuk.');
    if (al(1)) throw new Error('Desteklenmeyen arşiv.');
    const bas = al(24);
    const harita = al(16); const simge = [];
    for (let i = 0; i < 16; i++) if (harita & (0x8000 >> i)) { const b = al(16); for (let j = 0; j < 16; j++) if (b & (0x8000 >> j)) simge.push(i * 16 + j); }
    const agacSay = al(3); const secSay = al(15); const secim = []; const mtf = Array.from({ length: agacSay }, (_, i) => i);
    for (let i = 0; i < secSay; i++) { let j = 0; while (al(1)) j++; const x = mtf.splice(j, 1)[0]; mtf.unshift(x); secim.push(x); }
    const alfabe = simge.length + 2; const agaclar = [];
    for (let t = 0; t < agacSay; t++) {
      let u = al(5); const boy = [];
      for (let i = 0; i < alfabe; i++) { while (al(1)) u += al(1) ? -1 : 1; boy.push(u); }
      // Kanonik Huffman: her uzunluk için ilk kod, son kod ve sıradaki yer
      const sira = []; const son = new Int32Array(22).fill(-1); const fark = new Int32Array(22); let kod = 0;
      for (let n = 1; n <= 20; n++) { fark[n] = sira.length - kod; for (let i = 0; i < alfabe; i++) if (boy[i] === n) { sira.push(i); kod++; } son[n] = kod - 1; kod <<= 1; }
      agaclar.push({ sira, son, fark });
    }
    const liste = simge.slice(); const sayac = new Uint32Array(256); let n = 0; let tekrar = 0; let carpan = 1; let agac = null; let kalan = 0; let sec = 0;
    for (;;) {
      if (!kalan) { agac = agaclar[secim[sec++]]; if (!agac) throw new Error('Arşiv bozuk.'); kalan = 50; } kalan--;
      let uz = 1; let k = al(1); while (k > agac.son[uz]) { if (++uz > 20) throw new Error('Arşiv bozuk.'); k = (k << 1) | al(1); }
      const s = agac.sira[k + agac.fark[uz]];
      // Tekrar sayısı ikili basamaklarla gelir (RUNA/RUNB). Her basamakta blokta kalan yerle karşılaştırılır: 32 bit işaretli taşma (eksi sayı, sonsuz döngü) oluşamaz
      if (s < 2) { tekrar += carpan * (s + 1); carpan *= 2; if (tekrar > sinir - n) throw new Error('Arşiv bozuk.'); continue; }
      if (tekrar) { const b = liste[0]; sayac[b] += tekrar; while (tekrar--) tt[n++] = b; tekrar = 0; carpan = 1; }
      if (s === alfabe - 1) break;
      if (n >= sinir) throw new Error('Arşiv bozuk.');
      const b = liste.splice(s - 1, 1)[0]; liste.unshift(b); sayac[b]++; tt[n++] = b;
    }
    if (bas >= n) throw new Error('Arşiv bozuk.');
    let toplam = 0; const yer = new Uint32Array(256); for (let i = 0; i < 256; i++) { yer[i] = toplam; toplam += sayac[i]; }
    for (let i = 0; i < n; i++) tt[yer[tt[i] & 255]++] |= i << 8;
    // Burrows–Wheeler geri dönüşümü ve son tekrar çözümü (4 eş bayttan sonra gelen bayt, ek tekrar sayısıdır)
    let p = tt[bas] >>> 8; let es = 0; let once = -1; let o = Buffer.allocUnsafe(n * 2); let m = 0;
    for (let i = 0; i < n; i++) {
      const x = tt[p]; const b = x & 255; p = x >>> 8;
      if (m + 256 > o.length) o = Buffer.concat([o, Buffer.allocUnsafe(o.length)]);
      if (es === 4) { o.fill(once, m, m + b); m += b; es = 0; once = -1; continue; }
      es = b === once ? es + 1 : 1; once = b; o[m++] = b;
    }
    acik += m; if (acik > EN_COK_ACIK) throw new Error('Arşiv beklenenden büyük.');
    cikti.push(o.subarray(0, m));
  }
  return Buffer.concat(cikti);
}

/* ---------- tar: yalnız istenen dosya adları ---------- */
function tarAl(tar, adlar) {
  const cikan = new Map(); let uzun = '';
  for (let k = 0; k + 512 <= tar.length;) {
    const metin = (a, b) => tar.toString('utf8', k + a, k + b).split('\0')[0];
    const ad = uzun || metin(0, 100); const tur = metin(156, 157); if (!ad) break;
    const yazi = metin(124, 136).trim(); const boy = /^[0-7]*$/.test(yazi) ? parseInt(yazi || '0', 8) : -1; const sonraki = k + 512 + Math.ceil(boy / 512) * 512;
    if (!Number.isSafeInteger(boy) || boy < 0 || k + 512 + boy > tar.length || sonraki <= k) throw new Error('Arşiv bozuk.'); // imleç her kayıtta ileri gider
    const icerik = tar.subarray(k + 512, k + 512 + boy);
    k = sonraki;
    uzun = tur === 'L' ? icerik.toString('utf8').split('\0')[0] : ''; // 100 karakteri aşan ad, dosyadan önceki ayrı kayıtta gelir
    if (uzun) continue;
    const yol = ad.split('/');
    if (yol.length === 2 && adlar.includes(yol[1])) cikan.set(yol[1], icerik);
  }
  return cikan;
}

async function indir(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(600000) });
  if (!r.ok) throw new Error(`İndirilemedi (HTTP ${r.status}).`);
  const boy = Number(r.headers.get('content-length')) || 0; const parca = []; let n = 0; let son = 0;
  for await (const p of r.body) { parca.push(p); n += p.length; const y = boy ? Math.floor(n / boy * 4) * 25 : 0; if (y > son) { son = y; console.log(`  %${y}`); } }
  return Buffer.concat(parca);
}

const kurulu = (klasor) => Object.entries(OZET).every(([ad, h]) => { try { return ozet(fs.readFileSync(path.join(klasor, ad))) === h; } catch { return false; } });

function kur(klasor, arsiv) {
  const cikan = tarAl(bz2Ac(arsiv), Object.keys(OZET));
  for (const [ad, h] of Object.entries(OZET)) if (!cikan.has(ad) || ozet(cikan.get(ad)) !== h) throw new Error(`${ad} beklenen dosya değil. Yeniden dene.`);
  fs.mkdirSync(klasor, { recursive: true });
  for (const [ad, b] of cikan) fs.writeFileSync(path.join(klasor, ad), b);
}

async function main(yerel = process.argv[2]) {
  const kok = path.join(__dirname, '..'); const klasor = path.join(kok, U.KLASOR);
  if (kurulu(klasor)) console.log('✓ Model zaten kurulu.');
  else {
    if (!yerel) console.log(`▶ Model indiriliyor: ${URL_}`);
    const arsiv = yerel ? fs.readFileSync(yerel) : await indir(URL_);
    console.log('▶ Arşiv açılıyor ve doğrulanıyor...');
    kur(klasor, arsiv);
    console.log(`✓ Model kuruldu: ${klasor}`);
  }
  fs.writeFileSync(path.join(klasor, U.DOSYA.keywords), U.sozMetni(fs.readFileSync(path.join(klasor, U.DOSYA.tokens), 'utf8')));
  console.log('✓ keywords.txt yazıldı ("HEY COPILOT", tokens.txt ile uyumlu).');
  const r = spawnSync(process.execPath, [path.join(kok, 'main', 'uyandirma_surec.js'), '--dene'], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0 || !/hazir/.test(r.stdout)) throw new Error('Model hazır ama ses motoru açılamadı. "npm install" çalıştırıp bu komutu yinele.');
  console.log('✓ Ses motoru açıldı. Uygulamada Ayarlar → Sesli Uyandırma ("Hey Copilot") kutusunu işaretle.');
}

if (require.main === module) main().catch((err) => { console.error(`✗ ${err.cause?.code ? `İnternete ulaşılamadı (${err.cause.code}).` : err.message}`); process.exitCode = 1; });

module.exports = { bz2Ac, tarAl, kur, kurulu, main, OZET };
