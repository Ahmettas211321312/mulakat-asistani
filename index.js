'use strict';
/* ============================================================
 * Copilot PRO — Ana süreç (Electron main)
 * Katmanlar: Sabitler → Kalıcı DB → Pencere yardımcıları → IPC
 *            → LLM ağ köprüsü → Medya izni → Kısayollar → Yaşam döngüsü
 * ============================================================ */
const {
  app, BrowserWindow, globalShortcut, desktopCapturer, session, ipcMain, screen, clipboard, net, powerSaveBlocker, safeStorage, utilityProcess, Notification, shell
} = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const dns = require('dns');
const { Readable } = require('stream');
const webtext = require('./webtext');

// Arka planda / pencere örtülüyken zamanlayıcıların yavaşlamasını engelle (endpointing & fallback doğruluğu için kritik)
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// userData sabit: geliştirme (npm start), kurulum paketi ve `npm run eval` aynı şifreleme anahtarını kullanır
// (Windows'ta safeStorage anahtarı userData içindeki "Local State" dosyasında, DPAPI ile korunur)
try {
  if (typeof app.setPath === 'function') app.setPath('userData', path.join(app.getPath('appData'), 'mulakat-asistani'));
} catch (err) {
  console.warn('[App] userData ayarlanamadı:', err && err.message);
}

// Windows bildirimi yalnız Başlat menüsü kısayolundaki kimlikle gösterir; kurulum paketi oraya package.json build.appId değerini yazar
if (process.platform === 'win32' && app.isPackaged && typeof app.setAppUserModelId === 'function') app.setAppUserModelId('com.ahmet.copilotpro');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

/* ============================================================
 * Sabitler
 * ============================================================ */
const DEFAULT_SIZE = { width: 460, height: 620 };
const CAM_SIZE = { maxWidth: 840, height: 350 };
const MIN_SIZE = { width: 320, height: 240 };
const GOZ_SIZE = { width: 640, height: 120 }; // Göz Teması: ekranın altındaki ince şerit
const GOZ_MAX_YUKSEKLIK = 240;                 // cevap sığmazsa şerit en çok buraya kadar yükselir (renderer/gozmodu.js ister)
const GOZ_ALT_BOSLUK = 8;                      // şerit ile görev çubuğu arasındaki boşluk (px)
const MIN_OPACITY = 0.35;
const SCREENSHOT_MAX = { width: 1440, height: 900 };
const LLM_HOST = 'generativelanguage.googleapis.com';
const LLM_ORIGIN = `https://${LLM_HOST}`;

/* ============================================================
 * Kalıcı DB  (şema değişmedi — mevcut database.json %100 uyumlu)
 * - Bellek önbelleği + birleştirilmiş (coalesced) asenkron yazma
 * - Atomik yazım: tmp → rename (Windows kilitlerine karşı tekrar dener)
 * - Yedek: diske son başarıyla yazılmış (doğrulanmış) içerik yazılır
 * - Kapanışta senkron son yazım; kapanış SONRASI gelen renderer
 *   yazımları da artık kaybolmaz (anında senkron yazılır)
 * ============================================================ */
const dbDir = path.join(app.getPath('appData'), 'CopilotPRO-Data');
const dbFile = path.join(dbDir, 'database.json');
const dbBakFile = path.join(dbDir, 'database.bak.json');
const dbTmpFile = path.join(dbDir, 'database.tmp.json');
const dbBakTmpFile = path.join(dbDir, 'database.bak.tmp.json');
const dbSyncTmpFile = path.join(dbDir, 'database.sync.tmp.json');

const WRITE_DEBOUNCE_MS = 150;
const WRITE_RETRY_MS = 1000;
const BACKUP_INTERVAL_MS = 5 * 60 * 1000;

let dbCache = null;
let dbReadBlocked = false;
let writeFailed = false;
let writeTask = null;
let lastGoodJson = null;
let writeTimer = null;
let dirty = false;
let writing = false;
let lastBackupAt = 0;
let shuttingDown = false;
let asyncWriteInFlight = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * API anahtarları (gmKey, dgKey) diskte Windows hesabına bağlı şifreli tutulur (safeStorage/DPAPI):
 * database.json → gmKeyEnc / dgKeyEnc. Renderer her zamanki gibi düz gmKey/dgKey görür (yalnızca bellekte).
 * Şifreleme yapılamazsa anahtar yalnızca oturum belleğinde kalır.
 */
const { kasaKur, SECRET_KEYS } = require('./main/anahtar_kasasi');
const kasa = kasaKur({ safeStorage, readDB: () => readDB(), degisti: () => scheduleWrite(0) });
const { encryptSecrets, decryptedView } = kasa;

const V = require('./renderer/veri');
V.protectLogs(console, kasa.keys);
function diskJson(db) {
  const keys = kasa.keys();
  // İkinci savunma katmanı. İç içe anahtar alanları da yazılmaz.
  return JSON.stringify(db, (k, val) => {
    if (/^(gmKey|dgKey|apiKey|authorization|password|secret|token)$/i.test(k)) return undefined;
    if (typeof val !== 'string' || /^(dgKeyEnc|gmKeyEnc)$/.test(k)) return val;
    return V.redact(val, keys);
  });
}
// Masraf kaydı binlerce fiş olabilir. Mülakatta her cevap kaydı bütün veritabanını yazar: değişmemiş şirketin metni yeniden üretilmez,
// değişeni de fiş fiş üretilip arada ses ve akış iletilerine sıra verilir. Anahtar değişirse (gizleme listesi) metin tazelenir
const masrafMetni = new WeakMap();
async function masrafJson(data, soluk) {
  const imza = kasa.keys().join('\n'); const eski = isPlainObject(data) && masrafMetni.get(data); if (eski && eski.imza === imza) return eski.metin;
  if (!isPlainObject(data)) return diskJson(data);
  const alan = [];
  for (const [k, v] of Object.entries(data)) {
    if (!Array.isArray(v)) { const item = diskJson({ [k]: v }); if (item !== '{}') alan.push(item.slice(1, -1)); continue; }
    const l = []; for (const x of v) { l.push(diskJson(x) || 'null'); await soluk(); } alan.push(`${JSON.stringify(k)}:[${l.join(',')}]`);
  }
  const metin = `{${alan.join(',')}}`; masrafMetni.set(data, { imza, metin }); return metin;
}
// Güncellemeler üst düzey alanları değiştirir. Anlık kopya alınarak büyük şirket
// arşivleri arasında ana sürecin ses/akış IPC mesajlarına sıra verilir.
async function serializeSnapshot(db) {
  const parts = [];
  let sliceStart = Date.now();
  const pair = (key, value) => JSON.stringify(key) + ':' + value;
  const soluk = async () => { if (Date.now() - sliceStart >= 5) { await new Promise(resolve => setImmediate(resolve)); sliceStart = Date.now(); } };
  for (const [key, value] of Object.entries(db)) {
    if (['companyHistories', 'companyProfiles', 'companyNotes', 'jdProfiles', 'masraf'].includes(key) && isPlainObject(value)) {
      const companies = [];
      for (const [company, data] of Object.entries(value)) {
        if (!V.validKey(company)) continue;
        const encoded = key === 'masraf' ? await masrafJson(data, soluk) : diskJson(data);
        if (encoded !== undefined) companies.push(pair(company, encoded));
        await soluk();
      }
      parts.push(pair(key, '{' + companies.join(',') + '}'));
    } else {
      const item = diskJson({ [key]: value });
      if (item !== '{}') parts.push(item.slice(1, -1));
    }
  }
  return '{' + parts.join(',') + '}';
}

function ensureDbDir() {
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function readDB() {
  if (dbCache) return dbCache;
  try { ensureDbDir(); } catch (err) { console.error('[DB] Klasör oluşturulamadı:', err.message); }
  let failed = false;
  for (const target of [dbFile, dbBakFile]) {
    try {
      const raw = fs.readFileSync(target, 'utf8').replace(/^﻿/, '').trim();
      if (!raw) throw new Error('Boş veritabanı');
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed)) throw new Error('Geçersiz veritabanı');
      dbCache = parsed;
      lastGoodJson = target === dbBakFile || SECRET_KEYS.some(k => Object.hasOwn(parsed, k)) ? null : diskJson(parsed);
      if (target === dbBakFile) {
        console.warn('[DB] Ana dosya okunamadı, yedekten geri yüklendi.');
        dirty = true;
      }
      return dbCache;
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      failed = true;
      console.warn(`[DB] Okunamadı (${path.basename(target)}):`, err.code || err.name);
    }
  }
  dbReadBlocked = failed;
  if (failed) console.error('[DB] Okuma başarısız. Dosyalar korunuyor, yalnız RAM kullanılacak.');
  dbCache = {};
  return dbCache;
}

// Dosya bir başka program (antivirüs, yedekleme) tarafından tutuluyorsa yer değiştirilemez: içerik üstüne kopyalanır ve geri okunup
// doğrulanır. Başka hatada (disk dolu vb.) eldeki sağlam kayıt korunur. Senkrondur: kapanıştaki son yazımın ardına eski içerik sarkmaz.
const KILIT_HATASI = new Set(['EPERM', 'EACCES', 'EBUSY']);
function kopyalaDogrula(from, to, content, err) {
  if (!KILIT_HATASI.has(err.code)) throw err;
  fs.copyFileSync(from, to);
  if (fs.readFileSync(to, 'utf8') !== content) throw err;
  try { fs.unlinkSync(from); } catch {}
}
function yerineKoy(from, to, content) {
  try { fs.renameSync(from, to); } catch (err) { kopyalaDogrula(from, to, content, err); }
}

async function renameWithRetry(from, to, content) {
  for (let i = 0; i < 4; i++) {
    if (shuttingDown) return false; // senkron son yazım devraldı
    try {
      fs.renameSync(from, to); // tek adımda değişir
      return true;
    } catch (err) {
      if (i === 3) { kopyalaDogrula(from, to, content, err); return true; }
      await sleep(40 * (i + 1)); // antivirüs / indeksleyici geçici kilidi
    }
  }
}

async function writeAtomicAsync(file, tmp, content) {
  await fsp.writeFile(tmp, content, 'utf8');
  return renameWithRetry(tmp, file, content);
}

async function persistAsync(json) {
  asyncWriteInFlight = true;
  try {
    await fsp.mkdir(dbDir, { recursive: true });
    const now = Date.now();
    if (lastGoodJson && lastGoodJson !== json && now - lastBackupAt >= BACKUP_INTERVAL_MS) {
      try {
        if (await writeAtomicAsync(dbBakFile, dbBakTmpFile, lastGoodJson)) lastBackupAt = now;
      } catch (err) {
        console.warn('[DB] Yedek yazılamadı:', err.message);
      }
    }
    if (await writeAtomicAsync(dbFile, dbTmpFile, json)) {
      lastGoodJson = json;
      writeFailed = false;
    }
    return true;
  } catch (err) {
    writeFailed = true;
    console.error('[DB] Yazma hatası:', err.message);
    return false;
  } finally {
    asyncWriteInFlight = false;
  }
}

function scheduleWrite(delay = WRITE_DEBOUNCE_MS) {
  if (dbReadBlocked) return;
  dirty = true;
  if (shuttingDown) {
    flushSync(true); // kapanış sırasında gelen yazım kaybolmasın
    return;
  }
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    flushAsync();
  }, delay);
}

function flushAsync() {
  if (!writeTask) writeTask = writeLoop().finally(() => { writeTask = null; });
  return writeTask;
}
async function writeLoop() {
  if (dbReadBlocked || !dbCache || writing) return;
  writing = true;
  try {
    while (dirty && !shuttingDown) {
      dirty = false;
      let json;
      try {
        if (kasa.pending()) await kasa.settled();
        json = await serializeSnapshot(dbCache);
        if (shuttingDown) break;
      } catch (err) {
        dirty = writeFailed = true;
        console.error('[DB] Serileştirme hatası:', err.message);
        break;
      }
      const ok = await persistAsync(json);
      if (!ok) {
        dirty = true;
        writing = false;
        scheduleWrite(WRITE_RETRY_MS);
        return;
      }
    }
  } finally {
    writing = false;
  }
}

