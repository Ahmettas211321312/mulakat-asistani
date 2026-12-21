'use strict';
/* ============================================================
 * Copilot PRO — Web sayfası → temiz metin (ana süreç yardımcıları)
 * Saf fonksiyonlar; Node'da test edilebilir. Ağ erişimi YOK.
 * ============================================================ */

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

function getMeta(html, name) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'i');
  const tag = (String(html).match(re) || [])[0];
  if (!tag) return '';
  const c = tag.match(/content=["']([^"']*)["']/i);
  return c ? decodeEntities(c[1]).trim() : '';
}

function stripTags(html) {
  return decodeEntities(String(html || '')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/ul|\/ol)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' '));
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
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const src = String(htmlOrJson || '');
  if (/<script/i.test(src)) { while ((m = re.exec(src))) blocks.push(m[1]); } else if (src.trim()) blocks.push(src);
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
  const title = decodeEntities(((src.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim());
  // meta description + og:description + twitter:description (aynı olanlar bir kez)
  const desc = [...new Set([getMeta(src, 'description'), getMeta(src, 'og:description'), getMeta(src, 'twitter:description')].filter(Boolean))].join('\n');
  const body = src
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|nav|header|footer|aside|form|button|select)\b[\s\S]*?<\/\1>/gi, ' ');
  const text = tidy(stripTags(body), maxChars);
  return { title, description: desc, text };
}

const ABOUT_RE = /(hakk[ıi]m[ıi]zda|hakkimizda|biz-kimiz|kimiz|kurumsal|about-us|about|who-we-are|our-company|corporate|company-profile|sirket-profili|şirket-profili)/i;

// Ana sayfadaki "Hakkımızda / About" bağlantısını bulur (aynı alan adı)
function findAboutLink(html, baseUrl) {
  let base;
  try { base = new URL(baseUrl); } catch { return ''; }
  const re = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  let best = '';
  let bestScore = 0;
  while ((m = re.exec(String(html || '')))) {
    const href = m[1].trim();
    const label = stripTags(m[2]).replace(/\s+/g, ' ').trim().toLowerCase();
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

// Yerel ağ / loopback / bulut metadata adreslerine erişimi engelle (SSRF koruması)
function isPrivateHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(0x[0-9a-f]+|\d+)$/i.test(h)) return true; // tek tamsayı / onaltılık IP gösterimi
  // IPv6 loopback, belirsiz, link-local (fe80::/10), unique-local (fc00::/7) ve IPv4-mapped (::ffff:)
  if (h.includes(':')) {
    if (h === '::1' || h === '::' || /^fe[89ab][0-9a-f]:/i.test(h) || /^f[cd][0-9a-f]{2}:/i.test(h)) return true;
    if (h.startsWith('::ffff:')) {
      const tail = h.slice(7);
      if (!tail.includes('.')) return true; // onaltılık ::ffff:7f00:1 biçimi
      return isPrivateHost(tail);
    }
    return false;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([m[1], m[2], m[3], m[4]].some((x) => Number(x) > 255)) return true;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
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

module.exports = { decodeEntities, htmlToText, extractLdJson, findAboutLink, detectWall, needsRender, preferRendered, isAllowedSubresource, normalizeUrl, isSafePublicUrl, isPrivateHost, charsetFrom, tidy, RENDER_MIN_TEXT };
