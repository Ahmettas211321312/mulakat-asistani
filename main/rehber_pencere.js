'use strict';
/* ============================================================
 * Copilot PRO — Sesli Masaüstü Kontrolü & Ekran Rehberi (ana süreç oturumu)
 * Canlı mülakat hattından ayrıdır: kendi penceresi, kendi ses soketi, kendi Gemini isteği vardır.
 * Durumlar: kapali → dinliyor → dusunuyor → (onizleme → yurutuyor) → bitti.  Esc her durumda kapali'ya döner.
 * d: { electron:{BrowserWindow,ipcMain,screen,desktopCapturer,globalShortcut,shell,app,clipboard}, kok, istek(url,init), ayar(), korumali(), dilKurali(), spawnFn?,
 *      belge?(istek): "ekrandaki faturayı işle" komutunu ana pencereye devreder, uygulama?(soz, { no }): Copilot PRO'nun kendi komutunu ana pencereye devreder,
 *      anaPencere?(gizle), serit?(): açık Göz Teması şeridinin yeri,
 *      degisti?(durum, { kisayol }): "Hey Copilot" nöbeti rehber çalışırken susar }
 * Kapsam: çubuğa söylenen ve yazılan her söz varsayılan olarak Copilot PRO'nundur ve ana pencereye gider. Bilgisayara dokunan her yol (yardımcı süreç, ekran
 * görüntüsü, model, açma, tıklama, tuş) "yetki" ister; yetkiyi yalnız "Windows ..." diye başlayan söz ya da fiş kartının düğmesi verir ve iş bitince düşer.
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
  let w = null; let durum = 'kapali'; let nesil = 0; let ekran = null; let aktif = null; let yar = null; let ctrl = null; let bekleyen = null; let kare = null; let uygListe = null; let acildi = Promise.resolve(); let fis = null; let fisSira = 0; let uyandirildi = false; let hazirSoz = '';
  let yetki = false; let acilis = 0; let yarim = ''; let secimde = false; let sonucCoz = null; // yarim: bağlaçla biten, devamı beklenen söz · secimde: ana penceredeki seçim kartı yanıt bekliyor
  const YETKISIZ = 'Bilgisayar komutunun başına "Windows" de. Örnek: "Windows, Excel’i aç".';
  const yetkiGerek = () => { if (!yetki) throw new Error(YETKISIZ); };
  const canli = () => !!w && !w.isDestroyed();
  const yolla = (o) => { if (canli()) w.webContents.send('rehber-durum', o); };
  const durumAl = (yeni) => { if (yeni === 'kapali' || yeni === 'dinliyor' || yeni === 'bitti') yetki = false; if (yeni === durum) return; durum = yeni; if (d.degisti) d.degisti(yeni, { kisayol: !uyandirildi }); };
  const sonucVer = (r) => { const f = sonucCoz; sonucCoz = null; if (f) f(r); }; // windows() çağrısının sözü: { ok, mesaj, devir } · devir: iş başka bir akışa verildi, henüz bitmedi
  const gec = (yeni, ek = {}, yapilmadi = false) => { durumAl(yeni); if (yeni === 'bitti') sonucVer(ek.hata || yapilmadi ? { ok: false, mesaj: ek.hata || ek.mesaj } : { ok: true, mesaj: ek.mesaj || '' }); yolla({ durum: yeni, ...ek }); };
  const benim = (e) => canli() && e.sender === w.webContents;
  const tikGec = (gecsin) => { if (canli()) w.setIgnoreMouseEvents(gecsin, { forward: true }); };

  function yardimci() {
    yetkiGerek();
    if (!win32) throw new Error('Masaüstü kontrolü yalnızca Windows’ta çalışır.');
    if (!yar || !yar.canli()) yar = A.yardimciBaslat(d.spawnFn ? { spawnFn: d.spawnFn } : {});
    return yar;
  }

  /* ---------- Aç / kapat ---------- */
  function ac() {
    if (canli()) return kapat();
    nesil++; acilis++; const no = nesil;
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
    // Açılırken bilgisayara hiçbir şey sorulmaz: kullanıcının penceresi, yetkili komut gelince bulunur (aktifBul)
    acildi = new Promise((coz) => { w.once('ready-to-show', () => { coz(); if (no !== nesil || !canli()) return; w.setBounds(g.bounds); w.showInactive(); if (durum !== 'yurutuyor') w.focus(); }); });
    w.loadFile(path.join(d.kok, 'rehber.html')).catch(() => kapat());
    return true;
  }
  // "Hey Copilot": kapalıysa açılır, sonuç ekranındaysa yeni komut dinler; iş üstündeyken dokunulmaz. Söz gelmezse kendiliğinden kapanır.
  // soz: yalnız "Windows ..." diye başlıyorsa komut sayılır; ön eksiz söz buradan geçmez, çubuk boş açılıp dinler
  function uyan(soz = '') {
    const hazir = UYG.windowsSozu(soz) ? soz : '';
    if (!canli()) { uyandirildi = true; ac(); hazirSoz = hazir; return true; }
    if (durum !== 'bitti') return false;
    nesil++; acilis++; uyandirildi = true; gec('dinliyor', { cizim: [], uyandirma: true }); if (hazir) komut(hazir); return true;
  }
  // Ana pencereden gelen bilgisayar komutu: ön ek burada yeniden denetlenir. Dönen söz, işin gerçek sonucuyla çözülür: { ok, mesaj }
  function windows(soz) {
    const s = String(soz === null || soz === undefined ? '' : soz).slice(0, 500);
    if (!UYG.windowsSozu(s)) return Promise.resolve({ ok: false, mesaj: YETKISIZ });
    if (canli() && durum !== 'dinliyor' && durum !== 'bitti') return Promise.resolve({ ok: false, mesaj: 'Ekran Rehberi başka bir iş yapıyor; bitince yeniden söyle.' });
    sonucVer({ ok: false, mesaj: 'Araya yeni bir bilgisayar komutu girdi.' }); const sonuc = new Promise((coz) => { sonucCoz = coz; });
    if (canli()) { nesil++; yarim = ''; secimde = false; komut(s); } else { uyandirildi = true; ac(); hazirSoz = s; } return sonuc;
  }
  // Komut ana pencerede çalıştıysa aynı sözü (zorla: seçimin yanıtını) bekleyen çubuk kapanır
  function birak(zorla = false) { if (canli() && (uyandirildi || zorla) && durum === 'dinliyor') kapat(); }
  function kapat() {
    const fisVardi = !!fis; fis = null; nesil++; uyandirildi = false; hazirSoz = ''; yarim = ''; secimde = false; durumAl('kapali'); sonucVer({ ok: false, mesaj: 'Bilgisayar komutundan vazgeçildi.' }); bekleyen = null; kare = null;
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
    yetkiGerek();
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
    yetkiGerek();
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
  // Ön eksiz söz Copilot PRO'nundur: ana pencerede çalışır; anlaşılmasa da bilgisayara, ekran görüntüsüne ve modele düşmez.
  // Ana süreç burada yalnız çubuğun açık kalıp kalmayacağına karar verir: iş belliyse kapanır; seçim, devam ya da düzeltme gerekiyorsa dinlemeyi sürdürür
  function uygulamaya(s) {
    const ek = { no: acilis }; const belge = typeof d.belge === 'function' ? A.belgeKomutu(s) : null;
    // Görüntüyü ana pencere alır; katman görüntüye girmesin diye önce kapanır. "... ve Excel'e yaz" başka programa dokunur: ön eksiz yapılmaz, yalnız istendiği bildirilir
    if (belge) { kapat(); d.belge({ ...belge, komut: s, ...(belge.doldur ? { doldur: false, doldurIstendi: true } : {}) }); return; }
    if (!uyandirildi && A.iptalMi(s)) { kapat(); return; } // kısayolla açılan çubukta "kapat" ve "iptal" çubuğundur
    if (typeof d.uygulama !== 'function') { gec('bitti', { hata: YETKISIZ, cizim: [] }); return; }
    const r = UYG.anla(s, { ortam: 'masaustu' });
    if (r.karar === 'yarim') { yarim = s; surdur('Devamını söyle...'); return; }
    if (r.karar === 'sec') { secimde = ek.acik = true; surdur(`Hangisi? ${r.secenekler.map((x, i) => `${i + 1} · ${x.ad}`).join('  ')}`); } else if (r.karar === 'sor') { ek.acik = true; surdur(A.masaustuSozu(s) ? `Bu bir bilgisayar işi: "Windows, ${s.replace(/[.!?]+$/, '').slice(0, 60)}" de.` : r.mesaj, true); } else kapat();
    d.uygulama(s, ek);
  }
  function surdur(bilgi, uyari = false) { if (durum !== 'dinliyor') gec('dinliyor', { cizim: [] }); yolla({ bilgi, uyar: uyari }); }
  // Çubuk 8 sn söz duymadı. "Not al ... ve" gibi yazdırılan ama devamı gelmeyen not, sondaki bağlaç atılarak kaydedilir; başka hiçbir yarım komut çalışmaz
  function sureDoldu() {
    const s = yarim.trim(); const not = !!s && !!UYG.anla(s, { ortam: 'masaustu' }).bekletilen; const no = acilis; kapat();
    if (not && typeof d.uygulama === 'function') d.uygulama(s.slice(0, s.lastIndexOf(' ')), { no });
  }
  const yerelPlan = (s) => A.kisayolKomut(s, A.kisayollariOku(d.ayar().rehberKisayollar)) || A.hizliKomut(s) || A.yerelKomut(s); // yerel sözlük: ağ ve ekran görüntüsü yok
  async function komut(ham) {
    const s = uyandirmayiAt(String(ham || '').replace(/\s+/g, ' ').trim()).slice(0, 500); // "Hey Copilot, Excel'i aç" → "Excel'i aç"
    if (!s || !canli()) return;
    if (durum === 'onizleme') { if (A.onayMi(s) || (bekleyen && bekleyen.devam && A.devamMi(s))) return onayla(bekleyen && bekleyen.no); if (A.iptalMi(s)) return kapat(); return; }
    if (durum === 'dusunuyor' || durum === 'yurutuyor') { if (A.iptalMi(s)) kapat(); return; }
    if (secimde) { d.uygulama(s, { no: acilis }); return; } // 8 sn'lik seçim: yanıtı ana penceredeki kart değerlendirir
    const soz = `${yarim} ${s}`.trim(); yarim = ''; const is = UYG.windowsSozu(soz);
    if (is === null) uygulamaya(soz); else await bilgisayarda(soz, is);
  }
  // Başında "Windows" olan söz. soz: ön ekiyle, s: ön eksiz
  async function bilgisayarda(soz, s) {
    const c = UYG.coz(soz); if (!s || (c && c.yarim)) { yarim = soz; surdur(s ? 'Devamını söyle...' : 'Windows komutunu söyle: "Excel’i aç".'); return; }
    // Birden çok adım ya da uygulamanın kendi işi ("Windows, fişi doldur"): sırayı ana pencere yürütür, bilgisayar adımları buraya tek tek ve ön ekiyle döner
    if (c && c.adimlar && (c.adimlar.length > 1 || c.adimlar[0].id !== 'windows') && typeof d.uygulama === 'function') { const ek = { no: acilis }; kapat(); d.uygulama(soz, ek); return; }
    const no = nesil; const gecerli = () => no === nesil && canli();
    try {
      const y = A.komutYasak(s); if (y) throw new Error(y);
      const belge = typeof d.belge === 'function' ? A.belgeKomutu(s) : null;
      if (belge) { sonucVer({ ok: true, mesaj: '', devir: true }); kapat(); d.belge({ ...belge, komut: s }); return; }
      let plan = yerelPlan(s);
      // Ön ek yalnız kendi parçasını yetkilendirir: "Windows, Excel'i aç ve Word'ü aç" sözünde ikinci parça ayrıca "Windows" ister
      const p = UYG.windowsDevami(soz, (x) => !!yerelPlan(x)); if (p && (!plan || (yerelPlan(p.ilk) && yerelPlan(p.devam)))) throw new Error(`"${p.devam.slice(0, 60)}" için de başına "Windows" de. Hiçbir adım çalıştırılmadı.`);
      gec('dusunuyor', { komut: soz, cizim: [], yerel: !!plan }); yetki = true;
      if (!plan || plan.adimlar.some((a) => !a.eylem.startsWith('open_'))) { // site ve uygulama açmak öndeki pencereyi beklemez
        await Promise.race([acildi, bekle(1500)]); if (!gecerli()) return;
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
      if (!plan.adimlar.length) return gec('bitti', { ...ek, mesaj: plan.mesaj || 'Ekranda bunu bulamadım.' }, true); // hiçbir adım yok: ekranda açıklama okunur ama iş yapılmamıştır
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
    yetkiGerek(); const no = nesil; const iptal = () => no !== nesil || !canli();
    const yalnizGoster = plan.adimlar.every((a) => a.eylem === 'highlight');
    if (!yalnizGoster) {
      gec('yurutuyor', { ...ek, toplam: plan.adimlar.length }); tikGec(true); w.setFocusable(false); // çubuk odağı ve tıklamayı kapmasın
      await A.yurut(plan, { komut: s, onayli, ekran, iptal, yetkili: () => yetki, win: (op, v, ms) => yardimci().cagir(op, v, ms), kendiPid: [process.pid], aktif, ac: ACICI, ekranAyni, yapistir, ilerle: (i) => yolla({ adim: i + 1 }) }).finally(() => { if (!iptal()) { w.setFocusable(true); w.setAlwaysOnTop(true, 'screen-saver'); } });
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
    ac(); fis = veri; fisSira = 0; yetki = true; return true; // kartın düğmesi ya da "Windows, fişi doldur" (index.js denetler)
  }
  async function fisGoster() {
    const no = nesil; const f = fis; const gecerli = () => no === nesil && canli() && fis === f;
    try {
      gec('dusunuyor', { komut: 'Fişin yazılacağı hücreler aranıyor', cizim: [] });
      await Promise.race([acildi, bekle(1500)]); if (!gecerli()) return;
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
  ipcMain.on('rehber-iptal', (e, neden) => { if (benim(e)) { if (neden === 'sure') sureDoldu(); else kapat(); } });
  ipcMain.on('rehber-dinle', (e) => { if (benim(e) && durum === 'bitti') { nesil++; acilis++; gec('dinliyor', { cizim: [] }); } });
  ipcMain.on('rehber-fare', (e, ustunde) => { if (benim(e) && durum !== 'yurutuyor') tikGec(!ustunde); });

  return { ac, uyan, windows, birak, kapat, gizlilik, komut, onayla, fis: fisAc, durum: () => durum, pencere: () => w };
}
module.exports = { olustur };
