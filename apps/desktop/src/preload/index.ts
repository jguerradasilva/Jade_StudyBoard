// Runs in the renderer's sandbox, with context isolation. It exposes two functions, limited to the
// channels and events of the contract; `ipcRenderer` itself never reaches the page.
import { contextBridge, ipcRenderer } from 'electron';

import { BRIDGE_KEY, isIpcChannel, isIpcEvent, type JadeBridge } from '../shared/ipc';

const bridge: JadeBridge = {
  invoke: (channel, input) => {
    if (!isIpcChannel(channel)) {
      return Promise.resolve({ ok: false, code: 'forbidden', message: 'Unknown call.' });
    }
    return ipcRenderer.invoke(channel, input);
  },
  on: (event, listener) => {
    if (!isIpcEvent(event)) return () => undefined;
    // The page gets the payload only, never Electron's event object.
    const forward = (_event: unknown, payload: Parameters<typeof listener>[0]) => {
      listener(payload);
    };
    ipcRenderer.on(event, forward);
    return () => {
      ipcRenderer.removeListener(event, forward);
    };
  },
};

contextBridge.exposeInMainWorld(BRIDGE_KEY, bridge);
