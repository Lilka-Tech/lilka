import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GrepFileSearchAdapter } from '@/server/lilka/filesystem/outbound/adapters/grep-file-search.adapter';
import { FileSearchMapper } from '@/server/lilka/filesystem/outbound/mappers/file-search.mapper';
import { lilkaExecutionInstructionBlock } from '@/server/lilka/messages/domain/services/instruction-context';
import { FILESYSTEM_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data';
import { GIT_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-git-tools.data';
import { GIT_WORKSPACE_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-git-workspace-tools.data';
import { SHELL_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-shell-tools.data';
import { CodeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/code.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

describe('Git Workspace tool group and transparent redirection', () => {
  let tempRoot: string;
  let localWorkspace: string;
  let isolatedBranchCheckout: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'lilka-git-ws-redirect-'));
    localWorkspace = join(tempRoot, 'local');
    isolatedBranchCheckout = join(tempRoot, 'isolated');
    await Bun.write(join(localWorkspace, 'sample.ts'), 'export const where = "local";\n');
    await Bun.write(join(isolatedBranchCheckout, 'sample.ts'), 'export const where = "branch";\n');
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('defines all 12 natural git_workspace tools with zero name collisions against existing packs', () => {
    const names = GIT_WORKSPACE_TOOL_SPECS.map((spec) => spec.slug);
    expect(names).toEqual([
      'list_branches',
      'use_branch',
      'branch_status',
      'sync_branch',
      'publish_branch',
      'read_file',
      'write_file',
      'edit_file',
      'delete_file',
      'list_files',
      'search_code',
      'run_command',
    ]);

    const existing = new Set([
      ...FILESYSTEM_TOOL_SPECS.map((spec) => spec.slug),
      ...GIT_TOOL_SPECS.map((spec) => spec.slug),
      ...SHELL_TOOL_SPECS.map((spec) => spec.slug),
    ]);
    for (const name of names) {
      expect(existing.has(name)).toBe(false);
    }
  });

  it('dynamically redirects CodeToolsProvider mid-turn when resolveWorkspaceRoot switches to an isolated branch checkout', async () => {
    const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never;
    const fileValidator = new FileValidationService(logger);
    const fileSearch = new GrepFileSearchAdapter(logger, fileValidator, new FileSearchMapper());
    const codeTools = new CodeToolsProvider(fileValidator, fileSearch, {} as never).build();

    let activeRoot = localWorkspace;
    const scope = {
      resolveWorkspaceRoot: async () => activeRoot,
    };

    const beforeSwitch = (await codeTools.grep_search.execute?.({ query: 'where' }, undefined, scope)) as string;
    expect(beforeSwitch).toContain('"local"');

    // Simulate agent calling use_branch mid-turn: activeRoot flips to the isolated checkout.
    activeRoot = isolatedBranchCheckout;

    const afterSwitch = (await codeTools.grep_search.execute?.({ query: 'where' }, undefined, scope)) as string;
    expect(afterSwitch).toContain('"branch"');
    expect(afterSwitch).not.toContain('"local"');

    await codeTools.file_edit_range.execute?.({ path: 'sample.ts', startLine: 1, endLine: 1, content: 'export const where = "edited";' }, undefined, scope);
    expect(await readFile(join(isolatedBranchCheckout, 'sample.ts'), 'utf8')).toBe('export const where = "edited";\n');
    // Local workspace must remain completely untouched.
    expect(await readFile(join(localWorkspace, 'sample.ts'), 'utf8')).toBe('export const where = "local";\n');

    // Attempting to edit the user's local folder by absolute path must be rejected by workspace boundary.
    await expect(
      codeTools.file_edit_range.execute?.({ path: join(localWorkspace, 'sample.ts'), startLine: 1, endLine: 1, content: 'escape' }, undefined, scope),
    ).rejects.toThrow(/outside the workspace boundary/);

    // Keep writeFile import used if needed
    await writeFile(join(isolatedBranchCheckout, 'extra.ts'), 'export const ok = true;\n', 'utf8');
    const tree = (await codeTools.project_structure.execute?.({ path: '.' }, undefined, scope)) as string;
    expect(tree).toContain('extra.ts');
  });

  it('exposes only the clean active Git branch name in execution instructions without leaking cache paths', () => {
    const block = lilkaExecutionInstructionBlock({
      agentName: 'Dev Agent',
      project: { name: 'Lilka' },
      hasWorkspace: true,
      workspacePath: undefined,
      activeGitBranch: 'feat/clean-branch',
    });
    expect(block.content).toContain('Active Git branch: feat/clean-branch');
    expect(block.content).not.toContain('remote-git-sessions');
  });
});
