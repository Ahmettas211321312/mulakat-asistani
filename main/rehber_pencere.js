'use strict';
/* ============================================================
 * Copilot PRO — Sesli Masaüstü Kontrolü & Ekran Rehberi (ana süreç oturumu)
 * Canlı mülakat hattından ayrıdır: kendi penceresi, kendi ses soketi, kendi Gemini isteği vardır.
 * Durumlar: kapali → dinliyor → dusunuyor → (onizleme → yurutuyor) → bitti.  Esc her durumda kapali'ya döner.
 * d: { electron:{BrowserWindow,ipcMain,screen,desktopCapturer,globalShortcut,shell,app,clipboard}, kok, istek(url,init), ayar(), korumali(), dilKurali(), spawnFn?,
 *      belge?(istek): "ekrandaki faturayı işle" komutunu ana pencereye devreder, uygulama?(soz): Copilot PRO'nun kendi komutunu ana pencereye devreder,
 *      anaPencere?(gizle), serit?(): açık Göz Teması şeridinin yeri,
 *      degisti?(durum): "Hey Copilot" nöbeti rehber çalışırken susar }
 * ============================================================ */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const A = require('./desktop_agent.js');
const FIS = require('./fis_ekran.js');
const { at: uyandirmayiAt } = require('../renderer/uyandirma.js');
const UYG = require('../renderer/sesli_komut.js');

const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
const TARAYICI = { chrome: ['Google\\Chrome\\Application\\chrome.exe'], edge: ['Microsoft\\Edge\\Application\\msedge.exe'], firefox: ['Mozilla Firefox\\firefox.exe'] };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

