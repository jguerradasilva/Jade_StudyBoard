// The rail of the frame (ADR 025): one button per area of the suite, the same on every screen.
import type { ReactNode } from 'react';

import {
  BoardIcon,
  BrowserIcon,
  CalendarIcon,
  CardsIcon,
  HideBarsIcon,
  MusicIcon,
  NotebookIcon,
  SettingsIcon,
} from './icons';
import { t } from './i18n';
import { Logo } from './Logo';
import { SIDE_BARS_SHORTCUT } from './useSideBars';
import type { Area } from './view';

const AREAS: readonly { area: Area; icon: () => ReactNode }[] = [
  { area: 'board', icon: BoardIcon },
  { area: 'cards', icon: CardsIcon },
  { area: 'browser', icon: BrowserIcon },
  { area: 'notebook', icon: NotebookIcon },
  { area: 'calendar', icon: CalendarIcon },
  { area: 'music', icon: MusicIcon },
];

interface RailProps {
  area: Area;
  onOpen: (area: Area) => void;
  /** Music is making sound (ADR 031): the Music button says so on every screen. */
  musicPlaying: boolean;
  /** Puts the rail and the side panel away. */
  onHide: () => void;
  /** Shown under the areas, above Settings: the Pomodoro timer. */
  children?: ReactNode;
}

function RailButton({
  area,
  current,
  icon: Icon,
  onOpen,
  playing = false,
}: {
  area: Area;
  current: boolean;
  icon: () => ReactNode;
  onOpen: (area: Area) => void;
  /** For Music: a mark on the button, and the words for a screen reader. */
  playing?: boolean;
}) {
  return (
    <button
      type="button"
      className={playing ? 'rail-item playing' : 'rail-item'}
      aria-current={current ? 'page' : undefined}
      onClick={() => {
        onOpen(area);
      }}
    >
      <Icon />
      <span>{t().rail[area]}</span>
      {playing && <span className="visually-hidden">{t().rail.musicPlaying}</span>}
    </button>
  );
}

export function Rail({ area, onOpen, musicPlaying, onHide, children }: RailProps) {
  return (
    <nav className="rail" aria-label={t().rail.areas}>
      <div className="rail-logo">
        <Logo size={30} />
      </div>
      <ul className="rail-list">
        {AREAS.map((item) => (
          <li key={item.area}>
            <RailButton
              {...item}
              current={area === item.area}
              onOpen={onOpen}
              playing={item.area === 'music' && musicPlaying}
            />
          </li>
        ))}
      </ul>
      <div className="rail-end">
        {children}
        <RailButton
          area="settings"
          icon={SettingsIcon}
          current={area === 'settings'}
          onOpen={onOpen}
        />
        <button
          type="button"
          className="rail-item rail-hide"
          aria-label={t().rail.hideBars(SIDE_BARS_SHORTCUT)}
          title={t().rail.hideBars(SIDE_BARS_SHORTCUT)}
          onClick={onHide}
        >
          <HideBarsIcon />
          <span>{t().rail.hide}</span>
        </button>
      </div>
    </nav>
  );
}
