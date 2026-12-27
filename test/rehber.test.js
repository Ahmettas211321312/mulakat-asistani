// Sesli Masaüstü Kontrolü & Ekran Rehberi testleri — gerçek fare/klavye/PowerShell çağrısı YOK (sahte Windows)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const A = require('../main/desktop_agent.js');
const R = require('../main/rehber_pencere.js');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0; let failed = 0; const q = []; const test = (n, f) => q.push([n, f]); const title = (t) => q.push([t]);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const K = [100, 200, 140, 300];
const plan = (...adimlar) => A.planCoz({ adimlar });

title('Aksiyon planı ayrıştırma');
test('geçerli JSON (kod bloğu dahil) alınır; bilinmeyen alan atılır; etiket 10 kelimede kesilir', () => {
  const p = A.planCoz('```json\n{"mesaj":"tamam","adimlar":[{"eylem":"highlight","kutu":[100,200,140,300],"sekil":"ok","etiket":"bir iki üç dört beş altı yedi sekiz dokuz on onbir","komut":"rm -rf"}]}\n```');
  assert.deepStrictEqual(p.adimlar, [{ eylem: 'highlight', etiket: 'bir iki üç dört beş altı yedi sekiz dokuz on', kutu: K, sekil: 'ok' }]);
});
test('bozuk JSON, bilinmeyen eylem, hatalı kutu, 8\'den çok adım reddedilir', () => {
  ['{', '"x"', '{}', { adimlar: [{ eylem: 'run_shell', komut: 'x' }] }, { adimlar: [{ eylem: 'click' }] }, { adimlar: [{ eylem: 'click', kutu: [0, 0, 1001, 5] }] }, { adimlar: [{ eylem: 'click', kutu: [50, 5, 40, 10] }] }, { adimlar: [{ eylem: 'click', kutu: ['1', 2, 3, 4] }] }, { adimlar: Array(9).fill({ eylem: 'scroll' }) }].forEach((x) => assert.throws(() => A.planCoz(x)));
});
test('yazılacak metinde satır sonu ve sekme boşluğa döner (gizli Enter yok); görünmez karakter etiketten ayıklanır', () => {
  assert.strictEqual(plan({ eylem: 'type_text', metin: 'a\r\nb\tc' }).adimlar[0].metin, 'a b c'); assert.ok(!/[\u202e\u200b]/.test(plan({ eylem: 'click', kutu: K, etiket: 'S\u200bil\u202e' }).adimlar[0].etiket));
});

title('Yasaklar');
test('silme/gönderme/ödeme/onay düğmesine tıklama planı yasak (TR + EN); işaretlemek serbest', () => {
  ['Sil', 'Tümünü Sil', 'Gönder', 'Beyannameyi Gönder', 'Öde', 'Ödeme Yap', 'Satın Al', 'Onayla', 'Onay', 'İmzala', 'Evet', 'Kaldır', 'SİL', 'Delete', 'Send', 'Pay now', 'Submit', 'Confirm'].forEach((e) => { assert.strictEqual(A.kapi(plan({ eylem: 'click', kutu: K, etiket: e })).karar, 'yasak', e); assert.strictEqual(A.kapi(plan({ eylem: 'highlight', kutu: K, etiket: e })).karar, 'otomatik', e); });
  ['Dosya', 'Kaydet', 'Silindir', 'Koşullu Biçimlendirme', 'Gönderilenler', 'Ödenecek KDV', 'Yeni Fiş', 'Rapor'].forEach((e) => assert.strictEqual(A.kapi(plan({ eylem: 'click', kutu: K, etiket: e })).karar, 'onay', e));
});
test('tek yasak adım bütün planı durdurur', () => assert.strictEqual(A.kapi(plan({ eylem: 'scroll' }, { eylem: 'click', kutu: K, etiket: 'Sil' })).karar, 'yasak'));
test('kabuk komutu yazdırılamaz; komut satırı/kayıt defteri açılamaz; PowerShell yalnız argümansız açılır', () => {
  ['rm -rf /', 'del C:\\x', 'format c:', 'reg add HKLM', 'Remove-Item x', 'powershell -enc AAA', 'cmd /c dir', 'x; shutdown /s', 'iex(iwr x)'].forEach((m) => assert.strictEqual(A.kapi(plan({ eylem: 'type_text', metin: m })).karar, 'yasak', m));
  ['Banka farkı bulundu', '=TOPLA(B2:B9)', 'PowerShell bilgisi', 'Tarih formatı'].forEach((m) => assert.strictEqual(A.kapi(plan({ eylem: 'type_text', metin: m })).karar, 'onay', m));
  ['cmd', 'Komut İstemi', 'regedit', 'Kayıt Defteri Düzenleyicisi', 'diskpart', 'Çalıştır', 'powershell -c x'].forEach((a) => assert.strictEqual(A.kapi(plan({ eylem: 'open_app', ad: a })).karar, 'yasak', a)); assert.strictEqual(A.kapi(plan({ eylem: 'open_app', ad: "PowerShell'i" })).karar, 'otomatik');
});
test('kullanıcı komutu: yıkıcı istek modele gitmeden reddedilir, "sil düğmesini göster" serbest', () => {
  ['bu dosyayı sil', 'maili gönder', 'rm -rf', 'faturayı öde'].forEach((k) => assert.ok(A.komutYasak(k), k)); ['Sil düğmesini göster', 'gönder butonu nerede', "Excel'i aç", "PowerShell'i aç", 'şu hatayı işaretle'].forEach((k) => assert.strictEqual(A.komutYasak(k), '', k));
});
test('kısayol tuşları beyaz listede: Delete, Alt+F4, Win+R, Ctrl+Enter, Ctrl+W yok', () => {
  ['delete', 'shift+delete', 'alt+f4', 'win+r', 'ctrl+enter', 'ctrl+w', 'ctrl+alt+delete', 'backspace', 'esc', 'ctrl', ''].forEach((t) => assert.strictEqual(A.tusCoz(t), null, t));
  assert.deepStrictEqual(A.tusCoz(['Shift', 'Control', 'L']), { ad: 'ctrl+shift+l', vk: [0x11, 0x10, 0x4C] }); assert.strictEqual(A.kapi(plan({ eylem: 'hotkey', tuslar: ['ctrl', 's'] })).karar, 'onay'); assert.strictEqual(A.kapi(plan({ eylem: 'hotkey', tuslar: ['win', 'r'] })).karar, 'yasak');
});
test('gerçek hedef denetimi: model "Tamam" dese de Windows "Sil" diyorsa tıklanmaz; terminal, parola, kendi pencere kapalı', () => {
  const c = { eylem: 'click', etiket: 'Rapor' }; const w = { hwnd: '5', pid: 9, process: 'EXCEL', title: 'Kitap1 - Excel' }; const h = (o, a = c) => A.hedefKontrol(a, o, [1]);
  assert.strictEqual(h({ win: w, el: { name: 'Rapor', names: ['Rapor'] } }), ''); assert.ok(h({ win: w, el: { name: '', names: ['', 'Sil'] } })); assert.ok(h({ win: w, el: { name: '', help: 'Gönder' } }));
  assert.ok(h({ win: { ...w, title: 'Dosyayı Sil' }, el: { name: 'Tamam', names: ['Tamam'] } })); assert.strictEqual(h({ win: w, el: { name: 'Tamam', names: ['Tamam'] } }), ''); assert.ok(h({ win: { ...w, title: 'e-Beyanname - GİB' }, el: null }), 'GİB\'de adı okunamayan düğme');
  ['powershell', 'WindowsTerminal', 'cmd', 'regedit', 'KeePass'].forEach((p) => assert.ok(h({ win: { ...w, process: p } }, { eylem: 'type_text' }), p)); assert.ok(h({ win: { ...w, title: 'Çalıştır', process: 'explorer' } }, { eylem: 'type_text' }));
  assert.ok(h({ win: w, el: { password: true } })); assert.ok(h({ win: { ...w, pid: 1 } })); assert.ok(h({ win: null }));
  assert.strictEqual(h({ win: w }, { eylem: 'hotkey', tus: 'enter' }), ''); assert.ok(h({ win: { ...w, process: 'chrome' } }, { eylem: 'hotkey', tus: 'enter' }));
});