function olustur(d) {
  const { BrowserWindow, ipcMain, screen, desktopCapturer, globalShortcut, shell, app } = d.electron;
  const win32 = d.win32 !== undefined ? d.win32 : process.platform === 'win32';
  let w = null; let durum = 'kapali'; let nesil = 0; let ekran = null; let aktif = null; let yar = null; let ctrl = null; let bekleyen = null; let kare = null; let uygListe = null; let fokusSoz = Promise.resolve(); let fis = null; let fisSira = 0; let uyandirildi = false; let hazirSoz = '';
  const canli = () => !!w && !w.isDestroyed();
  const yolla = (o) => { if (canli()) w.webContents.send('rehber-durum', o); };
  const durumAl = (yeni) => { if (yeni === durum) return; durum = yeni; if (d.degisti) d.degisti(yeni); };
  const gec = (yeni, ek = {}) => { durumAl(yeni); yolla({ durum: yeni, ...ek }); };
  const benim = (e) => canli() && e.sender === w.webContents;
  const tikGec = (gecsin) => { if (canli()) w.setIgnoreMouseEvents(gecsin, { forward: true }); };

  function yardimci() {
    if (!win32) throw new Error('Masaüstü kontrolü yalnızca Windows’ta çalışır.');
    if (!yar || !yar.canli()) yar = A.yardimciBaslat(d.spawnFn ? { spawnFn: d.spawnFn } : {});
    return yar;
  }

  /* ---------- Aç / kapat ---------- */
  function ac() {
    if (canli()) return kapat();
    nesil++; const no = nesil;
    const g = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    ekran = { id: g.id, bounds: g.bounds, scaleFactor: g.scaleFactor || 1, fiziksel: typeof screen.dipToScreenPoint === 'function' ? screen.dipToScreenPoint({ x: g.bounds.x, y: g.bounds.y }) : undefined };
    w = new BrowserWindow({
      ...g.bounds, transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, show: false, resizable: false, movable: false, hasShadow: false, enableLargerThanScreen: true, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(d.kok, 'rehber-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false }
    });
    const bu = w;
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setIgnoreMouseEvents(true, { forward: true });
    gizlilik(d.korumali());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('closed', () => { if (w === bu) { w = null; kapat(); } });
    durumAl('dinliyor'); aktif = null; bekleyen = null;
    // Acil durdurma: rehber açıkken Esc, hangi pencere önde olursa olsun buraya gelir
    try { globalShortcut.register('Escape', kapat); } catch { /* overlay içi Esc yedeği var */ }
    w.once('ready-to-show', () => {
      if (no !== nesil || !canli()) return;
      w.setBounds(g.bounds); w.showInactive();
      // Önce kullanıcının penceresi öğrenilir, sonra çubuk odaklanır
      fokusSoz = (async () => { try { const r = await yardimci().cagir('fg'); if (no === nesil && r.fg && r.fg.pid !== process.pid) aktif = r.fg; } catch (err) { if (no === nesil) yolla({ uyari: err.message }); } if (no === nesil && canli() && durum !== 'yurutuyor') w.focus(); })();
    });
    w.loadFile(path.join(d.kok, 'rehber.html')).catch(() => kapat());
    return true;
  }
  // "Hey Copilot": kapalıysa açılır, sonuç ekranındaysa yeni komut dinler; iş üstündeyken dokunulmaz. Söz gelmezse kendiliğinden kapanır.
  // soz: Dinle açıkken aynı nefeste söylenen komut. Yerel sözlükte varsa beklemeden çalışır; ekrana bakmayı gerektirecekse çubuk açılıp yeniden dinler
  function uyan(soz = '') {
    if (soz && (UYG.coz(soz) || {}).hata && typeof d.uygulama === 'function' && !yerelMi(soz)) { d.uygulama(soz); return true; } // zincirin anlaşılmayan parçasını ana pencere söyler
    const hazir = soz && yerelMi(soz) ? soz : '';
    if (!canli()) { ac(); uyandirildi = true; hazirSoz = hazir; return true; }
    if (durum !== 'bitti') return false;
    nesil++; uyandirildi = true; gec('dinliyor', { cizim: [], uyandirma: true }); if (hazir) komut(hazir); return true;
  }
  const yerelMi = (s) => !!(A.kisayolKomut(s, A.kisayollariOku(d.ayar().rehberKisayollar)) || A.belgeKomutu(s) || A.hizliKomut(s) || A.yerelKomut(s));
  // Komut ana pencerede çalıştıysa aynı sözü bekleyen çubuk kapanır
  function birak() { if (canli() && uyandirildi && durum === 'dinliyor') kapat(); }
  function kapat() {
    const fisVardi = !!fis; fis = null; nesil++; uyandirildi = false; hazirSoz = ''; durumAl('kapali'); bekleyen = null; kare = null;
    if (ctrl) { ctrl.abort(); ctrl = null; }
    if (yar) { yar.oldur(); yar = null; } // yürüyen tuş/fare işlemi de anında kesilir
    try { globalShortcut.unregister('Escape'); } catch { /* yoksay */ }
    if (canli()) { const x = w; w = null; x.destroy(); }
    if (fisVardi && typeof d.anaPencere === 'function') d.anaPencere(false);
    return true;
  }
  // Göz Teması şeridi komut çubuğunun yerindeyse (alt orta) çubuk üstte açılır
  function altDolu() {
    const s = typeof d.serit === 'function' ? d.serit() : null; if (!s) return false; const b = ekran.bounds; const orta = b.x + b.width / 2;
    return s.y < b.y + b.height && s.y + s.height > b.y + b.height - 200 && s.x < orta + 350 && s.x + s.width > orta - 350;
  }
  function gizlilik(v) { if (canli()) w.setContentProtection(!!v); }

  /* ---------- Ekran ---------- */
  async function yakala() {
    const gizle = canli() && !d.korumali(); // koruma açıksa overlay zaten görüntüye girmez
    if (gizle) { w.setOpacity(0); await bekle(120); }
    try {
      const W = Math.round(ekran.bounds.width * ekran.scaleFactor); const H = Math.round(ekran.bounds.height * ekran.scaleFactor);
      const s = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: W, height: H } });
      const k = s.find((x) => String(x.display_id) === String(ekran.id)) || (s.length === 1 ? s[0] : null); // yanlış monitöre tıklamaktansa dur
      if (!k || k.thumbnail.isEmpty()) throw new Error('Ekran görüntüsü alınamadı.');
      return k.thumbnail;
    } finally { if (gizle && canli()) w.setOpacity(1); }
  }
  function bolge(img, kutu) {
    const b = img.getSize(); const x = Math.floor(kutu[1] / 1000 * b.width); const y = Math.floor(kutu[0] / 1000 * b.height);
    return img.crop({ x, y, width: Math.max(1, Math.min(b.width - x, Math.ceil((kutu[3] - kutu[1]) / 1000 * b.width))), height: Math.max(1, Math.min(b.height - y, Math.ceil((kutu[2] - kutu[0]) / 1000 * b.height))) }).resize({ width: 24, height: 16, quality: 'good' }).toBitmap();
  }
  // Çözünürlük, ölçek (DPI) ya da monitör dizilimi rehber açıkken değiştiyse eski koordinatla tıklanmaz
  const ayniEkran = () => {
    const g = typeof screen.getAllDisplays === 'function' ? screen.getAllDisplays().find((x) => x.id === ekran.id) : null; if (typeof screen.getAllDisplays !== 'function') return true;
    return !!g && (g.scaleFactor || 1) === ekran.scaleFactor && ['x', 'y', 'width', 'height'].every((k) => g.bounds[k] === ekran.bounds[k]);
  };
  const ekranDegisti = () => { if (canli() && !ayniEkran()) kapat(); };
  if (typeof screen.on === 'function') ['display-metrics-changed', 'display-removed', 'display-added'].forEach((o) => screen.on(o, ekranDegisti));
  async function ekranAyni(kutu) {
    if (!ayniEkran()) throw new Error('Ekran düzeni ya da ölçeği değişti; rehberi kapatıp yeniden aç.');
    if (!kare) return false;
    const a = bolge(kare, kutu); const b = bolge(await yakala(), kutu); if (a.length !== b.length) return false;
    let t = 0; for (let i = 0; i < a.length; i++) t += Math.abs(a[i] - b[i]);
    return t / a.length < 22; // üzerine gelme rengi gibi küçük farklar serbest, başka içerik değil
  }

  /* ---------- Açıcılar (hepsi sabit hedef; kabuk ve serbest argüman yok) ---------- */
  function baslat(exe, arg = []) { const c = (d.spawnFn || spawn)(exe, arg, { shell: false, detached: true, stdio: 'ignore' }); if (c.on) c.on('error', () => yolla({ uyari: 'Uygulama başlatılamadı.' })); if (c.unref) c.unref(); }
  const acYol = async (p) => { const h = await shell.openPath(p); if (h) throw new Error(`Açılamadı: ${path.basename(p)}`); };
  const ACICI = {
    async uygulama(ad) {
      const kendi = A.kisayollariOku(d.ayar().rehberKisayollar);
      let x = A.uygulamaCoz(ad, kendi, []);
      if (!x || x.tur === 'sistem') {
        if (!uygListe) { uygListe = A.baslatMenusu(); try { uygListe.push(...(await yardimci().cagir('apps', {}, 20000)).apps.filter((q) => q.name && q.id).map((q) => ({ ad: q.name, tur: 'appid', hedef: q.id }))); } catch { /* Başlat Menüsü kısayolları yeter */ } }
        x = A.uygulamaCoz(ad, kendi, uygListe) || A.pathtaBul(ad);
      }
      if (!x && A.programSitesi(ad)) return ACICI.url(A.programSitesi(ad)); // kurulu değilse tarayıcıdaki sürümü
      if (!x) throw new Error(`"${ad}" bulunamadı. Ayarlar → Ekran Rehberi kısayollarına ekleyebilirsin.`);
      const kok = process.env.SystemRoot || 'C:\\Windows';
      if (x.tur === 'url') return ACICI.url(x.hedef);
      if (x.tur === 'appid') { if (!/^[\w.!{}\\ ()+-]+$/.test(x.hedef)) throw new Error('Uygulama kimliği geçersiz.'); return baslat(path.win32.join(kok, 'explorer.exe'), [`shell:AppsFolder\\${x.hedef}`]); }
      if (x.tur === 'sistem') return baslat(x.hedef === 'explorer.exe' ? path.win32.join(kok, x.hedef) : path.win32.join(kok, 'System32', x.hedef));
      if (!fs.existsSync(x.hedef)) throw new Error(`Dosya yok: ${x.ad}`);
      return acYol(x.hedef);
    },
    async url(ham, tarayici = '') {
      const u = A.urlKontrol(ham); if (!u) throw new Error('Yalnızca güvenli https:// adresleri açılır.');
      const exe = (TARAYICI[tarayici] || []).flatMap((p) => [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((k) => path.win32.join(k, p))).find((p) => fs.existsSync(p));
      if (exe) baslat(exe, [u.href]); else await shell.openExternal(u.href);
    },
    async klasor(ad) { const p = A.klasorCoz(ad, (k) => app.getPath(k)); if (!p) throw new Error('Yalnızca kendi kullanıcı klasörlerin açılır.'); await acYol(p); }
  };

  /* ---------- Model isteği (komut planı ve fiş yeri aynı yolu kullanır) ---------- */
  async function modelIste(ay, komutMetni, sistem, coz) {
    const b = kare.getSize(); const k = b.width > 2560 ? kare.resize({ width: 2560, quality: 'best' }) : kare;
    ctrl = new AbortController(); const sure = setTimeout(() => ctrl && ctrl.abort(), 45000);
    try {
      return await A.planIste({
        komut: komutMetni, gorsel: { mime: 'image/jpeg', data: k.toJPEG(92).toString('base64') }, sistem, signal: ctrl.signal, ...(coz ? { coz } : {}),
        // Neon seçiliyse Rehber Helium ile çalışır (hız)
        modeller: [/^(?:models\/)?gemini-(?:4-)?neon(?:-|$)/i.test(String(ay.gmModel || '')) ? 'gemini-helium' : String(ay.gmModel || 'gemini-helium'), 'gemini-3.8-flash', 'gemini-3-flash-preview'],
        gonder: (m, body, signal) => d.istek(`${API}${encodeURIComponent(m.replace(/^models\//, ''))}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': String(ay.gmKey) }, body: JSON.stringify(body), signal })
      });
    } finally { clearTimeout(sure); }
  }
  // Rehber açıkken kullanıcı başka pencereye geçmiş olabilir: kendi pencerelerimiz dışında en üstteki alınır
  async function aktifBul() {
    try { const l = await yardimci().cagir('windows'); const en = (l.windows || []).find((x) => x && x.pid !== process.pid && !x.min && !/^(program manager|windows input experience)$/i.test(x.title)); if (en) aktif = en; } catch (err) { if (!win32) throw err; }
  }

  /* ---------- Komut akışı ---------- */
  // Copilot PRO'nun kendi düğmelerine ait söz ("hızı yavaşa al", "ayarları aç") ana pencerede çalışır ve çubuk kapanır; masaüstü sözlüğü ve model denenmez.
  // Kullanıcının kendi kısayol adı ve "ekrandaki faturayı işle" ailesi önce gelir
  function uygulamaya(s) {
    if (typeof d.uygulama !== 'function' || A.kisayolKomut(s, A.kisayollariOku(d.ayar().rehberKisayollar)) || A.belgeKomutu(s)) return false;
    if (!UYG.uygulamanin(s, { masaustu: A.masaustuSozu, uyandirildi, serit: typeof d.serit === 'function' && !!d.serit() })) return false;
    kapat(); d.uygulama(s); return true;
  }
  async function komut(ham) {
    const s = uyandirmayiAt(String(ham || '').replace(/\s+/g, ' ').trim()).slice(0, 500); // "Hey Copilot, Excel'i aç" → "Excel'i aç"
    if (!s || !canli()) return;
    if (durum === 'onizleme') { if (A.onayMi(s) || (bekleyen && bekleyen.devam && A.devamMi(s))) return onayla(bekleyen && bekleyen.no); if (A.iptalMi(s)) return kapat(); return; }
    if (durum === 'dusunuyor' || durum === 'yurutuyor') { if (A.iptalMi(s)) kapat(); return; }
    if (uygulamaya(s)) return;
    if (A.iptalMi(s)) return kapat();
    if (A.onayMi(s)) return;
    const no = nesil; const gecerli = () => no === nesil && canli();
    try {
      const y = A.komutYasak(s); if (y) throw new Error(y);
      const belge = typeof d.belge === 'function' ? A.belgeKomutu(s) : null;
      if (belge) { kapat(); d.belge({ ...belge, komut: s }); return; } // görüntüyü ana pencere alır; katman görüntüye girmesin diye önce kapanır
      let plan = A.kisayolKomut(s, A.kisayollariOku(d.ayar().rehberKisayollar)) || A.hizliKomut(s) || A.yerelKomut(s); // yerel sözlük: ağ ve ekran görüntüsü yok
      gec('dusunuyor', { komut: s, cizim: [], yerel: !!plan });
      if (!plan || plan.adimlar.some((a) => !a.eylem.startsWith('open_'))) { // site ve uygulama açmak öndeki pencereyi beklemez
        await fokusSoz; if (!gecerli()) return;
        await aktifBul(); if (!gecerli()) return;
      }
      const ay = d.ayar(); let profil = A.profilBul(ay.rehberProfil, aktif);
      if (!plan) {
        if (!ay.gmKey) throw new Error('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.');
        kare = await yakala(); if (!gecerli()) return;
        plan = await modelIste(ay, s, A.istem(profil, aktif, d.dilKurali ? d.dilKurali() : ''));
        if (!gecerli()) return;
      }
      const cizim = plan.adimlar.filter((a) => a.kutu).map((a) => ({ ...A.kutuDip(a.kutu, ekran), sekil: a.eylem === 'highlight' ? a.sekil : 'kutu', etiket: a.etiket, hedef: a.eylem !== 'highlight' }));
      const ek = { cizim, mesaj: plan.mesaj, profil: A.PROFILLER[profil].ad };
      const kap = A.kapi(plan, s);
      if (kap.karar === 'yasak') throw new Error(kap.neden);
      if (!plan.adimlar.length) return gec('bitti', { ...ek, mesaj: plan.mesaj || 'Ekranda bunu bulamadım.' });
      if (kap.karar === 'onay') { bekleyen = { no: ++nesil, plan, komut: s, an: Date.now() }; gec('onizleme', { ...ek, no: bekleyen.no, maddeler: A.ozet(plan) }); w.focus(); return; }
      await calistir(plan, s, false, ek);
    } catch (err) { if (gecerli()) gec('bitti', { hata: err.name === 'AbortError' ? 'Zaman aşımı; yeniden dene.' : err.message, cizim: [] }); }
  }
  async function onayla(no) {
    const b = bekleyen;
    if (durum !== 'onizleme' || !b || b.no !== no || Date.now() - b.an < 400) return; // önizleme görülmeden gelen Enter onay sayılmaz
    bekleyen = null; const n = nesil;
    try { if (b.devam) return await fisGoster(); await calistir(b.plan, b.komut, true, {}, b.fis ? () => fisYazildi(b) : null); } catch (err) { if (n === nesil && canli()) gec('bitti', { hata: err.message, cizim: [] }); }
  }
  async function calistir(plan, s, onayli, ek, son = null) {
    const no = nesil; const iptal = () => no !== nesil || !canli();
    const yalnizGoster = plan.adimlar.every((a) => a.eylem === 'highlight');
    if (!yalnizGoster) {
      gec('yurutuyor', { ...ek, toplam: plan.adimlar.length }); tikGec(true); w.setFocusable(false); // çubuk odağı ve tıklamayı kapmasın
      await A.yurut(plan, { komut: s, onayli, ekran, iptal, win: (op, v, ms) => yardimci().cagir(op, v, ms), kendiPid: [process.pid], aktif, ac: ACICI, ekranAyni, yapistir, ilerle: (i) => yolla({ adim: i + 1 }) }).finally(() => { if (!iptal()) { w.setFocusable(true); w.setAlwaysOnTop(true, 'screen-saver'); } });
      if (iptal()) return;
      if (son) return son();
    }
    gec('bitti', { ...ek, cizim: yalnizGoster ? ek.cizim : [], tamam: !yalnizGoster });
    if (!yalnizGoster) { await bekle(1500); if (!iptal() && durum === 'bitti') kapat(); }
  }

  /* ---------- Fişi ekranda göster / doldur ----------
   * Fiş ana pencereden gelir ve index.js'te fatura kilidinden yeniden geçer. Ana pencere bu sürede gizlenir ki hedefin üstünü kapatmasın.
   * Akış: ekrana bak → satırların yerini işaretle → onay → doldur. Kaydet düğmesine hiçbir zaman basılmaz. */
  async function yapistir(metin) { d.electron.clipboard.writeText(metin); await yardimci().cagir('chord', { v: [0x11, 0x56] }); await bekle(400); } // fiş panoda kalır: Excel gecikirse yanlış içerik yapışmasın
  function fisAc(veri) {
    if (!win32) throw new Error('Ekranda doldurma yalnızca Windows’ta çalışır.');
    kapat(); if (typeof d.anaPencere === 'function') d.anaPencere(true);
    ac(); fis = veri; fisSira = 0; return true;
  }
  async function fisGoster() {
    const no = nesil; const f = fis; const gecerli = () => no === nesil && canli() && fis === f;
    try {
      gec('dusunuyor', { komut: 'Fişin yazılacağı hücreler aranıyor', cizim: [] });
      await fokusSoz; if (!gecerli()) return;
      await aktifBul(); if (!gecerli()) return;
      if (!aktif) throw new Error('Açık pencere bulunamadı; önce Excel’i ya da muhasebe programını aç.');
      const ay = d.ayar(); if (!ay.gmKey) throw new Error('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.');
      kare = await yakala(); if (!gecerli()) return;
      const yer = await modelIste(ay, FIS.metin(f, fisSira), FIS.istem(aktif), FIS.yerCoz); if (!gecerli()) return;
      const p = FIS.plan(f, yer, aktif, fisSira); const cizim = p.isaretler.map((x) => ({ ...A.kutuDip(x.kutu, ekran), sekil: 'kutu', etiket: x.etiket, hedef: true, yan: true }));
      if (!p.adimlar.length) throw new Error(p.mesaj);
      bekleyen = { no: ++nesil, plan: { mesaj: '', adimlar: p.adimlar }, komut: '', an: Date.now(), fis: f, sonraki: p.sonraki };
      gec('onizleme', { cizim, mesaj: p.mesaj, profil: aktif.title ? aktif.title.slice(0, 40) : '', no: bekleyen.no, maddeler: p.maddeler, onayMetni: 'Doldur (Enter)' }); w.focus();
    } catch (err) { if (gecerli()) gec('bitti', { hata: err.name === 'AbortError' ? 'Zaman aşımı; yeniden dene.' : err.message, cizim: [] }); }
  }
  async function fisYazildi(b) {
    const no = nesil; const l = b.fis.satirlar;
    if (b.sonraki < l.length) { // form ekranı: kalan satırlar için kullanıcı programda yeni satırı açar
      fisSira = b.sonraki; bekleyen = { no: ++nesil, devam: true, an: Date.now() };
      gec('onizleme', { cizim: [], mesaj: `${b.sonraki}/${l.length} satır yazıldı. Satırı programda onayla, yeni boş satır açılınca devam et.`, no: bekleyen.no, maddeler: l.slice(b.sonraki, b.sonraki + 8).map(FIS.satirYaz), onayMetni: 'Sıradaki satır (Enter)' }); w.focus(); return;
    }
    gec('bitti', { cizim: [], tamam: true, mesaj: `Fiş yazıldı. Toplam borç ve alacak ${b.fis.borc.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} TL. Kontrol edip kaydetmeyi sen yap.` });
    await bekle(4000); if (no === nesil && durum === 'bitti') kapat();
  }

  /* ---------- IPC: yalnız rehber penceresinden ---------- */
  ipcMain.on('rehber-hazir', (e) => { if (benim(e)) { const a = d.ayar(); const soz = hazirSoz; hazirSoz = ''; yolla({ durum, basla: true, dgKey: String(a.dgKey || ''), altDolu: altDolu(), ...(fis || soz ? { sessiz: true } : {}), ...(uyandirildi ? { uyandirma: true } : {}) }); if (fis) fisGoster(); else if (soz) komut(soz); } });
  ipcMain.on('rehber-komut', (e, s) => { if (benim(e) && typeof s === 'string') komut(s); });
  ipcMain.on('rehber-onay', (e, no) => { if (benim(e)) onayla(no); });
  ipcMain.on('rehber-iptal', (e) => { if (benim(e)) kapat(); });
  ipcMain.on('rehber-dinle', (e) => { if (benim(e) && durum === 'bitti') { nesil++; gec('dinliyor', { cizim: [] }); } });
  ipcMain.on('rehber-fare', (e, ustunde) => { if (benim(e) && durum !== 'yurutuyor') tikGec(!ustunde); });

  return { ac, uyan, birak, kapat, gizlilik, komut, onayla, fis: fisAc, durum: () => durum, pencere: () => w };
}
module.exports = { olustur };
