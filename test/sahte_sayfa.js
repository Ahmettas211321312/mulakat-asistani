'use strict';
// Gerçek index.html'i ve bütün arayüz betiklerini Node'da çalıştıran küçük sayfa benzetimi (sesli komut testleri için).
// Düğmeler, seçim kutuları ve paneller index.html'den okunur; saat elle ilerletilir. Ağ, ses ve gerçek pencere yoktur.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
const betikler = new Map(); const betik = (f) => { if (!betikler.has(f)) betikler.set(f, new vm.Script(src(f), { filename: f })); return betikler.get(f); }; // her sayfada yeniden derlenmesin
const BOS_ETIKET = new Set(['INPUT', 'BR', 'IMG', 'META', 'LINK', 'HR']);
const coz = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&(lt|gt|quot|amp);/g, (_, x) => ({ lt: '<', gt: '>', quot: '"', amp: '&' }[x]));

class Olay { constructor(type, ek = {}) { this.type = type; this.bubbles = !!ek.bubbles; Object.assign(this, ek); this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } stopPropagation() { this.durdu = true; } stopImmediatePropagation() { this.durdu = this.hemen = true; } }

/* ---------- Seçici: etiket, #id, .sınıf, [nitelik], :not(), :first-child, :last-child, boşluk ve > ---------- */
function secici(metin) {
  return metin.split(',').map((x) => (x.trim().replace(/\s*>\s*/g, ' > ').match(/(?:\[[^\]]*\]|\([^)]*\)|[^\s])+/g) || []).map((y) => (y === '>' ? y : tekli(y))));
}
function tekli(s) {
  const l = []; const re = /^(?:(\*|[a-z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([\^$*]?=)"?([^"\]]*)"?)?\]|:not\(([^)]*)\)|:(first-child|last-child|scope|checked))/i;
  while (s) {
    const m = re.exec(s); if (!m) throw new Error(`Seçici desteklenmiyor: ${s}`); s = s.slice(m[0].length); const [, etiket, id, sinif, nit, is, deger, degil, ozel] = m;
    if (etiket) l.push((e) => etiket === '*' || e.tagName === etiket.toUpperCase()); else if (id) l.push((e) => e.id === id); else if (sinif) l.push((e) => e.classList.contains(sinif));
    else if (nit) l.push((e) => { const v = e.getAttribute(nit); return v !== null && (!is || (is === '=' ? v === deger : is === '^=' ? v.startsWith(deger) : is === '$=' ? v.endsWith(deger) : v.includes(deger))); });
    else if (degil !== undefined) { const f = tekli(degil); l.push((e) => !f(e)); } else if (ozel === 'first-child') l.push((e) => e.parentNode && e.parentNode.children[0] === e); else if (ozel === 'last-child') l.push((e) => e.parentNode && e.parentNode.children.at(-1) === e); else if (ozel === 'checked') l.push((e) => e.checked); else l.push(() => true);
  }
  return (e) => l.every((f) => f(e));
}
function uyar(e, zincir) {
  let i = zincir.length - 1; if (!zincir[i](e)) return false;
  const geri = (x, j) => { if (j < 0) return true; if (zincir[j] === '>') { const p = x.parentNode; return !!p && p.classList && zincir[j - 1](p) && geri(p, j - 2); } for (let p = x.parentNode; p && p.classList; p = p.parentNode) if (zincir[j](p) && geri(p, j - 1)) return true; return false; };
  return geri(e, i - 1);
}

