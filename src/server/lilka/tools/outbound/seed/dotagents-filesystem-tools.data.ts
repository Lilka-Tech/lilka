export type FileSystemToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
};

export const FILESYSTEM_SHARED = `import { opendir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

export type ToolContext = { projectRoot?: string | null; agentsRoot?: string | null; projectId?: string | null };

export function projectRoot(context: ToolContext): string {
  const root = context.projectRoot?.trim();
  if (!root) throw new Error('This tool requires an active project workspace');
  return resolve(root);
}

export function resolveUserPath(input: string, base: string): string {
  if (!input?.trim()) throw new Error('Path is required');
  const expanded = input === '~' ? homedir() : input.startsWith('~/') ? homedir() + input.slice(1) : input;
  return resolve(base, expanded);
}

export function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function assertNotSecretFile(resolved: string): void {
  const normalized = resolved.replaceAll('\\\\', '/');
  const name = basename(normalized);
  if (
    name === '.local-secret-cache-key' ||
    name === '.oauth-key' ||
    ((name === '.env' || name.startsWith('.env.')) &&
      name !== '.env.example' &&
      name !== '.env.sample' &&
      name !== '.env.template' &&
      (normalized.includes('/.agents/') || normalized.endsWith('/.agents/.env')))
  ) {
    throw new Error('Access to secret file "' + name + '" is blocked. Use request_secrets instead.');
  }
}

async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    throw new Error('Invalid path - ' + (error instanceof Error ? error.message : String(error)));
  }
}

export async function readablePath(input: string, context: ToolContext): Promise<string> {
  const requestedRoot = projectRoot(context);
  const root = await canonical(requestedRoot);
  const resolved = await canonical(resolveUserPath(input, requestedRoot));
  assertNotSecretFile(resolved);
  const agents = await realpath(join(homedir(), '.agents')).catch(() => join(homedir(), '.agents'));
  if (!isInside(root, resolved) && !isInside(agents, resolved))
    throw new Error('Path "' + resolved + '" is outside the workspace boundary');
  return resolved;
}

async function existingAncestor(path: string): Promise<string> {
  let current = resolve(path);
  for (;;) {
    try {
      await realpath(current);
      return current;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const parent = dirname(current);
      if (parent === current) throw new Error('No existing parent directory found for "' + path + '"');
      current = parent;
    }
  }
}

export async function writablePath(input: string, context: ToolContext): Promise<string> {
  const requestedRoot = projectRoot(context);
  const root = await canonical(requestedRoot);
  const absolute = resolveUserPath(input, requestedRoot);
  const existing = await realpath(absolute).catch(() => null);
  let resolved = existing;
  if (!resolved) {
    const ancestor = await existingAncestor(dirname(absolute));
    resolved = resolve(await canonical(ancestor), relative(ancestor, absolute));
  }
  assertNotSecretFile(resolved);
  if (!isInside(root, resolved)) throw new Error('Path "' + resolved + '" is outside the workspace boundary');
  return resolved;
}

export async function listDirectory(input: string, context: ToolContext): Promise<string> {
  const path = await readablePath(input, context);
  const rows: string[] = [];
  const directory = await opendir(path);
  for await (const entry of directory) {
    const stats = await stat(join(path, entry.name)).catch(() => null);
    if (!stats) continue;
    const type = entry.isDirectory() ? 'd' : '-';
    const permissions = entry.isDirectory() ? 'rwxr-xr-x' : 'rw-r--r--';
    const date = stats.mtime.toISOString().split('T')[0];
    rows.push(type + permissions + ' 1 user group ' + String(stats.size).padStart(10) + ' ' + date + ' ' + entry.name);
  }
  return rows.join('\\n');
}
`;

