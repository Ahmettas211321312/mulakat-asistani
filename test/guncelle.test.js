// scripts/guncelle.js birim + uçtan uca testleri (gerçek npm/ağ çağrısı YOK; sahte çalıştırıcı)
// Çalıştır: node test/guncelle.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('../scripts/guncelle.js');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); } catch (err) { failed++; console.log('  ✗ ' + name + '\n      ' + (err && err.message ? err.message : err)); }
}

console.log('\nGüvenli paket güncelleyici (scripts/guncelle.js)');

test('semver: karşılaştırma, ön sürüm kararlıdan eskidir', () => {
  assert.ok(G.cmpSemver('46.0.0', '45.9.9') > 0);
  assert.ok(G.cmpSemver('45.10.0', '45.9.0') > 0);
  assert.ok(G.cmpSemver('46.0.0-beta.1', '46.0.0') < 0);
  assert.strictEqual(G.cmpSemver('26.0.0', '26.0.0'), 0);
  assert.strictEqual(G.parseSemver('^45.6.1'), null);
  assert.strictEqual(G.parseSemver('v45.6.1').raw, '45.6.1');
});

test('hedef sürüm: latest; --ayni-major ana sürümde kalır; beta ve eski sürüm seçilmez', () => {
  const vers = ['45.6.1', '45.7.0', '45.8.2', '46.0.0-beta.3', '46.1.0'];
  assert.strictEqual(G.pickTarget('45.6.1', '46.1.0', vers, false), '46.1.0');
  assert.strictEqual(G.pickTarget('45.6.1', '46.1.0', vers, true), '45.8.2');
  assert.strictEqual(G.pickTarget('46.1.0', '46.1.0', vers, false), '');
  assert.strictEqual(G.pickTarget('45.6.1', '47.0.0-beta.1', vers, false), '');
  assert.strictEqual(G.pickTarget('47.0.0', '46.1.0', vers, false), '');
});

test('test dosyaları npm test betiğinden çıkarılır', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8').replace(/\r\n/g, '\n'));
  assert.deepStrictEqual(G.testFilesFromScript(pkg.scripts.test), ['test/nlp.test.js', 'test/muhasebe2026.test.js', 'test/hesap.test.js', 'test/duzeltme.test.js', 'test/webfetch.test.js', 'test/core.test.js', 'test/gorusme.test.js', 'test/studyo.test.js', 'test/rehber.test.js', 'test/beyanname.test.js', 'test/temiz.test.js', 'test/pwa.test.js', 'test/guncelle.test.js']);
  assert.strictEqual(pkg.scripts.guncelle, 'node scripts/guncelle.js');
});

// ---- Sahte proje + sahte npm ----
function makeEnv(o = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guncelle-'));
  const installed = { electron: '45.6.1', 'electron-builder': '26.0.0', ...(o.installed || {}) };
  const latest = { electron: '46.1.0', 'electron-builder': '26.2.0', ...(o.latest || {}) };
  const pkgOrig = JSON.stringify({ name: 'x', scripts: { test: 'node test/a.test.js && node test/b.test.js' }, devDependencies: { electron: '^45.6.1', 'electron-builder': '^26.0.0' } }, null, 2) + '\n';
  const lockOrig = '{"lockfileVersion":3,"orijinal":true}\n';
  fs.writeFileSync(path.join(root, 'package.json'), pkgOrig);
  if (o.lock !== false) fs.writeFileSync(path.join(root, 'package-lock.json'), lockOrig);
  const setMods = (v) => {
    for (const [n, ver] of Object.entries(v)) {
      fs.mkdirSync(path.join(root, 'node_modules', n), { recursive: true });
      // gerçek npm gibi: electron paketinin package.json'ı her kurulumda "bin" alanıyla yazılır
      fs.writeFileSync(path.join(root, 'node_modules', n, 'package.json'), JSON.stringify({ name: n, version: ver, ...(n === 'electron' ? { bin: { electron: 'cli.js' } } : {}) }));
    }
  };
  setMods(installed);
  // Sahte Electron: ikili dosya YOK; yalnızca require('electron') (lazy) ya da CLI ilk çalıştırması "indirir"
  const exePath = path.join(root, 'node_modules', 'electron', 'dist', 'electron');
  const download = () => { fs.mkdirSync(path.dirname(exePath), { recursive: true }); fs.writeFileSync(exePath, ''); };
  const calls = [];
  const run = (cmd, args, opt = {}) => {
    const line = [path.basename(cmd), ...args].join(' ');
    calls.push(line);
    if (cmd === process.execPath && args[0] === '-e') {
      assert.strictEqual(args[1], "process.stdout.write(require('electron'))");
      assert.strictEqual(opt.cwd, root);
      assert.strictEqual(opt.capture, 'stdout');
      if (o.resolve === 'fail') return { status: 1, stdout: '' };
      if (o.resolve !== 'cli' && o.resolve !== 'never') download(); // require ilk çağrıda indirir
      return { status: 0, stdout: (o.noisy ? 'Electron indiriliyor... %100\n' : '') + exePath };
    }
    if (cmd === process.execPath && /cli\.js$/.test(args[0]) && args[1] === '--version') {
      if (o.resolve === 'cli') download();
      return { status: 0 };
    }
    if (cmd === 'npm' && args[0] === 'view') {
      if (o.offline) return { status: 1, stdout: '' };
      return { status: 0, stdout: JSON.stringify({ 'dist-tags': { latest: latest[args[1]] }, versions: [installed[args[1]], latest[args[1]]] }) };
    }
    if (cmd === 'npm' && args[0] === 'install') {
      const specs = args.filter((a) => a.includes('@'));
      const v = {};
      specs.forEach((s) => { const i = s.lastIndexOf('@'); v[s.slice(0, i)] = s.slice(i + 1); });
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      Object.entries(v).forEach(([n, ver]) => { pkg.devDependencies[n] = '^' + ver; });
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2));
      fs.writeFileSync(path.join(root, 'package-lock.json'), '{"degisti":true}');
      if (!o.installNoop) setMods(v);
      return { status: o.installStatus || 0 };
    }
    if (cmd === 'npm' && args[0] === 'test') return { status: o.testStatus || 0 };
    if (cmd === 'npm' && args[0] === 'run' && args[1] === 'dist') return { status: o.distStatus || 0 };
    if (cmd === 'npm' && args[0] === 'ci') { setMods(installed); return { status: o.ciStatus || 0 }; }
    if (path.basename(cmd) === 'electron') {
      assert.strictEqual(cmd, exePath, 'testler require(\'electron\') yolunu kullanmalı');
      assert.ok(fs.existsSync(exePath), 'ikili indirilmeden çalıştırılmamalı');
      assert.strictEqual(opt.env && opt.env.ELECTRON_RUN_AS_NODE, '1');
      return { status: o.electronStatus || 0 };
    }
    return { status: 99 };
  };
  const logs = [];
  const go = (argv) => G.main(argv, { root, run, log: (m) => logs.push(m) });
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const has = (f) => fs.existsSync(path.join(root, f));
  return { root, calls, logs, go, read, has, pkgOrig, lockOrig, exePath };
}

