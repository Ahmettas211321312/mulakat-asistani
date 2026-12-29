/* ============================================================
 * Copilot PRO — Asistan: doğal dille çapraz sorgu ve günlük brifing (Stüdyo → Asistan; sesle: "Hey Copilot, bugün ne var", "sor: ...")
 * TAMAMEN YEREL: ağ ve yapay zekâ yok. Soru cihazda çözülür, kayıtlar cihazdan çıkmaz.
 *  • indeks(depo): masraf fişleri ve seyahat dosyaları (bütün şirketler), başvurular, teklifler, mükellef yükümlülükleri, prova geçmişi ve
 *    şirket görüşmelerinde sorulan sorular tek düz listeye iner. Belge görüntüsü ve API anahtarı listeye girmez
 *  • cozumle(soru): tür + şirket + zaman + kategori + durum + işlem (toplam, adet, ortalama, en yüksek N, gruplama). Yalnız tanınan sözcükler
 *    süzgeç olur; nasıl anlaşıldığı her sonuçta "Şöyle anladım" satırında yazar. Tür anlaşılmazsa tahmin yürütülmez, örnek sorular gösterilir
 *  • Tutarlar kuruş (tam sayı) ile toplanır. Kategori sorulduysa fişin yalnız o kategorideki kalemleri sayılır
 *  • brifing(): bugün dikkat isteyen işler tek listede (gecikmiş ve ≤3 gün kalan beyanlar, ay sonu kapanışı, onay bekleyen fişler, kapanmamış
 *    avanslar, bugünkü mülakatlar, nakit açığı). Günde bir kez, dinleme yokken hatırlatır
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./fis_ortak.js') : root.FISORTAK); if (d) module.exports = api; else root.ASISTAN = api;
}(typeof self !== 'undefined' ? self : this, function (O) {
  'use strict';
  const { kr, tl, para, fold, gunTr } = O; const GUN = 86400000; const EN_COK_SATIR = 200; const EN_COK_SORU = 300;
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']; const AY_RE = [/^oca[kg]/, /^subat/, /^mart/, /^nisan/, /^mayis/, /^haziran/, /^temmuz/, /^agustos/, /^eylul/, /^ekim/, /^kasim/, /^arali[kg]/];
  const TUR = Object.freeze({ masraf: 'Masraf fişleri', seyahat: 'Seyahat dosyaları', basvuru: 'Başvurular', teklif: 'Teklifler', beyan: 'Beyan ve yükümlülükler', prova: 'Prova geçmişi', gorusme: 'Görüşme soruları' });
  // Masraf kategorileri (masraf_motoru.js KATEGORI ile aynı kimlikler): [ad, sorudaki söylenişi]
  const KAT = Object.freeze({ yemek: ['Yemek', /\b(?:yemek|restoran|lokanta)\w*/], konaklama: ['Konaklama', /\b(?:konaklama|otel)\w*/], ulasim: ['Ulaşım / taksi', /\b(?:ulasim|taksi|otobus|ucak|bilet)\w*/], binek_yakit: ['Binek araç yakıtı', /\b(?:yakit|benzin|akaryakit|mazot|motorin)\w*/], binek_bakim_otopark: ['Binek bakım, otopark', /\b(?:otopark|bakim|hgs|ogs)\w*/], binek_kira: ['Binek araç kiralama', /\barac kira\w*/], ticari_arac: ['Ticari araç gideri', /\bticari arac\w*/], kirtasiye: ['Kırtasiye', /\bkirtasiye\w*/], kargo: ['Kargo', /\b(?:kargo|kurye)\w*/], temsil_agirlama: ['Temsil ve ağırlama', /\b(?:temsil|agirlama)\w*/], diger: ['Diğer iş gideri', /\bdiger is gider\w*/], alkol_tutun: ['Alkol ve tütün', /\b(?:alkol|tutun|sigara)\w*/], ceza: ['Para cezası', /\bceza\w*/], mtv: ['MTV', /\bmtv\b/], oiv: ['ÖİV', /\boiv\b/], kisisel: ['Şahsi', /\b(?:sahsi|kisisel)\w*/], gecersiz_belge: ['Geçersiz belge', /\bgecersiz belge\w*/] });
  const DURUM = Object.freeze({ taslak: 'Taslak', uyarili: 'Uyarılı', onaylandi: 'Onaylandı', reddedildi: 'Reddedildi', muhasebelesti: 'Muhasebeleşti', bekliyor: 'Bekliyor', hazir: 'Hazır', verildi: 'Verildi', odendi: 'Ödendi', gecikmis: 'Gecikmiş', basvuru: 'Başvuru', ik: 'İK', teknik: 'Teknik', teklif: 'Teklif', ret: 'Ret', brut: 'Brüt', net: 'Net' });
  const obj = (v) => (!!v && typeof v === 'object' && !Array.isArray(v) ? v : {}); const dizi = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []); const met = (x, n = 80) => String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
  const sayi = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null); const isoMu = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); const iso = (d) => d.toISOString().slice(0, 10); const bugunIso = (an) => iso(new Date(an + 3 * 3600000)); const ek = (s, n) => iso(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * GUN));
  const aySonu = (y, m) => iso(new Date(Date.UTC(y, m, 0))); const ayBasi = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;

  /* ---------- 1) İndeks ---------- */
  // ek: { beyan: [{ sirket, k }] } → mükellef panosundan ya da genel takvimden gelen yükümlülükler (tarih hesabı burada yapılmaz)
  function indeks(depo, ek2 = {}) {
    const d = obj(depo); const l = [];
    Object.entries(obj(d.masraf)).forEach(([sirket, m]) => {
      dizi(obj(m).fisler).forEach((f) => { const b = obj(f.belge); const kalem = dizi(b.kalemler).map((k) => ({ kat: met(k.kat, 30), t: sayi(k.t) })).filter((k) => k.kat); l.push({ tur: 'masraf', sirket, tarih: isoMu(b.tarih) ? b.tarih : '', tutar: sayi(b.toplam), kdv: sayi(b.toplamKdv), ad: met(b.satici), kalem, durum: met(f.durum, 20), personel: met(f.personel, 60), no: sayi(f.no) }); });
      dizi(obj(m).dosyalar).forEach((x) => l.push({ tur: 'seyahat', sirket, tarih: isoMu(x.bas) ? x.bas : '', bit: isoMu(x.bit) ? x.bit : '', tutar: sayi(x.avans) || sayi(x.butce), ad: met(x.baslik), durum: met(x.durum, 20), personel: met(x.personel, 60), no: sayi(x.no) }));
    });
    dizi(d.basvurular).forEach((x) => l.push({ tur: 'basvuru', sirket: met(x.sirket), tarih: isoMu(x.tarih) ? x.tarih : '', tutar: null, ad: met(x.pozisyon), durum: met(x.asama, 20), beklenti: met(x.beklenti, 60), teklif: met(x.teklif, 60) }));
    dizi(d.teklifler).forEach((x) => l.push({ tur: 'teklif', sirket: met(x.ad), tarih: '', tutar: sayi(x.maas), ad: met(x.not), durum: x.tur === 'net' ? 'net' : 'brut' }));
    dizi(ek2.beyan).forEach((x) => { const k = obj(x.k); if (isoMu(k.son)) l.push({ tur: 'beyan', sirket: met(x.sirket), tarih: k.son, tutar: null, ad: `${met(k.ad, 40)} · ${met(k.donem, 40)}`, durum: k.gecikti ? 'gecikmis' : met(k.durum || 'bekliyor', 20), kalan: sayi(k.kalan), bitti: !!k.bitti }); });
    dizi(d.provaHistory).forEach((x) => { if (sayi(x.ts) && sayi(x.score) !== null) l.push({ tur: 'prova', sirket: '', tarih: bugunIso(x.ts), tutar: x.score, ad: met(x.konu) || 'Genel', durum: x.pass ? 'gecti' : 'kaldi' }); });
    Object.entries(obj(d.companyHistories)).forEach(([sirket, h]) => dizi(h).forEach((x) => { const q = met(x.q || x.spoken, 240); if (q && sayi(x.ts)) l.push({ tur: 'gorusme', sirket, tarih: bugunIso(x.ts), tutar: null, ad: q, durum: met(x.cardType, 20) }); }));
    return l;
  }
  const sirketler = (kayitlar) => [...new Set(kayitlar.map((x) => x.sirket).filter((s) => s && fold(s) !== 'genel'))];

  /* ---------- 2) Soru → süzgeç ---------- */
  const DOLGU = new Set(['ltd', 'sti', 'as', 'a', 's', 'tic', 'san', 've', 'sirket', 'sirketi', 'limited', 'anonim', 'the', 'genel', 'bu', 'son', 'ay', 'yil', 'hafta', 'gun', 'toplam', 'masraf', 'vergi', 'beyan', 'teklif', 'prova']);
  function sirketBul(q, tok, bilinen) {
    const tam = bilinen.filter((s) => { const f = fold(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return f.length >= 3 && ` ${q} `.includes(` ${f} `); }); if (tam.length) return tam;
    return bilinen.filter((s) => { const ilk = fold(s).replace(/[^a-z0-9 ]/g, ' ').trim().split(' ')[0]; return ilk.length >= 3 && !DOLGU.has(ilk) && tok.some((t) => t.startsWith(ilk) && t.length - ilk.length <= 5); });
  }
  function zamanBul(q, tok, an, ileri) {
    const b = bugunIso(an); const [y, m] = b.split('-').map(Number); const hb = ek(b, -((new Date(`${b}T00:00:00Z`).getUTCDay() + 6) % 7)); let r = null; const ayar = (bas, bit, ad) => { r = { bas, bit, ad }; };
    const n = /\b(?:son|gecen|onumuzdeki|gelecek) (\d{1,3}) (gun|hafta|ay)\b/.exec(q);
    if (n) { const k = Number(n[1]) * (n[2] === 'gun' ? 1 : n[2] === 'hafta' ? 7 : 30); if (/onumuzdeki|gelecek/.test(n[0])) ayar(b, ek(b, k), `önümüzdeki ${n[1]} ${n[2] === 'gun' ? 'gün' : n[2]}`); else ayar(ek(b, -k), b, `son ${n[1]} ${n[2] === 'gun' ? 'gün' : n[2]}`); }
    else if (/\bbugun\w*/.test(q)) ayar(b, b, 'bugün'); else if (/\byarin\w*/.test(q)) ayar(ek(b, 1), ek(b, 1), 'yarın'); else if (/\bdun\b|\bdunku\b/.test(q)) ayar(ek(b, -1), ek(b, -1), 'dün');
    else if (/\bbu hafta\w*/.test(q)) ayar(hb, ek(hb, 6), 'bu hafta'); else if (/\bgecen hafta\w*/.test(q)) ayar(ek(hb, -7), ek(hb, -1), 'geçen hafta'); else if (/\b(?:gelecek|onumuzdeki|haftaya) ?hafta\w*|\bhaftaya\b/.test(q)) ayar(ek(hb, 7), ek(hb, 13), 'gelecek hafta');
    else if (/\bbu ay\w*/.test(q)) ayar(ayBasi(y, m), aySonu(y, m), 'bu ay'); else if (/\bgecen ay\w*/.test(q)) { const p = new Date(Date.UTC(y, m - 2, 1)); ayar(ayBasi(p.getUTCFullYear(), p.getUTCMonth() + 1), aySonu(p.getUTCFullYear(), p.getUTCMonth() + 1), 'geçen ay'); }
    else if (/\b(?:gelecek|onumuzdeki) ay\w*/.test(q)) { const p = new Date(Date.UTC(y, m, 1)); ayar(ayBasi(p.getUTCFullYear(), p.getUTCMonth() + 1), aySonu(p.getUTCFullYear(), p.getUTCMonth() + 1), 'gelecek ay'); }
    else if (/\bbu (?:yil|sene)\w*/.test(q)) ayar(`${y}-01-01`, `${y}-12-31`, 'bu yıl'); else if (/\bgecen (?:yil|sene)\w*/.test(q)) ayar(`${y - 1}-01-01`, `${y - 1}-12-31`, 'geçen yıl');
    if (r) return r;
    const yilM = /\b(20\d\d)\b/.exec(q); const yil = yilM ? Number(yilM[1]) : 0; const cey = /\b([1-4])\. ?ceyrek\w*|\bq([1-4])\b/.exec(q);
    if (cey) { const c = Number(cey[1] || cey[2]); const Y = yil || y; return { bas: ayBasi(Y, c * 3 - 2), bit: aySonu(Y, c * 3), ad: `${Y} ${c}. çeyrek` }; }
    const ayNo = tok.map((t) => AY_RE.findIndex((re) => re.test(t) && t.length <= 12)).find((i) => i >= 0);
    if (ayNo !== undefined) { const M = ayNo + 1; const Y = yil || (ileri ? (M >= m - 1 ? y : y + 1) : (M <= m ? y : y - 1)); return { bas: ayBasi(Y, M), bit: aySonu(Y, M), ad: `${AY[ayNo]} ${Y}` }; }
    return yil ? { bas: `${yil}-01-01`, bit: `${yil}-12-31`, ad: `${yil} yılı` } : null;
  }
  const TUR_SOZ = [['beyan', /\b(?:beyan\w*|vergi takvim\w*|kdv\w*|muhsgk\w*|muhtasar\w*|berat\w*|yukumluluk\w*|son gun\w*|gecici vergi\w*)/], ['seyahat', /\b(?:seyahat\w*|avans\w*)/], ['gorusme', /\b(?:gorusme\w*|ne sor\w*|sorulan\w*|hangi sorular\w*|sorul\w*)/], ['prova', /\b(?:prova\w*|puan\w*)/], ['teklif', /\bteklif(?:ler\w*|im\w*|i|in)?\b(?! asama)/], ['basvuru', /\b(?:basvuru\w*|mulakat\w*|teklif asama\w*|teklifte)/], ['masraf', /\b(?:masraf\w*|fis\w*|harcama\w*|harcad\w*|gider\w*|fatura\w*)/]];
  // Yükümlülük adı sorudaysa yalnız o yükümlülük gelir: [söyleniş, indeksteki adın katlanmış parçası, görünen ad]. Özel olan (KDV-2) geneli (KDV) bastırır
  const BEYAN_AD = [[/\bkdv ?2\b|\bkdv iki\b|\bsorumlu sifat\w*/, 'kdv-2', 'KDV-2'], [/\bkdv ?1\b|\bkdv bir\b/, 'kdv-1', 'KDV-1'], [/\bkdv\w*/, 'kdv', 'KDV'], [/\bmuhsgk\w*|\bmuhtasar\w*/, 'muhsgk', 'MUHSGK'], [/\bgecici\w*/, 'gecici vergi', 'Geçici vergi'], [/\bkurumlar\w*/, 'kurumlar vergisi', 'Kurumlar vergisi'], [/\bgelir vergi\w*/, 'gelir vergisi', 'Gelir vergisi'], [/\bberat\w*|\be ?defter\w*/, 'berat', 'e-Defter beratı']];
  // Sorunun kalıp sözleri: bunlar satıcı / kişi / konu adı sayılmaz. Kalan sözlerden yalnız bir kaydın adında GEÇEN süzgeç olur (geçmeyen yok sayılır, tahmin yürütülmez)
  const KALIP = /^(?:ve|ile|icin|mi|mu|var|yok|hangi\w*|ne|neler|nedir|nerede|zaman|goster\w*|listele\w*|getir\w*|bul|bulur|olan|olanlar|olarak|oldu|kayit\w*|benim|bizim|bu|son|gecen|gelecek|onumuzdeki|bugun\w*|yarin\w*|dun|dunku|hafta\w*|haftaya|ay|ayi|ayin|ayinda|ayindaki|ayda|aylik|aylara|aylar|yil\w*|sene\w*|gun|gunu|gunde|gunluk|gunler|ceyrek\w*|toplam\w*|tutar\w*|kadar|kac|tane|adet\w*|sayisi|ortalama\w*|yuksek|dusuk|buyuk|kucuk|pahali|ucuz|cok|fazla|ilk|bazinda|bazli|gore|kirilim\w*|sirket\w*|firma\w*|mukellef\w*|kategori\w*|tur|turu|turune|satici\w*|tedarikci\w*|personel\w*|calisan\w*|durum\w*|asama\w*|onay\w*|bekleyen|taslak\w*|uyarili\w*|redded\w*|reddi\w*|ret|olumsuz\w*|muhasebeles\w*|gecik\w*|verilme\w*|kalan|acik|odenen\w*|odendi|verilen\w*|verildi|teknik\w*|insan|kaynak\w*|yaptik|yapilan|yapildi|yaptigimiz|ettik|edilen|yedik|harca\w*|lira|para|tum|tumu|butun|hepsi|her|sey|tamami|icinde|arasinda|ait|bana|bize|soyle\w*|den|dan|ten|tan|nin|nun|icindeki|asistan\w*|sor|sorgula\w*|ara|alinan|alinmis|aldigim\w*|gelen|giden|kesilen|kesilmis|girilen|girilmis|tarihli|tarihinde|tarihi|gibi|daha|sadece|yalniz|lutfen|misin|musun|bakar|soyler|nelerdir|listesi|liste|dokumu|ozeti|ozet|raporu|rapor|bilgisi|bilgi|simdi|guncel|nasil|niye|neden|kimin|kime|kim|vardi|varmis|oluyor|olacak|eder|ediyor|tutuyor|tuttu|geldi|gitti|yapar|misiniz|degil|ama|veya|yada|hem|ise|ayki|yilki|haftaki|gunku|yeni|eski|eksik|tek|iki|bazi|birkac|diger|genel)$/;
  const kelimeler = (m) => fold(m).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter((w) => w.length >= 3);
  const adUyar = (x, t) => kelimeler(`${x.ad || ''} ${x.personel || ''}`).some((w) => w === t || (w.length >= 4 && t.startsWith(w) && t.length - w.length <= 5) || (t.length >= 5 && w.startsWith(t) && w.length - t.length <= 5));
  function cozumle(soru, kayitlar, an) {
    const ham = met(soru, EN_COK_SORU); const q = fold(ham).replace(/[^a-z0-9%. ]/g, ' ').replace(/\s+/g, ' ').trim(); const tok = q.split(' ').filter(Boolean); if (tok.length < 1 || q.length < 3) return null;
    const kat = Object.keys(KAT).filter((k) => KAT[k][1].test(q)); const bilinen = sirketler(kayitlar); const sirket = sirketBul(q, tok, bilinen);
    const sirketSoz = sirket.flatMap(kelimeler); const serbest = (t) => t.length >= 3 && !/^\d/.test(t) && !KALIP.test(t) && !AY_RE.some((re) => re.test(t)) && !TUR_SOZ.some(([, re]) => re.test(t)) && !Object.values(KAT).some(([, re]) => re.test(t)) && !sirketSoz.some((w) => t === w || t.startsWith(w));
    const bos = [...new Set(tok.filter(serbest))]; const adayi = (t) => kayitlar.filter((x) => x.tur === t && x.tur !== 'beyan' && (!sirket.length || sirket.includes(x.sirket)));
    let tur = (TUR_SOZ.find(([, re]) => re.test(q)) || [])[0] || ''; if (!tur && kat.length) tur = 'masraf'; if (!tur && sirket.length && /\b(?:toplam|ne kadar|kac)\b/.test(q)) tur = 'masraf';
    // Tür sözü yoksa ("hilton"): söz yalnız TEK türün kayıt adlarında geçiyorsa o tür; birden çok türde geçiyorsa ya da hiç geçmiyorsa tahmin yok
    if (!tur) { const uzun = bos.filter((t) => t.length >= 4); const turler = Object.keys(TUR).filter((t) => uzun.some((s2) => adayi(t).some((x) => adUyar(x, s2)))); if (turler.length === 1) tur = turler[0]; }
    if (!tur) return null;
    const zaman = zamanBul(q, tok, an, tur === 'beyan'); const s = { tur, sirket, kat: tur === 'masraf' ? kat : [], zaman, durum: [], islem: 'liste', n: 5, grup: '', metin: '', adlar: [], adHepsi: true, yuk: [], atlanan: [] };
    if (tur === 'masraf' || tur === 'seyahat') { if (/\b(?:onayli|onaylan\w*)/.test(q)) s.durum.push('onaylandi'); if (/\b(?:bekleyen|taslak\w*|onay bekle\w*|onaylanma\w*)/.test(q)) s.durum.push('taslak', 'uyarili'); if (/\buyarili\w*/.test(q) && !s.durum.includes('uyarili')) s.durum.push('uyarili'); if (/\bredded\w*|\breddi\w*/.test(q)) s.durum.push('reddedildi'); if (/\bmuhasebeles\w*/.test(q)) s.durum.push(/muhasebelesme\w*/.test(q) ? 'onaylandi' : 'muhasebelesti'); }
    if (tur === 'beyan') { if (/\bgecik\w*/.test(q)) s.durum.push('gecikmis'); else if (/\b(?:verilme\w*|bekleyen|kalan|yapilma\w*|acik)\b/.test(q)) s.durum.push('bekliyor', 'hazir', 'gecikmis'); else if (/\bodenen\w*|\bodendi\b/.test(q)) s.durum.push('odendi'); else if (/\bverilen\w*|\bverildi\b/.test(q)) s.durum.push('verildi', 'odendi'); }
    if (tur === 'basvuru') { if (/\bteklif asama\w*|\bteklifte\b|\bteklif gelen\w*/.test(q)) s.durum.push('teklif'); if (/\b(?:ret|reddedilen|olumsuz)\w*/.test(q)) s.durum.push('ret'); if (/\bteknik\w*/.test(q)) s.durum.push('teknik'); if (/\bik\b|insan kaynak\w*/.test(q)) s.durum.push('ik'); }
    const ust = /\ben (?:yuksek|buyuk|pahali|cok|fazla)\b/.test(q); const altS = /\ben (?:dusuk|kucuk|ucuz|az)\b/.test(q); const adet = /\b(?:ilk|en \w+) (\d{1,2})\b/.exec(q) || /\b(\d{1,2}) (?:tane|adet|fis|kayit|masraf)\b/.exec(q);
    if (ust || altS) { s.islem = ust ? 'enb' : 'enk'; if (adet) s.n = Math.min(50, Math.max(1, Number(adet[1]))); else if (/\bhangisi\b|\ben \w+ (?:fis|masraf|harcama|gider|fatura|teklif|kalem|maas)\b/.test(q)) s.n = 1; } // "en pahalı fiş hangisi": tekil soru tek kayıt ister
    else if (/\bortalama\w*/.test(q)) s.islem = 'ort'; else if (/\b(?:toplam\w*|tutar\w*|ne kadar|kac (?:lira|tl|para)|ne harca\w*)/.test(q)) s.islem = 'toplam'; else if (/\b(?:kac (?:tane|adet|fis|basvuru|beyan|masraf|kayit)|kac\b|adet\w*|sayisi)/.test(q)) s.islem = 'say';
    const gr = /\b(sirket|firma|mukellef|kategori|tur|satici|tedarikci|personel|calisan|durum|asama)\w* (?:bazinda|bazli|gore|kirilim\w*)|\b(aylik|ay bazinda|aylara gore|ay ay)\b/.exec(q);
    if (gr) s.grup = gr[2] ? 'ay' : /sirket|firma|mukellef/.test(gr[1]) ? 'sirket' : /kategori|tur/.test(gr[1]) ? 'kat' : /satici|tedarikci/.test(gr[1]) ? 'ad' : /personel|calisan/.test(gr[1]) ? 'personel' : 'durum';
    const tirnak = /["“']([^"”']{2,40})["”']/.exec(ham); if (tirnak) s.metin = fold(tirnak[1]);
    if (tur === 'beyan') { const ozel = BEYAN_AD.filter(([re]) => re.test(q)); s.yuk = ozel.filter(([, igne]) => igne !== 'kdv' || !ozel.some(([, i]) => i === 'kdv-1' || i === 'kdv-2')).map(([, igne, ad]) => ({ igne, ad })); }
    else {
      // Satıcı, kişi, pozisyon, konu ya da soru metni: kalıp dışı sözlerden, bu türdeki bir kaydın adında geçenler süzgeç olur; geçmeyenler "dikkate alınmadı" diye bildirilir
      const aday = adayi(tur); const yazilan = new Map(ham.split(' ').map((w) => [fold(w).replace(/[^a-z0-9%.]/g, ''), w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLocaleLowerCase('tr-TR')])); const goster = (t) => yazilan.get(t) || t;
      // Tür sözünün hemen önündeki serbest söz ("opet fişleri") ad olarak İSTENMİŞTİR: kayıtlarda geçmese de süzgeçtir, sonuç boş çıkar (bütün fişler onun yerine sayılmaz)
      const turRe = (TUR_SOZ.find(([t]) => t === tur) || [])[1]; const yer = turRe ? tok.findIndex((t) => turRe.test(t)) : -1; const istenen = tur === 'gorusme' ? bos.slice(0, 4) : []; if (tur !== 'gorusme') for (let i = yer - 1; i >= 0 && istenen.length < 3 && serbest(tok[i]); i--) istenen.unshift(tok[i]); // görüşme sorularında her serbest söz aranan konudur: "reeskont soruldu mu"
      const gecen = bos.filter((t) => istenen.includes(t) || aday.some((x) => adUyar(x, t))).slice(0, 4); s.adlar = gecen; s.adGoster = gecen.map(goster); s.adHepsi = !gecen.length || aday.some((x) => gecen.every((t) => adUyar(x, t)));
      s.atlanan = bos.filter((t) => !gecen.includes(t) && !(s.metin && s.metin.includes(t))).slice(0, 6).map(goster);
    }
    // Yükümlülüklerde zaman yazılmadıysa: gecikmişler ve önümüzdeki 30 gün
    if (tur === 'beyan' && !zaman) { s.varsayilan = true; if (!s.durum.length) s.durum.push('bekliyor', 'hazir', 'gecikmis'); }
    return s;
  }

  /* ---------- 3) Süzgeç → sonuç ---------- */
  const tutarAl = (x, kat) => { if (x.tur !== 'masraf' || !kat.length) return x.tutar; const l = x.kalem.filter((k) => kat.includes(k.kat)); if (!l.length) return null; if (l.every((k) => k.t !== null)) return tl(l.reduce((t, k) => t + kr(k.t), 0)); return l.length === x.kalem.length ? x.tutar : null; };
  const katAdi = (x) => [...new Set(x.kalem.map((k) => (KAT[k.kat] ? KAT[k.kat][0] : k.kat)))].join(', ');
  const SUTUN = { masraf: [['Tarih', 'tarih', (x) => x.tarih], ['Şirket', 'metin', (x) => x.sirket], ['Satıcı', 'metin', (x) => x.ad], ['Kategori', 'metin', katAdi], ['Durum', 'metin', (x) => DURUM[x.durum] || x.durum], ['Tutar', 'tl', (x, s) => tutarAl(x, s.kat)]],
    seyahat: [['Başlangıç', 'tarih', (x) => x.tarih], ['Şirket', 'metin', (x) => x.sirket], ['Dosya', 'metin', (x) => x.ad], ['Durum', 'metin', (x) => DURUM[x.durum] || x.durum], ['Avans / bütçe', 'tl', (x) => x.tutar]],
    basvuru: [['Tarih', 'tarih', (x) => x.tarih], ['Şirket', 'metin', (x) => x.sirket], ['Pozisyon', 'metin', (x) => x.ad], ['Aşama', 'metin', (x) => DURUM[x.durum] || x.durum], ['Beklenti', 'metin', (x) => x.beklenti], ['Teklif', 'metin', (x) => x.teklif]],
    teklif: [['Teklif', 'metin', (x) => x.sirket], ['Tür', 'metin', (x) => DURUM[x.durum]], ['Aylık maaş', 'tl', (x) => x.tutar]],
    beyan: [['Son gün', 'tarih', (x) => x.tarih], ['Mükellef', 'metin', (x) => x.sirket || 'Genel takvim'], ['Yükümlülük', 'metin', (x) => x.ad], ['Durum', 'metin', (x) => DURUM[x.durum] || x.durum], ['Kalan gün', 'tam', (x) => x.kalan]],
    prova: [['Tarih', 'tarih', (x) => x.tarih], ['Konu', 'metin', (x) => x.ad], ['Puan', 'tam', (x) => x.tutar]],
    gorusme: [['Tarih', 'tarih', (x) => x.tarih], ['Şirket', 'metin', (x) => x.sirket], ['Soru', 'metin', (x) => x.ad]] };
  const BIRIM = { masraf: 'fiş', seyahat: 'dosya', basvuru: 'başvuru', teklif: 'teklif', beyan: 'yükümlülük', prova: 'prova', gorusme: 'soru' }; const TUTARLI = new Set(['masraf', 'seyahat', 'teklif', 'prova']);
  function suz(s, kayitlar, an) {
    const b = bugunIso(an); return kayitlar.filter((x) => {
      if (x.tur !== s.tur) return false; if (s.sirket.length && !s.sirket.includes(x.sirket)) return false; if (s.kat.length && !x.kalem.some((k) => s.kat.includes(k.kat))) return false; if (s.durum.length && !s.durum.includes(x.durum)) return false;
      if (s.zaman && !(x.tarih && x.tarih >= s.zaman.bas && x.tarih <= s.zaman.bit)) return false; if (s.varsayilan && !(x.durum === 'gecikmis' || (x.tarih >= b && x.tarih <= ek(b, 30)))) return false;
      if (s.metin && !fold(`${x.ad} ${x.sirket} ${x.personel || ''}`).includes(s.metin)) return false; if (s.yuk && s.yuk.length && !s.yuk.some((y) => fold(x.ad).includes(y.igne))) return false;
      if (s.adlar && s.adlar.length && !(s.adHepsi ? s.adlar.every((t) => adUyar(x, t)) : s.adlar.some((t) => adUyar(x, t)))) return false; return true;
    });
  }
  function yorum(s) {
    return [TUR[s.tur], s.sirket.length ? s.sirket.join(' + ') : '', s.zaman ? s.zaman.ad : s.varsayilan ? 'gecikmişler ve önümüzdeki 30 gün' : '', s.kat.map((k) => KAT[k][0]).join(' + '), (s.yuk || []).map((y) => y.ad).join(' + '), s.durum.map((d) => DURUM[d] || d).join(' / '), s.metin ? `"${s.metin}" geçen` : '', s.adlar && s.adlar.length ? `${s.tur === 'gorusme' ? 'içinde' : 'adında'} "${(s.adGoster || s.adlar).join(s.adHepsi ? ' ' : '" ya da "')}" geçen` : '',
      s.grup ? `${({ sirket: 'şirket', kat: 'kategori', ay: 'ay', ad: 'satıcı', personel: 'personel', durum: 'durum' })[s.grup]} bazında` : '', ({ toplam: 'toplam', say: 'adet', ort: 'ortalama', enb: s.n === 1 ? 'en yüksek' : `en yüksek ${s.n}`, enk: s.n === 1 ? 'en düşük' : `en düşük ${s.n}`, liste: '' })[s.islem]].filter(Boolean).join(' · ');
  }
  function sor(soru, kayitlar, an = Date.now()) {
    const l = Array.isArray(kayitlar) ? kayitlar : []; const s = cozumle(soru, l, an);
    if (!s) return { anlasildi: false, mesaj: 'Soruyu anlayamadım: masraf, seyahat, başvuru, teklif, beyan, prova ya da görüşme sorularından birini sor.', ornekler: ORNEK };
    let r = suz(s, l, an); const birim = BIRIM[s.tur]; const tutarli = TUTARLI.has(s.tur); const deger = (x) => tutarAl(x, s.kat); const tutarlar = r.map(deger).filter((v) => v !== null); const toplam = tl(tutarlar.reduce((t, v) => t + kr(v), 0)); const eksik = r.length - tutarlar.length;
    const sirala = (a, c) => (a.tarih < c.tarih ? 1 : a.tarih > c.tarih ? -1 : 0); if (s.islem === 'enb' || s.islem === 'enk') r = r.filter((x) => deger(x) !== null).sort((a, c) => (s.islem === 'enb' ? deger(c) - deger(a) : deger(a) - deger(c))).slice(0, s.n); else r.sort(s.tur === 'beyan' ? (a, c) => -sirala(a, c) : sirala);
    const sutun = SUTUN[s.tur]; let tablo; const para2 = (v) => `${para(v)} TL`;
    if (s.grup) {
      const anahtar = (x) => (s.grup === 'ay' ? (x.tarih ? x.tarih.slice(0, 7) : 'Tarihsiz') : s.grup === 'kat' ? (x.kalem && x.kalem.length ? x.kalem.filter((k) => !s.kat.length || s.kat.includes(k.kat)).map((k) => k.kat) : ['—']) : s.grup === 'durum' ? DURUM[x.durum] || x.durum || '—' : x[s.grup] || '—');
      const g = new Map(); r.forEach((x) => { const a = anahtar(x); (Array.isArray(a) ? [...new Set(a)] : [a]).forEach((k) => { const e = g.get(k) || { n: 0, t: 0 }; e.n++; const v = s.grup === 'kat' && x.tur === 'masraf' ? tutarAl(x, [k]) : deger(x); if (v !== null) e.t += kr(v); g.set(k, e); }); });
      const etiket = (k) => (s.grup === 'kat' ? (KAT[k] ? KAT[k][0] : k) : s.grup === 'ay' && /^\d{4}-\d{2}$/.test(k) ? `${AY[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}` : k);
      const satir = [...g.entries()].sort((a, c) => (s.grup === 'ay' ? (a[0] < c[0] ? -1 : 1) : c[1].t - a[1].t || c[1].n - a[1].n)).map(([k, e]) => [etiket(k), e.n, ...(tutarli ? [tl(e.t)] : [])]);
      tablo = { ad: yorum(s), sutunlar: [{ ad: 'Grup', tur: 'metin' }, { ad: 'Adet', tur: 'tam' }, ...(tutarli ? [{ ad: s.tur === 'prova' ? 'Puan toplamı' : 'Tutar', tur: s.tur === 'prova' ? 'tam' : 'tl' }] : [])], satirlar: satir, ...(tutarli && s.tur !== 'prova' && s.grup !== 'kat' ? { toplam: [1, 2] } : {}) };
    } else tablo = { ad: yorum(s), sutunlar: sutun.map(([ad, tur]) => ({ ad, tur })), satirlar: r.slice(0, EN_COK_SATIR).map((x) => sutun.map(([, , f]) => { const v = f(x, s); return v === undefined ? null : v; })), ...(s.tur === 'masraf' || s.tur === 'seyahat' ? { toplam: [sutun.length - 1] } : {}) };
    const ort = tutarlar.length ? tl(Math.round(kr(toplam) / tutarlar.length)) : 0; const not = eksik && tutarli ? ` (${eksik} kayıtta tutar yok)` : ''; let ozet;
    if (!r.length) ozet = 'Bu süzgece uyan kayıt yok.';
    else if (s.tur === 'prova') ozet = `${r.length} prova, ortalama puan ${Math.round(tutarlar.reduce((t, v) => t + v, 0) / Math.max(1, tutarlar.length))}.`;
    else if (s.islem === 'toplam' && tutarli) ozet = `${r.length} ${birim}, toplam ${para2(toplam)}${not}.`; else if (s.islem === 'ort' && tutarli) ozet = `${r.length} ${birim}, ortalama ${para2(ort)}${not}.`;
    else if ((s.islem === 'enb' || s.islem === 'enk') && s.n === 1) ozet = `${s.islem === 'enb' ? 'En yüksek' : 'En düşük'} ${birim}: ${r[0].ad || r[0].sirket} ${para2(deger(r[0]))}${r[0].tarih ? ` (${gunTr(r[0].tarih)})` : ''}.`;
    else if (s.islem === 'enb' || s.islem === 'enk') ozet = `${s.islem === 'enb' ? 'En yüksek' : 'En düşük'} ${r.length} ${birim}: ${r.slice(0, 3).map((x) => `${x.ad || x.sirket} ${para2(deger(x))}`).join(', ')}${r.length > 3 ? '…' : ''}`;
    else if (s.tur === 'basvuru' && s.islem !== 'say') ozet = `${r.length} başvuru: ${r.slice(0, 3).map((x) => `${x.sirket} (${DURUM[x.durum] || x.durum || 'aşama yok'}${x.tarih ? `, ${gunTr(x.tarih)}` : ''})`).join(', ')}${r.length > 3 ? '…' : '.'}`;
    else if (s.islem === 'say' || !tutarli) ozet = `${r.length} ${birim}${s.tur === 'beyan' && r.length ? `: ${r.slice(0, 3).map((x) => `${x.sirket ? `${x.sirket} ` : ''}${x.ad} (${gunTr(x.tarih)})`).join(', ')}${r.length > 3 ? '…' : ''}` : '.'}`;
    else if (s.tur === 'teklif') ozet = `${r.length} teklif: ${r.slice(0, 4).map((x) => `${x.sirket} ${para2(x.tutar)} (${DURUM[x.durum].toLocaleLowerCase('tr-TR')})`).join(', ')}.`;
    else ozet = `${r.length} ${birim}, toplam ${para2(toplam)}${not}.`;
    const atlanan = s.atlanan && s.atlanan.length ? `Kayıt adlarında geçmediği için dikkate alınmayan söz: ${s.atlanan.map((t) => `"${t}"`).join(', ')}.` : '';
    return { anlasildi: true, suzgec: s, yorum: yorum(s), ozet, atlanan, sayi: r.length, toplam: tutarli && s.tur !== 'prova' ? toplam : null, ortalama: tutarli && s.tur !== 'prova' ? ort : null, tablo, kesik: r.length > EN_COK_SATIR };
  }
  const ORNEK = Object.freeze(['Kaya Tekstil kasım yemek giderleri toplamı', 'bu ay en yüksek 5 masraf', 'geçen ay masraflar kategori bazında', 'onay bekleyen fişler', 'bu hafta hangi beyanlar var', 'gecikmiş beyanlar', 'teklif aşamasındaki başvurular', 'son 30 gün prova puanları', 'Kaya Tekstil görüşmesinde ne soruldu']);

  /* ---------- 4) Günlük brifing ----------
   * v: { an, takvim: genel takvim kalemleri (yalnız mükellef tanımlı değilse), pano: MUKELLEF.pano çıktısı, kapanis: KAPANISLISTE.uyari çıktısı ve metni,
   *      masraf, basvurular, nakit: [{ ad, r }], gelen: telefondan gelip bekleyen belge sayısı } → { maddeler: [{ oncelik, tur, baslik, ayrinti, git }], acil } */
  function brifing(v = {}) {
    const an = Number(v.an) || Date.now(); const b = bugunIso(an); const l = []; const ekle = (oncelik, tur, baslik, ayrinti, git) => l.push({ oncelik, tur, baslik, ayrinti: met(ayrinti, 400), git });
    const kalemAd = (x) => `${x.m ? `${x.m.ad}: ` : ''}${x.k.ad} ${x.k.donem} (${gunTr(x.k.son)})`; const kisa = (d, n = 4) => d.slice(0, n).join(' · ') + (d.length > n ? ` (+${d.length - n})` : '');
    const p = v.pano && Array.isArray(v.pano.mukellefler) ? v.pano : null;
    if (p && p.mukellefler.length) {
      const hepsi = p.mukellefler.flatMap((x) => x.kalemler.map((k) => ({ m: x.m, k }))); const gec = hepsi.filter((x) => x.k.gecikti); const acil = hepsi.filter((x) => x.k.acil); const hafta = hepsi.filter((x) => !x.k.bitti && !x.k.acil && x.k.kalan > 3 && x.k.kalan <= 7);
      if (gec.length) ekle(1, 'beyan', `${gec.length} gecikmiş yükümlülük`, kisa(gec.map(kalemAd)), ['mevzuat', 'mukellef']); if (acil.length) ekle(1, 'beyan', `${acil.length} yükümlülüğün son günü 3 gün içinde`, kisa(acil.map(kalemAd)), ['mevzuat', 'mukellef']);
      if (hafta.length) ekle(2, 'beyan', `Bu hafta ${hafta.length} yükümlülük daha var`, kisa(hafta.map(kalemAd)), ['mevzuat', 'mukellef']);
    } else { const acil = dizi(v.takvim).filter((k) => k.acil); if (acil.length) ekle(1, 'beyan', `Vergi takvimi: ${acil.length} yükümlülüğün süresi doluyor`, kisa(acil.map((k) => `${k.ad} ${k.donem} (${gunTr(k.son)})`)), ['mevzuat', 'takvim']); }
    if (v.kapanis && v.kapanis.eksik && v.kapanis.eksik.length) ekle(v.kapanis.kalan <= 1 ? 1 : 2, 'kapanis', v.kapanis.kalan === 0 ? 'Ay bugün bitiyor: kapanış listesi eksik' : `Ay bitimine ${v.kapanis.kalan} gün: kapanış listesi eksik`, v.kapanis.eksik.map((d) => `${d.ad}: ${d.eksik.length} madde`).join(' · '), ['mevzuat', 'kapanis']);
    const bekleyen = []; const onayli = []; const avans = [];
    Object.entries(obj(v.masraf)).forEach(([sirket, m]) => {
      const f = dizi(obj(m).fisler); const n = f.filter((x) => x.durum === 'taslak' || x.durum === 'uyarili').length; const o = f.filter((x) => x.durum === 'onaylandi').length; if (n) bekleyen.push(`${sirket}: ${n}`); if (o) onayli.push(`${sirket}: ${o}`);
      dizi(obj(m).dosyalar).forEach((x) => { if (sayi(x.avans) > 0 && isoMu(x.bit) && x.bit < ek(b, -10) && x.durum !== 'muhasebelesti' && x.durum !== 'reddedildi') avans.push(`${sirket}: ${met(x.baslik, 40) || 'dosya'} (${para(x.avans)} TL, dönüş ${gunTr(x.bit)})`); });
    });
    if (avans.length) ekle(2, 'masraf', `${avans.length} seyahat avansı kapanmamış`, kisa(avans, 3), ['masraf', '']); if (bekleyen.length) ekle(2, 'masraf', 'Onay bekleyen masraf fişleri', kisa(bekleyen), ['masraf', '']); if (onayli.length) ekle(3, 'masraf', 'Onaylanmış, muhasebeleşmeyi bekleyen fişler', kisa(onayli), ['masraf', '']);
    const bv = dizi(v.basvurular); const bugunku = bv.filter((x) => x.tarih === b && x.asama !== 'ret'); const yarinki = bv.filter((x) => x.tarih === ek(b, 1) && x.asama !== 'ret'); const teklifte = bv.filter((x) => x.asama === 'teklif');
    if (bugunku.length) ekle(1, 'basvuru', `Bugün ${bugunku.length} görüşme / aşama tarihi`, kisa(bugunku.map((x) => `${met(x.sirket)}${x.pozisyon ? ` (${met(x.pozisyon, 40)})` : ''}`)), ['prova', 'basvuru']); if (yarinki.length) ekle(2, 'basvuru', `Yarın ${yarinki.length} görüşme / aşama tarihi`, kisa(yarinki.map((x) => met(x.sirket))), ['prova', 'basvuru']);
    if (teklifte.length) ekle(3, 'basvuru', `${teklifte.length} başvuru teklif aşamasında`, `${kisa(teklifte.map((x) => met(x.sirket)))}. Teklifleri "Teklif" sekmesinde karşılaştır.`, ['prova', 'teklif']);
    dizi(v.nakit).forEach((x) => { const o = x.r && x.r.ozet; const kim = x.ad && x.ad !== 'Genel' ? ` (${met(x.ad, 40)})` : ''; if (o && o.gunIci && isoMu(o.gunIci.tarih) && o.gunIci.tarih <= ek(b, 14)) ekle(2, 'nakit', `Gün içi nakit sıkışması${kim}: ${gunTr(o.gunIci.tarih)}`, `Ödemeler tahsilattan önce çıkarsa kasa ${para(-o.gunIci.tutar)} TL eksiye düşer; gün sonu ${para(o.gunIci.gunSonu)} TL.`, ['studyo', 'nakit']); if (!o || !o.dip || !(o.dip.tutar < 0)) return; const ilk = o.ilk || o.dip; const yakin = ilk.tarih <= ek(b, 14); ekle(yakin ? 1 : 2, 'nakit', `Nakit açığı${x.ad && x.ad !== 'Genel' ? ` (${met(x.ad, 40)})` : ''}: ${gunTr(ilk.tarih)}`, `Kasa ${ilk.hafta}. haftada eksiye düşüyor; en derin açık ${para(-o.dip.tutar)} TL (${gunTr(o.dip.tarih)}).`, ['studyo', 'nakit']); });
    if (Number(v.gelen) > 0) ekle(2, 'telefon', `Telefondan gelen ${v.gelen} belge işlenmeyi bekliyor`, 'Masraf → Telefondan Al sekmesinde.', ['masraf', 'telefon']);
    l.sort((x, y) => x.oncelik - y.oncelik); return { bugun: b, maddeler: l, acil: l.filter((x) => x.oncelik === 1).length };
  }
  const brifingMetni = (br) => (!br.maddeler.length ? 'Bugün dikkat isteyen bir iş görünmüyor.' : `${br.acil ? `${br.acil} acil iş var` : `${br.maddeler.length} iş var`}: ${br.maddeler.slice(0, 3).map((x) => x.baslik).join('; ')}${br.maddeler.length > 3 ? ` (+${br.maddeler.length - 3})` : ''}.`);
  return { TUR, KAT, DURUM, ORNEK, indeks, sirketler, cozumle, sor, yorum, brifing, brifingMetni, zamanBul };
}));

