import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { OfficeConversionService } from '@/server/lilka/tools/domain/services/office-conversion.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const logger = { info() {}, warn() {} } as never;
const noopUseCase = { execute: async () => null } as never;

it('runs the office bridge tools against the real office service', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-office-bridge-'));
  try {
    const officeSeeds = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'office');
    const tools = officeSeeds.map((tool) => ({
      slug: tool.slug,
      packSlug: 'office',
      scope: 'user',
      projectId: null,
      scopeRoot: directory,
      relativePath: `.agents/tools/office/${tool.slug}.yaml`,
      absolutePath: join(directory, 'tools', 'office', `${tool.slug}.yaml`),
      overridesGlobal: false,
      overriddenByProject: false,
      yaml: '',
      definition: { kind: 'script', ...tool.definition },
      sourceFiles: { [`${tool.slug}.ts`]: tool.source },
    }));
    await mkdir(join(directory, 'tools', 'office'), { recursive: true });
    for (const tool of tools) {
      await writeFile(join(directory, 'tools', 'office', `${tool.slug}.ts`), tool.sourceFiles[`${tool.slug}.ts`]);
    }
    const registered = new Map<string, ToolDefinition>();
    const registry = {
      get: (name: string) => registered.get(name),
      register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
    } as never;
    const files = { list: async () => ({ tools, packs: [] }), projectWorkspaceRoot: async () => directory } as never;
    const capabilities = new DotAgentsCapabilityService(
      noopUseCase,
      noopUseCase,
      noopUseCase,
      new OfficeConversionService(),
      new FileValidationService(createPinoLoggerMock() as never),
    );

    await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, capabilities).loadUserScriptTools();

    const path = join(directory, 'book.xlsx');
    await registered.get('spreadsheet_write')!.execute!({
      path,
      sheets: [
        {
          name: 'Main',
          rows: [
            ['a', 1],
            ['b', 2],
          ],
        },
      ],
    });
    const read = JSON.parse(String(await registered.get('spreadsheet_read')!.execute!({ path })));
    expect(read.sheets[0].name).toBe('Main');
    expect(read.sheets[0].rows[0]).toEqual(['a', '1']);
    await registered.get('spreadsheet_set_cells')!.execute!({ path, cells: [{ row: 1, col: 1, value: 20 }] });
    const updated = JSON.parse(String(await registered.get('spreadsheet_read')!.execute!({ path })));
    expect(updated.sheets[0].rows[1][1]).toBe('20');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
