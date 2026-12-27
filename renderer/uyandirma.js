'use strict';
/* ============================================================
 * "Hey Copilot" sesli uyandırma — arayüz tarafı (yalnız masaüstü; PWA'da hiçbir şey yapmaz)
 *  • Dinle kapalıyken: mikrofon, 16 kHz mono Float32 çerçeveler hâlinde yalnız ana sürece gider (main/uyandirma.js). Ağ, kayıt ve ücret yok.
 *  • Dinle başlarken mikrofon aynı anda bırakılır; Dinle durunca ve Ekran Rehberi işini bitirince nöbet kendiliğinden döner.
 *  • Dinle açıkken: yalnız aday kanalının metninde "hey copilot" aranır (tek yerel düzenli ifade).
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UYANDIRMA = api;
}(typeof self !== 'undefined' ? self : this, () => {
  // Yazıya dökümde görülen yazımlar: hey copilot, hey co-pilot, hey kopilot, hey kopaylıt, ey kopaylot...
  const KOPILOT = '[ck]o[\\s-]?p(?:a?[iıİ]|ay[iıİ]?)[\\s-]?l[aeıiİou]t(?![\\p{L}\\p{N}])';
  const SOZ = `(?:hey|hay|hei|ey)[\\s,.!-]{0,4}${KOPILOT}`;
  const ICINDE = new RegExp(`(?<![\\p{L}\\p{N}])${SOZ}`, 'iu');
  const BASTA = new RegExp(`^[\\s"“”'‘’,.!-]*${SOZ}[\\s"“”'‘’,.!?:;-]*`, 'iu');
  const AD = new RegExp(`(?<![\\p{L}\\p{N}])${KOPILOT}`, 'iu');
  // Ses tanıma "Hey" ile "Copilot"u iki ayrı kesin pakette verebilir: sondaki yalnız "hey" kısa süre tutulur
  const HEY_SONDA = /(?<![\p{L}\p{N}])(?:hey|hay|hei|ey)[\s,.!…-]*$/iu;
  const AD_BASTA = new RegExp(`^[\\s"“”'‘’,.!-]*${KOPILOT}`, 'iu');
  const PAKET_MS = 2500;
  // → (metin, kesin, şimdi) => akışa ve aramaya girecek metin. Tutulan "hey" bir sonraki paketin başına eklenir: ardından Copilot gelmezse söz kaybolmaz
  const tampon = () => {
    let hey = null;
    return (metin, kesin, simdi = Date.now()) => {
      let m = String(metin || '');
      if (hey && simdi - hey.an > PAKET_MS) hey = null;
      if (hey && m.trim()) { m = `${hey.metin}${AD_BASTA.test(m) ? ' ' : ', '}${m.trim()}`; if (kesin) hey = null; }
      if (!kesin) return m;
      const s = HEY_SONDA.exec(m); if (!s) return m;
      hey = { metin: s[0].replace(/[^\p{L}]+/gu, ''), an: simdi };
      return m.slice(0, s.index).trim();
    };
  };
  return {
    tampon,
    soylendi: (s) => ICINDE.test(String(s || '')),
    adGecti: (s) => AD.test(String(s || '')),
    // "KDV nedir? Hey Copilot, hızı yavaşa al" → { once: 'KDV nedir?', sonra: 'hızı yavaşa al' } | null (söz yok)
    ayir: (s) => { const m = ICINDE.exec(String(s || '')); return m && { once: m.input.slice(0, m.index).trim(), sonra: m.input.slice(m.index + m[0].length).replace(/^[\s"“”'‘’,.!?:;-]+/, '').trim() }; },
    at: (s) => String(s || '').replace(BASTA, '') // "Hey Copilot, Excel'i aç" → "Excel'i aç"
  };
}));

(() => {
  if (typeof window === 'undefined' || !window.electronAPI) return;
  const SORU = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false };
  const KARE = PCM_SAMPLE_RATE / 10; // 100 ms
  const DONUS_MS = 1200;             // Dinle durunca: otomatik yeniden bağlanma (700 ms) önce gelsin
  const SESSIZ_MS = 8000;            // bu kadar süre çerçeve gelmezse ses hattı yeniden kurulur (uyku, aygıt değişimi)
  const kutu = $('uyandirmaChk');
  const secim = $('uyandirmaHas');
  const etiket = $('uyandirmaDurum');
  let istek = 0;       // her değişimde artar: geç gelen motor yanıtı ya da mikrofon izni eski kalır
  let ses = null;
  let mesgul = false;  // Ekran Rehberi komut dinliyor ya da iş yapıyor
  let zaman = null;
  let adayTetik = false;
  const paket = UYANDIRMA.tampon(); // aday kanalında ayrı paketlerde gelen "Hey" + "Copilot"

  const acik = () => store.get('uyandirma', false) === true;
  // '' → nöbet tutulabilir; değilse Ayarlar'da gösterilecek neden
  const engel = () => (!acik() ? 'Kapalı.' : isListening || isStarting ? 'Dinle açık: nöbet durdu, Dinle durunca kendiliğinden döner.' : mesgul ? 'Ekran Rehberi çalışıyor; bitince nöbet döner.' : '');
  const yaz = (metin, hata = false) => { etiket.textContent = metin; etiket.style.color = hata ? '#f87171' : ''; };
  const sonra = (ms) => { clearTimeout(zaman); zaman = setTimeout(nobet, ms); };

  // Mikrofon ve ses grafiği eşzamanlı bırakılır; bekleyen istekler geçersizleşir
  function birak() {
    istek++;
    clearTimeout(zaman);
    if (!ses) return;
    const s = ses;
    ses = null;
    clearInterval(s.bekci);
    s.akis.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    try { s.dugum.port.onmessage = null; s.dugum.disconnect(); s.kaynak.disconnect(); } catch { /* yarım kurulmuş olabilir */ }
    s.ctx?.close().catch(() => {});
  }

  async function nobet() {
    birak();
    const neden = engel();
    if (neden) return yaz(neden);
    const no = istek;
    yaz('Uyandırma hazırlanıyor...');
    try {
      const r = await bridge.invoke('uyandirma-basla', secim.value);
      if (no !== istek) return;
      if (r?.durum !== 'nobet') { yaz(r?.mesaj || 'Uyandırma başlatılamadı.', true); if (r?.yeniden) sonra(5000); return; } // motor hazırlanırken çöktüyse yeniden denenir (sınırı ana süreç koyar)
      const akis = await navigator.mediaDevices.getUserMedia(SORU);
      if (no !== istek) return akis.getTracks().forEach((t) => t.stop());
      await dinle(akis);
      if (no === istek) yaz('Nöbette. "Hey Copilot" de, çubuk açılınca Türkçe komutunu söyle.');
    } catch (err) {
      if (no !== istek) return;
      birak();
      bridge.send('uyandirma-dur');
      yaz(['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(err?.name) ? 'Mikrofon açılamadı. İzni ve aygıtı kontrol et.' : 'Uyandırma başlatılamadı.', true);
    }
  }

  function kapat() {
    birak();
    bridge.send('uyandirma-dur');
    yaz(engel());
  }

  // Canlı hattaki worklet yeniden kullanılır (cihaz hızı → 16 kHz); tek farkı 100 ms'lik çerçeve ve Deepgram yerine ana süreç
  async function dinle(akis) {
    const bu = ses = { akis, ctx: new AudioContext(), dugum: null, kaynak: null, son: Date.now(), bekci: null };
    akis.getTracks().forEach((t) => { t.onended = () => { birak(); sonra(2000); }; });
    if (!pcmWorkletUrl) pcmWorkletUrl = URL.createObjectURL(new Blob([PCM_WORKLET_SRC], { type: 'application/javascript' }));
    await bu.ctx.audioWorklet.addModule(pcmWorkletUrl);
    if (ses !== bu) return;
    bu.kaynak = bu.ctx.createMediaStreamSource(akis);
    bu.dugum = new AudioWorkletNode(bu.ctx, 'pcm-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { inputs: 1, frame: KARE, outRate: PCM_SAMPLE_RATE } });
    bu.dugum.port.onmessage = ({ data }) => {
      if (ses !== bu || !data?.buf) return;
      bu.son = Date.now();
      bridge.send('uyandirma-ses', Float32Array.from(new Int16Array(data.buf), (v) => v / 32768));
    };
    bu.kaynak.connect(bu.dugum);
    bu.dugum.connect(bu.ctx.destination); // düğüm çıkışa ses yazmaz; bağlantı yalnız işlenmesini sağlar
    bu.bekci = setInterval(() => { if (Date.now() - bu.son > SESSIZ_MS) nobet(); }, 4000);
    await resumeWithTimeout(bu.ctx);
  }

  // app.js: Dinle başlıyor → mikrofon hemen bırakılır, motor süreci de kapanır
  window.uyandirmaSus = () => { adayTetik = false; if (acik()) kapat(); };
  // app.js: Dinle durdu
  window.uyandirmaDon = () => { if (acik()) sonra(DONUS_MS); };
  // app.js: aday kanalının ara ve kesin metni. Aynı sözün ardışık ara metinleri bir kez tetikler
  window.uyandirmaAday = (metin, kesin) => {
    if (!acik()) return;
    if (UYANDIRMA.soylendi(paket(metin, kesin)) && !adayTetik && !gorusmeciDedi()) {
      adayTetik = true;
      bridge.send('uyandirma-tetik');
    }
    if (kesin) adayTetik = false;
  };
  // Görüşmecinin sesi hoparlörden mikrofona sızdıysa tetiklenmez (sesli komutlar da buna bakar: renderer/sesli_komut.js).
  // Aranan, uyandırma sözünün KENDİSİDİR: görüşmecinin yalnız "Copilot" demesi ("ekipte Copilot kullanıyoruz") kullanıcının sözünü kilitlemez
  const gorusmeciDedi = window.uyandirmaSizdi = () => [latestInterimText, pendingTranscript, recentFinals.interviewer.filter((x) => Date.now() - x.ts < 6000).flatMap((x) => x.tokens).join(' ')].some(UYANDIRMA.soylendi);

  bridge.on('uyandirma-olay', (o) => {
    if (!o) return;
    if (typeof o.mesgul === 'boolean') mesgul = o.mesgul;
    if (!acik() || isListening || isStarting) return;
    if (o.hata) { birak(); yaz(o.hata, true); if (o.yeniden) sonra(5000); } else if (mesgul) { birak(); yaz(engel()); } else if (!ses) sonra(400);
  });

  kutu.checked = acik();
  secim.value = ['dusuk', 'orta', 'yuksek'].includes(store.get('uyandirmaHassasiyet')) ? store.get('uyandirmaHassasiyet') : 'orta';
  kutu.addEventListener('change', () => {
    store.set('uyandirma', kutu.checked);
    if (kutu.checked) nobet(); else kapat();
  });
  secim.addEventListener('change', () => { store.set('uyandirmaHassasiyet', secim.value); if (ses) nobet(); });
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (!ses && !engel()) sonra(1500); });
  window.addEventListener('beforeunload', birak);

  // Açılışı bekletmez: önce arayüz, sonra durum ve nöbet
  setTimeout(async () => {
    const r = await bridge.invoke('uyandirma-durum').catch(() => null);
    mesgul = !!r?.mesgul;
    if (acik()) nobet(); else yaz(r?.mesaj || 'Kapalı. Model hazır.');
  }, 1500);
})();
