/* ============================================================
 * Copilot PRO — 0ms hazır cevap havuzu
 * Anahtarlar kelime başından eşleşir; "$" ile biten anahtarlar
 * kelime sonunda da sınırlanır ("why you$" → "why your team" eşleşmez).
 * İçeriği kendine göre düzenleyebilirsin; yapı: { id, directPrompt, keys[], tr, en }
 * ============================================================ */
'use strict';
window.POOL = [
  { id: 'intro', directPrompt: true, keys: ['kendinden bahset', 'kendinden bahsed', 'kendinizden bahsed', 'kendinizden bahset', 'kendinden kısaca', 'kendinizden kısaca', 'kendini tanıt', 'kendinizi tanıt', 'tanıtır mısın', 'tanıtır mısınız', 'tanıyabilir miyiz', 'seni tanıyalım', 'sizi tanıyalım', 'seni tanıyabilir', 'sizi tanıyabilir', 'özgeçmişinden bahset', 'özgeçmişinden bahsed', 'özgeçmişinizden bahs', 'tell me about yourself', 'tell us about yourself', 'a bit about yourself', 'a little about yourself', 'a little bit about yourself', 'introduce yourself', 'walk me through your resume', 'walk me through your cv', 'walk me through your background', 'tell me about your background', 'tell us about your background'],
    tr: 'Ben Ahmet Emre Taş, 25 yaşındayım. Anadolu Üniversitesi İşletme Yönetimi lisans mezunuyum; okulu çalışırken bitirdim. Toplam dört yıl muhasebe tecrübem var. Satguru\'da başladım, ardından Crowe\'da çalıştım. Son bir buçuk yıl KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim. Fatura kaydından beyannameye ve ay sonu kapanışa kadar işin içindeydim. SAP, Logo Tiger, Orka ve Luca kullandım, Excel\'i ileri düzeyde kullanıyorum.',
    en: 'I am Ahmet Emre Tas, 25, with a Business Administration degree completed while working full-time. I have four years of accounting experience at Satguru, Crowe, and KPMG. At KPMG I provided outsourced general accounting to Borusan Holding and its group companies. I have used SAP, Logo Tiger, Orka, Luca, and advanced Excel.' },
  // Birleşik soru ("Güçlü ve zayıf yönleriniz neler?", "strengths and weaknesses"): anahtarla değil,
  // NLP.isStrengthWeaknessQuestion kuralıyla ve tekil 'strength'/'weakness' kalemlerinden ÖNCE seçilir.
  { id: 'guclu_zayif', directPrompt: false, keys: [],
    tr: 'En güçlü yönüm disiplinli zaman yönetimi ve hata yakalama refleksim; üniversiteyi tam zamanlı çalışırken bitirdim, mali müşavirlik ofisini ve büyük bir holdingin muhasebesini birlikte gördüğüm için mutabakatlardaki vergi ve raporlama etkisini kapanıştan önce yakalıyorum. Gelişime açık yönüm, küçük mutabakat farklarını kusursuzlaştırmak için bazen fazla vakit ayırmam. Bunu önemlilik eşiği koyup önce yüksek tutarlı hesapları kapatarak, kalan kalemleri de zaman kutusu içinde tamamlayarak dengeliyorum.',
    en: 'My core strength is disciplined execution and catching reconciliation discrepancies early—I completed my degree while working full-time, and my mix of an accounting firm and a large holding\'s books helps me spot tax and reporting impacts before close. My development area is that I can spend extra time perfecting minor variances, so I now apply a materiality threshold, close high-impact accounts first, and time-box lower-risk items.' },
  { id: 'strength', directPrompt: false, keys: ['güçlü yön', 'en güçlü yön', 'artı yön', 'your strength', 'greatest strength', 'biggest strength'],
    tr: 'En güçlü yönüm disiplinli zaman yönetimi ve hata yakalama refleksim. Üniversiteyi tam zamanlı çalışırken bitirmem bunun kanıtı. Hem mali müşavirlik ofisini hem büyük bir holdingin muhasebesini gördüğüm için mizan ve mutabakatlardaki vergi/raporlama etkisini kapanıştan önce yakalayıp denetim düzeltme riskini azaltıyorum.',
    en: 'My core strengths are disciplined execution and catching reconciliation discrepancies early—proven by completing my degree while working full-time. Having worked both in an accounting firm and on a large holding\'s books, I spot tax and reporting impacts before close, reducing audit adjustments.' },
  { id: 'weakness', directPrompt: false, keys: ['zayıf yön', 'gelişime açık', 'geliştirmek istediğin', 'your weakness', 'greatest weakness', 'area of improvement'],
    tr: 'Bazen mutabakatlarda en küçük kalemi bile kusursuzlaştırmak için fazla vakit ayırabiliyorum. Bunu dengelemek için önemlilik eşiği koyup önce yüksek tutarlı hesapları kapatıyor, ardından kalan kalemleri zaman kutusu içinde tamamlıyorum.',
    en: 'I can occasionally spend extra time perfecting minor reconciliation variances. To balance this, I apply a materiality threshold—closing high-impact accounts first and time-boxing lower-risk items so month-end deadlines stay on track.' },
  { id: 'leave', directPrompt: false, keys: ['neden ayrıldın', 'neden ayrıldınız', 'ayrılma sebebi', 'neden çıktın', 'why did you leave', 'reason for leaving'],
    tr: 'Haziran 2026\'da KPMG\'den ayrıldım. Ücret ve zam politikası, üstlendiğim sorumlulukla örtüşmedi. Sorumlulukla karşılığın dengeli olduğu bir yerde devam etmek istiyorum.',
    en: 'I left KPMG in June 2026. The pay and raise policy did not match the responsibility I carried. I am looking for a role where the two are balanced.' },
  { id: 'fiveyear', directPrompt: false, keys: ['5 yıl sonra', 'beş yıl sonra', '5 yıl içinde', 'beş yıl içinde', 'kariyer hedef', 'nerede görüyorsun', 'nerede görüyorsunuz', 'five years', 'career goal'],
    tr: 'Önümüzdeki 3-5 yıl içinde finansal raporlama, vergi ve bütçe süreçlerine uçtan uca hakim, CFO ve yönetim ekibine karar aldıracak analizler sunan kıdemli bir finans uzmanı veya yönetici olmayı hedefliyorum.',
    en: 'Over the next 3 to 5 years, I aim to grow into a senior finance specialist or manager owning month-end close, tax, and reporting end-to-end while delivering decision-ready analyses to leadership.' },
  { id: 'hire', directPrompt: false, keys: ['neden seni', 'neden sizi', 'farkın ne', 'why should we hire', 'why you$'],
    tr: 'Hem mali müşavirlik ofisinde hem KPMG üzerinden Borusan grubunda genel muhasebe yaptım. SAP, Logo Tiger, Orka, Luca ve Excel bilgimle hızlı uyum sağlarım. Mutabakat ve kapanışta ekibin yükünü alırım.',
    en: 'I ran general accounting at Crowe and, through KPMG, for the Borusan group. With SAP, Logo Tiger, Orka, Luca, and strong Excel skills, I ramp up fast on month-end work.' },
  { id: 'salary', directPrompt: false, keys: ['maaş beklenti', 'ücret beklenti', 'salary expectation', 'compensation expectation'],
    tr: 'Benim için öncelikli olan pozisyonun kapsamı ve gelişim fırsatı. Piyasa koşullarını ve mevcut tecrübemi göz önünde bulundurarak şirketinizin bu rol için belirlediği bütçe aralığını dinlemek isterim.',
    en: 'My priority is the role scope and growth trajectory. Given my general accounting background, I would appreciate hearing the compensation range budgeted for this position.' }
];
