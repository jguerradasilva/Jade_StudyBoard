// Small inline icons. Decorative: the text next to an icon always says the same thing.

export function CheckIcon() {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3 8.5l3.2 3.2L13 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WarningIcon() {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M8 2.5l6 10.5H2L8 2.5zM8 6.5v3M8 11.2v.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StrokeIcon({ path }: { path: string }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BackIcon() {
  return <StrokeIcon path="M9.5 3.5L5 8l4.5 4.5" />;
}

export function ForwardIcon() {
  return <StrokeIcon path="M6.5 3.5L11 8l-4.5 4.5" />;
}

export function ReloadIcon() {
  return <StrokeIcon path="M12.5 8a4.5 4.5 0 1 1-1.4-3.3M12.6 2.6v2.6H10" />;
}

export function StopIcon() {
  return <StrokeIcon path="M4.5 4.5l7 7M11.5 4.5l-7 7" />;
}

/** An arrow leaving a box: the page opens outside the app. */
export function OutsideIcon() {
  return <StrokeIcon path="M9 3h4v4M13 3L7.500 8.500M11 9.500V13H3V5h3.500" />;
}

export function FlagIcon() {
  return <StrokeIcon path="M4 14V2.500M4 3h7.500l-1.500 2.750L11.500 8.500H4" />;
}

export function CrossIcon() {
  return <StrokeIcon path="M4 4l8 8M12 4l-8 8" />;
}

export function TrashIcon() {
  return (
    <StrokeIcon path="M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.500 8.500h6l.500-8.500M6.750 7v3.500M9.250 7v3.500" />
  );
}

export function PlusIcon() {
  return <StrokeIcon path="M8 3.500v9M3.500 8h9" />;
}

export function PencilIcon() {
  return <StrokeIcon path="M3 13l.600-2.600 7-7 2 2-7 7L3 13zM9.500 4.500l2 2" />;
}

// The tools of the notebook (ADR 029).
export function TextIcon() {
  return <StrokeIcon path="M3.500 4V3h9v1M8 3v10M6.500 13h3" />;
}

export function HighlighterIcon() {
  return <StrokeIcon path="M9.500 2.500l4 4-5.500 5.500H5v-3zM3 14h10M7.500 4.500l4 4" />;
}

export function EraserIcon() {
  return <StrokeIcon path="M6.500 13L3 9.500l6.500-6.500 4 4-6 6zM6.500 13H13M5.750 6.750l4 4" />;
}

export function UndoIcon() {
  return <StrokeIcon path="M6 4L3 7l3 3M3 7h6.500a3 3 0 010 6H7" />;
}

export function RedoIcon() {
  return <StrokeIcon path="M10 4l3 3-3 3M13 7H6.500a3 3 0 000 6H9" />;
}

// Icons of the rail: 20 px, drawn on a 20-unit grid with a 1.5 stroke.
function RailIcon({ d }: { d: string }) {
  return (
    <svg className="rail-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A window with its side bar and an arrow pointing at it: the side bars are put away. */
export function HideBarsIcon() {
  return <RailIcon d="M3 4h14v12H3zM7.500 4v12M13.500 8l-2 2 2 2" />;
}

/** A small arrow pointing into the window: the side bars come back. */
export function ShowBarsIcon() {
  return <StrokeIcon path="M6 3.500L10.500 8 6 12.500" />;
}

export function BoardIcon() {
  return <RailIcon d="M3.5 3.5h5.5v7H3.5zM11 3.5h5.5v4H11zM11 9.5h5.5v7H11zM3.5 12.5h5.5v4H3.5z" />;
}

export function CardsIcon() {
  return <RailIcon d="M6.5 6V4.5h9.5v9.5h-1.5M4 6.5h9.5V16H4zM6.5 10.8l1.6 1.6 3-3.3" />;
}

export function BrowserIcon() {
  return (
    <RailIcon d="M10 3a7 7 0 100 14 7 7 0 000-14zM3 10h14M10 3c2 2 2.8 4.4 2.8 7S12 15 10 17M10 3C8 5 7.2 7.400 7.2 10S8 15 10 17" />
  );
}

export function NotebookIcon() {
  return (
    <RailIcon d="M5.500 3h9.500v14H5.500zM3.500 6.500h3M3.500 10h3M3.500 13.500h3M9 7h3.500M9 10h3.500" />
  );
}

export function CalendarIcon() {
  return (
    <RailIcon d="M3.500 5h13v11.500h-13zM3.500 8.500h13M7 3v3.500M13 3v3.500M7 11.500h2M11 11.500h2M7 14h2" />
  );
}

export function MusicIcon() {
  return (
    <RailIcon d="M7.500 15V5l8-1.500V13M7.500 15a2 2 0 11-4 0 2 2 0 014 0zM15.500 13a2 2 0 11-4 0 2 2 0 014 0z" />
  );
}

/** The square of a player's stop button. */
export function StopMusicIcon() {
  return <RailIcon d="M6.500 6.500h7v7h-7z" />;
}

export function SettingsIcon() {
  return (
    <RailIcon d="M4 6h5M13 6h3M4 10h2M10 10h6M4 14h7M15 14h1M11 4.500v3M8 8.500v3M13 12.500v3" />
  );
}

export function TimerIcon() {
  return <RailIcon d="M10 5.500a6 6 0 100 12 6 6 0 000-12zM10 8.500V11.500l2 1.500M8 2.500h4" />;
}
