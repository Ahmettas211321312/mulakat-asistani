'use strict';
/* Üst başlık: pencere düğmeleri (=, —, ❐), mod seçici ve alt şerit. Ana süreç testleri gerçek index.js'i, arayüz testleri gerçek index.html ve bütün betikleri çalıştırır. */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { main } = require('./canli_ortam.js');
const { sayfaAc, src } = require('./sahte_sayfa.js');

/* ================= 1) Ana süreç ================= */
/* Windows'taki saydam pencere gibi davranır (Electron native_window_views.cc):
 *  • maximize() pencereyi çalışma alanına yayar ve olayı hemen gönderir; isMaximized() sınırların çalışma alanıyla birebir aynı olmasına bakar
 *  • küçültülmüş pencere isVisible() === false sayılır; showInactive() onu geri getirir. pay: %125 ölçekte çalışma alanına bir piksel eksik oturma */
function ac({ alanlar = [{ x: 0, y: 0, width: 1920, height: 1040 }], pay = 0, dosyalar } = {}) {
  const ekran = { liste: alanlar.map((a) => ({ workArea: a, bounds: a })) }; const kisayol = {};
  const icinde = (b) => { const x = b.x + b.width / 2; const y = b.y + b.height / 2; return ekran.liste.find(({ workArea: a }) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) || ekran.liste[0]; };
  class Pencere extends EventEmitter {
    constructor(o) { super(); this.o = o; this.b = { x: o.x, y: o.y, width: o.width, height: o.height }; this.iz = []; this.giden = []; this.kucuk = false; this.gorunur = true; this.webContents = Object.assign(new EventEmitter(), { mainFrame: { ana: true }, isDestroyed: () => false, send: (...a) => this.giden.push(a), setWindowOpenHandler() {}, setBackgroundThrottling() {} }); ['loadFile', 'setVisibleOnAllWorkspaces', 'setMinimumSize', 'setResizable', 'setOpacity', 'setIgnoreMouseEvents', 'focus'].forEach((k) => { this[k] = () => {}; }); }
    isDestroyed() { return false; } isMinimized() { return this.kucuk; } isVisible() { return this.gorunur && !this.kucuk; } getBounds() { return { ...this.b }; }
    isMaximized() { return !this.kucuk && ['x', 'y', 'width', 'height'].every((k) => this.b[k] === icinde(this.b).workArea[k]); }
    setBounds(b) { this.b = { ...b }; this.emit('moved'); }
    maximize() { this.iz.push('maximize'); this.once_ = { ...this.b }; const a = icinde(this.b).workArea; this.b = { ...a, width: a.width - pay }; this.emit('maximize'); }
    unmaximize() { if (!this.isMaximized()) return; this.iz.push('unmaximize'); this.b = { ...this.once_ }; this.emit('unmaximize'); }
    minimize() { this.iz.push('minimize'); this.kucuk = true; this.emit('minimize'); }
    restore() { this.iz.push('restore'); if (!this.kucuk) return; this.kucuk = false; this.emit('restore'); }
    showInactive() { this.iz.push('goster'); this.gorunur = true; if (this.kucuk) { this.kucuk = false; this.emit('restore'); } }
    hide() { this.iz.push('gizle'); this.gorunur = false; } setSkipTaskbar(v) { this.iz.push(v ? 'cubuktan-cik' : 'cubuga-gir'); this.cubukta = !v; }
    setContentProtection(v) { this.koruma = v; } setAlwaysOnTop(...a) { this.ust = a; }
  }
  const h = main(dosyalar, { BrowserWindow: Pencere, screen: { on() {}, getPrimaryDisplay: () => ekran.liste[0], getAllDisplays: () => ekran.liste, getDisplayMatching: icinde, getDisplayNearestPoint: () => ekran.liste[0], getCursorScreenPoint: () => ({ x: 9, y: 9 }) }, globalShortcut: { isRegistered: () => false, register: (k, f) => { kisayol[k] = f; return true; } } });
  h.run('setTimeout = (f) => { f(); return 1; }'); h.run('createWindow(); registerShortcuts()'); const w = h.run('win'); w.b = { x: 1407, y: 33, width: 471, height: 655 }; w.emit('moved'); w.iz.length = w.giden.length = 0;
  const bas = (kanal, e = { sender: w.webContents, senderFrame: w.webContents.mainFrame }) => h.ipc[kanal](e); const izin = (olay) => { let v = true; w.emit(olay, { preventDefault: () => { v = false; } }, {}); return v; };
  return { h, w, ekran, kisayol, bas, izin, durum: () => w.giden.filter((x) => x[0] === 'pencere-buyuk-changed').map((x) => x[1]), kayitli: () => ({ ...h.run('readDB().windowBounds') }) };
}
const NORMAL = { x: 1407, y: 33, width: 471, height: 655 };

