/* ============================================================
 * Copilot PRO — PC ↔ telefon senkronizasyonu (Ayarlar → Cihazlar arası senkron)
 *  • Paket her zaman şifrelidir: AES-256-GCM, anahtar paroladan PBKDF2-SHA256 (600.000 tur) ile türer. Parola saklanmaz; unutulursa paket açılamaz
 *  • Veri şeması ve birleştirme kuralı yedek.js'tedir (aynı kimlikte en yeni kayıt). "Üzerine yaz" yalnız pakette seçili bölümleri değiştirir
 *  • API anahtarları ve GitHub belirteci varsayılan olarak pakete GİRMEZ; yalnız kutu işaretlenirse şifreli bölüme eklenir
 *  • Bulut: kullanıcının kendi gizli Gist'i. Gizli Gist adresi bilen herkese açıktır; bu yüzden oraya da yalnız şifreli paket gider
 *  • Silme izi (renderer/silme.js): pakete silinen kayıtların kimliği ve zamanı da girer; "Birleştir" bir cihazda silineni öbüründen geri getirmez
 *  • Açılışta otomatik çek (isteğe bağlı, kapalı başlar): parola bu cihazda GitHub belirteciyle şifrelenip saklanır (belirteç kasadadır);
 *    paket değiştiyse sessizce birleştirilir. API anahtarları otomatik çekmede asla uygulanmaz; dinleme sürerken çalışmaz
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./yedek.js') : root.YEDEK, d ? require('node:crypto').webcrypto : root.crypto, d ? require('./silme.js') : root.SILME); if (d) module.exports = api; else root.SENKRON = api;
}(typeof self !== 'undefined' ? self : this, function (Y, C, L) {
  'use strict';
  const TUR_SAYISI = 600000; const EN_COK = 40 * 1024 * 1024; const APP = 'CopilotPRO'; const EN_AZ_PAROLA = 8;
  const KAPSAM = Object.freeze({ masraf: ['Masraf fişleri', ['masraf']], cevap: ['Düzenlenen hazır cevaplar', ['answerEdits']], basvuru: ['Başvuru panosu ve teklifler', ['basvurular', 'teklifler', 'teklifAyar']], mevzuat: ['Mevzuat uzatmaları', ['vergiUzatma', 'mevzuatDuzeltmeleri']], kapanis: ['Kapanış listeleri', ['kapanisListesi']], profil: ['Profil, şirket ve notlar', ['cvText', 'starStories', 'kimlikProfil', 'jdProfiles', 'companyProfiles', 'companyNotes', 'cheatSheetNotes']], banka: ['Banka kuralları ve kayıtlı kur', ['bankaKurallari', 'hizliKur']], pano: ['Mükellef panosu ve nakit planı', ['mukellefler', 'mukellefDurum', 'nakitPlan']], kart: ['Terim ve soru kartları', ['kartlar', 'kartIlerleme']] });
  const ANAHTAR = ['gmKey', 'dgKey', 'gistPat']; const yaz = new TextEncoder(); const oku = new TextDecoder('utf-8', { fatal: true });
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }; const b64c = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const turet = async (parola, tuz, n) => C.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: tuz, iterations: n }, await C.subtle.importKey('raw', yaz.encode(parola.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  async function sifrele(metin, parola) {
    if (typeof parola !== 'string' || parola.length < EN_AZ_PAROLA) throw new Error(`Parola en az ${EN_AZ_PAROLA} karakter olmalı.`); const tuz = C.getRandomValues(new Uint8Array(16)); const iv = C.getRandomValues(new Uint8Array(12)); const bas = { uygulama: APP, tur: 'senkron', surum: 1, sifre: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', tekrar: TUR_SAYISI, tuz: b64(tuz), iv: b64(iv) };
    const v = await C.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: yaz.encode(JSON.stringify(bas)) }, await turet(parola, tuz, TUR_SAYISI), yaz.encode(metin)); return JSON.stringify({ ...bas, veri: b64(new Uint8Array(v)) });
  }
  async function coz(ham, parola) {
    if (typeof ham !== 'string' || ham.length > EN_COK * 1.4) throw new Error('Dosya çok büyük; senkron paketi değil.'); let j; try { j = JSON.parse(ham.replace(/^\uFEFF/, '')); } catch { throw new Error('Dosya okunamadı: senkron paketi değil.'); } if (!j || j.uygulama !== APP || j.tur !== 'senkron') throw new Error('Bu dosya bir Copilot PRO senkron paketi değil.'); if (j.surum !== 1) throw new Error('Paket daha yeni bir sürümle hazırlanmış; önce uygulamayı güncelle.');
    if (!Number.isInteger(j.tekrar) || j.tekrar < 100000 || j.tekrar > 5000000) throw new Error('Paket başlığı geçersiz.'); const { veri, ...bas } = j; try { const iv = b64c(j.iv); return oku.decode(await C.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: yaz.encode(JSON.stringify(bas)) }, await turet(String(parola || ''), b64c(j.tuz), j.tekrar), b64c(veri))); } catch { throw new Error('Paket açılamadı: parola yanlış ya da dosya bozulmuş.'); }
  }
  // Depodan yalnız seçilen bölümler; anahtarlar yalnız anahtar === true ise
  function icerik(depo, bolumler, { anahtar = false, now = new Date() } = {}) {
    const k = bolumler.flatMap((b) => (KAPSAM[b] ? KAPSAM[b][1] : [])); const d = Object.fromEntries(k.filter((x) => depo[x] !== undefined).map((x) => [x, depo[x]])); const gizli = anahtar === true ? Object.fromEntries(ANAHTAR.filter((x) => depo[x]).map((x) => [x, depo[x]])) : {}; const sil = L.buda(L.canlandir(depo, depo.silinenler, now.getTime()), now.getTime()); if (!Object.keys(d).length && !Object.keys(gizli).length && !Object.keys(sil).length) throw new Error('Seçilen bölümlerde kayıt yok.');
    const y = Y.create({ ...d, gmKey: depo.gmKey, dgKey: depo.dgKey }, { includeKeys: false, now }); return JSON.stringify({ bolumler, tarih: now.toISOString(), yedek: y, ...(Object.keys(sil).length ? { silinenler: sil } : {}), ...(Object.keys(gizli).length ? { gizli } : {}) }); // create, serbest metne karışmış anahtarları da siler
  }
  function icerikOku(metin) {
    let j; try { j = JSON.parse(metin); } catch { throw new Error('Paket içeriği bozuk.'); } if (!j || typeof j.yedek !== 'string') throw new Error('Paket içeriği bozuk.'); let veri = {}; try { veri = Y.parse(j.yedek).veri; } catch (e) { if (!/aktarılacak veri yok/.test(e.message)) throw e; } ANAHTAR.forEach((k) => { delete veri[k]; }); const gizli = {}; if (j.gizli && typeof j.gizli === 'object') ANAHTAR.forEach((k) => { if (typeof j.gizli[k] === 'string' && /^[\x21-\x7e]{8,400}$/.test(j.gizli[k])) gizli[k] = j.gizli[k]; });
    return { tarih: typeof j.tarih === 'string' ? j.tarih : '', veri, gizli, silinenler: L.temiz(j.silinenler), bolumler: Object.keys(KAPSAM).filter((b) => KAPSAM[b][1].some((k) => k in veri)) };
  }
  // birlestir: iki taraf da kalır · uzerine: paketteki bölüm cihazdakinin yerine geçer; pakette olmayan bölüme dokunulmaz
  // Silme izleri iki modda da birleşir. Birleştir'de izi kayıttan yeni olan kayıt (iki taraftan hangisinde olursa olsun) düşer
  function yama(depo, p, mod, an = Date.now()) {
    if (!['birlestir', 'uzerine'].includes(mod)) throw new Error('Aktarım türü seçilmedi.'); const izler = L.buda(L.birlestir(L.canlandir(depo, depo && depo.silinenler, an), p.silinenler), an); const iz = Object.keys(izler).length || (depo && depo.silinenler) ? { silinenler: izler } : {};
    return { ...(mod === 'uzerine' ? { ...p.veri } : L.uygula(Y.mergeInto(depo, p.veri), izler)), ...iz, ...p.gizli };
  }
  /* Otomatik çekme için parola saklama: AES-256-GCM, anahtar GitHub belirtecinden türer (belirteç bilgisayarda Windows kasasında durur).
   * Belirteç değişirse ya da silinirse kayıt açılamaz; otomatik çekme kendiliğinden durur */
  const OTO_TUR = 150000;
  async function parolaSakla(parolaMetni, pat) {
    if (typeof parolaMetni !== 'string' || parolaMetni.length < EN_AZ_PAROLA) throw new Error(`Parola en az ${EN_AZ_PAROLA} karakter olmalı.`); if (typeof pat !== 'string' || pat.length < 20) throw new Error('Önce GitHub belirtecini kaydet.');
    const tuz = C.getRandomValues(new Uint8Array(16)); const iv = C.getRandomValues(new Uint8Array(12)); const v = await C.subtle.encrypt({ name: 'AES-GCM', iv }, await turet(pat, tuz, OTO_TUR), yaz.encode(parolaMetni)); return { v: 1, tuz: b64(tuz), iv: b64(iv), veri: b64(new Uint8Array(v)) };
  }
  async function parolaAc(k, pat) {
    if (!k || k.v !== 1 || typeof k.veri !== 'string' || typeof pat !== 'string' || !pat) throw new Error('Kayıtlı parola yok.');
    try { return oku.decode(await C.subtle.decrypt({ name: 'AES-GCM', iv: b64c(k.iv) }, await turet(pat, b64c(k.tuz), OTO_TUR), b64c(k.veri))); } catch { throw new Error('Kayıtlı parola açılamadı: GitHub belirteci değişmiş.'); }
  }
  const paketImza = (paket) => `${paket.length}:${paket.slice(-64)}`; // aynı paket ikinci kez açılmaz

  /* ---------- Gist: 1 MB'ı aşan dosya API'de kesildiği için paket parçalara bölünür ---------- */
  const PARCA = 900000; const LISTE = 'copilotpro-senkron.json'; const parcaAd = (i) => `copilotpro-senkron.${i}.txt`; const EN_COK_PARCA = 40;
  function gistDosyalari(paket, eskiSayi = 0) { const n = Math.ceil(paket.length / PARCA); if (n > EN_COK_PARCA) throw new Error('Paket Gist için çok büyük; dosya ile aktar.'); const f = { [LISTE]: { content: JSON.stringify({ uygulama: APP, tur: 'senkron-gist', parca: n, boy: paket.length }) } }; for (let i = 0; i < Math.max(n, eskiSayi); i++) f[parcaAd(i + 1)] = i < n ? { content: paket.slice(i * PARCA, (i + 1) * PARCA) } : null; return f; }
  const listeOku = (g) => { const l = g && g.files && g.files[LISTE]; if (!l || typeof l.content !== 'string') return null; try { const j = JSON.parse(l.content); return j.uygulama === APP && Number.isInteger(j.parca) && j.parca > 0 && j.parca <= EN_COK_PARCA ? j : null; } catch { return null; } };
  function gistBirlestir(g) { const j = listeOku(g); if (!j) throw new Error('Gist’te Copilot PRO paketi bulunamadı.'); let s = ''; for (let i = 1; i <= j.parca; i++) { const f = g.files[parcaAd(i)]; if (!f || typeof f.content !== 'string' || f.truncated) throw new Error('Gist’teki paket eksik; öbür cihazdan yeniden gönder.'); s += f.content; } if (s.length !== j.boy) throw new Error('Gist’teki paket eksik; öbür cihazdan yeniden gönder.'); return s; }
  const gistHata = (r) => (r.status === 401 ? 'GitHub belirteci geçersiz ya da süresi dolmuş.' : r.status === 403 ? 'GitHub izin vermedi: belirtecin "gist" yetkisi olmalı ya da istek sınırı doldu.' : r.status === 404 ? 'Gist bulunamadı.' : `GitHub hatası (${r.status}).`);
  // istek(yol, yontem, govde) → { status, json }
  async function gistBul(istek, id) { if (id) { const r = await istek(`/gists/${id}`, 'GET'); if (r.status === 200) return r.json; if (r.status !== 404) throw new Error(gistHata(r)); } const r = await istek('/gists?per_page=100', 'GET'); if (r.status !== 200) throw new Error(gistHata(r)); const x = (Array.isArray(r.json) ? r.json : []).find((g) => g && g.files && g.files[LISTE]); if (!x) return null; const t = await istek(`/gists/${x.id}`, 'GET'); if (t.status !== 200) throw new Error(gistHata(t)); return t.json; }
  async function gonder(istek, id, paket) { const g = await gistBul(istek, id); const e = g ? listeOku(g) : null; const files = gistDosyalari(paket, e ? e.parca : 0); const r = g ? await istek(`/gists/${g.id}`, 'PATCH', { files }) : await istek('/gists', 'POST', { description: 'Copilot PRO şifreli senkron paketi', public: false, files }); if (![200, 201].includes(r.status)) throw new Error(gistHata(r)); return String(r.json.id); }
  async function cek(istek, id) { const g = await gistBul(istek, id); if (!g) throw new Error('Gist hesabında henüz paket yok; önce öbür cihazdan gönder.'); return { id: String(g.id), paket: gistBirlestir(g) }; }
  return { KAPSAM, ANAHTAR, EN_AZ_PAROLA, sifrele, coz, icerik, icerikOku, yama, gistDosyalari, gistBirlestir, gonder, cek, LISTE, parolaSakla, parolaAc, paketImza };
}));

