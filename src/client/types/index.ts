export interface Agency {
  id: string;
  name: string;
  description: string;
  outputPath: string;
  parentAgency?: { id: string; name: string } | null;
  childAgencies?: { id: string; name: string }[];
  triggerFolder?: string | null;
  enableDirectChat?: boolean;
  steps?: { id: string; name: string }[];
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'agency';
  content: string;
  timestamp?: Date;
}
