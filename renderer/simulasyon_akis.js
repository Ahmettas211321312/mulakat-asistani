'use strict';
/* ============================================================
 * Mülakatçı simülasyonu: arayüz ve model çağrısı (prova_akis.js'ten sonra yüklenir). Kurallar simulasyon.js'tedir.
 *  • Varsayılan KAPALI: Ayarlar → "Mülakatçı simülasyonu" açılmadıkça hiçbir istek gitmez. Açıkken her soru ve her değerlendirme bir Gemini
 *    isteğidir (6 soruluk oturum = 7 istek). İstek "arka plan" olarak gider: kota hatası canlı cevabın modelini bekletmez.
 *  • Dinleme açıkken çalışmaz: canlı mülakat her zaman önceliklidir.
 *  • Modele ilan, şirket özeti, CV özeti ve adayın cevabı gider (canlı cevaplarla aynı sağlayıcı). Cevap metni diske yazılmaz; prova geçmişine
 *    yalnız konu, puan ve ölçüm sayıları girer (zayıf nokta haritası bunlarla beslenir).
 * ============================================================ */
(() => {
  const S = (typeof window !== 'undefined' && window.SIMULASYON) || null;
  const P = (typeof window !== 'undefined' && window.PROVA_OLCUM) || null;
  const panel = $('provaPanel'); const baslat = $('simBaslatBtn'); const kutu = $('simKutu'); const soruEl = $('simSoru'); const cevapEl = $('simCevap');
  const gonder = $('simGonderBtn'); const bitir = $('simBitirBtn'); const durumEl = $('simDurum'); const sonucEl = $('simSonuc'); const gecmisEl = $('simGecmis');
  const sayiSel = $('simSoruSayisi'); const sesChk = $('simSesChk'); const ayarChk = $('simChk');
  if (!S || !panel || !baslat || !kutu || !soruEl || !cevapEl || !gonder || !bitir) return;
  const AYAR = 'simulasyon';
  const el = (etiket, sinif, metin) => { const e = document.createElement(etiket); if (sinif) e.className = sinif; if (metin !== undefined) e.textContent = metin; return e; };

  if (ayarChk) {
    ayarChk.checked = store.get(AYAR, false) === true;
    ayarChk.onchange = () => store.set(AYAR, !!ayarChk.checked);
  }

  let oturum = null; let ctrl = null; let mesgul = false; let t0 = 0; let yazIlk = 0; let yazSon = 0;
  const acik = () => !!oturum;
  const dinliyor = () => { try { return typeof isListening !== 'undefined' && !!isListening; } catch { return false; } };

  function mesgulYaz(v, metin) {
    mesgul = v;
    gonder.disabled = v || !oturum || !oturum.bekleyen; cevapEl.disabled = v || !oturum || !oturum.bekleyen;
    if (durumEl && metin !== undefined) durumEl.textContent = metin;
  }
  function seslendir(metin, en) {
    const synth = window.speechSynthesis;
    if (!sesChk || !sesChk.checked || !synth || typeof window.SpeechSynthesisUtterance !== 'function') return;
    try {
      synth.cancel();
      const u = new window.SpeechSynthesisUtterance(metin);
      const ses = (synth.getVoices() || []).find((v) => (en ? /^en/i : /^tr/i).test(v.lang));
      if (ses) u.voice = ses;
      u.lang = (ses && ses.lang) || (en ? 'en-US' : 'tr-TR');
      synth.speak(u);
    } catch (err) { console.warn('[Simülasyon sesi]', err && err.message); }
  }
  function soruYaz() {
    const s = oturum.bekleyen;
    soruEl.textContent = `[${s.konu}] ${s.soru}`;
    cevapEl.value = ''; t0 = Date.now(); yazIlk = yazSon = 0;
    mesgulYaz(false, S.durumSatiri(oturum));
    if (typeof cevapEl.focus === 'function') cevapEl.focus();
    seslendir(s.soru, oturum.en);
  }
  if (typeof cevapEl.addEventListener === 'function') {
    cevapEl.addEventListener('input', () => {
      const t = Date.now();
      if (!String(cevapEl.value || '').trim()) { yazIlk = yazSon = 0; return; }
      if (!yazIlk) yazIlk = t;
      yazSon = t;
    });
    cevapEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey) { e.preventDefault(); gonder.click(); } });
  }

  async function modeleSor(istem) {
    const c = ctrl = new AbortController();
    try {
      return (await geminiGenerateText({
        signal: c.signal, timeoutMs: 30000, background: true, raw: true,
        body: { contents: [{ role: 'user', parts: [{ text: istem }] }], generationConfig: { maxOutputTokens: 700, temperature: 0.7 } }
      })).text;
    } finally { if (ctrl === c) ctrl = null; }
  }
  // Modelin yazdığı konu listede yoksa: adı soruda geçen konu; davranışsal soruysa onun başlığı
  // Hata iletisi: gizli değerler (API anahtarı) silinir; sondaki nokta atılır ki cümle çift noktayla bitmesin
  const hataMetni = (err) => String(veri.redact(err && err.message ? err.message : err, typeof secretValues === 'function' ? secretValues() : [])).replace(/[.\s]+$/, '');
  const konuBul = P ? (soru, konular) => P.konuBul(soru, konular) || (P.davranissalMi(soru) ? P.DAVRANISSAL : '') : null;

  function turYaz(tur, no) {
    const kart = el('div', 'sim-tur');
    const bas = el('div', 'sim-bas');
    bas.appendChild(el('span', `sim-puan ${tur.puan >= S.GECER ? 'ok' : 'bad'}`, `${tur.puan}/100`));
    bas.appendChild(el('span', 'sim-soru', `${no}. [${tur.konu}] ${tur.soru}`));
    kart.appendChild(bas);
    if (tur.guclu) kart.appendChild(el('div', 'sim-not', `✓ ${tur.guclu}`));
    if (tur.eksik) kart.appendChild(el('div', 'sim-not eksik', `✗ ${tur.eksik}`));
    if (P && tur.olcum) {
      const satir = el('div', 'olcum-satir');
      P.etiketler(tur.olcum).forEach(([yazi, tip]) => satir.appendChild(el('span', `olcum-etiket${tip ? ` ${tip}` : ''}`, yazi)));
      kart.appendChild(satir);
      tur.olcum.uyarilar.forEach((u) => kart.appendChild(el('div', 'olcum-oneri', `• ${u}`)));
    }
    return kart;
  }
  function ozetYaz() {
    const o = S.ozet(oturum);
    sonucEl.textContent = '';
    if (!o) return;
    sonucEl.appendChild(el('div', o.ort >= S.GECER ? 'ok' : 'bad', `Simülasyon bitti: ortalama ${o.ort}/100 · ${o.gecti}/${o.soru} soru geçer puan aldı · en yüksek zorluk: ${S.ZORLUK_AD[o.enYuksekZorluk]}`));
    if (o.konular.length > 1) sonucEl.appendChild(el('div', '', `En zayıf konu: ${o.enZayif.konu} (${o.enZayif.puan}) · en iyi: ${o.enIyi.konu} (${o.enIyi.puan})`));
    if (o.dolgu !== null || o.hiz !== null) sonucEl.appendChild(el('div', '', [o.hiz !== null ? `ortalama ${Math.round(o.hiz)} kelime/dk` : '', o.dolgu !== null ? `dolgu %${String(o.dolgu).replace('.', ',')}` : ''].filter(Boolean).join(' · ')));
    o.oneriler.forEach((x) => sonucEl.appendChild(el('div', 'olcum-oneri', `• ${x}`)));
    sonucEl.appendChild(el('div', 'hint', 'Puanlar prova geçmişine ve "Zayıf Noktalar" haritasına eklendi. Kapatmak için "Bitir".'));
  }

  function kapat() {
    if (ctrl) ctrl.abort();
    sus();
    oturum = null; mesgul = false;
    panel.classList.remove('sim-acik', 'sim-bitti');
    soruEl.textContent = ''; cevapEl.value = ''; sonucEl.textContent = ''; if (gecmisEl) gecmisEl.textContent = ''; if (durumEl) durumEl.textContent = '';
    baslat.classList.remove('auto-on');
    if (typeof provaUpdateStats === 'function') provaUpdateStats();
  }

  baslat.onclick = async () => {
    if (acik()) return false;
    if (store.get(AYAR, false) !== true) { showToast('Simülasyon kapalı. Ayarlar → "Mülakatçı simülasyonu"nu aç: her soru ve değerlendirme bir Gemini isteği gönderir.', 'info'); return false; }
    if (!String(store.get('gmKey', '') || '').trim()) { showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err'); return false; }
    if (navigator.onLine === false) { showToast('İnternet yok: simülasyon için bağlantı gerekir.', 'err'); return false; }
    if (dinliyor()) { showToast('Dinleme açıkken simülasyon başlamaz: canlı mülakat önceliklidir.', 'info'); return false; }
    const sirket = typeof activeCompanyKey === 'string' && activeCompanyKey !== 'Genel' ? activeCompanyKey : '';
    let sirketBilgi = '';
    try { sirketBilgi = sirket && typeof getCompanyProfile === 'function' ? String(getCompanyProfile(sirket).companyInfo || '') : ''; } catch { sirketBilgi = ''; }
    let konular = [];
    try { konular = typeof provaPool === 'function' ? [...new Set(provaPool().map((g) => g && g.konu).filter(Boolean))] : []; } catch { konular = []; }
    oturum = S.yeni({ sirket, ilan: store.get('jdText', ''), sirketBilgi, cv: store.get('cvText', ''), en: typeof langSelect !== 'undefined' && langSelect.value === 'en', soruSayisi: sayiSel ? sayiSel.value : 6, konular });
    panel.classList.add('sim-acik'); panel.classList.remove('sim-bitti'); baslat.classList.add('auto-on');
    sonucEl.textContent = ''; if (gecmisEl) gecmisEl.textContent = ''; soruEl.textContent = '';
    mesgulYaz(true, S.durumSatiri(oturum));
    try {
      const yanit = S.cozumle(await modeleSor(S.istem(oturum)), { ilk: true });
      if (!oturum) return false; // bu arada kapatıldı
      oturum = S.ilerlet(oturum, { yanit, konuBul });
      soruYaz();
      return true;
    } catch (err) {
      if (oturum) { kapat(); showToast(`Simülasyon başlatılamadı: ${hataMetni(err)}.`, 'err'); }
      return false;
    }
  };

  gonder.onclick = async () => {
    if (!oturum || !oturum.bekleyen || mesgul) return false;
    const metin = String(cevapEl.value || '').trim();
    if (metin.split(/\s+/).filter(Boolean).length < 3) { showToast('Cevabını yaz ya da söyle (en az birkaç kelime).', 'info'); return false; }
    if (dinliyor()) { showToast('Dinleme açık: simülasyon canlı mülakat bitene kadar bekler.', 'info'); return false; }
    const simdi = Date.now(); const soru = oturum.bekleyen;
    const olcum = P ? P.olc({ metin, soru: soru.soru, sureMs: t0 ? simdi - t0 : 0, yazmaMs: yazIlk ? yazSon - yazIlk : 0 }) : null;
    const son = S.sonMu(oturum); const bu = oturum;
    mesgulYaz(true, 'Mülakatçı cevabını değerlendiriyor…');
    try {
      const yanit = S.cozumle(await modeleSor(S.istem(bu, metin)), { son });
      if (oturum !== bu) return false; // bu arada kapatıldı
      oturum = S.ilerlet(bu, { cevap: metin, yanit, olcum, ts: simdi, konuBul });
      const tur = oturum.turlar[oturum.turlar.length - 1];
      if (gecmisEl) gecmisEl.insertBefore(turYaz(tur, oturum.turlar.length), gecmisEl.firstChild);
      // Prova geçmişi: yalnız konu, puan ve ölçüm sayıları (cevap metni yazılmaz)
      try {
        const h = typeof provaHistory === 'function' ? provaHistory() : [];
        h.push(S.kayit(tur, P && olcum ? P.kayit(olcum, tur.konu) : {}));
        store.set('provaHistory', h.slice(-100));
      } catch (err) { console.warn('[Simülasyon kaydı]', err && err.message); }
      if (oturum.bitti) { soruEl.textContent = ''; cevapEl.value = ''; mesgulYaz(true, S.durumSatiri(oturum)); panel.classList.add('sim-bitti'); ozetYaz(); return true; }
      soruYaz();
      return true;
    } catch (err) {
      if (oturum !== bu) return false;
      mesgulYaz(false, S.durumSatiri(bu)); // cevap kutuda durur: "Cevabı Gönder" ile yeniden denenir
      showToast(`Değerlendirme alınamadı: ${hataMetni(err)}. Yeniden dene.`, 'err');
      return false;
    }
  };

  bitir.onclick = () => {
    if (!oturum) return;
    // Cevaplanmış soru varsa ve özet henüz gösterilmediyse önce özet; ikinci basış kapatır
    if (!oturum.bitti && oturum.turlar.length) {
      if (ctrl) ctrl.abort();
      oturum = { ...oturum, bekleyen: null, bitti: true };
      soruEl.textContent = ''; cevapEl.value = ''; mesgulYaz(true, S.durumSatiri(oturum)); panel.classList.add('sim-bitti'); ozetYaz();
      return;
    }
    kapat();
  };
  // Canlı dinleme başlatılırken sesli okunan soru susturulur: bilgisayarın kendi sesi görüşmecinin sorusu sanılmasın
  const sus = () => { try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch { /* ses yok */ } };
  const dinle = $('listenBtn');
  if (dinle && typeof dinle.addEventListener === 'function') dinle.addEventListener('click', sus, true);
  window.simulasyonDurum = () => (oturum ? { acik: true, bitti: oturum.bitti, tur: oturum.turlar.length, zorluk: oturum.zorluk, bekleyen: oturum.bekleyen ? { ...oturum.bekleyen } : null } : { acik: false });
})();
