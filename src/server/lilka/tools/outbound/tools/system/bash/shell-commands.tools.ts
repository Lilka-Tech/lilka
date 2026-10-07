import { Injectable } from '@nestjs/common';
import type { ShellCommandResult } from '@/server/lilka/terminal/domain/services/terminal-session.service';
import { RunShellCommandUseCase } from '@/server/lilka/terminal/domain/use-cases/run-shell-command.use-case';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

/**
 * A group of narrow, named tools for the shell commands agents reach for most
 * (pwd, ls, cat, grep, head, tail, wc, find, which, echo). They exist so
 * System 1 (choice) agents — which pick a Tool from a catalog rather than
 * composing a free-form command — get discrete, self-describing candidates
 * instead of a single generic `run_shell`.
 *
 * Every argument is shell-quoted before composing the command string, so
 * user/model-provided values cannot break out into additional commands. The
 * shared RunShellCommandUseCase still applies workspace command-safety and
 * cwd validation on top.
 */

/** POSIX single-quote escaping: wrap in single quotes and escape embedded quotes. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function normalizeResult(result: ShellCommandResult) {
  return {
    output: result.output,
    exitCode: result.exitCode,
    signal: result.signal ?? null,
    timedOut: result.timedOut,
  };
}

const CWD_PROP = { cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' } } as const;

@Injectable()
export class ShellCommandsToolsProvider {
  constructor(private readonly runShellCommandUseCase: RunShellCommandUseCase) {}

  private run(command: string, cwd?: string, abortSignal?: AbortSignal) {
    return this.runShellCommandUseCase.execute({ command, cwd, abortSignal }).then(normalizeResult);
  }

  private catTools(): Record<string, ToolDefinition> {
    const definition = (name: string, description: string): ToolDefinition => ({
      name,
      description,
      group: 'shell',
      parametersSchema: {
        type: 'object',
        properties: {
          paths: { type: 'array', items: { type: 'string' }, description: 'One or more file paths to print.' },
          numberLines: { type: 'boolean', description: 'Number the output lines (-n).' },
          ...CWD_PROP,
        },
        required: ['paths'],
      },
      execute: (args: { paths: string[]; numberLines?: boolean; cwd?: string }, abortSignal?: AbortSignal) => {
        const files = args.paths.map(shellQuote).join(' ');
        return this.run(`cat${args.numberLines ? ' -n' : ''} ${files}`, args.cwd, abortSignal);
      },
    });
    return {
      shell_cat: definition('shell_cat', 'Print the contents of one or more files (cat). Prefer for small text files.'),
      cat: definition('cat', 'Print the contents of one or more text files (POSIX cat). Same behavior as shell_cat.'),
    };
  }

  build(): Record<string, ToolDefinition> {
    return {
      shell_print_work_directory: {
        name: 'shell_print_work_directory',
        description:
          'Print the current working directory / current folder (pwd). Use this to confirm or report the current working directory the request is about.',
        group: 'shell',
        parametersSchema: { type: 'object', properties: { ...CWD_PROP }, required: [] },
        execute: (args: { cwd?: string }, abortSignal?: AbortSignal) => this.run('pwd', args.cwd, abortSignal),
      },
      shell_ls: {
        name: 'shell_ls',
        description: 'List directory contents (ls). Optionally show a long listing and hidden entries.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Path to list. Defaults to the working directory.' },
            all: { type: 'boolean', description: 'Include hidden entries (-a).' },
            long: { type: 'boolean', description: 'Use the long listing format (-l).' },
            ...CWD_PROP,
          },
          required: [],
        },
        execute: (args: { path?: string; all?: boolean; long?: boolean; cwd?: string }, abortSignal?: AbortSignal) => {
          const flags = `${args.long ? 'l' : ''}${args.all ? 'a' : ''}`;
          const command = `ls${flags ? ` -${flags}` : ''}${args.path ? ` ${shellQuote(args.path)}` : ''}`;
          return this.run(command, args.cwd, abortSignal);
        },
      },
      ...this.catTools(),
      shell_head: {
        name: 'shell_head',
        description: 'Print the first lines of a file (head). Defaults to 10 lines.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'File to read.' },
            lines: { type: 'number', description: 'Number of leading lines to print (-n). Defaults to 10.' },
            ...CWD_PROP,
          },
          required: ['path'],
        },
        execute: (args: { path: string; lines?: number; cwd?: string }, abortSignal?: AbortSignal) =>
          this.run(`head -n ${Math.max(1, Math.trunc(args.lines ?? 10))} ${shellQuote(args.path)}`, args.cwd, abortSignal),
      },
      shell_tail: {
        name: 'shell_tail',
        description: 'Print the last lines of a file (tail). Defaults to 10 lines.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'File to read.' },
            lines: { type: 'number', description: 'Number of trailing lines to print (-n). Defaults to 10.' },
            ...CWD_PROP,
          },
          required: ['path'],
        },
        execute: (args: { path: string; lines?: number; cwd?: string }, abortSignal?: AbortSignal) =>
          this.run(`tail -n ${Math.max(1, Math.trunc(args.lines ?? 10))} ${shellQuote(args.path)}`, args.cwd, abortSignal),
      },
      shell_grep: {
        name: 'shell_grep',
        description: 'Search for a pattern in files (grep -rn). Returns matching lines with file names and line numbers.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'Pattern to search for (passed as a fixed string unless regex is true).' },
            path: { type: 'string', description: 'File or directory to search. Defaults to the working directory.' },
            ignoreCase: { type: 'boolean', description: 'Case-insensitive search (-i).' },
            regex: { type: 'boolean', description: 'Treat the pattern as an extended regex (-E) instead of a fixed string (-F).' },
            ...CWD_PROP,
          },
          required: ['pattern'],
        },
        execute: (args: { pattern: string; path?: string; ignoreCase?: boolean; regex?: boolean; cwd?: string }, abortSignal?: AbortSignal) => {
          const flags = `rn${args.ignoreCase ? 'i' : ''}${args.regex ? 'E' : 'F'}`;
          const target = args.path ? shellQuote(args.path) : '.';
          return this.run(`grep -${flags} -- ${shellQuote(args.pattern)} ${target}`, args.cwd, abortSignal);
        },
      },
      shell_find: {
        name: 'shell_find',
        description: 'Find files by name pattern (find -name). Searches recursively from a base path.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Glob name pattern, e.g. "*.ts".' },
            path: { type: 'string', description: 'Base directory. Defaults to the working directory.' },
            ...CWD_PROP,
          },
          required: ['name'],
        },
        execute: (args: { name: string; path?: string; cwd?: string }, abortSignal?: AbortSignal) =>
          this.run(`find ${args.path ? shellQuote(args.path) : '.'} -name ${shellQuote(args.name)}`, args.cwd, abortSignal),
      },
      shell_wc: {
        name: 'shell_wc',
        description: 'Count lines, words, and bytes of a file (wc).',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'File to count.' },
            lines: { type: 'boolean', description: 'Count only lines (-l).' },
            ...CWD_PROP,
          },
          required: ['path'],
        },
        execute: (args: { path: string; lines?: boolean; cwd?: string }, abortSignal?: AbortSignal) =>
          this.run(`wc${args.lines ? ' -l' : ''} ${shellQuote(args.path)}`, args.cwd, abortSignal),
      },
      shell_which: {
        name: 'shell_which',
        description: 'Locate a command on PATH (which). Returns the resolved path or a non-zero exit code if not found.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'Command name to locate.' },
            ...CWD_PROP,
          },
          required: ['command'],
        },
        execute: (args: { command: string; cwd?: string }, abortSignal?: AbortSignal) => this.run(`which ${shellQuote(args.command)}`, args.cwd, abortSignal),
      },
      shell_echo: {
        name: 'shell_echo',
        description: 'Print text to stdout (echo). Useful to check variable expansion is avoided and for simple output.',
        group: 'shell',
        parametersSchema: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Text to print verbatim.' },
            ...CWD_PROP,
          },
          required: ['text'],
        },
        execute: (args: { text: string; cwd?: string }, abortSignal?: AbortSignal) => this.run(`echo ${shellQuote(args.text)}`, args.cwd, abortSignal),
      },
    };
  }
}
