import { describe, expect, it, mock } from 'bun:test';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AgencyVersionRepository', () => {
  it('uses the transaction repositories when marking a version as current', async () => {
    const agencyId = '7bd3dc4a-17c6-4b34-b06b-f6fb8a50ea4f' as any;
    const versionId = '5d597fd5-7235-45cc-af32-8e559887d7fa' as any;
    const version = {
      id: versionId,
      agencyId,
      version: 2,
      snapshotJson: { name: 'Restored agency', description: 'Restored description' },
      isCurrent: true,
    };

    const classRepositoryFindOne = mock(async () => {
      throw new Error('non-transactional repository was used');
    });
    const agencyVersionRepository = {
      update: mock(async () => ({ affected: 1 })),
      findOne: mock(async () => version),
    };
    const agencyRepository = {
      update: mock(async () => ({ affected: 1 })),
    };
    const manager = {
      getRepository: mock((entity: unknown) => {
        if (entity === AgencyVersionEntity) {
          return agencyVersionRepository;
        }

        if (entity === AgencyEntity) {
          return agencyRepository;
        }

        throw new Error('unexpected repository lookup');
      }),
    };
    const classRepository = {
      findOne: classRepositoryFindOne,
      manager: {
        connection: {},
        transaction: mock(async (callback: (transactionManager: typeof manager) => unknown) => callback(manager)),
      },
    };

    const repository = new AgencyVersionRepository(classRepository as any, createPinoLoggerMock() as any);

    const result = await repository.markVersionAsCurrent(agencyId, versionId);

    expect(result).toBe(version);
    expect(classRepositoryFindOne).not.toHaveBeenCalled();
    expect(manager.getRepository).toHaveBeenCalledWith(AgencyVersionEntity);
    expect(manager.getRepository).toHaveBeenCalledWith(AgencyEntity);
    expect(agencyVersionRepository.update).toHaveBeenNthCalledWith(1, { agencyId }, { isCurrent: false });
    expect(agencyVersionRepository.update).toHaveBeenNthCalledWith(2, { id: versionId, agencyId }, { isCurrent: true });
    expect(agencyVersionRepository.findOne).toHaveBeenCalledWith({ where: { id: versionId, agencyId } });
    expect(agencyRepository.update).toHaveBeenCalledWith(agencyId, version.snapshotJson);
  });
});
