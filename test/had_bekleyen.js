'use strict';
// Sınama yardımcısı: tabloda kesinleşmiş bir haddi, verilen yıl için geçici olarak "bekliyor" (tutarı işlenmemiş) gösterir.
// 2027 tutarları işlendikten sonra "haddi işlenmemiş yılda önceki yılın tutarı ya da tahmin kullanılmaz" kuralı bu yolla sınanır;
// işlev bitince tablo eski hâline döner. Modüller haddi çağrı anında MUH.hadBul / MUH.hadDegeri ile okuduğu için yeterlidir.
const MUH = require('../renderer/tr_muhasebe_2026');

function bekleyenle(anahtarlar, yil, fn) {
  const asil = { hadBul: MUH.hadBul, hadDegeri: MUH.hadDegeri };
  const sahte = (a, gun) => (anahtarlar.includes(a) && String(gun).startsWith(`${yil}-`)
    ? Object.freeze({ deger: null, yil, baslangic: `${yil}-01-01`, bitis: `${yil}-12-31`, durum: 'bekliyor', kaynak: 'Sınama tebliği', anahtar: a, ad: MUH.HADLER[a].ad, birim: MUH.HADLER[a].birim }) : null);
  MUH.hadBul = (a, gun) => sahte(a, gun) || asil.hadBul(a, gun);
  MUH.hadDegeri = (a, gun) => (sahte(a, gun) ? null : asil.hadDegeri(a, gun));
  try { return fn(); } finally { Object.assign(MUH, asil); }
}

module.exports = { bekleyenle };
