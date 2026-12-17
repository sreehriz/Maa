export type AshaNavSection =
  | 'overview'
  | 'assistant'
  | 'mothers'
  | 'workers'
  | 'all-patients'
  | 'clinical-governance'
  | 'community'
  | 'visits'
  | 'records'
  | 'notifications'
  | 'profile';

export type CasePriorityStatus = 'routine' | 'follow-up' | 'flagged';

export interface AshaWorkerProfile {
  firstName: string;
  fullName: string;
  initials: string;
  workerId: string;
  healthCentre: string;
  clusterName: string;
  phonePlaceholder: string;
}

export interface AshaStatItem {
  id: 'total-mothers' | 'active-pregnancies' | 'upcoming-visits' | 'flagged-cases';
  label: string;
  value: number;
  helperText: string;
  targetSection: AshaNavSection;
  tone: 'peach' | 'pink' | 'cream' | 'rose';
}

export interface FlaggedCaseItem {
  id: string;
  motherName: string;
  village: string;
  gestationWeek: number;
  flagReason: string;
  loggedDate: string;
  priority: 'attention' | 'follow-up';
  sampleDetail: string;
}

export interface ScheduledVisitItem {
  id: string;
  motherName: string;
  village: string;
  visitType: string;
  dateTime: string;
  location: string;
  status: 'Today' | 'Upcoming' | 'Follow-up Due';
}

export interface AshaNotificationItem {
  id: string;
  title: string;
  description: string;
  timeLabel: string;
  category: 'flagged' | 'info';
  unread: boolean;
}
