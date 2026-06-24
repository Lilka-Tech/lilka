const fs = require('fs');
const path = require('path');

const basePath = path.join(process.cwd(), 'test/unit/server/lilka/tools/domain/use-cases');
fs.mkdirSync(basePath, { recursive: true });

const useCases = [
  'create-tool-group',
  'create-tool',
  'delete-tool',
  'find-tool-group-by-slug',
  'query-tool-by-id',
  'query-tool-groups',
  'query-tools',
  'update-tool',
];

useCases.forEach((uc) => {
  const className = uc.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('') + 'UseCase';
  const content = `import { PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { ${className} } from '../../../../../../src/server/lilka/tools/domain/use-cases/${uc}.use-case';
import { ToolRepository } from '../../../../../../src/server/lilka/tools/domain/repositories/tool.repository';
import { ToolEntity } from '../../../../../../src/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '../../../../../../src/server/lilka/tools/domain/entities/tool-group.entity';
import { ToolGroupRepository } from '../../../../../../src/server/lilka/tools/domain/repositories/tool-group.repository';

describe('${className}', () => {
  let useCase: ${className};
  let toolsRepository: jest.Mocked<ToolRepository>;
  let toolGroupRepository: jest.Mocked<ToolGroupRepository>;
  let logger: jest.Mocked<PinoLogger>;

  beforeEach(() => {
    toolsRepository = {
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

    useCase = new ${className}(
      ${uc.includes('group') ? 'toolGroupRepository' : 'toolsRepository'},
      logger
    ) as any;
  });

  it('should be defined', () => {
    expect(useCase).toBeDefined();
  });
});
`;
  fs.writeFileSync(path.join(basePath, \`\${uc}.use-case.test.ts\`), content);
});

console.log('Use cases tests created.');

