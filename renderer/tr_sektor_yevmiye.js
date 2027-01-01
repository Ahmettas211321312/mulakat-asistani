/* ============================================================
 * Copilot PRO — Sektörel yevmiye kütüphanesi (YALNIZCA Ekran & Finans Stüdyosu)
 * Canlı mülakat istemlerine hiç girmez: app.js / ozellikler.js bu modülü çağırmaz (test korur).
 * Senaryo: { id, ad, alanlar:[[anahtar, etiket, varsayılan]], fis(p) → [[fişNo, 'B'|'A', kod, ad, tutar, not]] }
 * Tutarlar girdiden hesaplanır; her fişte Toplam Borç = Toplam Alacak zorunludur (denge()).
 * Oranlar alan olarak açıktır: kullanıcı kendi durumuna göre değiştirebilir. Had tablosunda bulunan oranların varsayılanı tablodan, bugünün değeriyle gelir.
 * ============================================================ */
(function (root, factory) {
  const d = typeof module === 'object' && module.exports; const api = factory(d ? require('./finans.js') : root.FINANS, d ? require('./tr_muhasebe_2026.js') : root.TR_MUHASEBE_2026);
  if (d) module.exports = api;
  else root.SEKTOR = api;
}(typeof self !== 'undefined' ? self : this, function (FIN, MUH) {
  'use strict';
  const { r2 } = FIN;
  const y = (tutar, yuzde) => r2(tutar * yuzde / 100);
  const KDV = ['kdv', 'KDV (%)', 20];
  const bugun = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); const oran = (anahtar, yoksa) => MUH.hadDegeri(anahtar, bugun) ?? yoksa; // Türkiye günü
  // Fiş notları tablodan yazılır: süreli oranın son günü ve tevkifatın alt sınırı. Onaylanan süre uzatması ayrı kayıttır: aynı değer kesintisiz sürdükçe sonraki kayda geçilir
  const ertesi = (g) => new Date(Date.parse(g) + 86400000).toISOString().slice(0, 10);
  const sonGun = (anahtar) => { let h = MUH.hadBul(anahtar, bugun); for (let z = h; z && z.durum === 'kesin' && z.deger === h.deger; z = h.bitis ? MUH.hadBul(anahtar, ertesi(h.bitis)) : null) h = z; return !h || h.durum !== 'kesin' ? 'oran tabloda yok, kontrol et; ' : h.bitis ? `tablodaki %${String(h.deger).replace('.', ',')} oranının son günü ${h.bitis.split('-').reverse().join('.')}; ` : ''; };
  const tevkifatAlt = () => { const v = oran('kdv.tevkifatAlt', null); return v === null ? '' : `, KDV dahil ${v.toLocaleString('tr-TR')} TL üstü (${bugun.slice(0, 4)})`; };

  const SEKTORLER = [
    {
      id: 'ticaret', ad: 'Ticaret, Perakende & E-Ticaret',
      anahtar: ['pazaryeri', 'trendyol', 'hepsiburada', 'amazon', 'n11', 'e-ticaret', 'eticaret', 'perakende', 'kapida odeme', 'kargo', 'magaza', 'komisyon faturasi'],
      senaryolar: [
        {
          id: 'pazaryeri', ad: 'Pazaryeri satışı, komisyon, kargo, stopaj, tahsilat', alanlar: [['satis', 'KDV hariç satış', 100000], KDV, ['maliyet', 'Satılan malın maliyeti', 60000], ['komisyon', 'Komisyon (KDV hariç)', 15000], ['kargo', 'Kargo (KDV hariç)', 4000], ['stopaj', 'E-ticaret stopajı (%)', 1]],
          fis: (p) => {
            const k = y(p.satis, p.kdv); const st = y(p.satis, p.stopaj); const kk = y(p.komisyon, 20); const gk = y(p.kargo, 20);
            return [
              [1, 'B', '120.01', 'Alıcılar – Pazaryeri', p.satis + k, 'Müşteriye e-Arşiv/e-Fatura kesilir'], [1, 'A', '600', 'Yurt İçi Satışlar', p.satis], [1, 'A', '391', 'Hesaplanan KDV', k],
              [2, 'B', '621', 'Satılan Ticari Mallar Maliyeti (-)', p.maliyet], [2, 'A', '153', 'Ticari Mallar', p.maliyet],
              [3, 'B', '760', 'Pazarlama Satış Dağıtım Giderleri – Komisyon', p.komisyon, 'Hasılattan düşülmez; fatura beklenir'], [3, 'B', '760', 'Pazarlama Satış Dağıtım Giderleri – Kargo', p.kargo], [3, 'B', '191', 'İndirilecek KDV', kk + gk], [3, 'A', '120.01', 'Alıcılar – Pazaryeri', p.komisyon + p.kargo + kk + gk],
              [4, 'B', '193', 'Peşin Ödenen Vergiler ve Fonlar', st, 'GVK 94 / KVK 15; matrah KDV hariç satış, komisyon düşülmez (330 S.No. GVK GT)'], [4, 'A', '120.01', 'Alıcılar – Pazaryeri', st],
              [5, 'B', '102', 'Bankalar', p.satis + k - p.komisyon - p.kargo - kk - gk - st], [5, 'A', '120.01', 'Alıcılar – Pazaryeri', p.satis + k - p.komisyon - p.kargo - kk - gk - st]
            ];
          }
        },
        {
          id: 'iade', ad: 'Müşteri iadesi', alanlar: [['iade', 'İade (KDV hariç)', 10000], KDV, ['maliyet', 'İade malın maliyeti', 6000]],
          fis: (p) => [
            [1, 'B', '610', 'Satıştan İadeler (-)', p.iade], [1, 'B', '191', 'İndirilecek KDV', y(p.iade, p.kdv), 'KDVK md. 35'], [1, 'A', '120.01', 'Alıcılar – Pazaryeri', p.iade + y(p.iade, p.kdv)],
            [2, 'B', '153', 'Ticari Mallar', p.maliyet, 'Yeniden satılabilir durumdaysa'], [2, 'A', '621', 'Satılan Ticari Mallar Maliyeti (-)', p.maliyet]
          ]
        },
        {
          id: 'kapida', ad: 'Kapıda ödeme', alanlar: [['satis', 'KDV hariç satış', 5000], KDV, ['hizmet', 'Kargo + tahsilat bedeli (KDV hariç)', 300]],
          fis: (p) => {
            const t = p.satis + y(p.satis, p.kdv); const h = p.hizmet + y(p.hizmet, 20);
            return [
              [1, 'B', '120.02', 'Alıcılar – Kargo Şirketi (kapıda tahsilat)', t, 'Parayı kargo tahsil eder'], [1, 'A', '600', 'Yurt İçi Satışlar', p.satis], [1, 'A', '391', 'Hesaplanan KDV', y(p.satis, p.kdv)],
              [2, 'B', '102', 'Bankalar', t - h], [2, 'B', '760', 'Pazarlama Satış Dağıtım Giderleri', p.hizmet], [2, 'B', '191', 'İndirilecek KDV', y(p.hizmet, 20)], [2, 'A', '120.02', 'Alıcılar – Kargo Şirketi (kapıda tahsilat)', t]
            ];
          }
        }
      ]
    },
    {
      id: 'uretim', ad: 'Üretim / Sanayi',
      anahtar: ['uretim', 'imalat', 'fabrika', 'hammadde', 'yari mamul', 'mamul', 'fire', '7/a', '7/b', 'gug', 'direkt iscilik', 'is emri'],
      senaryolar: [
        {
          id: '7a', ad: '7/A: hammadde → yarı mamul → mamul → satış', alanlar: [['hammadde', 'Direkt ilk madde', 200000], ['iscilik', 'Direkt işçilik', 80000], ['gug', 'Genel üretim gideri', 60000], ['satis', 'KDV hariç satış', 450000], KDV],
          fis: (p) => {
            const m = p.hammadde + p.iscilik + p.gug;
            return [
              [1, 'B', '710', 'Direkt İlk Madde ve Malzeme Giderleri', p.hammadde], [1, 'A', '150', 'İlk Madde ve Malzeme', p.hammadde],
              [2, 'B', '720', 'Direkt İşçilik Giderleri', p.iscilik], [2, 'A', '335', 'Personele Borçlar (360, 361 ile)', p.iscilik],
              [3, 'B', '730', 'Genel Üretim Giderleri', p.gug], [3, 'A', '320', 'Satıcılar (257, 381 ile)', p.gug],
              [4, 'B', '151', 'Yarı Mamuller – Üretim', m], [4, 'A', '711', 'Direkt İlk Madde ve Malzeme Yansıtma', p.hammadde], [4, 'A', '721', 'Direkt İşçilik Yansıtma', p.iscilik], [4, 'A', '731', 'Genel Üretim Giderleri Yansıtma', p.gug, 'TMS 2: sabit GÜG normal kapasiteye göre dağıtılır'],
              [5, 'B', '152', 'Mamuller', m], [5, 'A', '151', 'Yarı Mamuller – Üretim', m],
              [6, 'B', '120', 'Alıcılar', p.satis + y(p.satis, p.kdv)], [6, 'A', '600', 'Yurt İçi Satışlar', p.satis], [6, 'A', '391', 'Hesaplanan KDV', y(p.satis, p.kdv)],
              [7, 'B', '620', 'Satılan Mamuller Maliyeti (-)', m], [7, 'A', '152', 'Mamuller', m],
              [8, 'B', '711', 'Direkt İlk Madde ve Malzeme Yansıtma', p.hammadde], [8, 'B', '721', 'Direkt İşçilik Yansıtma', p.iscilik], [8, 'B', '731', 'Genel Üretim Giderleri Yansıtma', p.gug], [8, 'A', '710', 'Direkt İlk Madde ve Malzeme Giderleri', p.hammadde], [8, 'A', '720', 'Direkt İşçilik Giderleri', p.iscilik], [8, 'A', '730', 'Genel Üretim Giderleri', p.gug, 'Dönem sonu kapanış']
            ];
          }
        },
        {
          id: '7b', ad: '7/B: gider çeşitleri', alanlar: [['hammadde', 'İlk madde', 100000], ['ucret', 'İşçi ücretleri', 50000], ['amort', 'Amortisman', 20000], ['yonetim', 'Bunun yönetim payı', 15000]],
          fis: (p) => {
            const t = p.hammadde + p.ucret + p.amort; const u = t - p.yonetim;
            return [
              [1, 'B', '790', 'İlk Madde ve Malzeme Giderleri', p.hammadde], [1, 'B', '791', 'İşçi Ücret ve Giderleri', p.ucret], [1, 'B', '796', 'Amortismanlar ve Tükenme Payları', p.amort], [1, 'A', '150', 'İlk Madde ve Malzeme', p.hammadde], [1, 'A', '335', 'Personele Borçlar (360, 361 ile)', p.ucret], [1, 'A', '257', 'Birikmiş Amortismanlar (-)', p.amort],
              [2, 'B', '799', 'Üretim Maliyet Hesabı', u], [2, 'B', '632', 'Genel Yönetim Giderleri (-)', p.yonetim], [2, 'A', '798', 'Gider Çeşitleri Yansıtma', t],
              [3, 'B', '152', 'Mamuller', u], [3, 'A', '799', 'Üretim Maliyet Hesabı', u],
              [4, 'B', '798', 'Gider Çeşitleri Yansıtma', t, 'Dönem sonu kapanış'], [4, 'A', '790', 'İlk Madde ve Malzeme Giderleri', p.hammadde], [4, 'A', '791', 'İşçi Ücret ve Giderleri', p.ucret], [4, 'A', '796', 'Amortismanlar ve Tükenme Payları', p.amort]
            ];
          }
        },
        {
          id: 'fire', ad: 'Normal ve anormal fire', alanlar: [['normal', 'Normal fire maliyeti', 5000], ['anormal', 'Anormal fire maliyeti', 12000], KDV],
          fis: (p) => [
            [1, 'B', '151', 'Yarı Mamuller – Üretim (sağlam ürüne)', p.normal, 'Normal fire sağlam ürün maliyetinde kalır'], [1, 'A', '711', 'Direkt İlk Madde ve Malzeme Yansıtma', p.normal],
            [2, 'B', '689', 'Diğer Olağandışı Gider ve Zararlar (-)', p.anormal, 'TMS 2 md. 16: stok maliyetine girmez; Takdir Komisyonu kararı yoksa KKEG'], [2, 'A', '151', 'Yarı Mamuller – Üretim', p.anormal],
            [3, 'B', '689', 'Diğer Olağandışı Gider ve Zararlar (-) – KDV', y(p.anormal, p.kdv), 'KDVK 30/c: zayi malın indirilen KDV\'si düzeltilir'], [3, 'A', '391', 'Hesaplanan KDV (ilave edilecek)', y(p.anormal, p.kdv)]
          ]
        }
      ]
    },
    {
      id: 'insaat', ad: 'İnşaat & Taahhüt',
      anahtar: ['insaat', 'taahhut', 'hakedis', 'yillara sari', 'yillara yaygin', 'gecici kabul', 'santiye', 'yuklenici', 'muteahhit', 'teminat kesintisi'],
      senaryolar: [
        {
          id: 'hakedis', ad: 'Yıllara sari iş: maliyet ve hakediş', alanlar: [['maliyet', 'Dönem maliyeti', 700000], ['hakedis', 'Hakediş (KDV hariç)', 1000000], KDV, ['tevkifat', 'KDV tevkifatı (…/10, yoksa 0)', 4], ['stopaj', 'Stopaj (%)', oran('stopaj.yillaraSari', 5)], ['teminat', 'Teminat kesintisi (%)', 10]],
          fis: (p) => {
            const k = y(p.hakedis, p.kdv); const tk = r2(k * p.tevkifat / 10); const st = y(p.hakedis, p.stopaj); const te = y(p.hakedis, p.teminat);
            return [
              [1, 'B', '740', 'Hizmet Üretim Maliyeti', p.maliyet], [1, 'A', '320', 'Satıcılar (150, 335 ile)', p.maliyet],
              [2, 'B', '170', 'Yıllara Yaygın İnşaat ve Onarım Maliyetleri', p.maliyet, 'GVK 42: kâr işin bittiği yıl'], [2, 'A', '741', 'Hizmet Üretim Maliyeti Yansıtma', p.maliyet],
              [3, 'B', '120', 'Alıcılar – İdare/İşveren', p.hakedis + k - tk - st - te], [3, 'B', '295', 'Peşin Ödenen Vergiler ve Fonlar', st, 'GVK 94/3, KVK 15; geçici kabul yılında 193\'e alınır'], [3, 'B', '226', 'Verilen Depozito ve Teminatlar', te, 'Bir yıldan kısaysa 126'], [3, 'A', '350', 'Yıllara Yaygın İnşaat ve Onarım Hakediş Bedelleri', p.hakedis], [3, 'A', '391', 'Hesaplanan KDV (tevkifat sonrası)', k - tk, 'Yapım işi 4/10: belirlenmiş alıcılar; diğerlerinde KDV dahil 5 milyon TL ve üzeri']
            ];
          }
        },
        {
          id: 'bitis', ad: 'Geçici kabul: işin sonuçlanması', alanlar: [['hasilat', 'Toplam hakediş', 5000000], ['maliyet', 'Toplam maliyet', 3800000], ['stopaj', 'Kesilen toplam stopaj', 250000]],
          fis: (p) => [
            [1, 'B', '350', 'Yıllara Yaygın İnşaat ve Onarım Hakediş Bedelleri', p.hasilat], [1, 'A', '600', 'Yurt İçi Satışlar', p.hasilat, 'GVK 44: geçici kabul tarihi'],
            [2, 'B', '622', 'Satılan Hizmet Maliyeti (-)', p.maliyet], [2, 'A', '170', 'Yıllara Yaygın İnşaat ve Onarım Maliyetleri', p.maliyet],
            [3, 'B', '193', 'Peşin Ödenen Vergiler ve Fonlar', p.stopaj], [3, 'A', '295', 'Peşin Ödenen Vergiler ve Fonlar', p.stopaj]
          ]
        }
      ]
    },
    {
      id: 'yazilim', ad: 'Hizmet, Yazılım & SaaS',
      anahtar: ['yazilim', 'saas', 'abonelik', 'lisans', 'tfrs 15', 'donemsel gelir', 'ertelenmis gelir', 'yurt disi hizmet', 'danismanlik', '10/1-g', 'teknokent', 'bulut'],
      senaryolar: [
        {
          id: 'abonelik', ad: 'Yıllık abonelik (TFRS 15 zamana yayma)', alanlar: [['bedel', 'Abonelik (KDV hariç)', 120000], ['ay', 'Süre (ay, en çok 12)', 12], KDV],
          fis: (p) => [
            [1, 'B', '120', 'Alıcılar', p.bedel + y(p.bedel, p.kdv)], [1, 'A', '380', 'Gelecek Aylara Ait Gelirler', p.bedel, '12 ayı aşan kısım 480'], [1, 'A', '391', 'Hesaplanan KDV', y(p.bedel, p.kdv), 'KDV faturayla doğar (KDVK 10/b)'],
            [2, 'B', '380', 'Gelecek Aylara Ait Gelirler', r2(p.bedel / p.ay), 'Her ay tekrarlanır'], [2, 'A', '600', 'Yurt İçi Satışlar', r2(p.bedel / p.ay), 'TFRS 15 md. 35: zamana yayılan edim']
          ]
        },
        {
          id: 'yurtdisi', ad: 'Yurt dışına yazılım/hizmet faturası', alanlar: [['doviz', 'Döviz tutarı', 10000], ['kur', 'Fatura kuru', 42], ['tahsil', 'Tahsilat kuru', 43]],
          fis: (p) => {
            const f = r2(p.doviz * p.kur); const t = r2(p.doviz * p.tahsil); const d = r2(t - f);
            return [
              [1, 'B', '120', 'Alıcılar (döviz)', f], [1, 'A', '601', 'Yurt Dışı Satışlar', f, 'KDVK 11/1-a, 12/2 hizmet ihracı istisnası; KVK 10/1-ğ indirimi beyannamede, kazancın tamamı Türkiye\'ye getirilirse'],
              [2, 'B', '102', 'Bankalar (döviz)', t], ...(d < 0 ? [[2, 'B', '656', 'Kambiyo Zararları (-)', -d]] : []), [2, 'A', '120', 'Alıcılar (döviz)', f], ...(d > 0 ? [[2, 'A', '646', 'Kambiyo Kârları', d]] : [])
            ];
          }
        },
        {
          id: 'bulut', ad: 'Yurt dışından bulut/yazılım hizmeti alımı', alanlar: [['bedel', 'Hizmet bedeli (TL)', 50000], KDV],
          fis: (p) => [[1, 'B', '770', 'Genel Yönetim Giderleri', p.bedel], [1, 'B', '192', 'Diğer KDV – ödeme bekleyen 2 No.lu KDV', y(p.bedel, p.kdv), 'KDV-2 ödenince 191\'e alınır (KDVK md. 29/1)'], [1, 'A', '320', 'Satıcılar', p.bedel, 'Gayrimaddi hak/serbest meslek ise KVK 30 stopajını ayrıca değerlendir'], [1, 'A', '360', 'Ödenecek Vergi ve Fonlar (KDV-2)', y(p.bedel, p.kdv), 'KDVK md. 9 sorumlu sıfatıyla']]
        }
      ]
    },
    {
      id: 'gida', ad: 'Gıda, Restoran & Franchise',
      anahtar: ['restoran', 'restaurant', 'kafe', 'cafe', 'yemek karti', 'multinet', 'sodexo', 'pluxee', 'edenred', 'recete', 'skt', 'son kullanma', 'franchise', 'isim hakki', 'reklam katilim', 'gida'],
      senaryolar: [
        {
          id: 'gunsonu', ad: 'Gün sonu (Z raporu): nakit, POS, yemek kartı', alanlar: [['nakit', 'Nakit (KDV dahil)', 11000], ['pos', 'POS (KDV dahil)', 33000], ['kart', 'Yemek kartı (KDV dahil)', 11000], ['kdv', 'KDV (%)', 10]],
          fis: (p) => {
            const t = p.nakit + p.pos + p.kart; const n = r2(t / (1 + p.kdv / 100));
            return [[1, 'B', '100', 'Kasa', p.nakit], [1, 'B', '108', 'Diğer Hazır Değerler – POS', p.pos], [1, 'B', '120', 'Alıcılar – Yemek Kartı Şirketi', p.kart], [1, 'A', '600', 'Yurt İçi Satışlar', n], [1, 'A', '391', 'Hesaplanan KDV', t - n, 'Yeme-içme %10; alkollü içecek %20']];
          }
        },
        {
          id: 'yemekkarti', ad: 'Yemek kartı tahsilatı ve komisyonu', alanlar: [['alacak', 'Kart şirketi alacağı', 11000], ['komisyon', 'Komisyon (KDV hariç)', 600]],
          fis: (p) => [[1, 'B', '102', 'Bankalar', p.alacak - p.komisyon - y(p.komisyon, 20)], [1, 'B', '760', 'Pazarlama Satış Dağıtım Giderleri – Komisyon', p.komisyon], [1, 'B', '191', 'İndirilecek KDV', y(p.komisyon, 20)], [1, 'A', '120', 'Alıcılar – Yemek Kartı Şirketi', p.alacak]]
        },
        {
          id: 'recete', ad: 'Reçete maliyeti', alanlar: [['malzeme', 'Reçeteye göre malzeme', 18000], ['iscilik', 'Mutfak işçiliği', 9000]],
          fis: (p) => [
            [1, 'B', '740', 'Hizmet Üretim Maliyeti', p.malzeme + p.iscilik], [1, 'A', '150', 'İlk Madde ve Malzeme', p.malzeme, 'Teorik (reçete) ile fiili tüketim farkı fire kontrolüdür'], [1, 'A', '335', 'Personele Borçlar (360, 361 ile)', p.iscilik],
            [2, 'B', '622', 'Satılan Hizmet Maliyeti (-)', p.malzeme + p.iscilik], [2, 'A', '741', 'Hizmet Üretim Maliyeti Yansıtma', p.malzeme + p.iscilik]
          ]
        },
        {
          id: 'skt', ad: 'SKT geçen stok', alanlar: [['maliyet', 'Stok maliyeti', 8000], ['kdv', 'Alışta indirilen KDV (%)', 1]],
          fis: (p) => [
            [1, 'B', '157', 'Diğer Stoklar', p.maliyet], [1, 'A', '153', 'Ticari Mallar', p.maliyet],
            [2, 'B', '654', 'Karşılık Giderleri (-)', p.maliyet, 'VUK 278: Takdir Komisyonu kararı yoksa KKEG'], [2, 'A', '158', 'Stok Değer Düşüklüğü Karşılığı (-)', p.maliyet],
            [3, 'B', '158', 'Stok Değer Düşüklüğü Karşılığı (-)', p.maliyet, 'İmha tutanağıyla'], [3, 'A', '157', 'Diğer Stoklar', p.maliyet],
            [4, 'B', '689', 'Diğer Olağandışı Gider ve Zararlar (-) – KDV', y(p.maliyet, p.kdv), 'KDVK 30/c zayi mal; indirilen KDV düzeltilir'], [4, 'A', '391', 'Hesaplanan KDV (ilave edilecek)', y(p.maliyet, p.kdv)]
          ]
        },
        {
          id: 'franchise', ad: 'Franchise alan: isim hakkı ve reklam katılım bedeli', alanlar: [['ciro', 'Aylık ciro (KDV hariç)', 1000000], ['isim', 'İsim hakkı (%)', 5], ['reklam', 'Reklam katılım (%)', 2], KDV],
          fis: (p) => { const a = y(p.ciro, p.isim); const b = y(p.ciro, p.reklam); const k = y(a + b, p.kdv); return [[1, 'B', '760', 'Pazarlama Giderleri – İsim Hakkı (royalti)', a, 'Lisans veren dar mükellefse KVK 30 stopajı + KDV-2'], [1, 'B', '760', 'Pazarlama Giderleri – Reklam Katılım', b], [1, 'B', '191', 'İndirilecek KDV', k], [1, 'A', '320', 'Satıcılar – Franchise Veren', a + b + k]]; }
        }
      ]
    },
    {
      id: 'turizm', ad: 'Turizm & Otelcilik',
      anahtar: ['otel', 'konaklama', 'turizm', 'rezervasyon', 'acente', 'acenta', 'booking', 'geceleme', 'tur operatoru'],
      senaryolar: [
        {
          id: 'konaklama', ad: 'Konaklama faturası ve konaklama vergisi', alanlar: [['bedel', 'Geceleme (KDV hariç)', 100000], ['kdv', 'KDV (%)', 10], ['kv', 'Konaklama vergisi (%)', oran('konaklama', 1)]],
          fis: (p) => [[1, 'B', '120', 'Alıcılar', p.bedel + y(p.bedel, p.kdv) + y(p.bedel, p.kv)], [1, 'A', '600', 'Yurt İçi Satışlar', p.bedel], [1, 'A', '391', 'Hesaplanan KDV', y(p.bedel, p.kdv)], [1, 'A', '360', 'Ödenecek Vergi ve Fonlar – Konaklama Vergisi', y(p.bedel, p.kv), `6802 md. 34; ${sonGun('konaklama')}KDV matrahına girmez`]]
        },
        {
          id: 'erken', ad: 'Erken rezervasyon avansı ve konaklama', alanlar: [['bedel', 'Konaklama (KDV hariç)', 50000], ['avans', 'Alınan avans', 20000], ['kdv', 'KDV (%)', 10], ['kv', 'Konaklama vergisi (%)', oran('konaklama', 1)]],
          fis: (p) => {
            const t = p.bedel + y(p.bedel, p.kdv) + y(p.bedel, p.kv);
            return [
              [1, 'B', '102', 'Bankalar', p.avans], [1, 'A', '340', 'Alınan Sipariş Avansları', p.avans, 'Fatura kesilmediyse KDV doğmaz'],
              [2, 'B', '340', 'Alınan Sipariş Avansları', p.avans], [2, 'B', '120', 'Alıcılar', t - p.avans], [2, 'A', '600', 'Yurt İçi Satışlar', p.bedel], [2, 'A', '391', 'Hesaplanan KDV', y(p.bedel, p.kdv)], [2, 'A', '360', 'Ödenecek Vergi ve Fonlar – Konaklama Vergisi', y(p.bedel, p.kv), `6802 md. 34; ${sonGun('konaklama')}KDV matrahına girmez`]
            ];
          }
        },
        {
          id: 'acente', ad: 'Acente komisyonu', alanlar: [['komisyon', 'Komisyon (KDV hariç)', 15000], KDV],
          fis: (p) => [[1, 'B', '760', 'Pazarlama Satış Dağıtım Giderleri – Acente Komisyonu', p.komisyon, 'Yurt dışı acentede KDV-2 değerlendirilir'], [1, 'B', '191', 'İndirilecek KDV', y(p.komisyon, p.kdv)], [1, 'A', '320', 'Satıcılar – Acente', p.komisyon + y(p.komisyon, p.kdv)]]
        }
      ]
    },
    {
      id: 'saglik', ad: 'Sağlık & Hastane',
      anahtar: ['hastane', 'saglik', 'medula', 'sut fiyat', 'hasta', 'klinik', 'poliklinik', 'tibbi', 'ozel sigorta', 'katilim payi'],
      senaryolar: [
        {
          id: 'sgk', ad: 'SGK, özel sigorta ve hasta payı', alanlar: [['sgk', 'SGK tutarı (KDV hariç)', 80000], ['ozel', 'Özel sigorta (KDV hariç)', 40000], ['hasta', 'Hastadan ilave ücret (KDV hariç)', 20000], ['kdv', 'Sağlık KDV (%)', 10]],
          fis: (p) => { const t = p.sgk + p.ozel + p.hasta; const a = p.sgk + y(p.sgk, p.kdv); const b = p.ozel + y(p.ozel, p.kdv); const h = p.hasta + y(p.hasta, p.kdv); return [[1, 'B', '120.01', 'Alıcılar – SGK (MEDULA)', a], [1, 'B', '120.02', 'Alıcılar – Özel Sigorta', b], [1, 'B', '100', 'Kasa / 108 POS – Hasta', h], [1, 'A', '600', 'Yurt İçi Satışlar', t], [1, 'A', '391', 'Hesaplanan KDV', a + b + h - t, 'Sağlık hizmeti %10; estetik amaçlı işlem genel oran %20']]; }
        },
        {
          id: 'kesinti', ad: 'SGK örnekleme kesintisi', alanlar: [['alacak', 'SGK alacağı', 88000], ['kesinti', 'Kesinti', 3300]],
          fis: (p) => [[1, 'B', '102', 'Bankalar', p.alacak - p.kesinti], [1, 'B', '612', 'Diğer İndirimler (-)', p.kesinti, 'İtiraz sürüyorsa 128/ihtilaflı alacak olarak izle; KDV düzeltmesi belgeye bağlıdır'], [1, 'A', '120.01', 'Alıcılar – SGK (MEDULA)', p.alacak]]
        },
        {
          id: 'estetik', ad: 'Estetik işlem (genel oran)', alanlar: [['bedel', 'Bedel (KDV hariç)', 30000], KDV],
          fis: (p) => [[1, 'B', '108', 'Diğer Hazır Değerler – POS', p.bedel + y(p.bedel, p.kdv)], [1, 'A', '600', 'Yurt İçi Satışlar', p.bedel], [1, 'A', '391', 'Hesaplanan KDV', y(p.bedel, p.kdv), 'Tedavi amacı olmayan işlem indirimli orandan yararlanmaz']]
        }
      ]
    },
    {
      id: 'enerji', ad: 'Enerji',
      anahtar: ['enerji', 'epias', 'yekdem', 'teias', 'turbin', 'elektrik uretim', 'santral', 'uzlastirma', 'dengesizlik', 'ptf', 'gop', 'dogalgaz', 'mwh'],
      senaryolar: [
        {
          id: 'epias', ad: 'EPİAŞ uzlaştırma tahakkuku ve faturası', alanlar: [['mwh', 'Satış (MWh)', 500], ['fiyat', 'Fiyat (TL/MWh)', 2500], KDV],
          fis: (p) => { const t = r2(p.mwh * p.fiyat); return [[1, 'B', '181', 'Gelir Tahakkukları', t, 'Ay sonu uzlaştırma bildirimine göre'], [1, 'A', '600', 'Yurt İçi Satışlar', t], [2, 'B', '120', 'Alıcılar – EPİAŞ', t + y(t, p.kdv)], [2, 'A', '181', 'Gelir Tahakkukları', t, 'İzleyen ay fatura'], [2, 'A', '391', 'Hesaplanan KDV', y(t, p.kdv)]]; }
        },
        {
          id: 'yekdem', ad: 'Tedarikçi: YEKDEM maliyeti tahakkuku', alanlar: [['tutar', 'Tahmini YEKDEM payı', 300000], ['fatura', 'Kesin fatura (KDV hariç)', 310000], KDV],
          fis: (p) => { const d = r2(p.fatura - p.tutar); return [[1, 'B', '740', 'Hizmet Üretim Maliyeti – YEKDEM', p.tutar], [1, 'A', '381', 'Gider Tahakkukları', p.tutar], [2, 'B', '381', 'Gider Tahakkukları', p.tutar], ...(d > 0 ? [[2, 'B', '740', 'Hizmet Üretim Maliyeti – YEKDEM farkı', d]] : []), [2, 'B', '191', 'İndirilecek KDV', y(p.fatura, p.kdv)], ...(d < 0 ? [[2, 'A', '740', 'Hizmet Üretim Maliyeti – YEKDEM farkı', -d]] : []), [2, 'A', '320', 'Satıcılar – EPİAŞ', p.fatura + y(p.fatura, p.kdv)]]; }
        },
        {
          id: 'res_katki', ad: 'RES katkı payı (TEİAŞ) tahakkuku ve faturası', alanlar: [['mwh', 'Yıllık üretim (MWh)', 100000], ['birim', 'Güncel birim bedel (TL/MWh)', 40], ['fatura', 'Kesin fatura (KDV hariç)', 4100000], KDV],
          fis: (p) => { const t = r2(p.mwh * p.birim); const d = r2(p.fatura - t); return [[1, 'B', '740', 'Hizmet Üretim Maliyeti – RES Katkı Payı', t, 'Dönemsellik: üretim yılının gideri'], [1, 'A', '381', 'Gider Tahakkukları', t], [2, 'B', '381', 'Gider Tahakkukları', t, 'Ocak ayında TEİAŞ faturası'], ...(d > 0 ? [[2, 'B', '740', 'Hizmet Üretim Maliyeti – RES Katkı Payı farkı', d]] : []), [2, 'B', '191', 'İndirilecek KDV', y(p.fatura, p.kdv)], ...(d < 0 ? [[2, 'A', '740', 'Hizmet Üretim Maliyeti – RES Katkı Payı farkı', -d]] : []), [2, 'A', '320', 'Satıcılar – TEİAŞ', p.fatura + y(p.fatura, p.kdv)]]; }
        },
        {
          id: 'santral', ad: 'Santralin aktifleştirilmesi ve amortismanı (RES/GES)', alanlar: [['maliyet', '258\'de biriken santral maliyeti', 50000000], ['omur', 'Faydalı ömür (yıl)', 10]],
          fis: (p) => [[1, 'B', '253', 'Tesis, Makine ve Cihazlar – Santral', p.maliyet, 'Geçici kabul tarihinde'], [1, 'A', '258', 'Yapılmakta Olan Yatırımlar', p.maliyet], [2, 'B', '740', 'Hizmet Üretim Maliyeti – Amortisman', r2(p.maliyet / p.omur), 'VUK 333 S.No. GT listesi 45.1.7 ve 45.1.9: 10 yıl, %10'], [2, 'A', '257', 'Birikmiş Amortismanlar', r2(p.maliyet / p.omur)]]
        },
        {
          id: 'tms23', ad: 'Santral yatırım kredisi faizi (TMS 23)', alanlar: [['kredi', 'Kullanılan kredi', 10000000], ['aktif', 'İnşaat dönemi faizi', 1500000], ['gider', 'Kullanıma hazır olduktan sonraki faiz', 400000]],
          fis: (p) => [
            [1, 'B', '102', 'Bankalar', p.kredi], [1, 'A', '400', 'Banka Kredileri', p.kredi],
            [2, 'B', '258', 'Yapılmakta Olan Yatırımlar', p.aktif, 'TMS 23: özellikli varlık; VUK 163 S.No. GT: aktife alındığı yıl sonuna kadar maliyete'], [2, 'A', '381', 'Gider Tahakkukları – Faiz', p.aktif],
            [3, 'B', '780', 'Finansman Giderleri', p.gider], [3, 'A', '381', 'Gider Tahakkukları – Faiz', p.gider]
          ]
        }
      ]
    },
    {
      id: 'lojistik', ad: 'Lojistik & Taşımacılık',
      anahtar: ['lojistik', 'tasimacilik', 'navlun', 'nakliye', 'tasima', 'konsimento', 'cmr', 'forwarder', 'yuk tasima'],
      senaryolar: [
        {
          id: 'yurtici', ad: 'Yurt içi navlun satışı (2/10 tevkifat)', alanlar: [['navlun', 'Navlun (KDV hariç)', 50000], KDV, ['tevkifat', 'KDV tevkifatı (…/10)', 2]],
          fis: (p) => { const k = y(p.navlun, p.kdv); const n = r2(k * (10 - p.tevkifat) / 10); return [[1, 'B', '120', 'Alıcılar', p.navlun + n], [1, 'A', '600', 'Yurt İçi Satışlar', p.navlun], [1, 'A', '391', 'Hesaplanan KDV (tevkifat sonrası)', n, `KDVGUT I/C-2.1.3.2.11; karayolu yük taşıma${tevkifatAlt()}`]]; }
        },
        {
          id: 'taseron', ad: 'Alt taşıyıcıdan navlun alımı', alanlar: [['navlun', 'Navlun (KDV hariç)', 40000], KDV, ['tevkifat', 'KDV tevkifatı (…/10)', 2]],
          fis: (p) => { const k = y(p.navlun, p.kdv); const t = r2(k * p.tevkifat / 10); return [[1, 'B', '740', 'Hizmet Üretim Maliyeti – Navlun', p.navlun], [1, 'B', '191', 'İndirilecek KDV', r2(k - t)], [1, 'B', '192', 'Diğer KDV – ödeme bekleyen 2 No.lu KDV', t, 'KDV-2 ödenince 191\'e alınır (KDVK md. 29/1)'], [1, 'A', '360', 'Ödenecek Vergi ve Fonlar (KDV-2)', t], [1, 'A', '320', 'Satıcılar', p.navlun + k - t]]; }
        },
        {
          id: 'uluslararasi', ad: 'Uluslararası taşıma (KDV istisna)', alanlar: [['doviz', 'Navlun (döviz)', 3000], ['kur', 'Kur', 42]],
          fis: (p) => [[1, 'B', '120', 'Alıcılar (döviz)', p.doviz * p.kur], [1, 'A', '601', 'Yurt Dışı Satışlar', p.doviz * p.kur, 'KDVK md. 14 uluslararası taşımacılık istisnası; yurt içi müşteriye ise 600']]
        }
      ]
    },
    {
      id: 'tarim', ad: 'Tarım & Hayvancılık', ozelPlan: 'TMS 41 canlı varlıkları için TDHP\'de ayrı hesap yoktur; "CV" kodlu satırlar işletmenin açacağı alt hesaptır, finansal raporlama düzeltmesidir.',
      anahtar: ['tarim', 'hayvancilik', 'canli varlik', 'biyolojik', 'tms 41', 'mustahsil', 'besi', 'sut inegi', 'hasat', 'ciftci'],
      senaryolar: [
        {
          id: 'mustahsil', ad: 'Müstahsil makbuzuyla alım', alanlar: [['bedel', 'Ürün bedeli', 100000], ['stopaj', 'Stopaj (%)', 4]],
          fis: (p) => [[1, 'B', '153', 'Ticari Mallar (üretimde 150)', p.bedel], [1, 'A', '360', 'Ödenecek Vergi ve Fonlar – Stopaj', y(p.bedel, p.stopaj), 'GVK 94/11: ürün borsada %2, dışında %4; hayvan %1 / %2. Bağ-Kur tevkifatı varsa 361'], [1, 'A', '320', 'Satıcılar – Çiftçi', p.bedel - y(p.bedel, p.stopaj), 'Gerçek usulde olmayan çiftçide KDV yok']]
        },
        {
          id: 'deger', ad: 'Canlı varlık gerçeğe uygun değer artışı (TMS 41)', alanlar: [['once', 'Önceki değer', 500000], ['sonra', 'Satış maliyeti düşülmüş GUD', 580000]],
          fis: (p) => { const d = r2(p.sonra - p.once); return d >= 0 ? [[1, 'B', 'CV-1', 'Canlı Varlıklar (TFRS)', d], [1, 'A', '649', 'Diğer Olağan Gelir ve Kârlar – GUD artışı', d, 'TMS 41 md. 26; VUK\'ta değerleme farkı yok → ertelenmiş vergi']] : [[1, 'B', '659', 'Diğer Olağan Gider ve Zararlar (-) – GUD azalışı', -d, 'TMS 41 md. 26'], [1, 'A', 'CV-1', 'Canlı Varlıklar (TFRS)', -d]]; }
        },
        {
          id: 'hasat', ad: 'Hasat: canlı varlıktan stoka', alanlar: [['gud', 'Hasat anındaki GUD (satış maliyeti düşülmüş)', 200000], ['maliyet', 'Biriken üretim maliyeti', 150000]],
          fis: (p) => { const d = r2(p.gud - p.maliyet); return [[1, 'B', '152', 'Mamuller – Tarımsal Ürün', p.gud, 'TMS 41 md. 13: TMS 2 için maliyet kabul edilir'], ...(d < 0 ? [[1, 'B', '659', 'Diğer Olağan Gider ve Zararlar (-)', -d]] : []), [1, 'A', '151', 'Yarı Mamuller – Üretim', p.maliyet], ...(d > 0 ? [[1, 'A', '649', 'Diğer Olağan Gelir ve Kârlar', d]] : [])]; }
        }
      ]
    },
    {
      id: 'disticaret', ad: 'İthalat, İhracat & Antrepo',
      anahtar: ['ithalat', 'ihracat', 'gumruk', 'antrepo', 'cif', 'fob', 'transit', 'kkdf', 'gcb', 'konsimento', 'akreditif', 'kdv iadesi'],
      senaryolar: [
        {
          id: 'ithalat', ad: 'İthalat dosyası (CIF → stok)', alanlar: [['cif', 'CIF bedel (döviz)', 20000], ['kur', 'Tescil kuru', 42], ['gv', 'Gümrük vergisi (%)', 5], ['kkdf', 'KKDF (%; peşinde 0)', 6], ['masraf', 'Gümrük müşaviri, ardiye (KDV hariç)', 15000], KDV],
          fis: (p) => {
            const c = r2(p.cif * p.kur); const g = y(c, p.gv); const f = y(c, p.kkdf); const m = p.masraf; const k = y(c + g + f, p.kdv); const mk = y(m, 20);
            return [
              [1, 'B', '159', 'Verilen Sipariş Avansları – İthalat Dosyası', c], [1, 'A', '320', 'Satıcılar (döviz)', c],
              [2, 'B', '159', 'İthalat Dosyası – Gümrük Vergisi', g], [2, 'B', '159', 'İthalat Dosyası – KKDF', f, 'Mal mukabili, kabul kredili ve vadeli akreditifte %6'], [2, 'B', '191', 'İndirilecek KDV', k, 'KDVK 21: CIF + GV + KKDF + beyannameye kadar giderler'], [2, 'A', '102', 'Bankalar', g + f + k],
              [3, 'B', '159', 'İthalat Dosyası – Müşavir, Ardiye', m], [3, 'B', '191', 'İndirilecek KDV', mk], [3, 'A', '320', 'Satıcılar', m + mk],
              [4, 'B', '153', 'Ticari Mallar', c + g + f + m], [4, 'A', '159', 'Verilen Sipariş Avansları – İthalat Dosyası', c + g + f + m, 'Stoka girişe kadar kur farkı da maliyete (238 S.No. VUK GT)']
            ];
          }
        },
        {
          id: 'ihracat', ad: 'İhracat, kur farkı ve KDV iadesi', alanlar: [['doviz', 'Fatura (döviz)', 15000], ['kur', 'Fiili ihracat kuru', 42], ['tahsil', 'Tahsil kuru', 41.5], ['iade', 'İade edilecek KDV', 60000]],
          fis: (p) => {
            const f = r2(p.doviz * p.kur); const t = r2(p.doviz * p.tahsil); const d = r2(t - f);
            return [
              [1, 'B', '120', 'Alıcılar (döviz)', f], [1, 'A', '601', 'Yurt Dışı Satışlar', f, 'KDVK 11/1-a; GÇB kapanış tarihi'],
              [2, 'B', '102', 'Bankalar (döviz)', t], ...(d < 0 ? [[2, 'B', '656', 'Kambiyo Zararları (-)', -d]] : []), [2, 'A', '120', 'Alıcılar (döviz)', f], ...(d > 0 ? [[2, 'A', '646', 'Kambiyo Kârları', d]] : []),
              [3, 'B', '136', 'Diğer Çeşitli Alacaklar – KDV İadesi', p.iade], [3, 'A', '190', 'Devreden KDV', p.iade, 'KDVK 32; iade talebiyle devredenden çıkarılır']
            ];
          }
        },
        {
          id: 'transit', ad: 'Transit ticaret', alanlar: [['alis', 'Alış (TL karşılığı)', 400000], ['satis', 'Satış (TL karşılığı)', 460000]],
          fis: (p) => [
            [1, 'B', '153', 'Ticari Mallar – Transit', p.alis, 'Mal Türkiye\'ye girmez; ithalat KDV\'si ve GV yok'], [1, 'A', '320', 'Satıcılar (döviz)', p.alis],
            [2, 'B', '120', 'Alıcılar (döviz)', p.satis], [2, 'A', '601', 'Yurt Dışı Satışlar', p.satis, 'Teslim yurt dışında: KDV konusu dışı (KDVK 1, 6)'],
            [3, 'B', '621', 'Satılan Ticari Mallar Maliyeti (-)', p.alis], [3, 'A', '153', 'Ticari Mallar – Transit', p.alis]
          ]
        },
        {
          id: 'antrepo', ad: 'Antrepodaki mal ve fiili ithalat', alanlar: [['mal', 'Mal bedeli (TL)', 500000], ['ardiye', 'Antrepo ardiyesi', 10000], ['gv', 'Gümrük vergisi (%)', 5], KDV],
          fis: (p) => {
            const g = y(p.mal, p.gv); const k = y(p.mal + g + p.ardiye, p.kdv);
            return [
              [1, 'B', '159', 'İthalat Dosyası – Antrepo', p.mal, 'Antrepoda vergi doğmaz (KDVK 16/1-b); teminat nazımda'], [1, 'A', '320', 'Satıcılar (döviz)', p.mal],
              [2, 'B', '159', 'İthalat Dosyası – Ardiye', p.ardiye, 'Gümrüklü sahadaki hizmette KDVK 17/4-o istisnasını kontrol et'], [2, 'A', '320', 'Satıcılar', p.ardiye],
              [3, 'B', '159', 'İthalat Dosyası – Gümrük Vergisi', g], [3, 'B', '191', 'İndirilecek KDV', k], [3, 'A', '102', 'Bankalar', g + k, 'Serbest dolaşıma girişte'],
              [4, 'B', '153', 'Ticari Mallar', p.mal + p.ardiye + g], [4, 'A', '159', 'İthalat Dosyası – Antrepo', p.mal + p.ardiye + g]
            ];
          }
        }
      ]
    },
    {
      id: 'finans', ad: 'Leasing / Faktoring, Bankacılık & Sigorta', ozelPlan: 'Bankalar (BDDK), sigorta ve finansal kuruluşlar kendi özel hesap planını kullanır. "BNK" ve "SGT" kodları TDHP kodu değildir; kurumun hesap planındaki karşılığıyla değiştir.',
      anahtar: ['leasing', 'finansal kiralama', 'faktoring', 'factoring', 'banka hesap plani', 'bddk', 'sigorta sirketi', 'police', 'prim uretimi', 'reasurans', 'kredi kullandirim', 'temlik'],
      senaryolar: [
        {
          id: 'leasing', ad: 'Leasing: kiracı (VUK mük. 290)', alanlar: [['bugunku', 'Kira ödemelerinin bugünkü değeri', 1000000], ['toplam', 'Toplam kira ödemesi', 1300000], ['taksit', 'İlk taksit (KDV hariç)', 60000], ['faiz', 'Taksitteki faiz', 25000], KDV],
          fis: (p) => [
            [1, 'B', '260', 'Haklar', p.bugunku], [1, 'B', '302', 'Ertelenmiş Finansal Kiralama Borçlanma Maliyetleri (-)', p.toplam - p.bugunku], [1, 'A', '301', 'Finansal Kiralama İşlemlerinden Borçlar', p.toplam, 'Bir yılı aşan kısım 401 / 402'],
            [2, 'B', '301', 'Finansal Kiralama İşlemlerinden Borçlar', p.taksit], [2, 'B', '191', 'İndirilecek KDV', y(p.taksit, p.kdv)], [2, 'A', '102', 'Bankalar', p.taksit + y(p.taksit, p.kdv)],
            [3, 'B', '780', 'Finansman Giderleri', p.faiz], [3, 'A', '302', 'Ertelenmiş Finansal Kiralama Borçlanma Maliyetleri (-)', p.faiz]
          ]
        },
        {
          id: 'faktoring', ad: 'Faktoring: gayrikabili rücu temlik', alanlar: [['alacak', 'Temlik edilen alacak', 200000], ['faiz', 'Faktoring faizi', 16000], ['komisyon', 'Komisyon', 2000], ['bsmv', 'BSMV (%)', oran('bsmv', 5)]],
          fis: (p) => { const g = p.faiz + p.komisyon; const b = y(g, p.bsmv); return [[1, 'B', '102', 'Bankalar', p.alacak - g - b], [1, 'B', '780', 'Finansman Giderleri – Faiz ve Komisyon', g], [1, 'B', '780', 'Finansman Giderleri – BSMV', b, 'BSMV indirilemez, giderdir'], [1, 'A', '120', 'Alıcılar', p.alacak, 'Rücu hakkı varsa alacak bilançoda kalır, tahsilat kısa vadeli borç (300) yazılır (TFRS 9)']]; }
        },
        {
          id: 'banka', ad: 'Banka: kredi kullandırımı ve faiz tahakkuku (özel plan)', alanlar: [['kredi', 'Kredi', 1000000], ['faiz', 'Dönem faizi', 35000]],
          fis: (p) => [[1, 'B', 'BNK-KREDİ', 'Krediler', p.kredi, 'BDDK Tek Düzen Hesap Planı'], [1, 'A', 'BNK-MEVDUAT', 'Müşteri Mevduatı', p.kredi], [2, 'B', 'BNK-FAİZ REESK.', 'Kredi Faiz Tahakkuk ve Reeskontları', p.faiz], [2, 'A', 'BNK-FAİZ GELİRİ', 'Kredilerden Alınan Faizler', p.faiz]]
        },
        {
          id: 'sigorta', ad: 'Sigorta: prim üretimi ve KPK (özel plan)', alanlar: [['prim', 'Yazılan prim', 120000], ['kpk', 'Kazanılmamış prim', 90000], ['bsmv', 'BSMV (%)', oran('bsmv', 5)]],
          fis: (p) => [[1, 'B', 'SGT-SİGORTALI', 'Sigortalılardan Alacaklar', p.prim + y(p.prim, p.bsmv)], [1, 'A', 'SGT-YAZILAN PRİM', 'Yazılan Primler', p.prim, 'Sigortacılık Hesap Planı (SEDDK)'], [1, 'A', 'SGT-BSMV', 'Ödenecek BSMV', y(p.prim, p.bsmv)], [2, 'B', 'SGT-KPK DEĞ.', 'Kazanılmamış Primler Karşılığı Değişimi', p.kpk], [2, 'A', 'SGT-KPK', 'Kazanılmamış Primler Karşılığı', p.kpk, 'TFRS 17 uygulayanda ölçüm farklıdır']]
        }
      ]
    }
  ];

  const FOLD = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  const fold = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîû]/g, (c) => FOLD[c]);

  // Metinden sektör: kelime başı eşleşmesi (kısa kısaltmalarda tam kelime); tek ve net kazanan yoksa '' (yanlış sektör dayatmaz)
  function algila(metin) {
    const n = ` ${fold(metin).replace(/[^a-z0-9/-]+/g, ' ')} `;
    const puan = SEKTORLER.map((s) => [s.id, s.anahtar.filter((k) => n.includes(` ${k.replace(/[^a-z0-9/-]+/g, ' ')}${k.length < 5 ? ' ' : ''}`)).length]).sort((a, b) => b[1] - a[1]);
    return puan[0][1] > 0 && puan[0][1] > puan[1][1] ? puan[0][0] : '';
  }

  function denge(satirlar) {
    const f = {};
    (satirlar || []).forEach((s) => { const k = String(s.fis || '1'); (f[k] = f[k] || { fis: k, borc: 0, alacak: 0 }); f[k].borc = r2(f[k].borc + (Number(s.borc) || 0)); f[k].alacak = r2(f[k].alacak + (Number(s.alacak) || 0)); });
    const fisler = Object.values(f).map((x) => ({ ...x, fark: r2(x.borc - x.alacak) }));
    const borc = r2(fisler.reduce((t, x) => t + x.borc, 0)); const alacak = r2(fisler.reduce((t, x) => t + x.alacak, 0));
    return { borc, alacak, fark: r2(borc - alacak), fisler, denk: fisler.length > 0 && fisler.every((x) => x.fark === 0) };
  }

  const bul = (id) => SEKTORLER.find((s) => s.id === id) || null;
  function uret(sektorId, senaryoId, degerler = {}) {
    const s = bul(sektorId); const n = s && s.senaryolar.find((x) => x.id === senaryoId);
    if (!n) throw new Error('Senaryo bulunamadı.');
    const p = {};
    n.alanlar.forEach(([k, ad, v]) => {
      p[k] = degerler[k] === undefined ? v : degerler[k];
      if (!Number.isFinite(p[k]) || p[k] < 0) throw new Error(`${ad}: sıfır veya pozitif bir sayı gir.`);
    });
    const satirlar = n.fis(p).map(([fis, ba, kod, ad, tutar, not]) => {
      const t = r2(tutar);
      if (!Number.isFinite(t) || t < 0) throw new Error(`Girilen tutarlar tutarsız: ${ad} negatif çıkıyor.`);
      return { fis: String(fis), kod, ad, borc: ba === 'B' ? t : 0, alacak: ba === 'A' ? t : 0, not: not || '' };
    }).filter((x) => x.borc || x.alacak);
    return { sektor: s.ad, senaryo: n.ad, uyari: s.ozelPlan || '', satirlar, denge: denge(satirlar) };
  }

  // Stüdyo istemine kısa bağlam (yalnız seçilen/algılanan sektör)
  function istemBaglami(id) {
    const s = bul(id);
    if (!s) return '';
    const kodlar = new Map();
    s.senaryolar.forEach((n) => uret(s.id, n.id).satirlar.forEach((x) => kodlar.set(x.kod, x.ad.replace(/ – .*/, ''))));
    return `[SEKTÖR: ${s.ad}] Tipik işlemler: ${s.senaryolar.map((n) => n.ad).join('; ')}. Sık hesaplar: ${[...kodlar].map(([k, a]) => `${k} ${a}`).join(', ')}.${s.ozelPlan ? ` UYARI: ${s.ozelPlan}` : ''}`;
  }

  return { SEKTORLER, algila, denge, uret, bul, istemBaglami };
}));
