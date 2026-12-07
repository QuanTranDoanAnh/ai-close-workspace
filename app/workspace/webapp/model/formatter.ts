/**
 * The shared status formatter of the Close Workspace app (FE-12, UI-07). Every status in the app is rendered
 * through this module with the vocabulary of intent-spec 9.2: an i18n text, a semantic state and, where the
 * Fiori "Object Status" article has one, an icon. The module has no import, so Jest can load it.
 */

/** The status kinds of the F-06 status mapping. */
export type StatusKind = 'RUN' | 'PLAN_STEP' | 'AGENT_ACTION' | 'PROPOSAL' | 'HANDOFF';

/** The sap.ui.core.ValueState values a status may take. */
export type SemanticState = 'None' | 'Information' | 'Warning' | 'Success' | 'Error';

/** The source of translated texts; BaseController implements it. */
export interface TextSource {
  getText(key: string, args?: string[]): string;
}

/** How one status is shown: text, semantic state and icon ('' = no icon). */
export interface StatusPresentation {
  text: string;
  state: SemanticState;
  icon: string;
}

const ICON_INFORMATION = 'sap-icon://information';
const ICON_WARNING = 'sap-icon://alert';
const ICON_SUCCESS = 'sap-icon://sys-enter-2';
const ICON_ERROR = 'sap-icon://error';
const NO_ICON = '';

/** One vocabulary entry; the text is read with a literal key so that the i18n check sees every key. */
interface VocabularyEntry {
  text(texts: TextSource): string;
  state: SemanticState;
  icon: string;
}

const NOT_STARTED: VocabularyEntry = {
  text: (texts) => texts.getText('status.notStarted'),
  state: 'None',
  icon: NO_ICON,
};
const IN_PROGRESS: VocabularyEntry = {
  text: (texts) => texts.getText('status.inProgress'),
  state: 'Information',
  icon: ICON_INFORMATION,
};
const NEEDS_DECISION: VocabularyEntry = {
  text: (texts) => texts.getText('status.needsDecision'),
  state: 'Warning',
  icon: ICON_WARNING,
};
const HANDED_OVER: VocabularyEntry = {
  text: (texts) => texts.getText('status.handedOver'),
  state: 'Information',
  icon: ICON_INFORMATION,
};
const DONE: VocabularyEntry = {
  text: (texts) => texts.getText('status.done'),
  state: 'Success',
  icon: ICON_SUCCESS,
};
const REJECTED_RETURNED: VocabularyEntry = {
  text: (texts) => texts.getText('status.rejectedReturned'),
  state: 'Error',
  icon: ICON_ERROR,
};
const READY_TO_RUN: VocabularyEntry = {
  text: (texts) => texts.getText('status.readyToRun'),
  state: 'Information',
  icon: ICON_INFORMATION,
};
const FAILED: VocabularyEntry = {
  text: (texts) => texts.getText('status.failed'),
  state: 'Error',
  icon: ICON_ERROR,
};
const APPROVED_AND_POSTED: VocabularyEntry = {
  text: (texts) => texts.getText('status.approvedAndPosted'),
  state: 'Success',
  icon: ICON_SUCCESS,
};
const REVERSED: VocabularyEntry = {
  text: (texts) => texts.getText('status.reversed'),
  state: 'None',
  icon: NO_ICON,
};

/** The status mapping of the F-06 spec: kind and code to vocabulary entry. */
const STATUS_MAPPING: Record<StatusKind, Partial<Record<string, VocabularyEntry>>> = {
  RUN: {
    PLANNING: IN_PROGRESS,
    RUNNING: IN_PROGRESS,
    WAITING_FOR_DECISION: NEEDS_DECISION,
    COMPLETED: DONE,
    FAILED: FAILED,
  },
  PLAN_STEP: {
    NOT_STARTED: NOT_STARTED,
    IN_PROGRESS: IN_PROGRESS,
    NEEDS_DECISION: NEEDS_DECISION,
    HANDED_OVER: HANDED_OVER,
    DONE: DONE,
    REJECTED_RETURNED: REJECTED_RETURNED,
    READY: READY_TO_RUN,
    FAILED: FAILED,
  },
  AGENT_ACTION: {
    IN_PROGRESS: IN_PROGRESS,
    DONE: DONE,
    FAILED: FAILED,
  },
  PROPOSAL: {
    PENDING: NEEDS_DECISION,
    APPROVED: IN_PROGRESS,
    POSTED: APPROVED_AND_POSTED,
    REJECTED: REJECTED_RETURNED,
    REVERSED: REVERSED,
  },
  HANDOFF: {
    OPEN: HANDED_OVER,
    RESOLVED: DONE,
    NEEDS_DECISION: NEEDS_DECISION,
  },
};

/** The presentation of a status code of a kind, or undefined for an empty or unknown code. */
export function presentStatus(texts: TextSource, kind: StatusKind, code: string | null | undefined): StatusPresentation | undefined {
  if (!code || !Object.prototype.hasOwnProperty.call(STATUS_MAPPING[kind], code)) {
    return undefined;
  }
  const entry = STATUS_MAPPING[kind][code];
  if (!entry) {
    return undefined;
  }
  return { text: entry.text(texts), state: entry.state, icon: entry.icon };
}

export default {
  /** The text of a run status (History and the Workspace header). */
  runStatusText(this: TextSource, code?: string): string {
    return presentStatus(this, 'RUN', code)?.text ?? '';
  },

  /** The semantic state of a run status. */
  runStatusState(this: TextSource, code?: string): SemanticState {
    return presentStatus(this, 'RUN', code)?.state ?? 'None';
  },

  /** The icon of a run status, '' for none. */
  runStatusIcon(this: TextSource, code?: string): string {
    return presentStatus(this, 'RUN', code)?.icon ?? NO_ICON;
  },

  /** The text of a run mode: LIVE or SIMULATED. */
  modeText(this: TextSource, mode?: string): string {
    switch (mode) {
      case 'LIVE':
        return this.getText('mode.live');
      case 'SIMULATED':
        return this.getText('mode.simulated');
      default:
        return '';
    }
  },

  /** Whether the "Sample data" notice shows: the setting MODE or the selected run's mode is SIMULATED (decision 6). */
  sampleDataVisible(this: TextSource, settingMode?: string, runMode?: string): boolean {
    return settingMode === 'SIMULATED' || runMode === 'SIMULATED';
  },

  /** The sender of a conversation message: USER or ASSISTANT. */
  senderText(this: TextSource, role?: string): string {
    switch (role) {
      case 'USER':
        return this.getText('sender.user');
      case 'ASSISTANT':
        return this.getText('sender.assistant');
      default:
        return '';
    }
  },

  /** The AI notice of a message (intent-spec 9.3): for ASSISTANT messages only, '' otherwise. */
  aiNoticeText(this: TextSource, role?: string): string {
    return role === 'ASSISTANT' ? this.getText('aiNotice.text') : '';
  },

  /** Whether the Conversation input can be sent: a text that is not blank, and no message being sent (INT-01 AC-21, AC-22). */
  canSend(this: TextSource, text?: string, isSending?: boolean): boolean {
    return isSending !== true && typeof text === 'string' && text.trim().length > 0;
  },
};
