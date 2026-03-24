export interface McpFormState {
  name: string;
  transport: 'sse' | 'stdio';
  command: string;
  args: string;
  url: string;
  envData: string;
  jsonRaw: string;
}

export interface McpListItem {
  id: string;
  name: string;
  transport?: string | null;
  command?: string | string[] | null;
  args?: string | string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
}
