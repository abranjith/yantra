export { emitJsonSchemas, JSON_SCHEMA_ARTIFACTS } from './emit/json-schema.js';
export { emitProtocolSpecDoc } from './emit/spec-doc.js';
export {
  BRIEF_SCHEMA_VERSION,
  Brief,
  BRIEF_MAX_ARTIFACTS,
  BRIEF_MAX_EXEMPTIONS,
  BRIEF_MAX_REQUIREMENTS,
  BriefArtifact,
  CAPTURE_MAX_PARTS,
  CaptureLabel,
  BriefConstraint,
  BriefRequirement,
  BriefFacets,
  BriefMetadata,
  BriefNotice,
  BriefSource,
  ChildFinding,
  KeyFinding,
  Section,
  editorialMarkIsInformative,
} from './schemas/brief.js';
export {
  BriefValidationError,
  appendNotice,
  createBrief,
  validateBrief,
  type BriefValidationIssue,
  type CreateBriefInput,
} from './schemas/brief-builder.js';
export {
  ReportTemplateReference,
  TemplateManifest,
  TemplateSlot,
  TemplateSlotConstraints,
  TemplateSlotKind,
  TemplateSlotValue,
  TemplatedReport,
  TemplatedReportValidationError,
  validateTemplatedReport,
  type TemplatedReportValidationIssue,
} from './schemas/report-template.js';
export { TaskEvent, HandoffReason } from './schemas/events.js';
export {
  AGENT_PROGRESS_KINDS,
  AGENT_PROGRESS_SHAPES,
  AgentProgressEvent,
  CONTRACT_SUMMARY_MAX,
  LIVE_ITEM_LABEL_MAX,
  LiveItem,
  PROGRESS_SUMMARY_MAX,
  agentProgressVariant,
} from './schemas/agent-progress.js';
export {
  ARTIFACT_PATH_MAX,
  BUDGET_DIMENSIONS_MAX,
  GOAL_ECHO_DISPLAY_MAX,
  INTERVENTION_EVENT_KINDS,
  MAX_RUN_EVENT_LINE_BYTES,
  PHASE_QUERY_MAX,
  PHASE_URL_MAX,
  RUN_EVENTS_SCHEMA_VERSION,
  RUN_EVENT_KINDS,
  RUN_WARNING_TEXT_MAX,
  RunEvent,
  RunEventRecord,
  RunRelativePath,
  TERMINAL_EVENT_KINDS,
  isAgentProgressRunEvent,
  isRunEventKind,
  parseRunEventLine,
  toAgentProgressEvent,
  toRunEvent,
} from './schemas/run-event.js';
export type {
  RunEvent as RunEventType,
  RunEventDelivery,
  RunEventKind,
  RunEventOf,
  RunEventReadItem,
  RunEventRecord as RunEventRecordType,
} from './schemas/run-event.js';
export type {
  AgentProgressEvent as AgentProgressEventType,
  AgentProgressKind,
  Frozen,
  LiveItem as LiveItemType,
} from './schemas/agent-progress.js';
export { AgentManifestSection, AgentRunBudgets } from './schemas/agent-manifest.js';
export type { AgentManifestSection as AgentManifestSectionType } from './schemas/agent-manifest.js';
export { ToolAuditEntry } from './schemas/tool-audit.js';
export type { ToolAuditEntry as ToolAuditEntryType } from './schemas/tool-audit.js';
export {
  ArtifactKind,
  ArtifactRef,
  SCREENSHOT_ARTIFACT_PATH_PATTERN,
  ScreenshotArtifactPath,
  artifactRefsOf,
} from './schemas/artifact-ref.js';
export {
  CaptureCapabilityRecord,
  DeliverableCaptureCapability,
  DeliverableCaptureReason,
  VisionAssistCapability,
  VisionAssistReason,
} from './schemas/capture-capability.js';
export {
  CONFIRMABLE_ACTION_KINDS,
  ConfirmationDecidedBy,
  ConfirmationDecision,
  ConfirmationRequest,
  ConsequenceLevel,
  ExpectedCost,
} from './schemas/confirmation.js';
export type {
  ConfirmableActionKind,
  ConfirmationDecidedBy as ConfirmationDecidedByType,
  ConfirmationDecision as ConfirmationDecisionType,
  ConfirmationRequest as ConfirmationRequestType,
  ConsequenceLevel as ConsequenceLevelType,
  ExpectedCost as ExpectedCostType,
} from './schemas/confirmation.js';
export {
  ExtractionErrorRow,
  ExtractionResultEnvelopeUnknown,
  extractionResultEnvelope,
  filterValidExtractionRows,
  isExtractionErrorRow,
} from './schemas/extraction.js';
export { OutputBinding, PlanSchema, TaskMismatchError, assertSameTask } from './schemas/plan.js';
export {
  CaptureRef,
  LiteralValue,
  LocatorChain,
  NameMatch,
  ParamRef,
  RoleEnum,
  SecretRef,
  TemplateRef,
  ValueRef,
} from './schemas/refs.js';
export type { IntentLocatorChain } from './schemas/refs.js';
export type { HostBoundSecretRef } from './schemas/refs.js';
export {
  ALLOWED_VERBS_BY_SCOPE,
  FailureClass,
  STEP_VERBS,
  SecurityClass,
  SecurityScope,
} from './schemas/security.js';
export type { StepVerb } from './schemas/security.js';
export {
  AssertCondition,
  AssertStep,
  BranchCondition,
  BranchStep,
  CallWorkflowStep,
  ClickModifiers,
  ClickStep,
  ConfirmationAnnotations,
  ExtractStep,
  ExtractionSchema,
  FillStep,
  FillElementStep,
  LLMSummarizeStep,
  LoopStep,
  NavigateStep,
  Step,
  WaitForStep,
} from './schemas/steps.js';
export { BudgetSchema, ScalarValue, TaskRequest } from './schemas/task.js';
export {
  AgentUsageTotals,
  UsageCall,
  UsageLedger,
  UsageProvider,
  validateUsageLedgerTotals,
} from './schemas/usage.js';
export { RUN_HEALTH_SCHEMA_VERSION, RunHealth } from './schemas/run-health.js';
export {
  ArtifactScope,
  CONTRACT_FILL_MAX_FIELDS,
  CONTRACT_MAX_ARTIFACTS,
  CONTRACT_REQUIREMENT_ID_PATTERN,
  ContractRequirementOrigin,
  FillExemption,
  SOURCE_HOST_PATTERN,
  TASK_CONTRACT_MAX_REVISIONS,
  TASK_CONTRACT_SCHEMA_VERSION,
  TaskContractBody,
  TaskContractRecord,
  artifactRequirementId,
  type TaskContractBodyInput,
} from './schemas/task-contract.js';
export {
  TASK_OUTCOME_TABLE,
  TaskOutcome,
  TerminationReason,
  type TaskOutcomeMapping,
} from './schemas/task-outcome.js';
export {
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  OUTCOME_REASON_MAX,
  SHORTFALL_NOTICE_KINDS,
  describeOutcome,
  isShortfallNotice,
  outcomeFlagWord,
  outcomeFromWord,
  type OutcomeFacts,
} from './schemas/outcome-words.js';
export {
  LocatorCandidate,
  ParamDeclaration,
  RegexShape,
  WorkflowFile,
  WorkflowOutput,
  WorkflowStep,
  WorkflowSynthesis,
  WorkflowValueExpression,
} from './schemas/workflow.js';
export {
  CapturedActionSchema,
  ClickActionSchema,
  ElementDescriptorSchema,
  FillActionSchema,
  InputTypeHintSchema,
  NavigateActionSchema,
  RankedCandidateSchema,
  RecordingDraftSchema,
  RecordingMetadataSchema,
  StopReasonSchema,
  WaitActionSchema,
  type CapturedAction,
  type ClickAction,
  type ElementDescriptor,
  type FillAction,
  type InputTypeHint,
  type NavigateAction,
  type RankedCandidate,
  type RawCapturedActionInput,
  type RawFillAction,
  type RecordingDraft,
  type RecordingMetadata,
  type StopReason,
  type WaitAction,
} from './schemas/recording-draft.js';
export {
  BudgetSnapshot,
  DiscoveryBudget,
  DiscoveryCycle,
  DiscoveryDone,
  DiscoveryObservation,
  DiscoveryOutcome,
  DiscoveryProposal,
  DiscoverySession,
  DiscoveryStepOutcome,
  DiscoveryValidation,
  InteractableDescriptor,
  normalizeProposal,
  validateDiscoveryProposal,
} from './schemas/discovery.js';
export type {
  BudgetSnapshot as BudgetSnapshotType,
  DiscoveryBudget as DiscoveryBudgetType,
  DiscoveryCycle as DiscoveryCycleType,
  DiscoveryDone as DiscoveryDoneType,
  DiscoveryObservation as DiscoveryObservationType,
  DiscoveryOutcome as DiscoveryOutcomeType,
  DiscoveryProposal as DiscoveryProposalType,
  DiscoverySession as DiscoverySessionType,
  DiscoveryStepOutcome as DiscoveryStepOutcomeType,
  DiscoveryValidation as DiscoveryValidationType,
  InteractableDescriptor as InteractableDescriptorType,
} from './schemas/discovery.js';

