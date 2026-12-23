// Sesli Masaüstü Kontrolü & Ekran Rehberi testleri — gerçek fare/klavye/PowerShell çağrısı YOK (sahte Windows)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const A = require('../main/desktop_agent.js');
const R = require('../main/rehber_pencere.js');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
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
function oturum({ koruma = true, plan: pl, win } = {}) {
  const ipc = new EventEmitter(); const ks = {}; const wl = []; const istek = [];
  class BW { constructor(o) { this.o = o; this.log = []; this.webContents = Object.assign(new EventEmitter(), { send: (k, v) => { this.log.push(v); }, setWindowOpenHandler() {} }); this.ev = new EventEmitter(); wl.push(this); } on(a, f) { this.ev.on(a, f); } once(a, f) { this.ev.once(a, f); } isDestroyed() { return !!this.oldu; } destroy() { this.oldu = true; this.ev.emit('closed'); } setContentProtection(v) { this.koruma = v; } setIgnoreMouseEvents(v, o) { this.fare = [v, o]; } loadFile() { setImmediate(() => this.ev.emit('ready-to-show')); return Promise.resolve(); } setAlwaysOnTop(v, s) { this.ust = s; } setBounds() {} showInactive() {} focus() {} setFocusable(v) { this.odak = v; } setOpacity(v) { (this.opak = this.opak || []).push(v); } }
  const img = { isEmpty: () => false, getSize: () => ({ width: 1500, height: 900 }), toJPEG: () => Buffer.from('x'), crop() { return this; }, resize() { return this; }, toBitmap: () => Buffer.alloc(16) };
  const W = { hwnd: '7', pid: 999999, process: 'EXCEL', title: 'Kitap1' }; const sp = sahteSpawn(win || ((j) => ({ fg: W, windows: [W], win: W, el: { name: 'B2', names: ['B2'] }, apps: [] })));
  const r = R.olustur({ win32: true, spawnFn: sp, kok: '/x', korumali: () => koruma, ayar: () => ({ gmKey: 'g', dgKey: 'd' }), istek: async (u, i) => { istek.push([u, JSON.parse(i.body)]); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(pl) }] } }] }) }; }, electron: { BrowserWindow: BW, ipcMain: ipc, shell: { openPath: async () => '', openExternal: async () => {} }, app: { getPath: () => '/x' }, globalShortcut: { register: (k, f) => { ks[k] = f; }, unregister: (k) => { delete ks[k]; } }, desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: img }] }, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1000, height: 600 }, scaleFactor: 1.5 }), dipToScreenPoint: (p) => p } } });
  r.ac(); return { r, ipc, ks, w: wl[0], sp, istek, son: () => wl[0].log.filter((x) => x.durum).pop(), ops: () => sp.kay.map((x) => x.op), tik: (k, ...a) => ipc.emit(k, { sender: wl[0].webContents }, ...a) };
}
test('katman: şeffaf, çerçevesiz, en üstte, görev çubuğunda yok, tıklama alta geçer', async () => { const o = oturum(); ['transparent', 'alwaysOnTop', 'skipTaskbar'].forEach((k) => assert.strictEqual(o.w.o[k], true, k)); assert.strictEqual(o.w.o.frame, false); assert.deepStrictEqual(o.w.fare, [true, { forward: true }]); assert.strictEqual(o.w.o.webPreferences.sandbox, true); o.tik('rehber-fare', true); assert.strictEqual(o.w.fare[0], false); o.tik('rehber-fare', false); assert.strictEqual(o.w.fare[0], true); o.r.kapat(); });
test('gizlilik: açılışta ana pencereyle aynı, değişince anında eşitlenir; koruma kapalıyken görüntüde rehber görünmez', async () => {
  const a = oturum({ koruma: true }); assert.strictEqual(a.w.koruma, true); a.r.gizlilik(false); assert.strictEqual(a.w.koruma, false); a.r.kapat();
  const b = oturum({ koruma: false, plan: { adimlar: [] } }); assert.strictEqual(b.w.koruma, false); await b.r.komut('şu hatayı işaretle'); assert.deepStrictEqual(b.w.opak, [0, 1]); b.r.kapat();
  const m = src('index.js'); assert.strictEqual((m.match(/win\.setContentProtection\(isContentProtected\);\n  if \(rehber\) rehber\.gizlilik\(isContentProtected\)/g) || []).length, 1); assert.ok(/if \(rehber\) rehber\.gizlilik\(true\);/.test(m) && /korumali: \(\) => isContentProtected/.test(m));
});
test('tıklama: önce önizleme, 400 ms dolmadan ve yanlış numarayla onay geçmez, onayla çalışır', async () => {
  const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K, etiket: 'B2 hücresi' }] } }); await o.r.komut('B2 hücresine tıkla'); const s = o.son(); assert.strictEqual(s.durum, 'onizleme'); assert.deepStrictEqual(s.maddeler, ['Tıkla: B2 hücresi']); assert.strictEqual(s.cizim.length, 1);
  o.tik('rehber-onay', s.no); await bekle(20); assert.ok(!o.ops().includes('click')); await bekle(420); o.tik('rehber-onay', s.no + 5); await o.r.komut('bunu onayla'); assert.ok(!o.ops().includes('click')); await o.r.komut('Onayla'); assert.deepStrictEqual(o.sp.kay.find((x) => x.op === 'click') && [o.sp.kay.find((x) => x.op === 'click').x, o.sp.kay.find((x) => x.op === 'click').y], [375, 108]); o.r.kapat();
});
test('başka pencereden gelen IPC yok sayılır', async () => { const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K }] } }); await o.r.komut('buna tıkla'); const s = o.son(); await bekle(420); o.ipc.emit('rehber-onay', { sender: {} }, s.no); await bekle(20); assert.ok(!o.ops().includes('click')); o.r.kapat(); });
test('Esc: yürürken yardımcı süreci öldürür, pencereyi kapatır, kısayolu bırakır, sonraki adım çalışmaz', async () => {
  const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K, etiket: 'A' }, { eylem: 'type_text', metin: 'x' }] } }); await o.r.komut('A alanına tıkla yaz'); await bekle(420); const p = o.r.komut('onayla'); await bekle(60); o.ks.Escape(); await p; await bekle(250); assert.strictEqual(o.r.durum(), 'kapali'); assert.ok(o.w.oldu && o.sp.hep[0].c.oldu && !o.ks.Escape); assert.ok(!o.ops().includes('text'));
});
test('yıkıcı komutta Gemini\'ye görüntü gitmez; modelin yasak planı çalışmaz', async () => { const o = oturum({ plan: { adimlar: [{ eylem: 'click', kutu: K, etiket: 'Gönder' }] } }); await o.r.komut('bu dosyayı sil'); assert.strictEqual(o.istek.length, 0); assert.ok(o.son().hata); await o.r.komut('sağdaki mavi düğmeye bas'); assert.strictEqual(o.istek.length, 1); assert.ok(/Gönder/.test(o.son().hata)); assert.ok(!o.ops().includes('click')); o.r.kapat(); });

