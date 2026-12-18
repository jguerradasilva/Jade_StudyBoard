/**
 * Public entry point of the core package.
 *
 * Core holds every business rule (schema, scheduling, prompts, drafting client, capture script,
 * sync merge). It must not import Node, Electron, React, React Native or Expo modules; platform
 * capabilities are injected by the apps. See docs/adr/002-monorepo-and-core-boundary.md.
 */

/** Version of the JSON export format described in docs/brief.md. */
export const EXPORT_SCHEMA_VERSION = 1;