class Dugum {
  constructor(sayfa, tag, metin = '') { this.sayfa = sayfa; this.tagName = tag; this.metin = metin; this.childNodes = []; this.parentNode = null; }
  get children() { return this.childNodes.filter((x) => x instanceof Oge); }
  get parentElement() { return this.parentNode instanceof Oge ? this.parentNode : null; }
  get textContent() { return this.tagName === '#text' ? this.metin : this.childNodes.map((x) => x.textContent).join(''); }
  set textContent(v) { if (this.tagName === '#text') { this.metin = String(v); return; } this.childNodes.forEach((x) => { x.parentNode = null; }); this.childNodes = []; if (v !== '' && v !== null && v !== undefined) this.appendChild(new Dugum(this.sayfa, '#text', String(v))); }
  get isConnected() { for (let e = this; e; e = e.parentNode) if (e === this.sayfa.belge) return true; return false; }
  appendChild(n) { return this.insertBefore(n, null); }
  append(...l) { l.forEach((n) => this.appendChild(typeof n === 'string' ? new Dugum(this.sayfa, '#text', n) : n)); }
  prepend(n) { this.insertBefore(n, this.childNodes[0] || null); }
  insertBefore(n, ref) {
    if (n.tagName === '#fragment') { [...n.childNodes].forEach((x) => this.insertBefore(x, ref)); return n; }
    if (n.parentNode) n.parentNode.childNodes.splice(n.parentNode.childNodes.indexOf(n), 1); n.parentNode = this; const i = ref ? this.childNodes.indexOf(ref) : -1; if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n); return n;
  }
  removeChild(n) { n.remove(); return n; }
  remove(i) { if (typeof i === 'number') { this.options[i]?.remove(); return; } if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; }
  replaceChildren(...l) { this.textContent = ''; this.append(...l); }
  contains(n) { for (let e = n; e; e = e.parentNode) if (e === this) return true; return false; }
  querySelectorAll(s) { const z = secici(s); const o = []; const gez = (e) => e.childNodes.forEach((x) => { if (x instanceof Oge) { if (z.some((y) => uyar(x, y))) o.push(x); gez(x); } }); gez(this); return o; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
}
class Oge extends Dugum {
  constructor(sayfa, tag) {
    super(sayfa, tag.toUpperCase()); this.nitelik = {}; this.olay = {}; this.deger = null; this.disabled = false; this.hidden = false; this.kutulu = false; this.scrollTop = 0; this.scrollHeight = this.clientHeight = this.scrollWidth = this.clientWidth = this.offsetHeight = 0; this.kaydirma = [];
    this.style = { setProperty(k, v) { this[k] = v; } };
    this.classList = { contains: (c) => this.className.split(/\s+/).includes(c), add: (...l) => l.forEach((c) => { if (!this.classList.contains(c)) this.className = `${this.className} ${c}`.trim(); }), remove: (...l) => { this.className = this.className.split(/\s+/).filter((x) => x && !l.includes(x)).join(' '); }, toggle: (c, on = !this.classList.contains(c)) => { this.classList[on ? 'add' : 'remove'](c); return on; } };
    this.dataset = new Proxy({}, { get: (_, k) => this.nitelik[`data-${k}`], set: (_, k, v) => { this.nitelik[`data-${k}`] = String(v); return true; } });
  }
  get id() { return this.nitelik.id || ''; } set id(v) { this.nitelik.id = v; }
  get className() { return this.nitelik.class || ''; } set className(v) { this.nitelik.class = String(v); }
  get type() { return this.nitelik.type || (this.tagName === 'BUTTON' ? 'submit' : this.tagName === 'INPUT' ? 'text' : ''); } set type(v) { this.nitelik.type = v; }
  get title() { return this.nitelik.title || ''; } set title(v) { this.nitelik.title = v; }
  get min() { return this.nitelik.min || ''; } set min(v) { this.nitelik.min = String(v); } get max() { return this.nitelik.max || ''; } set max(v) { this.nitelik.max = String(v); }
  get open() { return 'open' in this.nitelik; } set open(v) { if (!!v === this.open) return; if (v) this.nitelik.open = ''; else delete this.nitelik.open; this.sayfa.zaman(() => this.ates('toggle'), 0); }
  get checked() { return this.kutulu; } set checked(v) { this.kutulu = !!v; }
  get options() { return this.querySelectorAll('option'); }
  get selected() { return !!this.secili; } set selected(v) { if (v) this.closest('select')?.options.forEach((o) => { o.secili = false; }); this.secili = !!v; }
  get selectedIndex() { const o = this.options; const i = o.findLastIndex((x) => x.secili); return i >= 0 ? i : this.bosSecim ? -1 : o.length ? 0 : -1; }
  get selectedOptions() { const o = this.options[this.selectedIndex]; return o ? [o] : []; }
  get value() { if (this.tagName === 'SELECT') { const o = this.selectedOptions[0]; return o ? o.value : ''; } if (this.tagName === 'OPTION') return 'value' in this.nitelik ? this.nitelik.value : this.textContent; if (this.deger !== null) return this.deger; return this.tagName === 'TEXTAREA' ? this.textContent : this.nitelik.value || (this.type === 'checkbox' ? 'on' : ''); }
  set value(v) { if (this.tagName === 'SELECT') { let var_ = false; this.options.forEach((o) => { o.secili = !var_ && o.value === String(v); var_ = var_ || o.secili; }); this.bosSecim = !var_; } else if (this.tagName === 'OPTION') this.nitelik.value = String(v); else this.deger = String(v); }
  get innerText() { return this.textContent; } set innerText(v) { this.textContent = v; }
  get firstChild() { return this.childNodes[0] || null; } get lastChild() { return this.childNodes.at(-1) || null; } get firstElementChild() { return this.children[0] || null; } get lastElementChild() { return this.children.at(-1) || null; }
  get nextSibling() { const l = this.parentNode ? this.parentNode.childNodes : []; return l[l.indexOf(this) + 1] || null; } get nextElementSibling() { const l = this.parentNode ? this.parentNode.children : []; return l[l.indexOf(this) + 1] || null; }
  get offsetParent() { return this.parentNode; }
  setAttribute(k, v) { this.nitelik[k] = String(v); } getAttribute(k) { return k in this.nitelik ? this.nitelik[k] : null; } removeAttribute(k) { delete this.nitelik[k]; } hasAttribute(k) { return k in this.nitelik; } toggleAttribute(k, v) { if (v) this.nitelik[k] = ''; else delete this.nitelik[k]; }
  matches(s) { return secici(s).some((z) => uyar(this, z)); } closest(s) { for (let e = this; e instanceof Oge; e = e.parentNode) if (e.matches(s)) return e; return null; }
  insertAdjacentElement(yer, n) { if (yer === 'afterend') this.parentNode?.insertBefore(n, this.nextSibling); else if (yer === 'beforebegin') this.parentNode?.insertBefore(n, this); else if (yer === 'afterbegin') this.prepend(n); else this.appendChild(n); return n; }
  addEventListener(k, f, s) { (this.olay[k] = this.olay[k] || []).push({ f, bir: !!(s && s.once) }); } removeEventListener(k, f) { this.olay[k] = (this.olay[k] || []).filter((x) => x.f !== f); }
  dispatchEvent(o) {
    if (!o.target) o.target = this;
    for (let e = this; e && !o.durdu; e = o.bubbles ? e.parentNode : null) { if (!(e instanceof Oge)) break; o.currentTarget = e; if (typeof e[`on${o.type}`] === 'function') e[`on${o.type}`](o); for (const x of [...(e.olay[o.type] || [])]) { if (o.hemen) break; if (x.bir) e.removeEventListener(o.type, x.f); x.f.call(e, o); } }
    if (o.bubbles && !o.durdu) (this.sayfa.belgeOlay[o.type] || []).forEach((f) => f(o)); return !o.defaultPrevented;
  }
  ates(k, ek = {}) { return this.dispatchEvent(new Olay(k, ek)); }
  click() { if (this.disabled) return; if (this.tagName === 'INPUT' && this.type === 'checkbox') this.kutulu = !this.kutulu; this.dispatchEvent(new Olay('click', { bubbles: true, detail: 0 })); if (this.tagName === 'INPUT' && this.type === 'checkbox') this.dispatchEvent(new Olay('change', { bubbles: true })); if (this.tagName === 'INPUT' && this.type === 'file') this.sayfa.dosyaIstegi.push(this.id); }
  focus() { this.sayfa.document.activeElement = this; } blur() {} select() {} scrollIntoView() { this.kaydirma.push('gorunur'); } scrollBy(o) { this.kaydirma.push(o.top); } scrollTo() {} getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
}