test('Pencere kanalları yalnız ana pencerenin ana çerçevesinden kabul edilir: başka pencere ve sayfa içi çerçeve hiçbir şey yapamaz', () => {
  const { h, w, bas } = ac(); const baska = { mainFrame: {} };
  for (const kanal of ['pencere-kucult', 'pencere-buyut']) {
    bas(kanal, { sender: baska, senderFrame: baska.mainFrame }); bas(kanal, { sender: w.webContents, senderFrame: { ana: false } }); bas(kanal, { sender: w.webContents, senderFrame: null });
    assert.deepEqual([w.iz, w.b, h.run('[kucuk, buyuk].join()')], [[], NORMAL, 'false,false'], kanal);
  }
  bas('pencere-buyut'); assert.deepEqual(w.iz, ['maximize']);
});

test('preload: iki kanal gönderilir, durum yalnız dinlenir; listede olmayan pencere kanalı reddedilir', () => {
  const giden = []; const dinlenen = []; let api; const ipcRenderer = { send: (...a) => giden.push(a), on: (k) => dinlenen.push(k), removeListener() {}, invoke: async () => {}, sendSync: () => ({}) };
  vm.runInNewContext(src('preload.js'), { require: () => ({ contextBridge: { exposeInMainWorld: (ad, x) => { if (ad === 'copilot') api = x; } }, ipcRenderer }), process: { platform: 'win32', versions: {} }, console, window: {}, URL });
  api.send('pencere-kucult'); api.send('pencere-buyut'); api.on('pencere-buyuk-changed', () => {}); assert.deepEqual([giden.map((x) => x[0]), dinlenen], [['pencere-kucult', 'pencere-buyut'], ['pencere-buyuk-changed']]);
  for (const f of [() => api.send('pencere-kapat'), () => api.send('pencere-buyuk-changed'), () => api.on('pencere-kucult', () => {})]) { const once = giden.length + dinlenen.length; try { f(); } catch { /* reddetme biçimi preload'un kendi işidir */ } assert.equal(giden.length + dinlenen.length, once); }
});

