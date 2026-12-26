import { describe, expect, it } from 'vitest';
import { fieldLabel, label } from './labels';

describe('labels', () => {
  it('words known codes and passes anything else through', () => {
    expect(label('delivery_outcome_unknown')).toBe('the email service didn’t confirm it');
    expect(label('550 Mailbox unavailable')).toBe('550 Mailbox unavailable');
    expect(fieldLabel('parentMobile')).toBe('Parent mobile');
    expect(fieldLabel('memberAssociationId')).toBe('Member association');
  });
});
