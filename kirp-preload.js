'use strict';
// Bölge kırpma penceresinin köprüsü: yalnız dondurulmuş görüntüyü alır, seçilen dikdörtgeni yollar.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kirp', {
  gorsel(fn) { ipcRenderer.once('kirp-gorsel', (_e, url) => fn(url)); ipcRenderer.send('kirp-hazir'); },
  bitti(r) { ipcRenderer.send('kirp-sonuc', r ? { x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h) } : null); }
});
