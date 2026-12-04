import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ASHA_PROFILE_MOCK } from '@/data/ashaMockData';
import type {
  AppointmentDbRecord,
  AppointmentStatus,
  AshaWorkerDbRecord,
} from '@/database/schema';
import { seedDemoDatabaseOnce } from '@/database/seedDemoData';
import { useAuth } from '@/hooks/useAuth';
import {
  AuthorizationError,
  isSupervisorOrAdmin,
  type AccessActor,
} from '@/repositories/accessControl';
import { ashaRepository } from '@/repositories/ashaRepository';
import { SHARED_ASHA_COMMUNITY_CONVERSATION_ID } from '@/repositories/communityRepository';
import { antenatalVisitService } from '@/services/antenatalVisitService';
import { appointmentService } from '@/services/appointmentService';
import { communityService } from '@/services/communityService';
import {
  importCsvDatasetToIndexedDb,
  type DatasetImportSummary,
} from '@/services/datasetImportService';
import { motherService } from '@/services/motherService';
import type {
  AntenatalVisit,
  AntenatalVisitFormValues,
  ChronologicalMeasurementEntry,
} from '@/types/antenatalVisit';
import type {
  CommunityConnectionState,
  CommunityMessage,
  CommunitySyncBackend,
} from '@/types/community';
import type { HealthMeasurementsEditInput } from '@/types/measurements';
import type {
  MotherProfileUpdateInput,
  MotherRegistrationInput,
  RegisteredMotherProfile,
} from '@/types/mother';

export interface PatientAccessCheckResult {
  status: 'loading' | 'found' | 'not-found' | 'forbidden';
  profile: RegisteredMotherProfile | null;
  message?: string;
}

export interface MotherStoreContextValue {
  activeAshaId: string;
  activeWorker: AshaWorkerDbRecord | null;
  activeWorkersDirectory: AshaWorkerDbRecord[];
  isSupervisorAuthorized: boolean;
  mothers: RegisteredMotherProfile[];
  allPatients: RegisteredMotherProfile[];
  visits: AntenatalVisit[];
  appointments: AppointmentDbRecord[];
  communityMessages: CommunityMessage[];
  unreadCommunityCount: number;
  latestCommunityMessage: CommunityMessage | null;
  isCommunityLoading: boolean;
  communitySyncError: string | null;
  communityBackendMode: CommunitySyncBackend;
  communityConnectionState: CommunityConnectionState;
  chronologicalMeasurements: ChronologicalMeasurementEntry[];
  totalMothersCount: number;
  activePregnanciesCount: number;
  upcomingVisitsCount: number;
  recentVisitsCount: number;
  flaggedCasesCount: number;
  pendingFollowUpsCount: number;
  hasSyntheticRecords: boolean;
  isLoading: boolean;
  dbError: string | null;
  reloadFromDatabase: () => Promise<void>;
  getMotherById: (motherId: string) => RegisteredMotherProfile | null;
  checkPatientAccess: (motherId: string) => Promise<PatientAccessCheckResult>;
  getVisitsForMother: (motherId: string) => AntenatalVisit[];
  getVisitById: (motherId: string, visitId: string) => AntenatalVisit | null;
  getAppointmentsForMother: (motherId: string) => AppointmentDbRecord[];
  getNextVisitNumber: (motherId: string) => number;
  registerMother: (
    input: MotherRegistrationInput
  ) => Promise<RegisteredMotherProfile>;
  updateMother: (
    motherId: string,
    updates: MotherProfileUpdateInput
  ) => Promise<RegisteredMotherProfile>;
  updatePatientMeasurements: (
    motherId: string,
    input: HealthMeasurementsEditInput
  ) => Promise<RegisteredMotherProfile>;
  archiveMother: (motherId: string) => Promise<RegisteredMotherProfile>;
  reassignPatientToAsha: (
    patientId: string,
    targetAshaId: string,
    reason?: string
  ) => Promise<RegisteredMotherProfile>;
  recordAntenatalVisit: (
    motherId: string,
    values: AntenatalVisitFormValues
  ) => Promise<AntenatalVisit>;
  updateAppointmentStatus: (
    appointmentCode: string,
    status: AppointmentStatus
  ) => Promise<void>;
  sendCommunityMessage: (
    messageText: string,
    simulateFailure?: boolean
  ) => Promise<CommunityMessage>;
  retryCommunityMessage: (
    messageId: string
  ) => Promise<CommunityMessage>;
  markCommunityAsRead: () => void;
  importDatasetCsv: (csvText: string) => Promise<DatasetImportSummary>;
}