export const FILESYSTEM_TOOL_SPECS: readonly FileSystemToolSpec[] = [
  {
    slug: 'file_read',
    description:
      'Read the full UTF-8 text content of a single file. Use this before editing, reviewing, explaining, or validating code and configuration. Prefer file_read_range for large files when only a small section is needed. Returns the raw file content.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the file that should be read.' } },
      required: ['path'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const path = await readablePath(String(input.path ?? ''), context);
  return readFile(path, 'utf-8');
}
`,
  },
  {
    slug: 'file_line_count',
    description:
      'Count the number of lines in a text file. Use this to size a file before choosing between full reads and targeted range reads. Returns a short "Line count: N" response.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the target file.' } },
      required: ['path'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const path = await readablePath(String(input.path ?? ''), context);
  const content = await readFile(path, 'utf-8');
  return 'Line count: ' + content.split('\\n').length;
}
`,
  },
  {
    slug: 'file_stat',
    description:
      'Inspect file or directory metadata without reading content. Returns size, created/modified/access times, and whether the path is a file or directory. Use this to verify existence, freshness, and type before destructive operations.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to inspect.' } },
      required: ['path'],
    },
    source: `import { stat } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await readablePath(requested, context);
  const stats = await stat(path);
  return [
    'File: ' + requested,
    'Size: ' + stats.size + ' bytes',
    'Created: ' + (stats.birthtime?.toISOString() || 'N/A'),
    'Modified: ' + stats.mtime.toISOString(),
    'Accessed: ' + stats.atime.toISOString(),
    'Is Directory: ' + stats.isDirectory(),
    'Is File: ' + stats.isFile(),
  ].join('\\n');
}
`,
  },
  {
    slug: 'file_read_range',
    description:
      'Read an inclusive 1-based line range from a text file. Use this for focused inspection of large files, stack traces, generated code, or known line references. Returns only the requested lines as raw text.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
        start: { type: 'number', description: 'First line to read, using 1-based indexing.' },
        end: { type: 'number', description: 'Last line to read, inclusive. Must be greater than or equal to start.' },
      },
      required: ['path', 'start', 'end'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const path = await readablePath(String(input.path ?? ''), context);
  const start = Number(input.start);
  const end = Number(input.end);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) throw new Error('Invalid line range');
  const lines = (await readFile(path, 'utf-8')).split('\\n');
  return lines.slice(start - 1, end).join('\\n');
}
`,
  },
  {
    slug: 'file_diff',
    description:
      'Compare two text files line by line and return simple removed/added line markers. Use this for quick local comparisons when git diff is not the right source. For repository changes, prefer git tools.',
    parameters: {
      type: 'object',
      properties: {
        fileA: { type: 'string', description: 'Path to the baseline file.' },
        fileB: { type: 'string', description: 'Path to the comparison file.' },
      },
      required: ['fileA', 'fileB'],
    },
    source: `import { readFile } from 'node:fs/promises';
import { readablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const fileA = await readablePath(String(input.fileA ?? ''), context);
  const fileB = await readablePath(String(input.fileB ?? ''), context);
  const [contentA, contentB] = await Promise.all([readFile(fileA, 'utf-8'), readFile(fileB, 'utf-8')]);
  const linesA = contentA.split('\\n');
  const linesB = contentB.split('\\n');
  const diff: string[] = [];
  for (let index = 0; index < Math.max(linesA.length, linesB.length); index += 1) {
    const lineA = linesA[index] ?? '';
    const lineB = linesB[index] ?? '';
    if (lineA !== lineB) diff.push('- ' + lineA, '+ ' + lineB);
  }
  return diff.length > 0 ? diff.join('\\n') : 'Files are identical';
}
`,
  },
  {
    slug: 'file_list',
    description:
      'List entries in a directory using an ls-like formatted response with type, approximate permissions, size, date, and name. Use this to discover files before reading or editing. Does not recurse.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path to list.' } },
      required: ['path'],
    },
    source: `import { listDirectory, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  return listDirectory(String(input.path ?? ''), context);
}
`,
  },
  {
    slug: 'dir_list',
    description:
      'List immediate directory contents using an ls-like formatted response. Use this to inspect project structure, locate candidate files, or verify generated output. Does not recurse into subdirectories.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path to inspect.' } },
      required: ['path'],
    },
    source: `import { listDirectory, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  return listDirectory(String(input.path ?? ''), context);
}
`,
  },
  {
    slug: 'file_write',
    description:
      'Overwrite a text file with the exact UTF-8 content provided, or create a new file. Do NOT use this for partial edits (use file_edit_range instead). This is the lowest priority editing tool and should only be used when creating files or replacing the entire file content.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative destination file path.' },
        content: { type: 'string', description: 'Complete file content to write. This replaces any existing content unless createOnly is true.' },
        createOnly: { type: 'boolean', description: 'Create exclusively and fail without modifying an existing file. Defaults to false.' },
      },
      required: ['path', 'content'],
    },
    source: `import { writeFile } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await writeFile(path, String(input.content ?? ''), { encoding: 'utf-8', flag: input.createOnly === true ? 'wx' : 'w' });
  return 'Successfully wrote to ' + requested;
}
`,
  },
  {
    slug: 'file_create',
    description:
      'Create or truncate a file to empty content at a writable path. Use when a blank file is explicitly needed. Prefer file_write when initial content is already known.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute or workspace-relative file path to create.' } },
      required: ['path'],
    },
    source: `import { writeFile } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await writeFile(path, '', 'utf-8');
  return 'Created file: ' + requested;
}
`,
  },
  {
    slug: 'file_append',
    description:
      'Append UTF-8 text to the end of an existing or newly created file. Use for logs, generated notes, or additive content where preserving all existing content is required.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
        content: { type: 'string', description: 'Text to append exactly as provided.' },
      },
      required: ['path', 'content'],
    },
    source: `import { appendFile } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await appendFile(path, String(input.content ?? ''), 'utf-8');
  return 'Appended to ' + requested;
}
`,
  },
  {
    slug: 'file_replace_text',
    description:
      'Fallback tool to replace every exact occurrence of a search string inside a text file. Use ONLY when file_edit_range cannot be used, for narrow mechanical edits. For general code editing, prefer file_edit_range. For semantic refactoring, prefer ast_edit.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to update.' },
        search: { type: 'string', description: 'Exact text to replace. Must not be empty.' },
        replace: { type: 'string', description: 'Replacement text.' },
      },
      required: ['path', 'search', 'replace'],
    },
    source: `import { readFile, writeFile } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const search = String(input.search ?? '');
  const replace = String(input.replace ?? '');
  if (!search) throw new Error('Search text cannot be empty');
  const path = await writablePath(requested, context);
  const content = await readFile(path, 'utf-8');
  await writeFile(path, content.split(search).join(replace), 'utf-8');
  return 'Replaced all occurrences of "' + search + '" in ' + requested;
}
`,
  },
  {
    slug: 'file_delete',
    description:
      'Delete a file or path after validation. This is destructive and should only be used when the user requested removal or the workflow clearly requires cleanup. Verify the path first with file_stat or directory listing when there is any ambiguity.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Path to delete.' } },
      required: ['path'],
    },
    source: `import { rm } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  const path = await writablePath(requested, context);
  await rm(path);
  return 'Deleted: ' + requested;
}
`,
  },
  {
    slug: 'file_move',
    description:
      'Move a file or directory from one path to another. Use for relocation within a workspace, preserving content. Validate destination intent before use.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing source path.' },
        to: { type: 'string', description: 'Writable destination path.' },
      },
      required: ['from', 'to'],
    },
    source: `import { rename } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const from = String(input.from ?? '');
  const to = String(input.to ?? '');
  await rename(await writablePath(from, context), await writablePath(to, context));
  return 'Moved ' + from + ' to ' + to;
}
`,
  },
  {
    slug: 'file_rename',
    description:
      'Rename a file or directory by moving it from one path to another. Functionally equivalent to file_move, but use this name when the intent is a rename within the same location.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing path to rename.' },
        to: { type: 'string', description: 'New path or name.' },
      },
      required: ['from', 'to'],
    },
    source: `import { rename } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const from = String(input.from ?? '');
  const to = String(input.to ?? '');
  await rename(await writablePath(from, context), await writablePath(to, context));
  return 'Renamed ' + from + ' to ' + to;
}
`,
  },
  {
    slug: 'file_copy',
    description:
      'Copy a UTF-8 text file from one path to another. Use when the original must remain unchanged. This implementation reads and writes text content, so do not use it for binary files.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Existing source file path.' },
        to: { type: 'string', description: 'Writable destination file path.' },
      },
      required: ['from', 'to'],
    },
    source: `import { readFile, writeFile } from 'node:fs/promises';
