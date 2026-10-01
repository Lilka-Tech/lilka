import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import type { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ActionSurfaceConfig } from '@/server/shared/types/action-surface';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { AttachedSkillMetadata } from '@/server/shared/types/message-generation.type';

// Shared harness for the suites that run the default System 1 engine against the LOCAL Laya
// checkpoint (`bun run start:dev` starts it; see test/scripts/start-laya-if-available.mjs).
export const LAYA_URL = process.env.LAYA_URL ?? 'http://127.0.0.1:1235';
export const layaAvailable = await fetch(`${LAYA_URL}/health`, { signal: AbortSignal.timeout(1_500) })
  .then((response) => response.ok)
  .catch(() => false);

export type Invocation = { toolName: string; args: Record<string, unknown> };
type ToolDef = { description: string; inputSchema: Record<string, unknown>; execute: (args: Record<string, unknown>) => unknown };
export type RunOptions = {
  tools?: string[];
  defaultResponses?: AgentDefaultResponse[];
  graph?: DecisionGraphV1;
  actionSurface?: Partial<ActionSurfaceConfig>;
  skills?: AttachedSkillMetadata[];
  extraTools?: Record<string, ToolDef>;
  generationRuntime?: AiContract;
  generationModel?: ModelEntity;
};

const SKIPPED_DIRS = new Set(['.git', 'node_modules']);

