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

export interface Trigger {
  id: string;
  agencyId: string;
  folderPath: string;
  eventType: 'add' | 'change' | 'delete';
  enabled: boolean;
}

export interface Step {
  id: string;
  name: string;
  description: string;
  type: 'chat' | 'execution';
  input: string;
  output?: string;
  agencyId: string;
  agentId?: string;
}
