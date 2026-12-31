import { describe, expect, it } from 'vitest';
import { LOGO_SIDE, logoSize } from './logo-image';

describe('the stored size of a logo', () => {
  it('is reduced to the largest side, proportions kept', () => {
    expect(logoSize(1200, 600)).toEqual({ width: LOGO_SIDE, height: LOGO_SIDE / 2 });
    expect(logoSize(600, 1200)).toEqual({ width: LOGO_SIDE / 2, height: LOGO_SIDE });
  });
  it('is never enlarged, and never empty', () => {
    expect(logoSize(64, 40)).toEqual({ width: 64, height: 40 });
    expect(logoSize(5000, 1)).toEqual({ width: LOGO_SIDE, height: 1 });
  });
});
