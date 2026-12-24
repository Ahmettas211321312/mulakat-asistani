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
    en: 'I am Ahmet Emre Tas, and I am 25 years old. I have a bachelor\'s degree in Business Administration. I have four years of accounting experience. I worked at Satguru, Crowe and KPMG. Through KPMG, I served Borusan Holding and its group companies. I have used SAP, Logo Tiger, Orka, Luca and Excel.' },
  // Birleşik soru ("Güçlü ve zayıf yönleriniz neler?", "strengths and weaknesses"): anahtarla değil,
  // NLP.isStrengthWeaknessQuestion kuralıyla ve tekil 'strength'/'weakness' kalemlerinden ÖNCE seçilir.
  { id: 'guclu_zayif', directPrompt: false, keys: [],
    tr: 'En güçlü yönüm disiplinli zaman yönetimi ve hata yakalama refleksim; üniversiteyi tam zamanlı çalışırken bitirdim, mali müşavirlik ofisini ve büyük bir holdingin muhasebesini birlikte gördüğüm için mutabakatlardaki vergi ve raporlama etkisini kapanıştan önce yakalıyorum. Gelişime açık yönüm, küçük mutabakat farklarını kusursuzlaştırmak için bazen fazla vakit ayırmam. Bunu önemlilik eşiği koyup önce yüksek tutarlı hesapları kapatarak, kalan kalemleri de zaman kutusu içinde tamamlayarak dengeliyorum.',
    en: 'My strength is finding differences early in reconciliations. I also finished my degree while working full time, so I manage time well. My development area is spending too much time on small differences. Now I close the large accounts first. Then I give the small items a fixed time.' },
  { id: 'strength', directPrompt: false, keys: ['güçlü yön', 'en güçlü yön', 'artı yön', 'your strength', 'greatest strength', 'biggest strength'],
    tr: 'En güçlü yönüm disiplinli zaman yönetimi ve hata yakalama refleksim. Üniversiteyi tam zamanlı çalışırken bitirmem bunun kanıtı. Hem mali müşavirlik ofisini hem büyük bir holdingin muhasebesini gördüğüm için mizan ve mutabakatlardaki vergi/raporlama etkisini kapanıştan önce yakalayıp denetim düzeltme riskini azaltıyorum.',
    en: 'My main strength is finding differences early in reconciliations. I also manage my time well. I finished my degree while working full time. I have seen both an accounting office and a large holding\'s books. This helps me find tax errors before closing.' },
  { id: 'weakness', directPrompt: false, keys: ['zayıf yön', 'gelişime açık', 'geliştirmek istediğin', 'your weakness', 'greatest weakness', 'area of improvement'],
    tr: 'Bazen mutabakatlarda en küçük kalemi bile kusursuzlaştırmak için fazla vakit ayırabiliyorum. Bunu dengelemek için önemlilik eşiği koyup önce yüksek tutarlı hesapları kapatıyor, ardından kalan kalemleri zaman kutusu içinde tamamlıyorum.',
    en: 'Sometimes I spend too much time on very small differences. To balance this, I close the large accounts first. Then I give the small items a fixed time. This way, I do not miss the deadline.' },
  { id: 'leave', directPrompt: false, keys: ['neden ayrıldın', 'neden ayrıldınız', 'ayrılma sebebi', 'neden çıktın', 'why did you leave', 'reason for leaving'],
    tr: 'Haziran 2026\'da KPMG\'den ayrıldım. Ücret ve zam politikası, üstlendiğim sorumlulukla örtüşmedi. Sorumlulukla karşılığın dengeli olduğu bir yerde devam etmek istiyorum.',
    en: 'I left KPMG in June 2026. The pay and raise policy did not match the responsibility I carried. I am looking for a role where the two are balanced.' },
  { id: 'fiveyear', directPrompt: false, keys: ['5 yıl sonra', 'beş yıl sonra', '5 yıl içinde', 'beş yıl içinde', 'kariyer hedef', 'nerede görüyorsun', 'nerede görüyorsunuz', 'five years', 'career goal'],
    tr: 'Önümüzdeki 3-5 yıl içinde finansal raporlama, vergi ve bütçe süreçlerine uçtan uca hakim, CFO ve yönetim ekibine karar aldıracak analizler sunan kıdemli bir finans uzmanı veya yönetici olmayı hedefliyorum.',
    en: 'In five years, I want to be a senior accounting specialist or a team leader. I want to manage closing, tax and reporting from start to finish. I also plan to complete my SMMM process.' },
  { id: 'hire', directPrompt: false, keys: ['neden seni', 'neden sizi', 'farkın ne', 'why should we hire', 'why you$'],
    tr: 'Hem mali müşavirlik ofisinde hem KPMG üzerinden Borusan grubunda genel muhasebe yaptım. SAP, Logo Tiger, Orka, Luca ve Excel bilgimle hızlı uyum sağlarım. Mutabakat ve kapanışta ekibin yükünü alırım.',
    en: 'I ran general accounting at Crowe and, through KPMG, for the Borusan group. I know SAP, Logo Tiger, Orka, Luca and Excel. So I can adapt quickly. I can help your team with reconciliations and monthly closing.' },
  { id: 'salary', directPrompt: false, keys: ['maaş beklenti', 'ücret beklenti', 'salary expectation', 'compensation expectation'],
    tr: 'Benim için öncelikli olan pozisyonun kapsamı ve gelişim fırsatı. Piyasa koşullarını ve mevcut tecrübemi göz önünde bulundurarak şirketinizin bu rol için belirlediği bütçe aralığını dinlemek isterim.',
    en: 'The role and the development opportunity are important for me. I would like to hear your salary range for this position first. Then we can find a fair number together.' }
];
