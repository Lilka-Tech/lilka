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