title('Yalıtım, paketleme, arayüz');
test('canlı hat ve stüdyo dosyaları modülden etkilenmez; yeni paket yok; dosyalar kuruluma girer', () => {
  ['renderer/app.js', 'renderer/studyo.js', 'renderer/ozellikler.js'].forEach((f) => assert.ok(!/rehber|desktop_agent/i.test(src(f)), f)); const p = JSON.parse(src('package.json')); assert.deepStrictEqual(Object.keys(p.dependencies), ['electron-updater', 'exceljs']); ['rehber.html', 'rehber-preload.js', 'main/**/*.js', 'main/win_helper.ps1'].forEach((f) => assert.ok(p.build.files.includes(f), f)); assert.deepStrictEqual(p.build.asarUnpack, ['main/win_helper.ps1']);
  const m = src('index.js'); assert.ok(m.includes("safeRegister('CommandOrControl+Shift+G', rehberAc)") && m.includes("safeRegister('CommandOrControl+Shift+S'")); assert.ok(src('pwa/mobil.js').includes("'rehberAyar'"));
});
test('innerHTML/eval/satır içi betik yok; CSP yalnız Deepgram\'a açık; köprüde yalnız sabit kanallar', () => {
  ['main/desktop_agent.js', 'main/rehber_pencere.js', 'renderer/rehber.js', 'renderer/rehber_ayar.js', 'rehber-preload.js'].forEach((f) => assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|shell:\s*true|\bexec(?:Sync|File)?\(/.test(src(f)), f)); const h = src('rehber.html'); assert.ok(/default-src 'none'; script-src 'self'/.test(h) && /connect-src wss:\/\/api\.deepgram\.com;/.test(h)); assert.ok(!/<script(?![^>]*src=)/.test(h) && !/\son[a-z]+="/.test(h)); assert.ok(!/invoke/.test(src('rehber-preload.js')));
});

(async () => { for (const [n, f] of q) { if (!f) { console.log(`\n${n}`); continue; } try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack}`); } } console.log(`\n${passed} geçti, ${failed} başarısız`); process.exit(failed ? 1 : 0); })();
