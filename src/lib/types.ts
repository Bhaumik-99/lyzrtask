export type UserRole = 'UA' | 'UW' | 'SENIOR_UW' | 'CUO' | 'COMPLIANCE';

export type AuthorityTier = 'UW' | 'SENIOR_UW' | 'CUO';

export interface UserPersona {
  id: string;
  name: string;
  title: string;
  role: UserRole;
  email: string;
  tivAuthorityUsd: number;
  maxLossRatioPct: number;
  canDecide: boolean;
  canOverrideRestricted: boolean;
  canSyncPas: boolean;
  canSendRfi: boolean;
}

export type SubmissionStatus =
  | 'RECEIVED'
  | 'TRIAGING'
  | 'NEEDS_UA_REVIEW'
  | 'AWAITING_RFI'
  | 'READY_FOR_UW'
  | 'REFERRED'
  | 'QUOTED'
  | 'DECLINED';

export type Disposition = 'QUOTE' | 'DECLINE' | 'REFER' | 'REQUEST_INFO';

export type DocumentType = 'APPLICATION' | 'SOV' | 'LOSS_RUN' | 'COVER_NOTE' | 'OTHER';

export interface FieldProvenance {
  documentName: string;
  location: string; // e.g., "Page 1" or "Sheet1!B4"
  snippet: string;
  confidence: number; // 0 to 1
  editedByHuman?: {
    actorName: string;
    editedAt: string;
    previousValue: string;
    reason: string;
  };
}

export interface SubmissionDocument {
  id: string;
  submissionId: string;
  filename: string;
  mimeType: string;
  docType: DocumentType;
  sizeBytes: number;
  sha256: string;
  storagePath: string;
  extractedText: string;
  pageOrRowCount: number;
  uploadedAt: string;
}

export interface SovLocation {
  locationNumber: number;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  buildingValue: number;
  contentsValue: number;
  biValue: number;
  totalValue: number;
  construction: string;
  occupancy: string;
  yearBuilt: number | null;
  roofYear: number | null;
  sprinklered: boolean | null;
  protectionClass: number | null;
  catZone: string;
  distanceToCoastMiles: number | null;
  riskFlags: string[];
}

export interface LossRecord {
  claimNumber: string;
  policyYear: string;
  dateOfLoss: string;
  lineOfBusiness: 'Property' | 'General Liability' | 'Other';
  status: 'Closed' | 'Open';
  paid: number;
  reserved: number;
  totalIncurred: number;
  description: string;
  valuationDate: string;
}

export interface ExtractedSubmissionData {
  namedInsured: string;
  dba?: string;
  fein?: string;
  naicsCode: string;
  naicsDescription: string;
  operationsSummary: string;
  headquartersState: string;
  effectiveDate: string;
  expirationDate: string;
  requestedLines: string[];
  propertyLimitRequested: number;
  glLimitRequested: string;
  deductibleRequested: number;
  targetPremiumUsd: number;
  annualRevenueUsd: number;
  employeeCount: number;
  reportedTivUsd: number;
  calculatedSovTivUsd: number;
  lossRunsYearsProvided: number;
  lossRunsValuationDate: string;
  acordSigned: boolean;
  provenance: Record<string, FieldProvenance>;
}

export interface DiscrepancyItem {
  id: string;
  field: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  sourceA: string;
  valueA: string;
  sourceB: string;
  valueB: string;
  summary: string;
  resolved: boolean;
}

export type AppetiteTier = 'PREFERRED' | 'STANDARD' | 'RESTRICTED' | 'PROHIBITED';

export interface RuleCheckResult {
  ruleId: string;
  category: 'APPETITE' | 'PROPERTY_COPE' | 'CAT_EXPOSURE' | 'LOSS_HISTORY' | 'AUTHORITY' | 'CLEARANCE';
  title: string;
  status: 'PASS' | 'WARN' | 'FAIL' | 'REFER';
  actualValue: string;
  threshold: string;
  citation: string;
  detail: string;
}

export interface LossMetrics {
  totalClaimsCount: number;
  openClaimsCount: number;
  totalPaidUsd: number;
  totalReservedUsd: number;
  totalIncurredUsd: number;
  largestClaimUsd: number;
  fiveYearLossRatioPct: number;
  yearsCovered: number;
  valuationAgeDays: number;
}

export interface SovMetrics {
  locationCount: number;
  totalTivUsd: number;
  maxSingleLocationTivUsd: number;
  maxSingleLocationPct: number;
  sprinkleredTivPct: number;
  avgBuildingAgeYears: number | null;
  oldestRoofAgeYears: number | null;
  tier1CoastalTivUsd: number;
  missingCopeFieldsCount: number;
}

export interface AppetiteEvaluation {
  guideVersion: string;
  overallTier: AppetiteTier;
  naicsTier: AppetiteTier;
  naicsLabel: string;
  ruleChecks: RuleCheckResult[];
  lossMetrics: LossMetrics;
  sovMetrics: SovMetrics;
  requiredAuthorityTier: AuthorityTier;
  authorityTriggers: string[];
  score: number; // 0-100 underwriting fit score
}

export interface MissingInfoItem {
  id: string;
  field: string;
  severity: 'HARD_BLOCKER' | 'SUBJECTIVITY';
  reason: string;
  ruleCitation: string;
}

export interface CompletenessCheck {
  completeForQuoting: boolean;
  completenessPct: number;
  hardBlockers: MissingInfoItem[];
  subjectivities: MissingInfoItem[];
  draftRfiSubject: string;
  draftRfiBody: string;
}

