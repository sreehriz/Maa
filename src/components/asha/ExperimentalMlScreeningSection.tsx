import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Info,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { LoadingButton } from '@/components/common/LoadingButton';
import type { MlPredictionDbRecord } from '@/database/schema';
import { useTheme } from '@/hooks/useTheme';
import type { AccessActor } from '@/repositories/accessControl';
import { mlPredictionRepository } from '@/repositories/mlPredictionRepository';
import { mlApiClient } from '@/services/mlApiClient';
import type { AntenatalVisit } from '@/types/antenatalVisit';
import {
  APPROVED_DANGER_SIGN_LABELS,
  type ApprovedDangerSign,
  type MlHealthResponse,
  type MlModelMetadataCard,
  type MlPredictionResponse,
  type MlServiceName,
} from '@/types/ml';
import type { HealthMeasurementEntry } from '@/types/measurements';
import type { RegisteredMotherProfile } from '@/types/mother';

interface ExperimentalMlScreeningSectionProps {
  mother: RegisteredMotherProfile;
  visits: AntenatalVisit[];
  actor: AccessActor;
  canRunScreening: boolean;
}

const DANGER_SIGN_KEYS = Object.keys(
  APPROVED_DANGER_SIGN_LABELS
) as ApprovedDangerSign[];

function deriveInitialDangerSigns(visits: AntenatalVisit[]): ApprovedDangerSign[] {
  const latestVisit = visits[0];
  if (!latestVisit || latestVisit.symptomAssessment !== 'symptoms-present') {
    return [];
  }
  const detected = new Set<ApprovedDangerSign>();
  for (const sym of latestVisit.symptoms) {
    if (sym === 'bleeding') detected.add('bleeding');
    if (sym === 'headache') detected.add('severe_headache');
    if (sym === 'visual-disturbances') detected.add('visual_disturbances');
    if (sym === 'difficulty-breathing') detected.add('difficulty_breathing');
    if (sym === 'fever') detected.add('high_fever');
    if (sym === 'reduced-fetal-movement') detected.add('reduced_fetal_movement');
  }
  return Array.from(detected);
}

function getNumericExtraField(
  extra: Record<string, unknown> | undefined,
  key: string
): number | null {
  if (!extra) return null;
  const val = extra[key];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}

function isMeasurementVerified(entry: HealthMeasurementEntry): boolean {
  return (
    entry.value !== null &&
    !entry.isSynthetic &&
    entry.measurementStatus !== 'estimated_demo' &&
    entry.measurementStatus !== 'pending'
  );
}

