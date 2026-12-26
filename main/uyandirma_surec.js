'use strict';
/* "Hey Copilot" motoru: main/uyandirma.js'in açtığı ayrı süreç. Ses çerçevesi alır, yalnız "uyandı" der; ağa ve diske yazmaz.
 * Elle deneme (npm run wake:indir sonunda da çalışır): node main/uyandirma_surec.js --dene */

// sherpa-onnx, 1,5 sn sessizlikten sonra akışı kendiliğinden sıfırlar; söz tam o ana denk gelirse duyulmaz. Bu yüzden akış 1,2 sn'de bir
// yenilenir ve son 1,6 sn ona baştan dinletilir: bir pencerede kaçan söz sonrakinde bütündür. Rastgele anlarda söylenen 603 sentetik sözde
// yakalama (Orta) %80'den %87'ye çıktı; yük bir çekirdeğin ~%3'ü. Akış sıfırlanarak yeniden kullanılır: yeni akış açmak belleği doldurur.
const YENILE = 1.2 * 16000; // örnek
const GECMIS = 1.6 * 16000;

function motor(sherpa, yolla) {
  let kws = null;
  let akis = null;
  let gecmis = [];  // son 1,6 sn
  let sayac = 0;    // son yenilemeden beri gelen örnek
  const ver = (kare) => akis.acceptWaveform({ sampleRate: 16000, samples: kare });
  const bastan = () => { kws.reset(akis); gecmis = []; sayac = 0; };
  return (m) => {
    if (m.t === 'kur') {
      kws = new sherpa.KeywordSpotter(m.ayar);
      akis = kws.createStream();
      yolla({ t: 'hazir' });
    } else if (m.t === 'yeni') {
      bastan();
    } else if (m.t === 'ses') {
      if (sayac >= YENILE) {
        kws.reset(akis);
        gecmis.forEach(ver);
        sayac = 0;
      }
      sayac += m.kare.length;
      gecmis.push(m.kare);
      while (gecmis.reduce((a, k) => a + k.length, 0) > GECMIS) gecmis.shift();
      ver(m.kare);
      while (kws.isReady(akis)) {
        kws.decode(akis);
        if (!kws.getResult(akis).keyword) continue;
        bastan();
        yolla({ t: 'uyandi' });
        return;
      }
    }
  };
}

if (process.parentPort) {
  const isle = motor(require('sherpa-onnx-node'), (m) => process.parentPort.postMessage(m));
  process.parentPort.on('message', (e) => isle(e.data));
} else if (require.main === module && process.argv.includes('--dene')) {
  const { motorAyari } = require('./uyandirma.js');
  const isle = motor(require('sherpa-onnx-node'), (m) => console.log(m.t));
  isle({ t: 'kur', ayar: motorAyari(require('path').join(__dirname, '..'), 'orta') });
  isle({ t: 'ses', kare: new Float32Array(16000) });
}

module.exports = { motor };
