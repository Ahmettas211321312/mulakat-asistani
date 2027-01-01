'use strict';
/* ============================================================
 * Copilot PRO — Preload köprüsü
 * Renderer artık Node erişimi olmadan (contextIsolation + sandbox) çalışır.
 * Yalnızca aşağıdaki beyaz listedeki kanallar açıktır.
 * ============================================================ */
const { contextBridge, ipcRenderer } = require('electron');

const SEND = new Set([
  'db-set', 'db-merge', 'set-opacity', 'hide-window', 'quit-app', 'set-protection', 'toggle-cam-mode',
  'clipboard-write', 'edit-cmd', 'llm-start', 'llm-abort', 'web-abort', 'net-warm', 'listening-state', 'reload-app', 'rehber-ac', 'goz-modu', 'goz-yukseklik',
  'pencere-kucult', 'pencere-buyut',
  'uyandirma-ses', 'uyandirma-dur', 'uyandirma-tetik', 'ekran2-durum'
]);
const INVOKE = new Set(['db-health', 'db-flush', 'db-path', 'capture-screen', 'export-log', 'export-backup', 'crop-screen', 'xlsx-write', 'xlsx-read', 'studio-save', 'belge-yakala', 'fis-ekran', 'rapor-pdf', 'app-info', 'web-fetch', 'update-status', 'update-check', 'update-install', 'mevzuat-denetle', 'mevzuat-denetim-durdur', 'mevzuat-uygula', 'mevzuat-sifirla', 'uyandirma-durum', 'uyandirma-basla', 'sesli-islem', 'baglanti-ac', 'bildirim-izin', 'bildirim-gonder', 'tcmb-kur', 'gist-istek', 'senkron-kaydet', 'ekran2-ac', 'ekran2-kapat', 'ekran2-bilgi', 'kopru-ac', 'kopru-kapat', 'kopru-bilgi', 'kopru-al', 'kopru-sil']);
const RECEIVE = new Set([
  'shortcut-conflict', 'cam-mode-changed', 'click-through-changed', 'trigger-screen-solve', 'trigger-ask',
  'trigger-cancel', 'trigger-refine', 'scroll-answers', 'llm-event', 'window-shown', 'update-status', 'goz-modu-changed', 'pencere-buyuk-changed', 'belge-isle', 'uyandirma-olay', 'sesli-komut', 'mevzuat-ac', 'mevzuat-denetim-durum', 'ekran2-olay', 'kopru-olay'
]);

// Electron'a özel pencere özellikleri arayüzde bununla ayrılır (PWA'da window.electronAPI yoktur). İşlev ya da kanal taşımaz.
contextBridge.exposeInMainWorld('electronAPI', { pencere: true });

contextBridge.exposeInMainWorld('copilot', {
  loadDbSync() {
    try { return ipcRenderer.sendSync('db-load-sync') || {}; } catch { return {}; }
  },
  // Onaylı mevzuat güncellemelerinin dosya metni; yoksa null. Had tablosu kurulurken gerekir, bu yüzden eşzamanlıdır (renderer/mevzuat_override.js)
  mevzuatOverrideSync() {
    try { const m = ipcRenderer.sendSync('mevzuat-override-sync'); return typeof m === 'string' ? m : null; } catch { return null; }
  },
  send(channel, ...args) {
    if (SEND.has(channel)) ipcRenderer.send(channel, ...args);
  },
  invoke(channel, ...args) {
    if (!INVOKE.has(channel)) return Promise.reject(new Error(`İzinsiz kanal: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel, fn) {
    if (!RECEIVE.has(channel) || typeof fn !== 'function') return () => {};
    const wrapped = (_e, ...args) => fn(...args); // IPC event nesnesi renderer'a sızmaz
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  }
});
