'use strict';
/* ============================================================
 * Copilot PRO — Web sayfası → temiz metin (ana süreç yardımcıları)
 * Saf fonksiyonlar; Node'da test edilebilir. Ağ erişimi YOK.
 * ============================================================ */

const { isIP, BlockList } = require('net');

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', laquo: '«', raquo: '»',
  ccedil: 'ç', Ccedil: 'Ç', ouml: 'ö', Ouml: 'Ö', uuml: 'ü', Uuml: 'Ü', scedil: 'ş', Scedil: 'Ş', gbreve: 'ğ', Gbreve: 'Ğ',
  inodot: 'ı', Idot: 'İ', acirc: 'â', icirc: 'î', ucirc: 'û', eacute: 'é', agrave: 'à'
};

function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      try { return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : ''; } catch { return ''; }
    }
    return NAMED_ENTITIES[code] !== undefined ? NAMED_ENTITIES[code] : (NAMED_ENTITIES[code.toLowerCase()] || m);
  });
}

/*
 * Doğrusal HTML tarayıcıları: "<ad…>…</ad>" gibi tek desenler, kapanışı olmayan her açılışta sayfanın sonuna kadar
 * yeniden tarıyordu (2,5 MB'lık bozuk bir sayfa uygulamayı kilitliyordu). Burada her karakter en çok birkaç kez okunur.
 */
// Açılış etiketleri: { from: etiket adının sonu, end: ">" }. Bir ">" için yalnız ilk açılış denenir; sonrakiler onun parçasıdır.
function* openTags(s, re) {
  while (re.exec(s)) {
    const from = re.lastIndex;
    const end = s.indexOf('>', from);
    if (end < 0) return;
    re.lastIndex = end + 1; // tüketen taraf, işlediği bölümün sonuna ilerletebilir
    yield { from, end };
  }
}
function findClose(s, name, from) {
  const re = new RegExp(`</${name}>`, 'gi');
  re.lastIndex = from;
  const m = re.exec(s);
  return m ? m.index : -1;
}
// <ad …>…</ad> bölümleri boşluğa iner; kapanışı olmayan açılış olduğu gibi kalır
function dropBlocks(s, names) {
  const lastClose = {};
  for (const m of s.matchAll(new RegExp(`</(${names})>`, 'gi'))) lastClose[m[1].toLowerCase()] = m.index;
  const open = new RegExp(`<(${names})\\b`, 'gi');
  let out = '';
  let from = 0;
  let m;
  while ((m = open.exec(s))) {
    const name = m[1].toLowerCase();
    if (!(lastClose[name] >= open.lastIndex)) continue;
    out += s.slice(from, m.index) + ' ';
    from = findClose(s, name, open.lastIndex) + name.length + 3;
    open.lastIndex = from;
  }
  return out + s.slice(from);
}

function getMeta(html, name) {
  const s = String(html);
  const wanted = new RegExp(`[^>](?:name|property)=["']${name}["']`, 'i');
  for (const t of openTags(s, /<meta/gi)) {
    const tag = s.slice(t.from, t.end);
    if (!wanted.test(tag)) continue;
    const c = tag.match(/content=["']([^"']*)["']/i);
    return c ? decodeEntities(c[1]).trim() : '';
  }
  return '';
}

// Etiketleri tek geçişte ayıklar: satır sonu veren etiket → \n, <li> → madde imi, diğerleri → boşluk.
// Kapanmayan "<" için geri dönüp yeniden taramaz: süre, sayfanın uzunluğuyla doğru orantılıdır.
const BREAK_TAG = /<(?:br|\/(?:p|div|li|h[1-6]|tr|section|article|ul|ol))\b/iy;
const LI_TAG = /<li\b/iy;
const startsAt = (re, s, i) => { re.lastIndex = i; return re.test(s); };
function stripTags(html) {
  const s = String(html || '');
  const last = s.lastIndexOf('>'); // bundan sonraki hiçbir etiket kapanmaz
  const out = [];
  let from = 0;   // henüz yazılmamış metnin başı
  let tag = -1;   // açık etiketin out içindeki sırası (-1: açık etiket yok)
  let tagAt = 0;
  let li = -1;
  for (let i = 0; i <= last; i++) {
    const c = s.charCodeAt(i);
    if (c === 60 /* < */) {
      if (startsAt(BREAK_TAG, s, i)) {
        out.push(s.slice(from, i), '\n');
        i = s.indexOf('>', i);
        from = i + 1;
      } else if (li < 0 && startsAt(LI_TAG, s, i)) {
        out.push(s.slice(from, i));
        from = i;
        li = out.length;
      } else if (li < 0 && tag < 0) {
        out.push(s.slice(from, i));
        from = i;
        tag = out.length;
        tagAt = i;
      }
    } else if (c === 62 /* > */) {
      if (li >= 0) {
        out.length = li;
        out.push('\n• ');
        from = i + 1;
        li = -1;
      } else if (tag >= 0) {
        if (i > tagAt + 1) { // "<>" etiket değildir, metinde kalır
          out.length = tag;
          out.push(' ');
          from = i + 1;
        }
        tag = -1;
      }
    }
  }
  return decodeEntities(out.join('') + s.slice(from));
}

