import { VisitFormSection } from '@/components/asha/antenatal/VisitFormSection';
import { useTheme } from '@/hooks/useTheme';
import type {
  AntenatalVisitFormValues,
  ReportedSymptom,
  SymptomAssessmentState,
} from '@/types/antenatalVisit';
import type { VisitFieldErrors } from '@/utils/visitValidation';

interface SymptomSelectorProps {
  values: AntenatalVisitFormValues;
  errors: VisitFieldErrors;
  onChange: <K extends keyof AntenatalVisitFormValues>(
    field: K,
    value: AntenatalVisitFormValues[K]
  ) => void;
}

export const SYMPTOM_LABELS: Record<ReportedSymptom, string> = {
  headache: 'Headache',
  'visual-disturbances': 'Visual disturbances',
  swelling: 'Swelling',
  fever: 'Fever',
  vomiting: 'Vomiting',
  'abdominal-pain': 'Abdominal pain',
  bleeding: 'Bleeding',
  'difficulty-breathing': 'Difficulty breathing',
  'reduced-fetal-movement': 'Reduced fetal movement (when applicable)',
  other: 'Other',
};

const SYMPTOM_OPTIONS: ReportedSymptom[] = [
  'headache',
  'visual-disturbances',
  'swelling',
  'fever',
  'vomiting',
  'abdominal-pain',
  'bleeding',
  'difficulty-breathing',
  'reduced-fetal-movement',
  'other',
];

const ASSESSMENT_STATES: Array<{
  value: SymptomAssessmentState;
  label: string;
}> = [
  { value: 'none-reported', label: 'No symptoms reported' },
  { value: 'symptoms-present', label: 'Symptoms reported (select below)' },
  { value: 'not-assessed', label: 'Unknown / Not assessed' },
];

export function SymptomSelector({
  values,
  errors,
  onChange,
}: SymptomSelectorProps) {
  const { isDark } = useTheme();

  function handleAssessmentChange(nextState: SymptomAssessmentState) {
    onChange('symptomAssessment', nextState);
    if (nextState !== 'symptoms-present' && values.symptoms.length > 0) {
      onChange('symptoms', []);
    }
  }

  function handleToggleSymptom(symptom: ReportedSymptom) {
    if (values.symptomAssessment !== 'symptoms-present') {
      onChange('symptomAssessment', 'symptoms-present');
    }
    const exists = values.symptoms.includes(symptom);
    const updated = exists
      ? values.symptoms.filter((item) => item !== symptom)
      : [...values.symptoms, symptom];
    onChange('symptoms', updated);
  }

  return (
    <VisitFormSection
      title="Section D — Symptoms Reported"
      badge="Observations only"
      description="Record symptoms reported by the mother. Symptoms are observations, not diagnoses—never infer presence or absence if not assessed."
    >
      <div className="space-y-4">
        <div
          role="radiogroup"
          aria-label="Symptom assessment status"
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
        >
          {ASSESSMENT_STATES.map((option) => {
            const isSelected = values.symptomAssessment === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleAssessmentChange(option.value)}
                className={[
                  'min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left text-[14px] leading-[1.43] transition-colors focus-brand cursor-pointer',
                  isSelected
                    ? isDark
                      ? 'border-[#FFE8C4]/55 bg-[#FFE8C4]/18 text-[#ECECEC] font-medium'
                      : 'border-[#e8c68f] bg-[#FFE8C4] text-[#49383D] font-medium'
                    : isDark
                      ? 'border-white/12 bg-[#212121] text-[#9B9B9B] hover:text-[#ECECEC]'
                      : 'border-[#EADBD2] bg-white text-[#806D70] hover:text-[#49383D]',
                ].join(' ')}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {values.symptomAssessment === 'symptoms-present' && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SYMPTOM_OPTIONS.map((symptom) => {
                const checked = values.symptoms.includes(symptom);
                return (
                  <label
                    key={symptom}
                    className={[
                      'flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[14px] leading-[1.43] cursor-pointer transition-colors',
                      checked
                        ? isDark
                          ? 'border-[#FFCED8]/50 bg-[#FFCED8]/15 text-[#ECECEC] font-medium'
                          : 'border-[#FFCED8] bg-[#FFDDDD]/60 text-[#49383D] font-medium'
                        : isDark
                          ? 'border-white/10 bg-[#212121] text-[#ECECEC]/90 hover:bg-[#2A2A2A]'
                          : 'border-[#EADBD2] bg-white text-[#49383D] hover:bg-[#FFF4DE]/50',
                    ].join(' ')}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleSymptom(symptom)}
                      className="h-4 w-4 rounded accent-[#49383D] cursor-pointer"
                    />
                    <span>{SYMPTOM_LABELS[symptom]}</span>
                  </label>
                );
              })}
            </div>

            {errors.symptoms && (
              <p
                role="alert"
                className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
              >
                {errors.symptoms}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="visit-symptom-notes"
            className="block text-[14px] font-medium leading-[1.43] text-[var(--text-primary)]"
          >
            Additional Symptom Description (Optional)
          </label>
          <textarea
            id="visit-symptom-notes"
            rows={2}
            value={values.symptomNotes}
            onChange={(e) => onChange('symptomNotes', e.target.value)}
            placeholder="Record exact words or timing reported by the mother..."
            className={[
              'w-full rounded-xl border p-3 text-[15px] leading-[1.5] focus-brand theme-transition',
              isDark
                ? 'border-white/12 bg-[#212121] text-[#ECECEC] placeholder:text-[#9B9B9B]/65'
                : 'border-[#EADBD2] bg-white text-[#49383D] placeholder:text-[#806D70]/65',
            ].join(' ')}
          />
          {errors.symptomNotes && (
            <p
              role="alert"
              className={`text-[13px] ${isDark ? 'text-[#FFCED8]' : 'text-[#9c3f4d]'}`}
            >
              {errors.symptomNotes}
            </p>
          )}
        </div>
      </div>
    </VisitFormSection>
  );
}
