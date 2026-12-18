// Runs in the renderer's sandbox, with context isolation. It exposes one function, limited to the
// channels of the contract; `ipcRenderer` itself never reaches the page.
import { contextBridge, ipcRenderer } from 'electron';

import { BRIDGE_KEY, isIpcChannel, type JadeBridge } from '../shared/ipc';

const bridge: JadeBridge = {
  invoke: (channel, input) => {
    if (!isIpcChannel(channel)) {
      return Promise.resolve({ ok: false, code: 'forbidden', message: 'Unknown call.' });
    }
    return ipcRenderer.invoke(channel, input);
  },
};

contextBridge.exposeInMainWorld(BRIDGE_KEY, bridge);
