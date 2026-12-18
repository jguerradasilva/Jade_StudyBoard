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

export function CrossIcon() {
  return <StrokeIcon path="M4 4l8 8M12 4l-8 8" />;
}