function htmlOku(sayfa, html) {
  const kokOge = new Oge(sayfa, 'body'); let ust = kokOge; const re = /<!--[\s\S]*?-->|<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>|[^<]+/gi; let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('<!--')) continue; if (m[1]) { while (ust !== kokOge && ust.tagName !== m[1].toUpperCase()) ust = ust.parentNode; if (ust !== kokOge) ust = ust.parentNode; continue; }
    if (!m[2]) { if (m[0].trim() || ust.tagName === 'SPAN') ust.appendChild(new Dugum(sayfa, '#text', coz(m[0]))); continue; }
    const e = new Oge(sayfa, m[2]); for (const n of m[3].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) { const v = n[2] === undefined ? '' : coz(n[2]); if (n[1] === 'style') v.split(';').forEach((x) => { const [k, d] = x.split(':'); if (d) e.style[k.trim()] = d.trim(); }); else if (n[1] === 'disabled') e.disabled = true; else if (n[1] === 'hidden') e.hidden = true; else if (n[1] === 'checked') e.kutulu = true; else if (n[1] === 'selected') e.secili = true; else e.nitelik[n[1]] = v; }
    ust.appendChild(e); if (/^(?:script|style|textarea)$/i.test(m[2])) { const s = html.indexOf(`</${m[2]}`, re.lastIndex); if (s >= 0) { e.textContent = coz(html.slice(re.lastIndex, s)); re.lastIndex = html.indexOf('>', s) + 1; } } else if (!BOS_ETIKET.has(e.tagName)) ust = e;
  }
  return kokOge;
}

