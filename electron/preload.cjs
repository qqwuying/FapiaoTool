const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fapiao', {
  openInvoices: () => ipcRenderer.invoke('app:openInvoices'),
  savePdf: (payload) => ipcRenderer.invoke('app:savePdf', payload),
  printPdf: (payload) => ipcRenderer.invoke('app:printPdf', payload),
  printPages: (payload) => ipcRenderer.invoke('app:printPages', payload),
  onPrintStatus: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('print:status', listener);
    return () => ipcRenderer.removeListener('print:status', listener);
  },
  chooseFolder: () => ipcRenderer.invoke('app:chooseFolder'),
  getPaths: () => ipcRenderer.invoke('app:getPaths'),
  openFile: (filePath) => ipcRenderer.invoke('app:openFile', filePath),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  platform: process.platform,
});
