export enum AgentCapabilityMode {
  /** Legacy persisted value; runtime and writes normalize to {@link DISCOVERY}. */
  DIRECT = 'direct',
  DISCOVERY = 'progressive',
}
