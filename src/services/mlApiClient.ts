import type { MlPredictionDbRecord } from '@/database/schema';
import type {
  MlDevSessionResponse,
  MlHealthResponse,
  MlModelsListResponse,
  MlPredictionResponse,
  MlServiceName,
} from '@/types/ml';

export interface MlClientActor {
  role: 'MOTHER' | 'ASHA_WORKER' | 'SUPERVISOR' | 'ADMIN';
  actorId: string;
}

export interface MlPredictRequestOptions {
  patientId: string;
  features: Record<string, unknown>;
  units?: Record<string, string>;
  reportedDangerSigns?: string[];
  allowSyntheticDemo?: boolean;
}

const DEFAULT_TIMEOUT_MS = 8000;

function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_ML_API_BASE_URL;
  return typeof configured === 'string' && configured.trim()
    ? configured.trim().replace(/\/+$/, '')
    : '';
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function buildFallbackResponse(params: {
  serviceName: MlServiceName;
  patientId: string;
  status: MlPredictionResponse['status'];
  errorDetail: string;
  limitationsNotice?: string;
}): MlPredictionResponse {
  return {
    service_name: params.serviceName,
    patient_id: params.patientId,
    status: params.status,
    model_name:
      params.serviceName === 'patient_high_risk_service'
        ? 'patient_high_risk_model'
        : 'maternal_risk_level_model',
    model_version: 'unavailable',
    dataset_source:
      params.serviceName === 'patient_high_risk_service'
        ? 'maternal_dataset.csv'
        : 'Maternal Health Risk Data Set.csv',
    validation_status: 'experimental_not_clinically_validated',
    experimental_flag: true,
    predicted_label: null,
    class_probabilities: {},
    validation: null,
    safety: {
      protocol_override_applied: false,
      triggered_danger_signs: [],
      clinical_guidance:
        'Follow standard antenatal care and approved obstetric danger-sign protocols. Never wait for or rely on unavailable ML output.',
      experimental_disclaimer:
        'Experimental ML screening result — not clinically validated; requires review by a qualified healthcare professional.',
      diagnosis: null,
      treatment_recommendation: null,
      declares_patient_safe: false,
      requires_clinician_review: true,
    },
    limitations_notice:
      params.limitationsNotice ??
      'Experimental ML service could not be reached. Local clinical records remain intact.',
    timestamp_utc: new Date().toISOString(),
    sync_status: 'local-only',
    error_detail: params.errorDetail,
  };
}

class MotherMlApiClient {
  /** Volatile in-memory dev token cache (never stored in Web Storage). */
  private cachedTokenKey: string | null = null;
  private cachedToken: string | null = null;
  private tokenExpiresAtMs = 0;

  clearSession(): void {
    this.cachedTokenKey = null;
    this.cachedToken = null;
    this.tokenExpiresAtMs = 0;
  }

  private async fetchWithTimeout(
    path: string,
    init?: RequestInit
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      return await fetch(`${getApiBaseUrl()}${path}`, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async ensureDevSessionToken(actor: MlClientActor): Promise<string> {
    const key = `${actor.role}:${actor.actorId}`;
    if (
      this.cachedToken &&
      this.cachedTokenKey === key &&
      Date.now() < this.tokenExpiresAtMs - 15000
    ) {
      return this.cachedToken;
    }

    const resp = await this.fetchWithTimeout('/api/ml/dev-auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: actor.role,
        actor_id: actor.actorId,
      }),
    });

    if (!resp.ok) {
      let detail = `Authentication bridge failed (HTTP ${resp.status}).`;
      try {
        const errJson = (await resp.json()) as { detail?: string };
        if (errJson.detail) detail = errJson.detail;
      } catch {
        // Keep generic message
      }
      throw new Error(detail);
    }

