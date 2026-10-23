import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { decryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';
import { HttpAuthBindingResolverContract } from '@/server/lilka/tools/domain/contracts/http-auth-binding-resolver.contract';
import { CustomToolSecretEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import type { ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';

const SYSTEM_HTTP_TOOL_REF = 'http_request';

@Injectable()
export class HttpAuthBindingResolverAdapter extends HttpAuthBindingResolverContract {
  constructor(@InjectRepository(CustomToolSecretEntity) private readonly secrets: Repository<CustomToolSecretEntity>) {
    super();
  }

  async resolve(ref: string, scope?: ToolExecutionScope): Promise<string> {
    const projectId = scope?.projectId;
    if (!projectId) throw new Error(`HTTP auth reference is not configured: ${ref}`);
    const row =
      (await this.secrets.findOne({ where: { projectId, toolRef: SYSTEM_HTTP_TOOL_REF, name: ref } })) ??
      (await this.secrets.findOne({ where: { projectId, name: ref } }));
    if (!row?.encryptedValue) throw new Error(`HTTP auth reference is not configured: ${ref}`);
    return decryptToken(row.encryptedValue);
  }
}
