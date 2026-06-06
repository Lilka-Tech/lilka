import { Injectable } from '@nestjs/common';
import { OAuthConnectionsRepository } from '../repositories/oauth-connections.repository';

@Injectable()
export class DisconnectOAuthUseCase {
  constructor(private readonly repo: OAuthConnectionsRepository) {}

  async execute(connectionId: string): Promise<void> {
    await this.repo.delete(connectionId);
  }
}
