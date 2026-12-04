/**
 * Standard Patient ID Format: P001, P002, ..., P999, P1000, ...
 * Central helper used exclusively by repositories inside atomic transactions.
 */
export function formatPatientId(numericSequence: number): string {
  if (!Number.isInteger(numericSequence) || numericSequence < 1) {
    throw new Error('Patient ID sequence number must be a positive integer.');
  }
  const padded =
    numericSequence < 1000
      ? String(numericSequence).padStart(3, '0')
      : String(numericSequence);
  return `P${padded}`;
}

export function parsePatientIdNumber(patientId: string): number | null {
  const match = /^P(\d+)$/i.exec(patientId.trim());
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isInteger(num) && num >= 1 ? num : null;
}

/**
 * Computes the next safely available patient ID from existing IDs.
 * - If P001, P002, P003 exist -> returns P004.
 * - If P001, P002, P004 exist -> returns P003 (if genuinely unused).
 * - Never collides with any existing ID string.
 */
export function computeNextAvailablePatientId(existingIds: string[]): string {
  const existingSet = new Set(existingIds.map((id) => id.trim().toUpperCase()));
  const usedNumbers = new Set<number>();

  for (const id of existingIds) {
    const num = parsePatientIdNumber(id);
    if (num !== null) {
      usedNumbers.add(num);
    }
  }

  let candidate = 1;
  while (
    usedNumbers.has(candidate) ||
    existingSet.has(formatPatientId(candidate))
  ) {
    candidate += 1;
  }

  return formatPatientId(candidate);
}
