import type { AshaWorkerDbRecord, MotherDbRecord } from '@/database/schema';

/**
 * Generates ASHA_WORKERS_README.md deterministically from the actual ASHA worker
 * and mother database records. Never outputs passwords, OTPs, secrets, or real phone numbers.
 */
export function generateAshaWorkersReadmeMarkdown(
  workers: AshaWorkerDbRecord[],
  mothers: Pick<MotherDbRecord, 'motherId' | 'assignedAshaId' | 'recordStatus'>[],
  generatedAtIso = '2026-12-05T09:00:00.000Z'
): string {
  const activeMothers = mothers.filter((m) => m.recordStatus !== 'archived');
  const sortedWorkers = [...workers].sort((a, b) =>
    a.workerId.localeCompare(b.workerId)
  );

  const byWorker = new Map<string, string[]>();
  for (const w of sortedWorkers) {
    byWorker.set(w.workerId, []);
  }
  for (const m of activeMothers) {
    if (m.assignedAshaId) {
      const list = byWorker.get(m.assignedAshaId) ?? [];
      list.push(m.motherId);
      byWorker.set(m.assignedAshaId, list);
    }
  }

  const lines: string[] = [
    '# ASHA Workers Directory',
    '',
    '> **Synthetic Demonstration Notice:** All ASHA worker accounts listed below are clearly labelled fictional demonstration accounts created for local development and testing (`maternal_dataset.csv` integration). Passwords, OTPs, secrets, and real personal phone numbers are intentionally omitted.',
    '',
    '## Allocation Summary',
    '',
    `- **Total ASHA Workers:** ${sortedWorkers.length}`,
    `- **Total Assigned Patients:** ${activeMothers.length}`,
    `- **Allocation Target:** ~10 mothers per active ASHA worker (remaining distributed evenly)`,
    `- **Generated Timestamp:** ${generatedAtIso}`,
    '',
    '| ASHA Worker ID | Full Name | Village / Assigned Area | Health Centre | Assigned Mothers | Patient ID Range | Account Type |',
    '|---|---|---|---|---:|---|---|',
  ];

  for (const w of sortedWorkers) {
    const ids = (byWorker.get(w.workerId) ?? []).sort();
    const rangeLabel =
      ids.length > 0 ? `${ids[0]}–${ids[ids.length - 1]}` : 'None';
    const accountLabel = w.isFictionalDemo
      ? 'Synthetic demonstration account'
      : 'Verified worker account';

    lines.push(
      `| ${w.workerId} | ${w.name} | ${w.village} | ${w.healthCentre} | ${ids.length} | ${rangeLabel} | ${accountLabel} |`
    );
  }

  lines.push('', '---', '', '## Detailed Worker Allocations', '');

  for (const w of sortedWorkers) {
    const ids = (byWorker.get(w.workerId) ?? []).sort();
    const phoneDisplay = w.isFictionalDemo && w.mobileNumber
      ? `${w.mobileNumber} (Fictional demo number)`
      : 'Omitted for privacy';
    const accountLabel = w.isFictionalDemo
      ? 'Synthetic demonstration account'
      : 'Verified worker account';

    lines.push(`### ${w.workerId}`);
    lines.push(`- **Name:** ${w.name}`);
    lines.push(`- **Phone Number:** ${phoneDisplay}`);
    lines.push(`- **Village / Assigned Area:** ${w.village}`);
    lines.push(`- **Health Centre:** ${w.healthCentre}`);
    lines.push(`- **Number of Assigned Mothers:** ${ids.length}`);
    lines.push(
      `- **Assigned Patient IDs:** ${ids.length > 0 ? ids.join(', ') : 'None'}`
    );
    lines.push(`- **Account Type:** ${accountLabel}`);
    lines.push('');
  }

  return lines.join('\n');
}
