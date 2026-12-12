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
    en: 'I combine Big4 audit rigor from KPMG and Crowe with corporate accounting operations at Borusan. With SAP FI/MM, Logo, Luca, and advanced Excel fluency, I ramp up fast and strengthen month-end controls from day one.' },
  { id: 'salary', directPrompt: false, keys: ['maaş beklenti', 'ücret beklenti', 'salary expectation', 'compensation expectation'],
    tr: 'Benim için öncelikli olan pozisyonun kapsamı ve gelişim fırsatı. Piyasa koşullarını ve mevcut tecrübemi göz önünde bulundurarak şirketinizin bu rol için belirlediği bütçe aralığını dinlemek isterim.',
    en: 'My priority is the role scope and growth trajectory. Given my audit and corporate accounting background, I would appreciate hearing the compensation range budgeted for this position.' },
  { id: 'ifrs', directPrompt: false, keys: ['ufrs', 'tfrs', 'vuk fark', 'ifrs vs', 'ifrs and', 'difference between ifrs'],
    tr: 'VUK vergi matrahını korumaya odaklanırken, UFRS yatırımcıya gerçeğe uygun finansal durum sunar. Temel farklar; kıdem tazminatı karşılığı, TFRS 16 kiralama aktifleştirmesi, reeskont ve faydalı ömür bazlı amortismandır.',
    en: 'Local tax GAAP (VUK) focuses on taxable income, whereas IFRS presents fair financial position. Key adjustments include severance provisions, IFRS 16 lease capitalization, discounting, and useful-life depreciation.' },
  { id: 'ebitda', directPrompt: false, keys: ['ebitda', 'favök', 'favok'],
    tr: 'FAVÖK (EBITDA), şirketin faiz, vergi ve amortisman öncesi operasyonel nakit yaratma gücünü gösterir. Finansman yapısından bağımsız olarak ana faaliyet kârlılığını sektör rakipleriyle kıyaslamak için kullanılır.',
    en: 'EBITDA measures core operational cash generation before interest, taxes, depreciation, and amortization, enabling peer profitability comparisons regardless of capital structure.' },
  { id: 'wc', directPrompt: false, keys: ['işletme sermayesi', 'working capital'],
    tr: 'Net işletme sermayesi, dönen varlıklar ile kısa vadeli yükümlülükler arasındaki farktır. Alacak tahsil süresini kısaltmak, stok devir hızını artırmak ve tedarikçi vadelerini hazineyle koordineli optimize etmek nakit akışını doğrudan güçlendirir.',
    en: 'Net working capital is current assets minus current liabilities. Reducing receivable days, improving inventory turnover, and aligning supplier terms with treasury directly strengthen operating cash flow.' },
  { id: 'kkeg', directPrompt: false, keys: ['kkeg', 'kanunen kabul edilmeyen', 'non-deductible', 'non deductible'],
    tr: 'Ticari kârdan düşülen ancak vergi mevzuatına göre matrahtan indirilemeyen giderlerdir; vergi cezaları, MTV veya binek araç gider kısıtlamasını aşan tutarlar gibi. Dönem sonunda ticari kâra eklenerek mali kâr bulunur.',
    en: 'Non-deductible expenses are recorded in accounting profit but disallowed for tax—such as tax penalties or capped vehicle costs—and are added back to arrive at taxable income.' },
  { id: 'inf', directPrompt: false, keys: ['enflasyon muhasebesi', 'enflasyon düzeltmesi', 'inflation accounting'],
    tr: 'Parasal olmayan kıymetlerin (stok, duran varlık, özkaynak) endeks katsayısıyla düzeltilerek gerçek değerine getirilmesidir. Parasal kalemler düzeltilmez; farklar 698 hesap üzerinden yansıtılır.',
    en: 'Inflation accounting restates non-monetary items like inventory, fixed assets, and equity using price indices, while monetary items remain unadjusted.' },
  { id: 'statements', directPrompt: false, keys: ['üç finansal tablo', 'three financial statements', '3 financial statements', 'bilanço gelir tablosu nakit'],
    tr: 'Gelir tablosundaki net kâr, bilançoda özkaynaklara ve nakit akış tablosunun başlangıcına akar. Amortisman ve işletme sermayesi değişimleri nakit akışını belirler; kapanış nakdi ise bilançodaki nakit kalemini günceller.',
    en: 'Net income flows from the income statement into retained earnings on the balance sheet and starts operating cash flow. Working capital changes and depreciation adjust cash flow, whose ending cash ties back to the balance sheet.' },
  { id: 'accrual', directPrompt: false, keys: ['tahakkuk esası', 'accrual accounting', 'accrual vs cash'],
    tr: 'Tahakkuk esasında gelir ve giderler nakdin tahsil veya ödeme anında değil, ekonomik olarak doğdukları dönemde kayda alınır. Bu sayede dönemsellik ilkesi korunur ve gerçek faaliyet performansı ölçülür.',
    en: 'Under accrual accounting, revenues and expenses are recognized when earned or incurred rather than when cash moves, matching revenues with related costs in the proper period.' }
];
