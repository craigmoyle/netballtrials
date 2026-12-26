import { describe, expect, it } from 'vitest';
import { reminderTimingPreview } from './reminderTiming';

describe('reminderTimingPreview', () => {
  it('shows the send time for each reminder against the example arrival', () => {
    const text = reminderTimingPreview(24, 1)!;
    expect(text).toMatch(/first payment reminder go out Friday 12 February at 8:30 am/);
    expect(text).toMatch(/final payment reminder goes out Saturday 13 February at 7:30 am/);
  });

  it('returns nothing when the final reminder is not sooner than the first', () => {
    expect(reminderTimingPreview(24, 24)).toBeNull();
    expect(reminderTimingPreview(1, 1)).toBeNull();
    expect(reminderTimingPreview(169, 1)).toBeNull();
  });
});