test('Küçült: pencere önce görev çubuğuna girer, sonra iner; gizlenmez. Geri gelince görev çubuğundan çıkar, ekran koruması ve üstte kalma tazelenir', () => {
  const { h, w, bas, izin } = ac(); h.run('isContentProtected = true'); bas('pencere-kucult');
  assert.deepEqual([w.iz.slice(0, 2), w.cubukta, w.gorunur, w.kucuk], [['cubuga-gir', 'minimize'], true, true, true]); assert.ok(!w.iz.includes('gizle')); const n = w.iz.length; bas('pencere-kucult'); assert.equal(w.iz.length, n, 'ikinci basış bir şey yapmaz');
  w.koruma = w.ust = null; w.restore(); // görev çubuğundaki simgeye tıklandı
  assert.deepEqual([w.cubukta, w.koruma, w.ust], [false, true, [true, 'screen-saver']]); assert.ok(w.giden.some((x) => x[0] === 'window-shown')); assert.deepEqual(w.b, NORMAL);
  assert.equal(w.o.title, 'Copilot PRO'); assert.equal(izin('page-title-updated'), false, 'görev çubuğundaki ad "index.html" olmaz');
  assert.match(src('index.js'), /backgroundThrottling: false/, 'küçükken dinleme ve zamanlayıcılar yavaşlamaz'); const dinle = /win\.on\('minimize',[^\n]*/.exec(src('index.js'))[0]; assert.doesNotMatch(dinle, /stop|abort|hide|throttl/i, 'küçültme dinlemeye dokunmaz');
});

test('Küçültülen pencere kaybolmaz: Ctrl+Shift+H, ikinci açılış ve sesli "göster" geri getirir; Win+M gibi dışarıdan küçültmede de görev çubuğunda yeri olur', () => {
  const { h, w, bas, kisayol } = ac(); const H = kisayol['CommandOrControl+Shift+H']; bas('pencere-kucult'); H(); assert.deepEqual([w.kucuk, w.gorunur, w.cubukta], [false, true, false], 'kısayol önce geri getirir, gizlemez');
  H(); assert.equal(w.gorunur, false); H(); assert.equal(w.gorunur, true, 'küçültme yokken eskisi gibi gizler ve gösterir');
  bas('pencere-kucult'); h.olay['second-instance'](); assert.equal(w.kucuk, false); bas('pencere-kucult'); assert.equal(h.run('SESLI_ISLEM.goster()'), true); assert.equal(w.kucuk, false);
  w.minimize(); assert.equal(w.cubukta, true); w.restore(); assert.equal(w.cubukta, false);
});

test('Büyüt / eski boyut: çalışma alanına yayılır ve aynı yere aynı boyutla döner; simge pencere olaylarından bildirilir', () => {
  const { w, bas, durum, izin, kayitli } = ac(); bas('pencere-buyut'); assert.deepEqual([w.b, durum()], [{ x: 0, y: 0, width: 1920, height: 1040 }, [true]]);
  assert.deepEqual([izin('will-move'), izin('will-resize')], [false, false], 'büyük pencere sürüklenmez'); w.emit('moved'); w.emit('resized'); assert.deepEqual(kayitli(), NORMAL, 'büyükken kapanırsa sonraki açılış normal boyuttadır');
  bas('pencere-buyut'); assert.deepEqual([w.b, durum()], [NORMAL, [true, false]]); assert.deepEqual([izin('will-move'), izin('will-resize')], [true, true]);
  w.maximize(); assert.deepEqual(durum(), [true, false, true], 'durum düğmeden değil olaydan gelir'); w.unmaximize(); assert.equal(durum().at(-1), false);
});

test('Büyüt: %125 ölçekte pencere çalışma alanına bir piksel eksik otursa da ikinci basış eski boyuta döndürür; sayfa yenilenince durum yeniden bildirilir', () => {
  const { w, bas, durum } = ac({ pay: 1 }); bas('pencere-buyut'); assert.equal(w.isMaximized(), false); w.giden.length = 0; w.webContents.emit('did-finish-load'); assert.deepEqual(durum(), [true]);
  bas('pencere-buyut'); assert.deepEqual([w.b, durum()], [NORMAL, [true, false]]);
});

test('Büyükken Göz Teması ve kamera modu kendi boyutunu alır; kapanınca pencere yine büyük, sonra eski boyuta birebir döner', () => {
  const { h, w, bas, kayitli } = ac(); const buyuk = { x: 0, y: 0, width: 1920, height: 1040 };
  for (const [kanal, en] of [['goz-modu', 640], ['toggle-cam-mode', 840]]) {
    bas('pencere-buyut'); bas(kanal); assert.equal(w.b.width, en, kanal); assert.equal(h.run('buyuk'), false); assert.deepEqual(kayitli(), NORMAL); if (kanal === 'goz-modu') { bas('pencere-buyut'); assert.equal(w.b.height, 120, 'şeridin boyutu değişmez'); }
    bas(kanal); assert.deepEqual([w.b, h.run('buyuk')], [buyuk, true], kanal); bas('pencere-buyut'); assert.deepEqual(w.b, NORMAL, kanal);
  }
  bas('toggle-cam-mode'); bas('pencere-buyut'); assert.deepEqual([w.b, h.run('isCamMode')], [buyuk, false], 'kamera modundan büyütmek kamerayı kapatır');
});

test('Küçükken monitör çıkarılırsa pencere geri gelince görünür alana alınır; büyük pencere yeni çalışma alanına oturur', () => {
  const sag = { x: 1920, y: 0, width: 1920, height: 1040 }; const { h, w, ekran, bas } = ac({ alanlar: [{ x: 0, y: 0, width: 1920, height: 1040 }, sag] }); w.b = { x: 2500, y: 100, width: 471, height: 655 }; w.emit('moved'); bas('pencere-kucult'); ekran.liste = ekran.liste.slice(0, 1);
  h.run('ensureOnScreen()'); assert.equal(w.b.x, 2500, 'küçükken dokunulmaz'); h.run('showWindowInactive()'); assert.ok(w.b.x + w.b.width <= 1920, JSON.stringify(w.b));
  bas('pencere-buyut'); for (const alan of [{ x: 0, y: 0, width: 1366, height: 728 }, { x: 0, y: 0, width: 2560, height: 1400 }]) { ekran.liste = [{ workArea: alan, bounds: alan }]; h.run('ensureOnScreen()'); assert.deepEqual(w.b, alan); }
});

/* ================= 2) Arayüz ================= */
const esitle = (h) => h.run('ARAYUZ.esitle()'); // sahte sayfada MutationObserver boştur; gerçek pencerede kendiliğinden çalışır (e2e/app.spec.js)
const mod = (h) => h.belge.dataset.mod; const basili = (h) => ['canliBtn', 'provaBtn', 'studyoBtn', 'beyanBtn', 'masrafBtn', 'mevzuatBtn'].filter((id) => h.el(id).getAttribute('aria-pressed') === 'true');

test('=: Masraf, Beyan, Prova, Stüdyo, Ayarlar ve Notlar açıkken tek tıkla ana görünüme döner; bilgisayarda da telefonda da', () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); assert.deepEqual([mod(h), basili(h)], ['canli', ['canliBtn']]);
    for (const [dugme, panel, ad] of [['masrafBtn', 'masrafPanel', 'masraf'], ['mevzuatBtn', 'mevzuatPanel', 'mevzuat'], ['beyanBtn', 'beyanPanel', 'beyan'], ['provaBtn', 'provaPanel', 'prova'], ['studyoBtn', 'studyoPanel', 'studyo'], ['settingsBtn', 'settings', 'canli'], ['notesBtn', 'notesPanel', 'canli']]) for (const donus of ['anaMenuBtn', 'canliBtn']) {
      h.el(dugme).click(); esitle(h); assert.ok(h.acik(panel), panel); assert.equal(mod(h), ad); if (ad !== 'canli') assert.deepEqual(basili(h), [dugme]); assert.ok(h.belge.classList.contains('panelli'));
      h.el(donus).click(); assert.deepEqual([h.acik(panel), mod(h), h.belge.classList.contains('panelli')], [false, 'canli', false], `${panel} ${donus} mobil:${mobil}`);
    }
  }
});

