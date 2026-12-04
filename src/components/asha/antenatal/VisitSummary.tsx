import { SYMPTOM_LABELS } from '@/components/asha/antenatal/SymptomSelector';
import { VisitFormSection } from '@/components/asha/antenatal/VisitFormSection';
import { useTheme } from '@/hooks/useTheme';
import type { AntenatalVisitFormValues, VisitType } from '@/types/antenatalVisit';
import type { RegisteredMotherProfile } from '@/types/mother';
import { formatDisplayDate } from '@/utils/pregnancyCalculations';

interface VisitSummaryProps {
  mother: RegisteredMotherProfile;
  visitNumber: number;
  values: AntenatalVisitFormValues;
}

const VISIT_TYPE_LABELS: Record<VisitType, string> = {
  'home-visit': 'Home visit',
  'health-centre-visit': 'Health centre visit',
  'hospital-visit': 'Hospital visit',
  other: 'Other',
};

export function VisitSummary({
  mother,
  visitNumber,
  values,
}: VisitSummaryProps) {
  const { isDark } = useTheme();

  const tileClass = [
    'rounded-xl border p-3.5 space-y-1',
    isDark
      ? 'border-white/10 bg-[#212121]'
      : 'border-[#EADBD2] bg-white',
  ].join(' ');

  const hasBp =
    values.bloodPressureSystolic.trim() && values.bloodPressureDiastolic.trim();

  function renderSymptomsSummary() {
    if (values.symptomAssessment === 'not-assessed') {
      return 'Unknown / Not assessed';
    }
    if (values.symptomAssessment === 'none-reported') {
      return 'No symptoms reported';
    }
    if (values.symptoms.length === 0) {
      return 'Symptoms present (none selected)';
    }
    return values.symptoms.map((s) => SYMPTOM_LABELS[s]).join(', ');
  }

  return (
    <VisitFormSection
      title="Review Visit Summary Before Saving"
      badge={`Visit #${visitNumber}`}
      description="Confirm recorded observations and measurements. Missing fields are explicitly preserved as unrecorded."
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-[14px] leading-[1.5]">
        <div className={tileClass}>
          <h4 className="font-semibold text-[var(--text-primary)]">
            Visit &amp; Gestation
          </h4>
          <p className="text-[var(--text-muted)]">
            Mother:{' '}
            <span className="text-[var(--text-primary)] font-medium">
              {mother.fullName} ({mother.motherId})
            </span>
          </p>
          <p className="text-[var(--text-muted)]">
            Date &amp; Type:{' '}
            <span className="text-[var(--text-primary)]">
              {formatDisplayDate(values.visitDate) ?? values.visitDate} •{' '}
              {VISIT_TYPE_LABELS[values.visitType]}
            </span>
          </p>
          <p className="text-[var(--text-muted)]">
            Location:{' '}
            <span className="text-[var(--text-primary)]">{values.visitLocation}</span>
          </p>
          <p className="text-[var(--text-muted)]">
            Gestational Age:{' '}
            <span className="text-[var(--text-primary)]">
              {values.gestationalAgeWeeks.trim()
                ? `${values.gestationalAgeWeeks}w ${
                    values.gestationalAgeDays.trim() || '0'
                  }d`
                : 'Not available'}
            </span>
          </p>
        </div>

        <div className={tileClass}>
          <h4 className="font-semibold text-[var(--text-primary)]">
            Recorded Measurements
          </h4>
          <p className="text-[var(--text-muted)]">
            Blood Pressure:{' '}
            <span className="text-[var(--text-primary)]">
              {hasBp
                ? `${values.bloodPressureSystolic}/${values.bloodPressureDiastolic} mmHg`
                : 'Not measured'}
            </span>
          </p>
          <p className="text-[var(--text-muted)]">
            Weight:{' '}
            <span className="text-[var(--text-primary)]">
              {values.weightKg.trim() ? `${values.weightKg} kg` : 'Not measured'}
            </span>
          </p>
          <p className="text-[var(--text-muted)]">
            Haemoglobin:{' '}
            <span className="text-[var(--text-primary)]">
              {values.haemoglobin.trim()
                ? `${values.haemoglobin} g/dL`
                : 'Not measured'}
            </span>
          </p>
          <p className="text-[var(--text-muted)]">
            Other:{' '}
            <span className="text-[var(--text-primary)]">
              {values.otherMeasurements.trim() || 'Not recorded'}
            </span>
          </p>
        </div>

        <div className={tileClass}>
          <h4 className="font-semibold text-[var(--text-primary)]">
            Reported Symptoms &amp; Notes
          </h4>
          <p className="text-[var(--text-muted)]">
            Symptoms:{' '}
            <span className="text-[var(--text-primary)]">
              {renderSymptomsSummary()}
            </span>
          </p>
          {values.symptomNotes.trim() && (
            <p className="text-[var(--text-muted)]">
              Symptom Details:{' '}
              <span className="text-[var(--text-primary)]">
                {values.symptomNotes}
              </span>
            </p>
          )}
          <p className="text-[var(--text-muted)]">
            Observations:{' '}
            <span className="text-[var(--text-primary)]">
              {values.observations.trim() || 'Not recorded'}
            </span>
          </p>
        </div>

        <div className={tileClass}>
          <h4 className="font-semibold text-[var(--text-primary)]">
            Referral &amp; Follow-up
          </h4>
          <p className="text-[var(--text-muted)]">
            Referral Advised:{' '}
            <span className="text-[var(--text-primary)] capitalize">
              {values.referralAdvised.replace('-', ' ')}
            </span>
          </p>
          {values.referralAdvised === 'yes' && (
            <p className="text-[var(--text-muted)]">
              Destination:{' '}
              <span className="text-[var(--text-primary)]">
                {values.referralDestination} ({values.referralStatus})
              </span>
            </p>
          )}
          <p className="text-[var(--text-muted)]">
            Follow-up Required:{' '}
            <span className="text-[var(--text-primary)]">
              {values.followUpRequired
                ? `Yes — ${
                    formatDisplayDate(values.nextFollowUpDate) ??
                    values.nextFollowUpDate
                  } (${values.followUpPurpose})`
                : 'No'}
            </span>
          </p>
        </div>
      </div>

      <p
        className={`text-[13px] pt-1 ${
          isDark ? 'text-[#9B9B9B]' : 'text-[#806D70]'
        }`}
      >
        Saving appends this visit to the in-memory prototype repository and does not
        overwrite the mother&apos;s original registration pregnancy dates.
      </p>
    </VisitFormSection>
  );
}
