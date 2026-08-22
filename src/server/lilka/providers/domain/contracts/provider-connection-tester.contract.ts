import type { TestProviderResult } from '../dtos/test-provider-result';

export interface ProviderConnectionTestConfig {
  name: string;
  baseUrl: string;
  authFields?: { target: string; name: string; value: string; prefix?: string }[];
}

export abstract class ProviderConnectionTester {
  abstract testProviderConnection(providerConfig: ProviderConnectionTestConfig, apiKey?: string): Promise<TestProviderResult>;
}