title('Onay kapısı');
test('otomatik: highlight, open_app, bilinen adres, scroll, odak/küçült; onay: click, type, hotkey, kapat, çok adım', () => {
  const k = (...a) => A.kapi(plan(...a), "Excel'i aç").karar;
  [[{ eylem: 'highlight', kutu: K }, { eylem: 'highlight', kutu: K }], [{ eylem: 'open_app', ad: 'Excel' }], [{ eylem: 'open_url', url: 'https://www.gib.gov.tr' }], [{ eylem: 'scroll' }], [{ eylem: 'window_action', islem: 'focus' }]].forEach((a) => assert.strictEqual(k(...a), 'otomatik'));
  [[{ eylem: 'click', kutu: K }], [{ eylem: 'double_click', kutu: K }], [{ eylem: 'type_text', metin: 'x' }], [{ eylem: 'window_action', islem: 'close' }], [{ eylem: 'open_app', ad: 'Excel' }, { eylem: 'scroll' }]].forEach((a) => assert.strictEqual(k(...a), 'onay'));
});
test('adres: http, yerel ağ, kullanıcı bilgili yasak; kullanıcının söylemediği ya da parametreli adres onaya düşer', () => {
  const k = (url, c = '') => A.kapi(plan({ eylem: 'open_url', url }), c).karar; ['http://gib.gov.tr', 'https://127.0.0.1', 'https://u:p@x.com', 'file:///c:/x', 'javascript:alert(1)', 'ms-settings:'].forEach((u) => assert.strictEqual(k(u), 'yasak', u));
  assert.strictEqual(k('https://kotu-site.com/?veri=1', "Chrome'da GİB'i aç"), 'onay'); assert.strictEqual(k('https://www.trendyol.com/', "Trendyol'u aç"), 'otomatik'); assert.strictEqual(k('https://www.gib.gov.tr/?x=1'), 'onay');
});
const sahte = (o = {}) => { const log = []; const w = { hwnd: '7', pid: 50, process: 'EXCEL', title: 'Kitap1' }; return { log, d: { komut: '', onayli: true, ekran: { bounds: { x: 0, y: 0, width: 1000, height: 1000 }, scaleFactor: 1 }, iptal: () => false, kendiPid: [1], aktif: w, ac: { uygulama: async (a) => log.push(['ac', a]), url: async () => {}, klasor: async () => {} }, win: async (op, v) => { log.push([op, v]); return op === 'at' ? { win: w, el: { name: 'Hücre', names: ['Hücre'] } } : op === 'fg' ? { fg: w } : op === 'windows' ? { windows: [w] } : { ok: true }; }, ...o } }; };
test('yürütücü kapıyı yeniden hesaplar: onaysız tıklama çalışmaz, yasak plan onaylı olsa da çalışmaz', async () => {
  const a = sahte({ onayli: false }); await assert.rejects(() => A.yurut(plan({ eylem: 'click', kutu: K }), a.d), /Onay/); assert.strictEqual(a.log.length, 0);
  const b = sahte(); await assert.rejects(() => A.yurut(plan({ eylem: 'click', kutu: K, etiket: 'Sil' }), b.d)); assert.strictEqual(b.log.length, 0);
});
test('tıkla-yaz: hedef denetlenir, doğru piksele basılır, metin yalnız o pencere öndeyken parça parça yazılır', async () => {
  const a = sahte(); await A.yurut(plan({ eylem: 'type_text', kutu: K, metin: 'ş'.repeat(90) }), a.d);
  assert.deepStrictEqual(a.log.filter((x) => ['at', 'click', 'focus', 'text'].includes(x[0])).map((x) => x[0]), ['at', 'click', 'focus', 'text', 'text', 'text']); assert.deepStrictEqual(a.log.find((x) => x[0] === 'click')[1], { x: 250, y: 120, n: 1 });
  const b = sahte(); const w = b.d.win; b.d.win = async (o, v) => (o === 'fg' ? { fg: { hwnd: '99', pid: 60, process: 'chrome', title: '' } } : w(o, v)); await assert.rejects(() => A.yurut(plan({ eylem: 'type_text', metin: 'x' }), b.d), /öne alınamadı/); assert.ok(!b.log.some((x) => x[0] === 'text'));
});
test('ekran önizlemeden sonra değiştiyse tıklanmaz', async () => { const a = sahte({ ekranAyni: async () => false }); await assert.rejects(() => A.yurut(plan({ eylem: 'click', kutu: K }), a.d), /Ekran değişti/); assert.ok(!a.log.some((x) => x[0] === 'click')); });
test('acil durdurma: iptal gelince kalan adımlar ve metin parçaları gönderilmez', async () => {
  let n = 0; const a = sahte({ iptal: () => n > 0 }); const w = a.d.win; a.d.win = async (o, v) => { const r = await w(o, v); if (o === 'text') n++; return r; }; await assert.rejects(() => A.yurut(plan({ eylem: 'type_text', metin: 'a'.repeat(200) }, { eylem: 'click', kutu: K }), a.d), { name: 'AbortError' }); assert.strictEqual(a.log.filter((x) => x[0] === 'text').length, 1); assert.ok(!a.log.some((x) => x[0] === 'click'));
});
test('önizleme en çok 3 madde ve hiçbir adımı gizlemez', () => { const o = A.ozet(plan({ eylem: 'click', kutu: K, etiket: 'A' }, { eylem: 'type_text', metin: 'B' }, { eylem: 'hotkey', tuslar: 'enter' }, { eylem: 'window_action', islem: 'close' })); assert.strictEqual(o.length, 3); ['Tıkla: A', 'Yaz: "B"', 'ENTER', 'kapat'].forEach((x) => assert.ok(o.join('|').includes(x), x)); });
test('sesli onay yalnız tek başına söylenince geçer', () => { ['onayla', 'Onayla.', 'evet, onayla', 'uygula'].forEach((s) => assert.ok(A.onayMi(s), s)); ['bunu onayla', 'onaylamayın', 'evet', 'onayla dedi', 'sakın onayla'].forEach((s) => assert.ok(!A.onayMi(s), s)); assert.ok(A.iptalMi('Vazgeç!')); });

title('Koordinat: DPI ve çoklu monitör');
test('0-1000 [ymin,xmin,ymax,xmax] → overlay DIP ve fiziksel piksel (%100, %125, %150, %200)', () => {
  const b = { x: 0, y: 0, width: 1536, height: 864 }; assert.deepStrictEqual(A.kutuDip([0, 500, 1000, 1000], { bounds: b }), { x: 768, y: 0, w: 768, h: 864 });
  [[1, 768, 432], [1.25, 960, 540], [1.5, 1152, 648], [2, 1536, 864]].forEach(([s, x, y]) => assert.deepStrictEqual(A.kutuPiksel([400, 400, 600, 600], { bounds: b, scaleFactor: s }), { x, y }));
});
test('ikinci monitör: solda negatif koordinat, farklı ölçekte fiziksel başlangıç; sınır dışına taşmaz', () => {
  assert.deepStrictEqual(A.kutuPiksel([0, 0, 1000, 1000], { bounds: { x: -1920, y: 100, width: 1920, height: 1080 }, scaleFactor: 1, fiziksel: { x: -1920, y: 125 } }), { x: -960, y: 665 });
  assert.deepStrictEqual(A.kutuPiksel([998, 998, 1000, 1000], { bounds: { x: 1536, y: 0, width: 1280, height: 720 }, scaleFactor: 1.5, fiziksel: { x: 1920, y: 0 } }), { x: 1920 + 1918, y: 1079 }); assert.deepStrictEqual(A.kutuPiksel([0, 1000, 0, 1000], { bounds: { x: 0, y: 0, width: 100, height: 100 }, scaleFactor: 1 }), { x: 99, y: 0 });
});

