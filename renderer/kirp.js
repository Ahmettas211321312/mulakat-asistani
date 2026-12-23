'use strict';
/* Bölge kırpma katmanı (kirp.html): sürükle → dikdörtgen (CSS px) → ana süreç tam çözünürlükte PNG keser */
(() => {
  const s = document.getElementById('secim');
  const ip = document.getElementById('ipucu');
  let bas = null; let son = false;
  const kutu = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  const bitir = (r) => { if (!son) { son = true; window.kirp.bitti(r); } };
  window.kirp.gorsel((url) => { document.getElementById('ekran').src = url; });
  window.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; bas = { x: e.clientX, y: e.clientY }; document.body.setPointerCapture(e.pointerId); });
  window.addEventListener('pointermove', (e) => {
    if (!bas) return;
    const r = kutu(bas, { x: e.clientX, y: e.clientY });
    s.style.display = 'block'; s.style.left = `${r.x}px`; s.style.top = `${r.y}px`; s.style.width = `${r.w}px`; s.style.height = `${r.h}px`;
    ip.style.display = r.h > 4 ? 'none' : '';
  });
  window.addEventListener('pointerup', (e) => {
    if (!bas) return;
    const r = kutu(bas, { x: e.clientX, y: e.clientY }); bas = null;
    if (r.w >= 12 && r.h >= 12) return bitir(r);
    s.style.display = 'none'; ip.style.display = ''; ip.textContent = 'Alan çok küçük; yeniden sürükle · Esc: vazgeç';
  });
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); bitir(null); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') bitir(null); });
})();
