/**
 * A ref for the main area of a screen with keyboard shortcuts: it takes the focus when the screen
 * appears. After a click in the sidebar the focus would otherwise stay on that button, where
 * Space means "press this button" and not what the screen says it does.
 */
export function focusOnMount(node: HTMLElement | null): void {
  node?.focus();
}