function tidy(text, maxChars = 15000) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .filter((l) => l.length > 2);
  const out = [];
  for (const l of lines) if (out[out.length - 1] !== l) out.push(l);
  return out.join('\n').slice(0, maxChars);
}

// Şirket tanıtımı taşıyabilen schema.org türleri (Wix/Shopify restoran-mağaza siteleri LocalBusiness alt türlerini kullanır)
const ORG_TYPES_RE = /Organization|Corporation|LocalBusiness|Restaurant|FoodEstablishment|CafeOrCoffeeShop|Bakery|Store|Brand|WebSite|WebPage|AboutPage/i;

// JSON-LD içindeki JobPosting / Organization açıklamaları (iş ilanı siteleri çoğunlukla burada verir)
function extractLdJson(htmlOrJson) {
  const blocks = [];
  const src = String(htmlOrJson || '');
  if (/<script/i.test(src)) {
    const re = /<script/gi;
    for (const t of openTags(src, re)) {
      if (!/[^>]type=["']application\/ld\+json["']/i.test(src.slice(t.from, t.end))) continue;
      const close = findClose(src, 'script', t.end + 1);
      if (close < 0) break;
      blocks.push(src.slice(t.end + 1, close));
      re.lastIndex = close + 9;
    }
  } else if (src.trim()) blocks.push(src);
  const found = { job: [], org: [] };
  const walk = (node, depth = 0) => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) { node.forEach((n) => walk(n, depth + 1)); return; }
    if (typeof node !== 'object') return;
    const type = [].concat(node['@type'] || []).join(' ');
    if (/JobPosting/i.test(type)) {
      const parts = [node.title, node.description, node.qualifications, node.responsibilities, node.skills,
        node.experienceRequirements, node.educationRequirements, node.hiringOrganization && node.hiringOrganization.name]
        .flat().filter((x) => typeof x === 'string');
      found.job.push(parts.map((x) => stripTags(x)).join('\n'));
    } else if (ORG_TYPES_RE.test(type) && typeof node.description === 'string') {
      found.org.push(stripTags(`${node.name || ''}\n${node.description}`));
    }
    if (node['@graph']) walk(node['@graph'], depth + 1);
  };
  for (const b of blocks) {
    try { walk(JSON.parse(b.trim())); } catch { /* bozuk JSON-LD yok sayılır */ }
  }
  return { job: tidy(found.job.join('\n\n'), 12000), org: tidy(found.org.join('\n\n'), 4000) };
}

function htmlToText(html, maxChars = 15000) {
  const src = String(html || '');
  const [t] = openTags(src, /<title/gi);
  const title = decodeEntities(t ? src.slice(t.end + 1, Math.max(0, findClose(src, 'title', t.end + 1))).trim() : '');
  // meta description + og:description + twitter:description (aynı olanlar bir kez)
  const desc = [...new Set([getMeta(src, 'description'), getMeta(src, 'og:description'), getMeta(src, 'twitter:description')].filter(Boolean))].join('\n');
  const comments = src.lastIndexOf('-->') + 3; // sonrasındaki "<!--" kapanmaz; oraya desen hiç uygulanmaz
  const visible = src.slice(0, comments).replace(/<!--[\s\S]*?-->/g, ' ') + src.slice(comments);
  const body = dropBlocks(dropBlocks(visible, 'head'), 'script|style|noscript|svg|template|iframe|canvas|nav|header|footer|aside|form|button|select');
  const text = tidy(stripTags(body), maxChars);
  return { title, description: desc, text };
}

const ABOUT_RE = /(hakk[ıi]m[ıi]zda|hakkimizda|biz-kimiz|kimiz|kurumsal|about-us|about|who-we-are|our-company|corporate|company-profile|sirket-profili|şirket-profili)/i;

