export interface AgentHarnessEngineCapabilities {
  readonly engineKind: 'traditional' | 'fast-local' | 'acp' | 'other';
  readonly supportsTools: boolean;
  readonly supportsStructuredToolResults: boolean;
}
