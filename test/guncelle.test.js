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
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.deepStrictEqual(G.testFilesFromScript(pkg.scripts.test), ['test/nlp.test.js', 'test/muhasebe2026.test.js', 'test/core.test.js', 'test/guncelle.test.js']);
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
      fs.writeFileSync(path.join(root, 'node_modules', n, 'package.json'), JSON.stringify({ name: n, version: ver }));
    }
  };
  setMods(installed);
  fs.mkdirSync(path.join(root, 'node_modules', 'electron', 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'electron', 'path.txt'), 'electron');
  fs.writeFileSync(path.join(root, 'node_modules', 'electron', 'dist', 'electron'), '');
  const calls = [];
  const run = (cmd, args, opt = {}) => {
    const line = [path.basename(cmd), ...args].join(' ');
    calls.push(line);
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
      assert.strictEqual(opt.env && opt.env.ELECTRON_RUN_AS_NODE, '1');
      return { status: o.electronStatus || 0 };
    }
    return { status: 99 };
  };
  const logs = [];
  const go = (argv) => G.main(argv, { root, run, log: (m) => logs.push(m) });
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const has = (f) => fs.existsSync(path.join(root, f));
  return { root, calls, logs, go, read, has, pkgOrig, lockOrig };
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
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'guncelle.js'), 'utf8');
  const reqs = [...src.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(reqs)].sort(), ['child_process', 'fs', 'path']);
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
