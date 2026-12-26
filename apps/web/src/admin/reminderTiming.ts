// Example arrival: 8:30 am on Saturday 13 February 2027, Melbourne time (UTC+11).
const SAMPLE_ARRIVAL_MS = Date.UTC(2027, 1, 12, 21, 30);
const HOUR_MS = 3_600_000;

/** Plain-English send times for the Settings preview, or null when the lead times are not valid together. */
export function reminderTimingPreview(firstHours: number, finalHours: number): string | null {
  const valid = Number.isInteger(firstHours) && Number.isInteger(finalHours)
    && firstHours >= 1 && firstHours <= 168 && finalHours >= 1 && finalHours < firstHours;
  if (!valid) return null;
  const sendAt = (hours: number) => new Date(SAMPLE_ARRIVAL_MS - hours * HOUR_MS).toLocaleString('en-AU', {
    timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
  });
  return `For an arrival at 8:30 am on Saturday 13 February, event details and the first payment reminder go out ${sendAt(firstHours)}. The final payment reminder goes out ${sendAt(finalHours)}.`;
}
