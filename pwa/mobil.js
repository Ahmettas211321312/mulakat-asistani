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
  const DESKTOP_ONLY = ['screenBtn', 'camBtn', 'protectBtn', 'kucultBtn', 'buyutBtn', 'hideBtn', 'quitAppBtn', 'opaklikBtn', 'opacitySlider', 'updateInstallBtn', 'ghostBanner', 'audioSource', 'echoChk', 'studyoKirp', 'studyoTam', 'rehberAyar'];
  DESKTOP_ONLY.forEach((id) => {
    const e = el(id);
    if (!e) return;
    const box = id === 'updateInstallBtn' ? e.closest('.row') : (e.closest('.opacity-wrap') || e.closest('label') || e);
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

  /* ---------- 3) Panel açıkken tam ekran + Android geri tuşu paneli kapatır ---------- */
  const panels = ['settings', 'notesPanel', 'provaPanel', 'studyoPanel', 'beyanPanel', 'masrafPanel', 'komutPanel'].map(el).filter(Boolean);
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
    lbl.style.cssText = 'display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; user-select:none;';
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