function flushSync(force = false) {
  if (dbReadBlocked || !dbCache) return;
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (!force && !dirty && !writing) return;
  dirty = false;
  let json;
  try {
    json = diskJson(dbCache || {});
  } catch (err) {
    console.error('[DB] Kapanışta serileştirme hatası:', err.message);
    return;
  }
  if (json === lastGoodJson && !asyncWriteInFlight) return;
  try {
    ensureDbDir();
    fs.writeFileSync(dbSyncTmpFile, json, 'utf8');
    yerineKoy(dbSyncTmpFile, dbFile, json);
    writeFailed = false;
    lastGoodJson = json;
  } catch (err) {
    dirty = writeFailed = true;
    console.error('[DB] Kapanışta yazılamadı:', err.message);
  }
}

/* ============================================================
 * Pencere & ekran yardımcıları
 * ============================================================ */
let win = null;
let isCamMode = false;
let gozOnce = null;                   // Göz Teması açıkken: pencerenin önceki konum ve boyutu (null = kapalı)
let gozYuk = GOZ_SIZE.height;         // şeridin o anki yüksekliği: cevaba göre GOZ_SIZE.height–GOZ_MAX_YUKSEKLIK arasında
let gozSon = null;                    // şeride en son verilen konum ve boyut: kesirli ekran ölçeğinde (%125, %175) okunan değer 1 px kayabilir
let gozTasindi = false;               // şerit bu açılışta fareyle taşındı mı? Yalnız bellekte durur, kaydedilmez
let buyuk = false;                    // pencere büyütülmüş mü ('maximize' / 'unmaximize' olayları yazar)
let kucuk = false;                    // pencere görev çubuğuna indirilmiş mi ('minimize' / 'restore' olayları yazar)
let gozBuyuktu = false;               // Göz Teması ve kamera modu büyük pencereden açıldıysa kapanınca yine büyük döner
let camBuyuktu = false;
let ekranDegisti = false;             // pencere görev çubuğundayken monitör düzeni değişti: geri gelince yeri denetlenir
let isClickThrough = false;
let isContentProtected = true;
let normalBounds = null;
let boundsSaveTimer = null;
let failedShortcuts = [];
let powerBlockerId = -1;
let rendererCrashTimes = [];          // son 60 sn'deki arayüz çökmeleri (sonsuz yeniden yükleme döngüsünü önler)
const MAX_RENDERER_RELOADS = 3;

function winAlive() {
  return !!win && !win.isDestroyed() && !win.webContents.isDestroyed();
}

function sendToRenderer(channel, ...args) {
  if (winAlive()) win.webContents.send(channel, ...args);
}

function isValidBounds(b) {
  return !!b && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k])) && b.width > 100 && b.height > 100;
}

function intersects(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function isVisibleOnSomeDisplay(b) {
  return screen.getAllDisplays().some((d) => intersects(b, d.workArea));
}

function clampToWorkArea(b, wa) {
  const width = Math.min(Math.round(b.width), wa.width);
  const height = Math.min(Math.round(b.height), wa.height);
  const x = Math.min(Math.max(Math.round(b.x), wa.x), wa.x + wa.width - width);
  const y = Math.min(Math.max(Math.round(b.y), wa.y), wa.y + wa.height - height);
  return { x, y, width, height };
}

function defaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.min(DEFAULT_SIZE.width, wa.width);
  const height = Math.min(DEFAULT_SIZE.height, wa.height - 20);
  return { width, height, x: wa.x + Math.max(0, wa.width - width - 20), y: wa.y + 20 };
}

function normalizeNormalBounds(b) {
  if (!isValidBounds(b) || !isVisibleOnSomeDisplay(b)) return defaultBounds();
  return clampToWorkArea(b, screen.getDisplayMatching(b).workArea);
}

function camBoundsFor(display) {
  const wa = display.workArea;
  const width = Math.min(CAM_SIZE.maxWidth, wa.width - 20);
  const height = Math.min(CAM_SIZE.height, wa.height);
  return { width, height, x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + 10 };
}

function rememberNormalBounds() {
  if (!winAlive() || isCamMode || gozOnce || buyuk || win.isMinimized()) return;
  clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    if (!winAlive() || isCamMode || gozOnce || buyuk || kucuk) return;
    normalBounds = win.getBounds();
    readDB().windowBounds = normalBounds;
    scheduleWrite();
  }, 400);
}

// Göz Teması: ekranın en alt ortası, görev çubuğunun hemen üstü (workArea görev çubuğunu dışarıda bırakır)
function gozBoundsFor(display, yukseklik = GOZ_SIZE.height) {
  const wa = display.workArea;
  const height = Math.min(yukseklik, wa.height);
  const width = Math.min(GOZ_SIZE.width, wa.width);
  return { width, height, x: wa.x + Math.round((wa.width - width) / 2), y: Math.max(wa.y, wa.y + wa.height - height - GOZ_ALT_BOSLUK) };
}

const ayniKutu = (a, b) => ['x', 'y', 'width', 'height'].every((k) => a[k] === b[k]);
function yerlestir(hedef) {
  win.setBounds(hedef);
  if (!ayniKutu(win.getBounds(), hedef)) win.setBounds(hedef); // farklı ölçekli (DPI) monitöre geçişte ilk çağrı eski ölçekle uygulanabilir
}
// Monitör bu arada çıkarıldıysa pencere görünür bir yere alınır; aksi hâlde konum ve boyut birebir
const donusYeri = (b) => (isVisibleOnSomeDisplay(b) ? b : normalizeNormalBounds(b));

/* ---------- Pencere düğmeleri: küçült, büyüt / eski boyut ----------
 * Pencere normalde görev çubuğunda durmaz (skipTaskbar). Küçültülünce oraya girer, geri gelince çıkar: küçültülen pencere kaybolmaz.
 * Küçükken dinleme, zamanlayıcılar ve kısayollar sürer (backgroundThrottling: false). Büyükken normal konum ve boyut ayrıca saklıdır. */
const ekranda = () => win.isVisible() && !kucuk; // küçültülmüş pencere Windows'ta gizli, başka sistemlerde görünür sayılır
const gorevCubugu = () => { if (winAlive()) win.setSkipTaskbar(!kucuk); };
function pencereKucult() {
  if (!winAlive() || kucuk) return;
  win.setSkipTaskbar(false); // önce görev çubuğuna girer: inecek yeri hazır olsun
  win.minimize();
}
function pencereBuyut(ac = !buyuk) {
  if (!winAlive() || kucuk || gozOnce) return; // görev çubuğundayken ve şeritteyken boyut değişmez
  if (ac && isCamMode) kameraModuDegistir();
  if (ac === buyuk) return;
  if (ac) {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
    normalBounds = win.getBounds(); // büyükken kapanırsa sonraki açılış bu boyutta olur
    readDB().windowBounds = normalBounds;
    scheduleWrite();
    win.maximize();
    return;
  }
  // Saydam pencere "büyütülmüş" sayılmak için çalışma alanıyla birebir aynı olmalıdır; %125 gibi ölçeklerde bir piksel kayabilir
  if (win.isMaximized()) win.unmaximize(); else buyukYaz(false);
  yerlestir(donusYeri(normalBounds));
}
function buyukYaz(v) {
  if (buyuk === v) return;
  buyuk = v;
  sendToRenderer('pencere-buyuk-changed', v);
}

// Şerit açılırken konum ve boyut saklanır; kapanınca pencere aynı yere aynı boyutla döner. Ekran paylaşımı koruması değişmez.
// Şerit her açılışta alt ortadan başlar: fareyle taşınan yer geçicidir, hiçbir yere yazılmaz.
function gozModuDegistir() {
  if (!winAlive()) return;
  if (gozOnce && !ekranda()) return showWindowInactive(); // Ctrl+Shift+H ile gizlenen şerit: ilk basış şeridi geri getirir
  if (kucuk) showWindowInactive();
  gozTasindi = false;
  gozYuk = GOZ_SIZE.height;
  gozSon = null;
  if (!gozOnce) {
    gozBuyuktu = buyuk;
    if (buyuk) pencereBuyut(false);
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
    gozOnce = gozBuyuktu ? normalBounds : win.getBounds();
    if (!isCamMode) { // şeritteyken kapanırsa ya da çökerse bir sonraki açılış normal boyutta olur
      normalBounds = gozOnce;
      readDB().windowBounds = normalBounds;
      scheduleWrite();
    }
    win.setMinimumSize(MIN_SIZE.width, GOZ_SIZE.height); // alt sınır (240) şeridi büyütmesin
    yerlestir(gozBoundsFor(screen.getDisplayNearestPoint(screen.getCursorScreenPoint())));
    win.setResizable(false); // kenardaki boyutlandırma payı tutamacı kapatmasın; şerit yalnız taşınır
  } else {
    win.setResizable(true);
    yerlestir(donusYeri(gozOnce));
    win.setMinimumSize(MIN_SIZE.width, MIN_SIZE.height);
    gozOnce = null;
    if (gozBuyuktu) { gozBuyuktu = false; pencereBuyut(true); }
  }
  win.setContentProtection(isContentProtected);
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!win.isVisible()) showWindowInactive(); // Ctrl+Shift+H ile gizliyken kısayola basılırsa
  sendToRenderer('goz-modu-changed', !!gozOnce);
}

// Cevap şeride sığsın diye yükseklik değişir: alt kenar yerinde kalır, şerit yukarı doğru büyür. Yatay konum ve genişlik
// (kullanıcının sürüklediği yer) korunur; yükseklik GOZ_SIZE.height ile GOZ_MAX_YUKSEKLIK arasında tutulur
function gozYukseklikAyarla(istenen) {
  if (!winAlive() || !gozOnce || kucuk) return;
  const okunan = win.getBounds();
  // Kullanıcı taşımadıysa son verilen değerler esas alınır: ölçek yuvarlaması her cevapta şeridi 1 px kaydırıp biriktirmesin
  const b = gozSon && ['x', 'y', 'width', 'height'].every((k) => Math.abs(okunan[k] - gozSon[k]) <= 2) ? gozSon : okunan;
  const wa = screen.getDisplayMatching(b).workArea;
  const height = Math.max(GOZ_SIZE.height, Math.min(GOZ_MAX_YUKSEKLIK, wa.height, Math.round(Number(istenen)) || GOZ_SIZE.height));
  gozYuk = height;
  if (height === b.height) return;
  const y = Math.max(wa.y, Math.min(b.y + b.height, wa.y + wa.height) - height);
  gozSon = { x: b.x, y, width: b.width, height };
  win.setResizable(true); // boyutlandırması kapalı pencere bazı sistemlerde programla da büyümez
  yerlestir(gozSon);
  win.setResizable(false);
}

// Tıklamalar alttaki pencereye geçer (Ctrl+Shift+T ve sesli komut)
function tiklamaGecisi(acik) {
  if (!winAlive()) return;
  isClickThrough = acik;
  win.setIgnoreMouseEvents(isClickThrough, { forward: true });
  sendToRenderer('click-through-changed', isClickThrough);
}

function ensureOnScreen() {
  if (!winAlive()) return;
  if (kucuk) { ekranDegisti = true; return; }
  if (gozOnce) {
    // Taşınmamış şerit yeni alt ortaya oturur; elle taşınan yerinde kalır, yalnız ekran dışına taştıysa içeri alınır
    const b = win.getBounds();
    const display = screen.getDisplayMatching(b);
    const alt = gozBoundsFor(display, gozYuk);
    return win.setBounds(gozTasindi ? clampToWorkArea({ ...alt, x: b.x, y: b.y }, display.workArea) : alt);
  }
  if (isCamMode) win.setBounds(camBoundsFor(screen.getDisplayMatching(win.getBounds())));
  else if (buyuk) win.setBounds(screen.getDisplayMatching(win.getBounds()).workArea);
  else win.setBounds(normalizeNormalBounds(win.getBounds()));
}

