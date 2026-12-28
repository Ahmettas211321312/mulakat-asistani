'use strict';
// Gerçek klasik betikleri ayrı bir pencere bağlamında çalıştırır.
// Ağ, zaman, diske yazma ve DOM sınırları kontrollüdür. Harici servis gerekmez.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { EventEmitter } = require('node:events');
const root = path.join(__dirname, '..');
const source = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
const noop = () => {};
const silent = () => ({ log: noop, error: noop, info: noop, warn: noop, debug: noop });

class Element {
  constructor(tag) {
    this.tagName = tag;
    this.style = { setProperty: noop };
    this.dataset = {};
    this.value = '';
    this.className = '';
    this.children = [];
    this.options = this.children;
    this.text = '';
    this.addEventListener = noop;
    this.classList = {
      contains: c => this.className.split(' ').includes(c),
      add: c => { if (!this.classList.contains(c)) this.className = (this.className + ' ' + c).trim(); },
      remove: c => { this.className = this.className.split(' ').filter(s => s !== c).join(' '); },
      toggle: (c, on = !this.classList.contains(c)) => { this.classList[on ? 'add' : 'remove'](c); return on; }
    };
  }
  get parentElement() { return this.parentNode || (this.root ? this : null); }
  get isConnected() { return this.root || !!this.parentNode?.isConnected; }
  set textContent(v) { for (const n of this.children) n.parentNode = null; this.children.length = 0; this.text = v; }
  get textContent() { return this.text + this.children.map(n => n.textContent).join(''); }
  get innerText() { return this.textContent; }
  get firstElementChild() { return this.children[0]; }
  get lastElementChild() { return this.children.at(-1); }
  appendChild(n) {
    if (n.tagName === '#fragment') { this.append(...n.children); return n; }
    n.remove();
    n.parentNode = this;
    this.children.push(n);
    return n;
  }
  append(...ns) { ns.forEach(n => this.appendChild(n)); }
  remove(i) {
    if (i != null) return this.children[i].remove();
    if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }
  insertBefore(n, ref) {
    if (!ref) return this.appendChild(n);
    n.parentNode = this;
    this.children.splice(this.children.indexOf(ref), 0, n);
  }
  insertAdjacentElement(_, n) { this.parentNode?.appendChild(n); }
  matches(sel) {
    const positive = sel.split(':')[0].split('.').slice(1);
    return positive.length && positive.every(c => this.classList.contains(c)) &&
      ![...sel.matchAll(/:not\(\.([\w-]+)\)/g)].some(m => this.classList.contains(m[1]));
  }
  closest(sel) { return this.matches(sel) ? this : this.parentNode?.closest(sel); }
  querySelectorAll(sel) { return this.children.flatMap(c => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  setAttribute() {}
  removeAttribute() {}
  scrollIntoView() {}
  focus() {}
}

function renderer(seed = {}) {
  const dom = new Map(), timers = new Map(), sockets = [], events = [], handlers = {};
  const db = structuredClone(seed);
  let now = Date.UTC(2026, 6, 7), id = 0;
  function advance(ms) {
    const until = now + ms;
    for (;;) {
      const first = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!first || first[1].at > until) break;
      timers.delete(first[0]);
      now = first[1].at;
      first[1].fn();
    }
    now = until;
  }
  class WS {
    constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; sockets.push(this); }
    open() { this.readyState = 1; this.onopen(); }
    close(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
    send() {}
    result(transcript, extra = {}) {
      this.onmessage({ data: JSON.stringify({ type: 'Results', channel: { alternatives: [{ transcript }] }, ...extra }) });
    }
  }
  WS.CONNECTING = 0; WS.OPEN = 1;
  const element = key => {
    if (!dom.has(key)) dom.set(key, Object.assign(new Element('DIV'), { root: true, id: key }));
    return dom.get(key);
  };
  const makeTimer = (fn, ms) => { timers.set(++id, { fn, at: now + (ms || 0) }); return id; };
  const bridge = {
    loadDbSync: () => structuredClone(db),
    invoke: async () => ({}),
    on: (k, fn) => { handlers[k] = fn; return () => delete handlers[k]; },
    send: (...args) => {
      events.push(structuredClone(args));
      const [k, key, val] = events.at(-1);
      if (k === 'db-set') db[key] = val;
      if (k === 'db-merge') Object.assign(db, key);
    }
  };
  const context = vm.createContext({
    console: silent(), crypto: require('node:crypto').webcrypto, copilot: bridge, WebSocket: WS,
    Date: class extends Date { static now() { return now; } constructor(...a) { super(...(a.length ? a : [now])); } },
    performance: { now: () => now }, navigator: { onLine: true },
    Response, ReadableStream, TextEncoder, TextDecoder, URL, AbortSignal, AbortController, Uint8Array,
    setTimeout: makeTimer, clearTimeout: k => timers.delete(k), setInterval: noop, clearInterval: noop,
    requestAnimationFrame: f => makeTimer(f, 16), cancelAnimationFrame: k => timers.delete(k),
    document: {
      getElementById: element, documentElement: element('html'), body: element('body'),
      createTextNode: s => Object.assign(new Element('#text'), { text: s }),
      createDocumentFragment: () => new Element('#fragment'), createElement: tag => new Element(tag),
      addEventListener: noop, querySelectorAll: () => [], querySelector: () => null
    }, addEventListener: noop
  });
  context.window = context.self = context;
  const run = js => vm.runInContext(js, context);
  for (const [, file] of source('index.html').matchAll(/<script src="(renderer\/[^"]+)"/g)) {
    new vm.Script(source(file), { filename: file }).runInContext(context);
    if (file === 'renderer/yedek.js') break;
  }
  return { run, events, db, sockets, advance, handlers, bridge, element, context };
}

