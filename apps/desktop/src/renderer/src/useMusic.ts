// What the music pane is doing (ADR 031), kept up to date by the main process. The frame reads
// it too: the music plays on while another area is on show.
import { useEffect, useState } from 'react';

import type { MusicPaneState } from '../../shared/capture';
import { call } from './api';

const NO_MUSIC: MusicPaneState = {
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  loadError: null,
  capturing: false,
  signInRefused: false,
  open: false,
  audible: false,
};

export function useMusicState(): MusicPaneState {
  const [state, setState] = useState<MusicPaneState>(NO_MUSIC);
  useEffect(() => {
    let current = true;
    const stop = window.jade.on('music:stateChanged', (next) => {
      if (current) setState(next);
    });
    void call('music:state', null)
      .then((first) => {
        if (current) setState(first);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      stop();
    };
  }, []);
  return state;
}

/** Ends the music: the page of the pane is closed. */
export function stopMusic(): void {
  void call('music:stop', null).catch(() => undefined);
}