function showWindowInactive() {
  if (!winAlive()) return;
  win.showInactive(); // odak çalmadan göster (Teams/Zoom'da yazı yazarken klavye kaybolmaz)
  if (kucuk && win.isMinimized()) win.restore(); // görev çubuğundan geri getir
  win.setContentProtection(isContentProtected); // Windows DWM gizlilik bayrağını tazele
  win.setAlwaysOnTop(true, 'screen-saver');
  sendToRenderer('window-shown');
}

/* ============================================================
 * IPC — modül seviyesinde bir kez kaydedilir, hepsi try/catch korumalı
 * ============================================================ */
// Bu kanallar yalnız ana pencereye aittir (rehber ve kırpma pencerelerinin kendi kanalları ayrıdır)
function yabanci(e) {
  return !winAlive() || e?.sender !== win.webContents || !e.senderFrame || e.senderFrame !== win.webContents.mainFrame;
}

function safeOn(channel, fn) {
  ipcMain.on(channel, (e, ...args) => {
    try {
      if (yabanci(e)) throw new Error('İzin verilmeyen pencere.');
      fn(e, ...args);
    } catch (err) {
      console.error(`[IPC:${channel}]`, err);
      if (channel.endsWith('-sync') && e.returnValue === undefined) e.returnValue = {};
    }
  });
}

function safeHandle(channel, fn) {
  ipcMain.handle(channel, async (e, ...args) => {
    try {
      if (yabanci(e)) throw new Error('İzin verilmeyen pencere.');
      return await fn(e, ...args);
    } catch (err) {
      console.error(`[IPC:${channel}]`, err);
      throw new Error(V.redact(err?.message || err, kasa.keys()));
    }
  });
}

safeOn('db-load-sync', (e) => { e.returnValue = decryptedView(readDB()); });

safeOn('db-set', (e, key, value) => {
  if (typeof key !== 'string' || !key || /^(?:__proto__|constructor|prototype)$|Enc$/.test(key)) return;
  const db = readDB();
  if (value === undefined) {
    delete db[key];
    if (SECRET_KEYS.includes(key)) kasa.sil(db, key);
  } else db[key] = V.clean(key, value);
  if (SECRET_KEYS.includes(key)) encryptSecrets(db);
  scheduleWrite();
});

safeOn('db-merge', (e, partial) => {
  if (!isPlainObject(partial)) return;
  const clean = {};
  for (const [k, v] of Object.entries(partial)) if (!/^(?:__proto__|constructor|prototype)$|Enc$/.test(k)) clean[k] = V.clean(k, v);
  const db = readDB();
  Object.assign(db, clean);
  if (SECRET_KEYS.some((k) => k in clean)) encryptSecrets(db);
  scheduleWrite();
});

function dbStatus() {
  return { readOnly: dbReadBlocked, writeFailed, pending: dirty || writing || kasa.pending(), temporary: kasa.temporary() };
}
safeHandle('db-health', dbStatus);
safeHandle('db-flush', async () => {
  await kasa.settled();
  if (!dbReadBlocked) {
    clearTimeout(writeTimer);
    writeTimer = null;
    await flushAsync();
  }
  return dbStatus();
});
safeHandle('db-path', () => dbFile);
safeHandle('app-info', () => ({ electron: process.versions.electron, chrome: process.versions.chrome, version: app.getVersion() }));

/* Otomatik güncelleme (updater.js): kurulu uygulamada, yayın yeri ayarlıysa çalışır */
let updater = null;
safeHandle('update-status', () => (updater ? { ...updater.state } : { status: 'off', reason: 'Başlatılmadı.', current: app.getVersion() }));
safeHandle('update-install', () => !!(updater && updater.install()));
safeHandle('update-check', () => (updater ? updater.denetle() : { status: 'off', reason: 'Başlatılmadı.', current: app.getVersion() }));

/* ============================================================
 * Onaylı mevzuat güncellemeleri (renderer/mevzuat_override.js, main/mevzuat_denetim.js)
 * Kurulu uygulamanın dosyaları salt okunurdur (app.asar): onaylanan tutarlar kullanıcı klasöründeki bu dosyada durur.
 * Sayfa dosyayı açılırken, had tablosu kurulmadan önce eşzamanlı ister. Denetim yalnız öneri getirir; yazma ayrı ve onaylı bir adımdır.
 * ============================================================ */
const overrideDosya = () => path.join(app.getPath('userData'), 'mevzuat-override.json');
// null: dosya yok. Okunamayan dosyayı sayfa '' olarak alır ve geçersiz dosya diye bildirir; denetim ve onayda ise hata verilir: kilitli dosya boş sayılırsa önceki onaylar silinirdi
function overrideOku(sayfa = true) {
  try { return fs.readFileSync(overrideDosya(), 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return null;
    console.warn('[Mevzuat] mevzuat-override.json okunamadı:', err.message);
    if (!sayfa) throw new Error('Onaylı mevzuat dosyası şu an okunamıyor; biraz sonra yeniden dene.');
    return '';
  }
}
function overrideYaz(metin) {
  const dosya = overrideDosya();
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  fs.writeFileSync(`${dosya}.tmp`, metin, 'utf8');
  yerineKoy(`${dosya}.tmp`, dosya, metin); // tek adımda değişir: yarım dosya kalmaz
}
// Kaynak sayfanın metni. gib.gov.tr sayfaları içeriği betikle doldurur: düz istekte metin azsa gizli, izole pencere denenir
async function resmiSayfaMetni(url, sinyal) {
  const resmi = (adres) => { const m = require('./renderer/mevzuat'); return !!m.resmiBaglanti(adres, m.RESMI_HAD); };
  const s = await fetchPage(url, 12000, sinyal).catch(() => null);
  if (s && (s.status === 404 || s.status === 410)) return { metin: '', yok: true };
  if (/\.pdf(?:$|[?#])/i.test(url) || (s && /pdf/i.test(s.contentType))) return { metin: '', pdf: true };
  const metin = s && s.status < 400 && resmi(s.url) ? webtext.htmlToText(s.html, 600000).text : '';
  if (metin.length >= 400 || (sinyal && sinyal.aborted)) return { metin };
  const p = await renderOffscreen(url, 8000, sinyal);
  return { metin: resmi(p.url) && p.text.length > metin.length ? p.text : metin };
}
let mevzuatDenetim = null;
function mevzuatKur() {
  if (!mevzuatDenetim) {
    mevzuatDenetim = require('./main/mevzuat_denetim.js').olustur({
      uc: LLM_ORIGIN, anahtar: () => String(decryptedView(readDB()).gmKey || ''), istek: (url, init, ms, sinyal) => sureliIstek(url, init, ms, 4 * 1024 * 1024, sinyal), sayfa: resmiSayfaMetni,
      oku: () => overrideOku(false), yaz: overrideYaz, sil: () => fs.rmSync(overrideDosya(), { force: true }), sakla: () => fs.copyFileSync(overrideDosya(), overrideDosya().replace(/\.json$/, '.bozuk.json')),
      dinliyor: () => listeningActive, cevrimici: () => typeof net.isOnline !== 'function' || net.isOnline(), bildir: (metin) => sendToRenderer('mevzuat-denetim-durum', metin)
    });
  }
  return mevzuatDenetim;
}
safeOn('mevzuat-override-sync', (e) => { e.returnValue = overrideOku(); });
safeHandle('mevzuat-denetle', (e, modeller) => mevzuatKur().denetle(modeller));
safeHandle('mevzuat-denetim-durdur', () => !!(mevzuatDenetim && mevzuatDenetim.durdur()));
safeHandle('mevzuat-uygula', (e, secim) => mevzuatKur().uygula(secim));
safeHandle('mevzuat-sifirla', () => mevzuatKur().sifirla());

safeHandle('capture-screen', async () => {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { width, height } = display.size;
  const scale = Math.min(1, SCREENSHOT_MAX.width / width, SCREENSHOT_MAX.height / height);
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) }
  });
  if (!sources || !sources.length) throw new Error('Ekran kaynağı bulunamadı.');
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
  if (!src.thumbnail || src.thumbnail.isEmpty()) {
    throw new Error('Ekran görüntüsü alınamadı (ekran kaydı izni gerekli olabilir).');
  }
  return { mime: 'image/jpeg', data: src.thumbnail.toJPEG(85).toString('base64') };
});

