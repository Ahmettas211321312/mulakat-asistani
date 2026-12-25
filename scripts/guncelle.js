#!/usr/bin/env node
/* ============================================================
 * Copilot PRO — Güvenli Electron / electron-builder güncelleyici
 *
 *   npm run guncelle                  → kontrol et, uygula, test et (hata olursa geri al)
 *   npm run guncelle -- --kontrol     → yalnızca hangi güncellemelerin olduğunu göster
 *   npm run guncelle -- --dist        → testler geçerse kurulum dosyasını da üret (npm run dist)
 *   npm run guncelle -- --ayni-major  → ana sürümü değiştirme (ör. electron 45.x içinde kal)
 *
 * Akış: package.json + package-lock.json yedeklenir (*.bak) → npm install → npm test →
 *       aynı testler yeni Electron'un kendi Node'u ile (ELECTRON_RUN_AS_NODE) → [--dist] →
 *       hepsi 0 hata ise yeni sürüm korunur; herhangi bir adım hata verirse iki dosya
 *       yedekten geri yazılır ve "npm ci" ile node_modules eski haline döndürülür.
 * Harici paket kullanmaz (yalnızca Node çekirdek modülleri).
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PAKETLER = ['electron', 'electron-builder'];
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemver(v) {
  const m = String(v || '').trim().match(SEMVER_RE);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || '', raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? '-' + m[4] : ''}` };
}

// > 0 → a daha yeni; ön sürüm (beta/alpha) aynı numaralı kararlı sürümden eskidir
function cmpSemver(a, b) {
  const x = typeof a === 'string' ? parseSemver(a) : a;
  const y = typeof b === 'string' ? parseSemver(b) : b;
  if (!x || !y) return 0;
  return (x.major - y.major) || (x.minor - y.minor) || (x.patch - y.patch) ||
    (x.pre === y.pre ? 0 : !x.pre ? 1 : !y.pre ? -1 : (x.pre < y.pre ? -1 : 1));
}

// Hedef sürüm: varsayılan 'latest' etiketi; --ayni-major ile aynı ana sürümdeki en yeni kararlı sürüm
function pickTarget(installed, latest, versions, sameMajor) {
  const cur = parseSemver(installed);
  if (!cur) return '';
  let best = null;
  if (sameMajor) {
    for (const v of Array.isArray(versions) ? versions : []) {
      const p = parseSemver(v);
      if (p && !p.pre && p.major === cur.major && (!best || cmpSemver(p, best) > 0)) best = p;
    }
  } else {
    const p = parseSemver(latest);
    if (p && !p.pre) best = p;
  }
  return best && cmpSemver(best, cur) > 0 ? best.raw : '';
}

function testFilesFromScript(script) {
  const out = [];
  const re = /(?:^|&&|;)\s*node\s+([^\s&;|]+\.js)/g;
  let m;
  while ((m = re.exec(String(script || '')))) out.push(m[1]);
  return out;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function installedVersion(root, name) {
  const p = readJson(path.join(root, 'node_modules', name, 'package.json'));
  if (p && parseSemver(p.version)) return parseSemver(p.version).raw;
  const pkg = readJson(path.join(root, 'package.json')) || {};
  const range = (pkg.devDependencies || {})[name] || (pkg.dependencies || {})[name] || '';
  const v = parseSemver(String(range).replace(/^[\^~>=<\s]+/, ''));
  return v ? v.raw : '';
}

// Electron yolunu paketin kendisine sordur: alt süreçte require('electron') (tembel ikili indirmesi varsa tetiklenir).
// node, process.execPath ile kabuksuz çalışır → Windows'ta tırnak/kaçış sorunu olmaz.
const ELECTRON_PATH_JS = "process.stdout.write(require('electron'))";

function lastLine(s) {
  const lines = String(s || '').trim().split(/\r?\n/);
  return (lines[lines.length - 1] || '').trim(); // indirme ilerleme satırları varsa yol en sondadır
}

function queryElectronPath(run, root) {
  const r = run(process.execPath, ['-e', ELECTRON_PATH_JS], { cwd: root, capture: 'stdout' });
  const exe = r.status === 0 ? lastLine(r.stdout) : '';
  return exe && path.isAbsolute(exe) && fs.existsSync(exe) ? exe : '';
}

function electronBinary(root, run = defaultRun) {
  const exe = queryElectronPath(run, root);
  if (exe) return exe;
  // Yol döndü ama ikili yoksa: bazı sürümler indirmeyi CLI'nin ilk çalıştırılmasında yapar →
  // paketin kendi CLI'sini bir kez "--version" ile çalıştır, ardından yolu yeniden sor
  const pkg = readJson(path.join(root, 'node_modules', 'electron', 'package.json')) || {};
  const bin = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin && pkg.bin.electron) || '';
  if (!bin) return '';
  run(process.execPath, [path.join(root, 'node_modules', 'electron', bin), '--version'], { cwd: root });
  return queryElectronPath(run, root);
}

// npm Windows'ta npm.cmd'dir ve kabuk ister; argümanlar sabit/doğrulanmış (kullanıcı girdisi yok)
function defaultRun(cmd, args, { cwd, capture = false, env } = {}) {
  const isNpm = cmd === 'npm';
  const r = spawnSync(cmd, args, {
    cwd,
    env: env ? { ...process.env, ...env } : process.env,
    shell: isNpm && process.platform === 'win32',
    // capture: 'stdout' → çıktı yakalanır, hata/indirme ilerlemesi ekranda görünür
    stdio: capture === 'stdout' ? ['ignore', 'pipe', 'inherit'] : capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  return { status: r.error ? 1 : r.status, stdout: r.stdout || '', stderr: r.stderr || (r.error ? String(r.error.message) : '') };
}

function npmInfo(run, root, name) {
  const r = run('npm', ['view', name, 'dist-tags', 'versions', '--json'], { cwd: root, capture: true });
  if (r.status !== 0) return null;
  try {
    const j = JSON.parse(r.stdout);
    const tags = j['dist-tags'] || {};
    return { latest: tags.latest || '', versions: Array.isArray(j.versions) ? j.versions : [] };
  } catch {
    return null;
  }
}

function main(argv = process.argv.slice(2), deps = {}) {
  const root = deps.root || path.resolve(__dirname, '..');
  const run = deps.run || defaultRun;
  const log = deps.log || ((m) => console.log(m));
  const KNOWN = ['--kontrol', '--dist', '--ayni-major'];
  const unknown = argv.filter((a) => !KNOWN.includes(a));
  if (unknown.length) { log(`Bilinmeyen seçenek: ${unknown.join(' ')}  (geçerli: ${KNOWN.join(' ')})`); return 2; }
  const opt = { kontrol: argv.includes('--kontrol'), dist: argv.includes('--dist'), ayniMajor: argv.includes('--ayni-major') };

  const pkgPath = path.join(root, 'package.json');
  const lockPath = path.join(root, 'package-lock.json');
  if (!fs.existsSync(pkgPath)) { log('package.json bulunamadı.'); return 2; }
  if (!fs.existsSync(lockPath)) { log('package-lock.json yok: güvenli geri alma için gerekli. Önce "npm install" çalıştır.'); return 2; }

  // 1) Kontrol
  log('▶ Güncellemeler kontrol ediliyor...');
  const plan = [];
  for (const name of PAKETLER) {
    const cur = installedVersion(root, name);
    const info = npmInfo(run, root, name);
    if (!info) { log(`✗ ${name}: npm kayıt bilgisi alınamadı (internet bağlantısını kontrol et). Hiçbir şey değiştirilmedi.`); return 2; }
    const to = pickTarget(cur, info.latest, info.versions, opt.ayniMajor);
    const major = to && parseSemver(to).major !== (parseSemver(cur) || {}).major;
    log(`  ${name}: kurulu ${cur || '?'} · en yeni ${info.latest || '?'}${to ? ` → ${to}${major ? ' (ANA SÜRÜM değişiyor)' : ''}` : ' · güncel'}`);
    if (to) plan.push({ name, from: cur, to });
  }
  if (!plan.length) { log('✓ electron ve electron-builder güncel. Değişiklik yapılmadı.'); return 0; }
  if (opt.kontrol) { log('(--kontrol: yalnızca rapor; uygulamak için seçeneksiz çalıştır)'); return 0; }

  // 2) Yedek (bellekte + diskte *.bak; *.bak .gitignore ve paketleme dışındadır)
  if ([pkgPath, lockPath].some(f => fs.existsSync(f + '.bak'))) {
    log('Önceki işlemden kalan .bak dosyaları korundu. Geri yükleme durumunu kontrol edin.');
    return 2;
  }
  const orig = { pkg: fs.readFileSync(pkgPath), lock: fs.readFileSync(lockPath) };
  fs.writeFileSync(pkgPath + '.bak', orig.pkg);
  fs.writeFileSync(lockPath + '.bak', orig.lock);
  const restoreFiles = () => { fs.writeFileSync(pkgPath, orig.pkg); fs.writeFileSync(lockPath, orig.lock); };
  const dropBackups = () => { for (const f of [pkgPath + '.bak', lockPath + '.bak']) { try { fs.unlinkSync(f); } catch {} } };
  // Ctrl+C çalışan alt komutu (npm install/test) durdurur → o adım başarısız sayılır → geri alma yine çalışır.
  // Bu boş dinleyici, betiğin kendisinin yarıda ölüp package.json'ı değişmiş bırakmasını engeller.
  const onSigint = () => { log('\n⚠ İptal isteği: geri alma tamamlanıyor, pencereyi kapatma.'); };
  if (!deps.run) process.on('SIGINT', onSigint);

  const failAt = (step, r) => { log(`✗ ${step} başarısız (çıkış kodu ${r && r.status}).`); return false; };
  const step = (name, fn) => {
    log(`▶ ${name}...`);
    try {
      const r = fn();
      return r?.status === 0 || failAt(name, r);
    } catch (err) {
      log(`✗ ${name} başlatılamadı (${err.code || err.name}).`);
      return false;
    }
  };

  // 3) Uygula ve doğrula
  log('ℹ Copilot PRO açıksa kapat (Windows çalışan electron.exe dosyasını kilitler).');
  const ok =
    step(`Kuruluyor: ${plan.map((x) => `${x.name}@${x.to}`).join(', ')}`, () =>
      run('npm', ['install', '--save-dev', ...plan.map((x) => `${x.name}@${x.to}`)], { cwd: root })) &&
    step('Kurulan sürümler doğrulanıyor', () => {
      const bad = plan.filter((x) => installedVersion(root, x.name) !== x.to);
      if (bad.length) log(`  Beklenen sürüm kurulmadı: ${bad.map((x) => `${x.name} (${installedVersion(root, x.name) || 'yok'} ≠ ${x.to})`).join(', ')}`);
      return { status: bad.length ? 1 : 0 };
    }) &&
    step('npm test', () => run('npm', ['test'], { cwd: root })) &&
    step('Testler yeni Electron\'un Node çalışma ortamında', () => {
      const exe = electronBinary(root, run);
      if (!exe) { log('  Electron çalıştırılabilir dosyası alınamadı (require(\'electron\') yolu yok ya da ikili indirilemedi).'); return { status: 1 }; }
      log(`  Electron: ${exe}`);
      const scripts = readJson(pkgPath)?.scripts || {};
      const files = [...new Set(['pretest', 'test', 'posttest'].flatMap(k => testFilesFromScript(scripts[k])))];
      if (!files.length) return { status: 1 };
      for (const f of files) {
        const r = run(exe, [f], { cwd: root, env: { ELECTRON_RUN_AS_NODE: '1' } });
        if (r.status !== 0) { log(`  ${f} Electron Node'unda başarısız.`); return r; }
      }
      return { status: 0 };
    }) &&
    (!opt.dist || step('Paketleniyor (npm run dist)', () => run('npm', ['run', 'dist'], { cwd: root })));

  if (ok) {
    dropBackups();
    if (!deps.run) process.removeListener('SIGINT', onSigint);
    log(`\n✓ Güncelleme tamam: ${plan.map((x) => `${x.name} ${x.from} → ${x.to}`).join(', ')}. Testler 0 hata.${opt.dist ? ' Kurulum dosyası dist/ klasöründe.' : ''}`);
    return 0;
  }

  // 4) Geri al
  log('\n↩ Geri alınıyor: package.json ve package-lock.json yedekten yazılıyor, ardından "npm ci"...');
  restoreFiles();
  const restored = step('Eski bağımlılıklar geri yükleniyor', () => run('npm', ['ci'], { cwd: root }));
  if (!deps.run) process.removeListener('SIGINT', onSigint);
  if (restored) {
    dropBackups();
    log('✓ Eski sürüme dönüldü; proje güncelleme öncesiyle aynı. Hiçbir şey kaybolmadı.');
  } else {
    log('⚠ Dosyalar geri yüklendi ama "npm ci" tamamlanamadı (internet/kilitli dosya). Uygulamayı kapatıp "npm ci" komutunu elle çalıştır. Yedekler: package.json.bak, package-lock.json.bak');
  }
  return 1;
}

if (require.main === module) process.exitCode = main();

module.exports = { main, parseSemver, cmpSemver, pickTarget, testFilesFromScript, installedVersion, electronBinary, ELECTRON_PATH_JS, PAKETLER };