test('Telefonda yalnız —, ❐ ve × gizlenir; = görünür ve çalışır. Bilgisayarda dördü de durur, — ve ❐ kendi kanalına gider', () => {
  const gizli = (h) => ['anaMenuBtn', 'kucultBtn', 'buyutBtn', 'hideBtn'].filter((id) => h.el(id).hidden); const p = sayfaAc({ mobil: true }); assert.deepEqual(gizli(p), ['kucultBtn', 'buyutBtn', 'hideBtn']); p.el('kucultBtn').click(); p.el('buyutBtn').click(); assert.equal(p.events.filter((e) => /^pencere-/.test(e[0])).length, 0);
  const h = sayfaAc(); assert.deepEqual(gizli(h), []); h.el('kucultBtn').click(); h.el('buyutBtn').click(); assert.deepEqual(h.events.filter((e) => /^pencere-/.test(e[0])), [['pencere-kucult'], ['pencere-buyut']]);
  const ad = () => [h.belge.classList.contains('buyuk'), h.el('buyutBtn').title, h.el('buyutBtn').getAttribute('aria-label')]; assert.deepEqual(ad(), [false, 'Büyüt', 'Büyüt'], 'tıklamak simgeyi değiştirmez'); h.yay('pencere-buyuk-changed', true); assert.deepEqual(ad(), [true, 'Eski boyuta dön', 'Eski boyuta dön']); h.yay('pencere-buyuk-changed', false); assert.deepEqual(ad(), [false, 'Büyüt', 'Büyüt']);
  h.el('hideBtn').click(); assert.equal(h.giden('hide-window').length, 1, '× eski güvenli kapanış yolundadır');
});

