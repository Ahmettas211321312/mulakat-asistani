'use strict';
/* Gerçek fişten mülakat vakası (arayüz): fatura, mizan, KDV-2, kapanış ve VUK–TFRS kartlarındaki "Provaya Ekle" düğmesi ile Prova panelindeki vaka kutusu.
 * Vaka cihazda kurulur (vaka.js) ve yalnız bellekte durur; uygulama kapanınca silinir. Model yalnız "Modelle Zenginleştir"e basılınca çağrılır
 * ve yalnız anonim metni görür. Canlı mülakat hattına dokunmaz. */
(() => {
  const V = window.VAKA; const kutu = $('vakaKutu'); if (!V || !kutu) return;
  const el = (t, c, m) => { const e = document.createElement(t); if (c) e.className = c; if (m !== undefined) e.textContent = m; return e; }; const dugme = (m, c, f) => { const b = el('button', c, m); b.type = 'button'; b.addEventListener('click', (e) => isBildir(b, f(e))); return b; };
  const liste = []; const sayac = new Map(); const EN_COK = 60; let simdi = null; let calisan = null;

  function ekle(kaynak) {
    const v = V.kur(kaynak); const n = (sayac.get(v.anahtar) || 0) + 1; sayac.set(v.anahtar, n); const l = ['tr', 'en'].map((d) => V.provaKalemi(v, d, n)); liste.push(...l); if (liste.length > EN_COK) liste.splice(0, liste.length - EN_COK); return { v, l };
  }
  const maskeMetni = (v) => { const m = (v.maske || []).filter((x) => x.ad !== 'Tutar'); return `${m.length ? `Taşınmayan bilgi: ${m.map((x) => (x.n > 1 ? `${x.ad} (${x.n})` : x.ad)).join(', ')}. ` : ''}Tutarlar yuvarlandı.`; };
  window.VAKALAR = { liste: () => [...liste], ekle };
  // Kart düğmesi: ilk basışta vakayı kurar, sonra Prova panelinde açar. kaynak() basıldığı anda okunur
  window.vakaDugme = (kaynak, ad = 'Provaya Ekle') => {
    let e = null; const b = dugme(ad, 'purple', () => {
      if (e && e.l.some((x) => liste.some((y) => y.id === x.id))) { window.provaAc(liste.find((y) => y.id === e.l[0].id) || e.l[0]); return; }
      try { e = ekle(kaynak()); b.textContent = 'Provada Aç'; showToast(`Prova'ya eklendi (Türkçe ve İngilizce soru). ${maskeMetni(e.v)}`, 'ok'); } catch (x) { return showToast(x.message, 'err'); }
    }); b.title = 'Unvan, numara ve tarih taşınmaz, tutarlar yuvarlanır. Vaka cihazda kurulur ve yalnız bu oturumda durur'; return b;
  };

  /* ---------- Prova panelindeki vaka kutusu ---------- */
  const esi = (g) => liste.find((x) => x.vaka.anahtar === g.vaka.anahtar && x.vaka.dil !== g.vaka.dil && x.id.replace(/_(?:tr|en)(?=_\d+$|$)/, '') === g.id.replace(/_(?:tr|en)(?=_\d+$|$)/, ''));
  window.vakaGoster = (g) => {
    simdi = g && g.vaka ? g : null; kutu.textContent = ''; kutu.style.display = simdi ? '' : 'none'; if (!simdi) return;
    kutu.append(el('div', 'hint', `${g.vaka.baslik} · anonim vaka. ${maskeMetni(g.vaka)} Uygulama kapanınca silinir.`)); const r = el('div', 'row st-dugme'); const e = esi(g);
    if (e) r.appendChild(dugme(e.vaka.dil === 'en' ? 'İngilizce Sor' : 'Türkçe Sor', '', () => window.provaAc(e)));
    const z = dugme('Modelle Zenginleştir', '', () => zengin(z)); z.title = 'İsteğe bağlı: yalnız bu anonim metin Gemini\'ye gider. Yeni rakam ya da kural dışı uzunluk gelirse şablon korunur'; r.appendChild(z);
    r.appendChild(dugme('Vakayı Sil', 'warn', () => { [g, esi(g)].filter(Boolean).forEach((x) => { const i = liste.findIndex((y) => y.id === x.id); if (i >= 0) liste.splice(i, 1); }); window.vakaGoster(null); $('provaNextBtn').click(); })); kutu.appendChild(r);
  };

  async function zengin(b) {
    const g = simdi; const U = window.STUDYO_ARAC; if (!g || calisan) return false; if (!U || !store.get('gmKey', '')) { showToast('Zenginleştirme için Ayarlar (⚙) kısmından Gemini API anahtarını gir. Vaka modelsiz de kullanılır.', 'info'); return false; }
    const c = new AbortController(); calisan = c; const t = setTimeout(() => c.abort(), 45000); b.disabled = true; b.textContent = 'Yazılıyor...'; let son = 'Yanıt alınamadı.';
    try {
      for (const m of U.modeller()) {
        const r = await U.gonder(m, V.istekKur(g.vaka, g.vaka.dil), c.signal); if (!r.ok) { son = r.hata || `HTTP ${r.status}`; if (r.status === 401 || r.status === 403) break; continue; }
        const a = r.json && r.json.candidates && r.json.candidates[0]; const metin = ((a && a.content && a.content.parts) || []).filter((x) => typeof x.text === 'string' && !x.thought).map((x) => x.text).join('');
        const v = V.zenginlestir(g.vaka, g.vaka.dil, metin); const s = /_(\d+)$/.exec(g.id); const y = V.provaKalemi(v, g.vaka.dil, s ? Number(s[1]) : 1); const i = liste.findIndex((x) => x.id === g.id); if (i >= 0) liste[i] = y; if (simdi === g) window.provaAc(y); return showToast('Vaka modelle yeniden yazıldı; rakamlar ve kayıt aynı.', 'ok');
      }
      return showToast(`Zenginleştirilemedi: ${son}`, 'err');
    } catch (e) { return showToast(e.name === 'AbortError' ? 'Zaman aşımı; şablon korundu.' : e.message, 'err'); } finally { clearTimeout(t); calisan = null; b.disabled = false; b.textContent = 'Modelle Zenginleştir'; }
  }
})();
