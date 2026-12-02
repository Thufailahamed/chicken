import { describe, it, expect } from 'vitest';
import { setup } from './helpers';
describe('bootstrap', () => {
  it('creates org config', async () => {
    const t = await setup();
    expect(t.ids.cages.length).toBe(3);
    expect(t.trialBalanced()).toBe(true);
  });
});
