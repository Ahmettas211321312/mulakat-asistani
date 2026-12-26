/* ============================================================
 * Copilot PRO — Dil / soru algılama çekirdeği (saf fonksiyonlar)
 * Tarayıcıda window.NLP olarak, Node'da module.exports olarak yüklenir.
 * Hiçbir DOM / ağ / zamanlayıcı bağımlılığı yoktur → birim testlenebilir.
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NLP = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* ---------- Temel metin yardımcıları ---------- */
  const L = 'a-zçğıöşüâîû0-9';
  const NB = `(?:^|[^${L}])`;      // sol kelime sınırı (Türkçe harf duyarlı)
  const NA = `(?=$|[^${L}])`;      // sağ kelime sınırı
  const words = (alts, flags = 'i') => new RegExp(`${NB}(?:${alts})${NA}`, flags);

  // JS'de 'İ'.toLowerCase() → 'i̇' (birleşik nokta) olur; eşleşmeleri bozar
  function lower(s) {
    return String(s || '').replace(/İ/g, 'i').toLowerCase().replace(/̇/g, '');
  }

  const FOLD_MAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  function fold(s) {
    return lower(s).replace(/[çğıöşüâîû]/g, (c) => FOLD_MAP[c] || c);
  }

  function normalizeText(s) {
    return lower(s).replace(/[’']/g, '').replace(new RegExp(`[^${L}\\s]`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  }

  function countWords(s) {
    return String(s || '').trim().split(/\s+/).filter(Boolean).length;
  }

  function trimAtWordBoundary(str, maxLen) {
    str = String(str || '');
    if (str.length <= maxLen) return str;
    const cut = str.slice(-maxLen);
    const sp = cut.indexOf(' ');
    return sp > 0 ? cut.slice(sp + 1) : cut;
  }

  function splitSentences(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const parts = clean.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
    // Türkçe sıra sayısı ("2027 1. dönem", "3. çeyrek") cümle sonu değildir: rakam+nokta ve ardından küçük harf → birleştir
    const out = [];
    for (const p of parts) {
      const prev = out[out.length - 1];
      if (prev && /(?:^|\s)\d{1,3}\.$/.test(prev) && /^[a-zçğıöşü]/.test(p)) out[out.length - 1] = `${prev} ${p}`;
      else out.push(p);
    }
    return out;
  }

  /* ---------- Gürültü / selamlaşma / ses testi ---------- */
  const NOISE_ALTS = [
    'merhaba', 'selam', 'selamlar', 'hoş geldin', 'hoş geldiniz', 'hoşgeldiniz', 'günaydın', 'iyi günler', 'iyi akşamlar',
    'nasılsın', 'nasılsınız', 'teşekkürler', 'çok teşekkürler', 'teşekkür ederim', 'teşekkür ederiz', 'çok teşekkür ederim',
    'teşekkür ederim paylaştığın için', 'sağ ol', 'sağol', 'sağ olun', 'sağolun', 'rica ederim', 'anladım', 'anlaşıldı',
    'tamam', 'tamamdır', 'harika', 'süper', 'mükemmel', 'gayet güzel', 'çok güzel', 'güzel', 'peki', 'evet', 'hayır', 'aynen',
    'doğru', 'kesinlikle', 'olur', 'hı hı', 'hıhı', 'hmm', 'hm', 'ee', 'eee', 'şey', 'yani', 'okey', 'oldu', 'görüşmek üzere',
    'hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening', 'nice to meet you', 'great to meet you',
    'thank you', 'thanks', 'thank you so much', 'thanks a lot', 'thank you for sharing', 'thanks for sharing', 'okay', 'ok',
    'great', 'got it', 'good to know', 'makes sense', 'that makes sense', 'sounds good', 'all right', 'alright', 'perfect',
    'right', 'sure', 'yes', 'yeah', 'yep', 'no', 'nope', 'cool', 'nice', 'i see', 'mhm', 'uh huh', 'exactly', 'absolutely',
    'wonderful', 'awesome', 'excellent', 'interesting', 'fair enough', 'bye', 'see you', 'um', 'uh', 'so'
  ];
  const NOISE_START_RE = new RegExp(`^(?:${NOISE_ALTS.join('|')})`);
  const NOISE_GAP_RE = /[\s,.!?…]*/y;
  const NOISE_BY_CHAR = {}; // ilk harfe göre
  for (const a of NOISE_ALTS) (NOISE_BY_CHAR[a[0]] = NOISE_BY_CHAR[a[0]] || []).push(a);
  // Metin (küçük harf) yalnız dolgu sözlerinden ve noktalamadan mı oluşuyor? Söz başından söz başına ilerler ve her başa bir kez bakar:
  // süre, metnin uzunluğuyla doğru orantılıdır (geri izleyen tek desen "eee hmm eee…" dizisinde üstel uzuyordu).
  function onlyNoise(t) {
    if (!NOISE_START_RE.test(t)) return false; // soruların çoğu burada, tek bakışta elenir
    const starts = new Set([0]); // gezilirken büyür
    for (const at of starts) {
      for (const a of NOISE_BY_CHAR[t[at]] || []) {
        if (!t.startsWith(a, at)) continue;
        NOISE_GAP_RE.lastIndex = at + a.length;
        NOISE_GAP_RE.test(t);
        if (NOISE_GAP_RE.lastIndex === t.length) return true;
        starts.add(NOISE_GAP_RE.lastIndex);
      }
    }
    return false;
  }

  const AUDIO_CHECK_RE = /(sesim geliyor mu|sesim net mi|sesim iyi mi|beni duyabiliyor mus|beni duyuyor mus|beni duyabiliyor mu|ekranımı görebiliyor mus|ekranımı görüyor mus|ekranım görünüyor mu|görüntüm geliyor mu|kameram açık mı|can you hear me|can you see my screen|can you see me|is my audio|are you able to hear|am i audible|is my screen visible)/i;

  const SMALLTALK_CORE = "how are you(?: doing)?(?: today)?|how's it going|how is it going|how's your day|how was your (?:day|weekend|morning|week)|how have you been|where are you (?:joining|calling|dialing) (?:in )?from|nasıl gidiyor|nasılsın|nasılsınız|nasıl geçti hafta ?sonu|hafta ?sonun nasıl geçti|bugün nasılsın|bugün nasılsınız|nerelerdesiniz|nereden bağlanıyorsun|nereden bağlanıyorsunuz";
  const SMALLTALK_RE = new RegExp(`^(?:(?:hi|hello|hey|so|okay|ok|well|and|merhaba|selam|peki|evet)[\\s,]+)*(?:${SMALLTALK_CORE})(?:[\\s,]+(?:today|then|there|bugün|peki|ahmet|emre))*[\\s.!?…]*$`, 'i');

  // Kapalı liste, dolgu sözcüklerini tek başına soruya dönüştürmez.
  const shortQuestion = text => /^(?:peki bu|peki ya bu|bu ne|bu nedir|nas[iı]l i[şs]ler|nas[iı]l olur|nas[iı]l yani|why|and why|how so|what about this|how does it work)$/.test(
    lower(text || '').replace(/[,?.!…]+/g, ' ').trim().replace(/\s+/g, ' '));
  function isNoise(text) {
    if (shortQuestion(text)) return false;
    const t = lower(text).trim();
    if (!t || t.replace(/[^a-zçğıöşü0-9]/gi, '').length < 5) return true;
    if (onlyNoise(t) || SMALLTALK_RE.test(t)) return true;
    return AUDIO_CHECK_RE.test(t) && countWords(t) <= 9;
  }

  /* ---------- Soru sinyalleri ---------- */
  const TR_PARTICLE_RE = words('mı|mi|mu|mü|mısın|misin|musun|müsün|mısınız|misiniz|musunuz|müsünüz|mıydı|miydi|muydu|müydü|mıydın|miydin|muydun|müydün|mıyız|miyiz|muyuz|müyüz|mıdır|midir|mudur|müdür');

  const TR_PROMPT_RE = new RegExp([
    'kendinden bahset', 'kendinizden bahsed', 'kendini tanıt', 'kendinizi tanıt', 'bize .{0,40}anlat', 'kısaca anlat', 'biraz anlat',
    'biraz bahset', 'biraz aç', 'detaylandır', 'örnek ver', 'örneklendir', 'anlatsana', 'nasıl çözdün', 'nasıl yönettin',
    'nasıl ilerledin', 'nasıl yaptın', 'nasıl yaparsın', 'nasıl yapardın', 'nasıl hesaplan', 'nasıl yapılır', 'nasıl kaydedil',
    'nasıl muhasebeleştir', 'ne yaptın', 'ne yaparsın', 'ne yapardın', 'ne tür', 'ne gibi', 'ne zaman', 'ne kadar', 'ne demek',
    'ne anlama gelir', 'ne işe yarar', 'neden ayrıldın', 'neden ayrılmak', 'neden çıktın', 'neden seni', 'neden sizi', 'neden bizi',
    'neden bu pozisyon', 'nerede görüyorsun', 'nerede görüyorsunuz', 'maaş beklenti', 'ücret beklenti', 'farkı ne', 'farkları ne',
    'farkı nedir', 'temel farklar', 'nedir', 'nelerdir', 'hangi modül', 'hangi program', 'hangi araç', 'hangi ekip', 'hangi hesap',
    'kaç yıl', 'kaç kişi', 'kaç yıllık', 'kimlerle çalıştın', 'kimlerle koordin', 'sürecini anlat', 'tecrübeni anlat',
    'deneyimini anlat', 'tecrüben var', 'deneyimin var', 'anlatabilir', 'bahsedebilir', 'açıklayabilir', 'paylaşabilir',
    'söyleyebilir', 'verebilir', 'ne biliyorsun', 'ne biliyorsunuz', 'ne biliyor musun', 'neden bizimle', 'neden bizi', 'sorum şu', 'sorum su', 'şunu sormak istiyorum', 'size bir soru', 'sana bir soru'
  ].join('|'), 'i');

  const TR_IMPERATIVE_RE = words('anlat|anlatın|anlatır mısın|bahset|bahsedin|açıkla|açıklayın|örnekle|özetle|özetleyin|tarif et|tanımla|tanımlayın|karşılaştır|karşılaştırın|hesapla|hesaplayın|yorumla|yorumlayın');

  const TR_INDIRECT_RE = /(merak ediyorum|merak ettim|merak ediyoruz|öğrenmek isterim|öğrenmek istiyorum|öğrenmek isteriz|dinlemek isterim|dinlemek istiyorum|dinlemek isteriz|duymak isterim|duymak isteriz|bahsetmeni ister|bahsetmenizi ister|anlatmanı ister|anlatmanızı ister|anlatmanızı rica|bahsetmenizi rica|(?:den|dan|ten|tan) (?:biraz )?konuşalım|hakkında (?:biraz )?konuşalım|üzerine (?:biraz )?konuşalım|ne düşünüyorsun|ne düşünüyorsunuz|fikrin ne|fikriniz ne|görüşün ne|görüşünüz ne|yorumun ne|yorumunuz ne|nasıl bakıyorsun|nasıl bakıyorsunuz|nasıl değerlendirir|sence|sizce)/i;

  const TR_INTERROGATIVE_RE = words('neden|niçin|niye|nasıl|hangi|hangisi|hangileri|kimlerle|kimle|kim|kime|kimin|kaç|neler|nerede|nereden|nereye|ne zaman|ne kadar|ne gibi');

  // Soru işareti gelmese de (çok dilli ses modeli Türkçede "?" koymayabilir) edilgen/genel teknik sorular:
  // "Kıdem tazminatı karşılığı nasıl ayrılır", "Stopaj oranı kaçtır", "Yöntemler hangileridir"
  const TR_Q_COPULA_RE = words('kaçtır|kaçtir|kaçtı|hangileridir|hangisidir|ne demektir|nedir|nelerdir');
  // "hangi projede olursa olsun", "hangi şirkette çalışırsanız çalışın": soru kelimesinden SONRA şart eki → soru değil
  function trConcessiveAfterQ(t) {
    const m = TR_INTERROGATIVE_RE.exec(t);
    if (!m) return false;
    const after = t.slice(m.index + m[0].length);
    // şart (-sa/-se) ya da ad-fiil yan cümle ("kimin ne yaptığı", "nasıl yapılacağı") → gömülü soru kelimesi, soru değil
    return /(?:^|\s)[a-zçğıöşü]{2,}(?:sa|se)(?:nız|niz|n|k)?(?=\s|$)/.test(after) || /olursa olsun/.test(t)
      || /[a-zçğıöşü](?:dığ|diğ|duğ|düğ|tığ|tiğ|tuğ|tüğ|acağ|eceğ)[a-zçğıöşü]*/.test(after);
  }
  const TR_3RD_VERB_END_RE = /(?:ır|ir|ur|ür|ar|er|dır|dir|dur|dür|tır|tir|tur|tür)[.!…]*$/;
  const TR_2ND_PERSON_RE = new RegExp(
    `(?:${NB}(?:sen|siz|seni|sizi|sana|size|senin|sizin|sende|sizde|senden|sizden|kendin|kendiniz)${NA})` +
    `|(?:[${L}]{2,}(?:sın|sin|sun|sün|sınız|siniz|sunuz|sünüz|dın|din|dun|dün|tın|tin|tun|tün|dınız|diniz|dunuz|dünüz|yorsun|yorsunuz|acaksın|eceksin|abilir misin|ebilir misin|ın mı|in mi)${NA})`,
    'i');

  const TR_1ST_PLURAL_RE = new RegExp(
    `(?:${NB}(?:biz|bizim|bizde|bizi|bize|ekibimiz|ekibimizde|şirketimiz|şirketimizde|firmamız|firmamızda|departmanımız|departmanımızda)${NA})` +
    `|(?:[${L}]{2,}(?:ıyoruz|iyoruz|uyoruz|üyoruz|yoruz|acağız|eceğiz|ıyorduk|iyorduk|uyorduk|üyorduk)${NA})`,
    'i');

  const SELF_EXPLAIN_RE = /(ben size|size kısaca|kısaca bahsedeyim|şirketimizden bahsedeyim|pozisyondan bahsedeyim|ekibimizden bahsedeyim|anlatayım|bahsedeyim|açıklayayım|aktarayım|paylaşayım|söyleyeyim|özetleyeyim|örnek vermek gerekirse|bizim şirkette|bizim ekipte|biz burada|let me explain|let me tell you|let me walk you through|let me share|let me give you|i will explain|i'll explain|i'll tell you|i want to tell you|i'd like to tell you|let me start by|we are looking for|we're looking for|our team handles|in our company we|that's why we|the reason why we|as i mentioned|like i said)/i;

  const EN_FILLER_CLAUSES_RE = /\b(that's why|reason why|someone who|people who|team who|person who|anyone who|candidate who|role where|company where|when you join|once you join|if you join)\b/g;
  const EN_DIRECT_PROMPT_RE = /\b(tell me|tell us|walk me through|walk us through|talk me through|talk to me about|take me through|run me through|give me an example|give us an example|give an example|share a time|share an example|describe a|describe your|describe how|describe the|explain how|explain what|explain the|explain why|explain your|elaborate on|introduce yourself|talk about your|talk us through|what about|how about|define|compare)\b/;
  const EN_INDIRECT_RE = /\b(i'd (?:like|love) to (?:hear|know|understand|learn)|i would (?:like|love) to (?:hear|know|understand|learn)|i want to (?:hear|know|understand)|i'm (?:curious|interested) (?:about|to|how|in|what|why)|curious (?:about|how|what|why)|interested in hearing|i'm wondering|i was wondering|let's talk about your|let's discuss your|help me understand|what's your (?:take|view|approach|experience|opinion)|your thoughts on|thoughts on)\b/;
  const EN_FILLERS = '(?:(?:so|and|but|okay|ok|now|well|alright|also|then|um|uh|right|great|cool|perfect|next|lastly|finally)\\s*,?\\s+){0,3}';
  const EN_AUX = 'is|are|was|were|do|does|did|have|has|had|can|could|would|should|will|kind|type|sort|made|caused|happened|motivates|interests|tools|systems|steps|challenges|metrics|modules|reports|erp|part|role|impact|exactly|specifically';
  // Soru kelimesi cümle başında (ya da cümle sonundan sonra) — "...and who has SAP" gibi yan cümleler sayılmaz
  const EN_WH_START_RE = new RegExp(`(?:^|[.!?]\\s*)${EN_FILLERS}(?:what|why|how|when|where|who|whom|which|whose)(?:'s|'re|\\s+(?:${EN_AUX})\\b)`);
  const EN_WH_COMMA_RE = new RegExp(`[,;:]\\s*${EN_FILLERS}(?:what|why|how)(?:'s|\\s+(?:${EN_AUX})\\b)`);
  const EN_WH_YOU_RE = /\b(what|how|why|which|where|when)\s+(do|did|would|will|could|can|should|have|had|are|were)\s+(you|your)\b/;
  const EN_HOW_RE = new RegExp(`(?:^|[.!?,]\\s*)${EN_FILLERS}how\\s+(?:much|many|long|often|familiar|comfortable|confident|well)\\b`);
  const EN_AUX_RE = /^(?:(?:so|and|okay|ok|now|well|also|um|uh|then|alright|great)\s*,?\s+){0,3}(can|could|would|will|do|does|did|have|has|are|were|is|was|should|may|might)\s+(you|we|there|it|that|this|i)\b|[,.;:]\s+(can|could|would|will|do|does|did|have|has|are|were|is|was)\s+(you|we|there)\b/;
  const EN_2ND_RE = /\b(you|your|yours|yourself|you've|you're|you'd|you'll)\b/;
  const EN_1ST_PLURAL_RE = /\b(we|our|ours|us|we're|we've|we'll|we'd)\b/;
  // Ses modeli kesme işaretini düşürebilir ya da kıvrık yazabilir: "whats", "what s", "i d like", "what’s" → standart biçim
  function normalizeEnContractions(t) {
    return t.replace(/[’‘`´]/g, "'")
      .replace(/\b(what|how|who|where|when|why|that|there|here|it|let) ?s\b/g, "$1's")
      .replace(/\bi ?d (like|love|want|be)\b/g, "i'd $1")
      .replace(/\bi ?m (curious|interested|wondering|asking|trying|looking)\b/g, "i'm $1")
      .replace(/\b(you|we|they) ?re\b/g, "$1're")
      .replace(/\b(you|we|they|i) ?ve\b/g, "$1've")
      .replace(/\b(don|doesn|didn|haven|hasn|isn|aren|wasn|weren|can|couldn|wouldn|won|shouldn) ?t\b/g, "$1't");
  }
  // Ek EN istek/soru kalıpları (noktalama gelmese de): "Talk about a time…", "Is IFRS 16 relevant to your job",
  // "Why accounting", "Any questions for us"
  const EN_DIRECT_EXTRA_RE = /\b(talk about a time|talk about when|talk about how|talk me about|tell about your|share your|share with us|go through your|guide me through|guide us through|take us through|run us through|give (?:me|us) (?:an overview|a brief|a quick|a short)|could you share|can you share|would you share)\b/;
  const EN_AUX_YOUR_RE = new RegExp(`^${EN_FILLERS}(is|are|was|were|does|did|has|have|can|could|would|will|should)\\s+(?!(?:take|feel|let|keep)\\b)[^.!?]*\\b(you|your|yours|yourself)\\b`);
  const EN_SHORT_Q_RE = new RegExp(`^${EN_FILLERS}(?:why(?:\\s+not)?\\s+[a-z]|how come\\b|any (?:questions|thoughts|comments|concerns)\\b)`);
  const QUESTION_PREFACE_RE = /(my question is|my next question|the question is|i'd like to ask|i want to ask|i wanted to ask|one more question|next question|sorum şu|sorum su|bir sorum var|şunu sormak istiyorum|sormak istediğim)/i;

  // Etiket soruları: "..., değil mi?", "..., okay?" — kendi başına soru sayılmaz
  const TAG_RE = /[\s,]*(?:değil mi|tamam mı|olur mu|uygun mu|anlaşıldı mı|anlaşılır mı|öyle mi|okay|ok|right|alright|you know|sound good|sounds good|makes sense|yeah|is that ok|is that okay|fair)\s*[?.!]*\s*$/i;

  function hasSecondPerson(t) {
    return TR_2ND_PERSON_RE.test(t) || EN_2ND_RE.test(t);
  }

  function hasFirstPlural(t) {
    return TR_1ST_PLURAL_RE.test(t) || EN_1ST_PLURAL_RE.test(t);
  }

  /*
   * Puan ≥ Q_THRESHOLD → adaya yöneltilmiş soru/istek.
   * Pozitif sinyaller: ?, TR soru eki, istek kalıpları, dolaylı sorular, EN soru yapıları
   * Negatif sinyaller: kendini anlatma, "biz/our" ağırlıklı tasvir, soru işaretsiz uzun monolog
   */
  const Q_THRESHOLD = 3;

  function questionScore(text, _noTag = false, _strictTr = false) {
    const raw = String(text || '').trim();
    if (shortQuestion(raw)) return Q_THRESHOLD;
    if (!raw || isNoise(raw)) return -10;
    const t = lower(raw);
    const wc = countWords(t);

    if (!_noTag) {
      const m = t.match(TAG_RE);
      if (m && m.index > 0) {
        const rest = t.slice(0, m.index).trim();
        if (countWords(rest) >= 2) {
          const restScore = questionScore(rest, true, _strictTr);
          if (restScore >= Q_THRESHOLD) return restScore;
          if (hasSecondPerson(rest) && !SELF_EXPLAIN_RE.test(rest) && !hasFirstPlural(rest)) return Q_THRESHOLD;
          return Math.min(restScore, 1);
        }
      }
    }

    let s = 0;
    const endsQ = /\?\s*["”')]*\s*$/.test(t);
    const anyQ = t.includes('?');
    if (endsQ && wc >= 2) s += 4;
    else if (anyQ && wc >= 2) s += 3;

    if (TR_PARTICLE_RE.test(t) && wc >= 2) s += 3;
    if (TR_PROMPT_RE.test(t)) s += 3;
    else if (TR_IMPERATIVE_RE.test(t) && wc >= 2) s += 3;
    if (TR_INDIRECT_RE.test(t) && wc >= 2) s += 3;
    if (TR_INTERROGATIVE_RE.test(t) && wc >= 3) {
      if (TR_2ND_PERSON_RE.test(t) || /(?:^|\s)ne$/.test(t)) s += 3;
      // Soru kelimesi + 3. tekil (geniş zaman/edilgen/-dır) ile biten ana cümle, 1. çoğul yoksa → soru
      else if (!_strictTr && TR_3RD_VERB_END_RE.test(t) && !TR_1ST_PLURAL_RE.test(t) && !SELF_EXPLAIN_RE.test(t) && !trConcessiveAfterQ(t)) s += 3;
      else s += 1;
    }
    if (wc >= 2 && TR_Q_COPULA_RE.test(t) && !TR_INTERROGATIVE_RE.test(t) && !TR_PARTICLE_RE.test(t)) s += 3;

    const en = normalizeEnContractions(t).replace(EN_FILLER_CLAUSES_RE, ' ');
    if (wc >= 3 && (EN_DIRECT_PROMPT_RE.test(en) || EN_DIRECT_EXTRA_RE.test(en))) s += 3;
    else if (wc >= 4 && EN_AUX_YOUR_RE.test(en)) s += 3;
    else if (wc >= 2 && wc <= 8 && EN_SHORT_Q_RE.test(en)) s += /\bany (?:questions|thoughts|comments|concerns)\b/.test(en) ? 5 : 3; // "for us" (biz) cezası yemesin
    if (wc >= 4 && EN_INDIRECT_RE.test(en)) s += 3;
    if (wc >= 3 && (EN_WH_START_RE.test(en) || EN_WH_COMMA_RE.test(en) || EN_WH_YOU_RE.test(en) || EN_HOW_RE.test(en))) s += 3;
    if (wc >= 3 && EN_AUX_RE.test(en)) s += 3;
    if (QUESTION_PREFACE_RE.test(t) && wc >= 5) s += 2;

    if (s <= 0) return s;

    const second = hasSecondPerson(t);
    if (SELF_EXPLAIN_RE.test(t)) s -= 3;
    if (!second && hasFirstPlural(t) && !endsQ) s -= 2;
    if (wc > 35 && !anyQ) s -= Math.min(3, Math.floor((wc - 35) / 15) + 1);
    return s;
  }

  // Kavram tetikleyici (renderer/kavram.js): soru kalıbı olmasa da "örtülü sermaye", "peki Ar-Ge istisnası" sorudur
  const kavramApi = () => { try { return (typeof window !== 'undefined' && window.KAVRAM) || (typeof require === 'function' ? require('./kavram.js') : null); } catch { return null; } };
  function kavramSorusu(text) { const k = kavramApi(); return !!k && !isNoise(text) && k.kavramSorusu(text); }

  function isRealQuestion(text) {
    const raw = String(text || '').trim();
    if (!raw) return false;
    if (shortQuestion(raw) || kavramSorusu(raw)) return true;
    const t = lower(raw);
    // "Bizim şirkette SAP kullanıyoruz, sen hangi modülleri kullandın" → açıklama + soru: son yan cümleye bak
    if (SELF_EXPLAIN_RE.test(t) && !/\?/.test(t)) {
      const clauses = t.split(/[,;:]\s+|\s+(?:peki|ama|fakat|but|so|anyway|şimdi|now)\s+/).map((x) => x.trim()).filter(Boolean);
      const last = clauses[clauses.length - 1];
      if (!last || clauses.length < 2 || SELF_EXPLAIN_RE.test(last)) return false;
      return questionScore(last, false, true) >= Q_THRESHOLD; // açıklama sonrası yan cümlede gevşek TR kuralı yok
    }
    return questionScore(raw) >= Q_THRESHOLD;
  }

  /* ---------- Yarım cümle algılama ---------- */
  const TRAILING_INCOMPLETE = new Set([
    'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'about', 'from', 'by', 'as', 'into', 'like', 'and', 'or', 'but',
    'if', 'when', 'where', 'which', 'that', 'who', 'how', 'what', 'why', 'your', 'our', 'my', 'their', 'its', 'is', 'are', 'was',
    'because', 'so', 'also', 'then', 'um', 'uh', 'uhm', 'er', 'some', 'any', 'more', 'than', 'between', 'such', 'whether', 'you',
    'bir', 've', 'veya', 'ya', 'yada', 'ile', 'için', 'hakkında', 'gibi', 'olarak', 'kadar', 'önce', 'sonra', 'nasıl', 'neden',
    'hangi', 'ki', 'ama', 'fakat', 'çünkü', 'yani', 'hani', 'şey', 'eee', 'ıı', 'mesela', 'özellikle', 'ayrıca', 'peki', 'da', 'de',
    'en', 'daha', 'biraz', 'bu', 'şu', 'o', 'senin', 'sizin', 'bizim', 'ne'
  ]);
  const PREFACE_END_RE = /(my question is|the question is|i'd like to ask|i want to ask|sorum şu|sorum su|şunu sormak istiyorum|sormak istediğim şu|şöyle bir soru|bir soru sorayım)\s*[:,]?\s*$/i;

  // Ucu açık biten parça: konuşan nefes aldı, cümle sürüyor → isIncompleteUtterance'tan daha uzun beklenir
  const VERB_END_RE = /(?:yor(?:sun|sunuz|lar|um|uz)?|(?:d|t)[ıiuü](?:n|nız|niz|nuz|nüz|k|m|lar|ler)?|(?:s[ıiuü]n(?:[ıiuü]z)?)|(?:[ıiuü]r|ar|er)s[ıiuü]n(?:[ıiuü]z)?|m[ıiuü](?:s[ıiuü]n(?:[ıiuü]z)?|yd[ıiuü].*)?|var|yok|nedir|gerekir|lazım|olmalı)$/;
  const OPEN_TAIL_RE = /(?:^|\s)(?:hani|yani|şey|mesela|yoksa|ya da|veya|açıkçası|onu merak|bunu merak|hani şöyle|or|like|you know|i mean)$/;
  function isOpenEnded(text) {
    const t = lower(text).trim();
    if (!t || t.endsWith('?')) return false;
    const son = t.split(/[.!?…]\s+/).pop().replace(/[.,;:!…-]+$/, '').trim();
    if (!son) return false;
    if (OPEN_TAIL_RE.test(son)) return true;
    const ws = son.split(/\s+/);
    const m = son.match(/(?:^|\s)(?:nasıl|ne tür|ne gibi) bir((?:\s\S+){0,2})$/);      // "nasıl bir kariyer"
    if (m && !VERB_END_RE.test(ws[ws.length - 1])) return true;
    const y = son.match(/\syoksa((?:\s\S+){1,2})$/);                                    // "... mu yoksa daha çok"
    return !!y && !VERB_END_RE.test(ws[ws.length - 1]);
  }

  function isIncompleteUtterance(text) {
    if (shortQuestion(text)) return false;
    const t = lower(text).trim();
    if (!t || t.endsWith('?')) return false;
    if (isOpenEnded(t)) return true;
    if (/[,;:]$/.test(t) || t.endsWith('...') || t.endsWith('…') || t.endsWith('-')) return true;
    if (PREFACE_END_RE.test(t)) return true;
    const ka = kavramApi();
    if (ka && ka.kisaKavram && ka.kisaKavram(t)) return false; // "fgk ne": tamamlanmış kısa soru, bekletilmez
    const ws = t.split(/\s+/).filter(Boolean);
    if (ws.length < 3 && !kavramSorusu(t)) return true;
    const lastWord = ws[ws.length - 1].replace(/[.,;:!…]+$/, '');
    return TRAILING_INCOMPLETE.has(lastWord);
  }

  /* ---------- Soru çıkarma (monolog içinden) ---------- */
  const RHETORICAL_TAIL_START_RE = /^(?:because|since|the answer is|the reason is|well,? because|çünkü|zira|şöyle ki|cevabı|cevap şu|sebebi şu|nedeni şu|nedeni de)\b/i;

  // Soru sorulup hemen ardından görüşmecinin KENDİSİ cevaplıyorsa (retorik) true
  function isRhetoricalPair(qSentence, tail) {
    const tailWords = countWords(tail);
    if (!tailWords) return false;
    const tl = lower(tail);
    const qLower = lower(qSentence);
    return !hasSecondPerson(qLower) && (RHETORICAL_TAIL_START_RE.test(tl)
      || (tailWords > 8 && hasFirstPlural(tl) && !hasSecondPerson(tl))
      || (tailWords > 8 && EN_1ST_PLURAL_RE.test(qLower) && /\b(why|how) (do|did|would|should) we\b/.test(qLower)));
  }

  const MAX_QUESTION_CHARS = 450;

  /*
   * Son 3 cümle içinde en sondaki soruyu bulur:
   * - Ondan önceki (en fazla 5 cümle geriye) TÜM gerçek soru cümleleri sırasıyla
   *   eklenir → birleşik/çoklu sorular ("What ERP...? And how did you...?") tek parça döner;
   *   aradaki şirket/rol anlatımları (soru olmayan cümleler) elenir
   * - Sorudan sonra gelen kısa kuyruk / soruyu açan ikinci tekil kuyruk eklenir
   * - Görüşmeci soruyu sorup KENDİSİ cevaplıyorsa (retorik) o soru alınmaz
   * - Soru yoksa son cümle döner (çağıran taraf soru olmadığını görüp bağlama atar)
   */
  function extractCandidateQuestion(fullText) {
    const parts = splitSentences(fullText);
    if (!parts.length) return '';
    if (parts.length === 1) return parts[0];
    const last = parts.length - 1;

    let qi = -1;
    for (let i = last; i >= Math.max(0, last - 2); i--) {
      if (isRealQuestion(parts[i])) { qi = i; break; }
    }
    if (qi === -1) {
      const lastTwo = parts.slice(-2).join(' ');
      if (lastTwo.length <= 220 && isRealQuestion(lastTwo)) return lastTwo;
      return parts[last];
    }

    const tail = parts.slice(qi + 1).join(' ');
    const tailWords = countWords(tail);
    let end = qi;
    if (tailWords > 0) {
      if (isRhetoricalPair(parts[qi], tail)) return parts[last]; // soru zaten görüşmecinin kendisi tarafından cevaplandı
      const tl = lower(tail);
      if (tailWords <= 6 || (tailWords <= 28 && hasSecondPerson(tl) && !SELF_EXPLAIN_RE.test(tl))) end = last;
    }

    // Önceki gerçek sorular (birleşik soru) — sırası korunur, retorik olanlar ve anlatımlar elenir
    const earlier = [];
    let nextQ = qi;
    for (let j = qi - 1; j >= Math.max(0, qi - 5) && earlier.length < 2; j--) {
      if (!isRealQuestion(parts[j])) continue;
      const between = parts.slice(j + 1, nextQ).join(' ');
      if (!isRhetoricalPair(parts[j], between)) earlier.unshift(parts[j]);
      nextQ = j;
    }

    const core = parts.slice(qi, end + 1);
    let out = [...earlier, ...core].join(' ');
    while (out.length > MAX_QUESTION_CHARS && earlier.length) {
      earlier.shift(); // çok uzunsa en eski soru kısmından kırp
      out = [...earlier, ...core].join(' ');
    }
    if (out.length > MAX_QUESTION_CHARS) out = parts[qi];
    return out;
  }

  // Birden fazla soru cümlesi ya da virgül/"ve/and" ile bağlanmış birden fazla soru yan cümlesi
  const COMPOUND_SPLIT_RE = /[,;]\s+|\s+(?:and|also|plus|ve|ayrıca|peki|bir de)\s+(?=(?:what|how|why|which|when|where|who|can|could|would|do|does|did|have|has|are|were|is|will|hangi|nasıl|neden|niye|ne|kaç|kim|kimlerle|nerede)\b)/i;
  function isCompoundQuestion(text) {
    const sentences = splitSentences(text);
    if (sentences.filter((x) => isRealQuestion(x)).length >= 2) return true;
    for (const sentence of sentences) {
      const clauses = sentence.split(COMPOUND_SPLIT_RE).map((c) => c.trim()).filter((c) => countWords(c) >= 2);
      if (clauses.length >= 2 && clauses.filter((c) => questionScore(c) >= Q_THRESHOLD).length >= 2) return true;
    }
    return false;
  }

  /*
   * Panel görüşmesi: metindeki ayrı soruları sırasıyla verir (en çok 4). Soru olmayan anlatım elenir;
   * "And e-Ledger?" gibi kısa ek soru kendinden önceki soruyla birlikte ayrı madde sayılır.
   */
  function splitQuestions(text) {
    const out = [];
    const ekle = (s) => {
      const t = String(s || '').replace(/^[\s,;]+|[\s,;]+$/g, '');
      const k = normalizeText(t);
      if (k && !out.some((x) => normalizeText(x) === k)) out.push(t);
    };
    // "Kendinizden bahseder misiniz ve maaş beklentiniz nedir?": Türkçe soru eki + bağlaç iki ayrı sorudur
    const ayrik = String(text || '').replace(/((?:^|\s)(?:m[ıiuü]s[ıiuü]n[ıiuü]z|m[ıiuü]s[ıiuü]n|m[ıiuü]y[ıiuü]z|nedir|nelerdir))\s*,?\s+(?:ve|ayrıca|bir de|peki)\s+(?=\S)/gi, '$1? ');
    for (const sentence of splitSentences(ayrik)) {
      if (!isRealQuestion(sentence)) {
        if (out.length && isShortFollowUp(sentence)) ekle(sentence);
        continue;
      }
      const clauses = sentence.split(COMPOUND_SPLIT_RE).map((c) => c.trim()).filter((c) => countWords(c) >= 2)
        // "…, especially how you review the trial balance" ayrı soru değil, önceki parçanın açıklamasıdır
        .reduce((l, c) => { const AC = /(?:^|, )(?:especially|particularly|specifically|including|özellikle)\b/i; if (l.length && (AC.test(c.slice(0, 14)) || (AC.test(l[l.length - 1]) && !/^(?:and |also |ve |ayrıca )?(?:what|how|why|which|when|where|who|can|could|would|do|does|did|have|are|were|is|will|also|ayrıca|hangi|nasıl|neden|ne|kaç|kim)\b/i.test(c)))) l[l.length - 1] += `, ${c}`; else l.push(c); return l; }, []);
      if (clauses.length >= 2 && clauses.filter((c) => questionScore(c) >= Q_THRESHOLD).length >= 2) {
        // Soru olmayan parça ("ay sonunda, …") kendinden sonraki soruya eklenir
        let on = '';
        clauses.forEach((c) => { if (questionScore(c) >= Q_THRESHOLD) { ekle(on ? `${on}, ${c}` : c); on = ''; } else on = on ? `${on}, ${c}` : c; });
        if (on && out.length) out[out.length - 1] += `, ${on}`;
      } else ekle(sentence);
    }
    return out.slice(-4);
  }

  // Önceki tura atıf: "And what about VAT 2 there?", "Which clients were those?", "Orada bunu nasıl yaptınız?"
  const REF_EN_RE = /^(?:and|also|so|but|okay|ok|then)\b|\b(?:there|that|those|these|this|it|them|they|same|what about|how about|you mentioned|you said)\b/i;
  const REF_TR_RE = /(?:^|[\s,])(?:peki|ya|orada|orda|oradaki|bunu|bunun|bunlar\S*|onu|onun|onlar\S*|şunu|aynı|o süreç\S*|o şirket\S*|o firma\S*|bahsettiğiniz|dediğiniz|söylediğiniz)(?=$|[\s,.?!])/i;
  const isContextRef = (text) => { const t = lower(text).trim(); return REF_EN_RE.test(t) || REF_TR_RE.test(t) || isShortFollowUp(t); };

  /*
   * Deepgram konuşmacı etiketleri (diarize): aynı parçada iki mülakatçı konuştuysa sınırına noktalama koyar ki sorular birleşmesin.
   * 3 kelimeden kısa etiket sıçraması gürültü sayılır. Tek konuşmacıda '' döner (metin aynen kalır).
   */
  function speakerRuns(words) {
    const runs = [];
    const input = Array.isArray(words) ? words : [];
    const first = input.find(w => Number.isInteger(w?.speaker))?.speaker;
    for (const w of input) {
      const t = String(w?.punctuated_word || w?.word || '').trim();
      if (!t) continue;
      const last = runs[runs.length - 1];
      const speaker = Number.isInteger(w.speaker) ? w.speaker : last?.speaker ?? first ?? null;
      if (last && last.speaker === speaker) last.words.push(t);
      else runs.push({ speaker, words: [t] });
    }
    const noise = r => r.words.length < 3 && !shortQuestion(r.words.join(' ')) &&
      !isRealQuestion(r.words.join(' ')) && !kavramApi()?.kavramlar(r.words.join(' ')).length;
    const temiz = [];
    for (const r of runs) {
      const last = temiz[temiz.length - 1];
      if (last && (noise(r) || last.speaker === r.speaker)) last.words.push(...r.words);
      else temiz.push(r);
    }
    if (temiz.length > 1 && noise(temiz[0])) { temiz[1].words.unshift(...temiz[0].words); temiz.shift(); }
    return temiz;
  }
  function speakerText(words) {
    const runs = speakerRuns(words);
    if (runs.length < 2) return '';
    return runs.map((r) => {
      const t = r.words.join(' ').replace(/[\s,;:]+$/, '');
      return /[.?!…]$/.test(t) ? t : `${t}${isRealQuestion(t) ? '?' : '.'}`;
    }).join(' ');
  }

  // Numaralı cevap: { giris, maddeler: [{ no, metin }] }
  function parseNumbered(text) {
    const giris = []; const maddeler = [];
    String(text || '').split(/\n+|(?<=[.!?…])\s+(?=[1-4]\)\s)/).forEach((satir) => {
      const m = satir.match(/^\s*(?:•\s*)?([1-4])[).]\s+(.*)$/);
      if (m) maddeler.push({ no: Number(m[1]), metin: m[2].trim() });
      else if (!satir.trim()) { /* boş satır */ } else if (maddeler.length) maddeler[maddeler.length - 1].metin += ` ${satir.trim()}`;
      else giris.push(satir.trim());
    });
    return { giris: giris.join(' '), maddeler };
  }

  /* ---------- Takip soruları ---------- */
  const FOLLOWUP_START_RE = /^(and|also|so|but|why|how|what about|how about|like what|for example|such as|which one|ve|peki|ya|neden|niye|nasıl|hangi|hangisi|sonra|then|mesela|örneğin|ne gibi|kim|kimle|rakamla|somut)\b/i;

  const FOLLOWUP_BAD_END = new Set(['ve', 'and', 'or', 'but', 'ama', 'veya', 'then', 'sonra', 'so', 'yani', 'da', 'de', 'ki', 'the', 'a']);
  // "And why?", "Peki neden", "Ya Logo?" — önceki soruya bağlı kısa takip
  function isShortFollowUp(text) {
    if (shortQuestion(text)) return true;
    const t = lower(text).trim();
    if (!t) return false;
    const stripped = t.replace(/[?.!…,]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!stripped || onlyNoise(stripped)) return false;              // "Peki", "Okay great"
    const rem = stripped.replace(FOLLOWUP_START_RE, '').trim();
    if (rem && onlyNoise(rem)) return false;                         // "Ya anladım", "And okay"
    const wc = countWords(t);
    const endsQ = /\?\s*$/.test(t);
    if (wc > 5 || (wc > 3 && !endsQ)) return false;
    const lastWord = t.replace(/[?.!…,\s]+$/, '').split(/\s+/).pop();
    if (!endsQ && FOLLOWUP_BAD_END.has(lastWord)) return false;
    if (FOLLOWUP_START_RE.test(t)) return true;
    return wc <= 3 && endsQ;
  }

  /* ---------- Dil tespiti ---------- */
  const TR_WORDS_RE = /(?:^|[\s,.;:!?()'"-])(nedir|neden|nasil|hangi|kim|kimlerle|kac|anlat|bahset|bahseder|acikla|ornek|fark|farki|senin|sizin|sirket|muhasebe|vergi|finans|bilanco|mizan|gelir|gider|surec|tecrube|deneyim|hedef|beklenti|maas|var|yok|icin|ile|bir|bu|ne|mi|mu|misin|misiniz|musun|musunuz|neler|nelerdir|hata|mutabakat|kapanis|donem|peki|ve|da|de|olarak|gibi|daha|cok|kendinden|biraz|kisaca|yaptin|ettin|calistin|oldu|olur|tamam|evet)(?=$|[\s,.;:!?()'"-])/gi;
  const EN_WORDS_RE = /\b(the|and|for|that|this|with|from|your|you|we|our|they|their|are|was|were|have|has|had|do|does|did|can|could|would|should|will|what|why|how|when|where|who|whom|which|tell|describe|explain|walk|talk|give|share|define|compare|elaborate|specific|example|examples|instance|situation|error|mistake|caught|found|analysis|performed|impact|result|results|metrics|numbers|stakeholder|stakeholders|treasury|auditor|auditors|team|coordinate|coordinated|worked|handle|handled|manage|managed|month|close|closing|reconciliation|reconciliations|accrual|accruals|depreciation|exchange|rate|rates|revaluation|accounting|finance|audit|tax|balance|sheet|cash|flow|working|capital|company|experience|role|challenge|challenges|conflict|please|about|during|between|into|over|under|any|some|more|most|last|previous|current|process|steps|tools|budget|forecast|variance|invoice|vendor|payable|receivable|revenue|expense|is|it|of|to|in|me|my|about|time)\b/gi;

  function detectLang(text, hint = '', fallback = 'tr') {
    const clean = String(text || '').trim();
    if (!clean) return fallback;
    // Özel adlardaki Türkçe harf (NAZALİ, EPİAŞ) dil kanıtı değildir. Metin tek dili açıkça gösteriyorsa eski ipucu onu ezemez
    const icerik = clean.replace(/(^|[^a-zçğıöşü])(?:nazal[iİıI]|ep[iİ]aş|tü[iİ]k|te[iİ]aş|gl[iİ]|şişl[iİ])(?=$|[^a-zçğıöşü])/gi, '$1 ');
    const trVar = (icerik.match(/[ğüşıöçĞÜŞİÖÇ]/g) || []).length + (fold(icerik).match(TR_WORDS_RE) || []).length;
    const enVar = (lower(icerik).match(EN_WORDS_RE) || []).length;
    if (enVar && !trVar) return 'en';
    if (trVar && !enVar) return 'tr';
    let enScore = 0;
    let trScore = 0;
    const h = String(hint || '').toLowerCase();
    if (h.startsWith('en')) enScore += 3;
    else if (h.startsWith('tr')) trScore += 3;
    trScore += (icerik.match(/[ğüşıöçĞÜŞİÖÇ]/g) || []).length * 2;
    trScore += (fold(icerik).match(TR_WORDS_RE) || []).length * 2;
    enScore += (lower(clean).match(EN_WORDS_RE) || []).length * 2;
    if (enScore > trScore) return 'en';
    if (trScore > enScore) return 'tr';
    return fallback;
  }

  /* ---------- Soru tipi ---------- */
  const PROBING_RE = /(specific example|give me an example|tell me about a time|share a time|walk me through a time|error|mistake|caught|discrepancy|variance|who did you|which team|stakeholder|coordinate|coordination|treasury|auditor|impact|quantify|numbers|metrics|percentage|how much|how many|saved|reduced|prevented|analysis you|analiz yaptığın|hata yakaladığın|örnek ver|somut örnek|kimlerle çalıştın|hangi ekiplerle|paydaş|ne kadar tasarruf|etkisi ne oldu|nasıl çözdün|zor bir durum)/;
  function isProbingQuestion(text) {
    return PROBING_RE.test(lower(text));
  }

  const STAR_RE = /(örnek ver|somut örnek|bir durum|zor bir|hata yaptığın|hata yakaladığın|çatışma|anlaşmazlık|başardığın|krizi nasıl|nasıl çözdün|kimlerle|hangi ekiplerle|analiz yaptığın|baskı altında|yetişmeyen|tell me about a time|give me an example|specific example|describe a situation|share a time|challenging|conflict|mistake|error|caught|handled a difficult|who did you work with|stakeholder|coordinate|impact|quantify|analysis|under pressure|tight deadline|disagree)/;
  const TECH_RE = /(ufrs|tfrs|vuk|mizan|bilanço|gelir tablosu|nakit akış|ebitda|favök|kdv|stopaj|kurumlar|kkeg|amortisman|reeskont|enflasyon|maliyet|stok|fifo|konsolidasyon|kur farkı|mutabakat|sap|logo|luca|excel|denetim|tahakkuk|berat|e-defter|e-fatura|düşeyara|pivot|audit|tax|vat|ifrs|gaap|ledger|accrual|reconciliation|depreciation|working capital|cash flow|balance sheet|p&l|journal entry|fx|revaluation|exchange rate|vlookup|xlookup|pivot table|consolidation|intercompany|deferred tax|irsaliye|üçlü eşleştirme|3'lü eşleştirme|üç yönlü|fiyat farkı|miktar farkı|muhasebe kontrol|kap[a-zçğıöşü]?n[ıi][şs]|dönem sonu|credit note|debit note|three-way|three way|purchase order|goods receipt|month-end|month end)/;
  function detectQuestionType(text) {
    const t = lower(text);
    if (STAR_RE.test(t)) return 'star';
    if (TECH_RE.test(t)) return 'tech';
    return 'personal';
  }

  /* ---------- Havuz anahtar eşleşmesi ---------- */
  const WORD_CHAR_RE = /[a-zçğıöşü0-9]/i;
  function keyMatches(t, rawKey) {
    const strictEnd = rawKey.endsWith('$');
    const key = strictEnd ? rawKey.slice(0, -1) : rawKey;
    let idx = t.indexOf(key);
    while (idx !== -1) {
      const before = idx === 0 ? ' ' : t[idx - 1];
      const after = t[idx + key.length] || ' ';
      if (!WORD_CHAR_RE.test(before) && (!strictEnd || !WORD_CHAR_RE.test(after))) return true;
      idx = t.indexOf(key, idx + 1);
    }
    return false;
  }

  // Havuz eşleşmesi için normalize: küçük harf, kesme/noktalama temizliği
  function poolNorm(s) {
    return lower(s).replace(/[’'`´]/g, '').replace(new RegExp(`[^${L}\\s]`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  }

  // Birleşik "güçlü + zayıf yön" sorusu: iki yön birlikte soruluyorsa tekil 'strength'/'weakness'
  // kalemi tek yönü yanıtlar → tekiller hiç denenmez; aday hakkındaysa 'guclu_zayif' kalemi, değilse LLM.
  const SW_STRONG_RE = /(?:^| )(?:güçlü (?:yön|taraf|özellik|nokta)|artı (?:yön|taraf)|artılar|strengths?(?: |$)|strong (?:point|suit))/;
  const SW_WEAK_RE = /(?:^| )(?:zayıf (?:yön|taraf|özellik|nokta)|eksi (?:yön|taraf)|eksiler|gelişime açık|geliştirmek istediğin|geliştirmen gereken|weakness|weak (?:point|spot)|areas? (?:of|for) improvement|development areas?)/;
  const SW_CONJ_RE = /(?:^| )(?:(?:güçlü|artı) (?:ve|ile|ya da|veya|yahut) (?:(?:zayıf|eksi) (?:yön|taraf|özellik|nokta)|eksiler|gelişime açık)|(?:zayıf|eksi) (?:ve|ile|ya da|veya|yahut) (?:güçlü|artı) (?:yön|taraf|özellik|nokta))/;
  // Başka bir şeyin artısı/eksisi ("uzaktan çalışmanın artı ve eksi yönleri", "strengths and weaknesses of SAP")
  const SW_OTHER_TR_RE = /(?:^| )(?!(?:benim|senin|sizin|kendinin|kendinizin) )[a-zçğıöşü0-9]*n[ıiuü]n (?:en )?(?:güçlü|artı|zayıf|eksi)/;
  function isStrengthWeaknessQuestion(text) {
    const t = poolNorm(text);
    return !!t && (SW_CONJ_RE.test(t) || (SW_STRONG_RE.test(t) && SW_WEAK_RE.test(t)));
  }
  function isSelfStrengthWeakness(t) {
    if (/(?:strengths?|weakness(?:es)?) (?:of|in|for) (?!you)/.test(t) && !/(?:^| )your /.test(t)) return false;
    return !SW_OTHER_TR_RE.test(t);
  }

  // Uzun selamlama + soru ("Merhaba Ahmet, hoş geldin... kendinden bahseder misin?") de eşleşsin:
  // önce tüm metin, çok uzunsa son 2 cümle / son cümle denenir
  function findPoolItem(pool, text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const sentences = splitSentences(raw);
    const windows = [raw, sentences.slice(-2).join(' '), sentences[sentences.length - 1] || ''];
    for (const w of windows) {
      const t = poolNorm(w);
      if (!t || t.length > 220) continue;
      if (isProbingQuestion(t)) return null;
      const realQ = isRealQuestion(w) || isRealQuestion(raw);
      if (isStrengthWeaknessQuestion(t)) {
        const combo = isSelfStrengthWeakness(t) ? pool.find((i) => i.id === 'guclu_zayif') : null;
        return combo && (combo.directPrompt || realQ) ? combo : null;
      }
      for (const item of pool) {
        if (!item.directPrompt && !realQ) continue;
        if (item.keys.some((k) => keyMatches(t, poolNorm(k.replace(/\$$/, '')) + (k.endsWith('$') ? '$' : '')))) return item;
      }
      return null;
    }
    return null;
  }

  /* ---------- Şirket / motivasyon soruları (companyInfo bağlamı yalnızca bunlarda) ---------- */
  const COMPANY_Q_RE = new RegExp([
    // TR
    '(?:firmamız|firmamızı|firmamıza|şirketimiz|şirketimizi|şirketimize|kurumumuz|kurumumuzu|markamız|bizim hakkımızda|bizim hakkında|biz hakkında|hakkımızda)',
    '(?:hakkımızda|hakkında|bizim (?:şirket|firma)|bizi|bize|bizimle|bizde).{0,30}(?:ne biliyor|ne duydun|neler biliyor|bilgin var|araştırdın|araştırma yaptın)',
    'neden (?:bizimle|bizi|bizde|burada|bu şirket|bu firma|bu kurum|şirketimiz|firmamız)',
    '(?:bizi|şirketimizi|firmamızı|bu şirketi|bu firmayı) neden',
    '(?:bizimle|bizde|burada|ekibimizde|şirketimizde) (?:çalışmak|yer almak|olmak) (?:istiyorsun|istiyorsunuz|istemenin|isteme)',
    'bize (?:neden )?(?:katılmak|başvurdun|başvurmak)', 'neden başvurdun', 'neden başvurdunuz', 'bizi nereden', 'ilanı nereden',
    'bu pozisyona neden', 'neden bu pozisyon', 'neden bu rol', 'seni (?:bize|buraya) çeken', 'sizi (?:bize|buraya) çeken',
    // EN
    'what do you know about (?:us|our|the company|this company|[a-z]+ (?:company|group))', 'about (?:our|the) company',
    'why do you want to (?:work|join)', 'why (?:are you|would you be) interested in (?:this|our|the) (?:role|position|company|job)',
    'why (?:us|our company|this company|join us)\\b', 'why did you apply', 'what attracts you', 'what interests you about',
    'why (?:here|this role)\\b', 'how did you hear about us', 'what excites you about (?:this|our|the)'
  ].join('|'), 'i');

  function isCompanyQuestion(text) {
    return COMPANY_Q_RE.test(lower(text));
  }

  /* ---------- Deneyim sorusu algılama ---------- */
  function bankNorm(s) {
    return fold(poolNorm(s));
  }

  // Adayın kendi geçmiş deneyimine / iş yerine özel soru mu? (statik cevap verilmez → Gemini)
  const EXPERIENCE_TR_RE = /(yaptın|yaptınız|yaptığın|uyguladın|uyguladınız|uyguladığın|kullandın|kullandınız|kullandığın|hazırladın|hazırladığın|yönettin|yönettiğin|çözdün|çözdüğün|karşılaştın|karşılaştığın|yaşadın|yaşadığın|yaşadınız|kurdun|kurguladın|denetledin|raporladın|çalıştın|çalıştığın|çalıştığınız|çalışırken|görev yaptığın|deneyimin|deneyiminiz|deneyimlerin|tecrüben|tecrübeniz|tecrübelerin|önceki (?:iş|işin|işinde|şirket|görev|rol)|senin döneminde|ekibinde|ekibinizde|örnek ver|bir örnek|somut bir|bir durumu|bir kriz|başına geldi)/;
  const EXPERIENCE_EN_RE = /\b(did you|have you (?:ever )?(?:used|worked|implemented|handled|prepared|managed|led|done|been|had|dealt|faced|performed|run|set up|built)|your (?:experience|previous|last|current|past) |in your (?:previous|last|current|past) |tell me about a time|give me an example|walk me through a time|share an example|when you (?:were|worked)|at your (?:previous|last|current)|how you (?:handled|implemented|managed|applied|used|did|set up|built)|you (?:used|implemented|handled|worked on|prepared|managed) )/;
  const DEFAULT_EMPLOYERS = ['kpmg', 'crowe', 'satguru', 'borusan', 'deloitte', 'pwc', 'ernst young'];

  function isExperienceQuestion(text, employers = DEFAULT_EMPLOYERS) {
    const l = lower(text);
    if (EXPERIENCE_TR_RE.test(l) || EXPERIENCE_EN_RE.test(l)) return true;
    const t = bankNorm(text);
    return (employers || []).some((e) => {
      const n = bankNorm(e);
      return n && new RegExp(`(?:^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t);
    });
  }

  /* ---------- Benzerlik / rakam duyarlılığı / yankı ---------- */
  // Tek haneli rakamlar (1, 2, 3...) korunur: "KDV 1" ile "KDV 2" veya "TFRS 9" ile "TFRS 15" aynı sayılmaz
  function tokenSet(norm) {
    return new Set(String(norm || '').split(' ').filter((w) => w.length > 1 || /^\d$/.test(w)));
  }

  function extractNumbers(text) {
    return Array.from(new Set(String(text || '').match(/\d+/g) || [])).sort();
  }

  function sameNumbers(a, b) {
    const na = extractNumbers(a);
    const nb = extractNumbers(b);
    return na.length === nb.length && na.every((v, i) => v === nb[i]);
  }

  function jaccard(a, b) {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    a.forEach((t) => { if (b.has(t)) inter++; });
    return inter / (a.size + b.size - inter);
  }

  function contentTokens(text) {
    return fold(normalizeText(text)).split(' ').filter((w) => w.length >= 2);
  }

  /*
   * Yankı/sızıntı: metnin içerik kelimelerinin büyük kısmı diğer kanalda
   * kısa süre önce duyulduysa bu metin bir kopyadır.
   * recent: [{ tokens: string[], ts: number }]
   */
  function echoScore(text, recent, now, windowMs = 7000) {
    const toks = contentTokens(text);
    if (!toks.length || !Array.isArray(recent) || !recent.length) return 0;
    const pool = new Set();
    for (const r of recent) {
      if (now - r.ts <= windowMs) r.tokens.forEach((x) => pool.add(x));
    }
    if (!pool.size) return 0;
    let hit = 0;
    toks.forEach((x) => { if (pool.has(x)) hit++; });
    return hit / toks.length;
  }

  function isEcho(text, recent, now, windowMs = 7000) {
    const n = contentTokens(text).length;
    if (!n) return false;
    const sc = echoScore(text, recent, now, windowMs);
    if (n <= 2) return sc >= 1;           // çok kısa: birebir aynı olmalı
    if (n <= 5) return sc >= 0.75;
    return sc >= 0.6;
  }

  /* ---------- Bağlam getirme (BM25-lite, Türkçe kök kırpma) ---------- */
  const STOP = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'from', 'your', 'you', 'are', 'was', 'were', 'have', 'has', 'can',
    'could', 'would', 'what', 'why', 'how', 'when', 'where', 'who', 'which', 'about', 'tell', 'did', 'does', 'will', 'there', 'their',
    'they', 'them', 'some', 'any', 'into', 'over', 'then', 'than', 'also', 'just', 'like', 'very', 'more', 'most', 'give', 'example',
    'bir', 've', 'ile', 'icin', 'ama', 'nasil', 'neden', 'hangi', 'nedir', 'senin', 'sizin', 'olan', 'gibi', 'daha', 'bu', 'su', 'cok',
    'biraz', 'kisaca', 'anlat', 'bahset', 'misin', 'misiniz', 'musun', 'musunuz', 'olarak', 'kadar', 'sonra', 'once', 'peki', 'yani',
    'var', 'yok', 'ben', 'sen', 'biz', 'siz', 'onu', 'bunu', 'sunu', 'ornek', 'mi', 'mu', 'ne', 'de', 'da']);

  function stem(w) {
    return w.length > 6 ? w.slice(0, 6) : w;
  }

  function searchTerms(text) {
    return fold(normalizeText(text)).split(' ').filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);
  }

  // docs: dizi; textOf(doc) → metin. En alakalı k belgeyi (skor > minScore) döndürür.
  function rankDocs(query, docs, textOf, k = 2, minScore = 0.9) {
    const q = Array.from(new Set(searchTerms(query)));
    if (!q.length || !docs.length) return [];
    const docTerms = docs.map((d) => new Set(searchTerms(textOf(d))));
    const N = docs.length;
    const df = {};
    q.forEach((t) => { df[t] = docTerms.reduce((n, s) => n + (s.has(t) ? 1 : 0), 0); });
    return docs
      .map((d, i) => {
        let score = 0;
        q.forEach((t) => { if (docTerms[i].has(t)) score += Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5)); });
        return { d, score };
      })
      .filter((x) => x.score > minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .map((x) => x.d);
  }

  // Hızlı notlardan soruya en alakalı satırlar; "!" ile başlayan satırlar her zaman dahil
  function pickNoteLines(notes, query, maxLines = 4, maxChars = 450) {
    const lines = String(notes || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 2);
    if (!lines.length) return '';
    const pinned = lines.filter((l) => /^[!*]/.test(l)).slice(0, 2);
    const rest = lines.filter((l) => !/^[!*]/.test(l));
    const ranked = rankDocs(query, rest, (l) => l, Math.max(0, maxLines - pinned.length), 0.5);
    let out = '';
    for (const l of [...pinned, ...ranked]) {
      const line = l.replace(/^[!*]\s*/, '');
      if ((out + line).length > maxChars) break;
      out += (out ? '\n' : '') + line;
    }
    return out;
  }

  /* ---------- Akıllı Teleprompter biçimi, çipler & ses senkronu ---------- */
  // Kısaltmalar ("ör. 191", "A.Ş.", "Ltd. Şti.", "No. 1") ve sıra sayıları ("1. Hafta", "4. Ay") cümleyi bölmez
  const TP_ABBR_END_RE = /(?:^|[\s(])(?:ör|örn|vb|vs|bkz|yak|ort|md|mad|no|sn|dk|dr|prof|av|a\.ş|ltd|şti|tic|san|ith|ihr|e\.g|i\.e|etc|approx|mr|mrs|ms|inc|corp)\.$/i;
  const TP_ORDINAL_END_RE = /(?:^|[\s(])\d{1,2}\.$/;
  const TP_ORDINAL_NEXT_RE = /^(?:hafta|adım|ay|ayın|çeyrek|dönem|taksit|sınıf|grup|madde|kısım|bölüm|yıl|gün|week|step|quarter|month|instal?ment|part)\b/i;

  function splitTeleprompterSentences(text) {
    const src = String(text || '').replace(/\r/g, '').trim();
    if (!src) return [];
    const out = [];
    for (const rawLine of src.split(/\n+/)) {
      const line = rawLine.replace(/\s+/g, ' ').trim();
      if (!line) continue;
      let start = 0;
      const re = /([.!?…])\s+(?=["“(]?[A-ZÇĞİÖŞÜ0-9•])/g;
      let m;
      while ((m = re.exec(line))) {
        const punctEnd = m.index + 1;
        const left = line.slice(start, punctEnd).trim();
        const right = line.slice(m.index + m[0].length).trim();
        if (m[1] === '.') {
          if (TP_ABBR_END_RE.test(left)) continue;
          if (TP_ORDINAL_END_RE.test(left) && TP_ORDINAL_NEXT_RE.test(right)) continue;
        }
        if (left) out.push(left);
        start = m.index + m[0].length;
      }
      const tail = line.slice(start).trim();
      if (tail) out.push(tail);
    }
    return out;
  }

  function toTeleprompter(text) {
    return splitTeleprompterSentences(text).join('\n');
  }

  // Teleprompter görsel vurguları: 3 haneli TDHP kodları / SAP T-kodları ('code') ve kritik oran/tarih/süreler ('num').
  // "180 gün", "365 gün" gibi süreler hesap kodu değil süre ('num') olarak işaretlenir.
  const TP_TOKEN_RE = new RegExp([
    '\\b\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?\\s*(?:TL|USD|EUR)\\b',
    '\\b\\d{1,3}\\s+(?:gün\\w*|ay\\w*|yıl\\w*|hafta\\w*|dönem\\w*|taksit\\w*|adım\\w*)\\b',
    '%\\s?\\d+(?:[.,]\\d+)?|\\b\\d+(?:[.,]\\d+)?\\s?%',
    "\\b(?:10|14|17|25|26|28|30|31)'[ıiuüae]\\w*",
    '\\b\\d{1,2}\\s+(?:Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık)\\w*',
    '\\b\\d{2}\\.\\d{2}\\.\\d{4}\\b',
    '\\b(?:MIGO|MIRO|F110|FB50|FB60|FB70|FB08|FBL[135]N|FS10N|FAGL_FCV|AFAB|OB52|F-02|F-28|F-53|F\\.05|F\\.13)\\b',
    '\\b(?:[1-79]\\d{2}(?:\\s*→\\s*(?:[1-79]\\d{2}|[1-79]xx))+|[1-79]xx\\s*→\\s*[1-79]\\d{2}|[1-79]\\d{2}|[1-79]xx)\\b'
  ].join('|'), 'gi');

  const TP_CODE_RE = /^(?:MIGO|MIRO|F110|FB50|FB60|FB70|FB08|FBL[135]N|FS10N|FAGL_FCV|AFAB|OB52|F-02|F-28|F-53|F\.05|F\.13|[1-79]\d{2}(?:\s*→\s*(?:[1-79]\d{2}|[1-79]xx))*|[1-79]xx(?:\s*→\s*[1-79]\d{2})*)$/i;
  const TP_NOT_CODE_BEFORE_RE = /(?:(?:vuk|gvk|kvk|kdvk|ttk|mtvk|sgk)\s+(?:(?:m[üu]k\.?|ge[çc]ici)\s+)?(?:(?:md\.?|mad\.?|madde)\s+)?|(?:m[üu]k\.?\s*)?(?:md\.?|mad\.?|madde)\s+)(?:\d{1,3}(?:\/[a-z0-9]+)?(?:\s*[-–,]\s*|\s+ve\s+))*$/i;
  const TP_NOT_CODE_AFTER_RE = /^\s*(?:s[ıi]ra\s*no|say[ıi]l[ıi]|no\.?\s*lu|nolu|tl\b|usd\b|eur\b|euro\b|dolar\b|bin\b|milyon\b|ki[şs]i\w*|adet\w*|[şs]ube\w*|çal[ıi][şs]an\w*|kelime\w*|c[üu]mle\w*|token\w*|ms\b|sn\b)/i;

  function tokenizeHighlights(sentence) {
    const s = String(sentence || '');
    if (!s) return [];
    const out = [];
    const pushText = (t) => {
      if (!t) return;
      if (out.length && out[out.length - 1].type === 'text') out[out.length - 1].text += t;
      else out.push({ type: 'text', text: t });
    };
    let last = 0;
    TP_TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = TP_TOKEN_RE.exec(s))) {
      if (m.index > last) pushText(s.slice(last, m.index));
      const val = m[0];
      const isCode = TP_CODE_RE.test(val);
      const numericCode = isCode && /^[1-79]/.test(val) && !/→/.test(val);
      const before = s.slice(0, m.index);
      const after = s.slice(m.index + val.length);
      if (numericCode && (/\d[.,]$/.test(before) || /^[.,]\d{3}\b/.test(after) || TP_NOT_CODE_BEFORE_RE.test(before) || TP_NOT_CODE_AFTER_RE.test(after))) {
        pushText(val);
      } else {
        out.push({ type: isCode ? 'code' : 'num', text: val });
      }
      last = m.index + val.length;
    }
    if (last < s.length) pushText(s.slice(last));
    return out;
  }

  // Titreşimsiz (yalnızca kesinleşen konuşmada çağrılır, geriye ASLA gitmez) cümle ilerleme takibi
  function sentenceSyncTokens(text) {
    const wordsArr = contentTokens(text).filter((w) => !STOP.has(w));
    const nums = String(text || '').match(/\d+/g) || [];
    return Array.from(new Set([...wordsArr.map(stem), ...nums]));
  }

  function advanceReadSentence(sentences, spokenText, currentDoneIdx = -1) {
    if (!Array.isArray(sentences) || !sentences.length) return currentDoneIdx;
    const spokenSet = new Set(sentenceSyncTokens(spokenText));
    if (spokenSet.size < 2) return currentDoneIdx;
    let done = typeof currentDoneIdx === 'number' ? currentDoneIdx : -1;
    for (let look = 1; look <= 2; look++) {
      const idx = done + look;
      if (idx < 0 || idx >= sentences.length) break;
      const sToks = sentenceSyncTokens(sentences[idx]);
      if (!sToks.length) continue;
      let hits = 0;
      for (const t of sToks) if (spokenSet.has(t)) hits++;
      const minHits = sToks.length <= 3 ? 1 : 2;
      if (hits >= minHits && hits / sToks.length >= 0.4) {
        done = idx;
        look = 0; // ardışık cümle de tek nefeste okunduysa kontrol etmeye devam et
      }
    }
    return done;
  }

  function cleanResponseText(str) {
    return String(str || '')
      .replace(/\*\*/g, '')
      .replace(/__/g, '')
      .replace(/^#{1,4}\s+/gm, '')
      .replace(/^\s*[-*]\s+/gm, '• ')
      .trim();
  }

  /*
   * İş ilanından Deepgram'ın doğru yazması gereken terimler (SAP modülü/işlem kodu, ERP ve araç adları,
   * standart numaraları, sertifikalar, şirket adları). İlk geçiş sırası korunur; büyük/küçük harf
   * duyarsız tekilleştirilir. Sonuç en fazla `max` terim.
   */
  const JD_TOOL_TERMS = [
    'S/4HANA', 'SAP HANA', 'SAP Ariba', 'SAP Concur', 'SAP BPC', 'SAP BW', 'Oracle NetSuite', 'NetSuite', 'Oracle EBS', 'Oracle Fusion', 'Oracle',
    'Microsoft Dynamics', 'Dynamics 365', 'Business Central', 'Navision', 'Logo Tiger', 'Logo GO3', 'Logo', 'Netsis', 'Mikro', 'Luca', 'Eta', 'Zirve',
    'Paraşüt', 'Workday', 'Hyperion', 'OneStream', 'BlackLine', 'Coupa', 'Power BI', 'Tableau', 'Qlik', 'Alteryx', 'Power Query', 'Power Pivot',
    'VBA', 'SQL', 'Python', 'XLOOKUP', 'VLOOKUP', 'Pivot', 'Excel', 'e-Defter', 'e-Fatura', 'e-Arşiv', 'MUHSGK', 'BA-BS', 'KDV', 'KKEG',
    'transfer fiyatlandırması', 'transfer pricing', 'konsolidasyon', 'consolidation', 'intercompany', 'FP&A', 'controlling', 'treasury',
    'US GAAP', 'SOX', 'ICFR', 'BOBİ FRS', 'TTK', 'VUK', 'SPK', 'BDDK', 'KGK',
    'SMMM', 'YMM', 'CPA', 'ACCA', 'CIA', 'CISA', 'CMA', 'CFA', 'Big Four', 'Big 4'
  ];
  const JD_STOP_UPPER = new Set(['VE', 'İLE', 'ILE', 'THE', 'AND', 'FOR', 'CV', 'İK', 'IK', 'HR', 'TR', 'EN', 'VEYA', 'OR', 'BU', 'BİR', 'DE', 'DA',
    'TL', 'USD', 'EUR', 'MS', 'OFFICE', 'İŞ', 'IS', 'TAM', 'YIL', 'ERP', 'KPI', 'NOT', 'ALL', 'NEW', 'OUR', 'YOU', 'WITH', 'ARE', 'WILL']);
  function escRe(t) { return t.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }
  function extractJdTerms(text, max = 20) {
    const src = String(text || '').slice(0, 6000);
    if (!src.trim()) return [];
    const found = []; // { term, at }
    const add = (term, at) => { const t = String(term || '').replace(/\s+/g, ' ').trim(); if (t.length >= 2 && t.length <= 40) found.push({ term: t, at }); };
    let m;
    // SAP modülleri: "SAP FI", "SAP FI/CO", "SAP FICO", "SAP MM" ...
    const sapRe = /\bSAP\s*[-–]?\s*(FI\s*\/\s*CO|FICO|FI|CO|MM|SD|PP|PS|PM|QM|HCM|TRM|BW|BPC|S\/4\s?HANA)\b/gi;
    while ((m = sapRe.exec(src))) add('SAP ' + m[1].replace(/\s+/g, '').toUpperCase().replace('S/4HANA', 'S/4HANA'), m.index);
    if (/\bSAP\b/.test(src)) add('SAP', src.search(/\bSAP\b/));
    // SAP işlem kodları: FB50, F-02, FBL3N, MIRO, KSB1 ...
    const tcodeRe = /\b(F-\d{2}|F[A-Z]{1,3}\d{1,2}[A-Z]?|MIRO|MIGO|ME2[1-9]N?|KSB1|KE30|KP06|OB52|AFAB|S_ALR_\d{8})\b/g;
    while ((m = tcodeRe.exec(src))) add(m[1], m.index);
    // Standartlar: IFRS 16, TFRS 15, UFRS 9, IAS 36, TMS 36, TFRS (numarasız)
    const stdRe = /\b(IFRS|TFRS|UFRS|IAS|TMS|TAS)\s?-?\s?(\d{1,2})\b/gi;
    while ((m = stdRe.exec(src))) add(`${m[1].toUpperCase()} ${m[2]}`, m.index);
    const stdBare = /\b(IFRS|TFRS|UFRS)\b/g;
    while ((m = stdBare.exec(src))) add(m[1], m.index);
    // Araç / ERP / mevzuat / sertifika sözlüğü (kelime sınırıyla, büyük/küçük harf duyarsız)
    for (const term of JD_TOOL_TERMS) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(term)}(?=$|[^\\p{L}\\p{N}])`, 'iu');
      const r = re.exec(src);
      if (r) add(term, r.index + r[1].length);
    }
    // Şirket adları: "Arçelik A.Ş." → Arçelik, "Koç Holding", "Anadolu Grubu"
    const coRe = /((?:[A-ZÇĞİÖŞÜ][\p{L}&'’.-]*\s+){0,2}[A-ZÇĞİÖŞÜ][\p{L}&'’.-]*)\s+(A\.\s?Ş\.?|AŞ|Holding|Grubu|Group|Ltd\.?\s*Şti\.?)(?=$|[^\p{L}])/gu;
    while ((m = coRe.exec(src))) {
      const name = m[1].replace(/^(?:Biz|Şirketimiz|Firmamız|Merkezi|Olarak)\s+/i, '').trim();
      if (!name) continue;
      add(/^(Holding|Grubu|Group)$/i.test(m[2]) ? `${name} ${m[2]}` : name, m.index);
    }
    // İlandaki diğer büyük harf kısaltmaları (3-8 harf/rakam): MUHSGK, KDV2, ...
    const upRe = /(^|[^\p{L}\p{N}])([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ0-9&]{2,7})(?=$|[^\p{L}\p{N}])/gu;
    // Büyük harfli başlık kelimeleri (GENEL, BAŞVURU) kısaltma değildir: kısaltmalarda sesli harf azdır
    const acronymLike = (w) => /\d|&/.test(w) || (w.match(/[AEIİOÖUÜ]/g) || []).length / w.length <= 0.34;
    while ((m = upRe.exec(src))) if (!JD_STOP_UPPER.has(m[2]) && acronymLike(m[2])) add(m[2], m.index + m[1].length);
    found.sort((a, b) => a.at - b.at);
    // "SAP FI/CO" varken "SAP", "IFRS 16" varken "IFRS", "Oracle NetSuite" varken "Oracle" eklenmez
    const all = Array.from(new Set(found.map((f) => lower(f.term))));
    const covered = (k) => all.some((o) => o !== k && o.length > k.length &&
      new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(k)}($|[^\\p{L}\\p{N}])`, 'u').test(o));
    const seen = new Set();
    const out = [];
    for (const f of found) {
      const k = lower(f.term);
      if (seen.has(k) || covered(k)) continue;
      seen.add(k);
      out.push(f.term);
      if (out.length >= max) break;
    }
    return out;
  }

  return {
    lower, fold, normalizeText, countWords, trimAtWordBoundary, splitSentences, cleanResponseText,
    isNoise, questionScore, isRealQuestion, Q_THRESHOLD, isOpenEnded, isIncompleteUtterance, extractCandidateQuestion, splitQuestions, isContextRef, speakerRuns, speakerText, parseNumbered, isCompoundQuestion,
    shortQuestion, isShortFollowUp, FOLLOWUP_START_RE, detectLang, isProbingQuestion, detectQuestionType, keyMatches, findPoolItem,
    tokenSet, extractNumbers, sameNumbers, jaccard, contentTokens, echoScore, isEcho, isCompanyQuestion, poolNorm, isStrengthWeaknessQuestion,
    isExperienceQuestion, searchTerms, rankDocs, pickNoteLines,
    splitTeleprompterSentences, toTeleprompter, tokenizeHighlights, advanceReadSentence,
    hasSecondPerson, hasFirstPlural, extractJdTerms
  };
});
