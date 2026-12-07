import { BadRequestException, Injectable } from '@nestjs/common';
import { EgressPolicyService } from './egress-policy.service';

export interface ByokProviderConfig {
  provider: string;
  baseUrl: string;
  allowedModels: string[];
}
export interface ByokProbeResult {
  ok: boolean;
  status: number;
  errorCode?: 'INVALID_CREDENTIAL' | 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE';
}

@Injectable()
export class ByokModelService {
  constructor(private readonly egress: EgressPolicyService) {}
  async probe(config: ByokProviderConfig, model: string, apiKey: string, fetcher: typeof fetch = fetch): Promise<ByokProbeResult> {
    if (!config.allowedModels.includes(model)) throw new BadRequestException('Model is not allowlisted for this provider');
    if (!apiKey) throw new BadRequestException('Provider credential is required');
    const url = await this.egress.assertAllowed(config.baseUrl, [new URL(config.baseUrl).hostname]);
    const response = await fetcher(url, {
      method: 'HEAD',
      headers: { authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) return { ok: true, status: response.status };
    if (response.status === 401 || response.status === 403) return { ok: false, status: response.status, errorCode: 'INVALID_CREDENTIAL' };
    if (response.status === 429) return { ok: false, status: response.status, errorCode: 'RATE_LIMITED' };
    return { ok: false, status: response.status, errorCode: 'PROVIDER_UNAVAILABLE' };
  }
}