// Çakışma denetimi ile yazım tek işlem olmalı. Adı doluysa mevcut dosyayı açma.
async function yeniDosya(dizin, ad, veri) {
  const { name, ext } = path.parse(ad);
  for (let i = 1; i <= 1000; i++) {
    const dosya = i === 1 ? ad : name + '_' + i + ext;
    try {
      await fsp.writeFile(path.join(dizin, dosya), veri, { flag: 'wx', mode: 0o600 });
      return dosya;
    } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  throw new Error('Boş dosya adı bulunamadı. Lütfen yeniden deneyin.');
}

safeHandle('export-log', async (e, content, tur) => {
  if (typeof content !== 'string' || !content) throw new Error('Kaydedilecek içerik yok.');
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const fileName = `CopilotPRO_${tur === '2tur' ? '2Tur' : 'Mulakat'}_${stamp}.txt`;
  return yeniDosya(app.getPath('desktop'), fileName, V.redact(content, kasa.keys()));
});

// Yedek (renderer/yedek.js üretir) → Masaüstü. Anahtarlar yalnızca kullanıcı kutuyu işaretlediyse içeriktedir.
safeHandle('export-backup', async (e, content) => {
  if (typeof content !== 'string' || content.length > 50 * 1024 * 1024) throw new Error('Yedek içeriği geçersiz.');
  let j;
  try { j = JSON.parse(content); } catch { throw new Error('Yedek içeriği geçersiz.'); }
  if (!isPlainObject(j) || j.uygulama !== 'CopilotPRO' || j.tur !== 'yedek') throw new Error('Yedek içeriği geçersiz.');
  const yedek = require('./renderer/yedek');
  if (j.anahtarDahil) await kasa.settled();
  if (j.anahtarDahil && (dbReadBlocked || kasa.temporary().length)) throw new Error('Geçici anahtarlar dışa aktarılamaz. Anahtar kutusunu kapatın.');
  const data = yedek.parse(content).veri;
  const clean = V.scrub(data, kasa.keys());
  if (j.anahtarDahil === true) for (const k of SECRET_KEYS) if (data[k]) clean[k] = data[k];
  content = yedek.create(clean, { includeKeys: j.anahtarDahil === true });
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const kok = `CopilotPRO_${Object.keys(data).join() === 'masraf' ? 'Masraf_' : ''}Yedek_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return yeniDosya(app.getPath('desktop'), kok + '.json', content);
});

/* ============================================================
 * Ekran & Finans Stüdyosu: bölge kırpma, .xlsx yazma/okuma, PNG/CSV kaydetme
 * ============================================================ */
let kirpWin = null;
let kirpHazirlik = false;
safeHandle('crop-screen', async (e) => {
  if (!winAlive() || e.sender !== win.webContents) throw new Error('İzin verilmeyen pencere.');
  if (kirpWin || kirpHazirlik) return null; // çift tıklama ikinci katman açmasın
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const k = display.scaleFactor || 1;
  const { width, height } = display.size;
  kirpHazirlik = true;
  let sources;
  try { sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * k), height: Math.round(height * k) } }); } finally { kirpHazirlik = false; } // fiziksel piksel
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!src && sources.length > 1) throw new Error('Farenin bulunduğu monitör eşleştirilemedi; pencereyi ana monitöre alıp yeniden dene.'); // yanlış monitörü kırpmaktansa dur
  if (!src || !src.thumbnail || src.thumbnail.isEmpty()) throw new Error('Ekran görüntüsü alınamadı (ekran kaydı izni gerekli olabilir).');
  const tam = src.thumbnail;
  const kw = new BrowserWindow({
    ...display.bounds, frame: false, show: false, resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true, enableLargerThanScreen: true, backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'kirp-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  kirpWin = kw;
  kw.setAlwaysOnTop(true, 'screen-saver');
  kw.setContentProtection(isContentProtected);
  kw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  kw.webContents.on('will-navigate', (ev) => ev.preventDefault());
  const rect = await new Promise((resolve) => {
    const benim = (ev) => !kw.isDestroyed() && ev.sender === kw.webContents;
    const hazir = (ev) => { if (!benim(ev)) return; ev.sender.send('kirp-gorsel', `data:image/jpeg;base64,${tam.toJPEG(90).toString('base64')}`); kw.setBounds(display.bounds); kw.show(); kw.moveTop(); kw.focus(); };
    const bitti = (ev, r) => { if (benim(ev)) son(r); };
    const sure = setTimeout(() => son(null), 120000);
    const son = (r) => { resolve(r); clearTimeout(sure); ipcMain.removeListener('kirp-hazir', hazir); ipcMain.removeListener('kirp-sonuc', bitti); kirpWin = null; if (!kw.isDestroyed()) kw.destroy(); }; // önce resolve: destroy() 'closed' olayını eşzamanlı tetikler
    ipcMain.on('kirp-hazir', hazir);
    ipcMain.on('kirp-sonuc', bitti);
    kw.once('closed', () => son(null));
    kw.loadFile(path.join(__dirname, 'kirp.html')).catch(() => son(null));
  });
  if (!rect || !['x', 'y', 'w', 'h'].every((a) => Number.isFinite(rect[a]))) return null;
  const boy = tam.getSize();
  const ox = boy.width / width; const oy = boy.height / height;
  const x = Math.max(0, Math.min(boy.width - 1, Math.round(rect.x * ox))); const y = Math.max(0, Math.min(boy.height - 1, Math.round(rect.y * oy)));
  let img = tam.crop({ x, y, width: Math.max(1, Math.min(boy.width - x, Math.round(rect.w * ox))), height: Math.max(1, Math.min(boy.height - y, Math.round(rect.h * oy))) });
  const b = img.getSize();
  if (Math.max(b.width, b.height) < 700) img = img.resize({ width: b.width * 2, height: b.height * 2, quality: 'best' }); // küçük yazı okunurluğu
  const png = img.toPNG();
  return png.length <= 14 * 1024 * 1024 ? { mime: 'image/png', data: png.toString('base64') } : { mime: 'image/jpeg', data: img.toJPEG(95).toString('base64') };
});

// "Ekrandaki Faturayı / Belgeyi Kaydet": farenin bulunduğu ekran, fiziksel çözünürlükte. Uygulamanın kendi pencereleri görüntüye girmez.
safeHandle('belge-yakala', async (e) => {
  if (!winAlive() || e.sender !== win.webContents) throw new Error('İzin verilmeyen pencere.');
  if (rehber) rehber.kapat();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const k = display.scaleFactor || 1;
  const { width, height } = display.size;
  const gorunur = win.isVisible();
  const opaklik = win.getOpacity();
  let sources;
  try {
    if (gorunur) { win.setOpacity(0); await sleep(150); } // pencere kapanmaz, koruma bayrağı değişmez; yalnız görüntü alınırken saydamlaşır
    sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * k), height: Math.round(height * k) } });
  } finally { if (gorunur && winAlive()) win.setOpacity(opaklik); }
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!src && sources.length > 1) throw new Error('Farenin bulunduğu monitör eşleştirilemedi; fareyi belgenin olduğu ekrana götürüp yeniden dene.');
  if (!src || !src.thumbnail || src.thumbnail.isEmpty()) throw new Error('Ekran görüntüsü alınamadı (ekran kaydı izni gerekli olabilir).');
  const boy = src.thumbnail.getSize();
  const png = src.thumbnail.toPNG();
  return { w: boy.width, h: boy.height, ...(png.length <= 14 * 1024 * 1024 ? { mime: 'image/png', data: png.toString('base64') } : { mime: 'image/jpeg', data: src.thumbnail.toJPEG(95).toString('base64') }) };
});

const xlsxYaz = require('./renderer/xlsx_yaz.js');
function excelJs() { // ilk kullanımda yüklenir: açılış süresi etkilenmez
  try { return require('exceljs'); } catch { throw new Error('exceljs kurulu değil: proje klasöründe "npm install" çalıştır.'); }
}
async function masaustuneYaz(ad, uzanti, veri) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const dosya = `CopilotPRO ${xlsxYaz.dosyaAdi(ad)} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.${uzanti}`;
  return yeniDosya(app.getPath('desktop'), dosya, veri);
}
safeHandle('xlsx-write', async (e, belge) => masaustuneYaz(belge && belge.ad, 'xlsx', Buffer.from(await xlsxYaz.yaz(excelJs(), belge))));
safeHandle('xlsx-read', async (e, veri) => {
  if (!(veri instanceof Uint8Array)) throw new Error('Dosya içeriği geçersiz.');
  return xlsxYaz.oku(excelJs(), veri);
});
safeHandle('studio-save', async (e, o) => {
  if (!o || typeof o.data !== 'string' || o.data.length > 40 * 1024 * 1024) throw new Error('İçerik geçersiz.');
  if (o.tur === 'csv') return masaustuneYaz(o.ad, 'csv', o.data);
  // Takvim dosyası (renderer/ajanda.js): yalnız iCalendar metni; biçimi burada yeniden denetlenir, içinde çalıştırılabilir bir şey yoktur
  if (o.tur === 'ics') { if (o.data.length > 2 * 1024 * 1024 || !/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n[\s\S]*\r\nEND:VCALENDAR\r\n$/.test(o.data)) throw new Error('Takvim dosyası geçersiz.'); return masaustuneYaz(o.ad, 'ics', o.data); }
  const b = o.tur === 'png' ? Buffer.from(o.data, 'base64') : Buffer.alloc(0);
  if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47) throw new Error('Yalnız PNG, CSV ve takvim dosyası (.ics) kaydedilir.');
  return masaustuneYaz(o.ad, 'png', b);
});

/* ============================================================
 * Sesli Masaüstü Kontrolü & Ekran Rehberi (Ctrl+Shift+R) — main/rehber_pencere.js, main/desktop_agent.js
 * İlk kullanımda yüklenir; açılış süresini ve canlı mülakat hattını etkilemez.
 * ============================================================ */
let rehber = null;
let anaGizlendi = false; // fiş ekrana yazılırken ana pencere hedefin üstünü kapatmasın
function anaPencereGizle(gizle) {
  if (!winAlive()) return;
  if (gizle) { anaGizlendi = ekranda(); if (anaGizlendi) win.hide(); } else if (anaGizlendi) { anaGizlendi = false; showWindowInactive(); }
}
function rehberKur() {
  if (!rehber) {
    rehber = require('./main/rehber_pencere.js').olustur({
      electron: { BrowserWindow, ipcMain, screen, desktopCapturer, globalShortcut, app, clipboard, shell: require('electron').shell },
      kok: __dirname,
      istek: (url, init) => { if (!isAllowedLlmUrl(url)) throw new Error('İzin verilmeyen LLM adresi.'); return doFetch(url, init); },
      ayar: () => decryptedView(readDB()),
      korumali: () => isContentProtected,
      serit: () => (gozOnce && winAlive() && ekranda() ? win.getBounds() : null),
      anaPencere: anaPencereGizle,
      belge: (istek) => { if (istek.doldur) fisIzni = Date.now(); if (winAlive() && !ekranda()) showWindowInactive(); sendToRenderer('belge-isle', istek); }, // "ekrandaki faturayı işle" sesli komutu
      uygulama: (soz, ek) => sendToRenderer('sesli-komut', soz, ek), // Copilot PRO'nun kendi düğmelerine ait söz (renderer/sesli_komut.js)
      degisti: rehberMesgulYaz,
      dilKurali: () => { try { return require('./renderer/tr_muhasebe_2026.js').PROMPT_RULES.lang.tr.short; } catch { return ''; } }
    });
  }
  return rehber;
}
function rehberAc() { rehberKur().ac(); }

// "Hey Copilot" sesli uyandırma — main/uyandirma.js (yerel motor, ayrı süreç). Ayar açılmadıkça süreç başlamaz, Dinle açıkken kapalıdır
let uyandirma = null;
function uyandirmaKur() {
  if (!uyandirma) {
    uyandirma = require('./main/uyandirma.js').olustur({
      fork: (betik) => utilityProcess.fork(betik, [], { serviceName: 'Copilot PRO Uyandirma', stdio: 'ignore' }),
      kok: __dirname, paketli: !!app.isPackaged,
      uyandi: (soz) => rehberKur().uyan(soz),
      bildir: (o) => sendToRenderer('uyandirma-olay', o)
    });
  }
  return uyandirma;
}
let rehberMesgul = false; // rehber komut dinlerken ya da iş yaparken nöbet susar
function rehberMesgulYaz(durum, { kisayol = false } = {}) {
  const m = durum !== 'kapali' && durum !== 'bitti';
  if (m !== rehberMesgul) { rehberMesgul = m; sendToRenderer('uyandirma-olay', { mesgul: m, kisayol: m && kisayol }); }
}
const anaPencereden = (fn) => (e, ...a) => { if (!winAlive() || e.sender !== win.webContents) throw new Error('İzin verilmeyen pencere.'); return fn(...a); };
safeHandle('uyandirma-durum', anaPencereden(() => ({ mesaj: uyandirmaKur().eksik(), mesgul: rehberMesgul })));
safeHandle('uyandirma-basla', anaPencereden((hassasiyet) => (listeningActive ? { durum: 'kapali', mesaj: '' } : uyandirmaKur().basla(hassasiyet))));
safeOn('uyandirma-ses', anaPencereden((kare) => { if (uyandirma) uyandirma.ses(kare); }));
safeOn('uyandirma-dur', anaPencereden(() => { if (uyandirma) uyandirma.dur(); }));
// Kapsam denetiminin ana süreç yarısı: yalnız başında açık "Windows" olan söz bilgisayara yetki verir (renderer/sesli_komut.js ile aynı işlev)
const windowsSozu = (soz) => (typeof soz === 'string' && require('./renderer/sesli_komut.js').windowsSozu(soz.slice(0, 500)) ? soz.slice(0, 500) : '');
safeOn('uyandirma-tetik', anaPencereden((soz) => { uyandirmaKur().tetikle(windowsSozu(soz)); })); // Dinle açıkken aday kanalı: ön eksiz söz geçmez, çubuk boş açılır

// Telefonu ikinci ekran yapma — main/ikinci_ekran.js (yerel ağ sunucusu). Kullanıcı Ayarlar'dan açmadıkça modül yüklenmez, port dinlenmez.
// Yalnız ana pencere açıp kapatabilir ve veri gönderebilir; telefon yalnız okur. Sunucu uygulama kapanırken durur (will-quit)
let ikinciEkran = null;
function ikinciEkranKur() {
  if (!ikinciEkran) {
    ikinciEkran = require('./main/ikinci_ekran.js').olustur({
      kok: __dirname, bildir: (o) => sendToRenderer('ekran2-olay', o),
      bagla: (process.env || {}).COPILOT_EKRAN2_BAGLA === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0' // testler yalnız bu bilgisayarı dinler (güvenlik duvarı sorusu çıkmaz)
    });
  }
  return ikinciEkran;
}
safeHandle('ekran2-ac', anaPencereden(() => ikinciEkranKur().ac()));
safeHandle('ekran2-kapat', anaPencereden(() => (ikinciEkran ? ikinciEkran.kapat() : { acik: false, adresler: [], istemci: 0, port: 0 })));
safeHandle('ekran2-bilgi', anaPencereden(() => (ikinciEkran ? ikinciEkran.durum() : { acik: false, adresler: [], istemci: 0, port: 0 })));
safeOn('ekran2-durum', anaPencereden((durum) => { if (ikinciEkran) ikinciEkran.gonder(durum); }));

// Telefondan belge alma — main/belge_kopru.js (yerel ağ sunucusu). Kullanıcı Masraf → Telefondan Al'dan açmadıkça modül yüklenmez, port dinlenmez.
// Telefon yalnız şifreli belge parçası gönderebilir; belge bellekteki gelen kutusunda bekler, yalnız ana pencere alır ya da siler. Uygulama kapanırken silinir (will-quit)
let belgeKopru = null;
function belgeKopruKur() {
  if (!belgeKopru) {
    belgeKopru = require('./main/belge_kopru.js').olustur({
      kok: __dirname, bildir: (o) => sendToRenderer('kopru-olay', o),
      bagla: (process.env || {}).COPILOT_EKRAN2_BAGLA === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0' // testler yalnız bu bilgisayarı dinler (güvenlik duvarı sorusu çıkmaz)
    });
  }
  return belgeKopru;
}
const KOPRU_BOS = Object.freeze({ acik: false, adresler: [], port: 0, bekleyen: 0, alinan: 0 });
const kopruKimlik = (id) => { if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) throw new Error('Belge kimliği geçersiz.'); return id; };
safeHandle('kopru-ac', anaPencereden(() => belgeKopruKur().ac()));
safeHandle('kopru-kapat', anaPencereden(() => (belgeKopru ? belgeKopru.kapat() : { ...KOPRU_BOS })));
safeHandle('kopru-bilgi', anaPencereden(() => (belgeKopru ? { ...belgeKopru.durum(), liste: belgeKopru.liste() } : { ...KOPRU_BOS, liste: [] })));
safeHandle('kopru-al', anaPencereden((id) => { if (!belgeKopru) throw new Error('Belge gelen kutusunda yok.'); return belgeKopru.al(kopruKimlik(id)); }));
safeHandle('kopru-sil', anaPencereden((id) => (belgeKopru ? belgeKopru.sil(kopruKimlik(id)) : { ...KOPRU_BOS, liste: [] })));

// Sesli komutların pencere işleri: yalnız ana pencere, yalnız bu sabit liste. Dönen değer işin gerçek sonucudur (false: yapılamadı).
// Dosya seçici kullanıcı hareketi ister; düğme adı da sabit listededir
const SESLI_DOSYA = new Set(['xmlBtn', 'studyoGorselBtn', 'studyoDosyaBtn', 'beyanDosyaBtn', 'yedekImportBtn', 'masrafYukleBtn']);
// Alt sekmelerin dosya seçicileri: düğmeyi modül çizer (renderer/modul_arayuz.js dosyaAlani, kimlik). Liste sabittir; sayfadan gelen ad buna bakılmadan basılmaz
const SESLI_ALT_DOSYA = new Set(['yaslandirmaDosyaBtn', 'mizanOncekiDosyaBtn', 'mizanCariDosyaBtn', 'maliTabloDosyaBtn', 'maliOncekiDosyaBtn', 'bankaEkstreDosyaBtn', 'topluXmlDosyaBtn', 'mutabakatBizDosyaBtn', 'mutabakatKarsiDosyaBtn']);
let fisIzni = 0; // "Windows, fişi doldur" denince verilen tek kullanımlık izin
const FIS_IZNI_MS = 300000; // fatura okunup fiş çıkana kadar yeter
const SESLI_ISLEM = {
  gizle: () => { win.hide(); return !win.isVisible(); },
  goster: () => { if (!ekranda()) showWindowInactive(); return win.isVisible(); },
  tiklama: (acik) => { tiklamaGecisi(!!acik); return isClickThrough === !!acik; },
  rehber: (zorla) => { if (rehber) rehber.birak(zorla === true); return true; }, // komut ana pencerede çalıştı ya da seçim bitti: aynı sözü bekleyen çubuk kapanır
  'rehber-ac': () => { if (!rehberKur().pencere()) rehber.ac(); return !!rehber.pencere(); }, // yalnız arayüz açılır; bilgisayara yetki vermez
  windows: (soz) => (windowsSozu(soz) ? rehberKur().windows(windowsSozu(soz)) : { ok: false, mesaj: 'Bilgisayar komutunun başına "Windows" de.' }),
  'fis-izni': (soz) => { fisIzni = windowsSozu(soz) ? Date.now() : 0; return !!fisIzni; },
  dosya: async (id) => {
    if (!SESLI_DOSYA.has(id) && !SESLI_ALT_DOSYA.has(id)) throw new Error('Bilinmeyen dosya düğmesi.');
    if (!ekranda()) showWindowInactive();
    win.focus();
    await win.webContents.executeJavaScript(`document.getElementById('${id}').click()`, true);
    return true;
  }
};
safeHandle('sesli-islem', anaPencereden(async (ad, deger) => {
  if (!Object.hasOwn(SESLI_ISLEM, ad)) throw new Error('Bilinmeyen işlem.');
  return SESLI_ISLEM[ad](deger);
}));
// Yevmiye fişini ekranda işaretle ve onayla doldur: arayüzden gelen fiş burada aynı kilitten (Borç = Alacak, TDHP) yeniden geçer
safeHandle('fis-ekran', (e, fis) => {
  if (!winAlive() || e.sender !== win.webContents) throw new Error('İzin verilmeyen pencere.');
  // Düğmeye elle basılmadıysa (sesli komut) başka programa yazmak için "Windows" ön eki burada doğrulanmış olmalıdır
  if (fis && fis.sesli) { const izin = Date.now() - fisIzni < FIS_IZNI_MS; fisIzni = 0; if (!izin) throw new Error('Fişi programa yazmak için "Windows, fişi doldur" de ya da kartın düğmesine bas.'); }
  const k = require('./renderer/fatura.js').fisKilidi(fis && fis.satirlar);
  if (!k.tamam) throw new Error(`Fiş kilidi: ${k.hatalar[0]}`);
  return rehberKur().fis({ satirlar: k.satirlar, borc: k.borc, tarih: /^\d{4}-\d{2}-\d{2}$/.test(fis.tarih) ? fis.tarih : '' });
});
safeOn('rehber-ac', (e) => { if (winAlive() && e.sender === win.webContents) rehberAc(); });

// Beyanname özet raporu: ana pencerenin yalnız #beyanYazdir bölümü (print CSS) → Masaüstüne PDF
safeHandle('rapor-pdf', async (e, ad) => {
  if (!winAlive() || e.sender !== win.webContents) throw new Error('İzin verilmeyen pencere.');
  return masaustuneYaz(ad, 'pdf', await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.5, bottom: 0.5, left: 0.45, right: 0.45 } }));
});

safeOn('clipboard-write', (e, text) => {
  if (typeof text === 'string') clipboard.writeText(text);
});

// Sağ tık düzen menüsü (renderer içi menü → yerel düzen komutu). Yalnız ana pencere ve beyaz listedeki komutlar.
const EDIT_CMDS = new Set(['cut', 'copy', 'paste', 'selectAll']);
safeOn('edit-cmd', (e, cmd) => {
  if (!winAlive() || e.sender !== win.webContents || !EDIT_CMDS.has(cmd)) return;
  win.webContents[cmd]();
});

safeOn('set-opacity', (e, val) => {
  const num = parseFloat(val);
  if (winAlive() && Number.isFinite(num)) win.setOpacity(Math.min(1, Math.max(MIN_OPACITY, num)));
});

// Yedek içe aktarılınca arayüz yeni veriyle baştan yüklensin (sayfanın kendi gezinmesi will-navigate ile kapalıdır)
safeOn('reload-app', (e) => { if (winAlive() && e.sender === win.webContents) win.webContents.reload(); });
safeOn('hide-window', () => { app.quit(); });
safeOn('quit-app', () => { app.quit(); });
safeOn('set-protection', (e, v) => {
  isContentProtected = !!v;
  if (winAlive()) win.setContentProtection(isContentProtected);
  if (rehber) rehber.gizlilik(isContentProtected); // rehber katmanı ana pencereyle aynı korumada
});

// Dinleme sürerken Windows'un uygulamayı askıya almasını engelle
let listeningActive = false; // otomatik güncelleme görüşme sırasında yeniden başlatmasın
function listeningState(active) {
  listeningActive = !!active;
  if (active && uyandirma) uyandirma.dur();
  if (active && mevzuatDenetim) mevzuatDenetim.durdur('Görüşme başladığı için mevzuat denetimi durduruldu.'); // uzun arama, canlı cevapla aynı Gemini kotasını kullanır
  if (active && powerBlockerId === -1) {
    powerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  } else if (!active && powerBlockerId !== -1) {
    try { if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId); } catch {}
    powerBlockerId = -1;
  }
}
safeOn('listening-state', (e, active) => listeningState(active));

/* ============================================================
 * Mevzuat sekmesi (renderer/mevzuat.js): masaüstü bildirimi ve resmî bağlantı
 * Sayfanın kendi Notification izni ve pencere açması kapalıdır; ikisi de buradan, denetlenerek yapılır
 * ============================================================ */
const acikBildirimler = new Set(); // başvurusu tutulmayan bildirimin tıklama olayı çöp toplayıcıyla kaybolur
safeHandle('bildirim-izin', () => (Notification && Notification.isSupported() ? 'granted' : 'unsupported'));
safeHandle('bildirim-gonder', (e, o) => {
  if (listeningActive || !isPlainObject(o) || !Notification || !Notification.isSupported()) return false; // görüşmede ekran paylaşımına düşmesin
  const metin = (x, n) => V.redact(typeof x === 'string' ? x : '', kasa.keys()).replace(/\s+/g, ' ').trim().slice(0, n);
  const baslik = metin(o.baslik, 80);
  if (!baslik) return false;
  const b = new Notification({ title: baslik, body: metin(o.metin, 220) });
  acikBildirimler.add(b);
  if (acikBildirimler.size > 10) acikBildirimler.delete(acikBildirimler.values().next().value);
  b.on('click', () => { acikBildirimler.delete(b); if (!winAlive()) return; showWindowInactive(); sendToRenderer('mevzuat-ac'); });
  return new Promise((resolve) => { // gerçekten gösterildi mi: Windows'ta uygulamanın bildirimleri kapalıysa 'failed' gelir
    const sure = setTimeout(() => resolve(false), 4000);
    const son = (oldu) => { clearTimeout(sure); resolve(oldu); };
    b.once('show', () => son(true));
    b.once('failed', (_e, hata) => { console.warn('[Bildirim]', hata); acikBildirimler.delete(b); son(false); });
    b.show();
  });
});
safeHandle('baglanti-ac', async (e, url) => {
  const adres = require('./renderer/mevzuat').acilabilir(url); // yalnız resmî siteler, Google kaynak yönlendirmesi ve Google araması
  if (!adres) throw new Error('İzin verilmeyen adres.');
  await shell.openExternal(adres);
  return true;
});

/* ============================================================
 * Hesaplayıcı ve senkron: TCMB günlük kuru, kullanıcının kendi Gist'i, şifreli paket dosyası
 * Adresler burada sabittir; sayfa yalnız Gist kimliği ve içerik verir. GitHub belirteci kasadan okunur, sayfadan alınmaz
 * ============================================================ */
async function sinirliMetin(res, enCok) {
  if (!res.body) return ''; const r = res.body.getReader(); const l = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > enCok) { r.cancel().catch(() => {}); throw new Error('Yanıt çok büyük.'); } l.push(value); }
  return Buffer.concat(l.map((x) => Buffer.from(x))).toString('utf8');
}
async function sureliIstek(url, init, ms, enCok, dis = null) { // dis: isteği süre dolmadan kesebilen sinyal
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); const kes = () => c.abort(); if (dis) { if (dis.aborted) kes(); else dis.addEventListener('abort', kes, { once: true }); }
  try { const res = await doFetch(url, { ...init, signal: c.signal }); return { status: res.status, metin: await sinirliMetin(res, enCok) }; } catch (err) { throw new Error(c.signal.aborted ? 'Sunucu zamanında yanıt vermedi.' : err.message); } finally { clearTimeout(t); if (dis) dis.removeEventListener('abort', kes); }
}
safeHandle('tcmb-kur', async () => {
  const r = await sureliIstek('https://www.tcmb.gov.tr/kurlar/today.xml', { method: 'GET', headers: { Accept: 'application/xml,text/xml' } }, 12000, 400000);
  if (r.status !== 200) throw new Error(`TCMB yanıt vermedi (${r.status}).`);
  return r.metin;
});
const GIST_DOSYA = /^copilotpro-senkron\.(?:json|\d{1,2}\.txt)$/;
function gistDenetle(o) {
  if (!isPlainObject(o) || typeof o.yol !== 'string') throw new Error('Gist isteği geçersiz.');
  const tek = /^\/gists\/[0-9a-f]{20,40}$/.test(o.yol);
  const izin = { GET: tek || o.yol === '/gists?per_page=100', PATCH: tek, POST: o.yol === '/gists' };
  if (izin[o.yontem] !== true) throw new Error('İzin verilmeyen Gist isteği.');
  if (o.yontem === 'GET') return { yol: o.yol, yontem: 'GET' };
  const f = isPlainObject(o.govde) && o.govde.files; const adlar = isPlainObject(f) ? Object.keys(f) : [];
  if (!adlar.length || !adlar.every((a) => GIST_DOSYA.test(a) && (f[a] === null || (isPlainObject(f[a]) && typeof f[a].content === 'string')))) throw new Error('Gist içeriği geçersiz.');
  return { yol: o.yol, yontem: o.yontem, govde: JSON.stringify({ ...(o.yontem === 'POST' ? { description: 'Copilot PRO şifreli senkron paketi', public: false } : {}), files: f }) };
}
safeHandle('gist-istek', async (e, o) => {
  const x = gistDenetle(o); const pat = decryptedView(readDB()).gistPat;
  if (!pat) throw new Error('GitHub belirteci kayıtlı değil.');
  const r = await sureliIstek(`https://api.github.com${x.yol}`, { method: x.yontem, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${pat}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'CopilotPRO', ...(x.govde ? { 'Content-Type': 'application/json' } : {}) }, ...(x.govde ? { body: x.govde } : {}) }, 90000, 80 * 1024 * 1024);
  let json = null; try { json = JSON.parse(r.metin); } catch { /* hata sayfası */ }
  return { status: r.status, json };
});
safeHandle('senkron-kaydet', async (e, paket) => {
  if (typeof paket !== 'string' || paket.length > 60 * 1024 * 1024) throw new Error('Paket geçersiz.');
  let j; try { j = JSON.parse(paket); } catch { throw new Error('Paket geçersiz.'); }
  if (!isPlainObject(j) || j.uygulama !== 'CopilotPRO' || j.tur !== 'senkron' || typeof j.veri !== 'string') throw new Error('Paket geçersiz.'); // şifresiz veri bu yoldan yazılamaz
  return yeniDosya(app.getPath('desktop'), `CopilotPRO_Senkron_${new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.json`, paket);
});

// Pencere yenilenir, kapanır ya da çökerse dinleme, güç kilidi ve süren istekler bırakılır
function releaseRenderer() {
  listeningState(false);
  if (uyandirma) uyandirma.dur();
  if (mevzuatDenetim) mevzuatDenetim.durdur();
  abortAllLlmJobs();
  abortWebRequests();
}

// Göz Teması şeridi yalnız ana pencereden açılır (kısayol: Ctrl+Shift+G)
safeOn('goz-modu', (e) => { if (winAlive() && e.sender === win.webContents) gozModuDegistir(); });
safeOn('goz-yukseklik', (e, yukseklik) => { if (winAlive() && e.sender === win.webContents) gozYukseklikAyarla(yukseklik); });

function kameraModuDegistir() {
  if (!winAlive() || gozOnce) return; // şeritteyken pencere boyutu değişmez
  if (kucuk) showWindowInactive();
  if (!isCamMode) {
    camBuyuktu = buyuk;
    if (buyuk) pencereBuyut(false);
    clearTimeout(boundsSaveTimer);
    if (!camBuyuktu) normalBounds = win.getBounds();
    isCamMode = true;
    win.setBounds(camBoundsFor(screen.getDisplayMatching(normalBounds)));
  } else {
    isCamMode = false;
    win.setBounds(normalizeNormalBounds(normalBounds));
    if (camBuyuktu) { camBuyuktu = false; pencereBuyut(true); }
  }
  win.setAlwaysOnTop(true, 'screen-saver');
  sendToRenderer('cam-mode-changed', isCamMode);
}
safeOn('toggle-cam-mode', kameraModuDegistir);

// Üst çubuktaki — ve ❐ düğmeleri. safeOn yalnız ana pencerenin ana çerçevesini kabul eder
safeOn('pencere-kucult', () => pencereKucult());
safeOn('pencere-buyut', () => pencereBuyut());

/* ============================================================
 * LLM ağ köprüsü
 * Gemini istekleri ana süreçten (Chromium ağ yığını, HTTP/2) yapılır:
 * - Renderer'daki CORS ön-uçuş (OPTIONS) isteği tamamen ortadan kalkar → TTFT düşer
 * - Bağlantı havuzu "net-warm" ile önceden ısıtılır
 * - Akış parçaları sırayla renderer'a iletilir; iptal anında bağlantı kapanır
 * ============================================================ */
const llmJobs = new Map(); // id → { ctrl, reader, aborted }
let lastWarmAt = 0;

function doFetch(url, init) {
  init = { ...init, redirect: 'error', credentials: 'omit' };
  if (net && typeof net.fetch === 'function') return net.fetch(url, init);
  return fetch(url, init);
}

function isAllowedLlmUrl(url, method = 'POST') {
  try {
    const u = new URL(url);
    if (u.origin !== LLM_ORIGIN || u.username || u.password) return false;
    return method === 'GET' ? u.pathname === '/v1beta/models'
      : /^\/v1beta\/models\/[\w.-]+:(?:generateContent|streamGenerateContent)$/.test(u.pathname);
  } catch { return false; }
}

function sanitizeHeaders(h) {
  const out = {};
  if (!isPlainObject(h)) return out;
  for (const [k, v] of Object.entries(h)) {
    const key = String(k).toLowerCase();
    if (key === 'content-type' || key === 'x-goog-api-key') out[key] = String(v);
  }
  return out;
}

async function runLlmJob(sender, id, req) {
  if (llmJobs.has(id)) return;
  let job;
  const send = (msg) => {
    if (job && (job.aborted || llmJobs.get(id) !== job)) return;
    try { if (!sender.isDestroyed()) sender.send('llm-event', id, msg); } catch {} // pencere yenilenirken çerçeve kapanmış olabilir
  };
  const method = req && req.method === 'GET' ? 'GET' : 'POST';
  if (!req || !isAllowedLlmUrl(req.url, method)) {
    send({ t: 'error', name: 'TypeError', message: 'İzin verilmeyen LLM adresi.' });
    return;
  }
  job = { ctrl: new AbortController(), reader: null, aborted: false };
  llmJobs.set(id, job);
  try {
    const res = await doFetch(req.url, method === 'GET'
      ? { method, headers: sanitizeHeaders(req.headers), signal: job.ctrl.signal }
      : {
        method,
        headers: sanitizeHeaders(req.headers),
        body: typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}),
        signal: job.ctrl.signal
      });
    if (job.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    send({ t: 'head', retryAfter: res.headers?.get('retry-after') || '', status: res.status, statusText: res.statusText || '' });
    if (!res.body || typeof res.body.getReader !== 'function') {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length) send({ t: 'data', d: buf });
      send({ t: 'end' });
      return;
    }
    const reader = res.body.getReader();
    job.reader = reader;
    while (true) {
      if (job.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      const { done, value } = await reader.read();
      if (job.aborted || done) break;
      if (value && value.length) send({ t: 'data', d: value });
    }
    send({ t: 'end' });
  } catch (err) {
    const aborted = job.aborted || (err && err.name === 'AbortError');
    send({ t: 'error', name: aborted ? 'AbortError' : (err && err.name) || 'Error', message: V.redact(err?.message || err, kasa.keys()) });
  } finally {
    if (llmJobs.get(id) === job) llmJobs.delete(id);
    job.reader?.releaseLock?.();
  }
}