export const MotherStoreContext = createContext<MotherStoreContextValue | null>(
  null
);

interface MotherStoreProviderProps {
  children: ReactNode;
}

export function MotherStoreProvider({ children }: MotherStoreProviderProps) {
  const { user } = useAuth();

  const activeAshaId = useMemo(() => {
    if (
      (user?.role === 'ASHA_WORKER' || user?.role === 'SUPERVISOR') &&
      user.identifier.trim()
    ) {
      return user.identifier.trim().toUpperCase();
    }
    return 'ASHA001';
  }, [user]);

  const currentActor = useMemo<AccessActor>(() => {
    if (!user) {
      return {
        role: 'ASHA_WORKER',
        actorId: '',
      };
    }
    return {
      role: user.role,
      actorId:
        user.role === 'ASHA_WORKER' || user.role === 'SUPERVISOR'
          ? user.identifier.trim().toUpperCase()
          : user.id,
      actorPhone: user.identifier,
    };
  }, [user]);

  const isSupervisorAuthorized = useMemo(
    () => isSupervisorOrAdmin(currentActor),
    [currentActor]
  );

  const [activeWorker, setActiveWorker] = useState<AshaWorkerDbRecord | null>(
    null
  );
  const [activeWorkersDirectory, setActiveWorkersDirectory] = useState<
    AshaWorkerDbRecord[]
  >([]);
  const [mothers, setMothers] = useState<RegisteredMotherProfile[]>([]);
  const [allPatients, setAllPatients] = useState<RegisteredMotherProfile[]>([]);
  const [visits, setVisits] = useState<AntenatalVisit[]>([]);
  const [appointments, setAppointments] = useState<AppointmentDbRecord[]>([]);
  const [communityMessages, setCommunityMessages] = useState<
    CommunityMessage[]
  >([]);
  const [isCommunityLoading, setIsCommunityLoading] = useState<boolean>(true);
  const [communitySyncError, setCommunitySyncError] = useState<string | null>(
    null
  );
  const [communityConnectionState, setCommunityConnectionState] =
    useState<CommunityConnectionState>('connecting');
  const communityBackendMode = useMemo<CommunitySyncBackend>(
    () => communityService.getSyncBackend(),
    []
  );
  const [communityLastReadIso, setCommunityLastReadIso] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [dbError, setDbError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !user || user.role === 'MOTHER') {
      setCommunityLastReadIso('');
      return;
    }
    const stored = window.localStorage.getItem(
      `mother:communityLastRead:${activeAshaId}`
    );
    setCommunityLastReadIso(stored ?? '');
  }, [activeAshaId, user]);

  const loadFromDatabase = useCallback(async () => {
    setIsLoading(true);
    setIsCommunityLoading(true);
    setDbError(null);
    setCommunitySyncError(null);
    try {
      await seedDemoDatabaseOnce();

      if (!user || user.role === 'MOTHER') {
        setMothers([]);
        setAllPatients([]);
        setVisits([]);
        setAppointments([]);
        setCommunityMessages([]);
        setActiveWorker(null);
        setActiveWorkersDirectory([]);
        return;
      }

      const [workerRecord, workerList] = await Promise.all([
        ashaRepository.getAshaWorkerById(activeAshaId),
        ashaRepository.listAshaWorkers(true),
      ]);

      setActiveWorker(workerRecord ?? null);
      setActiveWorkersDirectory(workerList);

      if (isSupervisorOrAdmin(currentActor)) {
        const [directory, allVisits, allAppointments] = await Promise.all([
          motherService.getAllPatients(currentActor, false),
          antenatalVisitService.listAllForSupervisor(currentActor),
          appointmentService.listAllForSupervisor(currentActor),
        ]);
        setAllPatients(directory);
        setMothers(directory);
        setVisits(allVisits);
        setAppointments(allAppointments);
      } else {
        const [loadedMothers, loadedVisits, loadedAppointments] =
          await Promise.all([
            motherService.listByAshaWorker(activeAshaId, false, currentActor),
            antenatalVisitService.listVisitsForAsha(activeAshaId),
            appointmentService.listByAsha(activeAshaId),
          ]);
        setMothers(loadedMothers);
        setVisits(loadedVisits);
        setAppointments(loadedAppointments);
        setAllPatients([]);
      }

      try {
        const loadedMessages = await communityService.getMessages(
          currentActor,
          SHARED_ASHA_COMMUNITY_CONVERSATION_ID
        );
        setCommunityMessages(loadedMessages);
      } catch (commErr) {
        setCommunitySyncError(
          commErr instanceof Error
            ? commErr.message
            : 'Unable to load community messages.'
        );
      }
    } catch (err) {
      setMothers([]);
      setAllPatients([]);
      setVisits([]);
      setAppointments([]);
      setDbError(
        err instanceof Error
          ? err.message
          : 'Unable to access local IndexedDB storage.'
      );
    } finally {
      setIsLoading(false);
      setIsCommunityLoading(false);
    }
  }, [activeAshaId, currentActor, user]);

  useEffect(() => {
    void loadFromDatabase();
  }, [loadFromDatabase]);

  // Cross-session real-time subscription (Supabase postgres_changes or BroadcastChannel + storage fallback)
  useEffect(() => {
    if (!user || user.role === 'MOTHER' || !currentActor.actorId) {
      return;
    }

    const unsubscribe = communityService.subscribeToMessages(
      currentActor,
      SHARED_ASHA_COMMUNITY_CONVERSATION_ID,
      {
        onMessageReceived: (incoming) => {
          setCommunityMessages((prev) => {
            const existsIdx = prev.findIndex((m) => m.id === incoming.id);
            const next =
              existsIdx >= 0
                ? prev.map((m, idx) => (idx === existsIdx ? incoming : m))
                : [...prev, incoming];
            return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          });
        },
        onRefreshRequested: () => {
          void communityService
            .getMessages(currentActor, SHARED_ASHA_COMMUNITY_CONVERSATION_ID)
            .then((refreshed) => {
              setCommunityMessages(refreshed);
              setCommunitySyncError(null);
            })
            .catch((err) => {
              setCommunitySyncError(
                err instanceof Error
                  ? err.message
                  : 'Failed to synchronize community feed.'
              );
            });
        },
        onConnectionChange: (state) => {
          setCommunityConnectionState(state);
        },
      }
    );

    return () => {
      unsubscribe();
    };
  }, [currentActor, user]);

  const refreshStore = useCallback(async () => {
    if (!user || user.role === 'MOTHER') return;

    const [workerRecord, workerList] = await Promise.all([
      ashaRepository.getAshaWorkerById(activeAshaId),
      ashaRepository.listAshaWorkers(true),
    ]);

    setActiveWorker(workerRecord ?? null);
    setActiveWorkersDirectory(workerList);

    if (isSupervisorOrAdmin(currentActor)) {
      const [directory, allVisits, allAppointments, loadedMessages] =
        await Promise.all([
          motherService.getAllPatients(currentActor, false),
          antenatalVisitService.listAllForSupervisor(currentActor),
          appointmentService.listAllForSupervisor(currentActor),
          communityService.getMessages(
            currentActor,
            SHARED_ASHA_COMMUNITY_CONVERSATION_ID
          ),
        ]);
      setAllPatients(directory);
      setMothers(directory);
      setVisits(allVisits);
      setAppointments(allAppointments);
      setCommunityMessages(loadedMessages);
    } else {
      const [loadedMothers, loadedVisits, loadedAppointments, loadedMessages] =
        await Promise.all([
          motherService.listByAshaWorker(activeAshaId, false, currentActor),
          antenatalVisitService.listVisitsForAsha(activeAshaId),
          appointmentService.listByAsha(activeAshaId),
          communityService.getMessages(
            currentActor,
            SHARED_ASHA_COMMUNITY_CONVERSATION_ID
          ),
        ]);

      setMothers(loadedMothers);
      setVisits(loadedVisits);
      setAppointments(loadedAppointments);
      setCommunityMessages(loadedMessages);
      setAllPatients([]);
    }
  }, [activeAshaId, currentActor, user]);

  const getMotherById = useCallback(
    (motherId: string) => {
      const cleanId = motherId.trim().toUpperCase();
      return (
        mothers.find((m) => m.motherId === cleanId) ??
        (isSupervisorAuthorized
          ? allPatients.find((m) => m.motherId === cleanId) ?? null
          : null)
      );
    },
    [allPatients, isSupervisorAuthorized, mothers]
  );

  const checkPatientAccess = useCallback(
    async (motherId: string): Promise<PatientAccessCheckResult> => {
      try {
        const profile = await motherService.getPatientByIdAuthorized(
          motherId,
          currentActor
        );
        if (!profile) {
          return { status: 'not-found', profile: null };
        }
        return { status: 'found', profile };
      } catch (err) {
        if (err instanceof AuthorizationError) {
          return {
            status: 'forbidden',
            profile: null,
            message: err.message,
          };
        }
        return { status: 'not-found', profile: null };
      }
    },
    [currentActor]
  );

  const getVisitsForMother = useCallback(
    (motherId: string) => {
      const cleanId = motherId.trim().toUpperCase();
      return visits.filter((v) => v.motherId === cleanId);
    },
    [visits]
  );

  const getVisitById = useCallback(
    (motherId: string, visitId: string) => {
      const cleanId = motherId.trim().toUpperCase();
      return (
        visits.find((v) => v.motherId === cleanId && v.id === visitId) ?? null
      );
    },
    [visits]
  );

  const getAppointmentsForMother = useCallback(
    (motherId: string) => {
      const cleanId = motherId.trim().toUpperCase();
      return appointments.filter((a) => a.motherId === cleanId);
    },
    [appointments]
  );

  const getNextVisitNumber = useCallback(
    (motherId: string) => {
      const cleanId = motherId.trim().toUpperCase();
      const motherVisits = visits.filter((v) => v.motherId === cleanId);
      if (motherVisits.length === 0) return 1;
      return motherVisits.reduce((max, v) => Math.max(max, v.visitNumber), 0) + 1;
    },
    [visits]
  );

  const registerMother = useCallback(
    async (input: MotherRegistrationInput) => {
      const scopedInput: MotherRegistrationInput = {
        ...input,
        assignedAshaId: isSupervisorAuthorized
          ? input.assignedAshaId
          : activeAshaId,
        assignedAshaName: isSupervisorAuthorized
          ? input.assignedAshaName
          : activeWorker?.name ??
            user?.displayName ??
            ASHA_PROFILE_MOCK.fullName,
      };
      const created = await motherService.registerMother(
        scopedInput,
        currentActor
      );
      await refreshStore();
      return created;
    },
    [
      activeAshaId,
      activeWorker?.name,
      currentActor,
      isSupervisorAuthorized,
      refreshStore,
      user?.displayName,
    ]
  );

  const updateMother = useCallback(
    async (motherId: string, updates: MotherProfileUpdateInput) => {
      const updated = await motherService.updateMother(
        motherId,
        activeAshaId,
        updates,
        currentActor
      );
      await refreshStore();
      return updated;
    },
    [activeAshaId, currentActor, refreshStore]
  );

  const updatePatientMeasurements = useCallback(
    async (motherId: string, input: HealthMeasurementsEditInput) => {
      const updated = await motherService.updatePatientMeasurements(
        motherId,
        input,
        currentActor
      );
      await refreshStore();
      return updated;
    },
    [currentActor, refreshStore]
  );

  const archiveMother = useCallback(
    async (motherId: string) => {
      const archived = await motherService.archiveMother(
        motherId,
        activeAshaId,
        currentActor
      );
      await refreshStore();
      return archived;
    },
    [activeAshaId, currentActor, refreshStore]
  );

  const reassignPatientToAsha = useCallback(
    async (patientId: string, targetAshaId: string, reason?: string) => {
      const updated = await motherService.assignPatientToAsha(
        patientId,
        targetAshaId,
        currentActor,
        reason
      );
      await refreshStore();
      return updated;
    },
    [currentActor, refreshStore]
  );

  const recordAntenatalVisit = useCallback(
    async (motherId: string, values: AntenatalVisitFormValues) => {
      const saved = await antenatalVisitService.recordVisit(
        motherId,
        activeAshaId,
        values,
        currentActor
      );
      await refreshStore();
      return saved;
    },
    [activeAshaId, currentActor, refreshStore]
  );

  const updateAppointmentStatus = useCallback(
    async (appointmentCode: string, status: AppointmentStatus) => {
      await appointmentService.updateStatus(
        appointmentCode,
        activeAshaId,
        status,
        currentActor
      );
      await refreshStore();
    },
    [activeAshaId, currentActor, refreshStore]
  );

  const sendCommunityMessage = useCallback(
    async (messageText: string, simulateFailure = false) => {
      const senderName =
        activeWorker?.name ?? user?.displayName ?? activeAshaId;
      const saved = await communityService.sendMessage(
        messageText,
        senderName,
        currentActor,
        {
          conversationId: SHARED_ASHA_COMMUNITY_CONVERSATION_ID,
          simulateFailure,
        }
      );
      setCommunityMessages((prev) => {
        const existsIdx = prev.findIndex((m) => m.id === saved.id);
        const next =
          existsIdx >= 0
            ? prev.map((m, idx) => (idx === existsIdx ? saved : m))
            : [...prev, saved];
        return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
      return saved;
    },
    [activeAshaId, activeWorker?.name, currentActor, user?.displayName]
  );

  const retryCommunityMessage = useCallback(
    async (messageId: string) => {
      const retried = await communityService.retryMessage(
        messageId,
        currentActor
      );
      setCommunityMessages((prev) =>
        prev
          .map((m) => (m.id === retried.id ? retried : m))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      );
      return retried;
    },
    [currentActor]
  );

  const markCommunityAsRead = useCallback(() => {
    const nowIso = new Date().toISOString();
    setCommunityLastReadIso(nowIso);
    if (typeof window !== 'undefined' && user && user.role !== 'MOTHER') {
      window.localStorage.setItem(
        `mother:communityLastRead:${activeAshaId}`,
        nowIso
      );
    }
  }, [activeAshaId, user]);

  const unreadCommunityCount = useMemo(
    () =>
      communityMessages.filter(
        (m) =>
          m.senderId !== activeAshaId &&
          (!communityLastReadIso || m.createdAt > communityLastReadIso)
      ).length,
    [activeAshaId, communityLastReadIso, communityMessages]
  );

  const latestCommunityMessage = useMemo(
    () =>
      communityMessages.length > 0
        ? communityMessages[communityMessages.length - 1]
        : null,
    [communityMessages]
  );

  const importDatasetCsv = useCallback(
    async (csvText: string) => {
      const summary = await importCsvDatasetToIndexedDb(csvText, {
        assignedAshaId: activeAshaId,
        assignedAshaName:
          activeWorker?.name ?? user?.displayName ?? ASHA_PROFILE_MOCK.fullName,
        healthCentre:
          activeWorker?.healthCentre ??
          user?.regionLabel ??
          ASHA_PROFILE_MOCK.healthCentre,
        distributeAcrossWorkers: true,
      });
      await refreshStore();
      return summary;
    },
    [
      activeAshaId,
      activeWorker?.healthCentre,
      activeWorker?.name,
      refreshStore,
      user?.displayName,
      user?.regionLabel,
    ]
  );

  const chronologicalMeasurements = useMemo(
    () =>
      antenatalVisitService.buildChronologicalMeasurements(visits, mothers),
    [visits, mothers]
  );

  const totalMothersCount = mothers.length;

  const activePregnanciesCount = useMemo(
    () =>
      mothers.filter(
        (item) =>
          item.recordStatus === 'active' &&
          (item.currentPregnancyWeek !== null ||
            !item.lmpUnknown ||
            Boolean(item.estimatedDueDate) ||
            item.pregnancyType !== 'not-confirmed')
      ).length,
    [mothers]
  );

  const upcomingVisitsCount = useMemo(
    () => appointments.filter((a) => a.status === 'scheduled').length,
    [appointments]
  );

  const recentVisitsCount = visits.length;

  const flaggedCasesCount = useMemo(
    () => mothers.filter((m) => m.status === 'flagged').length,
    [mothers]
  );

  const pendingFollowUpsCount = useMemo(
    () =>
      mothers.filter(
        (m) => m.status === 'flagged' || m.status === 'follow-up'
      ).length,
    [mothers]
  );

  const hasSyntheticRecords = useMemo(
    () => mothers.some((m) => m.isPrototypeSample),
    [mothers]
  );

  const value = useMemo<MotherStoreContextValue>(
    () => ({
      activeAshaId,
      activeWorker,
      activeWorkersDirectory,
      isSupervisorAuthorized,
      mothers,
      allPatients,
      visits,
      appointments,
      communityMessages,
      unreadCommunityCount,
      latestCommunityMessage,
      isCommunityLoading,
      communitySyncError,
      communityBackendMode,
      communityConnectionState,
      chronologicalMeasurements,
      totalMothersCount,
      activePregnanciesCount,
      upcomingVisitsCount,
      recentVisitsCount,
      flaggedCasesCount,
      pendingFollowUpsCount,
      hasSyntheticRecords,
      isLoading,
      dbError,
      reloadFromDatabase: loadFromDatabase,
      getMotherById,
      checkPatientAccess,
      getVisitsForMother,
      getVisitById,
      getAppointmentsForMother,
      getNextVisitNumber,
      registerMother,
      updateMother,
      updatePatientMeasurements,
      archiveMother,
      reassignPatientToAsha,
      recordAntenatalVisit,
      updateAppointmentStatus,
      sendCommunityMessage,
      retryCommunityMessage,
      markCommunityAsRead,
      importDatasetCsv,
    }),
    [
      activeAshaId,
      activeWorker,
      activeWorkersDirectory,
      isSupervisorAuthorized,
      mothers,
      allPatients,
      visits,
      appointments,
      communityMessages,
      unreadCommunityCount,
      latestCommunityMessage,
      isCommunityLoading,
      communitySyncError,
      communityBackendMode,
      communityConnectionState,
      chronologicalMeasurements,
      totalMothersCount,
      activePregnanciesCount,
      upcomingVisitsCount,
      recentVisitsCount,
      flaggedCasesCount,
      pendingFollowUpsCount,
      hasSyntheticRecords,
      isLoading,
      dbError,
      loadFromDatabase,
      getMotherById,
      checkPatientAccess,
      getVisitsForMother,
      getVisitById,
      getAppointmentsForMother,
      getNextVisitNumber,
      registerMother,
      updateMother,
      updatePatientMeasurements,
      archiveMother,
      reassignPatientToAsha,
      recordAntenatalVisit,
      updateAppointmentStatus,
      sendCommunityMessage,
      retryCommunityMessage,
      markCommunityAsRead,
      importDatasetCsv,
    ]
  );

  return (
    <MotherStoreContext.Provider value={value}>
      {children}
    </MotherStoreContext.Provider>
  );
}
