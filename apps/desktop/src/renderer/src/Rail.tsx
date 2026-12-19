// The rail of the frame (ADR 025): one button per area of the suite, the same on every screen.
import type { ReactNode } from 'react';

import {
  BoardIcon,
  BrowserIcon,
  CalendarIcon,
  CardsIcon,
  NotebookIcon,
  SettingsIcon,
} from './icons';
import { t } from './i18n';
import { Logo } from './Logo';
import type { Area } from './view';

const AREAS: readonly { area: Area; icon: () => ReactNode }[] = [
  { area: 'board', icon: BoardIcon },
  { area: 'cards', icon: CardsIcon },
  { area: 'browser', icon: BrowserIcon },
  { area: 'notebook', icon: NotebookIcon },
  { area: 'calendar', icon: CalendarIcon },
];

interface RailProps {
  area: Area;
  onOpen: (area: Area) => void;
  /** Shown under the areas, above Settings: the Pomodoro timer. */
  children?: ReactNode;
}

function RailButton({
  area,
  current,
  icon: Icon,
  onOpen,
}: {
  area: Area;
  current: boolean;
  icon: () => ReactNode;
  onOpen: (area: Area) => void;
}) {
  return (
    <button
      type="button"
      className="rail-item"
      aria-current={current ? 'page' : undefined}
      onClick={() => {
        onOpen(area);
      }}
    >
      <Icon />
      <span>{t().rail[area]}</span>
    </button>
  );
}

export function Rail({ area, onOpen, children }: RailProps) {
  return (
    <nav className="rail" aria-label={t().rail.areas}>
      <div className="rail-logo">
        <Logo size={30} />
      </div>
      <ul className="rail-list">
        {AREAS.map((item) => (
          <li key={item.area}>
            <RailButton {...item} current={area === item.area} onOpen={onOpen} />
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
      </div>
    </nav>
  );
}
