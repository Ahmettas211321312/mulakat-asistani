'use strict';
/* ============================================================
 * Copilot PRO — Sesli Masaüstü Kontrolü & Ekran Rehberi (ana süreç oturumu)
 * Canlı mülakat hattından ayrıdır: kendi penceresi, kendi ses soketi, kendi Gemini isteği vardır.
 * Durumlar: kapali → dinliyor → dusunuyor → (onizleme → yurutuyor) → bitti.  Esc her durumda kapali'ya döner.
 * d: { electron:{BrowserWindow,ipcMain,screen,desktopCapturer,globalShortcut,shell,app}, kok, istek(url,init), ayar(), korumali(), dilKurali(), spawnFn? }
 * ============================================================ */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const A = require('./desktop_agent.js');

const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
const TARAYICI = { chrome: ['Google\\Chrome\\Application\\chrome.exe'], edge: ['Microsoft\\Edge\\Application\\msedge.exe'], firefox: ['Mozilla Firefox\\firefox.exe'] };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

function olustur(d) {
  const { BrowserWindow, ipcMain, screen, desktopCapturer, globalShortcut, shell, app } = d.electron;
  const win32 = d.win32 !== undefined ? d.win32 : process.platform === 'win32';
  let w = null; let durum = 'kapali'; let nesil = 0; let ekran = null; let aktif = null; let yar = null; let ctrl = null; let bekleyen = null; let kare = null; let uygListe = null; let fokusSoz = Promise.resolve();
  const canli = () => !!w && !w.isDestroyed();
  const yolla = (o) => { if (canli()) w.webContents.send('rehber-durum', o); };
  const gec = (yeni, ek = {}) => { durum = yeni; yolla({ durum: yeni, ...ek }); };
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
    durum = 'dinliyor'; aktif = null; bekleyen = null;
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
  function kapat() {
    nesil++; durum = 'kapali'; bekleyen = null; kare = null;
    if (ctrl) { ctrl.abort(); ctrl = null; }
    if (yar) { yar.oldur(); yar = null; } // yürüyen tuş/fare işlemi de anında kesilir
    try { globalShortcut.unregister('Escape'); } catch { /* yoksay */ }
    if (canli()) { const x = w; w = null; x.destroy(); }
    return true;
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

  /* ---------- Komut akışı ---------- */
  async function komut(ham) {
    const s = String(ham || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!s || !canli()) return;
    if (durum === 'onizleme') { if (A.onayMi(s)) return onayla(bekleyen && bekleyen.no); if (A.iptalMi(s)) return kapat(); return; }
    if (durum === 'dusunuyor' || durum === 'yurutuyor') { if (A.iptalMi(s)) kapat(); return; }
    if (A.iptalMi(s)) return kapat();
    if (A.onayMi(s)) return;
    const no = nesil; const gecerli = () => no === nesil && canli();
    try {
      const y = A.komutYasak(s); if (y) throw new Error(y);
      gec('dusunuyor', { komut: s, cizim: [] });
      await fokusSoz; if (!gecerli()) return;
      // Rehber açıkken kullanıcı başka pencereye geçmiş olabilir: kendi pencerelerimiz dışında en üstteki alınır
      try { const l = await yardimci().cagir('windows'); const en = (l.windows || []).find((x) => x && x.pid !== process.pid && !x.min && !/^(program manager|windows input experience)$/i.test(x.title)); if (en) aktif = en; } catch (err) { if (!win32) throw err; }
      if (!gecerli()) return;
      let plan = A.yerelKomut(s); const ay = d.ayar(); let profil = A.profilBul(ay.rehberProfil, aktif);
      if (!plan) {
        if (!ay.gmKey) throw new Error('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.');
        kare = await yakala(); if (!gecerli()) return;
        const b = kare.getSize(); const k = b.width > 2560 ? kare.resize({ width: 2560, quality: 'best' }) : kare;
        ctrl = new AbortController(); const sure = setTimeout(() => ctrl && ctrl.abort(), 45000);
        try {
          plan = await A.planIste({
            komut: s, gorsel: { mime: 'image/jpeg', data: k.toJPEG(92).toString('base64') }, sistem: A.istem(profil, aktif, d.dilKurali ? d.dilKurali() : ''), signal: ctrl.signal,
            // Neon seçiliyse Rehber Helium ile çalışır (hız)
            modeller: [/^(?:models\/)?gemini-(?:4-)?neon(?:-|$)/i.test(String(ay.gmModel || '')) ? 'gemini-helium' : String(ay.gmModel || 'gemini-helium'), 'gemini-3.8-flash', 'gemini-3-flash-preview'],
            gonder: (m, body, signal) => d.istek(`${API}${encodeURIComponent(m.replace(/^models\//, ''))}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': String(ay.gmKey) }, body: JSON.stringify(body), signal })
          });
        } finally { clearTimeout(sure); }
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
    try { await calistir(b.plan, b.komut, true, {}); } catch (err) { if (n === nesil && canli()) gec('bitti', { hata: err.message, cizim: [] }); }
  }
  async function calistir(plan, s, onayli, ek) {
    const no = nesil; const iptal = () => no !== nesil || !canli();
    const yalnizGoster = plan.adimlar.every((a) => a.eylem === 'highlight');
    if (!yalnizGoster) {
      gec('yurutuyor', { ...ek, toplam: plan.adimlar.length }); tikGec(true); w.setFocusable(false); // çubuk odağı ve tıklamayı kapmasın
      await A.yurut(plan, { komut: s, onayli, ekran, iptal, win: (op, v, ms) => yardimci().cagir(op, v, ms), kendiPid: [process.pid], aktif, ac: ACICI, ekranAyni, ilerle: (i) => yolla({ adim: i + 1 }) }).finally(() => { if (!iptal()) { w.setFocusable(true); w.setAlwaysOnTop(true, 'screen-saver'); } });
      if (iptal()) return;
    }
    gec('bitti', { ...ek, cizim: yalnizGoster ? ek.cizim : [], tamam: !yalnizGoster });
    if (!yalnizGoster) { await bekle(1500); if (!iptal() && durum === 'bitti') kapat(); }
  }

  /* ---------- IPC: yalnız rehber penceresinden ---------- */
  ipcMain.on('rehber-hazir', (e) => { if (benim(e)) { const a = d.ayar(); yolla({ durum, basla: true, dgKey: String(a.dgKey || '') }); } });
  ipcMain.on('rehber-komut', (e, s) => { if (benim(e) && typeof s === 'string') komut(s); });
  ipcMain.on('rehber-onay', (e, no) => { if (benim(e)) onayla(no); });
  ipcMain.on('rehber-iptal', (e) => { if (benim(e)) kapat(); });
  ipcMain.on('rehber-dinle', (e) => { if (benim(e) && durum === 'bitti') { nesil++; gec('dinliyor', { cizim: [] }); } });
  ipcMain.on('rehber-fare', (e, ustunde) => { if (benim(e) && durum !== 'yurutuyor') tikGec(!ustunde); });

  return { ac, kapat, gizlilik, komut, onayla, durum: () => durum, pencere: () => w };
}
module.exports = { olustur };
