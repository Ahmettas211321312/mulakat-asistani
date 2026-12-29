'use strict';
/* ============================================================
 * Prova ölçümleri ve zayıf nokta haritası: arayüz (ozellikler.js'ten sonra yüklenir). Hesap prova_olcum.js'tedir; burada ağ ve model çağrısı yoktur.
 *  1) "Puanla"dan sonra sonuç kutusuna ölçüm etiketleri ve öneriler eklenir; prova kaydına yalnız sayılar yazılır (cevap metni saklanmaz).
 *     Süre: soru göründüğü andan puanlamaya kadar. Hız: ilk ve son tuş / dikte arasındaki sürede kelime sayısı.
 *  2) "Zayıf Noktalar": konu konu durum listesi, son provaların grafiği ve "Zayıftan sor" (soru seçimi zayıf ve vadesi gelen konulara ağırlık verir).
 *  3) Canlı mülakatta "Kısalt" denen ya da elle düzeltilen cevabın YALNIZ konusu ve zamanı kaydedilir (zayifIzler; soru ve cevap metni yazılmaz).
 * Dosya yüklenmezse ozellikler.js ve app.js'teki isteğe bağlı çağrılar sessizce atlanır.
 * ============================================================ */
(() => {
  const P = (typeof window !== 'undefined' && window.PROVA_OLCUM) || null;
  const ans = $('provaAnswer'); const res = $('provaResult'); const qEl = $('provaQ');
  const haritaBtn = $('provaHaritaBtn'); const box = $('haritaBox'); const zayifBtn = $('provaZayifBtn');
  if (!P || !ans || !res) return;
  const IZ_KEY = 'zayifIzler'; const ONCELIK_KEY = 'provaZayifOncelik';
  const el = (etiket, sinif, metin) => { const e = document.createElement(etiket); if (sinif) e.className = sinif; if (metin !== undefined) e.textContent = metin; return e; };
  const havuz = () => { try { return typeof provaPool === 'function' ? provaPool() : []; } catch { return []; } };
  const gecmis = () => { try { return typeof provaHistory === 'function' ? provaHistory() : []; } catch { return []; } };
  const izler = () => P.izTemizle(store.get(IZ_KEY, []));

  /* ---------- 1) Ölçüm ---------- */
  let t0 = 0; let yazIlk = 0; let yazSon = 0;
  const sifirla = () => { t0 = Date.now(); yazIlk = yazSon = 0; };
  if (typeof ans.addEventListener === 'function') ans.addEventListener('input', () => {
    const t = Date.now();
    if (!String(ans.value || '').trim()) { yazIlk = yazSon = 0; return; } // cevap silindi: süre yeniden başlar
    if (!yazIlk) yazIlk = t;
    yazSon = t;
  });
  // Soru değişince süre başlar (Yeni Soru, plan sorusu, vaka, sesli komut: hepsi soru kutusunu yazar)
  if (qEl && typeof MutationObserver === 'function') new MutationObserver(sifirla).observe(qEl, { childList: true, characterData: true, subtree: true });
  const sonraki = $('provaNextBtn');
  if (sonraki && typeof sonraki.addEventListener === 'function') sonraki.addEventListener('click', sifirla);

  // ozellikler.js "Puanla" içinde çağırır: sonuç kutusuna ölçümleri ekler, prova kaydına girecek alanları döndürür
  window.provaOlcumKaydi = (g, metin) => {
    try {
      const simdi = Date.now();
      const o = P.olc({ metin, soru: g && g.q, sureMs: t0 ? simdi - t0 : 0, yazmaMs: yazIlk ? yazSon - yazIlk : 0 });
      const kutu = el('div', 'prova-olcum');
      const satir = el('div', 'olcum-satir');
      P.etiketler(o).forEach(([yazi, tur]) => satir.appendChild(el('span', `olcum-etiket${tur ? ` ${tur}` : ''}`, yazi)));
      kutu.appendChild(satir);
      o.uyarilar.forEach((u) => kutu.appendChild(el('div', 'olcum-oneri', `• ${u}`)));
      res.appendChild(kutu);
      return P.kayit(o, g && g.konu);
    } catch (err) { console.warn('[Prova ölçümü]', err && err.message); return {}; }
  };

  /* ---------- 2) Zayıf nokta haritası ---------- */
  let oncelik = store.get(ONCELIK_KEY, false) === true;
  let onbellek = null; // { imza, satirlar: Map(konu → satır) }
  function haritaSatirlari() {
    const h = gecmis(); const iz = izler();
    const imza = `${h.length}|${h.length ? h[h.length - 1].ts : 0}|${iz.length}|${iz.length ? iz[iz.length - 1].ts : 0}`;
    if (!onbellek || onbellek.imza !== imza) {
      const liste = P.harita({ gecmis: h, havuz: havuz(), izler: iz, simdi: Date.now() });
      onbellek = { imza, liste, satirlar: new Map(liste.map((s) => [s.konu, s])) };
    }
    return onbellek;
  }
  // Soru seçimi (ozellikler.js provaPick): "Zayıftan sor" açıkken konunun ağırlığı; kapalıyken eski seçim kuralı geçerlidir
  window.provaAgirlik = (g) => (oncelik && g ? P.agirlik(haritaSatirlari().satirlar.get(g.konu)) : undefined);

  function zayifDugmeYaz() {
    if (!zayifBtn) return;
    zayifBtn.classList.toggle('auto-on', oncelik);
    zayifBtn.setAttribute('aria-pressed', String(oncelik));
    zayifBtn.title = oncelik ? 'Açık: sorular zayıf ve tekrar zamanı gelen konulardan daha sık gelir' : 'Soruları zayıf ve tekrar zamanı gelen konulardan daha sık seç';
  }
  function ciz() {
    if (!box) return;
    const { liste } = haritaSatirlari();
    const bas = $('haritaHead'); const grafik = $('haritaGrafik'); const list = $('haritaList');
    if (bas) bas.textContent = liste.some((s) => s.adet || s.canli) ? P.ozet(liste) : 'Henüz prova yok: birkaç soruyu puanlayınca harita dolar.';
    if (grafik) {
      grafik.textContent = '';
      const veri = P.ilerleme(gecmis());
      const g = veri && window.GRAFIK ? window.GRAFIK.ciz(veri) : null;
      if (g) grafik.appendChild(g);
    }
    if (!list) return;
    list.textContent = '';
    const konuSec = $('provaTopic');
    liste.forEach((s) => {
      const satir = el('div', `harita-satir ${s.durum}`);
      const ust = el('div', 'harita-ust');
      ust.appendChild(el('span', 'harita-konu', s.konu));
      ust.appendChild(el('span', `harita-durum ${s.durum}`, P.DURUM_AD[s.durum]));
      if (s.soru > 0 && sonraki && konuSec) {
        const sor = el('button', 'harita-sor', 'Sor');
        sor.type = 'button';
        sor.title = `${s.konu} konusundan soru getir`;
        sor.onclick = () => { konuSec.value = s.konu; if (konuSec.value !== s.konu) konuSec.value = ''; sonraki.click(); };
        ust.appendChild(sor);
      }
      satir.appendChild(ust);
      const cubuk = el('div', 'harita-cubuk'); const dolu = el('div', 'harita-dolu');
      dolu.style.width = `${Math.max(0, Math.min(100, s.son === null ? 0 : s.son))}%`;
      cubuk.appendChild(dolu); satir.appendChild(cubuk);
      const ayrinti = [];
      if (s.adet) ayrinti.push(`son ${Math.min(3, s.adet)} prova ort. ${s.son}`, `${s.adet} prova`);
      if (s.egilim) ayrinti.push(`eğilim ${s.egilim > 0 ? '+' : '−'}${Math.abs(s.egilim)}`);
      if (s.dolgu !== null) ayrinti.push(`dolgu %${String(s.dolgu).replace('.', ',')}`);
      if (s.canli) ayrinti.push(`canlıda ${s.canli} kez kısalttın / düzelttin`);
      if (s.adet && s.durum !== 'zayif') ayrinti.push(s.zamani ? 'tekrar zamanı geldi' : `tekrar: ${Math.max(1, Math.ceil((s.vade - Date.now()) / 86400000))} gün sonra`);
      if (ayrinti.length) satir.appendChild(el('div', 'harita-ayrinti', ayrinti.join(' · ')));
      list.appendChild(satir);
    });
  }
  if (haritaBtn && box) {
    haritaBtn.onclick = () => {
      const acik = box.style.display === 'flex';
      box.style.display = acik ? 'none' : 'flex';
      haritaBtn.classList.toggle('auto-on', !acik);
      if (!acik) ciz();
    };
    const puanla = $('provaScoreBtn');
    if (puanla && typeof puanla.addEventListener === 'function') puanla.addEventListener('click', () => { if (box.style.display === 'flex') ciz(); });
  }
  if (zayifBtn) zayifBtn.onclick = () => { oncelik = !oncelik; store.set(ONCELIK_KEY, oncelik); zayifDugmeYaz(); };
  zayifDugmeYaz();

  /* ---------- 3) Canlı mülakat izleri ---------- */
  let blokKonu = null; // bilgi bloğu → prova konusu
  function canliKonu(soru) {
    if (P.davranissalMi(soru)) return P.DAVRANISSAL;
    const adiyla = P.konuBul(soru, [...new Set(havuz().map((g) => g && g.konu).filter(Boolean))]);
    if (adiyla) return adiyla;
    const M = (typeof MUH !== 'undefined' && MUH) || null;
    if (!M || typeof M.selectAccountingContext !== 'function') return '';
    const anahtar = (q) => { const b = M.selectAccountingContext(q)[0]; return b ? String(b.spec || b.id || '').split(':')[0] : ''; };
    if (!blokKonu) { blokKonu = new Map(); havuz().forEach((g) => { if (!g || !g.q || !g.konu) return; const k = anahtar(g.q); if (k && !blokKonu.has(k)) blokKonu.set(k, g.konu); }); }
    return blokKonu.get(anahtar(soru)) || '';
  }
  // tur: 'kisalt' | 'duzelt'. Konusu bulunamayan soru kaydedilmez
  window.zayifIz = (tur, soru) => {
    try {
      const konu = canliKonu(String(soru || ''));
      if (!konu) return false;
      store.set(IZ_KEY, P.izTemizle([...izler(), { konu, tur, ts: Date.now() }]));
      return true;
    } catch (err) { console.warn('[Zayıf nokta]', err && err.message); return false; }
  };
  window.zayifHarita = () => haritaSatirlari().liste;
})();