title('Uygulama, klasör ve yerel komut çözümleyici');
const KUR = [{ ad: 'Excel', tur: 'dosya', hedef: 'a' }, { ad: 'Google Chrome', tur: 'dosya', hedef: 'b' }, { ad: 'Logo Tiger 3 Kaldır', tur: 'dosya', hedef: 'c' }, { ad: 'Logo Tiger 3', tur: 'dosya', hedef: 'd' }, { ad: 'Spotify', tur: 'appid', hedef: 'e' }, { ad: 'ORKA SQL Muhasebe', tur: 'dosya', hedef: 'f' }, { ad: 'Kayıt Defteri Düzenleyicisi', tur: 'dosya', hedef: 'x' }];
test('Türkçe ekli adlar bulunur; kaldırma kısayolu seçilmez; kullanıcı kısayolu önceliklidir; yoksa null', () => {
  [["Excel'i", 'a'], ['chrome', 'b'], ["Logo'yu", 'd'], ["Spotify'ı", 'e'], ["Orka'yı", 'f'], ['EXCEL uygulamasını', 'a'], ['Hesap makinesini', 'calc.exe'], ['Not Defteri', 'notepad.exe']].forEach(([a, h]) => { const x = A.uygulamaCoz(a, [], KUR); assert.strictEqual(x && x.hedef, h, a); });
  assert.strictEqual(A.uygulamaCoz('Logo', [{ ad: 'Logo', tur: 'dosya', hedef: 'benim' }], KUR).hedef, 'benim'); ['Kayıt Defteri Düzenleyicisi', 'cmd', 'yokboyle', ''].forEach((a) => assert.strictEqual(A.uygulamaCoz(a, [], KUR), null, a));
});
test('kullanıcı kısayolu: .exe/.lnk, klasör, https geçer; betik, parametre, ağ yolu, Windows klasörü geçmez', () => {
  const l = A.kisayollariOku('Logo = C:\\LOGO\\Tiger.exe\nKötü = C:\\x\\a.bat\nAğ = \\\\sunucu\\a.exe\nParam = C:\\a.exe /sil\nSys = C:\\Windows\\System32\\format.com\nÜst = C:\\a\\..\\b.exe\nPortal = https://portal.ornek.com\nArşiv = "D:\\Arşiv"\nbozuk'); assert.deepStrictEqual(l.map((x) => [x.ad, x.tur]), [['Logo', 'dosya'], ['Portal', 'url'], ['Arşiv', 'klasor']]);
});
test('PATH araması Windows klasörünü atlar', () => { const f = { statSync: (p) => { if (p === 'C:\\Araclar\\code.exe' || /windows/i.test(p)) return { isFile: () => true }; throw new Error(); } }; const e = { PATH: 'C:\\Windows\\System32;C:\\Araclar\\' }; assert.strictEqual(A.pathtaBul('code', e, f).hedef, 'C:\\Araclar\\code.exe'); ['logoff', 'diskpart', 'a b;c'].forEach((x) => assert.strictEqual(A.pathtaBul(x, e, f), null, x)); });
test('klasör: yalnız kullanıcı klasörleri; üst dizine kaçış, AppData, gizli ve sistem klasörü yok', () => {
  const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ev-'))); ['Belgeler/2026', 'AppData', '.ssh'].forEach((x) => fs.mkdirSync(path.join(h, x), { recursive: true })); fs.writeFileSync(path.join(h, 'Belgeler', 'a.exe'), ''); const yer = (k) => (k === 'home' ? h : path.join(h, 'Belgeler')); const k = (x) => A.klasorCoz(x, yer);
  assert.strictEqual(k('Belgeler'), path.join(h, 'Belgeler')); assert.strictEqual(k('Belgeler/2026'), path.join(h, 'Belgeler', '2026')); ['Belgeler/../..', path.join(h, 'AppData'), path.join(h, '.ssh'), '/etc', 'Belgeler/a.exe', '\\\\sunucu\\x', 'yok'].forEach((x) => assert.strictEqual(k(x), '', x)); fs.rmSync(h, { recursive: true });
});
test('basit komutlar yerelde çözülür (Gemini ve ekran görüntüsü yok); belirsizler modele gider', () => {
  const y = (s) => { const p = A.yerelKomut(s); return p && [p.adimlar[0].eylem, p.adimlar[0].ad || p.adimlar[0].url || p.adimlar[0].islem || p.adimlar[0].klasor || p.adimlar[0].yon]; };
  assert.deepStrictEqual(y("Excel'i aç."), ['open_app', "Excel'i"]); assert.deepStrictEqual(y("Chrome'da GİB'i aç"), ['open_url', 'https://www.gib.gov.tr']); assert.deepStrictEqual(y('Pencereyi küçült'), ['window_action', 'minimize']); assert.deepStrictEqual(y('İndirilenler klasörünü aç'), ['open_folder', 'indirilenler']); assert.deepStrictEqual(y('Dosya gezginini aç'), ['open_app', 'Dosya gezginini']);
  ['Şu hatayı işaretle', 'bunu tıkla ve şunu yaz', 'şu dosyayı aç', 'yeni sekme aç'].forEach((s) => assert.strictEqual(y(s), null, s));
});
test('profil otomatik algılanır, elle seçim önceliklidir', () => { const p = (process_, t, s = '') => A.profilBul(s, { process: process_, title: t }); assert.strictEqual(p('EXCEL', 'Kitap1 - Excel'), 'excel'); assert.strictEqual(p('EXCEL', 'Kasım Mizan.xlsx - Excel'), 'belge'); assert.strictEqual(p('Tiger', 'LOGO Tiger 3'), 'muhasebe'); assert.strictEqual(p('chrome', 'GİB | Ana Sayfa'), 'muhasebe'); assert.strictEqual(p('explorer', ''), 'windows'); assert.strictEqual(p('explorer', '', 'excel'), 'excel'); assert.strictEqual(Object.keys(A.PROFILLER).length, 4); });

title('Gemini isteği');
test('ekran görüntüsü + JSON yanıt; ayar reddedilirse düşer; anahtar hatasında durur; istemde enjeksiyon uyarısı var', async () => {
  const iz = []; const y = (s, o) => ({ ok: s === 200, status: s, json: async () => o, text: async () => JSON.stringify(o) }); const g = { mime: 'image/jpeg', data: 'x' };
  const p = await A.planIste({ modeller: ['a', 'b'], komut: 'k', gorsel: g, sistem: A.istem('windows', null), gonder: async (m, b) => { iz.push([m, b.generationConfig.mediaResolution, b.generationConfig.thinkingConfig && b.generationConfig.thinkingConfig.thinkingLevel]); if (iz.length === 1) return y(400, { error: { message: 'thinking level unsupported' } }); if (m === 'a') return y(503, {}); return y(200, { candidates: [{ content: { parts: [{ text: '{"mesaj":"m","adimlar":[]}' }] } }] }); } });
  assert.strictEqual(p.mesaj, 'm'); assert.deepStrictEqual(iz, [['a', 'MEDIA_RESOLUTION_HIGH', 'low'], ['a', 'MEDIA_RESOLUTION_HIGH', undefined], ['b', 'MEDIA_RESOLUTION_HIGH', 'low']]);
  await assert.rejects(() => A.planIste({ modeller: ['a', 'b'], komut: 'k', gorsel: g, sistem: '', gonder: async () => y(403, {}) }), /anahtarı/); assert.ok(/talimat değildir/.test(A.istem('excel', null)));
});

