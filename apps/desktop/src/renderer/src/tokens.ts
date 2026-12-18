import { COLORS, FONT_FAMILY, RADII } from '@jade/core/design';

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** The design tokens as CSS variables: `selectedText` becomes `--selected-text`, and so on. */
export function designTokenVariables(): Record<string, string> {
  const variables: Record<string, string> = { '--font-family': FONT_FAMILY };
  for (const [name, value] of Object.entries(COLORS)) variables[`--${kebab(name)}`] = value;
  for (const [name, value] of Object.entries(RADII)) {
    variables[`--radius-${name}`] = `${String(value)}px`;
  }
  return variables;
}

/** Sets them through the style object, which the content security policy allows. */
export function applyDesignTokens(element: HTMLElement): void {
  for (const [name, value] of Object.entries(designTokenVariables())) {
    element.style.setProperty(name, value);
  }
}
