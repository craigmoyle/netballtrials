// Plain words for the codes the API sends, so they are not shown raw. Unknown values pass through,
// because delivery errors can also be sentences from the email service.
const LABELS: Record<string, string> = {
  PENDING: 'Pending',
  PAID: 'Paid',
  EXPIRED: 'Expired',
  FAILED: 'Failed',
  WITHDRAWN: 'Withdrawn',
  DUPLICATE: 'Duplicate',
  ADMIN: 'Admin',
  PARENT: 'Parent',
  SYSTEM: 'System',
  VOLUNTEER: 'Volunteer',
  participants: 'Families',
  associations: 'Associations',
  association: 'Association message',
  message: 'Message',
  confirmation: 'Confirmation',
  checkout: 'Payment link',
  reminder: 'Reminder',
  'email-change': 'Email change',
  'payment-24h': 'Payment reminder (24 hours)',
  'payment-1h': 'Payment reminder (1 hour)',
  'payment-1h-admin-warning': 'Unpaid warning to the club',
  delivery_outcome_unknown: 'the email service didn’t confirm it',
  delivery_interrupted_after_claim: 'sending was interrupted',
  delivery_batch_mismatch: 'it didn’t match an earlier send',
  delivery_not_attempted: 'it wasn’t sent',
};

export const label = (code: string): string => LABELS[code] ?? code;

/** "parentMobile" -> "Parent mobile". */
export function fieldLabel(field: string): string {
  if (field === 'ageFlagged') return 'Age check';
  const words = field.replace(/Id$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
