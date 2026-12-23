'use strict';
/* Ayarlar → Sesli Masaüstü Kontrolü & Ekran Rehberi (yalnız masaüstü; PWA'da bölüm gizlidir) */
(() => {
  const k = $('rehberKisayol'); const p = $('rehberProfil'); const b = $('rehberAcBtn');
  if (!k || !p || !b || bridge.mobil) return;
  k.value = String(store.get('rehberKisayollar', '') || ''); p.value = String(store.get('rehberProfil', '') || '');
  k.addEventListener('change', () => store.set('rehberKisayollar', k.value.slice(0, 8000)));
  p.addEventListener('change', () => store.set('rehberProfil', p.value));
  b.addEventListener('click', () => { store.set('rehberKisayollar', k.value.slice(0, 8000)); bridge.send('rehber-ac'); });
})();