test('başarı: kurar, npm test + Electron Node testi 0 hata → yeni sürüm korunur, yedek silinir, npm ci YOK', () => {
  const e = makeEnv();
  assert.strictEqual(e.go([]), 0);
  assert.ok(e.calls.includes('npm install --save-dev electron@46.1.0 electron-builder@26.2.0'), e.calls.join(' | '));
  assert.ok(e.calls.includes('npm test'));
  assert.ok(e.calls.includes('electron test/a.test.js') && e.calls.includes('electron test/b.test.js'));
  assert.ok(!e.calls.includes('npm ci') && !e.calls.includes('npm run dist'));
  assert.strictEqual(JSON.parse(e.read('package.json')).devDependencies.electron, '^46.1.0');
  assert.ok(!e.has('package.json.bak') && !e.has('package-lock.json.bak'));
});

test('npm test hata → package.json ve package-lock.json BİREBİR geri yazılır, npm ci çalışır', () => {
  const e = makeEnv({ testStatus: 1 });
  assert.strictEqual(e.go([]), 1);
  assert.strictEqual(e.read('package.json'), e.pkgOrig);
  assert.strictEqual(e.read('package-lock.json'), e.lockOrig);
  assert.strictEqual(e.calls[e.calls.length - 1], 'npm ci');
  assert.ok(!e.has('package.json.bak'), 'npm ci başarılıysa yedek temizlenir');
  assert.ok(!e.calls.some((c) => c.startsWith('electron ')), 'npm test hatasında sonraki adımlar çalışmaz');
});

test('kurulum hatası / beklenen sürüm kurulmadı / Electron Node testi hatası → geri alınır', () => {
  for (const o of [{ installStatus: 1 }, { installNoop: true }, { electronStatus: 1 }]) {
    const e = makeEnv(o);
    assert.strictEqual(e.go([]), 1, JSON.stringify(o));
    assert.strictEqual(e.read('package.json'), e.pkgOrig, JSON.stringify(o));
    assert.strictEqual(e.read('package-lock.json'), e.lockOrig, JSON.stringify(o));
    assert.ok(e.calls.includes('npm ci'), JSON.stringify(o));
  }
});

test('Electron yolu alt süreçte require(\'electron\') ile alınır (lazy indirme tetiklenir), testlerden ÖNCE', () => {
  const e = makeEnv();
  assert.ok(!fs.existsSync(e.exePath), 'başlangıçta ikili yok');
  assert.strictEqual(e.go([]), 0);
  const q = e.calls.findIndex((c) => c.startsWith(`${path.basename(process.execPath)} -e process.stdout.write(require('electron'))`));
  const t = e.calls.findIndex((c) => c.startsWith('electron '));
  assert.ok(q !== -1 && t > q, e.calls.join(' | '));
  assert.ok(!e.calls.some((c) => c.includes('cli.js')), 'require yeterliyse CLI yedeği çalışmaz');
  assert.ok(e.logs.some((l) => l.includes(e.exePath)));
});

