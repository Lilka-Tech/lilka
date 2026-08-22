import type { AcpProviderEntity } from '../entities/acp-provider.entity';

export interface TestAcpProviderResult {
  ok: boolean;
  error?: string | null;
  agentCapabilities?: Record<string, unknown> | null;
  configOptions: AcpConfigOption[];
  modes: AcpSessionModeState | null;
  provider: AcpProviderEntity;
}

export interface AcpConfigOption {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  type: 'select' | 'boolean';
  currentValue?: string | boolean | null;
  options?: AcpConfigOptionValue[];
}

export interface AcpConfigOptionValue {
  value: string;
  name: string;
  description?: string | null;
}

export interface AcpSessionModeState {
  currentModeId: string | null;
  availableModes: AcpSessionMode[];
}

export interface AcpSessionMode {
  id: string;
  name: string;
  description?: string | null;
}
