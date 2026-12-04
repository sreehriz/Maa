import type {
  AshaWorkerDbRecord,
  AssignmentHistoryDbRecord,
  MotherDbRecord,
} from '@/database/schema';

const DEMO_ASHAFIRST = [
  'Priya',
  'Sunita',
  'Kavita',
  'Meena',
  'Radha',
  'Anita',
  'Rekha',
  'Seema',
  'Lakshmi',
  'Savita',
  'Poonam',
  'Suman',
  'Mamta',
  'Geeta',
  'Deepa',
] as const;

const DEMO_ASHALAST = [
  'Sharma',
  'Verma',
  'Devi',
  'Gowda',
  'Naik',
  'Patel',
  'Rao',
  'Kumari',
] as const;

const DEMO_CLUSTERS = [
  'Rampur Central',
  'Rampur North',
  'Rampur South',
  'Nandpur Hamlet',
  'Kishanpura',
  'Devanahalli Ward 2',
] as const;

export function formatAshaWorkerId(num: number): string {
  return `ASHA${String(num).padStart(3, '0')}`;
}

/**
 * Generates clearly labelled fictional demonstration ASHA worker accounts (ASHA001, ASHA002...).
 * Never presents fictional accounts as real healthcare staff.
 */
export function buildDemoAshaWorkers(
  workerCount: number,
  referenceDateIso = '2026-12-05T09:00:00.000Z'
): AshaWorkerDbRecord[] {
  const safeCount = Math.max(1, workerCount);
  const workers: AshaWorkerDbRecord[] = [];

  for (let i = 1; i <= safeCount; i += 1) {
    const workerId = formatAshaWorkerId(i);
    const first = DEMO_ASHAFIRST[(i - 1) % DEMO_ASHAFIRST.length];
    const last = DEMO_ASHALAST[Math.floor((i - 1) / DEMO_ASHAFIRST.length) % DEMO_ASHALAST.length];
    const area = DEMO_CLUSTERS[(i - 1) % DEMO_CLUSTERS.length];

    workers.push({
      workerId,
      name: `${first} ${last} (Demo ASHA ${i})`,
      mobileNumber: `90000${String(10000 + i).slice(-5)}`,
      village: area,
      district: 'Mandya',
      healthCentre: 'Example Rural Health Centre',
      assignedPatientsCount: 0,
      isActive: true,
      isFictionalDemo: true,
      createdAt: referenceDateIso,
      updatedAt: referenceDateIso,
    });
  }

  return workers;
}

export interface BalancedAllocationResult {
  mothers: MotherDbRecord[];
  workers: AshaWorkerDbRecord[];
  assignmentHistory: AssignmentHistoryDbRecord[];
  /** Quick lookup map motherId -> assignedAshaId */
  motherToWorkerMap: Map<string, string>;
}

/**
 * Distributes unassigned mothers evenly across active ASHA workers targeting ~targetPerWorker
 * per worker (for example: 609 mothers across 61 workers -> 60 workers get 10 and 1 gets 9;
 * 43 across 5 -> 9, 9, 9, 8, 8). Preserves valid pre-existing ASHA assignments if present.
 */
export function distributePatientsBalanced(
  mothers: MotherDbRecord[],
  availableWorkers: AshaWorkerDbRecord[],
  options?: {
    batchLabel?: string;
    assignedAtIso?: string;
  }
): BalancedAllocationResult {
  const activeWorkers = availableWorkers
    .filter((w) => w.isActive)
    .map((w) => ({ ...w }));

  if (activeWorkers.length === 0) {
    throw new Error('Cannot allocate patients: no active ASHA workers found.');
  }

  const assignedAtIso = options?.assignedAtIso ?? new Date().toISOString();
  const workerMap = new Map(activeWorkers.map((w) => [w.workerId, w]));
  const counts = new Map<string, number>(
    activeWorkers.map((w) => [w.workerId, w.assignedPatientsCount ?? 0])
  );

  // Separate mothers with an already-valid active assignment from unassigned mothers
  const unassignedIndices: number[] = [];
  const nextMothers = mothers.map((m) => ({ ...m }));

  nextMothers.forEach((mother, idx) => {
    const cleanId = mother.assignedAshaId?.trim().toUpperCase();
    const matched = cleanId ? workerMap.get(cleanId) : undefined;
    if (matched) {
      mother.assignedAshaId = matched.workerId;
      mother.assignedAshaName = matched.name;
      mother.assignedAt = mother.assignedAt || assignedAtIso;
      mother.assignmentStatus = mother.assignmentStatus || 'assigned';
      counts.set(matched.workerId, (counts.get(matched.workerId) ?? 0) + 1);
    } else {
      unassignedIndices.push(idx);
    }
  });

  // Chunked even distribution across active workers:
  // If workers start balanced, slice sizes differ by at most 1 (e.g., 10 vs 9, or 9,9,9,8,8).
  const n = unassignedIndices.length;
  const k = activeWorkers.length;
  const baseCount = Math.floor(n / k);
  const remainder = n % k;

  const assignmentHistory: AssignmentHistoryDbRecord[] = [];
  let cursor = 0;

  for (let wIdx = 0; wIdx < k; wIdx += 1) {
    const worker = activeWorkers[wIdx];
    const sliceSize = baseCount + (wIdx < remainder ? 1 : 0);

    for (let j = 0; j < sliceSize; j += 1) {
      const mIdx = unassignedIndices[cursor];
      cursor += 1;
      const mother = nextMothers[mIdx];

      mother.assignedAshaId = worker.workerId;
      mother.assignedAshaName = worker.name;
      mother.assignedAt = assignedAtIso;
      mother.assignmentStatus = 'assigned';

      counts.set(worker.workerId, (counts.get(worker.workerId) ?? 0) + 1);

      assignmentHistory.push({
        motherId: mother.motherId,
        fromAshaId: null,
        toAshaId: worker.workerId,
        toAshaName: worker.name,
        changedByRole: 'SYSTEM_IMPORT',
        changedById: options?.batchLabel ?? 'DATASET_ALLOCATOR',
        reason: 'Initial balanced ~10-per-ASHA dataset allocation',
        changedAt: assignedAtIso,
      });
    }
  }

  // Record history for any pre-assigned rows as well if they came from this batch
  nextMothers.forEach((mother) => {
    const alreadyLogged = assignmentHistory.some(
      (h) => h.motherId === mother.motherId
    );
    if (!alreadyLogged && mother.assignedAshaId) {
      assignmentHistory.push({
        motherId: mother.motherId,
        fromAshaId: null,
        toAshaId: mother.assignedAshaId,
        toAshaName: mother.assignedAshaName,
        changedByRole: 'SYSTEM_IMPORT',
        changedById: options?.batchLabel ?? 'DATASET_ALLOCATOR',
        reason: 'Preserved existing ASHA worker assignment from dataset',
        changedAt: assignedAtIso,
      });
    }
  });

  const motherToWorkerMap = new Map<string, string>(
    nextMothers.map((m) => [m.motherId, m.assignedAshaId])
  );

  const updatedWorkers = activeWorkers.map((w) => ({
    ...w,
    assignedPatientsCount: counts.get(w.workerId) ?? 0,
    updatedAt: assignedAtIso,
  }));

  return {
    mothers: nextMothers,
    workers: updatedWorkers,
    assignmentHistory,
    motherToWorkerMap,
  };
}
