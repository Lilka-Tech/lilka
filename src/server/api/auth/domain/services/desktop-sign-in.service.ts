import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, Logger, type OnModuleDestroy, type OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import type { z } from 'zod';
import { CompleteDesktopSignInSchema, ExchangeDesktopSignInSchema, StartDesktopSignInSchema } from '../dtos/desktop-sign-in.input';
import { DesktopSignInEntity } from '../entities/desktop-sign-in.entity';
import { SignInWithGoogleUseCase } from '../use-cases/sign-in-with-google.use-case';
import { GoogleIdTokenVerifierService } from './google-id-token-verifier.service';

export const DESKTOP_SIGN_IN_TTL_MS = 300_000;
@Injectable()
export class DesktopSignInService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DesktopSignInService.name);
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private cleaning?: Promise<void>;
  private cleanupAt = 0;
  constructor(
    @InjectRepository(DesktopSignInEntity) private readonly rows: Repository<DesktopSignInEntity>,
    private readonly google: GoogleIdTokenVerifierService,
    private readonly signIn: SignInWithGoogleUseCase,
  ) {}
  onModuleInit() {
    const tick = () => void this.cleanup().catch(() => this.logger.warn('Expired desktop sign-in cleanup failed'));
    tick();
    this.cleanupTimer = setInterval(tick, 60_000);
    this.cleanupTimer.unref?.();
  }
  async onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    await this.cleaning;
  }
  private cleanup(now = new Date()) {
    this.cleaning ??= (async () => {
      const expired = await this.rows.find({ where: { expiresAt: LessThanOrEqual(now) }, select: { id: true }, take: 100 });
      if (expired.length) await this.rows.delete({ id: In(expired.map((value) => value.id)) });
    })().finally(() => {
      this.cleaning = undefined;
    });
    return this.cleaning;
  }
  async start(input: z.infer<typeof StartDesktopSignInSchema>) {
    const { codeChallenge } = StartDesktopSignInSchema.parse(input);
    const now = new Date();
    if (now.getTime() >= this.cleanupAt) {
      this.cleanupAt = now.getTime() + 60_000;
      await this.cleanup(now);
    }
    const row = this.rows.create({
      id: randomBytes(32).toString('base64url'),
      codeChallenge,
      state: 'pending',
      identity: null,
      consumedAt: null,
      expiresAt: new Date(now.getTime() + DESKTOP_SIGN_IN_TTL_MS),
    });
    await this.rows.save(row);
    return { requestId: row.id, expiresAt: row.expiresAt.toISOString() };
  }
  async available(requestId: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(requestId)) throw new BadRequestException('Invalid desktop sign-in request');
    const row = await this.rows.findOneBy({ id: requestId, expiresAt: MoreThan(new Date()) });
    if (!row || row.state !== 'pending') throw new UnauthorizedException('Desktop sign-in expired or already confirmed');
    return row;
  }
  async complete(input: z.infer<typeof CompleteDesktopSignInSchema>) {
    const { requestId, credential } = CompleteDesktopSignInSchema.parse(input);
    await this.available(requestId);
    const identity = await this.google.verify(credential);
    const result = await this.rows.update({ id: requestId, state: 'pending', expiresAt: MoreThan(new Date()) }, { state: 'completed', identity });
    if (result.affected !== 1) throw new ConflictException('Desktop sign-in expired or already confirmed');
    return { success: true };
  }
  async exchange(input: z.infer<typeof ExchangeDesktopSignInSchema>) {
    const { requestId, codeVerifier } = ExchangeDesktopSignInSchema.parse(input);
    const row = await this.rows.findOneBy({ id: requestId, expiresAt: MoreThan(new Date()) });
    const challenge = createHash('sha256').update(codeVerifier).digest('base64url');
    if (
      !row ||
      row.codeChallenge.length !== challenge.length ||
      !timingSafeEqual(Buffer.from(row.codeChallenge), Buffer.from(challenge)) ||
      row.state === 'consumed'
    )
      throw new UnauthorizedException('Desktop sign-in expired or verifier mismatch');
    if (row.state === 'pending') return { ready: false as const };
    if (!row.identity) throw new UnauthorizedException('Desktop sign-in has no verified identity');
    const result = await this.rows.update(
      { id: row.id, state: 'completed', codeChallenge: challenge, expiresAt: MoreThan(new Date()) },
      { state: 'consumed', identity: null, consumedAt: new Date() },
    );
    if (result.affected !== 1) throw new UnauthorizedException('Desktop sign-in already consumed');
    return { ready: true as const, session: await this.signIn.executeVerifiedIdentity(row.identity) };
  }
}