/** Creates a throwaway workspace from `files` (relative path → content) and returns a runner bound to it. */
export function createLayaHarness(files: Record<string, string>) {
  const workspace = mkdtempSync(join(tmpdir(), 'lilka-laya-engine-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), content);
  }
  const inside = (path: unknown) => resolve(workspace, String(path ?? '.'));
  const walk = (base: string): string[] =>
    readdirSync(base)
      .sort()
      .flatMap((name) => {
        const full = join(base, name);
        if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : [full, ...walk(full)];
        return [full];
      });
  const filesUnder = (base: string) => walk(base).filter((path) => statSync(path).isFile());
  const listing = (path: unknown) =>
    readdirSync(inside(path))
      .sort()
      .map((name) => {
        const stats = statSync(join(inside(path), name));
        const directory = stats.isDirectory();
        return `${directory ? 'd' : '-'}${directory ? 'rwxr-xr-x' : 'rw-r--r--'} 1 user group ${String(stats.size).padStart(10)} 2026-09-29 ${name}`;
      })
      .join('\n');
  const shell = (output: string, exitCode = 0) => ({ output, exitCode, signal: null, timedOut: false });
  const lines = (path: unknown) => readFileSync(inside(path), 'utf8').split('\n');
  const packageJson = () => JSON.parse(readFileSync(inside('package.json'), 'utf8')) as { name: string; dependencies: Record<string, string> };
  const grep = (needle: string, base: string, ignoreCase = false) =>
    filesUnder(base).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          (ignoreCase ? line.toLowerCase().includes(needle.toLowerCase()) : line.includes(needle))
            ? [`${relative(workspace, file)}:${index + 1}: ${line}`]
            : [],
        ),
    );
  const glob = (pattern: string) =>
    new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')}$`,
    );

  // Descriptions and schemas mirror the real Lilka tools (src/server/lilka/tools/outbound/tools/system).
  const catalog: Record<string, ToolDef> = {
    package_version: {
      description: 'Read the installed NestJS version from package.json',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: () => `@nestjs/core ${packageJson().dependencies['@nestjs/core']}`,
    },
    package_name: {
      description: 'Read the workspace package name from package.json',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: () => packageJson().name,
    },
    dir_list: {
      description:
        'List immediate directory contents using an ls-like formatted response. Use this to inspect project structure, locate candidate files, or verify generated output. Does not recurse into subdirectories.',
      inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Directory path to inspect.' } }, required: ['path'] },
      execute: ({ path }) => listing(path),
    },
    file_read: {
      description:
        'Read the full UTF-8 text content of a single file. Use this before editing, reviewing, explaining, or validating code and configuration. Prefer file_read_range for large files when only a small section is needed. Returns the raw file content.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the file that should be read.' } },
        required: ['path'],
      },
      execute: ({ path }) => readFileSync(inside(path), 'utf8'),
    },
    file_read_range: {
      description:
        'Read an inclusive 1-based line range from a text file. Use this for focused inspection of large files, stack traces, generated code, or known line references. Returns only the requested lines as raw text.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
          start: { type: 'number', description: 'First line to read, using 1-based indexing.' },
          end: { type: 'number', description: 'Last line to read, inclusive. Must be greater than or equal to start.' },
        },
        required: ['path', 'start', 'end'],
      },
      execute: ({ path, start, end }) =>
        lines(path)
          .slice(Number(start) - 1, Number(end))
          .join('\n'),
    },
    file_line_count: {
      description:
        'Count the number of lines in a text file. Use this to size a file before choosing between full reads and targeted range reads. Returns a short "Line count: N" response.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the target file.' } },
        required: ['path'],
      },
      execute: ({ path }) => `Line count: ${lines(path).length}`,
    },
    file_stat: {
      description:
        'Inspect file or directory metadata without reading content. Returns size, created/modified/access times, and whether the path is a file or directory. Use this to verify existence, freshness, and type before destructive operations.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to inspect.' } },
        required: ['path'],
      },
      execute: ({ path }) => {
        const stats = statSync(inside(path));
        return [`File: ${path}`, `Size: ${stats.size} bytes`, `Is Directory: ${stats.isDirectory()}`, `Is File: ${stats.isFile()}`].join('\n');
      },
    },
    file_find: {
      description:
        'Recursively find files whose names contain a given substring. Use for locating candidate files by filename when the exact path is unknown. This is substring matching, not regex or glob matching.',
      inputSchema: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Filename substring to match. Must not be empty.' },
          path: { type: 'string', description: 'Directory path to search recursively.' },
        },
        required: ['pattern', 'path'],
      },
      execute: ({ pattern, path }) => {
        const found = filesUnder(inside(path)).filter((file) => file.split('/').at(-1)?.includes(String(pattern)));
        return found.length ? found.join('\n') : `No files matching "${pattern}"`;
      },
    },
    file_search: {
      description:
        'Fallback tool to search text files for an exact query. For advanced searches or regex, always prefer grep_search. Use run_shell (rg/grep) as an escape hatch.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Exact text to search for. Must not be empty.' },
          path: { type: 'string', description: 'Directory path to search recursively.' },
        },
        required: ['query', 'path'],
      },
      execute: ({ query, path }) => {
        const found = filesUnder(inside(path)).filter((file) => readFileSync(file, 'utf8').includes(String(query)));
        return found.length ? found.join('\n') : `No matches for "${query}"`;
      },
    },
    grep_search: {
      description: 'Primary tool for code search (supports regex). Use this before falling back to file_search or run_shell.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query.' },
          dirPath: { type: 'string', description: 'Absolute or workspace-relative path to the directory to search in. Default is workspace root.' },
        },
        required: ['query'],
      },
      execute: ({ query, dirPath }) => {
        const found = grep(String(query), inside(dirPath ?? '.'));
        return found.length ? found.join('\n') : 'No results found.';
      },
    },
    shell_print_work_directory: {
      description:
        'Print the current working directory / current folder (pwd). Use this to confirm or report the current working directory the request is about.',
      inputSchema: {
        type: 'object',
        properties: { cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' } },
        required: [],
      },
      execute: () => shell(`${workspace}\n`),
    },
    shell_ls: {
      description: 'List directory contents (ls). Optionally show a long listing and hidden entries.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path to list. Defaults to the working directory.' },
          all: { type: 'boolean', description: 'Include hidden entries (-a).' },
          long: { type: 'boolean', description: 'Use the long listing format (-l).' },
        },
        required: [],
      },
      execute: ({ path }) => shell(`${readdirSync(inside(path)).sort().join('\n')}\n`),
    },
    shell_cat: {
      description: 'Print the contents of one or more files (cat). Prefer for small text files.',
      inputSchema: {
        type: 'object',
        properties: {
          paths: { type: 'array', items: { type: 'string' }, description: 'One or more file paths to print.' },
          numberLines: { type: 'boolean', description: 'Number the output lines (-n).' },
        },
        required: ['paths'],
      },
      execute: ({ paths }) => shell((paths as string[]).map((path) => readFileSync(inside(path), 'utf8')).join('')),
    },
    shell_head: {
      description: 'Print the first lines of a file (head). Defaults to 10 lines.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File to read.' },
          lines: { type: 'number', description: 'Number of leading lines to print (-n). Defaults to 10.' },
        },
        required: ['path'],
      },
      execute: ({ path, lines: count }) =>
        shell(
          `${lines(path)
            .slice(0, Number(count ?? 10))
            .join('\n')}\n`,
        ),
    },
    shell_grep: {
      description: 'Search for a pattern in files (grep -rn). Returns matching lines with file names and line numbers.',
      inputSchema: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Pattern to search for (passed as a fixed string unless regex is true).' },
          path: { type: 'string', description: 'File or directory to search. Defaults to the working directory.' },
          ignoreCase: { type: 'boolean', description: 'Case-insensitive search (-i).' },
        },
        required: ['pattern'],
      },
      execute: ({ pattern, path, ignoreCase }) => {
        const found = grep(String(pattern), inside(path ?? '.'), Boolean(ignoreCase));
        return shell(found.length ? `${found.join('\n')}\n` : '', found.length ? 0 : 1);
      },
    },
    shell_find: {
      description: 'Find files by name pattern (find -name). Searches recursively from a base path.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Glob name pattern, e.g. "*.ts".' },
          path: { type: 'string', description: 'Base directory. Defaults to the working directory.' },
        },
        required: ['name'],
      },
      execute: ({ name, path }) => {
        const matcher = glob(String(name));
        const found = walk(inside(path ?? '.')).filter((file) => matcher.test(file.split('/').at(-1) ?? ''));
        return shell(found.length ? `${found.map((file) => `./${relative(workspace, file)}`).join('\n')}\n` : '');
      },
    },
    shell_wc: {
      description: 'Count lines, words, and bytes of a file (wc).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File to count.' },
          lines: { type: 'boolean', description: 'Count only lines (-l).' },
        },
        required: ['path'],
      },
      execute: ({ path }) => {
        const content = readFileSync(inside(path), 'utf8');
        return shell(`${content.split('\n').length - 1} ${content.split(/\s+/).filter(Boolean).length} ${content.length} ${path}\n`);
      },
    },
  };

  async function runLaya(prompt: string, options: RunOptions = {}) {
    const invocations: Invocation[] = [];
    const requests: Array<{ questions: Record<string, { type: string; criteria: unknown }> }> = [];
    const responses: Array<{ answers: Record<string, { type: string }> }> = [];
    const availableCatalog = { ...catalog, ...options.extraTools };
    const names = options.tools ?? Object.keys(availableCatalog);
    const tools = Object.fromEntries(
      names.map((name) => [
        name,
        {
          ...availableCatalog[name],
          execute: (args: Record<string, unknown>) => {
            invocations.push({ toolName: name, args });
            return availableCatalog[name].execute(args);
          },
        },
      ]),
    );
    const adapter = new SystemOneChatAdapter(
      { resolve: async () => ({ toolPermissions: [], skills: options.skills ?? [] }) } as never,
      { buildToolSet: async () => tools } as never,
      {} as never,
      {} as never,
      undefined,
      options.generationRuntime,
    );
    const defaultResponses = options.defaultResponses ?? [];
    const stream = adapter.run({
      agent: { id: 'laya-agent', defaultResponses, actionSurface: options.actionSurface, generationModel: options.generationModel },
      decisionGraph: { ...(options.graph ?? createSystemOneGraphPreset()), defaultResponses },
      model: {
        id: 'laya-model',
        name: 'laya-typed-decisions-mlx',
        interactionKind: 'choice',
        outputModalities: ['decision:choice'],
        provider: { name: 'laya-local', baseUrl: `${LAYA_URL}/v1` },
      },
      userSettings: {},
      userPrompt: prompt,
      systemPrompt: 'You are a workspace assistant. Use the available tools to answer from real evidence.',
      workspaceRoot: workspace,
      conversationId: 'laya-conversation',
      generationRunId: 'laya-run',
      onProviderExchange: ({ request, response, error }: { request: unknown; response?: unknown; error?: string }) => {
        if (response) responses.push(response as (typeof responses)[number]);
        else if (!error) requests.push(request as (typeof requests)[number]);
      },
    } as never);
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    return { result: next.value, invocations, requests, responses };
  }

  return {
    workspace,
    runLaya,
    toolNames: Object.keys(catalog),
    descriptions: Object.fromEntries(Object.entries(catalog).map(([name, tool]) => [name, { description: tool.description }])),
    cleanup: () => rmSync(workspace, { recursive: true, force: true }),
  };
}
