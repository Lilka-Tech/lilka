import { Injectable } from '@nestjs/common';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';

@Injectable()
export class DisconnectOAuthUseCase {
  constructor(private readonly repo: OAuthConnectionsRepository) {}

  async execute(connectionId: string): Promise<void> {
    // The official Copilot runtime owns its isolated OS credential. Removing
    // this row unlinks Lilka without revoking another Copilot installation.
    await this.repo.delete(connectionId);
  }
}
