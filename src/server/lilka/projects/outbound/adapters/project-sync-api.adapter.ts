import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import { ProjectSyncContract, type RemoteProject, type SyncResult } from '../../domain/contracts/project-sync.contract';

@Injectable()
export class ProjectSyncApiAdapter extends ProjectSyncContract {
  constructor(
    @InjectPinoLogger(ProjectSyncApiAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly env: EnvAdapter,
  ) {
    super();
  }

  async listRemoteProjects(): Promise<RemoteProject[]> {
    try {
      const url = `${this.env.marketplaceUrl}/trpc/projectRouter.listMyProjects`;
      const [response, error] = await this.httpPort.get<{ result: { data: RemoteProject[] } }>({ url });
      if (error || !response?.body?.result?.data) return [];
      return response.body.result.data;
    } catch (err) {
      this.logger.warn(`List remote projects failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async createRemoteProject(data: {
    name: string;
    emoji?: string | null;
    description?: string | null;
    visibility: string;
    snapshot: Record<string, unknown>;
  }): Promise<RemoteProject> {
    const url = `${this.env.marketplaceUrl}/trpc/projectRouter.createProject`;
    const [response, error] = await this.httpPort.post<{ result: { data: RemoteProject } }>({ url, body: data });
    if (error || !response?.body?.result?.data) throw new Error('Failed to create remote project');
    return response.body.result.data;
  }

  async syncRemoteProject(id: string, version: number, snapshot: Record<string, unknown>): Promise<SyncResult> {
    const url = `${this.env.marketplaceUrl}/trpc/projectRouter.syncProject`;
    const [response, error] = await this.httpPort.post<{ result: { data: SyncResult } }>({ url, body: { id, version, snapshot } });
    if (error || !response?.body?.result?.data) throw new Error('Failed to sync remote project');
    return response.body.result.data;
  }
}