// seed: açılıştaki ayarlar · mobil: telefon sürümü (window.electronAPI yok) · invoke: köprü yanıtları (kanal → işlev) · an: sahte saatin başlangıcı (ms; varsayılan 27.12.2026 09:00 UTC)
function sayfaAc({ seed = {}, mobil = false, invoke = {}, kopru = {}, an = Date.UTC(2026, 11, 27, 9) } = {}) { // kopru: preload köprüsünün eşzamanlı ek işlevleri
  const sayfa = { belgeOlay: {}, dosyaIstegi: [], zamanlar: new Map() }; const sockets = []; const events = []; const cagri = []; const dinleyen = {}; const db = structuredClone({ dgKey: 'demo', ...seed }); let now = an; let no = 0;
  sayfa.zaman = (f, ms) => { sayfa.zamanlar.set(++no, { f, at: now + (Number(ms) || 0) }); return no; };
  const ilerlet = (ms) => { const son = now + ms; for (;;) { const x = [...sayfa.zamanlar].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]; if (!x || x[1].at > son) break; sayfa.zamanlar.delete(x[0]); now = Math.max(now, x[1].at); x[1].f(); } now = son; };
  const html = src('index.html'); const govde = html.slice(html.indexOf('<body'), html.indexOf('</body>')); const belge = new Oge(sayfa, 'html'); sayfa.belge = belge; belge.appendChild(htmlOku(sayfa, govde.slice(govde.indexOf('>') + 1).replace(/<script src[^>]*><\/script>/g, '')));
  const kimlik = new Map(); const bul = (id) => { let e = kimlik.get(id); if (!e || !e.isConnected) { e = belge.querySelectorAll(`#${id}`)[0] || null; if (e) kimlik.set(id, e); } return e; };
  const document = sayfa.document = { documentElement: belge, body: belge.children[0], activeElement: null, visibilityState: 'visible', getElementById: bul, querySelector: (s) => belge.querySelector(s), querySelectorAll: (s) => belge.querySelectorAll(s), createElement: (t) => new Oge(sayfa, t), createElementNS: (_, t) => new Oge(sayfa, t), createTextNode: (s) => new Dugum(sayfa, '#text', String(s)), createDocumentFragment: () => new Dugum(sayfa, '#fragment'), addEventListener: (k, f) => { (sayfa.belgeOlay[k] = sayfa.belgeOlay[k] || []).push(f); } };
  class WS { constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; sockets.push(this); } open() { this.readyState = 1; this.onopen(); } close(code = 1006) { this.readyState = 3; this.onclose?.({ code }); } send() {} de(metin, ek = {}) { this.onmessage({ data: JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript: metin }] }, ...ek }) }); } }
  WS.CONNECTING = 0; WS.OPEN = 1;
  const bridge = {
    ...(mobil ? { mobil: true, messages: {} } : {}), ...kopru, loadDbSync: () => structuredClone(db), on: (k, f) => { (dinleyen[k] = dinleyen[k] || []).push(f); return () => {}; },
    invoke: async (k, ...a) => { cagri.push([k, ...a]); if (invoke[k]) return invoke[k](...a); return k === 'db-flush' || k === 'db-health' ? {} : k === 'uyandirma-durum' ? { mesaj: '', mesgul: false } : k === 'xlsx-write' || k === 'rapor-pdf' || k === 'export-log' ? 'dosya' : {}; },
    send: (...a) => { const x = structuredClone(a); events.push(x); if (x[0] === 'db-set') db[x[1]] = x[2]; if (x[0] === 'db-merge') Object.assign(db, x[1]); if (x[0] === 'goz-modu') yay('goz-modu-changed', !belge.classList.contains('goz')); if (x[0] === 'toggle-cam-mode') yay('cam-mode-changed', !bul('camBtn').classList.contains('auto-on')); }
  };
  const yay = (k, ...a) => (dinleyen[k] || []).forEach((f) => f(...a)); const sus = () => {};
  const ctx = vm.createContext({
    console: { log: sus, info: sus, warn: sus, debug: sus, error: sus }, crypto: require('node:crypto').webcrypto, copilot: bridge, WebSocket: WS, Event: Olay, structuredClone, Response, ReadableStream, TextEncoder, TextDecoder, btoa, atob, URL, URLSearchParams, AbortSignal, AbortController, Uint8Array,
    Date: class extends Date { static now() { return now; } constructor(...a) { super(...(a.length ? a : [now])); } }, performance: { now: () => now }, navigator: { onLine: true }, location: { reload: sus }, history: { state: null, pushState: sus, back: sus }, matchMedia: () => ({ matches: false, addEventListener: sus }),
    MutationObserver: class { observe() {} disconnect() {} }, setTimeout: sayfa.zaman, clearTimeout: (k) => sayfa.zamanlar.delete(k), setInterval: () => 0, clearInterval: sus, requestAnimationFrame: (f) => sayfa.zaman(f, 16), cancelAnimationFrame: (k) => sayfa.zamanlar.delete(k), document, addEventListener: sus
  });
  ctx.window = ctx.self = ctx; if (!mobil) ctx.electronAPI = { pencere: true };
  for (const [, f] of html.matchAll(/<script src="(renderer\/[^"]+)"/g)) betik(f).runInContext(ctx);
  if (mobil) betik('pwa/mobil.js').runInContext(ctx);
  ilerlet(9000); bul('toastBar').textContent = ''; // açılış bildirimleri (mevzuat süreleri vb.) geçsin
  const run = (js) => vm.runInContext(js, ctx); const tik = () => new Promise((r) => setImmediate(r));
  // Bekleyen iş bitene kadar sahte saati ilerletir
  const bitir = async (soz, ms = 200000) => { let v; let bitti = false; Promise.resolve(soz).then((x) => { v = x; bitti = true; }, (e) => { v = e; bitti = true; }); for (let t = 0; t <= ms && !bitti; t += 25) { await tik(); if (!bitti) ilerlet(25); } if (!bitti) throw new Error('Komut bitmedi.'); if (v instanceof Error) throw v; return v; };
  const el = (id) => bul(id); const toast = () => el('toastBar').textContent; const acik = (id) => el(id).style.display === 'flex';
  return { run, ctx, db, events, cagri, sockets, yay, ilerlet, tik, bitir, el, toast, acik, belge, sayfa, bridge, giden: (k) => events.filter((e) => e[0] === k), dugme: (kutu, ad) => (typeof kutu === 'string' ? el(kutu) : kutu).querySelectorAll('button').find((b) => b.textContent === ad) };
}
module.exports = { sayfaAc, src, kok };
