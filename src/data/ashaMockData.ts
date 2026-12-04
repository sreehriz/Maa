import type {
  AshaNotificationItem,
  AshaStatItem,
  AshaWorkerProfile,
  FlaggedCaseItem,
  ScheduledVisitItem,
} from '@/types/asha';

/**
 * PHASE 1B PART 2 — DEMONSTRATION DATA ONLY
 * All values below are fictional placeholders for frontend UI preview.
 * Not real patient records, medical diagnoses, or ML risk predictions.
 */
export const ASHA_PROFILE_MOCK: AshaWorkerProfile = {
  firstName: 'Priya',
  fullName: 'Priya Sharma',
  initials: 'PR',
  workerId: 'ASHA-KA-0001',
  healthCentre: 'Example Rural Health Centre',
  clusterName: 'Rampur Sub-Centre Cluster (Sample)',
  phonePlaceholder: '+91 90000 00108 (Sample)',
};

export const ASHA_STATS_MOCK: AshaStatItem[] = [
  {
    id: 'total-mothers',
    label: 'Total Mothers',
    value: 48,
    helperText: 'Active stored profiles',
    targetSection: 'mothers',
    tone: 'peach',
  },
  {
    id: 'active-pregnancies',
    label: 'Active Pregnancies',
    value: 42,
    helperText: 'Currently monitored',
    targetSection: 'mothers',
    tone: 'pink',
  },
  {
    id: 'upcoming-visits',
    label: 'Upcoming Visits',
    value: 12,
    helperText: 'Scheduled in local DB',
    targetSection: 'visits',
    tone: 'cream',
  },
  {
    id: 'flagged-cases',
    label: 'Flagged Cases',
    value: 4,
    helperText: 'Require follow-up attention',
    targetSection: 'overview',
    tone: 'rose',
  },
];

export const FLAGGED_CASES_MOCK: FlaggedCaseItem[] = [
  {
    id: 'flag-1',
    motherName: 'Meera Kumari',
    village: 'Rampur North',
    gestationWeek: 32,
    flagReason: 'Elevated BP sample reading logged (142/92 mmHg)',
    loggedDate: '03 Dec 2026',
    priority: 'attention',
    sampleDetail:
      'Sample demonstration entry: scheduled for follow-up BP re-check and PHC referral coordination.',
  },
  {
    id: 'flag-2',
    motherName: 'Kavita Devi',
    village: 'Nandpur Hamlet',
    gestationWeek: 28,
    flagReason: 'Low haemoglobin sample value logged (9.4 g/dL)',
    loggedDate: '02 Dec 2026',
    priority: 'attention',
    sampleDetail:
      'Sample demonstration entry: flagged for routine review at Example Rural Health Centre.',
  },
  {
    id: 'flag-3',
    motherName: 'Sita Bai',
    village: 'Kishanpura',
    gestationWeek: 34,
    flagReason: 'Missed scheduled antenatal visit',
    loggedDate: '01 Dec 2026',
    priority: 'follow-up',
    sampleDetail:
      'Sample demonstration entry: home follow-up visit planned to reschedule ANC check-up.',
  },
  {
    id: 'flag-4',
    motherName: 'Radha Verma',
    village: 'Rampur South',
    gestationWeek: 36,
    flagReason: 'Third-trimester follow-up due',
    loggedDate: '30 Nov 2026',
    priority: 'follow-up',
    sampleDetail:
      'Sample demonstration entry: routine late-trimester check-in and birth preparedness review.',
  },
];

export const UPCOMING_VISITS_MOCK: ScheduledVisitItem[] = [
  {
    id: 'v-1',
    motherName: 'Meera Kumari',
    village: 'Rampur North',
    visitType: 'Follow-up BP Check (Sample)',
    dateTime: '05 Dec 2026 • 09:30 AM',
    location: 'Example Rural Health Centre',
    status: 'Today',
  },
  {
    id: 'v-2',
    motherName: 'Kavita Devi',
    village: 'Nandpur Hamlet',
    visitType: 'Home Visit & Nutrition Check-in',
    dateTime: '06 Dec 2026 • 11:00 AM',
    location: 'Nandpur Ward 2',
    status: 'Follow-up Due',
  },
  {
    id: 'v-3',
    motherName: 'Sita Bai',
    village: 'Kishanpura',
    visitType: 'Rescheduled ANC Follow-up',
    dateTime: '07 Dec 2026 • 10:15 AM',
    location: 'Kishanpura Anganwadi',
    status: 'Follow-up Due',
  },
  {
    id: 'v-4',
    motherName: 'Ananya Devi',
    village: 'Rampur Central',
    visitType: 'Routine Antenatal Check-up',
    dateTime: '12 Dec 2026 • 10:00 AM',
    location: 'Example Rural Health Centre',
    status: 'Upcoming',
  },
];

export const ASHA_NOTIFICATIONS_MOCK: AshaNotificationItem[] = [
  {
    id: 'an-1',
    title: 'Flagged follow-up: Meera Kumari',
    description:
      'Sample blood pressure reading (142/92 mmHg) flagged for follow-up review at Example Rural Health Centre.',
    timeLabel: 'Today • 08:45 AM',
    category: 'flagged',
    unread: true,
  },
  {
    id: 'an-2',
    title: 'Missed visit reminder: Sita Bai',
    description:
      'Scheduled antenatal visit in Kishanpura requires rescheduling.',
    timeLabel: 'Yesterday',
    category: 'flagged',
    unread: true,
  },
  {
    id: 'an-3',
    title: 'Weekly ANC clinic schedule updated',
    description:
      '12 sample visits are listed for your Rampur cluster this week.',
    timeLabel: '02 Dec 2026',
    category: 'info',
    unread: false,
  },
];
