/**
 * Public entry point of the core package.
 *
 * Core holds every business rule (schema, scheduling, prompts, drafting client, capture script,
 * sync merge). It must not import Node, Electron, React, React Native or Expo modules; platform
 * capabilities are injected by the apps. See docs/adr/002-monorepo-and-core-boundary.md.
 */

export * from './capture/index';
export * from './claude/index';
export * from './consent/index';
export * from './db/index';
export * from './design/index';
export * from './i18n/index';
export * from './media/index';
export type * from './ports';
export * from './scheduling/index';
export * from './schema/index';
export * from './sync/index';
export * from './viewmodels/index';
