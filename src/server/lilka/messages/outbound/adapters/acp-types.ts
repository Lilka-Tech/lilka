export type AcpClientCapabilities = {
  fs?: { readTextFile?: boolean; writeTextFile?: boolean };
  terminal?: boolean;
  elicitation?: { form?: Record<string, never> };
  _meta?: { parameterizedModelPicker?: boolean };
};

export type AcpConfigOptionValue = { value: string; name: string; description?: string | null };

export type AcpConfigOption = {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  type: 'select' | 'boolean';
  currentValue?: string | boolean | null;
  options?: AcpConfigOptionValue[];
};

export type AcpSessionMode = { id: string; name: string; description?: string | null };

export type AcpSessionModeState = { currentModeId: string | null; availableModes: AcpSessionMode[] };

export type AcpAvailableCommand = {
  name: string;
  description: string;
  inputHint?: string | null;
};

export type AcpDiscoveryResult = {
  ok: boolean;
  error?: string | null;
  agentCapabilities?: Record<string, unknown> | null;
  configOptions: AcpConfigOption[];
  modes: AcpSessionModeState | null;
  availableCommands: AcpAvailableCommand[];
};
