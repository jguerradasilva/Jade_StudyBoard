// Preload of the toolbar only. The capture view has no preload.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spike', {
  navigate: (url) => ipcRenderer.send('spike:navigate', String(url)),
  back: () => ipcRenderer.send('spike:back'),
  forward: () => ipcRenderer.send('spike:forward'),
  reload: () => ipcRenderer.send('spike:reload'),
  capture: (options) =>
    ipcRenderer.send('spike:capture', { tiles: Boolean(options && options.tiles) }),
  onState: (listener) => {
    ipcRenderer.on('spike:state', (_event, state) => listener(state));
  },
});
