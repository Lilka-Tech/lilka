import type { TestProviderResult } from '../dtos/test-provider-result';

export interface ProviderConnectionTestConfig {
  name: string;
  baseUrl: string;
  authFields?: { target: string; name: string; value: string; prefix?: string }[];
}

export abstract class ProviderConnectionTester {
  /** Authentication proof for credential promotion; health/catalog reachability is insufficient. */
  async testCandidateAuthentication(_config: ProviderConnectionTestConfig, _apiKey: string): Promise<boolean> {
    return false;
  }
  abstract testProviderConnection(providerConfig: ProviderConnectionTestConfig, apiKey?: string): Promise<TestProviderResult>;
}
