# MOTHER — Clinical Approval & Knowledge Governance Matrix (Stage 4.3)

> **CRITICAL GOVERNANCE STATUS: HUMAN CLINICAL APPROVAL INCOMPLETE**  
> Automated technical tests verify that unapproved clinical guidance is blocked from RAG and that safety boundaries enforce non-diagnostic safeguards. **Automated tests do NOT grant medical or regulatory approval.** All clinical guidelines remain blocked (`pending_review`) until formally reviewed and signed off by qualified obstetric/clinical professionals.

---

## 1. Tracked Knowledge & Model Inventory Matrix

| Source / Component ID | Domain / Category | Authoritative Issuer / Publisher | Evidence Classification | Publication Date | Review Due Date | Current Status | Active in RAG? | Required Human Sign-Off (Outstanding) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `mother-app-guide-v1` | App features (`app_documentation`) | MOTHER Engineering Documentation | `app_workflow_guidance` | 2026-12-01 | 2027-12-17 | `approved` (non-clinical UI doc) | Yes (app help only) | Optional product QA; not clinical guidance |
| `mother-glossary-anc-v1` | ANC app glossary (`app_documentation`) | MOTHER Terminology Guide | `app_workflow_guidance` | 2026-12-01 | 2027-12-17 | `approved` (non-clinical term) | Yes (glossary only) | Optional clinical terminology review |
| `mother-glossary-edd-v1` | EDD app glossary (`app_documentation`) | MOTHER Terminology Guide | `app_workflow_guidance` | 2026-12-01 | 2027-12-17 | `approved` (non-clinical term) | Yes (glossary only) | Optional clinical terminology review |
| `who-anc-2016-pending` | Routine Antenatal Care (`clinical_protocol`) | World Health Organization (WHO) | `who_guideline` | 2016-11-07 | 2027-06-30 | **`pending_review`** | **No (Blocked)** | Qualified OB/GYN & Public Health Reviewer extraction + sign-off |
| `mohfw-pmsma-anc-pending` | High-risk screening & PHC referral (`clinical_protocol`) | MoHFW, Government of India | `mohfw_nhm_guideline` | 2022-01-01 | 2027-06-30 | **`pending_review`** | **No (Blocked)** | MoHFW/NHM Obstetric Medical Officer verification & sign-off |
| `nhm-asha-home-postnatal-pending` | Postnatal, breastfeeding & newborn (`educational_material`) | NHM, MoHFW India | `mohfw_nhm_guideline` | 2021-01-01 | 2027-06-30 | **`pending_review`** | **No (Blocked)** | Maternal/Neonatal Specialist approval & regional language check |
| `nhm-mcp-trimester-education-pending` | Trimester education (`first_trimester`, MCP card) | MoHFW & MWCD, India | `mohfw_nhm_guideline` | 2023-03-01 | 2027-06-30 | **`pending_review`** | **No (Blocked)** | Clinician extraction + Kannada/Malayalam/Hindi/Tulu review |
| `who-nhm-obstetric-danger-signs-pending` | Danger sign counseling (`clinical_protocol`) | WHO / NHM Maternal Health Division | `who_guideline` | 2022-06-15 | 2027-06-30 | **`pending_review`** | **No (Blocked)** | Clinical Medical Board sign-off on expanded narrative text |
| `mohfw-anemia-mukt-bharat-pending` | Anaemia screening & counseling (`clinical_protocol`) | MoHFW India (AMB) | `mohfw_nhm_guideline` | 2021-04-01 | 2027-06-30 | **`pending_review`** | **No (Blocked)** | OB/GYN review of non-prescriptive educational wording |

---

## 2. ML & Deterministic Safety Boundaries Approval Status

| System Component | Validation Status | Clinical Claim Constraints | Human / Regulatory Status |
| :--- | :--- | :--- | :--- |
| Model 1 (`patient_high_risk_service`) & Model 2 (`maternal_risk_classification_service`) | `experimental_not_clinically_validated` | Must never present ML score as medical diagnosis, safe clearance, or clinical override | **Pending prospective clinical validation & institutional ethics approval** |
| Pre-LLM `DangerSignRouter` & `ClinicalSafetyLayer` | Deterministic safety rule active | Triggers immediate PHC/hospital referral guidance without delay on explicit red-flag signs | **Pending clinical board review of regional-language red-flag phrase lexicon (`kn`, `ml`, `hi`, `tcy`)** |
| Human Escalation (`queue_asha_connection`) | Local queue only (`notification_delivery_confirmed=False`) | Explicitly states delivery is NOT externally confirmed; never tells mother to wait for ASHA | **Pending production SMS/IVR/facility notification gateway integration** |

---

## 3. Unresolved Clinical Decisions Requiring Qualified Human Input

1. **Exact Verified Body Text Extraction:** Authoritative verbatim summaries from WHO ANC 2016, PMSMA, MCP Card, NHM HBNC, and Anaemia Mukt Bharat must be authored/verified by qualified obstetric clinicians before promoting any entry to `approved` via `/api/clinical-governance/review`.
2. **Regional Language Medical Terminology QA:** Clinical equivalents for danger signs, iron/folate education, and nutrition terms in **Kannada, Malayalam, Hindi, and Tulu** have not yet undergone native-speaker obstetric validation.
3. **Facility Referral Threshold Mapping:** Customizing numeric BP/Hb alert thresholds per state/district FRU referral guidelines requires clinical medical-director sign-off (system intentionally refuses to invent thresholds autonomously).
4. **ASHA Emergency Escalation Transport:** Determining whether urgent alerts dispatch via SMS gateway, WhatsApp Business API, or PHC call center (and how confirmed delivery receipts return to MOTHER) remains an open clinical operations decision.