test('İndirme ilerleme satırı stdout\'a karışsa da yol son satırdan doğru okunur', () => {
  const e = makeEnv({ noisy: true });
  assert.strictEqual(e.go([]), 0);
});

test('require yol verip ikili yoksa: Electron CLI bir kez --version ile çalıştırılır, yol yeniden sorulur', () => {
  const e = makeEnv({ resolve: 'cli' });
  assert.strictEqual(e.go([]), 0);
  assert.ok(e.calls.some((c) => /cli\.js --version$/.test(c)));
  assert.strictEqual(e.calls.filter((c) => c.includes("require('electron')")).length, 2);
});

test('Electron yolu alınamaz / ikili hiç inmezse → geri alınır (package.json + lock birebir, npm ci)', () => {
  for (const resolve of ['fail', 'never']) {
    const e = makeEnv({ resolve });
    assert.strictEqual(e.go([]), 1, resolve);
    assert.strictEqual(e.read('package.json'), e.pkgOrig, resolve);
    assert.strictEqual(e.read('package-lock.json'), e.lockOrig, resolve);
    assert.ok(e.calls.includes('npm ci'), resolve);
    assert.ok(!e.calls.some((c) => c.startsWith('electron ')), resolve);
  }
});

test('Kaynak: path.txt / dist yolu tahmini yok; node kabuksuz (process.execPath) çalışır', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'guncelle.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(!/path\.txt/.test(src));
  assert.ok(!/'dist',/.test(src), 'dist/ klasörü elle birleştirilmez');
  assert.ok(src.includes("run(process.execPath, ['-e', ELECTRON_PATH_JS]"));
  assert.strictEqual(G.ELECTRON_PATH_JS, "process.stdout.write(require('electron'))");
  assert.ok(/shell: isNpm && process\.platform === 'win32'/.test(src), 'kabuk yalnızca Windows npm.cmd için');
});

test('--dist: testler geçince paketler; paketleme hatası da geri alır', () => {
  const ok = makeEnv();
  assert.strictEqual(ok.go(['--dist']), 0);
  assert.ok(ok.calls.includes('npm run dist') && !ok.calls.includes('npm ci'));
  const bad = makeEnv({ distStatus: 1 });
  assert.strictEqual(bad.go(['--dist']), 1);
  assert.strictEqual(bad.read('package.json'), bad.pkgOrig);
  assert.ok(bad.calls.includes('npm ci'));
});

test('npm ci de başarısızsa dosyalar yine eski hâlinde, .bak yedekleri korunur', () => {
  const e = makeEnv({ testStatus: 1, ciStatus: 1 });
  assert.strictEqual(e.go([]), 1);
  assert.strictEqual(e.read('package.json'), e.pkgOrig);
  assert.strictEqual(e.read('package.json.bak'), e.pkgOrig);
  assert.strictEqual(e.read('package-lock.json.bak'), e.lockOrig);
  assert.ok(e.logs.some((l) => l.includes('"npm ci" komutunu elle')));
});

test('--kontrol, güncel proje, ağ yok, kilit dosyası yok, bilinmeyen seçenek → hiçbir şey değişmez', () => {
  const k = makeEnv();
  assert.strictEqual(k.go(['--kontrol']), 0);
  assert.ok(!k.calls.some((c) => c.startsWith('npm install')));
  assert.strictEqual(k.read('package.json'), k.pkgOrig);
  const g = makeEnv({ latest: { electron: '45.6.1', 'electron-builder': '26.0.0' } });
  assert.strictEqual(g.go([]), 0);
  assert.ok(!g.calls.some((c) => c.startsWith('npm install')));
  const n = makeEnv({ offline: true });
  assert.strictEqual(n.go([]), 2);
  assert.strictEqual(n.read('package.json'), n.pkgOrig);
  const l = makeEnv({ lock: false });
  assert.strictEqual(l.go([]), 2);
  assert.strictEqual(l.calls.length, 0);
  const u = makeEnv();
  assert.strictEqual(u.go(['--hepsi']), 2);
  assert.strictEqual(u.calls.length, 0);
});

test('--ayni-major: electron ana sürümü değişmez', () => {
  const e = makeEnv({ latest: { electron: '45.9.0', 'electron-builder': '26.0.0' } });
  // sahte "versions" listesi kurulu + latest içerir; latest 45.x olduğu için aynı major
  assert.strictEqual(e.go(['--ayni-major']), 0);
  assert.ok(e.calls.includes('npm install --save-dev electron@45.9.0'), e.calls.join(' | '));
});

test('betik harici paket kullanmaz (yalnızca Node çekirdek modülleri)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'guncelle.js'), 'utf8').replace(/\r\n/g, '\n');
  // Alt sürece metin olarak giden require('electron') betiğin kendi bağımlılığı değildir
  const own = src.split('\n').filter((l) => !l.includes('const ELECTRON_PATH_JS') && !/^\s*(?:\/\/|\*|\/\*)/.test(l)).join('\n');
  const reqs = [...own.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(reqs)].sort(), ['child_process', 'fs', 'path']);
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
