import { PinoLogger } from 'nestjs-pino';
import { ToolRepository } from '../../../../../../../src/server/lilka/tools/domain/repositories/tool.repository';
import { ToolGroupRepository } from '../../../../../../../src/server/lilka/tools/domain/repositories/tool-group.repository';
import { FindToolGroupBySlugUseCase } from '../../../../../../../src/server/lilka/tools/domain/use-cases/find-tool-group-by-slug.use-case';

describe('FindToolGroupBySlugUseCase', () => {
  let useCase: FindToolGroupBySlugUseCase;
  let _toolsRepository: jest.Mocked<ToolRepository>;
  let toolGroupRepository: jest.Mocked<ToolGroupRepository>;
  let logger: jest.Mocked<PinoLogger>;

  beforeEach(() => {
    _toolsRepository = {
      createTool: jest.fn(),
      deleteTool: jest.fn(),
      findToolById: jest.fn(),
      findTools: jest.fn(),
      updateTool: jest.fn(),
    } as unknown as jest.Mocked<ToolRepository>;

    toolGroupRepository = {
      createToolGroup: jest.fn(),
      findToolGroupBySlug: jest.fn(),
      findToolGroups: jest.fn(),
    } as unknown as jest.Mocked<ToolGroupRepository>;

    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
    } as unknown as jest.Mocked<PinoLogger>;

    useCase = new FindToolGroupBySlugUseCase(toolGroupRepository, logger) as any;
  });

  it('should be defined', () => {
    expect(useCase).toBeDefined();
  });
});