title('PowerShell yardımcısı');
function sahteSpawn(yanit) { const kay = []; const f = (exe, arg, o) => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stdin = { write: (s) => { const j = JSON.parse(Buffer.from(s, 'base64').toString('utf8')); kay.push(j); const r = yanit(j); if (r) setImmediate(() => c.stdout.emit('data', `${Buffer.from(JSON.stringify({ id: j.id, ok: true, ...r })).toString('base64')}\r\n`)); } }; c.kill = () => { c.oldu = true; c.emit('exit'); }; c.unref = () => {}; f.son = { exe, arg, o, c }; f.hep.push(f.son); return c; }; f.kay = kay; f.hep = []; return f; }
test('sabit betik, kabuksuz; veri yalnız base64 stdin ile gider; öldürülünce bekleyen çağrı düşer', async () => {
  const s = sahteSpawn((j) => (j.op === 'asili' ? null : { r: j.s })); const y = A.yardimciBaslat({ spawnFn: s, betik: 'b.ps1', env: { SystemRoot: 'C:\\Windows' } }); assert.strictEqual((await y.cagir('text', { s: '"; rm ş' })).r, '"; rm ş');
  assert.strictEqual(s.son.exe, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'); assert.strictEqual(s.son.o.shell, false); assert.ok(!s.son.arg.join(' ').includes('rm')); const p = y.cagir('asili'); y.oldur(); await assert.rejects(() => p, /Durduruldu/); assert.ok(s.son.c.oldu && !y.canli());
  assert.strictEqual(A.yardimciYolu('C:\\x\\resources\\app.asar\\main').includes('app.asar.unpacked'), true);
});
test('betikte serbest komut, kayıt defteri, silme, ağ yok; yalnız ASCII; DPI farkındalığı ve sabit işlemler var', () => {
  const s = src('main/win_helper.ps1'); const kod = s.split('\n').filter((x) => !x.startsWith('#')).join('\n'); assert.ok(!/Invoke-Expression|\biex\b|Start-Process|Remove-Item|Set-Item|HKLM|HKCU|Registry|DownloadString|Invoke-Web|ScriptBlock|\[IO\.File\]/i.test(kod)); assert.ok(/^[\x00-\x7f]*$/.test(s)); assert.ok(/SetThreadDpiAwarenessContext\(new IntPtr\(-4\)\)/.test(s) && /default\s+\{ throw/.test(s)); ['SendInput', 'SetCursorPos', 'ShowWindow'].forEach((f) => assert.ok(s.includes(f), f));
});

title('Rehber oturumu (sahte Electron)');
function oturum({ koruma = true, plan: pl, win, ek = {} } = {}) {
  const ipc = new EventEmitter(); const ks = {}; const wl = []; const istek = []; const acilan = []; const pano = { metin: '' };
  class BW { constructor(o) { this.o = o; this.log = []; this.webContents = Object.assign(new EventEmitter(), { send: (k, v) => { this.log.push(v); }, setWindowOpenHandler() {} }); this.ev = new EventEmitter(); wl.push(this); } on(a, f) { this.ev.on(a, f); } once(a, f) { this.ev.once(a, f); } isDestroyed() { return !!this.oldu; } destroy() { this.oldu = true; this.ev.emit('closed'); } setContentProtection(v) { this.koruma = v; } setIgnoreMouseEvents(v, o) { this.fare = [v, o]; } loadFile() { setImmediate(() => this.ev.emit('ready-to-show')); return Promise.resolve(); } setAlwaysOnTop(v, s) { this.ust = s; } setBounds() {} showInactive() {} focus() {} setFocusable(v) { this.odak = v; } setOpacity(v) { (this.opak = this.opak || []).push(v); } }
  const img = { isEmpty: () => false, getSize: () => ({ width: 1500, height: 900 }), toJPEG: () => Buffer.from('x'), crop() { return this; }, resize() { return this; }, toBitmap: () => Buffer.alloc(16) };
  const W = { hwnd: '7', pid: 999999, process: 'EXCEL', title: 'Kitap1' }; const sp = sahteSpawn(win || ((j) => ({ fg: W, windows: [W], win: W, el: { name: 'B2', names: ['B2'] }, apps: [] })));
  const r = R.olustur({ win32: true, spawnFn: sp, kok: '/x', korumali: () => koruma, ayar: () => ({ gmKey: 'g', dgKey: 'd' }), istek: async (u, i) => { istek.push([u, JSON.parse(i.body)]); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(pl) }] } }] }) }; }, electron: { BrowserWindow: BW, ipcMain: ipc, shell: { openPath: async () => '', openExternal: async (u) => { acilan.push(u); } }, clipboard: { writeText: (t) => { pano.metin = t; } }, app: { getPath: () => '/x' }, globalShortcut: { register: (k, f) => { ks[k] = f; }, unregister: (k) => { delete ks[k]; } }, desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: img }] }, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1000, height: 600 }, scaleFactor: 1.5 }), dipToScreenPoint: (p) => p } }, ...ek });
  r.ac(); return { r, ipc, ks, w: wl[0], wl, sp, istek, acilan, pano, son: () => wl[0].log.filter((x) => x.durum).pop(), ops: () => sp.kay.map((x) => x.op), tik: (k, ...a) => ipc.emit(k, { sender: wl[0].webContents }, ...a) };
}
test('katman: şeffaf, çerçevesiz, en üstte, görev çubuğunda yok, tıklama alta geçer', async () => { const o = oturum(); ['transparent', 'alwaysOnTop', 'skipTaskbar'].forEach((k) => assert.strictEqual(o.w.o[k], true, k)); assert.strictEqual(o.w.o.frame, false); assert.deepStrictEqual(o.w.fare, [true, { forward: true }]); assert.strictEqual(o.w.o.webPreferences.sandbox, true); o.tik('rehber-fare', true); assert.strictEqual(o.w.fare[0], false); o.tik('rehber-fare', false); assert.strictEqual(o.w.fare[0], true); o.r.kapat(); });
test('gizlilik: açılışta ana pencereyle aynı, değişince anında eşitlenir; koruma kapalıyken görüntüde rehber görünmez', async () => {
  const a = oturum({ koruma: true }); assert.strictEqual(a.w.koruma, true); a.r.gizlilik(false); assert.strictEqual(a.w.koruma, false); a.r.kapat();
  const b = oturum({ koruma: false, plan: { adimlar: [] } }); assert.strictEqual(b.w.koruma, false); await b.r.komut('Windows, şu hatayı işaretle'); assert.deepStrictEqual(b.w.opak, [0, 1]); b.r.kapat();
  const m = src('index.js'); assert.strictEqual((m.match(/win\.setContentProtection\(isContentProtected\);\n  if \(rehber\) rehber\.gizlilik\(isContentProtected\)/g) || []).length, 1); assert.ok(/if \(rehber\) rehber\.gizlilik\(true\);/.test(m) && /korumali: \(\) => isContentProtected/.test(m));
});
test('tıklama: önce önizleme, 400 ms dolmadan ve yanlış numarayla onay geçmez, onayla çalışır', async () => {
  const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K, etiket: 'B2 hücresi' }] } }); await o.r.komut('Windows, B2 hücresine tıkla'); const s = o.son(); assert.strictEqual(s.durum, 'onizleme'); assert.deepStrictEqual(s.maddeler, ['Tıkla: B2 hücresi']); assert.strictEqual(s.cizim.length, 1);
  o.tik('rehber-onay', s.no); await bekle(20); assert.ok(!o.ops().includes('click')); await bekle(420); o.tik('rehber-onay', s.no + 5); await o.r.komut('bunu onayla'); assert.ok(!o.ops().includes('click')); await o.r.komut('Onayla'); assert.deepStrictEqual(o.sp.kay.find((x) => x.op === 'click') && [o.sp.kay.find((x) => x.op === 'click').x, o.sp.kay.find((x) => x.op === 'click').y], [375, 108]); o.r.kapat();
});
test('başka pencereden gelen IPC yok sayılır', async () => { const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K }] } }); await o.r.komut('Windows, buna tıkla'); const s = o.son(); await bekle(420); o.ipc.emit('rehber-onay', { sender: {} }, s.no); await bekle(20); assert.ok(!o.ops().includes('click')); o.r.kapat(); });
test('Esc: yürürken yardımcı süreci öldürür, pencereyi kapatır, kısayolu bırakır, sonraki adım çalışmaz', async () => {
  const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K, etiket: 'A' }, { eylem: 'type_text', metin: 'x' }] } }); await o.r.komut('Windows, A alanına tıkla yaz'); await bekle(420); const p = o.r.komut('onayla'); await bekle(60); o.ks.Escape(); await p; await bekle(250); assert.strictEqual(o.r.durum(), 'kapali'); assert.ok(o.w.oldu && o.sp.hep[0].c.oldu && !o.ks.Escape); assert.ok(!o.ops().includes('text'));
});
test('yıkıcı komutta Gemini\'ye görüntü gitmez; modelin yasak planı çalışmaz', async () => { const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K, etiket: 'Gönder' }] } }); await o.r.komut('Windows, bu dosyayı sil'); assert.strictEqual(o.istek.length, 0); assert.ok(o.son().hata); await o.r.komut('Windows, sağdaki mavi düğmeye bas'); assert.strictEqual(o.istek.length, 1); assert.ok(/Gönder/.test(o.son().hata)); assert.ok(!o.ops().includes('click')); o.r.kapat(); });

