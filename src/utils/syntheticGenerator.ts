import type {
  HealthMeasurementEntry,
  PatientHealthMeasurements,
} from '@/types/measurements';

/**
 * Reproducible seeded PRNG (Mulberry32) and attribute-aware synthetic
 * missing-value generators for development dataset imports.
 */
export class SeededRandom {
  private state: number;

  constructor(seed = 20261205) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state += 0x6d2b79f5;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  intBetween(minInclusive: number, maxInclusive: number): number {
    return (
      minInclusive +
      Math.floor(this.next() * (maxInclusive - minInclusive + 1))
    );
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

const FIRST_NAMES = [
  'Asha',
  'Bhavani',
  'Chitra',
  'Deepika',
  'Ganga',
  'Hema',
  'Indira',
  'Janaki',
  'Kaveri',
  'Lalitha',
  'Malathi',
  'Nandini',
  'Padma',
  'Rekha',
  'Savitha',
  'Usha',
  'Vasudha',
  'Yamuna',
] as const;

const SURNAMES = [
  'Devi',
  'Gowda',
  'Kumari',
  'Naik',
  'Patel',
  'Rao',
  'Reddy',
  'Sharma',
  'Shetty',
  'Verma',
] as const;

const VILLAGES = [
  'Rampur Central',
  'Rampur North',
  'Rampur South',
  'Nandpur Hamlet',
  'Kishanpura',
  'Devanahalli Ward 2',
] as const;

export function generateVariedIndianName(rng: SeededRandom): string {
  return `${rng.pick(FIRST_NAMES)} ${rng.pick(SURNAMES)}`;
}

export function generateSyntheticVillage(rng: SeededRandom): string {
  return rng.pick(VILLAGES);
}

export function generateSyntheticMobile(rng: SeededRandom): string {
  const lead = rng.pick(['6', '7', '8', '9']);
  let rest = '';
  for (let i = 0; i < 9; i += 1) {
    rest += String(rng.intBetween(0, 9));
  }
  return `${lead}${rest}`;
}

export function generateConsistentDobFromAge(
  age: number,
  rng: SeededRandom,
  referenceDate = new Date()
): string {
  const birthYear = referenceDate.getFullYear() - age;
  const month = rng.intBetween(1, Math.max(1, referenceDate.getMonth() + 1));
  const day = rng.intBetween(1, 28);
  return `${birthYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function demoEntry(value: number, unit: string): HealthMeasurementEntry {
  return {
    value,
    unit,
    measurementSource: 'synthetic_demo_distribution',
    measurementStatus: 'estimated_demo',
    recordedAt: null,
    recordedByAshaId: null,
    isSynthetic: true,
  };
}

/**
 * Generates statistically informed, domain-consistent initial demo measurements
 * guided by observed dataset distributions (never repeating constants or inventing extremes).
 * Marked strictly as `estimated_demo` (isSynthetic: true) so UI/ASHA workflows never
 * confuse them with actual worker-recorded examinations.
 */
export function generateEstimatedDemoMeasurements(
  rng: SeededRandom,
  options?: {
    gestationalWeek?: number | null;
    careStatus?: 'routine' | 'follow-up' | 'flagged';
    otherNote?: string;
  }
): PatientHealthMeasurements {
  const isFlagged = options?.careStatus === 'flagged';
  const week = options?.gestationalWeek ?? 28;

  // Consistent BP pair (diastolic strictly lower than systolic by 34-50 mmHg)
  const systolicBp = isFlagged
    ? rng.intBetween(126, 138)
    : rng.intBetween(106, 126);
  const pulsePressure = rng.intBetween(36, 48);
  const diastolicBp = Math.max(64, Math.min(88, systolicBp - pulsePressure));

  // Gestation-adjusted maternal weight baseline (kg)
  const baseWeight = 47 + Math.min(40, Math.max(8, week)) * 0.28;
  const weightKg = Number(
    (baseWeight + rng.intBetween(0, 14) + rng.next() * 0.9).toFixed(1)
  );

  // Blood sugar in mg/dL (normal post-prandial/random demonstration range)
  const bloodSugarMgDl = isFlagged
    ? rng.intBetween(112, 138)
    : rng.intBetween(86, 122);

  // Haemoglobin in g/dL
  const haemoglobinGdL = isFlagged
    ? Number((10.1 + rng.next() * 1.1).toFixed(1))
    : Number((10.8 + rng.next() * 1.8).toFixed(1));

  // Heart rate in bpm & body temp in °C
  const heartRateBpm = rng.intBetween(68, 92);
  const bodyTempC = Number((36.5 + rng.next() * 0.6).toFixed(1));

  return {
    systolicBp: demoEntry(systolicBp, 'mmHg'),
    diastolicBp: demoEntry(diastolicBp, 'mmHg'),
    weightKg: demoEntry(weightKg, 'kg'),
    bloodSugarMgDl: demoEntry(bloodSugarMgDl, 'mg/dL'),
    haemoglobinGdL: demoEntry(haemoglobinGdL, 'g/dL'),
    heartRateBpm: demoEntry(heartRateBpm, 'bpm'),
    bodyTempC: demoEntry(bodyTempC, '°C'),
    otherMeasurements: {
      value: null,
      textValue: options?.otherNote || null,
      unit: 'text',
      measurementSource: 'synthetic_demo_distribution',
      measurementStatus: 'estimated_demo',
      recordedAt: null,
      recordedByAshaId: null,
      isSynthetic: true,
    },
  };
}
