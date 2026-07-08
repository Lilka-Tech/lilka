import { PinoLogger } from 'nestjs-pino';
import { ToolRepository } from '../../../../../../../src/server/lilka/tools/domain/repositories/tool.repository';
import { ToolGroupRepository } from '../../../../../../../src/server/lilka/tools/domain/repositories/tool-group.repository';
import { CreateToolGroupUseCase } from '../../../../../../../src/server/lilka/tools/domain/use-cases/create-tool-group.use-case';

describe('CreateToolGroupUseCase', () => {
  let useCase: CreateToolGroupUseCase;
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

    useCase = new CreateToolGroupUseCase(toolGroupRepository, logger) as any;
  });

  it('should be defined', () => {
    expect(useCase).toBeDefined();
  });
});