test('Alt şerit: Masraf, Beyan ve Stüdyo\'da kapalı başlar, tek tıkla açılıp kapanır; kapalıyken gelen cevap sayılır; canlı görünümde alan hep açıktır', () => {
  const h = sayfaAc(); const b = h.el('altSeritBtn'); const kapali = () => h.belge.classList.contains('serit-kapali'); const kart = () => h.run("showCard('Soru', 'Cevap', 'tech', 'TEKNİK', 'full')"); assert.deepEqual([kapali(), b.hidden], [false, true]); kart();
  for (const id of ['masrafBtn', 'beyanBtn', 'studyoBtn', 'mevzuatBtn']) { h.el(id).click(); esitle(h); assert.deepEqual([kapali(), b.hidden, b.getAttribute('aria-expanded'), b.textContent], [true, false, 'false', 'Cevaplar'], id); }
  kart(); kart(); esitle(h); b.click(); assert.deepEqual([kapali(), b.getAttribute('aria-expanded')], [false, 'true']); b.click(); assert.ok(kapali()); h.el('masrafBtn').click(); esitle(h); assert.ok(kapali(), 'her ekranın seçimi ayrıdır'); h.el('studyoBtn').click(); esitle(h); b.click(); h.el('masrafBtn').click(); esitle(h); h.el('studyoBtn').click(); esitle(h); assert.ok(!kapali(), 'seçim hatırlanır');
  h.el('provaBtn').click(); esitle(h); assert.deepEqual([kapali(), b.hidden], [false, false]); h.el('canliBtn').click(); assert.deepEqual([kapali(), b.hidden], [false, true]);
});

test('Ana menüye sesle de dönülür', async () => {
  const h = sayfaAc(); h.el('masrafBtn').click(); esitle(h); h.yay('sesli-komut', 'ana menüye dön'); for (let t = 0; t < 3000; t += 25) { await h.tik(); h.ilerlet(25); } assert.equal(h.acik('masrafPanel'), false); assert.match(h.toast(), /Canlı mülakat ekranı/);
});