function formatShortTimestamp(iso: string): string {
  if (!iso) return 'Unknown time';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function ExperimentalMlScreeningSection({
  mother,
  visits,
  actor,
  canRunScreening,
}: ExperimentalMlScreeningSectionProps) {
  const { isDark } = useTheme();

  const [selectedService, setSelectedService] = useState<MlServiceName>(
    'maternal_risk_classification_service'
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [apiHealth, setApiHealth] = useState<MlHealthResponse | null>(null);
  const [modelCards, setModelCards] = useState<
    Partial<Record<MlServiceName, MlModelMetadataCard>>
  >({});
  const [allowSyntheticDemo, setAllowSyntheticDemo] = useState<boolean>(false);
  const [selectedDangerSigns, setSelectedDangerSigns] = useState<
    ApprovedDangerSign[]
  >(() => deriveInitialDangerSigns(visits));

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [latestResponse, setLatestResponse] =
    useState<MlPredictionResponse | null>(null);
  const [historyRecords, setHistoryRecords] = useState<MlPredictionDbRecord[]>(
    []
  );
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDangerSigns(deriveInitialDangerSigns(visits));
    setLatestResponse(null);
  }, [mother.motherId, visits]);

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const loadPredictionHistory = useCallback(async () => {
    setHistoryError(null);
    try {
      const rows = await mlPredictionRepository.listByPatient(
        mother.motherId,
        actor
      );
      setHistoryRecords(rows);
    } catch (err) {
      setHistoryRecords([]);
      setHistoryError(
        err instanceof Error
          ? err.message
          : 'Unable to read saved ML prediction history.'
      );
    }
  }, [actor, mother.motherId]);

  useEffect(() => {
    void loadPredictionHistory();
  }, [loadPredictionHistory]);

  useEffect(() => {
    if (!isOnline) {
      setApiHealth(null);
      return;
    }
    let active = true;
    void Promise.all([mlApiClient.fetchHealth(), mlApiClient.fetchModels()]).then(
      ([health, models]) => {
        if (!active) return;
        setApiHealth(health);
        if (models?.models) {
          const map: Partial<Record<MlServiceName, MlModelMetadataCard>> = {};
          for (const card of models.models) {
            map[card.service_name] = card;
          }
          setModelCards(map);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [isOnline]);

  const model1Features = useMemo(() => {
    const gravidaExtra = getNumericExtraField(
      mother.extraDatasetFields,
      'gravida'
    );
    const ancVisitsExtra = getNumericExtraField(
      mother.extraDatasetFields,
      'anc_visits'
    );
    return {
      mother_age_years: mother.age,
      parity: mother.previousPregnancies ?? null,
      gravida: gravidaExtra,
      anc_visits: ancVisitsExtra ?? (visits.length > 0 ? visits.length : null),
      gestational_age_weeks: mother.currentPregnancyWeek,
    };
  }, [mother, visits.length]);

  const model2Features = useMemo(() => {
    const lm = mother.latestMeasurements;
    return {
      Age: mother.age !== null ? { value: mother.age, unit: 'years' } : null,
      SystolicBP: lm
        ? {
            value: lm.systolicBp.value,
            unit: lm.systolicBp.unit || 'mmHg',
            measurementStatus: lm.systolicBp.measurementStatus,
            isSynthetic: lm.systolicBp.isSynthetic,
          }
        : null,
      DiastolicBP: lm
        ? {
            value: lm.diastolicBp.value,
            unit: lm.diastolicBp.unit || 'mmHg',
            measurementStatus: lm.diastolicBp.measurementStatus,
            isSynthetic: lm.diastolicBp.isSynthetic,
          }
        : null,
      BS: lm
        ? {
            value: lm.bloodSugarMgDl.value,
            unit: lm.bloodSugarMgDl.unit || 'mg/dL',
            measurementStatus: lm.bloodSugarMgDl.measurementStatus,
            isSynthetic: lm.bloodSugarMgDl.isSynthetic,
          }
        : null,
      BodyTemp: lm
        ? {
            value: lm.bodyTempC.value,
            unit: lm.bodyTempC.unit || '°C',
            measurementStatus: lm.bodyTempC.measurementStatus,
            isSynthetic: lm.bodyTempC.isSynthetic,
          }
        : null,
      HeartRate: lm
        ? {
            value: lm.heartRateBpm.value,
            unit: lm.heartRateBpm.unit || 'bpm',
            measurementStatus: lm.heartRateBpm.measurementStatus,
            isSynthetic: lm.heartRateBpm.isSynthetic,
          }
        : null,
    };
  }, [mother]);

  const model1Availability = useMemo(() => {
    const items = [
      { label: 'Mother Age (yrs)', val: model1Features.mother_age_years },
      { label: 'Parity', val: model1Features.parity },
      { label: 'Gravida', val: model1Features.gravida },
      { label: 'ANC Visits', val: model1Features.anc_visits },
      { label: 'Gestational Weeks', val: model1Features.gestational_age_weeks },
    ];
    return items.map((item) => ({
      label: item.label,
      available: item.val !== null && item.val !== undefined,
      displayValue:
        item.val !== null && item.val !== undefined ? String(item.val) : 'Missing',
    }));
  }, [model1Features]);

  const model2Availability = useMemo(() => {
    const lm = mother.latestMeasurements;
    const vitalsList: Array<{
      label: string;
      entry: HealthMeasurementEntry | null;
      unit: string;
    }> = [
      { label: 'Systolic BP', entry: lm?.systolicBp ?? null, unit: 'mmHg' },
      { label: 'Diastolic BP', entry: lm?.diastolicBp ?? null, unit: 'mmHg' },
      { label: 'Blood Sugar', entry: lm?.bloodSugarMgDl ?? null, unit: 'mg/dL' },
      { label: 'Body Temp', entry: lm?.bodyTempC ?? null, unit: '°C' },
      { label: 'Heart Rate', entry: lm?.heartRateBpm ?? null, unit: 'bpm' },
    ];

    return [
      {
        label: 'Age',
        state: mother.age !== null ? 'verified' : 'missing',
        displayValue: mother.age !== null ? `${mother.age} yrs` : 'Missing',
      },
      ...vitalsList.map(({ label, entry, unit }) => {
        if (!entry || entry.value === null) {
          return { label, state: 'missing' as const, displayValue: 'Not recorded' };
        }
        const verified = isMeasurementVerified(entry);
        return {
          label,
          state: verified ? ('verified' as const) : ('demo' as const),
          displayValue: `${entry.value} ${unit}${verified ? '' : ' (demo baseline)'}`,
        };
      }),
    ];
  }, [mother.age, mother.latestMeasurements]);

  function toggleDangerSign(sign: ApprovedDangerSign) {
    setSelectedDangerSigns((prev) =>
      prev.includes(sign) ? prev.filter((s) => s !== sign) : [...prev, sign]
    );
  }

  async function handleRunScreening() {
    if (!canRunScreening || isRunning) return;
    setIsRunning(true);
    try {
      const clientActor = { role: actor.role, actorId: actor.actorId };
      const response =
        selectedService === 'patient_high_risk_service'
          ? await mlApiClient.predictPatientHighRisk(clientActor, {
              patientId: mother.motherId,
              features: model1Features,
              reportedDangerSigns: selectedDangerSigns,
              allowSyntheticDemo,
            })
          : await mlApiClient.predictMaternalRisk(clientActor, {
              patientId: mother.motherId,
              features: model2Features,
              reportedDangerSigns: selectedDangerSigns,
              allowSyntheticDemo,
            });

      setLatestResponse(response);

      if (response.status === 'experimental_prediction') {
        const dbRecord = mlApiClient.toDbRecord(response, clientActor);
        await mlPredictionRepository.savePrediction(dbRecord, actor);
        await loadPredictionHistory();
      }
    } finally {
      setIsRunning(false);
    }
  }

  const activeModelCard = modelCards[selectedService];
  const hasActiveDangerSigns = selectedDangerSigns.length > 0;
  const serviceHealthState = apiHealth?.services?.[selectedService];

  return (
    <section
      aria-labelledby="experimental-ml-screening-heading"
      className={[
        'rounded-3xl border p-6 space-y-5 theme-transition',
        isDark
          ? 'border-white/10 bg-[#2A2A2A] shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
          : 'border-[#EADBD2] bg-white shadow-[0_6px_24px_rgba(73,56,61,0.05)]',
      ].join(' ')}
    >
      {/* Header & Experimental Warning */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
            <h2
              id="experimental-ml-screening-heading"
              className="text-[19px] font-semibold leading-[1.4] text-[var(--text-primary)]"
            >
              Experimental ML Screening Support
            </h2>
            <span
              className={[
                'rounded-full px-2.5 py-0.5 text-[12px] font-medium border',
                isDark
                  ? 'border-[#FFE8C4]/40 bg-[#FFE8C4]/15 text-[#FFE8C4]'
                  : 'border-[#e8c68f] bg-[#FFF4DE] text-[#6d4e1f]',
              ].join(' ')}
            >
              Experimental — Not Clinically Validated
            </span>
          </div>
          <p className="text-[14px] leading-[1.6] text-[var(--text-muted)]">
            Separate screening endpoints run on the Python ML API for research preview only.
            Results are stored separately from confirmed clinical vitals and never replace ASHA
            clinical judgement or danger-sign protocols.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[13px]">
          {!isOnline ? (
            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium border',
                isDark
                  ? 'border-[#FFCED8]/40 bg-[#FFCED8]/15 text-[#FFCED8]'
                  : 'border-[#e3a3ad] bg-[#FFDDDD] text-[#7c2937]',
              ].join(' ')}
            >
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              Offline Mode
            </span>
          ) : (
            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium border',
                serviceHealthState === 'ready'
                  ? isDark
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                    : 'border-[#c9dfc5] bg-[#eef7ec] text-[#31542d]'
                  : isDark
                    ? 'border-white/15 bg-[#171717] text-[#9B9B9B]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/55 text-[#806D70]',
              ].join(' ')}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              {serviceHealthState === 'ready'
                ? 'ML API Connected'
                : 'ML API Checking / Standby'}
            </span>
          )}
        </div>
      </div>

      {/* Urgent Clinical Protocol Strip — Immediate, Zero ML Latency */}
      <div
        className={[
          'rounded-2xl border p-4 space-y-3',
          hasActiveDangerSigns
            ? isDark
              ? 'border-[#FFCED8]/55 bg-[#FFCED8]/15'
              : 'border-[#d67b89] bg-[#FFDDDD]/75'
            : isDark
              ? 'border-white/10 bg-[#171717]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/40',
        ].join(' ')}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert
              className={[
                'h-4 w-4 shrink-0',
                hasActiveDangerSigns
                  ? isDark
                    ? 'text-[#FFCED8]'
                    : 'text-[#8e2234]'
                  : 'text-[var(--text-muted)]',
              ].join(' ')}
              aria-hidden="true"
            />
            <span className="text-[14px] font-semibold text-[var(--text-primary)]">
              Approved Clinical Danger-Sign Check (Always Overrides ML)
            </span>
          </div>
          {hasActiveDangerSigns && (
            <span
              className={[
                'rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                isDark
                  ? 'bg-[#FFCED8] text-[#49383D]'
                  : 'bg-[#8e2234] text-white',
              ].join(' ')}
            >
              Urgent Protocol Active
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {DANGER_SIGN_KEYS.map((sign) => {
            const active = selectedDangerSigns.includes(sign);
            return (
              <button
                key={sign}
                type="button"
                onClick={() => toggleDangerSign(sign)}
                aria-pressed={active}
                className={[
                  'rounded-xl border px-3 py-1.5 text-[13px] transition-colors focus-brand cursor-pointer',
                  active
                    ? isDark
                      ? 'border-[#FFCED8] bg-[#FFCED8]/25 text-[#FFCED8] font-medium'
                      : 'border-[#c45b6b] bg-[#FFCED8]/55 text-[#7c2937] font-medium'
                    : isDark
                      ? 'border-white/12 bg-[#212121] text-[#9B9B9B] hover:text-[#ECECEC]'
                      : 'border-[#EADBD2] bg-white text-[#6d595d] hover:text-[#49383D]',
                ].join(' ')}
              >
                {APPROVED_DANGER_SIGN_LABELS[sign]}
              </button>
            );
          })}
        </div>

        {hasActiveDangerSigns && (
          <div
            role="alert"
            className="flex items-start gap-2.5 text-[14px] leading-[1.55] font-medium text-[var(--text-primary)]"
          >
            <AlertOctagon
              className="h-5 w-5 shrink-0 mt-0.5 text-[#c45b6b]"
              aria-hidden="true"
            />
            <div>
              <strong>Immediate Clinical Referral Protocol Active:</strong>{' '}
              Follow standard PHC/ANM emergency danger-sign referral guidelines right away.
              Experimental ML never overrides, delays, or clears this clinical protocol.
            </div>
          </div>
        )}
      </div>

      {/* Offline Explanation Banner */}
      {!isOnline && (
        <div
          role="status"
          className={[
            'rounded-2xl border p-4 flex items-start gap-3 text-[14px]',
            isDark
              ? 'border-[#FFCED8]/40 bg-[#FFCED8]/10 text-[#ECECEC]'
              : 'border-[#e3a3ad] bg-[#FFDDDD]/55 text-[#49383D]',
          ].join(' ')}
        >
          <WifiOff className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold">
              ML Screening Unavailable Offline
            </div>
            <p className="text-[var(--text-muted)] leading-[1.5]">
              This device is currently offline. Running new predictions requires the Python FastAPI
              ML backend (no local in-browser ML inference engine is installed). Previously saved
              local prediction history remains visible below according to access permissions.
            </p>
          </div>
        </div>
      )}

      {/* Independent Model Selector Tabs */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedService('maternal_risk_classification_service');
              setLatestResponse(null);
            }}
            className={[
              'rounded-2xl border p-3.5 text-left transition-colors focus-brand cursor-pointer',
              selectedService === 'maternal_risk_classification_service'
                ? isDark
                  ? 'border-[#FFCED8]/60 bg-[#FFCED8]/15 text-[#ECECEC]'
                  : 'border-[#c45b6b] bg-[#FFDDDD]/40 text-[#49383D]'
                : isDark
                  ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
                  : 'border-[#EADBD2] bg-white text-[#806D70]',
            ].join(' ')}
          >
            <div className="text-[14px] font-semibold text-[var(--text-primary)]">
              Model 2 — Maternal Health Risk Vitals
            </div>
            <div className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Low / Mid / High Risk • Maternal Health Risk Data Set.csv
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedService('patient_high_risk_service');
              setLatestResponse(null);
            }}
            className={[
              'rounded-2xl border p-3.5 text-left transition-colors focus-brand cursor-pointer',
              selectedService === 'patient_high_risk_service'
                ? isDark
                  ? 'border-[#FFE8C4]/60 bg-[#FFE8C4]/15 text-[#ECECEC]'
                  : 'border-[#e8c68f] bg-[#FFF4DE] text-[#49383D]'
                : isDark
                  ? 'border-white/10 bg-[#171717] text-[#9B9B9B]'
                  : 'border-[#EADBD2] bg-white text-[#806D70]',
            ].join(' ')}
          >
            <div className="text-[14px] font-semibold text-[var(--text-primary)]">
              Model 1 — Antenatal History Screening
            </div>
            <div className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Yes / No High-Risk Flag • maternal_dataset.csv
            </div>
          </button>
        </div>

        {/* Input Availability Grid */}
        <div
          className={[
            'rounded-2xl border p-4 space-y-3',
            isDark
              ? 'border-white/10 bg-[#171717]'
              : 'border-[#EADBD2] bg-[#FFF4DE]/35',
          ].join(' ')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Required Input Measurements Availability
            </h3>
            <span className="text-[12px] text-[var(--text-muted)]">
              {selectedService === 'maternal_risk_classification_service'
                ? 'mg/dL and °C convert strictly on ML API'
                : 'Uses profile & ANC count (patient_id excluded)'}
            </span>
          </div>

          {selectedService === 'maternal_risk_classification_service' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-[13px]">
              {model2Availability.map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]"
                >
                  <div className="text-[12px] text-[var(--text-muted)]">
                    {item.label}
                  </div>
                  <div className="mt-1 font-medium text-[var(--text-primary)]">
                    {item.displayValue}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-[13px]">
              {model1Availability.map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]"
                >
                  <div className="text-[12px] text-[var(--text-muted)]">
                    {item.label}
                  </div>
                  <div className="mt-1 font-medium text-[var(--text-primary)]">
                    {item.displayValue}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {selectedService === 'maternal_risk_classification_service' ? (
              <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowSyntheticDemo}
                  onChange={(e) => setAllowSyntheticDemo(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#c45b6b]"
                />
                <span>
                  Allow synthetic demo baseline measurements (development testing only)
                </span>
              </label>
            ) : (
              <span className="text-[13px] text-[var(--text-muted)]">
                Confirmed profile attributes only; does not modify mother record.
              </span>
            )}

            <LoadingButton
              variant="asha"
              isLoading={isRunning}
              disabled={!canRunScreening || !isOnline}
              onClick={() => void handleRunScreening()}
              icon={<Cpu className="h-4 w-4" aria-hidden="true" />}
              className="min-h-[42px] px-4 py-2"
            >
              Run Experimental Screening
            </LoadingButton>
          </div>
        </div>
      </div>

      {/* Latest Experimental ML Output Display */}
      {latestResponse && (
        <div
          role="region"
          aria-label="Latest experimental ML screening output"
          className={[
            'rounded-2xl border p-4 space-y-3',
            latestResponse.status === 'experimental_prediction'
              ? isDark
                ? 'border-[#FFE8C4]/45 bg-[#171717]'
                : 'border-[#e8c68f] bg-[#FFF4DE]/65'
              : isDark
                ? 'border-[#FFCED8]/45 bg-[#FFCED8]/10'
                : 'border-[#e3a3ad] bg-[#FFDDDD]/55',
          ].join(' ')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {latestResponse.status === 'experimental_prediction' ? (
                <CheckCircle2
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-300"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="h-4 w-4 text-[#c45b6b]"
                  aria-hidden="true"
                />
              )}
              <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                {latestResponse.status === 'experimental_prediction'
                  ? `Experimental Screening Category: ${latestResponse.predicted_label ?? 'Unavailable'}`
                  : `Screening Status: ${latestResponse.status.replace(/_/g, ' ')}`}
              </span>
            </div>
            <span className="text-[12px] font-mono text-[var(--text-muted)]">
              {latestResponse.model_version}
            </span>
          </div>

          {latestResponse.error_detail && (
            <p className="text-[14px] text-[var(--text-primary)]">
              {latestResponse.error_detail}
            </p>
          )}

          {latestResponse.validation && !latestResponse.validation.is_valid && (
            <div className="text-[13px] space-y-1 text-[var(--text-primary)]">
              {latestResponse.validation.unverified_fields.length > 0 && (
                <div>
                  <strong>Unverified demo/pending measurements:</strong>{' '}
                  {latestResponse.validation.unverified_fields.join(', ')}. Update actual vitals
                  above or enable the dev-testing toggle for synthetic baselines.
                </div>
              )}
              {latestResponse.validation.missing_fields.length > 0 && (
                <div>
                  <strong>Missing measurements:</strong>{' '}
                  {latestResponse.validation.missing_fields.join(', ')}.
                </div>
              )}
              {latestResponse.validation.validation_errors.length > 0 && (
                <div>
                  <strong>Validation errors:</strong>{' '}
                  {latestResponse.validation.validation_errors.join(' ')}
                </div>
              )}
            </div>
          )}

          {latestResponse.status === 'experimental_prediction' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[13px]">
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]">
                <div className="text-[var(--text-muted)]">Model Used</div>
                <div className="font-medium text-[var(--text-primary)] mt-0.5">
                  {latestResponse.model_name}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]">
                <div className="text-[var(--text-muted)]">Timestamp</div>
                <div className="font-medium text-[var(--text-primary)] mt-0.5">
                  {formatShortTimestamp(latestResponse.timestamp_utc)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]">
                <div className="text-[var(--text-muted)]">Clinical Review</div>
                <div className="font-medium text-[var(--text-primary)] mt-0.5">
                  {latestResponse.safety?.protocol_override_applied
                    ? 'Protocol Override Active'
                    : 'Requires Clinician Review'}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-surface)]">
                <div className="text-[var(--text-muted)]">Class Scores</div>
                <div className="font-mono text-[12px] text-[var(--text-primary)] mt-0.5">
                  {Object.entries(latestResponse.class_probabilities)
                    .map(([k, v]) => `${k}: ${(v * 100).toFixed(1)}%`)
                    .join(' • ') || 'N/A'}
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[var(--border-subtle)] p-3 text-[13px] space-y-1 bg-[var(--bg-surface)]">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Info className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              <span>Experimental Disclaimer &amp; Model Limitations</span>
            </div>
            <p className="text-[var(--text-muted)] leading-[1.5]">
              {latestResponse.safety?.experimental_disclaimer}{' '}
              {latestResponse.limitations_notice || activeModelCard?.limitations_notice}
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Not a medical diagnosis. Confirmed maternal records and antenatal measurements were not
              modified.
            </p>
          </div>
        </div>
      )}

      {/* Separate Prediction History (Dexie mlPredictions table) */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Experimental ML Screening History ({historyRecords.length})
            </h3>
          </div>
          <span className="text-[12px] text-[var(--text-muted)]">
            Stored in isolated Dexie mlPredictions store (separate from clinical vitals)
          </span>
        </div>

        {historyError ? (
          <p className="text-[14px] text-[#FFCED8]">{historyError}</p>
        ) : historyRecords.length === 0 ? (
          <p
            className={[
              'rounded-2xl border border-dashed p-4 text-[14px] text-[var(--text-muted)]',
              isDark
                ? 'border-white/15 bg-[#171717]/60'
                : 'border-[#EADBD2] bg-[#FFF4DE]/30',
            ].join(' ')}
          >
            No experimental ML screenings have been saved locally for this patient yet.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {historyRecords.map((rec) => (
              <li
                key={rec.predictionId}
                className={[
                  'rounded-2xl border p-3.5 text-[13px] space-y-2',
                  isDark
                    ? 'border-white/10 bg-[#171717]'
                    : 'border-[#EADBD2] bg-[#FFF4DE]/35',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] font-semibold text-[var(--text-primary)]">
                      {rec.predictionId}
                    </span>
                    <span
                      className={[
                        'rounded-full px-2.5 py-0.5 text-[12px] font-medium',
                        rec.predictedCategory === 'high risk' ||
                        rec.predictedCategory === 'Yes'
                          ? isDark
                            ? 'bg-[#FFCED8]/25 text-[#FFCED8]'
                            : 'bg-[#FFCED8] text-[#7c2937]'
                          : isDark
                            ? 'bg-[#FFE8C4]/18 text-[#FFE8C4]'
                            : 'bg-[#FFE8C4] text-[#49383D]',
                      ].join(' ')}
                    >
                      {rec.predictedCategory ?? 'No prediction'}
                    </span>
                    <span className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                      {rec.reviewStatus === 'protocol-override-active'
                        ? 'Protocol Override Active'
                        : 'Pending Clinician Review'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{formatShortTimestamp(rec.predictionTimestamp)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--text-muted)]">
                  <span>
                    Model: <strong className="font-medium text-[var(--text-primary)]">{rec.modelIdentifier}</strong> ({rec.modelVersion})
                  </span>
                  <span>
                    Completeness: <strong className="font-medium text-[var(--text-primary)]">{rec.inputCompleteness}</strong>
                  </span>
                  <span>
                    Origin: <strong className="font-medium text-[var(--text-primary)]">{rec.origin}</strong>
                  </span>
                  <span>
                    Sync Status: <strong className="font-medium text-[var(--text-primary)]">{rec.syncStatus}</strong>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
