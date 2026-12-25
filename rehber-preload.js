'use strict';
// Ekran Rehberi köprüsü: yalnız sabit kanallar; dosya, süreç ve kabuk erişimi yok.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rehber', {
  durum(fn) {
    const listener = (_e, o) => fn(o);
    ipcRenderer.on('rehber-durum', listener);
    ipcRenderer.send('rehber-hazir');
    return () => ipcRenderer.removeListener('rehber-durum', listener);
  },
  komut(s) { ipcRenderer.send('rehber-komut', String(s)); },
  onay(no) { ipcRenderer.send('rehber-onay', Number(no)); },
  iptal() { ipcRenderer.send('rehber-iptal'); },
  dinle() { ipcRenderer.send('rehber-dinle'); },
  fare(v) { ipcRenderer.send('rehber-fare', !!v); }
});