export interface PasClearanceResult {
  status: 'CLEAR' | 'RENEWAL_MATCH' | 'PRIOR_DECLINATION' | 'BROKER_CONFLICT';
  matchedAccountId?: string;
  matchedPolicyNumber?: string;
  matchedBrokerFirm?: string;
  matchedDate?: string;
  summary: string;
  ruleCitation: string;
}

export interface AgentRecommendation {
  disposition: Disposition;
  confidence: number;
  requiredAuthorityTier: AuthorityTier;
  assignedUwSuggestionId: string;
  headline: string;
  executiveSummary: string;
  keyPositives: string[];
  keyConcerns: string[];
  recommendedTerms: {
    indicativePremiumRange?: string;
    recommendedDeductible?: string;
    windHailSublimit?: string;
    subjectivities: string[];
  };
  referralReasons: string[];
  declinationReasonCode?: string;
  generatedAt: string;
  agentRunId: string;
}

export interface UnderwriterDecision {
  disposition: 'QUOTE' | 'DECLINE' | 'REFER';
  decidedById: string;
  decidedByName: string;
  decidedByRole: UserRole;
  decidedAt: string;
  rationale: string;
  reasonCodes: string[];
  humanOverrodeAgent: boolean;
  overrideJustification?: string;
  referredToTier?: AuthorityTier;
  quoteTerms?: {
    quotedPremiumUsd?: number;
    deductibleUsd?: number;
    subjectivities: string[];
  };
  agentRecommendationAtDecision: Disposition | null;
}

export interface RfiRecord {
  id: string;
  sentAt: string;
  sentById: string;
  sentByName: string;
  toEmail: string;
  subject: string;
  body: string;
  itemsRequested: string[];
}

export interface PasSyncState {
  synced: boolean;
  pasSubmissionId: string | null;
  syncedAt: string | null;
  syncedByName: string | null;
  lastPayloadHash: string | null;
}

export interface SubmissionRecord {
  id: string;
  receivedAt: string;
  slaDueAt: string;
  status: SubmissionStatus;
  assignedUaId: string;
  assignedUwId: string;
  requiredAuthorityTier: AuthorityTier;
  brokerName: string;
  brokerFirm: string;
  brokerEmail: string;
  emailSubject: string;
  emailBody: string;
  extractedData: ExtractedSubmissionData | null;
  locations: SovLocation[];
  lossRuns: LossRecord[];
  discrepancies: DiscrepancyItem[];
  appetiteEvaluation: AppetiteEvaluation | null;
  completenessCheck: CompletenessCheck | null;
  pasClearance: PasClearanceResult | null;
  recommendation: AgentRecommendation | null;
  decision: UnderwriterDecision | null;
  rfiHistory: RfiRecord[];
  pasSync: PasSyncState;
  latestAgentRunId: string | null;
  documents?: SubmissionDocument[];
}

export interface ToolCallTrace {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  output: unknown;
  durationMs: number;
  status: 'OK' | 'ERROR';
}

export interface AgentStepTrace {
  agentId: 'intake-extractor' | 'appetite-evaluator' | 'completeness-checker' | 'triage-synthesizer';
  agentTitle: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  summary: string;
  reasoning: string;
  toolCalls: ToolCallTrace[];
}

export interface AgentRunRecord {
  id: string;
  submissionId: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  engineMode: 'LIVE_LLM' | 'DETERMINISTIC_FALLBACK';
  provider: string;
  modelId: string;
  appetiteGuideVersion: string;
  status: 'COMPLETED' | 'FAILED';
  totalTokens: number;
  inputDocumentHashes: Array<{ filename: string; sha256: string }>;
  steps: AgentStepTrace[];
  errorMessage?: string;
}

export interface AuditEvent {
  seq: number;
  id: string;
  submissionId: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  actorType: 'HUMAN' | 'AGENT' | 'SYSTEM';
  eventType:
    | 'SUBMISSION_RECEIVED'
    | 'DOCUMENT_INGESTED'
    | 'AGENT_RUN_STARTED'
    | 'AGENT_STEP_COMPLETED'
    | 'AGENT_RECOMMENDATION_ISSUED'
    | 'FIELD_EDITED_BY_HUMAN'
    | 'RFI_SENT_TO_BROKER'
    | 'PAS_SYNCED'
    | 'ROUTED_TO_UNDERWRITER'
    | 'HUMAN_DECISION_RECORDED'
    | 'APPETITE_GUIDE_UPDATED';
  summary: string;
  details: Record<string, unknown>;
  prevHash: string;
  eventHash: string;
}

export interface PasAccountRecord {
  accountId: string;
  insuredName: string;
  fein: string;
  naicsCode: string;
  state: string;
  recordType: 'ACTIVE_POLICY' | 'OPEN_SUBMISSION' | 'PRIOR_DECLINATION' | 'SYNCED_INTAKE';
  policyOrRefNumber: string;
  brokerFirm: string;
  brokerContact: string;
  tivUsd: number;
  premiumUsd: number | null;
  effectiveDate: string;
  status: string;
  notes: string;
  linkedSubmissionId?: string;
  updatedAt: string;
}

export interface LlmRuntimeConfig {
  provider: 'none' | 'groq' | 'anthropic' | 'openai' | 'gemini';
  modelId: string;
  hasApiKey: boolean;
  source: 'env' | 'runtime_override' | 'none';
}
