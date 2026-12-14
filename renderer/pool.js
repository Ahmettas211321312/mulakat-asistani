/* ============================================================
 * Copilot PRO — 0ms hazır cevap havuzu
 * Anahtarlar kelime başından eşleşir; "$" ile biten anahtarlar
 * kelime sonunda da sınırlanır ("why you$" → "why your team" eşleşmez).
 * İçeriği kendine göre düzenleyebilirsin; yapı: { id, directPrompt, keys[], tr, en }
 * ============================================================ */
'use strict';
window.POOL = [
  { id: 'intro', directPrompt: true, keys: ['kendinden bahset', 'kendinden bahsed', 'kendinizden bahsed', 'kendinizden bahset', 'kendinden kısaca', 'kendinizden kısaca', 'kendini tanıt', 'kendinizi tanıt', 'tanıtır mısın', 'tanıtır mısınız', 'tanıyabilir miyiz', 'seni tanıyalım', 'sizi tanıyalım', 'seni tanıyabilir', 'sizi tanıyabilir', 'özgeçmişinden bahset', 'özgeçmişinden bahsed', 'özgeçmişinizden bahs', 'tell me about yourself', 'tell us about yourself', 'a bit about yourself', 'a little about yourself', 'a little bit about yourself', 'introduce yourself', 'walk me through your resume', 'walk me through your cv', 'walk me through your background', 'tell me about your background', 'tell us about your background'],
    tr: 'Ben Ahmet Emre Taş, 25 yaşındayım. Anadolu Üniversitesi İşletme Yönetimi mezunuyum; lisansımı çalışırken tamamladım. KPMG, Crowe, Satguru ve Borusan Holding grup şirketlerinde muhasebe, vergi uyumu, dönem sonu kapanış ve denetim süreçlerinde aktif rol aldım. SAP FI/MM, Logo, Luca ve ileri Excel kullanarak mutabakat, hazine ve denetçi koordinasyonunu uçtan uca yürütüyorum.',
    en: 'I am Ahmet Emre Tas, 25, with a Business Administration degree completed while working full-time. I built hands-on experience in accounting, tax compliance, month-end close, and audit at KPMG, Crowe, Satguru, and Borusan Holding group companies using SAP FI/MM, Logo, Luca, and advanced Excel—coordinating closely with treasury, AP/AR, and external auditors.' },
  // Birleşik soru ("Güçlü ve zayıf yönleriniz neler?", "strengths and weaknesses"): anahtarla değil,
  // NLP.isStrengthWeaknessQuestion kuralıyla ve tekil 'strength'/'weakness' kalemlerinden ÖNCE seçilir.
  { id: 'guclu_zayif', directPrompt: false, keys: [],
    tr: 'En güçlü yönüm disiplinli zaman yönetimi ve hata yakalama refleksim; üniversiteyi tam zamanlı çalışırken bitirdim, denetim ve kurumsal muhasebeyi birlikte gördüğüm için mutabakatlardaki vergi ve raporlama etkisini kapanıştan önce yakalıyorum. Gelişime açık yönüm, küçük mutabakat farklarını kusursuzlaştırmak için bazen fazla vakit ayırmam. Bunu önemlilik eşiği koyup önce yüksek tutarlı hesapları kapatarak, kalan kalemleri de zaman kutusu içinde tamamlayarak dengeliyorum.',
    en: 'My core strength is disciplined execution and catching reconciliation discrepancies early—I completed my degree while working full-time, and my mix of Big4 audit and corporate accounting helps me spot tax and reporting impacts before close. My development area is that I can spend extra time perfecting minor variances, so I now apply a materiality threshold, close high-impact accounts first, and time-box lower-risk items.' },
  { id: 'strength', directPrompt: false, keys: ['güçlü yön', 'en güçlü yön', 'artı yön', 'your strength', 'greatest strength', 'biggest strength'],
    tr: 'En güçlü yönüm disiplinli zaman yönetimi ve hata yakalama refleksim. Üniversiteyi tam zamanlı çalışırken bitirmem bunun kanıtı. Hem denetim hem kurumsal muhasebe gördüğüm için mizan ve mutabakatlardaki vergi/raporlama etkisini kapanıştan önce yakalayıp denetim düzeltme riskini azaltıyorum.',
    en: 'My core strengths are disciplined execution and catching reconciliation discrepancies early—proven by completing my degree while working full-time. Having worked in both Big4 audit and corporate accounting, I spot tax and reporting impacts before close, reducing audit adjustments.' },
  { id: 'weakness', directPrompt: false, keys: ['zayıf yön', 'gelişime açık', 'geliştirmek istediğin', 'your weakness', 'greatest weakness', 'area of improvement'],
    tr: 'Bazen mutabakatlarda en küçük kalemi bile kusursuzlaştırmak için fazla vakit ayırabiliyorum. Bunu dengelemek için önemlilik (materiality) eşiği koyup önce yüksek tutarlı hesapları kapatıyor, ardından kalan kalemleri zaman kutusu içinde tamamlıyorum.',
    en: 'I can occasionally spend extra time perfecting minor reconciliation variances. To balance this, I apply a materiality threshold—closing high-impact accounts first and time-boxing lower-risk items so month-end deadlines stay on track.' },
  { id: 'leave', directPrompt: false, keys: ['neden ayrıldın', 'neden ayrıldınız', 'ayrılma sebebi', 'neden çıktın', 'why did you leave', 'reason for leaving'],
    tr: 'Önceki rolümde muhasebe ve uyum süreçlerinde güçlü bir temel edindim. Haziran ayında kendi kariyer hedefim doğrultusunda, finansal raporlama, analiz ve karar desteği tarafında daha fazla sorumluluk alabileceğim bir yapıya geçmek için ayrıldım.',
    en: 'I built strong hands-on foundations in accounting and tax compliance in my previous role. I left in June to step into a role with greater ownership over financial reporting, variance analysis, and cross-functional close coordination.' },
  { id: 'fiveyear', directPrompt: false, keys: ['5 yıl', 'beş yıl', 'kariyer hedef', 'nerede görüyorsun', 'nerede görüyorsunuz', 'five years', 'career goal'],
    tr: 'Önümüzdeki 3-5 yıl içinde finansal raporlama, vergi ve bütçe süreçlerine uçtan uca hakim, CFO ve yönetim ekibine karar aldıracak analizler sunan kıdemli bir finans uzmanı veya yönetici olmayı hedefliyorum.',
    en: 'Over the next 3 to 5 years, I aim to grow into a senior finance specialist or manager owning month-end close, tax, and reporting end-to-end while delivering decision-ready analyses to leadership.' },
  { id: 'hire', directPrompt: false, keys: ['neden seni', 'neden sizi', 'farkın ne', 'why should we hire', 'why you$'],
    tr: 'KPMG ve Crowe’daki denetim disiplinini Borusan grubundaki kurumsal operasyonla birleştiriyorum. SAP FI/MM, Logo, Luca ve ileri Excel hakimiyetimle hızlı adapte olur, mutabakat ve kapanış takviminde ilk günden ekibin yükünü hafifletirim.',
    en: 'I combine audit rigor from KPMG (Big4) and Crowe with corporate accounting operations at Borusan. With SAP FI/MM, Logo, Luca, and advanced Excel fluency, I ramp up fast and strengthen month-end controls from day one.' },
  { id: 'salary', directPrompt: false, keys: ['maaş beklenti', 'ücret beklenti', 'salary expectation', 'compensation expectation'],
    tr: 'Benim için öncelikli olan pozisyonun kapsamı ve gelişim fırsatı. Piyasa koşullarını ve mevcut tecrübemi göz önünde bulundurarak şirketinizin bu rol için belirlediği bütçe aralığını dinlemek isterim.',
    en: 'My priority is the role scope and growth trajectory. Given my audit and corporate accounting background, I would appreciate hearing the compensation range budgeted for this position.' }
];