safeOn('llm-start', (e, id, req) => {
  if (typeof id !== 'number' && typeof id !== 'string') return;
  runLlmJob(e.sender, id, req);
});

safeOn('llm-abort', (e, id) => {
  const job = llmJobs.get(id);
  if (!job) return;
  job.aborted = true;
  try { job.ctrl.abort(); } catch {}
  if (job.reader) job.reader.cancel().catch(() => {});
});

function abortAllLlmJobs() {
  for (const job of llmJobs.values()) {
    job.aborted = true;
    try { job.ctrl.abort(); } catch {}
    if (job.reader) job.reader.cancel().catch(() => {});
  }
  llmJobs.clear();
}

// TLS + HTTP/2 bağlantısını hazır tut (ilk token gecikmesi düşer)
safeOn('net-warm', (e, force) => {
  const now = Date.now();
  if (!force && now - lastWarmAt < 40000) return;
  lastWarmAt = now;
  try { session.defaultSession.preconnect({ url: LLM_ORIGIN, numSockets: 2 }); } catch {}
  doFetch(`${LLM_ORIGIN}/`, { method: 'HEAD' })
    .then((r) => { try { r.body && r.body.cancel && r.body.cancel(); } catch {} })
    .catch(() => {});
});

/* ============================================================
 * Web sayfası çekme (Şirket web sitesi / İş ilanı linki)
 * - Mülakat ANINDA değil, yalnızca Ayarlar'daki butonla çalışır
 * - Ayrı, çerezsiz oturum + gerçek tarayıcı User-Agent'ı (CORS yok)
 * - 1. aşama: gerçekçi Chrome başlıklarıyla fetch + görünür metin, meta/og açıklaması, JSON-LD
 * - 2. aşama: 403/503/meydan okuma ya da metin azsa (SPA/Wix/React) gizli, izole BrowserWindow (≤ 8 sn)
 * - SSRF: her istek (yönlendirmenin her adımı, gizli pencere belgesi, alt kaynaklar) bağlantı kurulmadan önce hem yazılışına
 *   hem de çözümlenen bütün IP'lerine göre denetlenir; yerel/özel adrese gidemez
 * - Bot/giriş duvarı algılanırsa çökmeden "blocked" döner
 * - Toplam süre sınırlı; hiçbir durumda istisna fırlatmaz
 * ============================================================ */
