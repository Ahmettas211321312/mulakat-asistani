'use strict';
/* ============================================================
 * "Sorularım" kartı ve görüşme hafızasının arka plan özeti (app.js'ten sonra yüklenir).
 * Hafıza (GORUSME_HAFIZA, app.js) yalnız RAM'dedir: burada depo, dosya ya da dışa aktarma çağrısı yoktur.
 * ============================================================ */
(() => {
  if (typeof GORUSME === 'undefined' || !GORUSME_HAFIZA) return;
  const H = GORUSME_HAFIZA;
  const OZET_BEKLE_MS = 60000;   // başarısız özetten sonra bekleme
  let ozetCtrl = null;
  window.cancelInterviewSummary = () => ozetCtrl?.abort();
  let ozetSuruyor = false;
  let ozetSonra = 0;

  /* ---------- Uzun görüşme: eski bölümü arka planda özetle ---------- */
  async function ozetTuru() {
    if (specTimer || specJob?.state === 'running' || ozetSuruyor || Date.now() < ozetSonra) return;
    // Canlı cevap her zaman önceliklidir
    if ((visibleJob && visibleJob.state === 'running') || (modelCooldownUntil[primaryModel()] || 0) > Date.now() || navigator.onLine === false || !store.get('gmKey', '')) return;
    const is = H.ozetIsi();
    if (!is) return;
    ozetSuruyor = true;
    ozetCtrl = new AbortController();
    try {
      const { text } = await geminiGenerateText({
        signal: ozetCtrl.signal, timeoutMs: 25000, background: true, raw: true,
        body: { contents: [{ parts: [{ text: GORUSME.ozetIstemi(is) }] }], generationConfig: { maxOutputTokens: 900, temperature: 0.1 } }
      });
      if (!H.ozetUygula(is.id, text)) ozetSonra = Date.now() + OZET_BEKLE_MS;
    } catch (err) {
      H.ozetIptal(is.id);
      if (err.name === 'AbortError') return;
      ozetSonra = Date.now() + OZET_BEKLE_MS;
      console.warn('[Görüşme özeti]', err && err.message);
    } finally {
      ozetSuruyor = false;
      ozetCtrl = null;
    }
  }
  setInterval(ozetTuru, 4000);

  /* ---------- Kart ---------- */
  const el = (ad, sinif, metin) => { const e = document.createElement(ad); if (sinif) e.className = sinif; if (metin) e.textContent = metin; return e; };
  let sonKart = null; // { card, ansEl, kutu, sorular, kusak }

  function kapsamNotu(canli) {
    if (!canli) return 'Henüz görüşme verisi yok: sorular yalnız ilandan. Konuşma ilerleyince güncelle.';
    const d = H.durum();
    const p = [`Hafıza: ${d.dakika} dk`, `${d.adet} konuşma`];
    if (d.ozetSayisi) p.push('eski bölüm özetlendi');
    if (d.roller.includes('ortam')) p.push('tek mikrofon: konuşan ayrılamıyor');
    else if (!d.roller.includes('aday') && !d.ozetSayisi) p.push('senin sesin yok (Ses: Çift Kanal seçilirse eklenir)');
    return p.join(' · ');
  }

  function ciz(k, sorular, not) {
    k.liste = sorular;
    k.sorular = sorular.map((x) => x.soru);
    k.gecmis = [...new Set([...k.gecmis, ...k.sorular])].slice(-10); // güncellemede eski sorular dönüp gelmesin
    setAnswerText(k.ansEl, '');
    k.ansEl.style.display = 'none';
    k.kutu.textContent = '';
    sorular.forEach((x, i) => {
      const s = el('div', 'soru-satir');
      s.appendChild(el('div', 'soru-metin', `${i + 1}. ${x.soru}`));
      const d = el('div', 'soru-dayanak', `Dayanak: ${x.dayanak}`);
      d.title = x.dayanak;
      s.appendChild(d);
      k.kutu.appendChild(s);
    });
    k.kutu.appendChild(el('div', 'hint', not));
  }

  function mesaj(k, metin) {
    k.ansEl.style.display = '';
    setAnswerText(k.ansEl, metin);
  }

  async function uret(k) {
    if (qGenBtn.disabled) return false;
    const jd = String(store.get('jdText', '') || '').trim().slice(0, 4000);
    const canli = H.yeterli();
    if (!canli && !jd) {
      k.kutu.textContent = '';
      k.sorular = [];
      mesaj(k, 'Henüz görüşme verisi ve ilan yok. Dinle\'yi aç ya da ilanı ekle, sonra "Soruları Güncelle"ye bas.');
      return false;
    }
    if (!store.get('gmKey', '')) { mesaj(k, 'Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.'); return false; }
    qGenBtn.disabled = true;
    k.yenile.disabled = true;
    k.yenile.textContent = 'Hazırlanıyor...';
    if (!k.sorular.length) mesaj(k, 'Görüşme taranıyor...');
    const kusak = H.durum().kusak;
    const isEn = langSelect.value === 'en' || (!forcedAnswerLang() && lastDetectedLang === 'en');
    const satirlar = H.karsiSatirlari();
    const ortak = { hafiza: H.metin(), jd, canli, isEn, dil: MUH_RULES.lang[isEn ? 'en' : 'tr'].short, onceki: k.gecmis };
    try {
      let bulunan = [];
      let elenen = [];
      for (let tur = 0; tur < 2; tur++) {
        const { text } = await geminiGenerateText({
          raw: true, timeoutMs: 25000,
          body: {
            contents: [{ parts: [{ text: GORUSME.soruIstemi({ ...ortak, elenen, onceki: [...ortak.onceki, ...bulunan.map((x) => x.soru)] }) }] }],
            generationConfig: { maxOutputTokens: 1000, temperature: 0.4 }
          }
        });
        if (H.durum().kusak !== kusak) return false; // bu sırada görüşme silindi / şirket değişti
        const r = GORUSME.denetle(text, { satirlar, jd, canli, onceki: [...ortak.onceki, ...bulunan.map((x) => x.soru)] });
        bulunan = [...bulunan, ...r.sorular].slice(0, canli ? 5 : 3);
        elenen = r.elenen;
        if (bulunan.length >= (canli ? 3 : 2) || !elenen.length) break;
      }
      if (bulunan.length) {
        // Az yeni soru çıktıysa önceki geçerli sorular altta kalır (ilan dönemindekiler canlı görüşmede bırakılır)
        const kalan = k.canli === canli ? k.liste.filter((x) => !bulunan.some((y) => y.soru === x.soru)) : [];
        k.canli = canli;
        k.kusak = kusak;
        const tumu = [...bulunan, ...kalan.slice(0, Math.max(0, 3 - bulunan.length))];
        ciz(k, tumu, kapsamNotu(canli) + (canli && tumu.length < 3 ? ' · şimdilik bu kadar somut sinyal var' : ''));
      }
      else if (k.sorular.length) showToast('Yeni bir sinyal çıkmadı; önceki sorular duruyor.', 'info');
      else mesaj(k, 'Görüşmede henüz soru çıkaracak somut bir ayrıntı geçmedi. Konuşma ilerleyince "Soruları Güncelle"ye bas.');
      scrollCardIntoView(k.card);
      return true;
    } catch (err) {
      if (H.durum().kusak !== kusak) return false;
      if (k.sorular.length) showToast('Sorular güncellenemedi: ' + err.message, 'err');
      else mesaj(k, 'Hata: ' + err.message);
      return false;
    } finally {
      qGenBtn.disabled = false;
      k.yenile.disabled = false;
      k.yenile.textContent = 'Soruları Güncelle';
    }
  }

  function yeniKart() {
    const { card, ansEl } = showCard('Sorularım', 'Hazırlanıyor...', 'screen', 'SORU', 'yok');
    const kutu = el('div', 'soru-kutu');
    card.appendChild(kutu);
    const a = el('div', 'card-actions');
    const yenile = el('button', '', 'Soruları Güncelle');
    yenile.title = 'Görüşmenin şu ana kadarki hâline göre yeniden üretir';
    const kopya = el('button', '', 'Kopyala');
    a.appendChild(yenile);
    a.appendChild(kopya);
    card.appendChild(a);
    const k = { card, ansEl, kutu, yenile, sorular: [], liste: [], gecmis: [], canli: null };
    yenile.onclick = () => uret(k);
    kopya.onclick = () => { if (k.sorular.length) { bridge.send('clipboard-write', k.sorular.join('\n')); showToast('Sorular kopyalandı.', 'ok'); } };
    return k;
  }

  /* ---------- "Sizin sormak istediğiniz bir şey var mı?" → görüşmeden tek soru ---------- */
  const KAPANIS_MS = 7000;
  let kullanilan = [];      // bu görüşmede önerilmiş kapanış soruları
  let kullanilanKusak = -1;
  window.resetInterviewQuestions = () => {
    ozetCtrl?.abort();
    ozetSonra = 0;
    sonKart = null;
    kullanilan = [];
    kullanilanKusak = -1;
  };
  // Hafızada sinyal yoksa: görüşmeye atıf yapmayan, işe dair düz soru
  const YEDEK = {
    tr: ['Ay sonu kapanışında bu pozisyonun üstleneceği işler tam olarak hangileri?', 'Beyannamelerin hazırlanması ve onayı ekipte nasıl paylaşılıyor?', 'Fatura onayları sistemde kimlerden geçiyor?'],
    en: ['Which parts of the month-end close would this role own?', 'How is tax return preparation and approval split in the team?', 'Who approves invoices in the system?']
  };

  window.SORULARIM_KAPANIS = async (q, isEn) => {
    const kusak = H.durum().kusak;
    if (kullanilanKusak !== kusak) { kullanilan = []; kullanilanKusak = kusak; }
    const { card, ansEl } = showCard(q, 'Görüşmeden soru seçiliyor...', 'screen', 'SORU', 'yok');
    const goster = (soru, dayanak) => {
      if (H.durum().kusak !== kusak || !card.isConnected) return false;
      const metin = kilitle(isEn ? `Thank you. ${soru}` : `Teşekkür ederim. ${soru}`, { q, isEn });
      if (!metin) { card.remove(); return false; }
      kullanilan.push(soru);
      setAnswerText(ansEl, metin);
      // Kapanışta dayanak görüşme hafızasından gelebilir. Yalnız ekranda tut.
      attachActions(card, q, ansEl, true, null);
      const d = el('div', 'soru-dayanak', dayanak ? `Dayanak: ${dayanak}` : 'Dayanak: görüşmede somut bir ayrıntı bulunamadı, genel iş sorusu');
      card.insertBefore(d, card.querySelector('.card-actions'));
      scrollCardIntoView(card);
      return true;
    };
    const yedek = () => { const l = YEDEK[isEn ? 'en' : 'tr']; return goster(l.find((x) => !kullanilan.includes(x)) || l[0], ''); };
    const hazir = sonKart && sonKart.canli && sonKart.kusak === kusak ? sonKart.liste.find((x) => !kullanilan.includes(x.soru)) : null;
    if (hazir) return goster(hazir.soru, hazir.dayanak);
    if (!H.yeterli() || !store.get('gmKey', '')) return yedek();
    const jd = String(store.get('jdText', '') || '').trim().slice(0, 4000);
    try {
      const { text } = await geminiGenerateText({
        raw: true, timeoutMs: KAPANIS_MS,
        body: {
          contents: [{ parts: [{ text: GORUSME.soruIstemi({ hafiza: H.metin(), jd, canli: true, isEn, dil: MUH_RULES.lang[isEn ? 'en' : 'tr'].short, onceki: kullanilan }) }] }],
          generationConfig: { maxOutputTokens: 1000, temperature: 0.3 }
        }
      });
      const r = GORUSME.denetle(text, { satirlar: H.karsiSatirlari(), jd, canli: true, onceki: kullanilan });
      return r.sorular.length ? goster(r.sorular[0].soru, r.sorular[0].dayanak) : yedek();
    } catch (err) {
      console.warn('[Kapanış sorusu]', err && err.message);
      return yedek();
    }
  };

  // Üstteki "Soru" düğmesi: kart ekrandaysa onu öne getirip günceller, yoksa yenisini açar
  qGenBtn.onclick = () => {
    if (qGenBtn.disabled) return false;
    if (sonKart && sonKart.card.isConnected) { answerBox.appendChild(sonKart.card); scrollCardIntoView(sonKart.card); } else sonKart = yeniKart();
    return uret(sonKart);
  };
})();
