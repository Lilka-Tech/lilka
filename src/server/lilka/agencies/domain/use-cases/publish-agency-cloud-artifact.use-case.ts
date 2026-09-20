import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryVersionsByAgencyUseCase } from '@/server/lilka/agency-versions/domain/use-cases/query-versions-by-agency.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { HarnessCloudBundleService } from '@/server/lilka/harness/application/services/harness-cloud-bundle.service';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { CloudAgencyArtifactSourceBuilder } from '../services/cloud-agency-artifact-source.builder';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

type PlatformAuth = { accessToken: string; tenantId: string };

function resolvePlatformApiOrigin(): string {
  const configured = process.env.LILKA_PLATFORM_API_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return 'http://127.0.0.1:3001';
}

@Injectable()
export class PublishAgencyCloudArtifactUseCase {
  constructor(
    @InjectPinoLogger(PublishAgencyCloudArtifactUseCase.name)
    private readonly logger: PinoLogger,
    private readonly queryAgencyById: QueryAgencyByIdUseCase,
    private readonly queryStepsByAgency: QueryStepsByAgencyUseCase,
    private readonly queryAgentById: QueryAgentByIdUseCase,
    private readonly queryVersionsByAgency: QueryVersionsByAgencyUseCase,
    private readonly bundles: HarnessCloudBundleService,
    private readonly builder: CloudAgencyArtifactSourceBuilder,
  ) {}

  async execute(input: {
    agencyId: UUID;
    auth: PlatformAuth;
    sourceVersion?: string;
    secrets?: string[];
    allowHosts?: string[];
  }): Promise<{ digest: string; status: string }> {
    const agency = await this.queryAgencyById.execute(input.agencyId);
    if (!agency.cloudEnabled) throw new BadRequestException('Agency is not enabled for Lilka Cloud');
    if (!agency.projectId) throw new BadRequestException('Agency must belong to a project before publishing to Lilka Cloud');

    const steps = await this.queryStepsByAgency.execute(input.agencyId);
    const agentIds = [...new Set(steps.flatMap((step) => (step.agentId ? [step.agentId as UUID] : [])))];
    const agents = await Promise.all(agentIds.map((id) => this.queryAgentById.execute(id)));
    const versions = await this.queryVersionsByAgency.execute(input.agencyId);
    const currentVersion = versions.find((version) => version.isCurrent) ?? versions[0];
    const sourceVersion = input.sourceVersion?.trim() || (currentVersion ? `v${currentVersion.version}` : 'draft');

    const payload = await this.builder.build({
      agency,
      steps,
      agents,
      sourceVersion,
      secrets: input.secrets,
      allowHosts: input.allowHosts,
    });
    const bundleBytes = await this.bundles.packProjectHarness(agency.projectId);
    const origin = resolvePlatformApiOrigin();
    const response = await fetch(`${origin}/v1/cloud/artifacts`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${input.auth.accessToken}`,
        'x-lilka-tenant-id': input.auth.tenantId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        manifest: payload.manifest,
        source: payload.source,
        sourceVersion: payload.sourceVersion,
        bundle: { encoding: 'base64', bytes: Buffer.from(bundleBytes).toString('base64') },
      }),
    });

    const body = (await response.json()) as { digest?: string; status?: string; message?: string; error?: { message?: string } };
    if (!response.ok) {
      const message = body.error?.message ?? body.message ?? `Cloud artifact publish failed (${response.status})`;
      this.logger.warn(`publish failed agencyId="${input.agencyId}" status=${response.status} message="${message}"`);
      throw new BadRequestException(message);
    }
    if (!body.digest) throw new BadRequestException('Cloud artifact publish returned an invalid response');
    return { digest: body.digest, status: body.status ?? 'pending' };
  }
}
