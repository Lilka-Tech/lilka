import { readFile } from 'node:fs/promises';
import { type CliCommandContext, CliConfigError, type CliRunOptions } from '../../types';

async function readStreamToString(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function resolveInlinePrompt(prompt: string): string {
  if (!prompt.trim()) {
    throw new CliConfigError('Option --prompt must not be empty.', 'EMPTY_PROMPT');
  }
  return prompt;
}

function toPromptFileError(promptFile: string, error: unknown): CliConfigError {
  if (error instanceof CliConfigError) return error;
  const detail = error instanceof Error ? error.message : String(error);
  return new CliConfigError(`Unable to read --prompt-file "${promptFile}": ${detail}`, 'INVALID_PROMPT_FILE');
}

async function readPromptFromFile(promptFile: string): Promise<string> {
  try {
    const content = await readFile(promptFile, 'utf8');
    if (!content.trim()) {
      throw new CliConfigError(`Prompt file "${promptFile}" is empty.`, 'EMPTY_PROMPT_FILE');
    }
    return content;
  } catch (error) {
    throw toPromptFileError(promptFile, error);
  }
}

function isExplicitStdinFlag(positionals: string[]): boolean {
  return positionals.length === 1 && positionals[0] === '-';
}

async function readRequiredStdinPrompt(stream: NodeJS.ReadableStream): Promise<string> {
  const content = await readStreamToString(stream);
  if (!content.trim()) {
    throw new CliConfigError('Stdin prompt was empty.', 'EMPTY_PROMPT');
  }
  return content;
}

function resolvePositionalPrompt(positionals: string[]): string | null {
  if (positionals.length === 0) return null;
  const joined = positionals.join(' ').trim();
  return joined || null;
}

function isReadableTty(stream: NodeJS.ReadableStream): boolean {
  return 'isTTY' in stream && Boolean((stream as NodeJS.ReadStream).isTTY);
}

async function readPipedStdinOrThrow(stream: NodeJS.ReadableStream): Promise<string> {
  if (!isReadableTty(stream)) {
    const content = await readStreamToString(stream);
    if (content.trim()) return content;
  }
  throw new CliConfigError('Prompt is required. Pass prompt text, --prompt-file <path>, or pipe via stdin (-).', 'MISSING_PROMPT');
}

async function resolvePositionalOrStdinPrompt(options: CliRunOptions, context: CliCommandContext): Promise<string> {
  const stdinStream = context.io.stdin ?? process.stdin;
  if (isExplicitStdinFlag(options.positionals)) {
    return readRequiredStdinPrompt(stdinStream);
  }
  const positional = resolvePositionalPrompt(options.positionals);
  if (positional) return positional;
  return readPipedStdinOrThrow(stdinStream);
}

export async function resolveRunPrompt(options: CliRunOptions, context: CliCommandContext): Promise<string> {
  if (options.prompt !== undefined) {
    return resolveInlinePrompt(options.prompt);
  }
  if (options.promptFile) {
    return readPromptFromFile(options.promptFile);
  }
  return resolvePositionalOrStdinPrompt(options, context);
}
