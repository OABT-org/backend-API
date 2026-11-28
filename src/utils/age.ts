/** Minimum age to hold an account. */
export const MIN_AGE = 13;
/** Age of majority — below this, a guardian's consent is required. */
export const ADULT_AGE = 18;
/** Current version of the Terms of Service / Privacy Policy users accept. */
export const CURRENT_TERMS_VERSION = process.env.TERMS_VERSION ?? '1.0';

/** Whole years between `dob` and `now` (UTC). */
export function ageFrom(dob: Date, now: Date = new Date()): number {
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

export function isMinor(dob: Date | undefined, now: Date = new Date()): boolean {
  return dob ? ageFrom(dob, now) < ADULT_AGE : false;
}