function main(files = {}, ek = {}) { // ek: electron taklidinin değişecek parçaları (örn. BrowserWindow, globalShortcut)
  const calls = [], ipc = {}, olay = {}, docs = new Map(Object.entries(files));
  const write = (file, text) => { docs.set(path.basename(file), text); calls.push([file, text]); };
  const disk = {
    existsSync: () => true, mkdirSync: noop, writeFileSync: write,
    readFileSync(file) {
      if (docs.has(path.basename(file))) return docs.get(path.basename(file));
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
    renameSync(from, to) { docs.set(path.basename(to), docs.get(path.basename(from))); docs.delete(path.basename(from)); },
    promises: { writeFile: async (...a) => write(...a), mkdir: async () => {}, rename: async (...a) => disk.renameSync(...a) }
  };
  class Win extends EventEmitter {
    constructor() {
      super();
      this.webContents = Object.assign(new EventEmitter(), { mainFrame: {}, isDestroyed: () => false, send: noop, setWindowOpenHandler: noop, setBackgroundThrottling: noop });
      this.setAlwaysOnTop = this.setContentProtection = this.setVisibleOnAllWorkspaces = this.loadFile = noop;
    }
    isDestroyed() { return false; }
    isMinimized() { return false; }
    getBounds() { return { x: 0, y: 0, width: 800, height: 600 }; }
  }
  // Kısa IPC çağrılarında Electron'un normalde sağladığı ana pencere ve çerçeveyi üret.
  const kaydet = (k, f) => {
    ipc[k] = (e, ...args) => {
      if (!('sender' in e)) {
        if (!run('win')) run('win = new BrowserWindow()');
        e.sender = run('win.webContents');
      }
      if (e.sender && !('senderFrame' in e)) {
        e.sender.mainFrame ??= {};
        e.senderFrame = e.sender.mainFrame;
      }
      return f(e, ...args);
    };
  };
  const electron = {
    session: { defaultSession: {} },
    app: { getPath: () => root, setPath: noop, commandLine: { appendSwitch: noop }, on: (k, f) => { olay[k] = f; }, requestSingleInstanceLock: () => true, whenReady: () => new Promise(noop) },
    ipcMain: { on: kaydet, handle: kaydet },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }) },
    BrowserWindow: Win, powerSaveBlocker: {}, safeStorage: { isEncryptionAvailable: () => false }, net: {}, desktopCapturer: { getSources: async () => [] }, ...ek
  };
  const req = createRequire(path.join(root, 'index.js'));
  const ctx = vm.createContext({
    console: silent(), process: { on: noop, versions: {} }, __dirname: root, Buffer, AbortController, URL, Uint8Array,
    require: id => id === 'electron' ? electron : id === 'fs' ? disk : req(id),
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop
  });
  const run = js => vm.runInContext(js, ctx);
  new vm.Script(source('index.js'), { filename: 'index.js' }).runInContext(ctx);
  return { run, calls, ipc, olay, docs, electron, disk };
}
module.exports = { renderer, main };
