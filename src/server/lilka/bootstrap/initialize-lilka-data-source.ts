import { DataSource, type DataSourceOptions } from 'typeorm';
import { admissionJournalFor } from '@/server/lilka/messages/domain/services/admission-journal';
import { migrateDiagnosticStorageBudget } from '@/server/lilka/messages/journal/application/services/diagnostic-storage-budget';
import { installSkillStartupObservability, withSkillStartupPhase } from '@/server/shared/helpers/skill-startup-observability';

export async function initializeLilkaDataSource(options?: DataSourceOptions): Promise<DataSource> {
  if (!options) throw new Error('Lilka database options are required');
  const dataSource = new DataSource(options);
  installSkillStartupObservability(dataSource);
  await withSkillStartupPhase(dataSource, 'database-initialize', () => dataSource.initialize());
  try {
    await withSkillStartupPhase(dataSource, 'database-startup', async () => {
      await migrateDiagnosticStorageBudget(dataSource);
      await admissionJournalFor(dataSource)?.initialize();
    });
    return dataSource;
  } catch (error) {
    await dataSource.destroy();
    throw error;
  }
}
