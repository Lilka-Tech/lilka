import { PinoLogger } from 'nestjs-pino';
import { ToolRepository } from '../../../../../../../src/server/lilka/tools/domain/repositories/tool.repository';
import { ToolGroupRepository } from '../../../../../../../src/server/lilka/tools/domain/repositories/tool-group.repository';
import { QueryToolByIdUseCase } from '../../../../../../../src/server/lilka/tools/domain/use-cases/query-tool-by-id.use-case';

describe('QueryToolByIdUseCase', () => {
  let useCase: QueryToolByIdUseCase;
  let toolsRepository: jest.Mocked<ToolRepository>;
  let _toolGroupRepository: jest.Mocked<ToolGroupRepository>;
  let logger: jest.Mocked<PinoLogger>;

  beforeEach(() => {
    toolsRepository = {
      createTool: jest.fn(),
      deleteTool: jest.fn(),
      findToolById: jest.fn(),
      findTools: jest.fn(),
      updateTool: jest.fn(),
    } as unknown as jest.Mocked<ToolRepository>;

    _toolGroupRepository = {
      createToolGroup: jest.fn(),
      findToolGroupBySlug: jest.fn(),
      findToolGroups: jest.fn(),
    } as unknown as jest.Mocked<ToolGroupRepository>;

    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
    } as unknown as jest.Mocked<PinoLogger>;

    useCase = new QueryToolByIdUseCase(toolsRepository, logger) as any;
  });

  it('should be defined', () => {
    expect(useCase).toBeDefined();
  });
});
