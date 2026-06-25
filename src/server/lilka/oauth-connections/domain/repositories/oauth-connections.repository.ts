import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { OAuthConnectionEntity, type OAuthConnectionStatus } from '../entities/oauth-connection.entity';
import { decryptToken, encryptToken } from '../services/token-encryption.service';

export type OAuthConnectionCreateData = {
  providerName: string;
  accessToken: string;
  refreshToken: string;
  idToken?: string;
  accountId?: string;
  tokenExpiresAt?: Date;
  userEmail?: string;
  userName?: string;
};

export abstract class OAuthConnectionsRepository {
  abstract findAll(): Promise<OAuthConnectionEntity[]>;
  abstract findByProvider(providerName: string): Promise<OAuthConnectionEntity | null>;
  abstract findById(id: string): Promise<OAuthConnectionEntity | null>;
  abstract create(data: OAuthConnectionCreateData): Promise<OAuthConnectionEntity>;
  abstract updateTokens(id: string, accessToken: string, refreshToken: string, expiresAt?: Date, idToken?: string): Promise<void>;
  abstract updateStatus(id: string, status: OAuthConnectionStatus): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
