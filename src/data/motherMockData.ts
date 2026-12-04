import type {
  AppointmentItem,
  AshaContactData,
  HealthMetricItem,
  HealthUpdateItem,
  MotherProfileData,
  PregnancyOverviewData,
  ReminderItem,
  TrimesterStage,
} from '@/types/mother';

/**
 * PHASE 1B DEMONSTRATION DATA ONLY
 * All values below are fictional placeholders for frontend layout preview.
 * They do not represent real medical records, clinical evaluations, or diagnoses.
 */
export const SAMPLE_DATA_NOTICE =
  'Sample demonstration data only — not real patient records, medical advice, or clinical diagnoses.';

export const MOTHER_PROFILE_MOCK: MotherProfileData = {
  fullName: 'Ananya',
  initials: 'AN',
  registeredMobile: '+91 ••••••3210',
  villageCluster: 'Rampur Primary Care Cluster (Sample)',
  preferredLanguage: 'English / हिंदी',
  mcpCardRef: 'MCP-DEMO-2026-041',
};

export const PREGNANCY_OVERVIEW_MOCK: PregnancyOverviewData = {
  currentWeek: 24,
  totalWeeks: 40,
  trimesterLabel: 'Second trimester',
  trimesterIndex: 2,
  estimatedDueDate: '27 March 2027',
  encouragingMessage:
    'Every little step matters. Take care of yourself and your little one.',
};

export const HEALTH_METRICS_MOCK: HealthMetricItem[] = [
  {
    id: 'blood-pressure',
    label: 'Blood Pressure',
    value: '120/80 mmHg',
    sublabel: 'Sample demonstration reading',
    recordedDate: 'Last recorded: 01 Dec 2026',
    tone: 'pink',
  },
  {
    id: 'weight',
    label: 'Weight',
    value: '58.5 kg',
    sublabel: 'Sample demonstration reading',
    recordedDate: 'Last recorded: 01 Dec 2026',
    tone: 'rose',
  },
  {
    id: 'haemoglobin',
    label: 'Haemoglobin',
    value: '11.2 g/dL',
    sublabel: 'Sample demonstration reading',
    recordedDate: 'Last recorded: 25 Nov 2026',
    tone: 'peach',
  },
  {
    id: 'next-checkup',
    label: 'Next Check-up',
    value: '12 December 2026',
    sublabel: 'Scheduled ANC Visit (Sample)',
    recordedDate: '10:00 AM • Rampur Sub-Centre',
    tone: 'cream',
  },
];

export const UPCOMING_APPOINTMENT_MOCK: AppointmentItem = {
  id: 'anc-visit-24',
  title: 'Antenatal check-up',
  dateTime: '12 December 2026 • 10:00 AM',
  location: 'Rampur Sub-Centre (Health & Wellness Centre)',
  ashaWorkerName: 'Sunita Kumari',
  visitNote:
    'Sample appointment entry. Carry your Mother & Child Protection (MCP) booklet during scheduled visits.',
  statusLabel: 'Upcoming Visit',
};

export const PREGNANCY_TIMELINE_MOCK: TrimesterStage[] = [
  {
    id: 'first',
    trimesterNumber: 1,
    title: 'First Trimester',
    weekRange: 'Weeks 1 – 12',
    description: 'Early pregnancy registration and initial antenatal orientation.',
    milestones: [
      'Early registration with local ASHA worker (illustrative)',
      'First antenatal orientation visit (illustrative)',
    ],
  },
  {
    id: 'second',
    trimesterNumber: 2,
    title: 'Second Trimester',
    weekRange: 'Weeks 13 – 27',
    description: 'Ongoing routine antenatal check-ups and periodic follow-ups.',
    milestones: [
      'Current stage: Week 24 of 40 (illustrative)',
      'Upcoming scheduled antenatal check-up on 12 Dec 2026',
    ],
  },
  {
    id: 'third',
    trimesterNumber: 3,
    title: 'Third Trimester',
    weekRange: 'Weeks 28 – 40',
    description: 'Later-stage routine check-ins and birth-preparedness planning.',
    milestones: [
      'Birth preparedness & transport planning with ASHA (illustrative)',
      'Estimated due date: 27 March 2027 (illustrative)',
    ],
  },
];

export const RECENT_HEALTH_UPDATES_MOCK: HealthUpdateItem[] = [
  {
    id: 'rec-1',
    recordType: 'Blood Pressure (Sample)',
    date: '01 Dec 2026',
    value: '120/80 mmHg',
    recordedBy: 'Sunita Kumari (ASHA)',
  },
  {
    id: 'rec-2',
    recordType: 'Weight Entry (Sample)',
    date: '01 Dec 2026',
    value: '58.5 kg',
    recordedBy: 'Sunita Kumari (ASHA)',
  },
  {
    id: 'rec-3',
    recordType: 'Haemoglobin Test (Sample)',
    date: '25 Nov 2026',
    value: '11.2 g/dL',
    recordedBy: 'Rampur Sub-Centre',
  },
  {
    id: 'rec-4',
    recordType: 'Antenatal Check-up Note (Sample)',
    date: '14 Nov 2026',
    value: 'Visit Logged',
    recordedBy: 'Sunita Kumari (ASHA)',
  },
];

export const ASHA_CONTACT_MOCK: AshaContactData = {
  name: 'Sunita Kumari',
  initials: 'SK',
  roleTitle: 'Assigned ASHA Worker',
  areaLabel: 'Rampur Sub-Centre Cluster',
  phonePlaceholder: '+91 90000 00108 (Sample)',
  availabilityNote: 'Available for routine visit coordination during daytime hours (sample note).',
};

export const REMINDERS_MOCK: ReminderItem[] = [
  {
    id: 'rem-1',
    title: 'Upcoming antenatal check-up',
    description:
      'Your next scheduled visit is listed for 12 December 2026 at 10:00 AM at Rampur Sub-Centre.',
    dateLabel: '12 Dec 2026',
    category: 'info',
    unread: true,
  },
  {
    id: 'rem-2',
    title: 'Health record updated',
    description:
      'Sample blood pressure and weight entries dated 01 Dec 2026 are available in Health Records.',
    dateLabel: '01 Dec 2026',
    category: 'info',
    unread: true,
  },
  {
    id: 'rem-3',
    title: 'Reminder to attend a scheduled visit',
    description:
      'Remember to bring your MCP booklet and speak with Sunita Kumari if you need visit rescheduling.',
    dateLabel: 'Visit Tip',
    category: 'info',
    unread: false,
  },
];
