import { POSITIONS } from '@netball-trials/types';
import { z } from 'zod';
import { isCalendarDate } from '../validation/date';

export const positionSchema = z.enum(POSITIONS);
export type RegistrationPosition = z.infer<typeof positionSchema>;

export function positionsAreDistinct(data: {
  rank1Position: string;
  rank2Position?: string;
  rank3Position?: string;
}): boolean {
  const chosen = [data.rank1Position, data.rank2Position, data.rank3Position].filter(
    (value): value is string => Boolean(value),
  );
  return new Set(chosen).size === chosen.length;
}

export const registrationInputSchema = z
  .object({
    playerFirstName: z.string().trim().min(1).max(80),
    playerLastName: z.string().trim().min(1).max(80),
    dateOfBirth: z.string().refine(isCalendarDate, 'must be a real YYYY-MM-DD date'),
    parentName: z.string().trim().min(1).max(120),
    parentEmail: z.string().trim().toLowerCase().pipe(z.email().max(320)),
    parentMobile: z
      .string()
      .trim()
      .regex(/^[0-9 +()-]{6,20}$/, 'must be a contactable phone number'),
    memberAssociation: z.string().trim().min(1).max(80),
    rank1Position: positionSchema,
    rank2Position: positionSchema.optional(),
    rank3Position: positionSchema.optional(),
    optInExtraPositions: z.boolean().default(false),
    parentAuthorityConfirmed: z.literal(true),
    eligibilityConfirmed: z.literal(true),
    // Required for All Abilities events only, which the service checks once it has the event.
    allAbilitiesConsent: z.boolean().optional(),
  })
  .refine(positionsAreDistinct, {
    message: 'positions must be distinct',
    path: ['rank2Position'],
  })
  .refine((data) => !data.rank3Position || Boolean(data.rank2Position), {
    message: 'a third position requires a second position',
    path: ['rank3Position'],
  });

export type RegistrationInput = z.input<typeof registrationInputSchema>;
export type RegistrationValues = z.output<typeof registrationInputSchema>;