test('Opaklık kutusu yalnız düğmesiyle açılır; fare ayrılınca, odak gidince ve kaydırıcı sürüklenirken açık kalır; dış basış, ikinci tıklama ve Esc kapatır', () => {
  const h = sayfaAc({ seed: { windowOpacity: '0.8' } }); const [kutu, dugme, s] = ['opaklikKutu', 'opaklikBtn', 'opacitySlider'].map(h.el); const olay = (k, tur, ek) => (typeof k === 'string' ? h.el(k) : k).ates(tur, { bubbles: true, ...ek }); const yuzde = () => h.el('opaklikDeger').textContent; const odak = () => h.sayfa.document.activeElement?.id; // öğenin kendisi karşılaştırılırsa hata metni bütün sayfayı yazmaya kalkar
  const acik = () => { const a = !kutu.hidden; assert.deepEqual([dugme.getAttribute('aria-expanded'), h.belge.classList.contains('opaklik-acik')], [String(a), a]); return a; }; const ac_ = () => { olay(dugme, 'pointerdown'); dugme.click(); assert.ok(acik()); };
  assert.equal(acik(), false); for (const t of ['pointerenter', 'mouseenter', 'mouseover', 'focus', 'focusin']) olay(dugme, t); assert.equal(acik(), false, 'üzerine gelmek ve odak açmaz'); ac_(); assert.equal(yuzde(), '%80'); assert.equal(odak(), 'opacitySlider', 'ok tuşları hemen çalışır');

  // Tutamaç kutunun içinde tutulur, dışarı sürüklenir ve orada bırakılır: tarayıcı bunun ardından ortak üst öğede bir "click" üretir
  olay(s, 'pointerdown'); for (const [v, y] of [['0.79', '%79'], ['0.62', '%62'], ['0.35', '%35'], ['1', '%100'], ['0.85', '%85']]) { s.value = v; olay(s, 'input'); assert.deepEqual([acik(), yuzde(), s.getAttribute('aria-valuetext'), h.giden('set-opacity').at(-1)[1]], [true, y, y, v]); }
  for (const [k, t] of [[kutu, 'pointerleave'], [kutu, 'mouseleave'], [kutu, 'mouseout'], ['answerBox', 'pointermove'], ['answerBox', 'pointerup'], ['answerBox', 'mouseup'], ['popupRoot', 'click'], ['answerBox', 'click'], [s, 'lostpointercapture'], [s, 'change'], [s, 'blur'], [s, 'focusout'], [dugme, 'mouseleave'], [dugme, 'blur'], [dugme, 'focusout'], [h.belge, 'blur'], [h.belge, 'mouseleave']]) { olay(k, t); assert.ok(acik(), `${t} kapatmamalı`); }
  for (const key of ['ArrowLeft', 'Home', 'Tab', 'Enter', 'a']) { olay(s, 'keydown', { key }); assert.ok(acik(), key); } for (const k of [kutu, s, 'opaklikDeger']) { olay(k, 'pointerdown'); assert.ok(acik(), 'kutunun içi dışarısı sayılmaz'); } h.ilerlet(120000); assert.ok(acik(), 'süreyle de kapanmaz'); assert.equal(h.db.windowOpacity, '0.85');

  olay('answerBox', 'pointerdown'); assert.equal(acik(), false, 'dışarı basınca, bırakmayı beklemeden'); for (const k of [h.belge.querySelector('.topbar'), h.belge.querySelector('.aracbar'), 'masrafBtn', 'transcriptBox']) { ac_(); olay(k, 'pointerdown'); assert.equal(acik(), false); }
  ac_(); olay(dugme.children[0], 'pointerdown'); assert.ok(acik(), 'düğmenin simgesi dışarısı değildir: kapanıp yeniden açılmaz'); dugme.click(); assert.equal(acik(), false, 'ikinci tıklama'); ac_(); olay(s, 'keydown', { key: 'Escape' }); assert.deepEqual([acik(), odak()], [false, 'opaklikBtn'], 'Esc, odak düğmeye döner');
});

test('Opaklık yüzdesi sesli komutla da güncellenir; kutu ve düğmesi telefonda yoktur', async () => {
  const h = sayfaAc(); assert.equal(h.el('opaklikDeger').textContent, '%94', 'açılışta pencerenin gerçek değeri'); h.yay('sesli-komut', 'opaklığı yüzde 70 yap'); for (let t = 0; t < 3000; t += 25) { await h.tik(); h.ilerlet(25); } assert.deepEqual([h.el('opaklikDeger').textContent, h.el('opaklikKutu').hidden], ['%70', true]);
  const p = sayfaAc({ mobil: true }); assert.deepEqual([p.el('opaklikBtn').hidden, p.el('opaklikKutu').hidden, p.el('opaklikBtn').disabled], [true, true, true]);
});