    const data = (await resp.json()) as MlDevSessionResponse;
    this.cachedTokenKey = key;
    this.cachedToken = data.access_token;
    this.tokenExpiresAtMs = Date.now() + data.expires_in_seconds * 1000;
    return data.access_token;
  }

  async fetchHealth(): Promise<MlHealthResponse | null> {
    if (isBrowserOffline()) return null;
    try {
      const resp = await this.fetchWithTimeout('/api/ml/health');
      if (!resp.ok) return null;
      return (await resp.json()) as MlHealthResponse;
    } catch {
      return null;
    }
  }

  async fetchModels(): Promise<MlModelsListResponse | null> {
    if (isBrowserOffline()) return null;
    try {
      const resp = await this.fetchWithTimeout('/api/ml/models');
      if (!resp.ok) return null;
      return (await resp.json()) as MlModelsListResponse;
    } catch {
      return null;
    }
  }

  private async postPredict(
    endpointPath: string,
    serviceName: MlServiceName,
    actor: MlClientActor,
    options: MlPredictRequestOptions
  ): Promise<MlPredictionResponse> {
    if (isBrowserOffline()) {
      return buildFallbackResponse({
        serviceName,
        patientId: options.patientId,
        status: 'offline_unavailable',
        errorDetail:
          'Offline mode detected: experimental ML screening is unavailable without a connection to the FastAPI inference service (no verified offline ML runtime is installed in this browser). Previously saved prediction history remains viewable below.',
      });
    }

    let token: string;
    try {
      token = await this.ensureDevSessionToken(actor);
    } catch (err) {
      return buildFallbackResponse({
        serviceName,
        patientId: options.patientId,
        status:
          err instanceof Error && err.message.includes('Unrecognized')
            ? 'access_denied'
            : 'network_error',
        errorDetail:
          err instanceof Error
            ? err.message
            : 'Unable to reach ML authentication bridge.',
      });
    }

    try {
      const resp = await this.fetchWithTimeout(endpointPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          patient_id: options.patientId,
          features: options.features,
          units: options.units ?? null,
          reported_danger_signs: options.reportedDangerSigns ?? [],
          allow_synthetic_demo: Boolean(options.allowSyntheticDemo),
        }),
      });

      if (resp.status === 401) {
        this.clearSession();
        return buildFallbackResponse({
          serviceName,
          patientId: options.patientId,
          status: 'access_denied',
          errorDetail: 'Session authorization expired or was rejected by ML server.',
        });
      }

      if (resp.status === 503) {
        const errBody = (await resp.json().catch(() => null)) as {
          detail?: string;
        } | null;
        return buildFallbackResponse({
          serviceName,
          patientId: options.patientId,
          status: 'service_unavailable',
          errorDetail:
            errBody?.detail ??
            'Experimental ML model is unavailable on the server.',
        });
      }

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return buildFallbackResponse({
          serviceName,
          patientId: options.patientId,
          status: 'network_error',
          errorDetail: `Unexpected response from ML server (HTTP ${resp.status}).`,
        });
      }

      const parsed = (await resp.json()) as MlPredictionResponse & {
        detail?: unknown;
      };
      if (!parsed || typeof parsed.status !== 'string') {
        return buildFallbackResponse({
          serviceName,
          patientId: options.patientId,
          status: 'network_error',
          errorDetail: 'Malformed response payload from ML service.',
        });
      }
      return parsed;
    } catch (err) {
      const timedOut =
        err instanceof DOMException && err.name === 'AbortError';
      return buildFallbackResponse({
        serviceName,
        patientId: options.patientId,
        status: 'network_error',
        errorDetail: timedOut
          ? 'Request to experimental ML service timed out. Check whether the FastAPI backend is running.'
          : 'Network error reaching the experimental ML backend. Existing clinical workflows and saved local records remain available.',
      });
    }
  }

  predictPatientHighRisk(
    actor: MlClientActor,
    options: MlPredictRequestOptions
  ): Promise<MlPredictionResponse> {
    return this.postPredict(
      '/api/ml/patient-high-risk/predict',
      'patient_high_risk_service',
      actor,
      options
    );
  }

  predictMaternalRisk(
    actor: MlClientActor,
    options: MlPredictRequestOptions
  ): Promise<MlPredictionResponse> {
    return this.postPredict(
      '/api/ml/maternal-risk/predict',
      'maternal_risk_classification_service',
      actor,
      options
    );
  }

  toDbRecord(
    response: MlPredictionResponse,
    actor: MlClientActor
  ): MlPredictionDbRecord {
    const validationStatus = response.validation?.status;
    const inputCompleteness: MlPredictionDbRecord['inputCompleteness'] =
      validationStatus === 'valid'
        ? 'complete'
        : validationStatus === 'invalid_input'
          ? 'invalid'
          : 'incomplete';

    const protocolOverride = Boolean(
      response.safety?.protocol_override_applied
    );

    return {
      predictionId: `ML-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      patientId: response.patient_id,
      modelIdentifier: response.service_name,
      modelName: response.model_name,
      modelVersion: response.model_version,
      datasetSource: response.dataset_source,
      predictedCategory: response.predicted_label,
      classProbabilities: response.class_probabilities ?? {},
      predictionTimestamp:
        response.timestamp_utc || new Date().toISOString(),
      inputCompleteness,
      missingFields: response.validation?.missing_fields ?? [],
      unverifiedFields: response.validation?.unverified_fields ?? [],
      validationErrors: response.validation?.validation_errors ?? [],
      reviewStatus: protocolOverride
        ? 'protocol-override-active'
        : 'pending-clinician-review',
      origin: 'server-api',
      syncStatus: 'local-only',
      experimentalFlag: true,
      validationStatus: 'experimental_not_clinically_validated',
      limitationsNotice: response.limitations_notice,
      clinicalGuidance: response.safety?.clinical_guidance ?? '',
      experimentalDisclaimer:
        response.safety?.experimental_disclaimer ??
        'Experimental ML screening result — requires clinician review.',
      protocolOverrideApplied: protocolOverride,
      triggeredDangerSigns: response.safety?.triggered_danger_signs ?? [],
      declaresPatientSafe: false,
      recordedByActorId: actor.actorId,
      recordedByRole: actor.role,
    };
  }
}

export const mlApiClient = new MotherMlApiClient();
