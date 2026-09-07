import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const LOCAL_PROVIDER_NAMES = [ProviderName.LMSTUDIO, ProviderName.OLLAMA, ProviderName.LLAMACPP, ProviderName.VLLM, ProviderName.APPLE_INTELLIGENCE];
const METERED_PROVIDER_NAMES = Object.values(ProviderName).filter((name) => !LOCAL_PROVIDER_NAMES.includes(name));

@Injectable()
export class ProviderBillingMigrationSeed implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const providerColumns = new Set(((await manager.query('PRAGMA table_info("provider_entity")')) as Array<{ name: string }>).map(({ name }) => name));
      if (providerColumns.size === 0) return;
      if (!providerColumns.has('billingMode')) {
        await manager.query(`ALTER TABLE "provider_entity" ADD COLUMN "billingMode" varchar NOT NULL DEFAULT '${ProviderBillingMode.UNKNOWN}'`);
      }

      const modelColumns = new Set(((await manager.query('PRAGMA table_info("model_entity")')) as Array<{ name: string }>).map(({ name }) => name));
      if (modelColumns.size > 0 && !modelColumns.has('pricePerMTokensCachedIn')) {
        await manager.query('ALTER TABLE "model_entity" ADD COLUMN "pricePerMTokensCachedIn" real');
      }
      const taskColumns = new Set(((await manager.query('PRAGMA table_info("task_entity")')) as Array<{ name: string }>).map(({ name }) => name));
      if (taskColumns.size > 0 && !taskColumns.has('costStatus')) {
        await manager.query('ALTER TABLE "task_entity" ADD COLUMN "costStatus" varchar');
      }

      await manager.query(`UPDATE "provider_entity" SET "billingMode" = ? WHERE "name" IN (${LOCAL_PROVIDER_NAMES.map(() => '?').join(', ')})`, [
        ProviderBillingMode.LOCAL,
        ...LOCAL_PROVIDER_NAMES,
      ]);
      await manager.query(
        `UPDATE "provider_entity" SET "billingMode" = ? WHERE "billingMode" = ? AND "name" IN (${METERED_PROVIDER_NAMES.map(() => '?').join(', ')})`,
        [ProviderBillingMode.METERED, ProviderBillingMode.UNKNOWN, ...METERED_PROVIDER_NAMES],
      );
      await manager.query(
        `UPDATE "model_entity" SET "pricePerMTokensIn" = NULL, "pricePerMTokensOut" = NULL, "pricePerMTokensCachedIn" = NULL
         WHERE "providerId" IN (SELECT "id" FROM "provider_entity" WHERE "billingMode" = ?)`,
        [ProviderBillingMode.LOCAL],
      );
    });
  }
}
