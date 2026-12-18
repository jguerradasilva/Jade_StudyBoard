import type { JadeBridge } from '../src/shared/ipc';

declare global {
  interface Window {
    jade: JadeBridge;
  }
}
