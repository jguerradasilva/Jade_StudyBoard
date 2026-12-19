import { LOGO_PATH, LOGO_VIEW_BOX } from '@jade/core/design';

/** The heart of Jade StudyBoard (ADR 025). Decorative: the name is always written next to it. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox={LOGO_VIEW_BOX}
      aria-hidden="true"
      focusable="false"
    >
      <path d={LOGO_PATH} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/** The name as it is written in the app: "Jade" light, "StudyBoard" strong. */
export function Wordmark() {
  return (
    <span className="brand-name">
      Jade <strong>StudyBoard</strong>
    </span>
  );
}
