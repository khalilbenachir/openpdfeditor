import { describe, expect, it } from 'vitest';
import { OPS_SCHEMA_VERSION } from './index';

describe('pdf-ops', () => {
  it('starts at schema version 0 until Phase 2 defines v1', () => {
    expect(OPS_SCHEMA_VERSION).toBe(0);
  });
});