/* ============================================================ Arayüz ============================================================ */
if (typeof document !== 'undefined' && typeof store !== 'undefined' && window.MODUL && window.ASISTAN && window.TAKVIM && document.getElementById('studyoPanel')) (() => {
  const A = window.ASISTAN; const M = window.MODUL; const { el, dugme } = M; const T = window.TAKVIM; const O = window.FISORTAK; let kok = null; let son = null; let sonSoru = '';
  const nesne = (k) => { const v = store.get(k, null); return v && typeof v === 'object' ? v : {}; }; const pano = () => (typeof window.MUKELLEF_PANO === 'function' ? window.MUKELLEF_PANO() : null); const takvimAyar = () => ({ mukellef: 'kurum', berat: 'ay', ...nesne('takvimAyar') });
  // Mükellef tanımlıysa onların yükümlülükleri (durumlarıyla); değilse Vergi Takvimi sekmesindeki genel takvim
  const beyanlar = (an, p) => (p && p.mukellefler.length ? p.mukellefler.flatMap((x) => x.kalemler.map((k) => ({ sirket: x.m.ad, k }))) : T.liste(an, takvimAyar(), nesne('vergiUzatma')).map((k) => ({ sirket: '', k })));
  const kayitlar = (an = Date.now()) => A.indeks(store.data, { beyan: beyanlar(an, pano()) });
  function brifing(an = Date.now()) {
    const p = pano(); const K = window.KAPANISLISTE; let nakit = []; try { nakit = typeof window.NAKIT_OZET === 'function' ? window.NAKIT_OZET() : []; } catch { nakit = []; }
    return A.brifing({ an, pano: p, takvim: p && p.mukellefler.length ? [] : T.liste(an, takvimAyar(), nesne('vergiUzatma')), kapanis: K ? K.uyari(store.get('kapanisListesi', null), T.bugun(an)) : null, masraf: nesne('masraf'), basvurular: store.get('basvurular', null), nakit, gelen: typeof window.KOPRU_BEKLEYEN === 'function' ? window.KOPRU_BEKLEYEN() : 0 });
  }
  function sor(metin) { const m = String(metin || '').trim(); if (!m) return null; sonSoru = m.slice(0, 300); son = A.sor(sonSoru, kayitlar(), Date.now()); ciz(); return son; }
  // Brifing maddesinin bölümü: alt sekme tembel gruptaysa önce yüklenir
  function git(h) {
    const [panel, alt] = h; const p = M.PANEL[panel]; if (!p) return false;
    const ac = () => { if (alt) return M.ac(panel, alt); if ($(p[0]).style.display !== 'flex') $(p[1]).click(); M.ana(panel); return true; };
    if (alt && window.TEMBEL && !window.TEMBEL.altHazir(alt)) return window.TEMBEL.altIcin(alt).then(ac, () => showToast('Bölüm yüklenemedi.', 'err')); return ac();
  }
  function ciz() {
    if (!kok) return; kok.textContent = '';
    kok.append(el('div', 'hint', 'Kayıtların arasında soru sor: masraf fişleri (bütün şirketler), seyahat dosyaları, başvurular, teklifler, beyan yükümlülükleri, prova puanları ve görüşme soruları. Soru bu cihazda çözülür; hiçbir kayıt gönderilmez. Sesle: "Hey Copilot, asistana sor ..." ya da "bugün ne var".'));
    const f = el('div', 'row as-soru'); const i = el('input'); i.type = 'text'; i.className = 'esnek'; i.maxLength = 300; i.autocomplete = 'off'; i.placeholder = 'Örn. Kaya Tekstil kasım yemek giderleri toplamı'; i.value = sonSoru; i.setAttribute('aria-label', 'Asistana soru');
    // Enter: bölüm yeniden kurulur; imleç kutuda kalır, soru art arda daraltılabilir
    i.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (!sor(i.value)) return; const y = kok.querySelector('.as-soru input'); if (y) { y.focus({ preventScroll: true }); if (y.setSelectionRange) y.setSelectionRange(y.value.length, y.value.length); } }); f.append(i, dugme('Asistana Sor', 'primary', () => { const r = sor(i.value); return r ? r.anlasildi : showToast('Önce sorunu yaz.', 'info') && false; })); kok.append(f);
    const c = el('div', 'by-cip'); A.ORNEK.slice(0, 7).forEach((ad) => { const b = el('button', '', ad); b.type = 'button'; b.addEventListener('click', () => { sor(ad); }); c.append(b); }); kok.append(c);
    if (son) {
      const k = el('div', 'st-kart'); k.id = 'asistanSonuc'; k.setAttribute('aria-live', 'polite');
      if (!son.anlasildi) k.append(el('div', 'st-rozet bad', `⚠ ${son.mesaj}`), el('div', 'hint', 'Yukarıdaki örneklerden birine dokunabilirsin.'));
      else { k.append(el('div', 'st-alt', `Şöyle anladım: ${son.yorum}`), el('b', 'as-ozet', son.ozet)); if (son.atlanan) k.append(el('div', 'hint', son.atlanan)); if (son.tablo.satirlar.length) { k.append(M.tabloCiz(son.tablo)); if (son.kesik) k.append(el('div', 'hint', 'İlk 200 kayıt alındı; süzgeci daralt.')); k.append(dugme('Sonucu Excel’e Aktar (.xlsx)', 'teal', (e) => M.indir('xlsx-write', { ad: 'Asistan Sorgusu', sayfalar: [{ ...son.tablo, ad: 'Sonuç' }] }, e.currentTarget))); } }
      kok.append(k);
    }
    const br = brifing(); kok.append(el('div', 'st-alt', `Günlük brifing · ${O.gunTr(br.bugun)}`)); if (!br.maddeler.length) kok.append(el('div', 'st-rozet ok', '✓ Bugün dikkat isteyen bir iş görünmüyor.'));
    const g = el('div', 'tk-liste'); g.id = 'brifingListe'; br.maddeler.forEach((m) => { const a = el('article', `tk-kalem${m.oncelik === 1 ? ' tk-acil' : ''}`); const u = el('div', 'tk-ust'); u.append(el('b', '', m.baslik), el('span', 'ms-durum', m.oncelik === 1 ? 'Acil' : m.oncelik === 2 ? 'Yakında' : 'Bilgi')); a.append(u, el('div', 'hint', m.ayrinti), dugme('Bölüme Git', 'mini', () => git(m.git))); g.append(a); }); kok.append(g);
    const l = el('label', 'chk'); const h = el('input'); h.type = 'checkbox'; h.checked = store.get('brifingHatirlat', true) !== false; h.addEventListener('change', () => store.set('brifingHatirlat', !!h.checked)); l.append(h, ' Acil iş varsa günde bir kez hatırlat (dinleme sürerken hatırlatmaz)'); kok.append(l);
  }
  M.altSekme('studyo', 'asistan', 'Asistan', (k) => { kok = k; ciz(); }, ciz);
  /* ---------- Proaktif hatırlatma: günde bir kez, yalnız acil iş varsa; dinleme ya da canlı cevap sürerken asla ---------- */
  function hatirlat() {
    if (store.get('brifingHatirlat', true) === false || isListening || isStarting || liveRequestPending()) return false; const b = T.bugun(Date.now()); if (store.get('brifingGun', '') === b) return false;
    const br = brifing(); if (!br.acil) return false; store.set('brifingGun', b); return showToast(`Günlük brifing — ${A.brifingMetni(br)} Ayrıntı: Stüdyo → Asistan.`, 'info');
  }
  window.BRIFING_HATIRLAT = hatirlat; let tik = 0; setInterval(() => { if (++tik >= 3) hatirlat(); }, 60000); // ilk denetim açılıştan 3 dakika sonra (açılış bildirimleriyle çakışmaz), sonra dakikada bir: gün değişimini de yakalar
  window.ASISTAN_SOR = sor; window.ASISTAN_BRIFING = () => { const br = brifing(); ciz(); return { ...br, metin: A.brifingMetni(br) }; };
})();