// Ana sayfadaki "Hakkımızda / About" bağlantısını bulur (aynı alan adı)
function findAboutLink(html, baseUrl) {
  let base;
  try { base = new URL(baseUrl); } catch { return ''; }
  const src = String(html || '');
  const re = /<a\b/gi;
  let best = '';
  let bestScore = 0;
  for (const t of openTags(src, re)) {
    const link = src.slice(t.from, t.end).match(/^[\s\S]*href=["']([^"'#]+)["']/i);
    if (!link) continue;
    const close = findClose(src, 'a', t.end + 1);
    if (close < 0) break;
    re.lastIndex = close + 4;
    const href = link[1].trim();
    const label = stripTags(src.slice(t.end + 1, close)).replace(/\s+/g, ' ').trim().toLowerCase();
    if (/^(mailto|tel|javascript):/i.test(href)) continue;
    let u;
    try { u = new URL(href, base); } catch { continue; }
    if (u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue;
    let score = 0;
    if (ABOUT_RE.test(u.pathname)) score += 2;
    if (/hakk[ıi]m[ıi]zda|about|biz kimiz|kurumsal|who we are/i.test(label)) score += 3;
    if (/hakk[ıi]m[ıi]zda|about-us|about$/i.test(u.pathname.replace(/\/$/, ''))) score += 1;
    if (score > bestScore) { bestScore = score; best = u.toString(); }
  }
  return best;
}

/*
 * Bot / giriş duvarı tespiti — yanlış alarm vermeyecek biçimde katmanlı:
 * - HTML'de yalnız GERÇEK meydan okuma işaretleri (Cloudflare/Incapsula/PerimeterX/DataDome sayfası). Sitenin iletişim
 *   formundaki reCAPTCHA betiği ya da Wix/Shopify yapılandırmasındaki "captcha"/"Log In" kelimeleri duvar SAYILMAZ.
 * - Görünür metinde doğrulama cümleleri ancak sayfa kısaysa (< 1500) duvar sayılır.
 * - LinkedIn authwall işaretleri (< 2500) duvardır.
 * - "Giriş yapın / Oturum açın / Sign in" gibi menü kelimeleri ancak sayfa neredeyse yalnız bir giriş formuysa (< 400).
 */
const CHALLENGE_HTML_RE = /(cf-chl-|__cf_chl_|cf-browser-verification|\/cdn-cgi\/challenge-platform|_Incapsula_Resource|px-captcha|captcha-delivery\.com|<title>\s*(?:just a moment|attention required|access denied|checking your browser|bir dakika)|id=["']challenge-(?:form|running|stage)["'])/i;
const CHALLENGE_TEXT_RE = /(just a moment\.\.\.|checking your browser|verify you are human|please complete the security check|enable javascript and cookies to continue|robot olmadığınızı|güvenlik doğrulaması|attention required|access denied)/i;
const AUTHWALL_RE = /(authwall|join linkedin|sign in to view|sign in to see)/i;
const LOGIN_TEXT_RE = /(log in to continue|login to continue|giriş yapmalısınız|üye girişi yap|giriş yapın|oturum açın|sign in|log in)/i;
const WALL_URL_RE = /(\/login|\/signin|\/sign-in|\/giris|uye-girisi|authwall|checkpoint|\/auth\/)/i;

function detectWall(status, html, text, finalUrl) {
  if ([401, 403, 407, 429, 451, 999].includes(Number(status))) return true;
  if (WALL_URL_RE.test(String(finalUrl || ''))) return true;
  const t = String(text || '');
  const h = String(html || '').slice(0, 80000);
  if (t.length < 2500 && CHALLENGE_HTML_RE.test(h)) return true;
  if (t.length < 1500 && CHALLENGE_TEXT_RE.test(t)) return true;
  if (t.length < 2500 && AUTHWALL_RE.test(h + '\n' + t)) return true;
  return t.length < 400 && LOGIN_TEXT_RE.test(t);
}

// İlk aşama sonucu yetersizse gizli pencere (ikinci aşama) gerekir: 403/503/meydan okuma, boş/kısa metin (SPA/Wix/React)
const RENDER_MIN_TEXT = 600;
function needsRender({ status = 0, text = '', walled = false, ldJob = '', hasPage = true } = {}) {
  if (ldJob) return false;
  if (!hasPage || walled) return true;
  if (Number(status) >= 400 && Number(status) !== 404 && Number(status) !== 410) return true;
  return String(text || '').length < RENDER_MIN_TEXT;
}

// Gizli pencere sonucu ilk aşamanın yerine geçsin mi? (duvarsız ve anlamlı metin; ilk aşama duvarlıysa daha kısa olsa da)
function preferRendered(first, rendered) {
  const r = String((rendered && rendered.text) || '');
  if (!r || (rendered && rendered.walled) || r.length < 200) return false;
  if (first && first.walled) return true;
  return r.length > String((first && first.text) || '').length;
}

// Gizli pencerenin alt kaynak istekleri: data/blob/about serbest; diğerleri yalnız herkese açık http/https (SSRF)
function isAllowedSubresource(raw) {
  const s = String(raw || '');
  if (/^(data|blob|about):/i.test(s)) return true;
  return isSafePublicUrl(s);
}

// Herkese açık olmayan IP aralıkları (IANA özel amaçlı adresler): yerel, özel, CGNAT, bağlantı-yerel, belge/deneme, çoklu yayın, ayrılmış
const CLOSED_V4 = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) CLOSED_V4.addSubnet(net, bits, 'ipv4');
// IPv6'da yalnız küresel adresler (2000::/3) açıktır; Teredo, belge ve 6to4 aralıkları hariç
const OPEN_V6 = new BlockList();
OPEN_V6.addSubnet('2000::', 3, 'ipv6');
const CLOSED_V6 = new BlockList();
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) CLOSED_V6.addSubnet(net, bits, 'ipv6');

function isPublicAddress(ip) {
  const kind = isIP(String(ip || ''));
  if (kind === 4) return !CLOSED_V4.check(ip, 'ipv4');
  if (kind !== 6) return false;
  let h;
  try { h = new URL(`http://[${ip}]/`).hostname.slice(1, -1); } catch { return false; }
  const m = h.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]+):([0-9a-f]+)$/); // içinde IPv4 taşıyan biçimler (eşlemeli, NAT64): asıl adrese bakılır
  if (m) {
    const [a, b] = [parseInt(m[1], 16), parseInt(m[2], 16)];
    return isPublicAddress([a >> 8, a & 255, b >> 8, b & 255].join('.'));
  }
  return OPEN_V6.check(h, 'ipv6') && !CLOSED_V6.check(h, 'ipv6');
}

