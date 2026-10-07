/** Custom event name used to request opening the recording setup modal from anywhere in the app. */
export const OPEN_RECORDING_MODAL_EVENT = 'lilka:open-recording-modal';

/** Opens the floating notifications panel anchored to the app chrome. */
export const OPEN_INBOX_MODAL_EVENT = 'lilka:open-inbox-modal';

/** Opens a read-only scratch document in Cowork Monaco. */
export const OPEN_COWORK_SCRATCH_EVENT = 'lilka:open-cowork-scratch';

export interface OpenCoworkScratchDetail {
  projectId: string;
  title: string;
  content: string;
  language?: string;
}

/** Ctrl/Cmd+T while a work terminal surface is focused. */
export const WORK_NEW_TERMINAL_EVENT = 'lilka:work:new-terminal';

/** Ctrl/Cmd+T while the files editor surface is focused. */
export const WORK_NEW_BLANK_EDITOR_EVENT = 'lilka:work:new-blank-editor';

/** Ctrl/Cmd+T or Ctrl/Cmd+N while the chat surface is focused (new draft). */
export const WORK_NEW_CHAT_EVENT = 'lilka:work:new-chat';

/** Ctrl/Cmd+T while an agency workflow surface is focused. */
export const WORK_NEW_AGENCY_TASK_EVENT = 'lilka:work:new-agency-task';
