import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { OfficeConversionService } from '@/server/lilka/tools/domain/services/office-conversion.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS, renderDefinedToolSource } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const logger = { info() {}, warn() {} } as never;
const noopUseCase = { execute: async () => null } as never;

it('runs the office bridge tools against the real office service', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-office-bridge-'));
  const previousHome = process.env.LILKA_AGENTS_HOME;
  process.env.LILKA_AGENTS_HOME = directory;
  try {
    const sdkSync = new DotAgentsSdkSyncService();
    await sdkSync.syncUserSdk(directory);
    const files = new DotAgentsToolFilesService({ getRepository: () => ({ findOneBy: async () => null }) } as never, { values: () => [] } as never, sdkSync);
    const officeSeeds = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'office');
    for (const tool of officeSeeds) {
      await files.saveToolSource({
        scope: 'user',
        projectId: null,
        packSlug: 'office',
        slug: tool.slug,
        source: renderDefinedToolSource(tool),
      });
    }

    const registered = new Map<string, ToolDefinition>();
    const registry = {
      get: (name: string) => registered.get(name),
      register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
    } as never;
    const capabilities = new DotAgentsCapabilityService(
      noopUseCase,
      noopUseCase,
      noopUseCase,
      new OfficeConversionService(),
      new FileValidationService(createPinoLoggerMock() as never),
    );

    await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, capabilities, undefined, sdkSync).loadUserScriptTools();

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
    if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousHome;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