// Yerel ağ / loopback / bulut metadata adreslerine erişimi engelle (SSRF koruması): adın yazılışına bakar
function isPrivateHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (isIP(h)) return h.startsWith('::ffff:') || !isPublicAddress(h);
  return /^(0x[0-9a-f]+|[\d.]+)$/i.test(h) || h.includes(':'); // tek tamsayı, onaltılık ya da bozuk IP gösterimi
}

function isSafePublicUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    return !isPrivateHost(u.hostname);
  } catch {
    return false;
  }
}

// Yazılışı masum bir ad (ör. dahili.ornek.com) 127.0.0.1 ya da 192.168.x.x'e çözülebilir: çözümlenen IPv4/IPv6 adreslerinin
// HEPSİ herkese açık olmalı. Çözümlenemeyen ad da geçmez. lookup(ad) → [{ address }]
async function resolvesPublic(raw, lookup) {
  if (!isSafePublicUrl(raw)) return false;
  const host = new URL(String(raw).trim()).hostname;
  if (isIP(host.replace(/^\[|\]$/g, ''))) return true; // IP yazılmışsa isSafePublicUrl zaten denetledi
  let list = null;
  try { list = await lookup(host); } catch { return false; }
  return Array.isArray(list) && list.length > 0 && list.every((x) => isPublicAddress(x && x.address));
}

function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  // http/https dışı şemalar (file:, ftp:, javascript:, data:, view-source: …) reddedilir; "site.com:8080" şema sayılmaz
  if (!/^https?:/i.test(s) && /^[a-z][a-z0-9+.-]*:(?![0-9])/i.test(s)) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  try {
    const u = new URL(s);
    if (!isSafePublicUrl(u.toString())) return '';
    return u.toString();
  } catch {
    return '';
  }
}

function charsetFrom(contentType, headBytesText) {
  const m = String(contentType || '').match(/charset=([\w-]+)/i) || String(headBytesText || '').match(/<meta[^>]+charset=["']?([\w-]+)/i);
  return m ? m[1].toLowerCase() : 'utf-8';
}

module.exports = { decodeEntities, htmlToText, extractLdJson, findAboutLink, detectWall, needsRender, preferRendered, isAllowedSubresource, normalizeUrl, isSafePublicUrl, isPrivateHost, isPublicAddress, resolvesPublic, charsetFrom, tidy, RENDER_MIN_TEXT };
