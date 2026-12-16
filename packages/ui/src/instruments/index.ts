/**
 * Drshya instruments: product components built from primitives and protocol
 * types (FEAT-065, FEAT-066). Browser code only.
 */

export {
  Bindu,
  BINDU_LABELS,
  BINDU_STATES,
  binduStyles,
  type BinduProps,
  type BinduState,
} from './bindu.js';
export {
  DISPLAYED_STATE_LABELS,
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  OutcomeBadge,
  outcomeBadgeStyles,
  outcomeLabel,
  type OutcomeBadgeProps,
} from './OutcomeBadge.js';
export { CitationChip, citationLabel, type CitationChipProps } from './CitationChip.js';
export {
  CAPTURE_IMAGE_CAP_BYTES,
  CaptureGallery,
  groupCaptureSets,
  type CaptureGalleryProps,
  type CaptureItem,
} from './CaptureGallery.js';
export { ConditionTable, type ConditionTableProps } from './ConditionTable.js';
export { RequirementList, StatusWord, type RequirementListProps } from './RequirementList.js';
export {
  SafeMarkdown,
  isSafeExternalHref,
  parseCitationRef,
  remarkCitations,
  type CitationContext,
  type CitationRef,
  type SafeMarkdownProps,
} from './SafeMarkdown.js';
export { ACTION_NOT_RECORDED, ActionEvidence, type ActionEvidenceProps } from './ActionEvidence.js';
export {
  EvidencePane,
  SourceEvidence,
  type EvidenceBackReference,
  type EvidencePaneProps,
  type SourceEvidenceProps,
} from './EvidencePane.js';
export {
  PROTECTED_MASK,
  PROTECTED_REASON_TEXT,
  ProtectedValue,
  type ProtectedReason,
  type ProtectedValueProps,
  type ProtectedVerdict,
} from './ProtectedValue.js';
export {
  EventInspector,
  treeEntries,
  type EventInspectorProps,
  type JsonTreeOptions,
} from './EventInspector.js';
export {
  RunTimeline,
  timelineRowLabel,
  type Phase,
  type RowTone,
  type RunTimelineEntry,
  type RunTimelineProps,
  type ToolStatus,
} from './RunTimeline.js';
export {
  BudgetGauge,
  BudgetGauges,
  budgetName,
  formatBudgetAmount,
  isExhausted,
  isNearLimit,
  NEAR_LIMIT_SHARE,
  type BudgetGaugeDensity,
  type BudgetGaugeProps,
  type BudgetGaugesProps,
  type BudgetGaugeValue,
  type BudgetUnit,
} from './BudgetGauge.js';
export { TruncatedText, type TruncatedTextProps } from './TruncatedText.js';
export {
  ContractRing,
  arcPath,
  contractRingLabel,
  type ContractRingProps,
  type RingSegment,
  type RingSegmentState,
} from './ContractRing.js';
export { LiveRequirementList, type LiveRequirementListProps } from './RequirementList.js';
export {
  RunStatusBanner,
  type RunStatusBannerProps,
  type StatusBannerAction,
  type StatusBannerTone,
} from './RunStatusBanner.js';
export { GuardedSwitch, guardedSwitchHoldMs, type GuardedSwitchProps } from './GuardedSwitch.js';
export {
  CliTwin,
  TWIN_SHELL_LABELS,
  type CliTwinProps,
  type TwinFormat,
  type TwinShell,
} from './CliTwin.js';
export {
  BROWSER_VIEWPORT_MESSAGES,
  BROWSER_VIEWPORT_UNAVAILABLE,
  BrowserViewport,
  browserViewportMessage,
  type BrowserViewportProps,
  type BrowserViewportReason,
  type BrowserViewportState,
} from './BrowserViewport.js';
export { HealthCheck, type HealthCheckProps } from './HealthCheck.js';