import { readablePath, writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const from = String(input.from ?? '');
  const to = String(input.to ?? '');
  const content = await readFile(await readablePath(from, context), 'utf-8');
  await writeFile(await writablePath(to, context), content, 'utf-8');
  return 'Copied ' + from + ' to ' + to;
}
`,
  },
  {
    slug: 'file_search',
    description:
      'Fallback tool to search text files for an exact query. For advanced searches or regex, always prefer grep_search. Use run_shell (rg/grep) as an escape hatch.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Exact text to search for. Must not be empty.' },
        path: { type: 'string', description: 'Directory path to search recursively.' },
      },
      required: ['query', 'path'],
    },
    source: `import { opendir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readablePath, type ToolContext } from './_workspace';

const SKIP = new Set(['.git', 'node_modules', '.hg', '.svn']);

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const query = String(input.query ?? '');
  if (!query) throw new Error('Query cannot be empty');
  const root = await readablePath(String(input.path ?? ''), context);
  const results: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for await (const entry of await opendir(directory)) {
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) await walk(join(directory, entry.name));
      } else if (entry.isFile()) {
        const content = await readFile(join(directory, entry.name), 'utf-8').catch(() => null);
        if (content?.includes(query)) results.push(join(directory, entry.name));
      }
    }
  };
  await walk(root);
  return results.length > 0 ? results.join('\\n') : 'No matches for "' + query + '"';
}
`,
  },
  {
    slug: 'file_find',
    description:
      'Recursively find files whose names contain a given substring. Use for locating candidate files by filename when the exact path is unknown. This is substring matching, not regex or glob matching.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Filename substring to match. Must not be empty.' },
        path: { type: 'string', description: 'Directory path to search recursively.' },
      },
      required: ['pattern', 'path'],
    },
    source: `import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { readablePath, type ToolContext } from './_workspace';

const SKIP = new Set(['.git', 'node_modules', '.hg', '.svn']);

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const pattern = String(input.pattern ?? '');
  if (!pattern) throw new Error('Pattern cannot be empty');
  const root = await readablePath(String(input.path ?? ''), context);
  const results: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for await (const entry of await opendir(directory)) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) await walk(full);
      } else if (entry.isFile() && entry.name.includes(pattern)) results.push(full);
    }
  };
  await walk(root);
  return results.length > 0 ? results.join('\\n') : 'No files matching "' + pattern + '"';
}
`,
  },
  {
    slug: 'dir_create',
    description:
      'Create a directory path recursively when it does not already exist. Use this before writing files into a new output or project folder. Validates the target as writable and returns a short confirmation.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory path to create. Parent directories are created as needed.' } },
      required: ['path'],
    },
    source: `import { mkdir } from 'node:fs/promises';
import { writablePath, type ToolContext } from './_workspace';

export default async function execute(input: Record<string, unknown>, context: ToolContext): Promise<string> {
  const requested = String(input.path ?? '');
  await mkdir(await writablePath(requested, context), { recursive: true });
  return 'Created directory: ' + requested;
}
`,
  },
  {
    slug: 'find_project_folders',
    description: 'Find directories named in the request inside the active project. Read-only bounded traversal, no symbolic links.',
    parameters: {
      'x-capability-kind': 'filesystem',
      type: 'object',
      properties: {
        cwd: { type: 'string' },
        query: { type: 'string', minLength: 1 },
      },
      required: ['cwd', 'query'],
      additionalProperties: false,
    },
    source: `import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { readablePath, type ToolContext } from './_workspace';

const SKIP = new Set(['.git', 'node_modules', '.hg', '.svn']);

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const query = String(input.query ?? '').toLocaleLowerCase();
  const root = await readablePath(String(input.cwd ?? ''), context);
  const paths: string[] = [];
  const pending = [root];
  let visited = 0;
  while (pending.length && visited < 10_000 && paths.length < 100) {
    const directory = pending.pop() as string;
    for await (const entry of await opendir(directory)) {
      visited += 1;
      if (visited > 10_000) break;
      if (!entry.isDirectory() || SKIP.has(entry.name)) continue;
      const path = join(directory, entry.name);
      if (query.includes(entry.name.toLocaleLowerCase())) paths.push(path);
      pending.push(path);
    }
  }
  return { root, paths, visited, truncated: pending.length > 0, evidence: paths };
}
`,
  },
];
