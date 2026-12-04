export type TrimesterLabel = 'First' | 'Second' | 'Third';

export interface LmpCalculationResult {
  weeks: number;
  trimester: TrimesterLabel;
  estimatedDueDateIso: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function parseIsoDate(isoDate: string): Date | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return null;
  }
  const [year, month, day] = isoDate.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDisplayDate(isoDate?: string): string | null {
  if (!isoDate) return null;
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return null;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function calculateAgeFromDob(
  dobIso: string,
  referenceDate: Date = new Date()
): number | null {
  const dob = parseIsoDate(dobIso);
  if (!dob) return null;

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  if (dob > today) return null;

  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }

  return age >= 0 && age <= 110 ? age : null;
}

export function deriveTrimesterFromWeek(weeks: number): TrimesterLabel {
  if (weeks <= 12) return 'First';
  if (weeks <= 27) return 'Second';
  return 'Third';
}

/**
 * Estimates gestational age and EDD (Naegele's +280 days) ONLY when a valid LMP
 * date is explicitly known and provided. Never invents dates when LMP is unknown.
 */
export function calculatePregnancyFromLmp(
  lmpIso: string,
  referenceDate: Date = new Date()
): LmpCalculationResult | null {
  const lmp = parseIsoDate(lmpIso);
  if (!lmp) return null;

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const diffDays = Math.floor((today.getTime() - lmp.getTime()) / MS_PER_DAY);

  // Valid gestational window: 0 to 308 days (44 weeks)
  if (diffDays < 0 || diffDays > 308) {
    return null;
  }

  const weeks = Math.max(1, Math.min(42, Math.floor(diffDays / 7)));
  const edd = new Date(lmp.getTime() + 280 * MS_PER_DAY);

  return {
    weeks,
    trimester: deriveTrimesterFromWeek(weeks),
    estimatedDueDateIso: formatIsoDate(edd),
  };
}
