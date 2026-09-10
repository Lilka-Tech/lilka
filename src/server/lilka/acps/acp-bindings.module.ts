import { Module } from '@nestjs/common';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { AcpRegistryBindingsService } from './domain/services/acp-registry-bindings.service';
@Module({ imports: [UserSettingsModule], providers: [AcpRegistryBindingsService], exports: [AcpRegistryBindingsService] })
export class AcpBindingsModule {}
