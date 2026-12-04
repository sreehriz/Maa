export const DATABASE_NAME = 'MotherHealthcareDB';
export const DATABASE_VERSION = 5;

/**
 * Dexie Version 1 table index definitions (preserved for smooth IndexedDB upgrades).
 */
export const DATABASE_STORES_V1 = {
  mothers:
    '++id, &motherId, fullName, mobileNumber, assignedAshaId, village, recordStatus, [assignedAshaId+recordStatus]',
  ashaWorkers: '++id, &workerId, mobileNumber, district',
  antenatalVisits:
    '++dbId, &id, motherId, assignedAshaId, visitDate, [motherId+visitDate]',
  appointments:
    '++id, &appointmentCode, motherId, appointmentDate, assignedAshaId, status, [assignedAshaId+appointmentDate]',
  notifications: '++id, userId, userRole, isRead, [userId+isRead]',
  metadata: '&key',
} as const;

/**
 * Dexie Version 2 table index definitions.
 */
export const DATABASE_STORES_V2 = {
  mothers:
    '++id, &motherId, fullName, mobileNumber, assignedAshaId, village, recordStatus, assignmentStatus, [assignedAshaId+recordStatus]',
  ashaWorkers: '++id, &workerId, mobileNumber, district, isActive',
  antenatalVisits:
    '++dbId, &id, motherId, assignedAshaId, visitDate, [motherId+visitDate]',
  appointments:
    '++id, &appointmentCode, motherId, appointmentDate, assignedAshaId, status, [assignedAshaId+appointmentDate]',
  notifications: '++id, userId, userRole, isRead, [userId+isRead]',
  assignmentHistory: '++id, motherId, fromAshaId, toAshaId, changedAt',
  metadata: '&key',
} as const;

/**
 * Dexie Version 3 table index definitions.
 * Adds persistent ASHA Community messages and structured ImportBatches audit table.
 */
export const DATABASE_STORES_V3 = {
  ...DATABASE_STORES_V2,
  communityMessages:
    '++id, &messageId, conversationId, senderAshaWorkerId, createdAt, deliveryStatus, [conversationId+createdAt]',
  importBatches: '++id, &batchId, sourceDataset, importedAt',
} as const;

/**
 * Dexie Version 5 table index definitions.
 * Adds isolated `mlPredictions` store strictly separate from clinical records.
 */
export const DATABASE_STORES_V5 = {
  ...DATABASE_STORES_V3,
  mlPredictions:
    '++id, &predictionId, patientId, modelIdentifier, modelVersion, predictionTimestamp, syncStatus',
} as const;