const FETCH_PARTITION = 'copilot-webfetch';
const BROWSER_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome || '131.0.0.0'} Safari/537.36`;
const MAX_PAGE_BYTES = 2.5 * 1024 * 1024;
let fetchSession = null;

function getFetchSession() {
  if (fetchSession) return fetchSession;
  fetchSession = session.fromPartition(FETCH_PARTITION); // kalıcı değil → çerez/oturum tutmaz
  try { fetchSession.setUserAgent(BROWSER_UA, 'tr-TR,tr,en-US,en'); } catch {}
  try { fetchSession.setPermissionRequestHandler((wc, perm, cb) => cb(false)); } catch {}
  try { fetchSession.on('will-download', (e) => e.preventDefault()); } catch {}
  // Bu oturumdaki HER istek (fetch yönlendirmesi, gizli pencere belgesi, alt kaynaklar) yerel/özel adrese gidemez
  try {
    fetchSession.webRequest.onBeforeRequest((details, cb) => {
      let ok = false;
      try { ok = webtext.isAllowedSubresource(details.url); } catch { ok = false; }
      cb({ cancel: !ok });
    });
  } catch {}
  // Yazılışı masum bir ad da yerel ağa çözülebilir: aynı istekler bağlantıdan önce, bu oturumun kendi çözümleyicisiyle bir kez daha denetlenir
  const web = { urls: ['http://*/*', 'https://*/*'] };
  try {
    fetchSession.webRequest.onBeforeSendHeaders(web, (details, cb) => {
      const lookup = async (host) => (await fetchSession.resolveHost(host)).endpoints;
      webtext.resolvesPublic(details.url, lookup).then((ok) => cb({ cancel: !ok }), () => cb({ cancel: true }));
    });
    // Ad iki sorgu arasında yerel adrese çevrildiyse (DNS rebinding) gerçek bağlantı adresi ele verir: yanıt okunmadan kesilir.
    // Vekil sunucu (proxy) kullanılıyorsa ip onun adresidir, karşılaştırılmaz.
    fetchSession.webRequest.onHeadersReceived(web, (details, cb) => {
      if (!details.ip || webtext.isPublicAddress(details.ip)) { cb({}); return; }
      fetchSession.resolveProxy(details.url).then((p) => cb({ cancel: /^\s*DIRECT/i.test(p) }), () => cb({ cancel: true }));
    });
  } catch {}
  return fetchSession;
}

const MAX_REDIRECTS = 10;
const lookupAll = (host) => dns.promises.lookup(host, { all: true });

// Tek istek. Yönlendirme İZLENMEZ, hedefi { redirect } olarak döner; çağıran her adımı bağlantıdan önce denetler.
// (ses.fetch, redirect: 'manual' iken hedefi bildirmeden hata verdiği için net.request kullanılır.)
function requestOnce(url, init) {
  return new Promise((resolve, reject) => {
    const req = net.request({ method: init.method, url, session: getFetchSession(), redirect: init.redirect, credentials: 'include' });
    for (const [k, v] of Object.entries(init.headers)) req.setHeader(k, v);
    init.signal.addEventListener('abort', () => { try { req.abort(); } catch {} }, { once: true });
    req.on('redirect', (status, method, target) => resolve({ redirect: target }));
    req.on('response', (r) => resolve({ status: r.statusCode, url, headers: { get: (k) => String(r.headers[k] || '') }, body: Readable.toWeb(r) }));
    req.on('error', reject);
    req.end();
  });
}

async function fetchPage(url, timeoutMs = 8000, outerSignal = null) {
  if (!webtext.isSafePublicUrl(url)) throw new Error('İzin verilmeyen adres.');
  const ctrl = new AbortController();
  const onOuter = () => ctrl.abort();
  if (outerSignal) {
    if (outerSignal.aborted) ctrl.abort();
    else outerSignal.addEventListener('abort', onOuter, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const expired = new Promise((_, reject) => {
    const stop = () => reject(new Error('Sayfa zamanında yanıt vermedi.'));
    if (ctrl.signal.aborted) stop(); else ctrl.signal.addEventListener('abort', stop, { once: true });
  });
  expired.catch(() => {});
  const inTime = (p) => Promise.race([p, expired]);
  try {
    const init = {
      method: 'GET',
      redirect: 'manual',
      signal: ctrl.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
        'Upgrade-Insecure-Requests': '1'
      }
    };
    let res = null;
    for (let next = url, hop = 0; next; hop++) {
      if (hop > MAX_REDIRECTS) throw new Error('Çok fazla yönlendirme.');
      if (!(await inTime(webtext.resolvesPublic(next, lookupAll)))) throw new Error('Adres çözümlenemedi ya da yerel ağa çıkıyor.');
      res = await inTime(requestOnce(next, init));
      next = res.redirect ? new URL(res.redirect, next).href : '';
    }
    if (!webtext.isSafePublicUrl(res.url || url)) throw new Error('Yerel ağ adresine yönlendirme engellendi.');
    const ct = res.headers.get('content-type');
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (total <= MAX_PAGE_BYTES) {
      const { done, value } = await inTime(reader.read());
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const bytes = Buffer.concat(chunks);
    const headText = Buffer.from(bytes.slice(0, 4096)).toString('latin1');
    let html;
    try { html = new TextDecoder(webtext.charsetFrom(ct, headText)).decode(bytes); } catch { html = new TextDecoder('utf-8').decode(bytes); }
    return { status: res.status, url: res.url || url, html, contentType: ct };
  } finally {
    clearTimeout(timer);
    ctrl.abort(); // yarıda bırakılan indirme (boyut sınırı, hata) arkada sürmesin; biten istekte etkisizdir
    if (outerSignal) outerSignal.removeEventListener('abort', onOuter);
  }
}

// 2. aşama: JS ile yüklenen / basit bot filtreli sayfalar için gizli, izole pencere (en fazla timeoutMs).
// Pencere HER yolda (başarı, zaman aşımı, hata, iptal, güvensiz yönlendirme) finally içinde destroy() edilir.
const RENDER_GRAB_JS = `(() => {
  const meta = (sel) => { const m = document.querySelector(sel); return m && m.content ? String(m.content) : ''; };
  return {
    text: document.body ? document.body.innerText : '',
    desc: [meta('meta[name="description"]'), meta('meta[property="og:description"]'), meta('meta[name="twitter:description"]')].filter(Boolean).join('\\n'),
    ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => s.textContent).join('\\n'),
    url: location.href,
    title: document.title
  };
})()`;

function renderOffscreen(url, timeoutMs = 8000, outerSignal = null) {
  return new Promise((resolve) => {
    const empty = { text: '', desc: '', ld: '', url, title: '' };
    if (!webtext.isSafePublicUrl(url) || (outerSignal && outerSignal.aborted)) {
      resolve(empty);
      return;
    }
    const started = Date.now();
    let done = false;
    let w = null;
    let timer = null;
    const grab = async () => {
      if (!w || w.isDestroyed()) return empty;
      try {
        const r = await Promise.race([w.webContents.executeJavaScript(RENDER_GRAB_JS, true), sleep(1500).then(() => empty)]);
        return r && typeof r === 'object' ? { ...empty, ...r } : empty;
      } catch {
        return empty;
      }
    };
    const onOuter = () => finish(false);
    const finish = async (doGrab) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onOuter);
      let out = empty;
      try {
        if (doGrab) {
          out = await grab();
          // SPA henüz dolmadıysa ve süre varsa bir kez daha bekle (Wix/React içerik sonradan gelir)
          if (String(out.text || '').length < 300 && Date.now() - started < timeoutMs - 1600 && !(outerSignal && outerSignal.aborted)) {
            await sleep(1500);
            const again = await grab();
            if (String(again.text || '').length > String(out.text || '').length) out = again;
          }
          if (out.url && !webtext.isSafePublicUrl(out.url)) out = empty;
        }
      } catch {
        out = empty;
      } finally {
        try { if (w && !w.isDestroyed()) w.destroy(); } catch {}
        w = null;
      }
      resolve(out);
    };
    if (outerSignal) outerSignal.addEventListener('abort', onOuter, { once: true });
    timer = setTimeout(() => finish(true), timeoutMs);
    try {
      getFetchSession(); // SSRF filtresi, izin reddi ve indirme engeli bu geçici (kalıcı olmayan) oturuma bağlı
      w = new BrowserWindow({
        show: false, width: 1280, height: 900, skipTaskbar: true, focusable: false,
        webPreferences: { partition: FETCH_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, images: false, backgroundThrottling: false, spellcheck: false }
      });
      w.webContents.setAudioMuted(true);
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      w.webContents.on('will-navigate', (e, navUrl) => { if (!webtext.isSafePublicUrl(navUrl)) { e.preventDefault(); finish(false); } });
      w.webContents.on('will-redirect', (e, navUrl) => { if (!webtext.isSafePublicUrl(navUrl)) { e.preventDefault(); finish(false); } });
      w.webContents.on('did-finish-load', () => setTimeout(() => finish(true), 1500));
      w.webContents.on('did-fail-load', (e, code, desc, u, isMain) => { if (isMain && code !== -3) finish(false); });
      w.webContents.on('render-process-gone', () => finish(false));
      w.loadURL(url, { userAgent: BROWSER_UA, extraHeaders: 'Accept-Language: tr-TR,tr;q=0.9,en;q=0.8\n' }).catch(() => {});
    } catch {
      finish(false);
    }
  });
}

const WALL_MESSAGE = 'Site giriş/bot korumalı; metin alınamadı. İlan/şirket metnini ilgili kutuya yapıştırabilirsin.';

async function fetchReadable(url, signal = null) {
  let page = null;
  let walled = false;
  try {
    page = await fetchPage(url, 8000, signal);
  } catch (err) {
    page = null;
  }
  let text = '';
  let ldJob = '';
  let ldOrg = '';
  let title = '';
  let finalUrl = url;
  let html = '';
  if (page) {
    html = page.html;
    finalUrl = page.url || url;
    const parsed = webtext.htmlToText(html);
    const ld = webtext.extractLdJson(html);
    title = parsed.title;
    ldJob = ld.job;
    ldOrg = ld.org;
    text = [parsed.description, parsed.text].filter(Boolean).join('\n');
    walled = webtext.detectWall(page.status, html, text, finalUrl);
    if (!walled && page.status >= 400) walled = page.status !== 404;
  }
  // 2. aşama: 403/503/meydan okuma, sayfa yok ya da metin yetersizse (SPA / Wix / React) gizli pencereyle dene
  if (webtext.needsRender({ status: page ? page.status : 0, text, walled, ldJob, hasPage: !!page }) && !(signal && signal.aborted)) {
    const r = await renderOffscreen(url, 8000, signal);
    const ld = webtext.extractLdJson(r.ld || '');
    const t = webtext.tidy([r.desc, r.text].filter(Boolean).join('\n'), 15000);
    const rUrl = r.url || finalUrl;
    const rWalled = !t || webtext.detectWall(200, '', t, rUrl);
    if (webtext.preferRendered({ text, walled }, { text: t, walled: rWalled })) {
      text = t;
      title = r.title || title;
      finalUrl = rUrl;
      walled = false;
    }
    ldJob = ldJob || ld.job;
    ldOrg = ldOrg || ld.org;
  }
  return { text, ldJob, ldOrg, title, finalUrl, html, walled };
}

async function webFetch(req, signal = null) {
  const url = webtext.normalizeUrl(req && req.url);
  if (!url) return { ok: false, message: 'Geçersiz veya yerel URL. Örnek: https://www.sirket.com.tr' };
  const kind = req && req.kind === 'jd' ? 'jd' : 'company';
  const main = await fetchReadable(url, signal);
  if (main.walled && !main.ldJob) return { ok: false, blocked: true, message: WALL_MESSAGE, url: main.finalUrl };

  if (kind === 'jd') {
    const text = webtext.tidy([main.title, main.ldJob, main.ldJob ? '' : main.text].filter(Boolean).join('\n'), 12000);
    if (text.length < 200) return { ok: false, blocked: main.walled, message: main.walled ? WALL_MESSAGE : 'Sayfadan yeterli ilan metni alınamadı. Metni kutuya yapıştırabilirsin.' };
    return { ok: true, url: main.finalUrl, title: main.title, text };
  }

  // Şirket: "Hakkımızda / About" sayfasını da dene (öncelikli bilgi)
  let about = '';
  const candidates = [];
  const link = webtext.findAboutLink(main.html, main.finalUrl);
  if (link) candidates.push(link);
  try {
    const origin = new URL(main.finalUrl).origin;
    ['/hakkimizda', '/about', '/about-us', '/kurumsal'].forEach((p) => candidates.push(origin + p));
  } catch {}
  for (const c of candidates.slice(0, 3)) {
    if (signal && signal.aborted) break;
    if (c === main.finalUrl || !webtext.isSafePublicUrl(c)) continue;
    try {
      const pg = await fetchPage(c, 5000, signal);
      if (pg.status >= 400) continue;
      const t = webtext.htmlToText(pg.html).text;
      if (t.length > 300 && !webtext.detectWall(pg.status, pg.html, t, pg.url)) { about = t; break; }
    } catch {}
  }
  const text = webtext.tidy([main.title, main.ldOrg, about, main.text].filter(Boolean).join('\n'), 12000);
  if (text.length < 200) return { ok: false, blocked: main.walled, message: main.walled ? WALL_MESSAGE : 'Siteden yeterli metin alınamadı.' };
  return { ok: true, url: main.finalUrl, title: main.title, text, hasAbout: !!about };
}

const webRequests = new Set();
function abortWebRequests() {
  for (const ctrl of webRequests) ctrl.abort();
  webRequests.clear();
}
safeOn('web-abort', abortWebRequests);
safeHandle('web-fetch', async (e, req) => {
  const ctrl = new AbortController();
  webRequests.add(ctrl);
  let timer = null;
  try {
    return await Promise.race([
      webFetch(req, ctrl.signal),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          ctrl.abort();
          resolve({ ok: false, message: 'Site 25 sn içinde yanıt vermedi.' });
        }, 25000);
      })
    ]);
  } catch (err) {
    ctrl.abort();
    return { ok: false, message: `Sayfa alınamadı: ${(err && err.message) || err}` };
  } finally {
    webRequests.delete(ctrl);
    clearTimeout(timer);
  }
});

/* ============================================================
 * Ekran / ses yakalama izni (sistem sesi = loopback)
 * ============================================================ */
function setupDisplayMediaHandler() {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const yetkili = () => winAlive() && !!request.frame && request.frame === win.webContents.mainFrame;
    if (!yetkili()) return callback({});
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        if (yetkili() && sources && sources.length > 0) callback({ video: sources[0], audio: 'loopback' });
        else callback({});
      })
      .catch((err) => {
        console.error('[DisplayMedia]', err);
        callback({});
      });
  });
  // Yalnızca mikrofon / ekran izinleri; diğer her şey reddedilir
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details = {}) => {
    const ana = winAlive() && wc === win.webContents;
    const yardim = rehber?.pencere();
    const rehberMi = !!yardim && !yardim.isDestroyed() && wc === yardim.webContents;
    if (!details.isMainFrame || !(ana || rehberMi)) return cb(false);
    if (permission === 'media') return cb(details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio');
    cb((ana && permission === 'display-capture') || permission === 'clipboard-sanitized-write');
  });
}

/* ============================================================
 * Global kısayollar — çakışanlar kullanıcıya bildirilir
 * (pencere odak almadığı için tüm navigasyon global kısayolla yapılır)
 * ============================================================ */
function registerShortcuts() {
  failedShortcuts = [];
  const safeRegister = (accel, fn) => {
    try {
      if (globalShortcut.isRegistered(accel)) globalShortcut.unregister(accel);
      const ok = globalShortcut.register(accel, () => {
        try { fn(); } catch (err) { console.error(`[Shortcut:${accel}]`, err); }
      });
      if (!ok) failedShortcuts.push(accel);
    } catch {
      failedShortcuts.push(accel);
    }
  };

  safeRegister('CommandOrControl+Shift+H', () => {
    if (!winAlive()) return;
    if (ekranda()) win.hide();
    else showWindowInactive(); // küçültülmüş pencereyi de geri getirir
  });
  safeRegister('CommandOrControl+Shift+S', () => sendToRenderer('trigger-screen-solve'));
  safeRegister('CommandOrControl+Shift+G', gozModuDegistir);
  safeRegister('CommandOrControl+Shift+R', rehberAc);
  safeRegister('CommandOrControl+Shift+A', () => sendToRenderer('trigger-ask'));
  safeRegister('CommandOrControl+Shift+X', () => sendToRenderer('trigger-cancel'));
  safeRegister('CommandOrControl+Shift+1', () => sendToRenderer('trigger-refine', 'shorten'));
  safeRegister('CommandOrControl+Shift+2', () => sendToRenderer('trigger-refine', 'example'));
  safeRegister('CommandOrControl+Shift+Up', () => sendToRenderer('scroll-answers', -1));
  safeRegister('CommandOrControl+Shift+Down', () => sendToRenderer('scroll-answers', 1));
  safeRegister('CommandOrControl+Shift+T', () => tiklamaGecisi(!isClickThrough));

  if (failedShortcuts.length) {
    console.warn('[Shortcut] Başka bir uygulama tarafından kullanılıyor:', failedShortcuts.join(', '));
    sendToRenderer('shortcut-conflict', failedShortcuts.slice());
  }
}

/* ============================================================
 * Pencere
 * ============================================================ */
const PENCERE_SIMGESI = path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
function createWindow() {
  const db = readDB();
  const savedOpacity = parseFloat(db.windowOpacity);
  const initialOpacity = Number.isFinite(savedOpacity) ? Math.min(1, Math.max(MIN_OPACITY, savedOpacity)) : 0.94;
  normalBounds = normalizeNormalBounds(db.windowBounds);

  win = new BrowserWindow({
    ...normalBounds,
    title: 'Copilot PRO', // küçültülünce görev çubuğunda bu ad ve simge görünür; kurulu sürümde simge .exe'den gelir
    ...(!app.isPackaged && fs.existsSync(PENCERE_SIMGESI) ? { icon: PENCERE_SIMGESI } : {}),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    alwaysOnTop: true,
    frame: false,
    transparent: true,
    skipTaskbar: true,
    movable: true,
    resizable: true,
    opacity: initialOpacity,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setBackgroundThrottling(false);
  win.setContentProtection(true);

  // Harici sayfa açma / yönlendirme kapalı (güvenlik)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.once('ready-to-show', () => {
    if (winAlive()) win.show();
  });

  win.on('moved', rememberNormalBounds);
  win.on('resized', rememberNormalBounds);
  // Göz Teması şeridi tutamacından (üst satır, sol kenar) fareyle serbestçe taşınır; boyutu sabittir
  win.on('will-move', (e) => { if (gozOnce) gozTasindi = true; else if (buyuk) e.preventDefault(); }); // büyük pencere yerinde durur
  win.on('will-resize', (e) => { if (gozOnce || buyuk) e.preventDefault(); });
  win.on('page-title-updated', (e) => e.preventDefault()); // sayfanın başlığı yok; ad "index.html" olmasın
  win.on('maximize', () => buyukYaz(true));
  win.on('unmaximize', () => buyukYaz(false));
  win.on('minimize', () => { kucuk = true; gorevCubugu(); }); // Win+M gibi dışarıdan küçültmede de görev çubuğunda yeri olur
  win.on('restore', () => {
    kucuk = false;
    gorevCubugu();
    setTimeout(gorevCubugu, 500); // geri gelme canlandırması bitince bir kez daha eşitlenir
    win.setContentProtection(isContentProtected);
    win.setAlwaysOnTop(true, 'screen-saver');
    if (ekranDegisti) { ekranDegisti = false; ensureOnScreen(); }
    sendToRenderer('window-shown');
  });
  win.on('session-end', () => { shuttingDown = true; flushSync(true); }); // Windows oturum kapanışı
  win.on('closed', () => {
    releaseRenderer();
    if (rehber) rehber.kapat(); // rehber açıkken ana pencere kapanırsa uygulama arkada kalmasın
    clearTimeout(boundsSaveTimer);
    gozOnce = null;
    buyuk = kucuk = gozBuyuktu = camBuyuktu = false;
    win = null;
  });

  win.webContents.on('did-start-navigation', (_event, details, sameDocument, mainFrame) => {
    const main = typeof details === 'object' ? details.isMainFrame : mainFrame;
    const same = typeof details === 'object' ? details.isSameDocument : sameDocument;
    if (main && !same) releaseRenderer();
  });
  win.webContents.on('render-process-gone', (e, details) => {
    console.error('[Renderer] Süreç sonlandı:', details && details.reason);
    releaseRenderer();
    if (shuttingDown || !details || details.reason === 'clean-exit') return;
    const now = Date.now();
    rendererCrashTimes = rendererCrashTimes.filter((t) => now - t < 60000);
    rendererCrashTimes.push(now);
    if (rendererCrashTimes.length > MAX_RENDERER_RELOADS) {
      console.error('[Renderer] 60 sn içinde art arda çöktü; otomatik yenileme durduruldu (uygulamayı yeniden başlatın).');
      return;
    }
    setTimeout(() => { if (winAlive()) win.webContents.reload(); }, 500 * rendererCrashTimes.length);
  });

  win.webContents.on('did-finish-load', () => {
    // Renderer yeniden yüklendiğinde arayüz "Gizli: AÇIK" varsayılanıyla başlar; işletim sistemi penceresi de senkron tutulur
    isContentProtected = true;
    if (winAlive()) win.setContentProtection(true);
    if (rehber) rehber.gizlilik(true);
    if (failedShortcuts.length) sendToRenderer('shortcut-conflict', failedShortcuts.slice());
    if (isCamMode) sendToRenderer('cam-mode-changed', true);
    if (gozOnce) sendToRenderer('goz-modu-changed', true);
    if (buyuk) sendToRenderer('pencere-buyuk-changed', true);
    if (isClickThrough) sendToRenderer('click-through-changed', true);
  });

  win.loadFile(path.join(__dirname, 'index.html'));
}

app.on('second-instance', () => {
  if (!winAlive()) return;
  if (!ekranda()) showWindowInactive();
  else win.setAlwaysOnTop(true, 'screen-saver');
});

// Açılışta tek seferlik geçiş: düz metin anahtarlar şifrelenir; eski yedekte de düz metin kalmaz
async function migrateSecrets() {
  const db = readDB();
  if (dbReadBlocked) return;
  const yeniApi = await kasa.hazirla();
  const changed = yeniApi ? await kasa.gecir(db) : encryptSecrets(db);
  // Önceki bir yarım geçişte yalnız yedekte açık anahtar kalmış olabilir.
  if (!changed) {
    try {
      const backup = JSON.parse(fs.readFileSync(dbBakFile, 'utf8').replace(/^\uFEFF/, ''));
      if (isPlainObject(backup) && SECRET_KEYS.some(k => Object.hasOwn(backup, k))) {
        fs.writeFileSync(dbBakTmpFile, diskJson(backup), 'utf8');
        fs.renameSync(dbBakTmpFile, dbBakFile);
      }
    } catch (err) { if (err.code !== 'ENOENT') console.warn('[DB] Yedek kontrol edilemedi.'); }
    return;
  }
  lastGoodJson = null;
  try {
    const json = diskJson(db);
    ensureDbDir();
    for (const [file, tmp] of [[dbFile, dbSyncTmpFile], [dbBakFile, dbBakTmpFile]]) {
      fs.writeFileSync(tmp, json, 'utf8');
      yerineKoy(tmp, file, json);
    }
    lastGoodJson = json;
    lastBackupAt = Date.now();
    console.log('[DB] Düz anahtar alanları kaldırıldı.');
  } catch (err) {
    console.error('[DB] Anahtar şifreleme geçişi yazılamadı:', err.message);
    dirty = true;
  }
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  readDB();
  await migrateSecrets();
  if (dirty) scheduleWrite();
  setupDisplayMediaHandler();
  createWindow();
  registerShortcuts();
  try {
    updater = require('./updater').setupAutoUpdate({ app, getWin: () => (winAlive() ? win : null), isListening: () => listeningActive });
  } catch (err) {
    console.warn('[Güncelleme] başlatılamadı:', err && err.message);
  }

  screen.on('display-removed', ensureOnScreen);
  screen.on('display-metrics-changed', ensureOnScreen);

  app.on('activate', () => {
    if (!winAlive()) createWindow();
  });
}).catch((err) => {
  console.error('[App] Başlatma hatası:', err);
  app.quit();
});

let waitingForKeys = false;
app.on('before-quit', (event) => {
  // Anahtar şifrelemesi sürüyorsa (en çok birkaç sn) bitmesini bekle: yeni girilen anahtar kaybolmasın
  if (kasa.pending()) {
    event.preventDefault();
    if (!waitingForKeys) {
      waitingForKeys = true;
      kasa.settled().finally(() => { waitingForKeys = false; app.quit(); });
    }
    return;
  }
  updater?.dispose?.();
  mevzuatDenetim?.durdur();
  if (winAlive() && !isCamMode && !gozOnce && !buyuk && !win.isMinimized()) {
    readDB().windowBounds = win.getBounds();
    dirty = true;
  }
  shuttingDown = true;
  abortAllLlmJobs();
  abortWebRequests();
  flushSync();
});

app.on('will-quit', () => {
  if (ikinciEkran) ikinciEkran.kapat();
  if (belgeKopru) belgeKopru.temizle();
  if (rehber) rehber.kapat();
  if (uyandirma) uyandirma.dur();
  globalShortcut.unregisterAll();
  if (powerBlockerId !== -1) {
    try { powerSaveBlocker.stop(powerBlockerId); } catch {}
    powerBlockerId = -1;
  }
  // before-quit sırasında uçuştaki asenkron yazım bitmiş olabilir → son hali kesin yaz
  flushSync(true);
});

app.on('window-all-closed', () => {
  app.quit();
});

process.on('uncaughtException', (err) => {
  console.error('[Main] Yakalanmamış hata:', err);
});
process.on('unhandledRejection', (err) => {
  console.error('[Main] Yakalanmamış promise reddi:', err);
});