/* ================= 3) Kırmızı çizgiler ================= */
test('Başlık: dört düğme ince SVG simgelidir ve sürüklemez, boş alan sürükler; satır içi olay, innerHTML ve eval yok; ikincil mülakat ayarları yalnız araç çubuğundadır', () => {
  const s = src('index.html'); const govde = s.slice(s.indexOf('<body')); const bas = govde.slice(govde.indexOf('class="topbar"'), govde.indexOf('class="aracbar"')); const arac = govde.slice(govde.indexOf('class="aracbar"'), govde.indexOf('id="notesPanel"'));
  for (const id of ['anaMenuBtn', 'kucultBtn', 'buyutBtn', 'hideBtn']) assert.match(bas, new RegExp(`<button id="${id}"[^>]*aria-label="[^"]+"[^>]*><svg [^>]*aria-hidden="true">`), id); assert.ok(['anaMenuBtn', 'kucultBtn', 'buyutBtn', 'hideBtn'].map((id) => bas.indexOf(`id="${id}"`)).every((x, i, l) => x > 0 && (!i || x > l[i - 1])), 'sıra: =, —, ❐, ×');
  for (const id of ['canliBtn', 'provaBtn', 'studyoBtn', 'beyanBtn', 'masrafBtn', 'mevzuatBtn', 'protectBtn', 'opaklikBtn', 'settingsBtn']) assert.ok(bas.includes(`id="${id}"`), id); for (const id of ['audioSource', 'paceSelect', 'lang', 'mode', 'autoBtn', 'tpBtn', 'tur2Btn', 'camBtn', 'gozBtn']) assert.ok(arac.includes(`id="${id}"`) && !bas.includes(`id="${id}"`), id);
  assert.match(s, /html:is\(\[data-mod="studyo"\], \[data-mod="beyan"\], \[data-mod="masraf"\]\) \.aracbar \{ display: none; \}/); assert.match(s, /\.topbar \{[^}]*-webkit-app-region: drag/); assert.match(s, /:is\(\.topbar, \.aracbar\) :is\(button, select\), [^{]*\.opaklik-acik :is\(\.topbar, \.aracbar\) \{ -webkit-app-region: no-drag; \}/);
  // Sürükleme alanı belge sırasıyla hesaplanır: araç çubuğunun üstüne açılan bildirim, onay kartı ve opaklık kutusu ondan önce gelirse tıklanamaz
  for (const id of ['toastBar', 'sesliKart', 'opaklikKutu', 'opacitySlider']) assert.ok(govde.indexOf(`id="${id}"`) > govde.indexOf('class="aracbar"'), id); assert.match(s, /#toastBar, #sesliKart, #opaklikKutu, #opaklikKutu input \{ -webkit-app-region: no-drag; \}/);
  const kutu = /\n    #opaklikKutu \{([^}]*)\}/.exec(s)[1]; for (const re of [/z-index: 100/, /background: var\(--y2\)/, /border: 1px solid/, /box-shadow: 0 /]) assert.match(kutu, re); assert.doesNotMatch(s, /(?:opaklik|opacity)[^{}]*:(?:hover|focus-within|focus)\b(?!-visible)/i, 'görünürlük fareye ya da odağa bağlı değildir'); assert.doesNotMatch(src('renderer/arayuz.js'), /'(?:mouseleave|mouseout|pointerleave|blur|focusout|click|mouseup|pointerup)'/);
  assert.ok(!/\son[a-z]+=/i.test(govde)); assert.doesNotMatch(src('renderer/arayuz.js'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:/);
});
