/* ============================================================
 * Copilot PRO — PWA arayüz uyarlaması (renderer dosyalarından SONRA yüklenir)
 * Yalnızca PWA köprüsü etkinse çalışır; app.js'teki genel işlevleri (showToast, closePanels,
 * flushAllPendingSaves) kullanır, hiçbirini değiştirmez.
 * ============================================================ */
(function (root) {
  'use strict';
  const kopru = root.copilot;
  if (!kopru || kopru.mobil !== true) return;
  const html = document.documentElement;
  const el = (id) => document.getElementById(id);
  const toast = (m, t) => { if (typeof showToast === 'function') showToast(m, t); };

  kopru.on('pwa-uyari', (m) => toast(m, 'err'));

  /* ---------- 1) Masaüstüne özel öğeler ---------- */
  const DESKTOP_ONLY = ['screenBtn', 'camBtn', 'protectBtn', 'kucultBtn', 'buyutBtn', 'hideBtn', 'quitAppBtn', 'opaklikBtn', 'opacitySlider', 'updateInstallBtn', 'ghostBanner', 'audioSource', 'echoChk', 'studyoKirp', 'studyoTam', 'rehberAyar', 'kopruOtoChk'];
  DESKTOP_ONLY.forEach((id) => {
    const e = el(id);
    if (!e) return;
    const box = id === 'updateInstallBtn' ? e.closest('#guncelleAyar') : (e.closest('.opacity-wrap') || e.closest('label') || e);
    box.hidden = true;
    if ('disabled' in e) e.disabled = true;
  });
  const src = el('audioSource');
  if (src) {
    [...src.options].forEach((o) => { if (o.value !== 'mic') o.remove(); });
    src.value = 'mic';
  }
  const label = el('transcriptLabel');
  if (label) {
    if (label.lastElementChild !== label.firstElementChild) label.lastElementChild.hidden = true; // klavye kısayolları
    const b = label.querySelector('.vu-wrap b');
    if (b) { b.textContent = 'Mik'; b.parentElement.title = 'Mikrofon ses seviyesi — Dinle açıkken hareket etmeli'; }
  }
  const mem = el('memoryStatus');
  const memLabel = mem && mem.closest('.label');
  if (memLabel) memLabel.firstElementChild.textContent = 'Cevaplar';
  const pa = el('provaAnswer');
  if (pa) {
    pa.placeholder = 'Cevabını yaz ya da klavyedeki mikrofonla söyle...';
    const head = document.querySelector('#provaPanel .label span');
    if (head) head.textContent = 'Prova Modu — yaz ya da klavye mikrofonuyla söyle';
  }
  if (el('exportBtn')) el('exportBtn').title = 'Görüşmeyi .txt olarak İndirilenler klasörüne kaydet';
  if (el('transcriptBox')) el('transcriptBox').setAttribute('enterkeyhint', 'send');

  // Site çekme: alanlar boş olsa da hep aynı açık uyarı
  [['fetchJdBtn', 'jd', 'jdText'], ['fetchCompanyBtn', 'company', 'companyInfoText']].forEach(([id, kind, target]) => {
    const b = el(id);
    if (!b) return;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      toast(kopru.messages[kind], 'info');
      if (el(target)) el(target).focus();
    }, true);
  });

  /* ---------- 2) Mobil araç çubuğu: Dinle · Cevapla · Soru · Not · Menü. Mod seçici, Ayarlar ve = üst başlıktadır (renderer/arayuz.js) ---------- */
  const controls = document.querySelector('.controls');
  const menuBtn = document.createElement('button');
  menuBtn.id = 'menuBtn';
  menuBtn.type = 'button';
  menuBtn.textContent = '☰';
  menuBtn.setAttribute('aria-label', 'Diğer düğmeler');
  menuBtn.setAttribute('aria-expanded', 'false');
  function setMenu(open) {
    html.classList.toggle('menu-acik', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  menuBtn.addEventListener('click', () => setMenu(!html.classList.contains('menu-acik')));
  if (controls) controls.insertBefore(menuBtn, el('summaryBtn'));
  ['canliBtn', 'anaMenuBtn', 'qGenBtn', 'notesBtn', 'exportBtn', 'summaryBtn', 'tur2Btn', 'gozBtn'].forEach((id) => { if (el(id)) el(id).addEventListener('click', () => setMenu(false)); });
  // Komut paleti (renderer/palet.js): düğmesi telefonda da üst başlıkta durur. ☰ menüsü yalnız Canlı görünümde vardır (panel açıkken araç
  // çubuğu gizlenir); başlık her panelde göründüğü için "Komut Ara" Stüdyo, Beyan, Masraf, Mevzuat ve Prova içinden de açılır
  const paletBtn = el('paletBtn');
  if (paletBtn) { paletBtn.title = 'Komut Ara: bütün komutlarda ara ve çalıştır'; paletBtn.setAttribute('aria-label', 'Komut ara'); paletBtn.addEventListener('click', () => setMenu(false)); }

  /* ---------- 3) Panel açıkken tam ekran + Android geri tuşu paneli kapatır ---------- */
  const panels = ['settings', 'notesPanel', 'provaPanel', 'studyoPanel', 'beyanPanel', 'masrafPanel', 'mevzuatPanel', 'komutPanel'].map(el).filter(Boolean);
  const anyOpen = () => panels.some((p) => p.style.display === 'flex');
  const isPanelState = () => !!(root.history.state && root.history.state.panel);
  let wasOpen = false;
  function syncPanels() {
    const open = anyOpen();
    if (open === wasOpen) return;
    wasOpen = open;
    html.classList.toggle('panel-acik', open);
    if (open) { setMenu(false); if (!isPanelState()) root.history.pushState({ panel: true }, ''); }
    else if (isPanelState()) root.history.back();
  }
  const mo = new MutationObserver(syncPanels);
  panels.forEach((p) => mo.observe(p, { attributes: true, attributeFilter: ['style'] }));
  root.addEventListener('popstate', () => { if (anyOpen() && typeof closePanels === 'function') closePanels(); });
  // Çalışma planındaki "Sor" cevabı kart olarak üretir: panel kapansın ki kart görünsün
  const plan = el('planList');
  if (plan) plan.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.plan-btn');
    if (b && b.textContent === 'Sor' && typeof closePanels === 'function') closePanels();
  });

  /* ---------- 3b) Göz Teması şeridi açıkken Android geri tuşu uygulamadan çıkmaz, şeridi kapatır ---------- */
  let gozGecmis = false; // geçmişe eklenen kayıt duruyor mu
  new MutationObserver(() => {
    if (html.classList.contains('goz')) {
      // Açık panel kapanırken yapılan geri adımı tamamlansın, sonra kendi kaydımız eklensin
      setTimeout(() => { if (html.classList.contains('goz') && !gozGecmis) { root.history.pushState({ goz: true }, ''); gozGecmis = true; } }, 120);
    } else if (gozGecmis) { gozGecmis = false; root.history.back(); }
  }).observe(html, { attributes: true, attributeFilter: ['class'] });
  root.addEventListener('popstate', () => {
    if (!gozGecmis) return;
    gozGecmis = false;
    if (html.classList.contains('goz') && el('gozNormalBtn')) el('gozNormalBtn').click();
  });

  /* ---------- 3c) Masraf fişi: kamerayla çek ya da galeriden / dosyadan seç ----------
   * Çekilen fotoğraf masraf panelinin kendi dosya kutusuna konur: okuma, denetim ve sesli komut zinciri tek yoldan yürür */
  const masrafSec = el('masrafYukleBtn');
  const masrafDosya = el('masrafDosya');
  if (masrafSec && masrafDosya) {
    const kamera = document.createElement('input');
    kamera.id = 'masrafKamera';
    kamera.type = 'file';
    kamera.accept = 'image/*';
    kamera.setAttribute('capture', 'environment');
    kamera.style.display = 'none';
    kamera.addEventListener('change', () => {
      if (!kamera.files || !kamera.files.length) return;
      masrafDosya.files = kamera.files;
      masrafDosya.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const cek = document.createElement('button');
    cek.id = 'masrafKameraBtn';
    cek.type = 'button';
    cek.className = 'purple';
    cek.textContent = 'Fişi Fotoğrafla';
    cek.addEventListener('click', () => { kamera.value = ''; kamera.click(); });
    masrafSec.textContent = 'Galeri / PDF Seç';
    masrafSec.parentNode.insertBefore(cek, masrafSec);
    masrafSec.parentNode.appendChild(kamera);
  }

  /* ---------- 4) Mikrofon: AudioContext'i dokunuşun içinde uyandır ---------- */
  /* ---------- 3d) PWA: Anahtarlari cihazda hatirla ---------- */
  const anahtarRow = document.querySelector('#settings .row.anahtarlar');
  if (anahtarRow && typeof kopru.setPersistKeys === 'function') {
    const row = document.createElement('div');
    row.className = 'row';
    const lbl = document.createElement('label');
    lbl.className = 'chk'; // öbür ayar kutularıyla aynı ölçü (mobil.css: 22px kutu, 44px satır); satır içi stil kutuyu satıra yayıyordu
    const chk = document.createElement('input');
    chk.id = 'pwaPersistKeysChk';
    chk.type = 'checkbox';
    chk.checked = !!kopru.getPersistKeys?.();
    chk.addEventListener('change', () => {
      const on = chk.checked;
      const gm = (el('gmKey') && el('gmKey').value || '').trim();
      const dg = (el('dgKey') && el('dgKey').value || '').trim();
      const ok = kopru.setPersistKeys(on, { gmKey: gm, dgKey: dg });
      if (on && !ok) { chk.checked = false; return; }
      if (typeof refreshHealth === 'function') refreshHealth(true);
      toast(on ? 'Anahtarlar bu telefonda kal\u0131c\u0131 saklanacak.' : 'Anahtarlar cihaz belle\u011finden silindi; yaln\u0131z RAM\u2019de.', on ? 'ok' : 'info');
    });
    const span = document.createElement('span');
    span.textContent = 'Anahtarlar\u0131 bu cihazda hat\u0131rla (yeniden a\u00e7\u0131l\u0131\u015fta tekrar sorma)';
    lbl.appendChild(chk);
    lbl.appendChild(span);
    row.appendChild(lbl);
    anahtarRow.insertAdjacentElement('afterend', row);
  }

  /* ---------- 3e) PWA: Hibrit sesli komut (Yerel + Gemini) ve sesli okuma (TTS) ---------- */
  const SR = root.SpeechRecognition || root.webkitSpeechRecognition;
  const TTS_FLAG = 'copilotpro_pwa_tts';
  let ttsEnabled = true;
  try { if (root.localStorage.getItem(TTS_FLAG) === '0') ttsEnabled = false; } catch {}
  const normCmd = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[.,!?;:'"\u2019]+/g, ' ').replace(/\s+/g, ' ').trim();
  const isLiveListening = () => !!(el('listenBtn') && el('listenBtn').classList.contains('active'));
  function stopSpeak() { try { if ('speechSynthesis' in root) root.speechSynthesis.cancel(); } catch {} }
  function cleanForTts(text) {
    return String(text || '').replace(/[*_`#>]+/g, ' ').replace(/\u2192/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 1200);
  }
  function speak(text, force) {
    if ((!ttsEnabled && !force) || isLiveListening() || !('speechSynthesis' in root)) return;
    const clean = cleanForTts(text);
    if (!clean) return;
    try {
      root.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      const en = !/[\u00e7\u011f\u0131\u00f6\u015f\u00fc\u00c7\u011e\u0130\u00d6\u015e\u00dc]/.test(clean) && /\b(the|is|are|and|with|for|of|to)\b/i.test(clean);
      u.lang = en ? 'en-US' : 'tr-TR';
      u.rate = 1.04;
      root.speechSynthesis.speak(u);
    } catch {}
  }
  const clickById = (id) => { const b = el(id); if (b && !b.disabled) { b.click(); return true; } return false; };
  // Kapalı paneldeki ya da gizli menüdeki düğme sesle tıklanmaz: "sil" sözü Ayarlar'daki profil silme düğmesine gidebiliyordu
  const gorunur = (b) => !b.hidden && (typeof b.getClientRects !== 'function' || b.getClientRects().length > 0);
  const clickByText = (labels) => {
    const wanted = labels.map(normCmd);
    for (const b of document.querySelectorAll('button')) {
      if (b.disabled || !gorunur(b)) continue;
      const t = normCmd(b.textContent);
      const a = normCmd(b.getAttribute('aria-label') || b.title || '');
      if (wanted.includes(t) || wanted.some((w) => a && a.includes(w))) { b.click(); return true; }
    }
    return false;
  };
  function getLatestAnswerText() {
    if (typeof sessionHistory === 'undefined' || !Array.isArray(sessionHistory) || !sessionHistory.length) return '';
    const first = sessionHistory[0];
    const last = sessionHistory[sessionHistory.length - 1];
    const item = Number(last && (last.ts || last.at || 0)) > Number(first && (first.ts || first.at || 0)) ? last : first;
    return (item && typeof item.a === 'string') ? item.a.trim() : '';
  }
  let answerWatchTimer = null;
  function watchAndReadNewAnswer(prevLen, prevFirst) {
    if (answerWatchTimer) { clearInterval(answerWatchTimer); answerWatchTimer = null; }
    if (!ttsEnabled) return;
    let ticks = 0, lastText = '', stable = 0;
    answerWatchTimer = setInterval(() => {
      ticks++;
      if (ticks > 40 || isLiveListening()) { clearInterval(answerWatchTimer); answerWatchTimer = null; return; }
      if (typeof sessionHistory === 'undefined' || !Array.isArray(sessionHistory) || sessionHistory.length <= prevLen) return;
      const entry = sessionHistory[0] !== prevFirst ? sessionHistory[0] : sessionHistory[sessionHistory.length - 1];
      const txt = (entry && typeof entry.a === 'string') ? entry.a.trim() : '';
      if (!txt) return;
      if (txt === lastText) {
        if (++stable >= 2) { clearInterval(answerWatchTimer); answerWatchTimer = null; speak(txt); }
      } else { lastText = txt; stable = 0; }
    }, 450);
  }
  function askQuestionInApp(question) {
    const q = String(question || '').trim();
    if (!q) return false;
    if (typeof closePanels === 'function') closePanels();
    clickById('canliBtn') || clickByText(['canl\u0131']);
    const prevLen = (typeof sessionHistory !== 'undefined' && Array.isArray(sessionHistory)) ? sessionHistory.length : -1;
    const prevFirst = prevLen > 0 ? sessionHistory[0] : null;
    const box = el('transcriptBox');
    if (box) {
      if ('value' in box) { box.value = q; box.dispatchEvent(new Event('input', { bubbles: true })); }
      else box.textContent = q;
    }
    const sent = clickById('askBtn') || clickByText(['cevapla']); // panel yeni kapandıysa araç çubuğu henüz gizli olabilir: düğme kimliğiyle bulunur
    if (sent && prevLen >= 0) watchAndReadNewAnswer(prevLen, prevFirst);
    return sent;
  }
  let syncTtsBtn = () => {};
  function setTtsEnabled(on) {
    ttsEnabled = !!on;
    try { root.localStorage.setItem(TTS_FLAG, ttsEnabled ? '1' : '0'); } catch {}
    if (!ttsEnabled) stopSpeak();
    syncTtsBtn();
  }
  // Paneli açar: zaten açıksa düğmesine basılmaz (ikinci basış kapatırdı). Alt sekme (Banka, Takvim...) açık kaldıysa ana görünüme dönülür
  const PANEL_DUGME = { mevzuat: ['mevzuatPanel', 'mevzuatBtn'], masraf: ['masrafPanel', 'masrafBtn'], beyan: ['beyanPanel', 'beyanBtn'], studyo: ['studyoPanel', 'studyoBtn'], prova: ['provaPanel', 'provaBtn'], ayarlar: ['settings', 'settingsBtn'], notlar: ['notesPanel', 'notesBtn'] };
  function panelAc(ad) {
    const [p, b] = PANEL_DUGME[ad];
    const acik = () => !!(el(p) && el(p).style.display === 'flex');
    if (!acik() && !clickById(b)) return false;
    if (root.MODUL && root.MODUL.PANEL[ad]) root.MODUL.ana(ad);
    return acik();
  }
  function runAction(act, arg) {
    switch (act) {
      case 'fis_kamera': if (!panelAc('masraf')) return ''; setTimeout(() => clickById('masrafKameraBtn'), 140); return 'Fi\u015f kameras\u0131 a\u00e7\u0131l\u0131yor.';
      case 'mevzuat': return panelAc('mevzuat') ? 'Mevzuat a\u00e7\u0131ld\u0131.' : '';
      case 'masraf': return panelAc('masraf') ? 'Masraf a\u00e7\u0131ld\u0131.' : '';
      case 'beyan': return panelAc('beyan') ? 'Beyan a\u00e7\u0131ld\u0131.' : '';
      case 'studyo': return panelAc('studyo') ? 'St\u00fcdyo a\u00e7\u0131ld\u0131.' : '';
      case 'prova': return panelAc('prova') ? 'Prova a\u00e7\u0131ld\u0131.' : '';
      case 'ayarlar': return panelAc('ayarlar') ? 'Ayarlar a\u00e7\u0131ld\u0131.' : '';
      case 'notlar': return panelAc('notlar') ? 'Notlar a\u00e7\u0131ld\u0131.' : '';
      case 'ozet': return (clickById('summaryBtn') || clickByText(['\u00f6zet'])) ? '\u00d6zet haz\u0131rlan\u0131yor.' : '';
      case 'soru_uret': return (clickById('qGenBtn') || clickByText(['soru'])) ? 'Soru \u00fcretiliyor.' : '';
      case 'cevapla': return (clickById('askBtn') || clickByText(['cevapla'])) ? 'Cevaplan\u0131yor.' : '';
      case 'dinle': return clickById('listenBtn') ? 'Dinleme de\u011fi\u015ftirildi.' : '';
      case 'kaydet': return (clickById('exportBtn') || clickByText(['kaydet'])) ? 'Kaydedildi.' : '';
      case 'goz_temasi': return (clickById('gozBtn') || clickByText(['g\u00f6z temas\u0131'])) ? 'G\u00f6z temas\u0131 de\u011fi\u015ftirildi.' : '';
      case 'tur2': return (clickById('tur2Btn') || clickByText(['2. tur'])) ? '2. Tur a\u00e7\u0131ld\u0131.' : '';
      case 'api_test': return clickById('testApiBtn') ? 'API testi ba\u015flad\u0131.' : '';
      // Sil iki adımlıdır (app.js armConfirm): ilk söz düğmeyi kurar, ikincisi siler. Yalnız görüşme geçmişi düğmesine gider, metne göre aranmaz
      case 'sil': { const b = el('resetBtn'); if (!b || b.disabled) return ''; const onayli = b.dataset.armed === '1'; b.click(); return onayli ? '' : 'Silmek i\u00e7in bir kez daha sil de.'; } // ikinci s\u00f6zde sonucu uygulaman\u0131n kendi bildirimi yazar
      case 'kapat':
      case 'canli': if (typeof closePanels === 'function') closePanels(); clickById('canliBtn') || clickByText(['canl\u0131']); return 'Canl\u0131 ekrana d\u00f6n\u00fcld\u00fc.';
      case 'sus': stopSpeak(); return 'Okuma durduruldu.';
      case 'tts_ac': setTtsEnabled(true); return 'Sesli okuma a\u00e7\u0131ld\u0131.';
      case 'tts_kapat': setTtsEnabled(false); return 'Sesli okuma kapat\u0131ld\u0131.';
      case 'oku_son_cevap': { const a = getLatestAnswerText(); if (!a) return 'Okunacak cevap yok.'; speak(a, true); return 'Son cevap okunuyor.'; }
      case 'modul': { const ad = root.MODUL && root.MODUL.nerede(arg); return ad && root.MODUL.ac(ad, arg) ? 'B\u00f6l\u00fcm a\u00e7\u0131ld\u0131.' : ''; }
      case 'hesap': root.HIZLI_SOYLE(arg).then((r) => { if (r) { toast(r.ozet, 'ok'); speak(r.ozet); } else toast('Hesab\u0131 anlamad\u0131m.', 'info'); }).catch((e) => toast(e.message, 'err')); return '';
      // Asistan (renderer/asistan.js): g\u00fcnl\u00fck brifing ve kay\u0131t sorgusu cihazda \u00e7\u00f6z\u00fcl\u00fcr; internet ve yapay zek\u00e2 kullan\u0131lmaz
      case 'brifing': return root.MODUL && root.ASISTAN_BRIFING && root.MODUL.ac('studyo', 'asistan') ? root.ASISTAN_BRIFING().metin : '';
      case 'sorgu': { if (!(root.MODUL && root.ASISTAN_SOR && root.MODUL.ac('studyo', 'asistan'))) return ''; const r = root.ASISTAN_SOR(arg); return r && r.anlasildi ? r.yorum + ': ' + r.ozet + (r.atlanan ? ' ' + r.atlanan : '') : (r ? r.mesaj : 'Soruyu anlamad\u0131m.'); }
      case 'sor': return askQuestionInApp(arg) ? 'Cevap haz\u0131rlan\u0131yor.' : '';
      default: return '';
    }
  }
  // Hesaplayıcı sözü ("65 bin brütün neti") ve yeni alt sekmeler: internet ve yapay zekâ kullanılmaz
  const MODUL_SOZ = [['hesaplayici', /hesaplay\u0131c\u0131|hesap makine/], ['takvim', /vergi takvim|beyan takvim/], ['kapanis', /kapan\u0131\u015f (kontrol )?liste/], ['mutabakat', /(ekstre|cari) mutabakat/], ['sozlesme', /s\u00f6zle\u015fme/], ['banka', /banka (ekstre|fi\u015f)/], ['xml', /toplu (xml|e fatura|e-fatura)/], ['basvuru', /ba\u015fvuru/], ['teklif', /teklif (kar\u015f\u0131la\u015ft\u0131r|sim\u00fclat\u00f6r|pazarl\u0131k)|tekliflerimi|maa\u015f pazarl\u0131/], ['mukellef', /m\u00fckellef/], ['nakit', /nakit (ak\u0131\u015f|ak\u0131m|plan)/], ['asistan', /asistan(\u0131|i)? (a\u00e7|g\u00f6ster)|\u00e7apraz sorgu/], ['ajanda', /ajanda|yakla\u015fan tarih/], ['kart', /(terim|ezber|\u00e7al\u0131\u015fma) kart|terim (antren\u00f6r|\u00e7al\u0131\u015f)/], ['yaslandirma', /ya\u015fland\u0131rma/], ['mizanfark', /mizan (fark|kar\u015f\u0131la\u015ft\u0131r|k\u0131yas)/], ['malitablo', /mali tablo|bilan\u00e7o|gelir tablo/]];
  // Mikrofon düğmesinde eski hızlı sözden ÖNCE komut defterine bakılan işler (alt sekmelerin kendi düğmeleri) ve mikrofondan hiç başlamayanlar
  const DEFTER_ONCE = new Set(['dosya', 'indir', 'kopyala.ozet', 'alt.kapat', 'nakit.aktar', 'mali.sinifla', 'kart.deste', 'kart.form', 'kart.goster', 'kart.puan', 'kart.oku']);
  const MIK_ONAYLI = new Set(['kart.sil', 'kart.sifirla']);
  function runLocalFastCommand(raw) {
    const norm = normCmd(raw);
    if (!norm) return null;
    if (root.HIZLI && root.HIZLI.cozumle(raw)) return { steps: [{ a: 'hesap', q: raw }], silent: true };
    const sorgu = /^asistana sor (.{3,300})$/.exec(norm); if (sorgu && root.ASISTAN_SOR) return { steps: [{ a: 'sorgu', q: sorgu[1] }] };
    if (root.ASISTAN_BRIFING && /^(bug\u00fcn (ne|neler) var|(g\u00fcnl\u00fck )?brifing(i)?( oku| g\u00f6ster| getir)?)$/.test(norm)) return { steps: [{ a: 'brifing' }] };
    if (norm.split(' ').length <= 5 && !/nedir|nas\u0131l|ne zaman|\?/.test(norm)) { const m = MODUL_SOZ.find((x) => x[1].test(norm)); if (m) return { steps: [{ a: 'modul', q: m[0] }] }; }
    if (norm.split(' ').length > 4 || /(ne zaman|nedir|nas\u0131l|ka\u00e7|hangi|fark|\u00f6rnek|\?)/i.test(norm)) return null;
    const t = ' ' + norm + ' ';
    const has = (list) => list.some((w) => t.includes(' ' + normCmd(w) + ' '));
    const hasPref = (list) => list.some((w) => t.includes(' ' + normCmd(w)));
    if (has(['sus', 'sessiz', 'okumay\u0131 durdur'])) return { steps: [{ a: 'sus' }], silent: true };
    if (hasPref(['sesli okuma a\u00e7', 'sesli okumay\u0131 a\u00e7'])) return { steps: [{ a: 'tts_ac' }] };
    if (hasPref(['sesli okuma kapat', 'sesli okumay\u0131 kapat'])) return { steps: [{ a: 'tts_kapat' }], silent: true };
    if (hasPref(['son cevab\u0131 oku', 'tekrar oku', 'cevab\u0131 oku'])) return { steps: [{ a: 'oku_son_cevap' }], silent: true };
    if (hasPref(['fi\u015fi foto\u011frafla', 'fi\u015f \u00e7ek', 'foto\u011fraf \u00e7ek'])) return { steps: [{ a: 'fis_kamera' }] };
    if (hasPref(['mevzuat', 'resmi gazete', 'vergi duyuru'])) return { steps: [{ a: 'mevzuat' }] };
    if (hasPref(['masraf'])) return { steps: [{ a: 'masraf' }] };
    if (hasPref(['beyan', 'mizan'])) return { steps: [{ a: 'beyan' }] };
    if (hasPref(['st\u00fcdyo', 'studyo'])) return { steps: [{ a: 'studyo' }] };
    if (hasPref(['prova'])) return { steps: [{ a: 'prova' }] };
    if (hasPref(['ayar'])) return { steps: [{ a: 'ayarlar' }] };
    if (hasPref(['notlar', 'not a\u00e7']) || has(['not'])) return { steps: [{ a: 'notlar' }] };
    if (hasPref(['\u00f6zet', 'ozet'])) return { steps: [{ a: 'ozet' }] };
    if (hasPref(['soru \u00fcret']) || has(['soru'])) return { steps: [{ a: 'soru_uret' }] };
    if (hasPref(['cevapla'])) return { steps: [{ a: 'cevapla' }] };
    if (hasPref(['dinle'])) return { steps: [{ a: 'dinle' }], silent: true };
    if (hasPref(['kaydet'])) return { steps: [{ a: 'kaydet' }] };
    if (hasPref(['g\u00f6z temas', 'goz temas'])) return { steps: [{ a: 'goz_temasi' }] };
    if (hasPref(['ikinci tur', '2 tur'])) return { steps: [{ a: 'tur2' }] };
    if (hasPref(['canl\u0131', 'ana ekran', 'kapat'])) return { steps: [{ a: 'canli' }] };
    if (has(['sil', 'temizle'])) return { steps: [{ a: 'sil' }] };
    return null;
  }
  function askGeminiVoiceRouter(raw) {
    const gmKey = ((el('gmKey') && el('gmKey').value) || (typeof store !== 'undefined' && store.get('gmKey', '')) || '').trim();
    if (!gmKey || root.navigator.onLine === false) return Promise.resolve(null);
    const pMod = typeof primaryModel === 'function' ? primaryModel() : '';
    const fMod = typeof fallbackModel === 'function' ? fallbackModel() : '';
    const model = (pMod && !/neon/i.test(pMod)) ? pMod : (fMod || pMod || 'gemini-3-flash-preview');
    const id = 'pwa-vcmd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const sys = [
      'Sen Copilot PRO mobil uygulamasinin sesli komut yonlendiricisisin. SADECE gecerli JSON dondur:',
      '{"steps":[{"a":"EYLEM","q":"ISTEGE_BAGLI_SORU"}],"reply":"Kisa Turkce onay cumlesi"}',
      'Izinli EYLEM listesi: mevzuat, masraf, fis_kamera, beyan, studyo, prova, ayarlar, notlar, kapat, canli, dinle, cevapla, ozet, soru_uret, kaydet, sil, goz_temasi, tur2, api_test, oku_son_cevap, sus, tts_ac, tts_kapat, sor.',
      'Kurallar: Kullanici bir uygulama islemi istiyorsa 1-3 adimlik steps yaz. Kullanici muhasebe, mulakat veya genel bilgi sorusu soruyorsa {"steps":[{"a":"sor","q":"<sorunun kendisi>"}],"reply":""} dondur. Uygulama disi telefon eylemi istenirse steps:[] ve kisa kibarca aciklayan reply dondur.'
    ].join('\n');
    const payload = {
      systemInstruction: { parts: [{ text: sys }] },
      contents: [{ role: 'user', parts: [{ text: String(raw || '') }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1024 }
    };
    return new Promise((resolve) => {
      const chunks = [];
      let status = 200, done = false;
      const finish = (val) => { if (done) return; done = true; clearTimeout(timer); off(); resolve(val); };
      const timer = setTimeout(() => { kopru.send('llm-abort', id); finish(null); }, 9000);
      const off = kopru.on('llm-event', (eid, msg) => {
        if (eid !== id || !msg) return;
        if (msg.t === 'head') status = msg.status || 200;
        else if (msg.t === 'data' && msg.d) chunks.push(msg.d);
        else if (msg.t === 'error') finish(null);
        else if (msg.t === 'end') {
          if (status >= 400) return finish(null);
          try {
            const total = chunks.reduce((n, c) => n + c.length, 0);
            const buf = new Uint8Array(total);
            let pos = 0; chunks.forEach((c) => { buf.set(c, pos); pos += c.length; });
            const parsed = JSON.parse(new TextDecoder().decode(buf));
            const txt = (parsed?.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('').trim();
            const clean = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
            const out = JSON.parse(clean);
            finish(out && typeof out === 'object' ? out : null);
          } catch { finish(null); }
        }
      });
      kopru.send('llm-start', id, {
        method: 'POST',
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': gmKey },
        body: JSON.stringify(payload)
      });
    });
  }
  // Beyan / Masraf modülleri ilk kullanımda yüklenir (renderer/tembel.js): adımlar yükleme bitince çalışır; hazırsa hiç beklenmez
  function tembelGerek(steps) {
    const T = root.TEMBEL; if (!T) return [];
    const g = new Set();
    steps.forEach((st) => { const a = st && st.a; if (a === 'beyan' || a === 'masraf') g.add(a); else if (a === 'fis_kamera') g.add('masraf'); else if (a === 'modul' && T.ALT[st.q]) g.add(T.ALT[st.q]); });
    return [...g].filter((x) => !T.hazir(x));
  }
  function executePlan(plan, said) {
    const steps = Array.isArray(plan?.steps) ? plan.steps.slice(0, 3) : [];
    const gerek = tembelGerek(steps);
    if (gerek.length) { const sonra = () => executePlan(plan, said); Promise.all(gerek.map((x) => root.TEMBEL.yukle(x))).then(sonra, () => toast('B\u00f6l\u00fcm y\u00fcklenemedi; uygulamay\u0131 yeniden a\u00e7.', 'err')); return; }
    if (!steps.length) {
      const rep = String(plan?.reply || '').trim();
      if (rep) { toast(rep, 'info'); speak(rep); }
      else toast(`Komut anla\u015f\u0131lamad\u0131: "${said}"`, 'info');
      return;
    }
    const msgs = [];
    steps.forEach((st, idx) => {
      setTimeout(() => {
        const m = runAction(st && st.a, st && st.q);
        if (m) msgs.push(m);
        if (idx === steps.length - 1) {
          const hasAsk = steps.some((x) => x && x.a === 'sor');
          const finalMsg = String(plan?.reply || '').trim() || msgs[msgs.length - 1] || '';
          if (finalMsg) toast(`${finalMsg} (${said})`, 'ok');
          if (!plan.silent && !hasAsk && finalMsg) speak(finalMsg);
        }
      }, idx * 160);
    });
  }
  // Başlık araçlarına (Ayarlar'dan önce) eklenir; başlık bulunamazsa sayfanın sonuna düşer
  const basligaKoy = (b) => { const kutu = document.querySelector('.ust-araclar'); const ayar = el('settingsBtn'); if (kutu && ayar && ayar.parentNode === kutu) kutu.insertBefore(b, ayar); else if (kutu) kutu.appendChild(b); else document.body.appendChild(b); };
  if (document.body && !el('pwaVoiceCmdBtn')) {
    const tbtn = document.createElement('button');
    tbtn.id = 'pwaTtsBtn';
    tbtn.type = 'button';
    tbtn.setAttribute('aria-label', 'Sesli okumay\u0131 a\u00e7 veya kapat');
    // Üst başlıkta, Ayarlar'ın solunda durur (pwa/mobil.css): yüzen düğme değildir, kayan listeyi ve alttaki eylem çubuklarını kapatmaz
    syncTtsBtn = () => {
      tbtn.textContent = ttsEnabled ? '\ud83d\udd0a' : '\ud83d\udd07';
      tbtn.title = ttsEnabled ? 'Sesli okuma A\u00c7IK (dokun: kapat/durdur)' : 'Sesli okuma KAPALI (dokun: a\u00e7)';
      tbtn.style.borderColor = ttsEnabled ? '#2563eb' : 'rgba(255,255,255,0.16)';
      tbtn.setAttribute('aria-pressed', ttsEnabled ? 'true' : 'false');
    };
    syncTtsBtn();
    tbtn.addEventListener('click', () => {
      if ('speechSynthesis' in root && root.speechSynthesis.speaking) { stopSpeak(); toast('Okuma durduruldu.', 'info'); return; }
      setTtsEnabled(!ttsEnabled);
      toast(ttsEnabled ? 'Sesli okuma a\u00e7\u0131ld\u0131.' : 'Sesli okuma kapat\u0131ld\u0131.', 'info');
      if (ttsEnabled) speak('Sesli okuma a\u00e7\u0131ld\u0131.');
    });
    basligaKoy(tbtn);

    const vbtn = document.createElement('button');
    vbtn.id = 'pwaVoiceCmdBtn';
    vbtn.type = 'button';
    vbtn.textContent = '\ud83c\udfa4';
    vbtn.setAttribute('aria-label', 'Sesli komut ver');
    vbtn.title = 'Bas ve do\u011fal konu\u015f (komut veya soru)';
    // Üst başlıkta, sesli okuma düğmesinin yanında (pwa/mobil.css)
    let activeRec = null, vState = 'idle';
    const setVisual = (state) => {
      vState = state;
      vbtn.style.background = state === 'rec' ? '#dc2626' : state === 'think' ? '#7c3aed' : '#2563eb';
      vbtn.setAttribute('aria-pressed', state === 'rec' ? 'true' : 'false');
    };
    vbtn.addEventListener('click', () => {
      if (!SR) return toast('Bu taray\u0131c\u0131 sesli komutu desteklemiyor. Android Chrome ile a\u00e7.', 'err');
      stopSpeak();
      if (activeRec) { try { activeRec.abort(); } catch {} activeRec = null; setVisual('idle'); return; }
      if (isLiveListening()) return toast('\u00d6nce Dinle\u2019yi durdur (mikrofon kullan\u0131mda).', 'info');
      const rec = new SR();
      rec.lang = 'tr-TR';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeRec = rec;
      setVisual('rec');
      toast('Dinliyorum... komut ver ya da soru sor', 'info');
      rec.onresult = async (ev) => {
        const said = (ev.results?.[0]?.[0]?.transcript || '').trim();
        if (!said) return;
        const fast = runLocalFastCommand(said);
        // Komut defteri (renderer/sesli_komut.js): söz, defterdeki bir komuta KESİN uyuyorsa cihazda çalışır; model isteği gitmez.
        // Benzerlikle (puanla) eşleşme burada kullanılmaz: soru cümlesi komuta çevrilmesin. Yalnız GÜVENLİ komutlar: silen, kapatan ve onay
        // isteyen komutlar ile "onayla" sözü bu yoldan çalışmaz (mikrofonu çevredeki ses de duyar); onlar için eski yol değişmedi
        const KY = root.SESLI_KOMUT && root.SESLI_KOMUT.KAYIT; const defter = KY && typeof root.sesliKomutYaz === 'function' ? root.SESLI_KOMUT.coz(said) : null;
        const guvenli = (x) => { const k = KY.find((y) => y.id === x.id); return !!k && x.id !== 'onayla' && !k.requiresConfirmation && k.riskOf(x.p) !== 'yikici'; };
        const adimlar = defter && defter.adimlar && defter.adimlar.length ? defter.adimlar : null;
        // Alt sekmenin kendi işi ("dosyayı kapat", "kartı kaydet", "mizan yükle", "ajandayı kopyala"): eski hızlı söz tek sözcüğe bakar ve bunları
        // başka işe çevirirdi (ana ekrana dönmek, ayarları kaydetmek, yalnız sekmeyi açmak). Bu komutlarda defter önce gelir.
        // Kendi kartını silmek ve ilerlemeyi sıfırlamak onay ister: mikrofondan başlamaz; içindeki "sil" sözü de sohbeti silmeye çevrilmez
        if (adimlar && adimlar.some((x) => MIK_ONAYLI.has(x.id))) { setVisual('idle'); const m = 'Bu komut onay ister; mikrofon d\u00fc\u011fmesinden \u00e7al\u0131\u015fmaz. Komut Ara\u2019ya yaz ya da ekrandaki d\u00fc\u011fmeyi kullan.'; toast(m, 'info'); return speak(m); }
        const altIsi = !!adimlar && adimlar.every((x) => DEFTER_ONCE.has(x.id)) && adimlar.every(guvenli);
        if (fast && !altIsi) return executePlan(fast, said);
        if (adimlar && adimlar.every(guvenli)) {
          setVisual('idle');
          // Sonuç bir kez sesli okunur: iş bitince ya da iş uzun sürüyorsa (dosya seçici dokunuş bekliyor) 1,2 sn sonra, o an ekrandaki komut bildirimi
          let okundu = false; const oku = () => { if (okundu) return; okundu = true; const t = el('toastBar'); const m = t && t.classList.contains('komut') ? String(t.textContent || '').replace(/^\ud83c\udfa4\s*/, '') : ''; if (m) speak(m); };
          setTimeout(oku, 1200); return root.sesliKomutYaz(said, 'dugme').then(oku);
        }
        setVisual('think');
        toast(`Anl\u0131yorum: "${said}"`, 'info');
        const plan = await askGeminiVoiceRouter(said);
        setVisual('idle');
        if (plan) return executePlan(plan, said);
        if (askQuestionInApp(said)) toast(`Soru olarak g\u00f6nderildi: "${said}"`, 'info');
        else toast(`Komut anla\u015f\u0131lamad\u0131: "${said}"`, 'info');
      };
      rec.onerror = (ev) => {
        const err = ev && ev.error;
        if (err === 'aborted') return;
        if (err === 'not-allowed' || err === 'service-not-allowed') toast('Mikrofon izni verilmedi. Chrome site ayarlar\u0131ndan izin ver.', 'err');
        else if (err === 'no-speech') toast('Ses alg\u0131lanmad\u0131; tekrar dokunup s\u00f6yle.', 'info');
        else toast('Sesli komut hatas\u0131: ' + (err || 'bilinmeyen'), 'err');
      };
      rec.onend = () => { if (activeRec === rec) { activeRec = null; if (vState === 'rec') setVisual('idle'); } };
      try { rec.start(); } catch { activeRec = null; setVisual('idle'); toast('Ses tan\u0131ma ba\u015flat\u0131lamad\u0131.', 'err'); }
    });
    basligaKoy(vbtn);
  }

  const listen = el('listenBtn');
  if (listen) listen.addEventListener('click', () => {
    if (!listen.classList.contains('active') && !listen.disabled) { try { kopru.wakeAudio(); } catch { /* app.js kendi bağlamını kurar */ } }
  }, true);
  if (root.isSecureContext === false) toast('Bu adres güvenli (https) değil: mikrofon ve çevrimdışı çalışma kapalı.', 'err');

  /* ---------- 5) Android uygulamayı uyarısız kapatabilir: arka plana geçerken bekleyenleri yaz ---------- */
  const flush = () => { try { flushAllPendingSaves(); } catch { /* yoksay */ } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  root.addEventListener('pagehide', flush);
  if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist().catch(() => {});

  /* ---------- 6) Ana ekrana ekle ---------- */
  root.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    const st = el('settings');
    if (!st || el('kurBtn')) return;
    const b = document.createElement('button');
    b.id = 'kurBtn';
    b.type = 'button';
    b.className = 'primary';
    b.textContent = 'Ana Ekrana Ekle';
    b.addEventListener('click', () => { e.prompt(); b.remove(); });
    st.insertBefore(b, st.firstChild);
  });

  /* ---------- 7) Service worker (yalnızca uygulama kabuğu) ---------- */
  if ('serviceWorker' in root.navigator && root.isSecureContext) {
    const hadController = !!root.navigator.serviceWorker.controller;
    root.navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then((reg) => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => {
          if (w.state === 'installed' && hadController) toast('Yeni sürüm indirildi; uygulamayı tamamen kapatıp açınca geçerli olur.', 'info');
        });
      });
    }).catch((err) => console.warn('[SW]', err && err.message));
  }
})(window);