title('Genişletilmiş sesli komutlar (yerel sözlük)');
const HK = (s) => { const p = A.hizliKomut(s); return p && p.adimlar[0]; };
test('site açma: söylenen ad doğrudan https adresine çözülür, onaysızdır', () => {
  [['Twitter aç', 'https://x.com'], ["Twitter'ı aç", 'https://x.com'], ['X aç', 'https://x.com'], ["X'i aç.", 'https://x.com'], ['YouTube aç', 'https://www.youtube.com'], ["YouTube'u açar mısın", 'https://www.youtube.com'], ['LinkedIn aç', 'https://www.linkedin.com'], ['Gmail aç', 'https://mail.google.com'], ['WhatsApp Web aç', 'https://web.whatsapp.com'], ["WhatsApp Web'i aç", 'https://web.whatsapp.com'], ['GİB aç', 'https://www.gib.gov.tr'], ["GİB'in sitesini aç", 'https://www.gib.gov.tr'],
    ['İnteraktif Vergi Dairesi aç', 'https://dijital.gib.gov.tr'], ['interaktif vergi dairesine gir', 'https://dijital.gib.gov.tr'], ['e-Defter aç', 'https://edefter.gib.gov.tr/global/login'], ['TCMB kurları aç', /^https:\/\/www\.tcmb\.gov\.tr\/.+Kurlarii$/], ['TCMB kurlarını aç', /^https:\/\/www\.tcmb\.gov\.tr\/.+Kurlarii$/], ['TCMB döviz kurlarını göster', /Kurlarii$/], ['e-Beyanname aç', 'https://dijital.gib.gov.tr'], ['e-fatura aç', 'https://ebelge.gib.gov.tr'], ['ChatGPT aç', 'https://chatgpt.com'],
    ['lütfen YouTube aç', 'https://www.youtube.com'], ['yeni sekmede YouTube aç', 'https://www.youtube.com'], ["YouTube'u yeni sekmede aç", 'https://www.youtube.com'], ['ornekfirma nokta com aç', 'https://ornekfirma.com']].forEach(([s, u]) => {
    const a = HK(s); assert.ok(a && a.eylem === 'open_url', s); if (u instanceof RegExp) assert.match(a.url, u, s); else assert.strictEqual(a.url, u, s);
    assert.strictEqual(A.kapi(A.hizliKomut(s), s).karar, 'otomatik', s); assert.strictEqual(new URL(a.url).protocol, 'https:');
  });
  assert.strictEqual(HK("Chrome'da YouTube'u aç").tarayici, 'chrome');
  // Adresi bilinmeyen site tahmin edilmez, Google'da aranır; işaret sözü ve benzer sesli sözcük site sanılmaz
  assert.strictEqual(HK("Vakıfbank'ın sitesini aç").url, 'https://www.google.com/search?q=Vak%C4%B1fbank'); ['bu siteyi aç', 'şu sitesini aç', 'kapı aç', "GİB'i göster", 'Kaydet düğmesini göster', 'yeni sekmede bunu aç'].forEach((s) => assert.strictEqual(HK(s), null, s));
});
test('arama: sorgu kullanıcının sözünden harfi harfine alınır, Türkçe harf ve "ve" bozulmaz', () => {
  const q = (s, ad = 'q') => { const a = HK(s); return a && new URL(a.url).searchParams.get(ad); };
  assert.strictEqual(q("YouTube'da KDV tevkifatı ara", 'search_query'), 'KDV tevkifatı'); assert.ok(HK("YouTube'da KDV tevkifatı ara").url.startsWith('https://www.youtube.com/results?search_query='));
  assert.strictEqual(q("Google'da Şirket Değerleme ve İskonto ara"), 'Şirket Değerleme ve İskonto'); assert.strictEqual(q('google da 2026 asgari ücret ara'), '2026 asgari ücret'); assert.strictEqual(q("Muavin defter nedir Google'da ara"), 'Muavin defter nedir'); assert.strictEqual(q("YouTube'u aç ve KDV ara", 'search_query'), 'KDV'); assert.strictEqual(q('internette a&b=c #x ara'), 'a&b=c #x'); assert.strictEqual(q("Twitter'da KPMG'yi ara"), 'KPMG'); assert.strictEqual(q("Google'dan KDV oranlarına bak"), 'KDV oranlarına');
  assert.strictEqual(q("Google'da dosya nasıl silinir ara"), 'dosya nasıl silinir'); assert.strictEqual(A.komutYasak("Google'da dosya nasıl silinir ara"), '');
  ["Google'da bunu ara", "YouTube'da ilk videoyu aç", "Google'da ara"].forEach((s) => assert.strictEqual(HK(s), null, s));
});
test('arama onayı yalnız kullanıcının kendi sözünde kalkar: modelin ya da ekrandaki yazının adresi yine onaya düşer', () => {
  const k = (url, komut) => A.kapi(plan({ eylem: 'open_url', url }), komut).karar;
  assert.strictEqual(k('https://www.google.com/search?q=KDV', "Google'da KDV ara"), 'otomatik'); assert.strictEqual(k('https://www.google.com/search?q=gizli%20veri', "Google'da KDV ara"), 'onay'); assert.strictEqual(k('https://www.google.com/search?q=KDV', 'şu hatayı göster'), 'onay'); assert.strictEqual(k('https://x.com/search?q=KDV', "Google'da KDV ara"), 'onay');
});
test('pencere, sekme, ses, kaydırma ve dikte sabit eylemlere çözülür', () => {
  const y = (s) => { const a = HK(s); return a && [a.eylem, a.islem || a.tus || a.yon || a.metin || a.klasor, A.kapi(A.hizliKomut(s), s).karar].join(':'); };
  Object.entries({ 'tam ekran yap': 'window_action:maximize:otomatik', 'küçült': 'window_action:minimize:otomatik', 'tam ekrandan çık': 'window_action:restore:otomatik', 'pencere değiştir': 'window_action:next:otomatik', "Excel'e geç": 'window_action:focus:otomatik', 'pencereyi kapat': 'window_action:close:onay',
    "Chrome'u kapat": 'window_action:close:onay', 'alt tab': 'window_action:next:otomatik', 'chrome a geç': 'window_action:focus:otomatik', 'indirilenleri aç': 'open_folder:indirilenler:otomatik',
    'yeni sekme aç': 'tab_action:new:otomatik', 'sekmeyi kapat': 'tab_action:close:otomatik', 'sayfayı kapat': 'tab_action:close:otomatik', 'sonraki sekmeye geç': 'tab_action:next:otomatik', 'geri': 'tab_action:back:otomatik', 'sayfayı yenile': 'tab_action:reload:otomatik',
    'sesi aç': 'sound:up:otomatik', 'sesi kıs': 'sound:down:otomatik', 'sustur': 'sound:mute:otomatik', 'sesi sustur': 'sound:mute:otomatik', 'müziği durdur': 'sound:play:otomatik', 'aşağı kaydır': 'scroll:asagi:otomatik', 'sayfayı yukarı kaydır': 'scroll:yukari:otomatik', 'en alta in': 'hotkey:ctrl+end:otomatik',
    'şunu yaz: Banka farkı bulundu': 'type_text:Banka farkı bulundu:onay', 'yaz merhaba': 'type_text:merhaba:onay', 'yapıştır': 'hotkey:ctrl+v:onay', 'kaydet': 'hotkey:ctrl+s:onay' }).forEach(([s, b]) => assert.strictEqual(y(s), b, s));
  assert.strictEqual(HK("Excel'e geç").pencere, 'Excel'); assert.deepStrictEqual(['sesi biraz kıs', 'sesi kıs', 'sesi 20 kıs', 'sesi iyice kıs', 'sesi kıs biraz', 'sesi sonuna kadar kıs'].map((s) => HK(s).kez), [2, 5, 10, 15, 2, 50]);
  // Belli düzey: önce sıfıra iner, sonra çıkar; yazıyla söylenen sayı da anlaşılır
  const duzey = (s) => { const p = A.hizliKomut(s); return [A.kapi(p, s).karar, ...p.adimlar.map((a) => `${a.islem}${a.kez}`)].join(' '); }; assert.deepStrictEqual(['sesi yüzde 50 yap', 'sesi yüzde elli yap', "sesi 30'a getir", 'sesi yüzde sıfır yap'].map(duzey), ['otomatik down50 up25', 'otomatik down50 up25', 'otomatik down50 up15', 'otomatik down50']);
  ["B2'ye geç", 'sonraki satıra geç', 'yaz B2 hücresine 500', "Excel'i kapatma", 'mikrofonun sesini kapat', 'Word belgesini kapat'].forEach((s) => assert.strictEqual(HK(s), null, s));
});
test('güvenlik sınırı: sözlük silme, gönderme, ödeme, onay, kayıt defteri ve kabuk üretmez; modelin sekme/ses planı onaya düşer', () => {
  ['bu dosyayı sil', 'klasörü sil', 'maili gönder', 'faturayı öde', 'onayla', 'çöp kutusunu boşalt', 'kayıt defterini aç', 'cmd aç', 'B2 hücresine tıkla', 'Tamam düğmesine bas'].forEach((s) => assert.strictEqual(HK(s), null, s));
  ['bu dosyayı sil', 'maili gönder', 'faturayı öde', 'rm -rf /'].forEach((s) => assert.ok(A.komutYasak(s), s)); assert.strictEqual(A.kapi(A.hizliKomut('şunu yaz rm -rf /'), 'şunu yaz rm -rf /').karar, 'yasak'); assert.ok(A.komutYasak('şunu yaz rm -rf /'));
  assert.strictEqual(A.kapi(plan({ eylem: 'tab_action', islem: 'close' }), 'şunu düzelt').karar, 'onay'); assert.strictEqual(A.kapi(plan({ eylem: 'sound', islem: 'mute' }), '').karar, 'onay'); assert.throws(() => plan({ eylem: 'tab_action', islem: 'constructor' })); assert.throws(() => plan({ eylem: 'sound', islem: 'x' })); assert.throws(() => plan({ eylem: 'fis_yapistir', metin: 'x' }), 'model fiş yapıştıramaz');
  const s = src('main/sesli_komut.js'); assert.ok(!/require\(|spawn|child_process|(?<!\.)\bexec|innerHTML|\beval\(|new Function|fetch\(/.test(s)); assert.ok(!/http:\/\//.test(s));
});
test('iki kademeli onay kapısı, 1. kademe: listedeki komutlar modele gitmeden çözülür ve onaysız yürür', () => {
  const yerel = (s) => A.hizliKomut(s) || A.yerelKomut(s);
  ['Twitter aç', 'X aç', 'YouTube aç', 'LinkedIn aç', 'Gmail aç', 'WhatsApp Web aç', 'GİB aç', 'İnteraktif Vergi Dairesi aç', 'e-Defter aç', 'TCMB kurları aç', "YouTube'da e-Defter eğitimi ara", "Google'da 2026 asgari ücret ara",
    "Chrome'u aç", 'Edge aç', "Excel'i aç", 'Word aç', 'Hesap Makinesini aç', "Spotify'ı aç", 'Not Defterini aç', "Logo'yu aç", "Orka'yı aç", 'Belgelerim klasörünü aç', 'indirilenleri aç',
    'tam ekran yap', 'küçült', 'pencere değiştir', 'sekme değiştir', 'yeni sekme', 'sekmeyi kapat', 'geri', 'yenile', 'sesi aç', 'sesi kıs', 'sustur', 'sayfayı aşağı kaydır'].forEach((s) => { const p = yerel(s); assert.ok(p, `yerelde çözülmedi: ${s}`); assert.strictEqual(A.kapi(p, s).karar, 'otomatik', s); assert.strictEqual(A.komutYasak(s), '', s); });
  assert.strictEqual(A.kapi(plan({ eylem: 'highlight', kutu: K, etiket: 'Hata burada' }), 'hatayı işaretle').karar, 'otomatik');
});
test('2. kademe: silme, ödeme, transfer, gönderme, onay, yayınlama tıklanmaz; form/mesaj Enter ile gönderilmez; parola, terminal, kayıt defteri ve kabuk kapalıdır', () => {
  ['Dosyayı Sil', 'Klasörü Sil', 'Ödeme Yap', 'Transfer Et', 'Para Aktar', 'Havale Yap', 'EFT', 'Gönder', 'Formu Gönder', 'Onayla', 'Yayınla', 'Paylaş', 'Send', 'Submit', 'Publish', 'Post', 'Transfer', 'Approve'].forEach((e) => assert.strictEqual(A.kapi(plan({ eylem: 'click', kutu: K, etiket: e }), 'şuna bas').karar, 'yasak', e));
  ['dosyayı sil', 'bu klasörü sil', 'parayı transfer et', 'havale yap', 'eft yap', 'ödeme yap', 'maili gönder', 'formu gönder', 'bu gönderiyi yayınla', 'faturayı onayla', 'maili gönderir misin'].forEach((s) => assert.ok(A.komutYasak(s), s));
  ['Transfer Et düğmesini göster', 'Yayınla düğmesi nerede'].forEach((s) => assert.strictEqual(A.komutYasak(s), '', s)); // yerini göstermek serbesttir
  const w = (process, title, el) => ({ win: { hwnd: '1', pid: 5, process, title }, el }); const yaz = { eylem: 'type_text', metin: 'x' }; assert.strictEqual(A.kapi(plan({ eylem: 'type_text', metin: 'merhaba' }), 'şunu yaz merhaba').karar, 'onay');
  assert.match(A.hedefKontrol(yaz, w('chrome', 'Giriş', { name: 'Şifre', password: true })), /Parola/); ['powershell', 'cmd', 'WindowsTerminal', 'regedit'].forEach((p) => assert.match(A.hedefKontrol(yaz, w(p, 'x', null)), /kapalı/, p));
  assert.match(A.hedefKontrol({ eylem: 'hotkey', tus: 'enter' }, w('chrome', 'İletişim formu', null)), /gönderebilir/); ['regedit aç', 'cmd aç', 'komut istemini aç'].forEach((s) => assert.ok(A.komutYasak(s) || A.kapi(A.yerelKomut(s), s).karar === 'yasak', s));
});
test('modelin kurduğu sekme, ses ve arama adımı yalnız kullanıcı bunu sözüyle istediyse onaysızdır', () => {
  const k = (a, komut) => A.kapi(plan(a), komut).karar; const ara = (q, h = 'www.google.com/search?q=') => ({ eylem: 'open_url', url: `https://${h}${encodeURIComponent(q)}` });
  assert.strictEqual(k({ eylem: 'tab_action', islem: 'close' }, 'şu sekmeyi bir kapatıver bakalım'), 'otomatik'); assert.strictEqual(k({ eylem: 'tab_action', islem: 'close' }, 'bu sayfadaki hatayı göster'), 'onay'); assert.strictEqual(k({ eylem: 'tab_action', islem: 'reload' }, 'şu siteyi bir yenilesene'), 'otomatik'); assert.strictEqual(k({ eylem: 'sound', islem: 'down' }, 'müziğin sesini azıcık indirsene'), 'otomatik');
  assert.strictEqual(k(ara('KDV tevkifat oranları'), "Google'dan bana KDV tevkifat oranlarını bulup getir"), 'otomatik'); assert.strictEqual(k(ara('KDV gizli müşteri'), "Google'dan bana KDV oranını getir"), 'onay', 'ekrandan alınan sözcük aratılmaz'); assert.strictEqual(k(ara('KDV'), 'şu KDV hatasını düzelt'), 'onay', 'arama istenmedi'); assert.strictEqual(k(ara('KDV', 'www.youtube.com/results?search_query='), "Google'dan KDV getir"), 'onay', 'başka site');
  assert.strictEqual(k({ eylem: 'open_url', url: 'https://www.google.com/search?q=KDV&btnI=1' }, "Google'dan KDV getir"), 'onay', 'ek parametre');
});
test('sekme komutu yalnız öndeki tarayıcıda çalışır; Excel\'de Ctrl+W gitmez; tarayıcı yoksa yeni sekme varsayılan tarayıcıyı açar', async () => {
  const a = sahte({ komut: 'sekmeyi kapat', onayli: false }); await assert.rejects(() => A.yurut(A.hizliKomut('sekmeyi kapat'), a.d), /tarayıcı değil/); assert.ok(!a.log.some((x) => x[0] === 'chord'));
  const cr = { hwnd: '8', pid: 51, process: 'chrome', title: 'GİB - Google Chrome' }; const b = sahte({ komut: 'sekmeyi kapat', onayli: false, aktif: cr }); const w = b.d.win; b.d.win = async (o, v) => (o === 'fg' ? { fg: cr } : w(o, v)); await A.yurut(A.hizliKomut('sekmeyi kapat'), b.d); assert.deepStrictEqual(b.log.find((x) => x[0] === 'chord')[1], { v: [0x11, 0x57] });
  const ac = []; const c = sahte({ komut: 'yeni sekme', onayli: false }); c.d.ac.url = async (u) => { ac.push(u); }; await A.yurut(A.hizliKomut('yeni sekme'), c.d); assert.deepStrictEqual(ac, ['https://www.google.com']);
});
test('görüşme sekmesi (Meet, Zoom, Teams) sesle kapatılmaz ve yenilenmez; yeni sekme açılabilir', async () => {
  for (const t of ['Meet – abc-defg-hij - Google Chrome', 'Toplantı | Microsoft Teams - Microsoft Edge', 'Zoom Web Client - Google Chrome']) {
    const cr = { hwnd: '8', pid: 51, process: 'chrome', title: t }; const kur = (komut) => { const a = sahte({ komut, onayli: false, aktif: cr }); const w = a.d.win; a.d.win = async (o, v) => (o === 'fg' ? { fg: cr } : w(o, v)); return a; };
    for (const k of ['sekmeyi kapat', 'yenile', 'geri']) { const a = kur(k); await assert.rejects(() => A.yurut(A.hizliKomut(k), a.d), /görüşme/, t); assert.ok(!a.log.some((x) => x[0] === 'chord')); } const y = kur('yeni sekme'); await A.yurut(A.hizliKomut('yeni sekme'), y.d); assert.ok(y.log.some((x) => x[0] === 'chord'));
  }
});
test('ses tuşu kademe kadar basılır; pencere değiştir sıradaki açık pencereye geçer, kendi penceremize ve masaüstüne geçmez', async () => {
  const a = sahte({ komut: 'sesi 20 kıs', onayli: false }); await A.yurut(A.hizliKomut('sesi 20 kıs'), a.d); assert.strictEqual(a.log.filter((x) => x[0] === 'chord' && x[1].v[0] === 0xAE).length, 10);
  const y = sahte({ komut: 'sesi yüzde 50 yap', onayli: false }); await A.yurut(A.hizliKomut('sesi yüzde 50 yap'), y.d); assert.deepStrictEqual([0xAE, 0xAF].map((k) => y.log.filter((x) => x[0] === 'chord' && x[1].v[0] === k).length), [50, 25]);
  const p = (hwnd, pid, title, min = false) => ({ hwnd, pid, process: 'x', title, min }); const l = [p('1', 1, 'Copilot PRO'), p('7', 50, 'Kitap1'), p('9', 60, 'Küçük', true), p('3', 61, 'Program Manager'), p('4', 62, 'Belge1 - Word')];
  const b = sahte({ komut: 'pencere değiştir', onayli: false }); const w = b.d.win; b.d.win = async (o, v) => { const r = await w(o, v); return o === 'windows' ? { windows: l } : r; }; await A.yurut(A.hizliKomut('pencere değiştir'), b.d); assert.deepStrictEqual(b.log.filter((x) => x[0] === 'focus').map((x) => x[1].hwnd), ['4']);
});
test('oturum: "YouTube\'da KDV ara" adresi hemen açar; Gemini\'ye istek ve ekran görüntüsü gitmez, pencere bilgisi beklenmez', async () => {
  const o = oturum({ win: () => null }); await o.r.komut("Windows, YouTube'da KDV ara"); assert.deepStrictEqual(o.acilan, ['https://www.youtube.com/results?search_query=KDV']); assert.strictEqual(o.istek.length, 0); assert.ok(!o.w.opak); o.r.kapat();
});
test('Ayarlar\'daki kendi kısayol adı sözlükten önce gelir', async () => {
  const kendi = A.kisayollariOku('GİB = https://portal.ornek.com\nMuhasebe = C:\\LOGO\\Tiger.exe'); assert.strictEqual(A.kisayolKomut("GİB'i aç", kendi).adimlar[0].ad, 'GİB'); assert.strictEqual(A.kisayolKomut('YouTube aç', kendi), null); assert.strictEqual(A.kisayolKomut('GİB aç', []), null);
  const o = oturum({ ek: { ayar: () => ({ gmKey: 'GMTEST', dgKey: 'DG', gmModel: 'gemini-helium', rehberKisayollar: 'GİB = https://portal.ornek.com' }) } }); await o.r.komut('Windows, GİB aç'); assert.deepStrictEqual(o.acilan, ['https://portal.ornek.com/']); assert.strictEqual(o.istek.length, 0); o.r.kapat();
});
test('kurulu olmayan WhatsApp/Spotify tarayıcı sürümüyle açılır', () => { assert.strictEqual(A.programSitesi("WhatsApp'ı"), 'https://web.whatsapp.com'); assert.strictEqual(A.programSitesi('Spotify'), 'https://open.spotify.com'); assert.strictEqual(A.programSitesi('Excel'), ''); });

title('Belge komutu ve fişi ekranda doldurma');
test('fatura komutları tanınır (taraf, Excel, doldur); soru, işaretleme ve yıkıcı söz tanınmaz', () => {
  const b = (s) => { const r = A.belgeKomutu(s); return r && [r.yon, r.excel, r.doldur].join(); };
  Object.entries({ 'şu faturanın muhasebe kaydını yap': ',false,false', 'ekrandaki faturanın muhasebe kaydını yap': ',false,false', 'şu faturayı işle': ',false,false', 'ekrandaki faturayı işle': ',false,false', "yevmiye fişini çıkar ve Excel'e aktar": ',true,false', 'Ekrandaki belgeyi kaydet': ',false,false', 'satış faturasını işle': 'satis,false,false', 'gelen faturayı kaydet': 'alis,false,false', "bu faturanın kaydını yap Excel'e yaz": ',false,true', 'serbest meslek makbuzunun kaydını çıkar': ',false,false', "bu faturayı Excel'e aktar": ',true,false', "faturayı Logo'ya işle": ',false,true', 'satıcı faturasını işle': 'alis,false,false', 'satıcı olarak bu faturayı işle': 'satis,false,false', 'müşteri faturasını işle': 'satis,false,false', 'ekrandaki faturayı kaydeder misin': ',false,false', 'faturanın yevmiyesini yaz': ',false,false' }).forEach(([s, x]) => assert.strictEqual(b(s), x, s));
  ['fatura kaydı nasıl yapılır', 'faturayı işaretle', 'faturayı sil', 'bu belgeyi kaydet', 'kaydet', "Excel'i aç", 'fatura tarihini göster', 'faturayı öde', "mizanı Excel'e aktar", "fatura tarihini Excel'e yaz", 'faturayı aç', 'faturayı kaydetme', 'ekrandaki faturayı işleme'].forEach((s) => assert.strictEqual(A.belgeKomutu(s), null, s));
});
test('belge komutu ana pencereye devredilir: katman önce kapanır, buradan görüntü ya da istek gitmez', async () => {
  const gelen = []; let acikMi = null; const o = oturum({ ek: { belge: (i) => { gelen.push(i); acikMi = o.r.durum(); } } }); await o.r.komut("yevmiye fişini çıkar ve Excel'e aktar");
  assert.deepStrictEqual(gelen, [{ yon: '', doldur: false, excel: true, komut: "yevmiye fişini çıkar ve Excel'e aktar" }]); assert.strictEqual(acikMi, 'kapali'); assert.ok(o.w.oldu); assert.strictEqual(o.istek.length, 0);
});
const olunca = async (kosul, ms = 6000) => { for (const son = Date.now() + ms; !kosul() && Date.now() < son;) await bekle(20); assert.ok(kosul(), 'beklenen durum oluşmadı'); }; // sabit süre yerine durum beklenir (yavaş bilgisayar)
const FISX = { tarih: '2026-12-18', borc: 1200.5, satirlar: [{ fis: '1', kod: '153', ad: 'Ticari Mallar', borc: 1000.42, alacak: 0, not: '' }, { fis: '1', kod: '191', ad: 'İndirilecek KDV', borc: 200.08, alacak: 0, not: '' }, { fis: '1', kod: '320', ad: 'Satıcılar', borc: 0, alacak: 1200.5, not: '' }] };
const YER = { tur: 'tablo', baslik: true, sutunlar: ['kod', 'ad', 'borc', 'alacak'], baslangic: [200, 30, 220, 100], satirlar: [{ no: 1, kod: [200, 30, 220, 100], borc: [200, 400, 220, 480] }] };
test('Excel: önce işaret ve önizleme, onayla tek yapıştırma; tutar modelden değil fişten, kuruş dil ayarından bağımsız; ana pencere gizlenip geri gelir', async () => {
  const gizle = []; const o = oturum({ plan: YER, ek: { anaPencere: (v) => gizle.push(v) } }); assert.throws(() => R.olustur({ win32: false, electron: { ipcMain: new EventEmitter(), screen: {} } }).fis(FISX), /Windows/);
  o.r.fis(FISX); const w = o.wl.at(-1); assert.deepStrictEqual(gizle, [true]); const tik = (k, ...a) => o.ipc.emit(k, { sender: w.webContents }, ...a); const son = () => w.log.filter((x) => x.durum).pop();
  await bekle(30); tik('rehber-hazir'); await olunca(() => son() && son().durum === 'onizleme'); const s = son(); assert.strictEqual(w.log.find((x) => x.basla).sessiz, true); assert.strictEqual(s.cizim.length, 3); assert.deepStrictEqual(s.cizim.map((x) => x.etiket), ['1) 153 · Borç 1.000,42', '2) 191 · Borç 200,08', '3) 320 · Alacak 1.200,50']); assert.ok(s.cizim.every((x) => x.yan)); assert.strictEqual(s.onayMetni, 'Doldur (Enter)');
  const g = o.istek[0][1]; assert.ok(/1\) 153 Ticari Mallar: Borç 1\.000,42/.test(g.contents[0].parts[1].text)); assert.ok(/yalnız yer bildir/.test(g.systemInstruction.parts[0].text)); assert.ok(!o.ops().includes('click'));
  await bekle(420); tik('rehber-onay', s.no); await olunca(() => /Fiş yazıldı/.test(son().mesaj)); assert.ok(o.ops().includes('click')); assert.deepStrictEqual(o.sp.kay.filter((x) => x.op === 'chord').map((x) => x.v), [[0x11, 0x56]]);
  assert.strictEqual(o.pano.metin, '153\tTicari Mallar\t=100042/100\t\r\n191\tİndirilecek KDV\t=20008/100\t\r\n320\tSatıcılar\t\t=120050/100'); assert.match(son().mesaj, /Fiş yazıldı.*kaydetmeyi sen yap/); o.r.kapat(); assert.deepStrictEqual(gizle, [true, false]);
});
test('muhasebe ekranı: yalnız işaretlenen boş satırlar yazılır, kalan için kullanıcı beklenir; kaydet/Enter basılmaz', async () => {
  const LG = { hwnd: '7', pid: 999999, process: 'Tiger', title: 'LOGO Tiger 3' }; const yer = { tur: 'form', satirlar: [{ no: 1, kod: [300, 30, 320, 100], borc: [300, 400, 320, 480] }, { no: 2, kod: [320, 30, 340, 100], borc: null }] };
  const o = oturum({ plan: yer, win: (j) => (j.op === 'at' || j.op === 'fg' || j.op === 'windows' ? { fg: LG, windows: [LG], win: LG, el: { name: 'Hesap Kodu', names: ['Hesap Kodu'] } } : { apps: [] }) }); o.r.fis(FISX); const w = o.wl.at(-1); const tik = (k, ...a) => o.ipc.emit(k, { sender: w.webContents }, ...a); const son = () => w.log.filter((x) => x.durum).pop();
  await bekle(30); tik('rehber-hazir'); await olunca(() => son() && son().durum === 'onizleme'); const s = son(); assert.deepStrictEqual(s.maddeler, ['153 Ticari Mallar: Borç 1.000,42']); await bekle(420); tik('rehber-onay', s.no); await olunca(() => son().onayMetni === 'Sıradaki satır (Enter)');
  assert.deepStrictEqual(o.sp.kay.filter((x) => x.op === 'text').map((x) => x.s), ['153', '1000,42']); assert.ok(!o.ops().includes('chord')); const s2 = son(); assert.strictEqual(s2.maddeler.length, 2); await bekle(420); await o.r.komut('devam'); await olunca(() => o.istek.length === 2); assert.ok(/Girilecek fiş satırları:\n1\) 191/.test(o.istek[1][1].contents[0].parts[1].text)); o.r.kapat();
});
test('tablo bulunamazsa: Excel\'de seçili hücreye başlıkla, başka programda açık hata; kutusu bozuk yanıt kullanılmaz', () => {
  const FIS = require('../main/fis_ekran.js'); const bos = FIS.yerCoz('{"tur":"yok","mesaj":""}'); const e = FIS.plan(FISX, bos, { process: 'EXCEL' }); assert.deepStrictEqual(e.adimlar.map((x) => x.eylem), ['fis_yapistir']); assert.ok(e.adimlar[0].metin.startsWith('Hesap Kodu\tHesap Adı\tBorç\tAlacak\r\n153')); assert.match(e.mesaj, /seçili/);
  const l = FIS.plan(FISX, bos, { process: 'Tiger' }); assert.deepStrictEqual([l.adimlar.length, /boş fiş satırı bulamadım/.test(l.mesaj)], [0, true]); assert.strictEqual(FIS.yerCoz({ tur: 'tablo', baslangic: [5, 5, 2, 9] }).baslangic, null); assert.throws(() => FIS.yerCoz('merhaba'));
  assert.strictEqual(FIS.tablo({ satirlar: [{ ...FISX.satirlar[0], ad: '=HYPERLINK("x")\tz' }] }, ['ad'], false), 'HYPERLINK("x") z', 'hücreye formül sızmaz'); assert.strictEqual(A.kapi({ adimlar: e.adimlar }, '').karar, 'onay');
});
test('Göz Teması şeridi alt ortadaysa komut çubuğu üstte açılır', async () => {
  const ac = async (serit) => { const o = oturum({ ek: { serit: () => serit } }); o.tik('rehber-hazir'); const v = o.w.log.find((x) => x.basla).altDolu; o.r.kapat(); return v; };
  assert.strictEqual(await ac({ x: 180, y: 465, width: 640, height: 125 }), true); assert.strictEqual(await ac({ x: 180, y: 40, width: 640, height: 125 }), false); assert.strictEqual(await ac(null), false); assert.ok(/altDolu && !ust/.test(src('renderer/rehber.js')));
});

title('Yalıtım, paketleme, arayüz');
test('canlı hat ve stüdyo dosyaları modülden etkilenmez; yeni paket yok; dosyalar kuruluma girer', () => {
  ['renderer/app.js', 'renderer/studyo.js', 'renderer/ozellikler.js'].forEach((f) => assert.ok(!/rehber|desktop_agent/i.test(src(f)), f)); const p = JSON.parse(src('package.json')); assert.deepStrictEqual(Object.keys(p.dependencies), ['electron-updater', 'exceljs']); ['rehber.html', 'rehber-preload.js', 'main/**/*.js', 'main/win_helper.ps1'].forEach((f) => assert.ok(p.build.files.includes(f), f)); assert.deepStrictEqual(p.build.asarUnpack, ['main/win_helper.ps1', '**/sherpa-onnx*/**', 'assets/wake/**']);
  const m = src('index.js'); assert.ok(m.includes("safeRegister('CommandOrControl+Shift+R', rehberAc)") && m.includes("safeRegister('CommandOrControl+Shift+S'")); assert.ok(src('pwa/mobil.js').includes("'rehberAyar'"));
});
test('innerHTML/eval/satır içi betik yok; CSP yalnız Deepgram\'a açık; köprüde yalnız sabit kanallar', () => {
  ['main/desktop_agent.js', 'main/rehber_pencere.js', 'renderer/rehber.js', 'renderer/rehber_ayar.js', 'rehber-preload.js'].forEach((f) => assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|shell:\s*true|\bexec(?:Sync|File)?\(/.test(src(f)), f)); const h = src('rehber.html'); assert.ok(/default-src 'none'; script-src 'self'/.test(h) && /connect-src wss:\/\/api\.deepgram\.com;/.test(h)); assert.ok(!/<script(?![^>]*src=)/.test(h) && !/\son[a-z]+="/.test(h)); assert.ok(!/invoke/.test(src('rehber-preload.js')));
});

(async () => { for (const [n, f] of q) { if (!f) { console.log(`\n${n}`); continue; } try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack}`); } } console.log(`\n${passed} geçti, ${failed} başarısız`); process.exit(failed ? 1 : 0); })();