if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && document.getElementById('senkronKutu')) (() => {
  const S = window.SENKRON; const M = window.MODUL; const { el, dugme } = M; const kok = $('senkronKutu'); let durum; let parola; let anahtar; let onizleme; let secili = new Set(Object.keys(S.KAPSAM)); const de = (m) => { durum.textContent = m; };
  const istek = (yol, yontem, govde) => bridge.invoke('gist-istek', { yol, yontem, ...(govde ? { govde } : {}) }); const guvenli = async (is) => { try { return await is(); } catch (e) { de(''); return showToast(M.hataMetni(e), 'err'); } }; const patVar = () => !!store.get('gistPat', '');
  // Senkronun kendi yazdığı fark "kullanıcı sildi" sayılmaz (renderer/silme.js)
  const sessizYaz = (yama) => { const L = window.SILME; L.sessiz = true; try { store.merge(yama); } finally { L.sessiz = false; } };
  async function paketle() { flushAllPendingSaves(); de('Şifreleniyor...'); const p = await S.sifrele(S.icerik(store.data, [...secili], { anahtar: anahtar.checked }), parola.value); anahtar.checked = false; return p; }
  async function ac(ham, kaynak) {
    de('Paket açılıyor...'); const p = S.icerikOku(await S.coz(ham, parola.value)); de(''); onizleme.textContent = ''; const t = new Date(p.tarih); const k = el('div', 'st-kart'); k.append(el('b', '', `${kaynak}: ${Number.isNaN(t.getTime()) ? 'tarihsiz' : t.toLocaleString('tr-TR')}`), el('div', 'hint', p.bolumler.map((b) => S.KAPSAM[b][0]).join(' · ') || 'Yalnız anahtarlar')); if (Object.keys(p.gizli).length) M.rozet(k, false, 'Pakette API anahtarı var; bu cihazdakinin yerine geçer.');
    const uygula = (mod) => guvenli(async () => {
      if (isListening || isStarting) return showToast('Önce Dinlemeyi durdur.', 'info') && false; flushAllPendingSaves(); if (mod === 'uzerine') for (const y of window.YEDEK.createAll(store.data, { includeKeys: false })) await bridge.invoke('export-backup', y); // geri dönülebilsin diye önce bugünkü hâlin yedeği alınır
      const tamam = (d) => d && !d.readOnly && !d.writeFailed && !d.pending; if (!tamam(await bridge.invoke('db-flush'))) throw new Error('Mevcut kayıtlar yazılamadı; aktarım başlatılmadı.'); window.SILME.sessiz = true; try { store.merge(S.yama(store.data, p, mod)); } finally { window.SILME.sessiz = false; } if (!tamam(await bridge.invoke('db-flush'))) throw new Error('Yazma tamamlanamadı. Depolama alanını kontrol et.'); showToast('Senkron tamamlandı, uygulama yenileniyor...', 'ok'); try { sessionStorage.removeItem('oturum'); } catch { /* yoksay */ } bridge.send('reload-app'); return true;
    }); const r = el('div', 'row'); const u = el('button', 'warn', 'Üzerine Yaz'); u.type = 'button'; armConfirm(u, 'Üzerine Yaz', () => uygula('uzerine')); r.append(dugme('Birleştir', 'primary', () => uygula('birlestir')), u, dugme('Vazgeç', '', () => { onizleme.textContent = ''; return true; })); k.append(r, el('div', 'hint', 'Birleştir: iki cihazdaki kayıtlar da kalır, aynı kayıtta en yenisi geçerlidir; bir cihazda silinen kayıt öbüründen geri gelmez. Üzerine Yaz: paketteki bölümler bu cihazdakinin yerine geçer; önce yedek alınır.')); onizleme.append(k); k.scrollIntoView({ block: 'nearest' }); return true;
  }
  const d = el('details'); d.append(el('summary', '', 'Paketi hazırla ya da aç')); const ic = el('div', 'alt-ic'); d.append(ic); kok.append(d); const g = el('div', 'sn-bolum'); Object.entries(S.KAPSAM).forEach(([k, [ad]]) => { const l = el('label', 'chk'); const c = el('input'); c.type = 'checkbox'; c.checked = true; c.addEventListener('change', () => { if (c.checked) secili.add(k); else secili.delete(k); }); l.append(c, ` ${ad}`); g.append(l); }); const f = el('div', 'st-form'); parola = M.girdi(f, 'Senkron parolası', '', { tip: 'password', not: `En az ${S.EN_AZ_PAROLA} karakter. Kaydedilmez; öbür cihazda aynısını yaz.` }); parola.autocomplete = 'new-password';
  const al = el('label', 'chk'); anahtar = el('input'); anahtar.type = 'checkbox'; al.append(anahtar, ' API anahtarlarını da şifreli pakete ekle (Gemini, Deepgram, GitHub)'); durum = el('div', 'hint'); durum.setAttribute('aria-live', 'polite'); onizleme = el('div', 'alt-ic'); const dosya = el('input'); dosya.type = 'file'; dosya.style.display = 'none'; dosya.addEventListener('change', () => isBildir(dosya, guvenli(async () => { const x = dosya.files[0]; if (!x) return false; if (x.size > 60 * 1024 * 1024) throw new Error('Dosya çok büyük; senkron paketi değil.'); return ac(await x.text(), x.name); })));
  const r1 = el('div', 'row'); r1.append(dugme('Şifreli Dosyayı Dışa Aktar', 'primary', () => guvenli(async () => { const ad = await bridge.invoke('senkron-kaydet', await paketle()); de(''); return showToast(`${bridge.mobil ? 'İndirilenler’e' : 'Masaüstüne'} kaydedildi: ${ad}`, 'ok'); })), dugme('Şifreli Dosyayı İçe Aktar', '', () => { if (parola.value.length < S.EN_AZ_PAROLA) return showToast('Önce senkron parolasını yaz.', 'err'); dosya.value = ''; dosya.click(); return true; }), dosya);
  const b = el('details'); b.append(el('summary', '', 'Bulut: kendi GitHub Gist’in (isteğe bağlı)')); const bf = el('div', 'st-form'); const pat = M.girdi(bf, 'GitHub belirteci (PAT)', '', { tip: 'password', ipucu: patVar() ? 'kayıtlı; değiştirmek için yaz' : 'yalnız "gist" yetkisi', not: 'Bilgisayarda Windows kasasında şifreli, telefonda diğer anahtarlarla aynı biçimde saklanır.' });
  const bulut = (is) => () => guvenli(async () => { if (!patVar()) throw new Error('Önce GitHub belirtecini kaydet.'); if (parola.value.length < S.EN_AZ_PAROLA) throw new Error('Önce senkron parolasını yaz.'); return is(); }); const r2 = el('div', 'row');
  r2.append(dugme('Belirteci Kaydet', '', () => { const v = pat.value.trim(); if (v && !/^[\x21-\x7e]{20,255}$/.test(v)) return showToast('Belirteç geçersiz görünüyor.', 'err'); store.set('gistPat', v); pat.value = ''; pat.placeholder = v ? 'kayıtlı; değiştirmek için yaz' : 'yalnız "gist" yetkisi'; return showToast(v ? 'GitHub belirteci kaydedildi.' : 'GitHub belirteci silindi.', 'ok'); }), dugme('Buluta Gönder', 'primary', bulut(async () => { const p = await paketle(); de('Gönderiliyor...'); const id = await S.gonder(istek, store.get('gistKimlik', ''), p); store.set('gistKimlik', id); de(''); return showToast('Şifreli paket Gist’ine gönderildi.', 'ok'); })), dugme('Buluttan Çek', '', bulut(async () => { de('İndiriliyor...'); const c = await S.cek(istek, store.get('gistKimlik', '')); store.set('gistKimlik', c.id); return ac(c.paket, 'Bulut paketi'); })));
  /* ---------- Açılışta otomatik çek (kapalı başlar) ---------- */
  const otoAcik = () => { const k = store.get('senkronOto', null); return !!(k && k.veri); };
  const ol = el('label', 'chk'); const oto = el('input'); oto.type = 'checkbox'; oto.id = 'senkronOtoChk'; oto.checked = otoAcik(); ol.append(oto, ' Açılışta otomatik çek (paket değiştiyse sessizce birleştirir)');
  oto.addEventListener('change', () => isBildir(oto, guvenli(async () => {
    if (!oto.checked) { store.set('senkronOto', {}); return showToast('Otomatik çekme kapatıldı; saklanan parola silindi.', 'ok'); }
    try { store.set('senkronOto', await S.parolaSakla(parola.value, String(store.get('gistPat', '') || ''))); } catch (e) { oto.checked = false; throw e; }
    return showToast('Açılışta otomatik çekme açıldı.', 'ok');
  })));
  b.append(bf, r2, ol, el('div', 'hint', 'Otomatik çekme için önce belirteci kaydet ve senkron parolasını yaz. Parola bu cihazda GitHub belirtecinle şifrelenerek saklanır; API anahtarları otomatik çekmede uygulanmaz, dinleme sürerken çekilmez.')); ic.append(g, f, al, r1, b, durum, onizleme);

  let dokundu = false; ['pointerdown', 'keydown'].forEach((o) => document.addEventListener(o, () => { dokundu = true; }, { capture: true, once: true }));
  const yazildi = (d) => d && !d.readOnly && !d.writeFailed && !d.pending; const mesgul = () => isListening || isStarting || liveRequestPending();
  // → 'kapali' | 'mesgul' | 'ayni' | 'degisiklik-yok' | 'cekildi' | 'hata'. Hiçbir durumda parola sormaz, pencere açmaz
  async function otoCek() {
    const kayit = store.get('senkronOto', null); const belirtec = String(store.get('gistPat', '') || ''); if (!kayit || !kayit.veri || !belirtec || navigator.onLine === false) return 'kapali'; if (mesgul()) return 'mesgul';
    try {
      const gizli = await S.parolaAc(kayit, belirtec); const c = await S.cek(istek, store.get('gistKimlik', '')); const imza = S.paketImza(c.paket); if (store.get('senkronSonCekilen', '') === imza) return 'ayni';
      const p = S.icerikOku(await S.coz(c.paket, gizli)); if (mesgul()) return 'mesgul'; flushAllPendingSaves(); if (!yazildi(await bridge.invoke('db-flush'))) throw new Error('Mevcut kayıtlar yazılamadı.');
      const y = S.yama(store.data, { ...p, gizli: {} }, 'birlestir'); const degisti = Object.keys(y).some((k) => k !== 'silinenler' && JSON.stringify(y[k]) !== JSON.stringify(store.data[k]));
      sessizYaz({ ...y, senkronSonCekilen: imza, gistKimlik: c.id }); if (!yazildi(await bridge.invoke('db-flush'))) throw new Error('Yazma tamamlanamadı.'); if (!degisti) return 'degisiklik-yok';
      if (dokundu || mesgul()) { showToast('Senkron: öbür cihazdaki yeni kayıtlar çekildi. Uygulamayı yeniden açınca görünür.', 'info'); return 'cekildi'; }
      try { sessionStorage.removeItem('oturum'); } catch { /* yoksay */ } bridge.send('reload-app'); return 'cekildi';
    } catch (e) { console.warn('[Senkron] otomatik çekme:', M.hataMetni(e)); if (/belirteci değişmiş/.test(String(e && e.message))) { store.set('senkronOto', {}); oto.checked = false; } return 'hata'; }
  }
  window.SENKRON_OTO = otoCek; setTimeout(() => { otoCek(); }, 4000);
})();
