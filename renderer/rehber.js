'use strict';
/* Ekran Rehberi arayüzü: komut çubuğu, onay kapısı, SVG işaretler ve kendi Deepgram soketi (canlı Dinle hattına dokunmaz) */
(() => {
  const $ = (id) => document.getElementById(id); const NS = 'http://www.w3.org/2000/svg';
  const cubuk = $('cubuk'); const giris = $('komut'); const bilgi = $('bilgi'); const mik = $('mik');
  let durum = 'dinliyor'; let onayNo = 0; let dgKey = ''; let toplam = 0; let altDolu = false; // altDolu: Göz Teması şeridi çubuğun yerinde duruyor
  const yaz = (m, hata) => { bilgi.textContent = m || ''; bilgi.className = hata ? 'hata' : ''; };

  /* ---------- İşaretler ---------- */
  const el = (t, a, m) => { const e = document.createElementNS(NS, t); Object.keys(a).forEach((k) => e.setAttribute(k, String(a[k]))); if (m !== undefined) e.textContent = m; return e; };
  function ciz(liste) {
    const s = $('cizim'); while (s.firstChild) s.removeChild(s.firstChild);
    const W = innerWidth; const H = innerHeight; s.setAttribute('viewBox', `0 0 ${W} ${H}`); let alt = false; let ust = false;
    (liste || []).forEach((k) => {
      const r = k.hedef ? '#facc15' : '#38bdf8'; const p = k.yan ? 1 : 4; if (k.x < W / 2 + 350 && k.x + k.w > W / 2 - 350) { if (k.y + k.h > H - 190) alt = true; if (k.y < 190) ust = true; }
      if (k.sekil === 'ok') { const x = k.x + k.w / 2; const yu = k.y > 90; const u = yu ? k.y - 6 : k.y + k.h + 6; const b = yu ? u - 60 : u + 60; const y = yu ? -1 : 1; s.appendChild(el('path', { d: `M ${x} ${b} L ${x} ${u} M ${x - 11} ${u + y * 14} L ${x} ${u} L ${x + 11} ${u + y * 14}`, stroke: r, 'stroke-width': 5, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })); } else s.appendChild(el('rect', { x: k.x - p, y: k.y - p, width: k.w + 2 * p, height: k.h + 2 * p, rx: 6, fill: 'none', stroke: r, 'stroke-width': 3 }));
      if (k.etiket && k.yan) { // tablo satırı: etiket satırın yanına yazılır, alt alta satırlar birbirini örtmez
        const g = k.etiket.length * 7.2 + 16; const x = k.x + k.w + 8 + g <= W ? k.x + k.w + 8 : Math.max(4, k.x - g - 8); const y = Math.max(0, k.y + k.h / 2 - 10);
        s.appendChild(el('rect', { x, y, width: g, height: 20, rx: 5, fill: '#0f172a', stroke: r })); s.appendChild(el('text', { x: x + 8, y: y + 14.5, fill: '#f8fafc', 'font-size': 12.5, 'font-weight': 600 }, k.etiket));
      } else if (k.etiket) {
        const g = Math.min(W - 16, k.etiket.length * 8.2 + 18); const x = Math.max(8, Math.min(W - g - 8, k.sekil === 'ok' ? k.x + k.w / 2 - g / 2 : k.x - p)); const uzak = k.sekil === 'ok' ? 98 : 34; const y = k.y > uzak ? k.y - uzak : Math.min(H - 30, k.y + k.h + uzak - 26);
        s.appendChild(el('rect', { x, y, width: g, height: 26, rx: 6, fill: '#0f172a', stroke: r })); s.appendChild(el('text', { x: x + 9, y: y + 18, fill: '#f8fafc', 'font-size': 14, 'font-weight': 600 }, k.etiket));
      }
    });
    cubuk.classList.toggle('ust', alt || (altDolu && !ust)); // çubuk hedefin ve şeridin üstünü kapatmasın
  }

  /* ---------- Ses: Deepgram Nova-3 Türkçe (mülakat dili ne olursa olsun komutlar Türkçedir) ---------- */
  let ses = null; let sesNo = 0;
  // "Hey Copilot" ile açıldıysa 8 sn söz gelmeyince kapanır: yanlış uyanmada mikrofon ve Deepgram açık kalmaz, nöbet döner
  let sessiz = null; const sessizDur = () => { clearTimeout(sessiz); sessiz = null; };
  const sessizKur = () => { clearTimeout(sessiz); sessiz = setTimeout(() => { sessiz = null; if (durum === 'dinliyor') window.rehber.iptal('sure'); }, 8000); };
  const dinlerMi = () => durum === 'dinliyor' || durum === 'onizleme'; // kulağın açık olması gereken durumlar
  const YENIDEN_MS = [400, 1200, 3000]; let kopma = 0; // art arda bu kadar kez yeniden bağlanılır; söz duyulunca sayaç sıfırlanır
  function sesKapat() { sesNo++; mik.classList.remove('acik'); if (!ses) return; const s = ses; ses = null; try { if (s.kayit && s.kayit.state !== 'inactive') s.kayit.stop(); } catch { /* yoksay */ } s.akis.getTracks().forEach((t) => t.stop()); try { if (s.ws.readyState === 1) s.ws.send(JSON.stringify({ type: 'CloseStream' })); s.ws.close(); } catch { /* yoksay */ } }
  async function sesAc(terimli = true) {
    sesKapat(); const no = ++sesNo;
    if (!dgKey) { if (durum === 'onizleme') return; yaz('Sesli komut için Ayarlar’dan Deepgram anahtarını gir; yazarak kullanabilirsin.'); giris.focus(); return; }
    let akis; try { akis = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); } catch { yaz('Mikrofon açılamadı; komutu yazabilirsin.', true); return; }
    if (no !== sesNo) { akis.getTracks().forEach((t) => t.stop()); return; }
    const q = new URLSearchParams({ model: 'nova-3', language: 'tr', smart_format: 'true', interim_results: 'true', endpointing: '600' });
    if (terimli) ['Excel', 'Word', 'Chrome', 'Edge', 'GİB', 'Logo', 'Orka', 'Luca', 'SAP', 'Spotify', 'PowerShell', 'Google', 'YouTube', 'Twitter', 'LinkedIn', 'Gmail', 'WhatsApp Web', 'İnteraktif Vergi Dairesi', 'e-Defter', 'TCMB', 'sekme', 'sustur', 'fatura', 'yevmiye fişi', 'muhasebe kaydı', 'onayla', 'iptal', 'Göz Teması', 'Stüdyo', 'Beyanname', 'Prova', 'prompter', 'opaklık', 'mizan', 'muavin', 'ters kayıt', 'hızı yavaşa al', 'şirketini kaydet', 'ayarlar'].forEach((t) => q.append('keyterm', t));
    let ws; try { ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${q}`, ['token', dgKey]); } catch { akis.getTracks().forEach((t) => t.stop()); yaz('Deepgram anahtarı geçersiz biçimde.', true); return; }
    const bu = { akis, ws, kayit: null }; ses = bu; let acildi = false; let kesin = ''; let ara = ''; let bitis = null;
    // Ara metin 4 sn sonra gönderildiyse aynı sesin kesin metni sonradan yine gelir. tuketilen: gönderilen sesin bittiği an ve metni; yalnız devamı işlenir
    let araSes = null; let tuketilen = null; const sade = (x) => x.toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]/gu, ''); const sozler = (x) => x.split(/\s+/).filter(sade);
    const devami = (m, bas, kelimeler) => {
      if (!tuketilen || !(bas < tuketilen.son - 0.05)) return m; // başka ses: aynı söz yeniden söylense de yeni komuttur
      const l = sozler(m); const g = sozler(tuketilen.metin); if (g.every((x, i) => l[i] && sade(x) === sade(l[i]))) return l.slice(g.length).join(' ');
      return (Array.isArray(kelimeler) && kelimeler.length ? kelimeler.filter((x) => (x.start + x.end) / 2 >= tuketilen.son).map((x) => x.punctuated_word || x.word) : l.slice(g.length)).join(' '); // kesin metin baştaki sözcükleri değiştirmiş
    };
    // Cümle bitti: "speech_final" gelmezse (paket kaybı, kopma) kesin metin 1,5 sn, yalnız ara metin varsa 4 sn sessizlikten sonra yine de işlenir
    const soyle = () => { clearTimeout(bitis); const s = `${kesin} ${ara}`.trim(); const a = ara && araSes; kesin = ara = ''; if (s && dinlerMi()) { if (a) tuketilen = a; window.rehber.komut(s); } };
    setTimeout(() => { if (ses === bu && !acildi) { sesKapat(); yaz('Ses bağlantısı 8 sn içinde kurulamadı (internet?); komutu yazabilirsin.', true); } }, 8000); // ağ kesikken mikrofon açık kalmasın
    ws.onopen = () => {
      if (ses !== bu) return; acildi = true; mik.classList.add('acik');
      const t = ['audio/webm;codecs=opus', 'audio/webm'].find((x) => MediaRecorder.isTypeSupported(x)); bu.kayit = new MediaRecorder(akis, t ? { mimeType: t } : undefined);
      bu.kayit.ondataavailable = (e) => { if (e.data.size && ws.readyState === 1) ws.send(e.data); }; bu.kayit.start(100);
    };
    ws.onmessage = (e) => {
      if (ses !== bu) return; let j; try { j = JSON.parse(e.data); } catch { return; } if (j.type !== 'Results') return;
      const alt = (j.channel && j.channel.alternatives && j.channel.alternatives[0]) || {}; const ham = alt.transcript || ''; const bas = Number(j.start); const son = bas + (Number(j.duration) || 0);
      const m = ham && devami(ham, bas, alt.words); if (m && !j.is_final) araSes = Number.isFinite(son) ? { son, metin: ham } : null;
      if (m) { kopma = 0; if (j.is_final) { kesin = `${kesin} ${m}`.trim(); ara = ''; } else ara = m; clearTimeout(bitis); bitis = setTimeout(() => { if (ses === bu) soyle(); }, j.is_final ? 1500 : 4000); }
      if (m && sessiz) sessizKur();
      const g = `${kesin} ${ara}`.trim(); if (g && durum === 'dinliyor') giris.value = g;
      if (j.speech_final && kesin) { ara = ''; soyle(); }
    };
    ws.onclose = () => {
      clearTimeout(bitis); if (ses !== bu) return; sesKapat(); if (!acildi && terimli) { sesAc(false); return; }
      if (acildi) soyle(); // bağlantı kopmadan söylenen söz kaybolmaz
      if (!dinlerMi()) return; const ms = YENIDEN_MS[kopma++]; if (ms === undefined) { kopma = 0; yaz(acildi ? 'Ses bağlantısı sürekli kopuyor; komutu yazabilirsin.' : 'Deepgram’a bağlanılamadı; komutu yazabilirsin.', true); return; }
      const bekleyen = sesNo; yaz('Ses bağlantısı koptu; yeniden bağlanıyor...', true); setTimeout(() => { if (sesNo === bekleyen && !ses && dinlerMi()) { yaz(''); sesAc(acildi || terimli); } }, ms);
    };
  }

  /* ---------- Durum ---------- */
  const unsubscribe = window.rehber.durum((o) => {
    if (o.uyandirma) sessizKur(); else if (o.durum) sessizDur();
    if (o.basla) { dgKey = o.dgKey || ''; altDolu = !!o.altDolu; cubuk.classList.toggle('ust', altDolu); if (!o.sessiz) { giris.focus(); sesAc(); } }
    if (o.uyari) yaz(o.uyari, true);
    if (o.bilgi) { yaz(o.bilgi, !!o.uyar); giris.value = ''; if (sessiz || ses) sessizKur(); } // çubuk dinlemeyi sürdürür: devamı, seçim ya da düzeltilmiş komut beklenir; 8 sn söz gelmezse kapanır
    if (o.cizim) ciz(o.cizim);
    if (o.toplam) toplam = o.toplam;
    if (o.adim) { yaz(`Adım ${o.adim}/${toplam} yapılıyor...`); return; }
    if (!o.durum) return;
    durum = o.durum; const on = durum === 'onizleme'; const mes = durum === 'dusunuyor' || durum === 'yurutuyor';
    $('kapi').hidden = !on; $('giris').hidden = on; giris.disabled = mes; const l = $('maddeler'); l.textContent = '';
    if (o.komut) giris.value = o.komut;
    if (on) { onayNo = o.no; $('onay').textContent = o.onayMetni || 'Onayla (Enter)'; (o.maddeler || []).forEach((m) => { const li = document.createElement('li'); li.textContent = m; l.appendChild(li); }); yaz([o.profil && `[${o.profil}]`, o.mesaj].filter(Boolean).join(' ')); $('onay').focus(); if (!ses) sesAc(); } else if (durum === 'dusunuyor') { yaz(o.yerel ? 'Yapılıyor...' : 'Ekrana bakılıyor...'); sesKapat(); } else if (durum === 'yurutuyor') { yaz('Yapılıyor... Esc ile durdur'); sesKapat(); } else if (durum === 'bitti') { yaz(o.hata || o.mesaj || (o.tamam ? 'Tamam.' : ''), !!o.hata); sesKapat(); giris.value = ''; giris.focus(); } else if (durum === 'dinliyor' && !o.basla) { yaz(''); giris.value = ''; sesAc(); }
    $('alt').textContent = on ? 'Enter ya da "onayla" de: yap · Esc: vazgeç' : durum === 'bitti' ? '🎤 yeni sesli komut · Esc: kapat' : 'Esc: her şeyi durdurur';
  });

  /* ---------- Girdi ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); window.rehber.iptal(); return; }
    if (e.key !== 'Enter' || e.repeat) return;
    if (durum === 'onizleme') { e.preventDefault(); if (document.activeElement === $('vazgec')) window.rehber.iptal(); else window.rehber.onay(onayNo); } else if (e.target === giris && giris.value.trim()) { e.preventDefault(); window.rehber.komut(giris.value); }
  });
  giris.addEventListener('input', () => { sessizDur(); if (ses) sesKapat(); }); // yazmaya başlayınca ses araya girmesin
  $('onay').addEventListener('click', (e) => { if (e.detail) window.rehber.onay(onayNo); });
  $('vazgec').addEventListener('click', () => window.rehber.iptal()); $('kapat').addEventListener('click', () => window.rehber.iptal());
  mik.addEventListener('click', () => { if (ses) sesKapat(); else if (durum === 'bitti') window.rehber.dinle(); else sesAc(); });
  // Yalnız çubuk tıklanabilir; ekranın kalanı alttaki pencerelere geçer
  let ust = false; document.addEventListener('mousemove', (e) => { const r = cubuk.getBoundingClientRect(); const y = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; if (y !== ust) { ust = y; window.rehber.fare(y); } });
  window.addEventListener('beforeunload', () => { unsubscribe(); sesKapat(); });
})();
