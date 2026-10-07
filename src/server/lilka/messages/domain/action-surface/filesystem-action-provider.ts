import { opendir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ActionCandidate } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from './action-provider';
import { canGenerateFields, readPolicy } from './action-provider';
import { actionToolSchema } from './capability-action-provider';
export class FilesystemActionProvider implements ActionProvider {
  readonly id = 'filesystem' as const;
  isAvailable(context: ProviderContext): boolean {
    return Object.keys(context.tools).some((name) => /^(file_|dir_|shell_cat$|cat$|shell_ls$)/.test(name));
  }
  private current: string;
  private offset = 0;
  private selectedFile?: string;
  private selectedDirectory = false;
  constructor(private root: string) {
    this.current = resolve(root);
  }
  private async safe(path: string): Promise<string> {
    const [root, target] = await Promise.all([realpath(this.root), realpath(path)]);
    const diff = relative(root, target);
    if (diff.startsWith('..') || isAbsolute(diff)) throw new Error('Filesystem action is outside the workspace');
    return target;
  }
  private async safeWriteTarget(path: string): Promise<string> {
    try {
      return await this.safe(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const parent = await this.safe(dirname(path));
      return join(parent, basename(path));
    }
  }
  async observe() {
    this.root = await realpath(this.root);
    this.current = await this.safe(this.current);
    return {
      providerId: this.id,
      summary: `Directory: ${relative(this.root, this.current) || '.'}`,
    };
  }
  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    this.root = await realpath(this.root);
    this.current = await this.safe(this.current);
    const actions: ActionCandidate[] = [];
    const writeIntent = /create|write|crie|criar|escrev|append|replace|delete|remove|copie|copy|move|rename/i.test(context.objective);
    const requestedPaths: string[] = [];
    if (!writeIntent)
      for (const name of [...new Set(context.objective.match(/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_-]+\.[A-Za-z][A-Za-z0-9]*/g) ?? [])].slice(0, 8)) {
        try {
          const target = await this.safe(resolve(this.root, name));
          if ((await stat(target)).isFile()) requestedPaths.push(target);
        } catch {}
      }
    let requestedDirectoryHere = false;
    if (!writeIntent) {
      const directories = [
        ...new Set([
          ...[...context.objective.matchAll(/(?:directory|folder|pasta|diret[oó]rio)\s+["']?([A-Za-z0-9_./-]+)/gi)].map((match) => match[1]!),
          ...(context.objective.match(/\b[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\b/g) ?? []),
        ]),
      ].slice(0, 8);
      for (const name of directories) {
        try {
          const target = await this.safe(resolve(this.root, name));
          if (!(await stat(target)).isDirectory()) continue;
          requestedPaths.push(target);
          if (target === this.current) requestedDirectoryHere = true;
        } catch {
          /* Only existing in-workspace paths can be materialized. */
        }
      }
    }
    const requestedHere = requestedDirectoryHere || requestedPaths.some((path) => dirname(path) === this.current);

    const candidate = (id: string, label: string, args: Record<string, unknown>, toolName?: string): ActionCandidate => ({
      id,
      providerId: this.id,
      label,
      description:
        toolName === 'file_read' || toolName === 'shell_cat' || toolName === 'cat'
          ? `${label} — Read file ${relative(this.root, String(args.path ?? (Array.isArray(args.paths) ? args.paths[0] : this.current))) || '.'} contents`
          : toolName
            ? `${label} — ${context.tools[toolName]?.description ?? 'Operate on selected file'} Target: ${relative(this.root, String(args.path ?? this.current)) || '.'}`
            : label.startsWith('enter:')
              ? `${label} — Enter directory ${relative(this.root, String(args.path))} to observe its files and subdirectories`
              : label === 'back'
                ? `Return to parent directory ${relative(this.root, String(args.path)) || '.'}`
                : label.startsWith('inspect:')
                  ? `Inspect available operations for file ${label.slice(8)}`
                  : label,
      toolName,
      fixedArgs: args,
      generatedFields: {},
      policy: { ...readPolicy, ...(toolName ? context.tools[toolName]?.actionPolicy : {}) },
    });
    if (this.selectedFile || this.selectedDirectory) {
      const subject = this.selectedFile ?? this.current;
      await this.safe(subject);
      actions.push(candidate('filesystem:file-back', 'back to directory', { path: this.current }));
      for (const [name, tool] of Object.entries(context.tools)) {
        if (
          !tool.execute ||
          (this.selectedDirectory
            ? !/^dir_|^file_list$|^file_find$|^file_search$|^find_project_folders$/.test(name)
            : !/^file_/.test(name) || /^file_list$|^file_find$|^file_search$/.test(name))
        )
          continue;
        const schema = actionToolSchema(tool);
        if (
          (!schema.properties?.path && !(this.selectedDirectory && schema.properties?.cwd)) ||
          schema.required?.some((field) => ['to', 'from'].includes(field))
        )
          continue;
        const fixedArgs: Record<string, unknown> = schema.properties?.path ? { path: subject } : { cwd: subject };
        const generatedFields: ActionCandidate['generatedFields'] = {};
        for (const field of schema.required ?? []) {
          if (field === 'path' || field === 'cwd') continue;
          if (field === 'query' || field === 'substring') {
            fixedArgs[field] = context.objective;
            continue;
          }
          const definition = schema.properties?.[field];
          if (typeof definition !== 'object') continue;
          if ('const' in definition) fixedArgs[field] = definition.const;
          else if ('default' in definition) fixedArgs[field] = definition.default;
          else generatedFields[field] = definition;
        }
        if (!canGenerateFields(context) && Object.keys(generatedFields).length) continue;
        actions.push({
          ...candidate(`filesystem:file:${name}:${subject}`, `${name}:${relative(this.root, subject)}`, fixedArgs, name),
          generatedFields,
          policy: {
            ...readPolicy,
            risk: /write|create|append|replace|delete|edit/.test(name) ? 'medium' : 'low',
            reversible: !/delete/.test(name),
            ...tool.actionPolicy,
          },
        });
      }
      if (this.selectedFile) {
        const directory = await opendir(this.current);
        let count = 0;
        try {
          for await (const entry of directory) {
            if (count++ >= context.maxActions) break;
            const path = join(this.current, entry.name);
            try {
              await this.safe(path);
            } catch {
              continue;
            }
            if (entry.isFile() && path !== this.selectedFile && context.tools.file_diff?.execute)
              actions.push(candidate(`filesystem:diff:${path}`, `diff:${entry.name}`, { fileA: this.selectedFile, fileB: path }, 'file_diff'));
            if (entry.isDirectory())
              for (const name of ['file_move', 'file_copy', 'file_rename'])
                if (context.tools[name]?.execute) {
                  const target = join(path, basename(this.selectedFile));
                  await this.safeWriteTarget(target);
                  actions.push({
                    ...candidate(`filesystem:${name}:${target}`, `${name}:${relative(this.root, target)}`, { from: this.selectedFile, to: target }, name),
                    policy: { ...readPolicy, risk: 'medium', ...context.tools[name].actionPolicy },
                  });
                }
          }
        } finally {
          await directory.close().catch(() => undefined);
        }
        for (const name of [...new Set(context.objective.match(/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+/g) ?? [])].slice(0, 4)) {
          const target = resolve(this.root, name);
          if (target === this.selectedFile) continue;
          try {
            await this.safeWriteTarget(target);
          } catch {
            continue;
          }
          for (const toolName of ['file_move', 'file_copy', 'file_rename'])
            if (context.tools[toolName]?.execute)
              actions.push({
                ...candidate(
                  `filesystem:${toolName}:${target}`,
                  `${toolName}:${relative(this.root, target)}`,
                  { from: this.selectedFile, to: target },
                  toolName,
                ),
                policy: { ...readPolicy, risk: 'medium', ...context.tools[toolName].actionPolicy },
              });
        }
      }
      const back = actions.shift()!;
      const available = actions.slice(this.offset, this.offset + Math.max(1, context.maxActions - 2));
      if (this.offset + available.length < actions.length)
        available.push(candidate('filesystem:next', 'next operations', { offset: this.offset + available.length }));
      return [back, ...available];
    }
    // Listing the observed directory has a fully materialized target and does not
    // need an intermediate operations menu or arbitrary path generation.
    if ((!requestedPaths.length || requestedDirectoryHere) && context.tools.dir_list?.execute) {
      const schema = actionToolSchema(context.tools.dir_list);
      if (!(schema.required ?? []).some((field) => field !== 'path')) {
        actions.push({
          ...candidate(`filesystem:list:${this.current}`, `list:${relative(this.root, this.current) || '.'}`, { path: this.current }, 'dir_list'),
          description: `List the files and directories in ${relative(this.root, this.current) || 'the workspace root'}`,
        });
      }
    }
    if (!requestedPaths.length && context.maxActions !== 3 && Object.keys(context.tools).some((name) => /^dir_|^file_list$|^file_find$/.test(name)))
      actions.push(candidate('filesystem:inspect-directory', 'directory operations', { path: this.current }));
    if (!requestedPaths.length && context.tools.file_search?.execute && (context.maxActions > 3 || this.current === (await realpath(this.root))))
      actions.push({
        ...candidate('filesystem:search', 'search', { path: this.current, query: context.objective }, 'file_search'),
        ...(canGenerateFields(context)
          ? {
              fixedArgs: { path: this.current },
              generatedFields: {
                query: { type: 'string' as const, minLength: 1 },
              },
            }
          : {}),
      });
    if (!requestedHere && this.current !== (await realpath(this.root))) actions.push(candidate('filesystem:back', 'back', { path: dirname(this.current) }));
    const reader = ['file_read', 'cat', 'shell_cat'].find((name) => !!context.tools[name]?.execute);
    const writer = ['file_write'].find((name) => !!context.tools[name]?.execute);
    const hasFileOperations = Object.entries(context.tools).some(
      ([name, tool]) =>
        !!tool.execute &&
        /^file_/.test(name) &&
        !['file_read', 'file_list', 'file_find', 'file_search'].includes(name) &&
        (['file_copy', 'file_move', 'file_rename', 'file_diff'].includes(name) ||
          canGenerateFields(context) ||
          !(actionToolSchema(tool).required ?? []).some((field) => !['path', 'cwd', 'query', 'substring'].includes(field))),
    );
    if (writer && canGenerateFields(context) && /create|write|crie|criar|escrev/i.test(context.objective)) {
      const mentioned = [...new Set(context.objective.match(/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+/g) ?? [])].slice(0, 4);
      for (const name of mentioned) {
        const target = resolve(this.root, name);
        try {
          await this.safeWriteTarget(target);
          if (
            await stat(target).then(
              () => true,
              () => false,
            )
          )
            continue;
          if (actions.length >= context.maxActions - 2) break;
          actions.push({
            ...candidate(`filesystem:create:${target}`, `create:${name}`, { path: target }, writer),
            generatedFields: { content: { type: 'string' } },
            policy: { ...readPolicy, risk: 'medium', ...context.tools[writer].actionPolicy },
          });
        } catch {
          /* Unmaterializable target is never offered. */
        }
      }
    }
    if (/create|crie|criar/i.test(context.objective)) {
      const explicit = [
        ...new Set([
          ...(context.objective.match(/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+/g) ?? []),
          ...[...context.objective.matchAll(/(?:directory|folder|pasta|diret[oó]rio)\s+["']?([A-Za-z0-9_./-]+)/gi)].map((match) => match[1]),
        ]),
      ].slice(0, 4);
      for (const name of explicit) {
        const target = resolve(this.root, name);
        try {
          await this.safeWriteTarget(target);
        } catch {
          continue;
        }
        if (
          await stat(target).then(
            () => true,
            () => false,
          )
        )
          continue;
        const toolName = /\.[A-Za-z0-9]+$/.test(name) ? 'file_create' : 'dir_create';
        if (context.tools[toolName]?.execute && actions.length < context.maxActions - 2)
          actions.push({
            ...candidate(`filesystem:${toolName}:${target}`, `${toolName}:${name}`, { path: target }, toolName),
            policy: { ...readPolicy, risk: 'medium', ...context.tools[toolName].actionPolicy },
          });
      }
    }
    const directory = await opendir(this.current);
    let index = 0;
    let more = false;
    let nextOffset = this.offset;
    try {
      for await (const entry of directory) {
        if (context.signal?.aborted) throw new Error('Action discovery cancelled');
        if (['.git', 'node_modules', '.lilka'].includes(entry.name)) continue;
        if (index++ < this.offset) continue;
        if (actions.length >= Math.max(1, context.maxActions - 1)) {
          more = true;
          nextOffset = index - 1;
          break;
        }
        const target = join(this.current, entry.name);
        if (requestedPaths.length && !requestedDirectoryHere && !requestedPaths.some((path) => path === target || path.startsWith(`${target}/`))) continue;
        try {
          await this.safe(target);
        } catch {
          continue;
        }
        if (entry.isDirectory())
          actions.push(
            candidate(`filesystem:enter:${target}`, `enter:${entry.name}`, {
              path: target,
            }),
          );
        else if (entry.isFile() && reader) {
          actions.push(
            candidate(
              `filesystem:read:${target}`,
              `read:${entry.name}`,
              reader === 'shell_cat' || reader === 'cat' ? { paths: [target] } : { path: target },
              reader,
            ),
          );
          if (hasFileOperations && actions.length < context.maxActions - 1)
            actions.push(candidate(`filesystem:inspect:${target}`, `inspect:${entry.name}`, { path: target }));
          if (writer && canGenerateFields(context) && actions.length < context.maxActions - 1)
            actions.push({
              ...candidate(`filesystem:write:${target}`, `write:${entry.name}`, { path: target }, writer),
              generatedFields: { content: { type: 'string' } },
              policy: { ...readPolicy, risk: 'medium', ...context.tools[writer].actionPolicy },
            });
        }
      }
    } finally {
      await directory.close().catch(() => undefined);
    }
    if (more) actions.push(candidate('filesystem:next', 'next entries', { offset: nextOffset }));
    return actions;
  }
  async validate(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<void> {
    if (action.toolName) await this.execute(action, args, context);
  }
  async execute(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    if (action.toolName && (context.tools[action.toolName]?.actionPolicy?.allowed === false || context.tools[action.toolName]?.actionPolicy?.requiresApproval))
      throw new Error('ACTION_POLICY_CHANGED');
    if (action.id === 'filesystem:next') {
      this.offset = Number(args.offset);
      return { navigation: true, directory: this.current };
    }
    if (action.toolName && ['file_move', 'file_copy', 'file_rename', 'file_diff'].includes(action.toolName)) {
      await this.safe(String(args.from ?? args.fileA));
      if (args.to) await this.safeWriteTarget(String(args.to));
      else await this.safe(String(args.fileB));
      return { validated: true };
    }
    if (action.toolName && ['dir_create', 'file_create'].includes(action.toolName)) {
      await this.safeWriteTarget(String(args.path));
      return { validated: true };
    }
    if (action.toolName === 'file_write') {
      const path = await this.safeWriteTarget(String(args.path));
      if (
        await stat(path).then(
          (entry) => entry.isDirectory(),
          () => false,
        )
      )
        throw new Error('Write target is a directory');
      return { validated: true };
    }
    const path = await this.safe(String(args.path ?? args.cwd ?? (Array.isArray(args.paths) ? args.paths[0] : '')));
    if (action.toolName) {
      if (['file_search', 'file_find', 'file_list', 'dir_list', 'find_project_folders'].includes(action.toolName)) return { validated: true };
      if (!(await stat(path)).isFile()) throw new Error('File no longer exists');
      return { validated: true };
    }
    if (action.id === 'filesystem:inspect-directory') {
      this.selectedDirectory = true;
      this.selectedFile = undefined;
      this.offset = 0;
      return { navigation: true, directory: path };
    }
    if (action.id.startsWith('filesystem:inspect:')) {
      if (!(await stat(path)).isFile()) throw new Error('File no longer exists');
      this.selectedFile = path;
      this.selectedDirectory = false;
      this.offset = 0;
      return { navigation: true, file: path };
    }
    this.selectedFile = undefined;
    this.selectedDirectory = false;
    if (!(await stat(path)).isDirectory()) throw new Error('Directory no longer exists');
    this.current = path;
    this.offset = 0;
    return { navigation: true, directory: this.current };
  }
}
