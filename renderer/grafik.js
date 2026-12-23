/* ============================================================
 * Copilot PRO — Etkileşimli SVG grafik (sütun, çizgi, pasta) — sıfır bağımlılık
 * Yalnızca createElementNS / textContent. Üzerine gelince ya da klavyeyle değer; göstergeye basınca seri gizlenir.
 * Palet koyu zeminde (#0f172a) renk körlüğü ve kontrast için doğrulandı; sıra sabittir, döndürülmez.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GRAFIK = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const RENK = ['#3987e5', '#008300', '#d55181', '#c98500', '#199e70', '#d95926'];
  const YAZI = '#cbd5e1'; const SOLUK = '#94a3b8'; const IZGARA = '#263349'; const ZEMIN = '#0f172a';
  const TURLER = ['sutun', 'cizgi', 'pasta'];

  const kisa = (n) => { const a = Math.abs(n); const f = (x, e) => x.toLocaleString('tr-TR', { maximumFractionDigits: x < 10 && x % 1 ? 1 : 0 }) + e; const s = n < 0 ? '−' : ''; return s + (a >= 1e9 ? f(a / 1e9, ' mr') : a >= 1e6 ? f(a / 1e6, ' mn') : a >= 1e4 ? f(a / 1e3, ' b') : a.toLocaleString('tr-TR', { maximumFractionDigits: a < 10 ? 2 : 0 })); };
  const tam = (n) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

  // Model çıktısı da buradan geçer: bozuk/aşırı veri null döner
  function dogrula(g) {
    if (!g || typeof g !== 'object' || !TURLER.includes(g.tur) || !Array.isArray(g.etiketler) || !Array.isArray(g.seriler)) return null;
    const etiketler = g.etiketler.slice(0, 600).map((x) => String(x).slice(0, 40));
    const seriler = g.seriler.filter((s) => s && Array.isArray(s.degerler)).slice(0, g.tur === 'pasta' ? 1 : RENK.length).map((s, i) => ({ ad: String(s.ad || `Seri ${i + 1}`).slice(0, 40), degerler: etiketler.map((_, k) => { const v = Number(s.degerler[k]); return s.degerler[k] !== null && Number.isFinite(v) ? v : null; }) }));
    if (!etiketler.length || !seriler.length || !seriler.some((s) => s.degerler.some((v) => v !== null))) return null;
    if (g.tur === 'pasta') {
      if (seriler[0].degerler.some((v) => v < 0)) return { tur: 'sutun', baslik: String(g.baslik || '').slice(0, 120), etiketler, seriler };
      let p = etiketler.map((e, i) => [e, seriler[0].degerler[i] || 0]).filter((x) => x[1] > 0);
      if (!p.length) return null;
      if (p.length > 6) { p.sort((a, b) => b[1] - a[1]); p = [...p.slice(0, 5), ['Diğer', p.slice(5).reduce((t, x) => t + x[1], 0)]]; }
      return { tur: 'pasta', baslik: String(g.baslik || '').slice(0, 120), etiketler: p.map((x) => x[0]), seriler: [{ ad: seriler[0].ad, degerler: p.map((x) => x[1]) }] };
    }
    return { tur: g.tur, baslik: String(g.baslik || '').slice(0, 120), etiketler, seriler };
  }

  function eksen(min, max) {
    if (min === max) max = min + 1;
    const ham = (max - min) / 4; const us = Math.pow(10, Math.floor(Math.log10(ham)));
    const ad = [1, 2, 2.5, 5, 10].map((x) => x * us).find((x) => x >= ham);
    const a = Math.floor(min / ad) * ad; const n = Math.ceil(max / ad - a / ad - 1e-9);
    return Array.from({ length: n + 1 }, (_, i) => Number((a + i * ad).toPrecision(12)));
  }

  function ciz(ham, doc) {
    const g = dogrula(ham);
    if (!g) return null;
    const d = doc || document;
    const el = (t, a = {}, m) => { const e = d.createElementNS(NS, t); Object.keys(a).forEach((k) => e.setAttribute(k, String(a[k]))); if (m !== undefined) e.textContent = m; return e; };
    const kutu = d.createElement('div'); kutu.className = 'grafik';
    const W = 440; const H = g.tur === 'pasta' ? 210 : 230;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': `${g.baslik || 'Grafik'}: ${g.seriler.map((s) => s.ad).join(', ')}` });
    const ipucu = d.createElement('div'); ipucu.className = 'grafik-ipucu'; ipucu.setAttribute('aria-live', 'polite'); ipucu.textContent = 'Değer için grafiğin üzerine gel veya dokun.';
    if (g.baslik) { const b = d.createElement('div'); b.className = 'grafik-baslik'; b.textContent = g.baslik; kutu.appendChild(b); }
    const gizli = new Set();
    const goster = (t) => { ipucu.textContent = t; };
    const bagla = (e, t) => { e.setAttribute('tabindex', '0'); e.setAttribute('aria-label', t); ['pointerenter', 'pointerdown', 'focus'].forEach((x) => e.addEventListener(x, () => goster(t))); };

    function pasta() {
      const v = g.seriler[0].degerler; const T = v.reduce((a, b) => a + b, 0); const cx = 105; const cy = 105; const R = 90; let a = -Math.PI / 2;
      v.forEach((x, i) => {
        const w = x / T * Math.PI * 2; const b = a + w; const nokta = (z, r) => `${(cx + r * Math.cos(z)).toFixed(2)} ${(cy + r * Math.sin(z)).toFixed(2)}`;
        const yol = w > Math.PI * 2 - 1e-6 ? `M ${cx} ${cy - R} A ${R} ${R} 0 1 1 ${cx - 0.01} ${cy - R} Z` : `M ${cx} ${cy} L ${nokta(a, R)} A ${R} ${R} 0 ${w > Math.PI ? 1 : 0} 1 ${nokta(b, R)} Z`;
        const p = el('path', { d: yol, fill: RENK[i], stroke: ZEMIN, 'stroke-width': 2, class: 'gr-dilim' });
        const yz = (x / T * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
        bagla(p, `${g.etiketler[i]}: ${tam(x)} (%${yz})`); svg.appendChild(p); a = b;
        const y = 28 + i * 28;
        svg.appendChild(el('rect', { x: 222, y: y - 9, width: 11, height: 11, rx: 2, fill: RENK[i] }));
        svg.appendChild(el('text', { x: 240, y, fill: YAZI, 'font-size': 12 }, `${g.etiketler[i].slice(0, 16)} · ${kisa(x)} · %${yz}`));
      });
    }

    function xy() {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      const S = g.seriler.map((s, i) => ({ ...s, i })).filter((s) => !gizli.has(s.i)); const n = g.etiketler.length;
      const hepsi = S.flatMap((s) => s.degerler).filter((v) => v !== null); const sutun = g.tur === 'sutun';
      let mn = Math.min(...hepsi, sutun ? 0 : Infinity); const mx = Math.max(...hepsi, sutun ? 0 : -Infinity);
      if (!sutun && mn > 0 && mn < mx * 0.6) mn = 0;
      const t = eksen(mn, mx); const L = 58; const Rr = 8; const U = 10; const A = 28; const w = W - L - Rr; const h = H - U - A;
      const Y = (v) => U + h - (v - t[0]) / (t[t.length - 1] - t[0]) * h; const adim = w / n; const X = (i) => L + adim * (i + 0.5);
      t.forEach((v) => { svg.appendChild(el('line', { x1: L, x2: W - Rr, y1: Y(v), y2: Y(v), stroke: v === 0 ? '#64748b' : IZGARA, 'stroke-width': 1 })); svg.appendChild(el('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end', fill: SOLUK, 'font-size': 10.5 }, kisa(v))); });
      const enUzun = Math.max(...g.etiketler.map((e) => Math.min(e.length, 10))); const her = Math.max(1, Math.ceil(n * (enUzun * 6 + 8) / w));
      g.etiketler.forEach((e, i) => { if (i % her === 0) svg.appendChild(el('text', { x: X(i), y: H - 9, 'text-anchor': 'middle', fill: SOLUK, 'font-size': 10.5 }, e.length > 10 ? `${e.slice(0, 9)}…` : e)); });
      if (sutun) {
        const grup = Math.min(adim * 0.74, 24 * S.length + 2 * (S.length - 1)); const bw = Math.max(1, (grup - 2 * (S.length - 1)) / S.length);
        S.forEach((s, k) => s.degerler.forEach((v, i) => {
          if (v === null) return;
          const x = X(i) - grup / 2 + k * (bw + 2); const y0 = Y(0); const y1 = Y(v); const boy = Math.abs(y0 - y1); const r = Math.min(4, bw / 2, boy); const yon = v >= 0 ? 1 : -1;
          svg.appendChild(el('path', { class: 'gr-sutun', fill: RENK[s.i], d: `M ${x} ${y0} V ${y1 + yon * r} Q ${x} ${y1} ${x + r} ${y1} H ${x + bw - r} Q ${x + bw} ${y1} ${x + bw} ${y1 + yon * r} V ${y0} Z` }));
        }));
      } else {
        S.forEach((s) => {
          let yol = ''; let kopuk = true;
          s.degerler.forEach((v, i) => { if (v === null) { kopuk = true; return; } yol += `${kopuk ? 'M' : 'L'} ${X(i).toFixed(2)} ${Y(v).toFixed(2)} `; kopuk = false; });
          svg.appendChild(el('path', { class: 'gr-cizgi', d: yol.trim(), fill: 'none', stroke: RENK[s.i], 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
          if (n <= 16) s.degerler.forEach((v, i) => { if (v !== null) svg.appendChild(el('circle', { cx: X(i), cy: Y(v), r: 4, fill: RENK[s.i], stroke: ZEMIN, 'stroke-width': 2 })); });
        });
      }
      const im = el('line', { x1: 0, x2: 0, y1: U, y2: U + h, stroke: SOLUK, 'stroke-width': 1, visibility: 'hidden' }); svg.appendChild(im);
      g.etiketler.forEach((e, i) => { // hedef alanı işaretten geniş: tüm dilim
        const a = el('rect', { class: 'gr-hedef', x: L + adim * i, y: U, width: adim, height: h, fill: 'transparent' });
        bagla(a, `${e} — ${S.map((s) => `${s.ad}: ${s.degerler[i] === null ? '-' : tam(s.degerler[i])}`).join(' · ')}`);
        ['pointerenter', 'focus'].forEach((o) => a.addEventListener(o, () => { im.setAttribute('x1', X(i)); im.setAttribute('x2', X(i)); im.setAttribute('visibility', 'visible'); }));
        svg.appendChild(a);
      });
    }

    if (g.tur === 'pasta') pasta(); else xy();
    if (g.tur !== 'pasta' && g.seriler.length > 1) {
      const l = d.createElement('div'); l.className = 'grafik-gosterge';
      g.seriler.forEach((s, i) => {
        const b = d.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'true'); b.title = 'Göster / gizle';
        const n = d.createElement('i'); n.style.background = RENK[i]; b.appendChild(n); b.appendChild(d.createTextNode(s.ad));
        b.addEventListener('click', () => { if (gizli.has(i)) gizli.delete(i); else if (gizli.size < g.seriler.length - 1) gizli.add(i); b.setAttribute('aria-pressed', gizli.has(i) ? 'false' : 'true'); xy(); });
        l.appendChild(b);
      });
      kutu.appendChild(l);
    }
    kutu.appendChild(svg); kutu.appendChild(ipucu);
    return kutu;
  }

  return { ciz, dogrula, eksen, kisa, RENK };
}));