export { err, ok, type Result } from './utils/result.js';
export { ULID_PATTERN, generateUlid } from './utils/ulid.js';
export {
  ValidationError,
  validateSemantics,
  validateWorkflowSemantics,
  type SemanticValidationContext,
  type ValidatedPlan,
  type ValidatedWorkflow,
  type ValidationWarning,
} from './validators/semantic.js';
export {
  SCHEMA_VERSION,
  SUPPORTED_SCHEMA_VERSIONS,
  VersionError,
  parseSchemaVersion,
  selectValidator,
  type PlanValidator,
  type SchemaVersion,
} from './version.js';

export type { Plan } from './schemas/plan.js';
export type { TaskRequest as TaskRequestType } from './schemas/task.js';
export type { Step as StepType } from './schemas/steps.js';
export type { WorkflowFile as WorkflowFileType } from './schemas/workflow.js';

// Compatibility export used by FEAT-001 scaffold smoke tests.
export const PROTOCOL_VERSION = '0.0.1' as const;
export { ActionId, BriefAction } from './schemas/action-evidence.js';
// FEAT-062: the command registry, also published as `@yantra/protocol/commands`.
export * from './commands/index.js';
export type ProtocolVersion = typeof PROTOCOL_VERSION;

export { CommandResultMessageSchema, type CommandResultMessage } from './schemas/command-result.js';

export * from './schemas/execution-receipt.js';
export * from './schemas/run-lease.js';
export * from './schemas/run-channel.js';
export * from './schemas/screencast.js';
export * from './schemas/app-host.js';
export * from './schemas/app-rpc.js';
export * from './schemas/run-artifacts.js';
export * from './schemas/cli-reads.js';
export * from './preferences/catalog.js';
export * from './schemas/run-result.js';
export * from './schemas/ui-mission.js';
export * from './schemas/intervention.js';
export * from './schemas/cli-read-outputs.js';
export * from './schemas/credentials.js';
export * from './schemas/doctor.js';
export * from './schemas/init-questions.js';
