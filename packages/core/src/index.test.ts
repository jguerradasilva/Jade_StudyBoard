import { describe, expect, it } from 'vitest';

import { EXPORT_SCHEMA_VERSION } from './index';

describe('core entry point', () => {
  it('exposes the export schema version from the brief', () => {
    expect(EXPORT_SCHEMA_VERSION).toBe(1);
  });
});
