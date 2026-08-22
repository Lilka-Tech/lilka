export interface CreateRecordingInput {
  projectId: string;
  name: string;
  durationMs: number;
  data: string;
  sources?: { type: 'display' | 'audio'; label: string }[];
}
