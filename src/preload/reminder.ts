import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';

const api: Seorap.ReminderApi = {
  onShow: (cb) => {
    ipcRenderer.on('reminder', (_e: IpcRendererEvent, cards: unknown) =>
      cb(cards as Seorap.ReminderCard[]),
    );
  },
  act: (key, action) => ipcRenderer.send('reminder:act', key, action),
  resize: (height) => ipcRenderer.send('reminder:resize', height),
};

contextBridge.exposeInMainWorld('reminder', api);
