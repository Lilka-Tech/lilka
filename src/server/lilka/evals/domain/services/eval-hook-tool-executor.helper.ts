import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT, importDotAgentsModule, registerDotAgentsModuleResolver } from '@/server/shared/dotagents';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type AnyDefinedHook, type AnyDefinedTool, type DotAgentsContext, isDefinedHook, isDefinedTool } from '@/shared/dotagents-sdk';
import type { EvalCaseDefinition, EvalTrialVariant, LoadedEvalSuite } from '../eval-suite.types';
import type { EvalExecutionOutput } from './eval-runner.service';

const NOOP_LOGGER = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

const UNAVAILABLE_MODEL = {
  id: 'eval-unavailable',
  provider: 'unavailable',
  generateText: async () => {
    throw new Error('DOTAGENTS_MODEL_UNAVAILABLE');
  },
  generateObject: async () => {
    throw new Error('DOTAGENTS_MODEL_UNAVAILABLE');
  },
};

function isInsideDir(root: string, candidate: string): boolean {
  const absRoot = resolve(root);
  const absCandidate = resolve(candidate);
  const rel = relative(absRoot, absCandidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function stripTargetPrefix(targetRef: string): string {
  const colon = targetRef.indexOf(':');
  return colon >= 0 ? targetRef.slice(colon + 1).trim() : targetRef.trim();
}

function normalizeRelativeRef(raw: string): string | null {
  const cleaned = raw.trim().replaceAll('\\', '/').replace(/^\/+/, '').replace(/\.ts$/i, '');
  if (!cleaned || cleaned.includes('\0') || cleaned.split('/').some((part) => !part || part === '.' || part === '..')) {
    return null;
  }
  return cleaned;
}

export async function resolveHookOrToolFilePath(input: {
  targetType: EvalTargetType.HOOK | EvalTargetType.TOOL;
  targetRef: string;
  projectRoot?: string | null;
  projectAgentsRoot?: string | null;
  userAgentsRoot?: string | null;
}): Promise<{ filePath: string; agentsRoot: string } | null> {
  const raw = stripTargetPrefix(input.targetRef);
  const normalized = normalizeRelativeRef(raw);
  if (!normalized) return null;

  const subdir = input.targetType === EvalTargetType.HOOK ? DOTAGENTS_LAYOUT.hooksDir : DOTAGENTS_LAYOUT.toolsDir;
  const relativeFile = `${normalized.replace(/^(?:hooks|tools)\//, '')}.ts`;
  const roots: string[] = [];
  if (input.projectAgentsRoot) roots.push(resolve(input.projectAgentsRoot));
  else if (input.projectRoot) roots.push(join(resolve(input.projectRoot), DOTAGENTS_DIR));
  roots.push(resolve(input.userAgentsRoot ?? resolveDotAgentsUserRoot()));

  for (const agentsRoot of roots) {
    const baseDir = join(agentsRoot, subdir);
    const candidate = resolve(baseDir, relativeFile);
    if (!isInsideDir(baseDir, candidate)) continue;
    const exists = await access(candidate)
      .then(() => true)
      .catch(() => false);
    if (exists) return { filePath: candidate, agentsRoot };
  }
  return null;
}

async function withCandidateTempFile<T>(
  source: string | null,
  prefix: string,
  fallbackPath: string | null,
  fn: (modulePath: string) => Promise<T>,
): Promise<T> {
  if (!source) {
    if (!fallbackPath) throw new Error('Hook or tool target file not found in .agents/');
    return fn(fallbackPath);
  }
  const tempDir = await mkdtemp(join(tmpdir(), prefix));
  const tempFile = join(tempDir, 'candidate.ts');
  await writeFile(tempFile, source, 'utf8');
  try {
    return await fn(tempFile);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function buildEvalWorkspaceHost(workspaceRoot: string) {
  const validatePath = async (rawPath: string) => {
    const candidate = isAbsolute(rawPath) ? resolve(rawPath) : resolve(workspaceRoot, rawPath);
    if (!isInsideDir(workspaceRoot, candidate)) {
      throw new Error(`PATH_OUTSIDE_WORKSPACE: ${rawPath}`);
    }
    return candidate;
  };
  return {
    workspace: {
      validateRead: validatePath,
      validateWrite: validatePath,
    },
  };
}

function buildIsolatedEvalContext(input: {
  projectId?: string | null;
  workspaceRoot: string;
  agentsRoot: string;
  userAgentsRoot?: string | null;
  signal?: AbortSignal;
  mockDecision?: unknown;
  host?: Record<string, unknown>;
}): DotAgentsContext<Record<string, unknown>> {
  const decisions =
    input.mockDecision && typeof input.mockDecision === 'object'
      ? {
          predicate: async () => input.mockDecision as { value: boolean; confidence?: number },
          choice: async () => input.mockDecision as { selectedId?: string; abstained?: boolean },
        }
      : undefined;
  return {
    actor: { kind: 'agent', id: 'eval-runner', name: 'eval-runner', depth: 0 },
    workspace: {
      projectId: input.projectId ?? null,
      projectRoot: input.workspaceRoot,
      agentsRoot: input.agentsRoot,
      globalAgentsRoot: input.userAgentsRoot ?? resolveDotAgentsUserRoot(),
      cwd: input.workspaceRoot,
    },
    session: { conversationId: null, taskId: null, runId: null, principal: null },
    model: UNAVAILABLE_MODEL,
    ...(decisions ? { decisions: decisions as never } : {}),
    host: input.host ?? {},
    signal: input.signal,
    log: NOOP_LOGGER,
  };
}

export async function readHookOrToolSource(input: {
  suite: LoadedEvalSuite;
  variant: EvalTrialVariant;
  proposalChange?: Record<string, unknown> | null;
  projectRoot?: string | null;
  projectAgentsRoot?: string | null;
  userAgentsRoot?: string | null;
}): Promise<string | null> {
  if (input.variant === 'candidate' && typeof input.proposalChange?.source === 'string' && input.proposalChange.source.trim()) {
    return input.proposalChange.source;
  }
  const targetType = input.suite.suite.targetType;
  if (targetType !== EvalTargetType.HOOK && targetType !== EvalTargetType.TOOL) return null;
  const resolved = await resolveHookOrToolFilePath({
    targetType,
    targetRef: input.suite.suite.targetRef,
    projectRoot: input.projectRoot,
    projectAgentsRoot: input.projectAgentsRoot,
    userAgentsRoot: input.userAgentsRoot,
  });
  if (!resolved) return null;
  return readFile(resolved.filePath, 'utf8').catch(() => null);
}

export async function executeHookEvalTrial(input: {
  suite: LoadedEvalSuite;
  evalCase: EvalCaseDefinition;
  variant: EvalTrialVariant;
  proposalChange?: Record<string, unknown> | null;
  projectId?: string | null;
  projectRoot?: string | null;
  projectAgentsRoot?: string | null;
  userAgentsRoot?: string | null;
  sandboxCwd?: string | null;
  signal?: AbortSignal;
}): Promise<EvalExecutionOutput> {
  registerDotAgentsModuleResolver();
  const resolved = await resolveHookOrToolFilePath({
    targetType: EvalTargetType.HOOK,
    targetRef: input.suite.suite.targetRef,
    projectRoot: input.projectRoot,
    projectAgentsRoot: input.projectAgentsRoot,
    userAgentsRoot: input.userAgentsRoot,
  });
  const candidateSource =
    input.variant === 'candidate' && typeof input.proposalChange?.source === 'string' && input.proposalChange.source.trim()
      ? input.proposalChange.source
      : null;

  return withCandidateTempFile(candidateSource, 'eval-hook-', resolved?.filePath ?? null, async (modulePath) => {
    const mod = await importDotAgentsModule<{ default?: unknown }>(modulePath);
    if (!isDefinedHook(mod?.default)) {
      throw new Error(`Invalid hook module for eval target ${input.suite.suite.targetRef}`);
    }
    const hook = mod.default as AnyDefinedHook;
    const setup = input.evalCase.setup ?? {};
    const event = {
      type: String(setup.event ?? hook.event),
      ...(setup.toolName ? { toolName: String(setup.toolName) } : {}),
      ...(setup.toolInput !== undefined ? { toolInput: setup.toolInput } : {}),
      ...(setup.toolOutput !== undefined ? { toolOutput: setup.toolOutput } : {}),
      ...(setup.userMessage !== undefined ? { userMessage: setup.userMessage } : {}),
      ...(setup.error !== undefined ? { error: setup.error } : {}),
    };
    const workspaceRoot = input.sandboxCwd ?? input.projectRoot ?? process.cwd();
    const agentsRoot = resolved?.agentsRoot ?? input.projectAgentsRoot ?? join(workspaceRoot, DOTAGENTS_DIR);
    const ctx = buildIsolatedEvalContext({
      projectId: input.projectId,
      workspaceRoot,
      agentsRoot,
      userAgentsRoot: input.userAgentsRoot,
      signal: input.signal,
      mockDecision: setup.mockDecision,
    });
    const rawResult = (await hook.run(event as never, ctx as never)) as {
      block?: { reason?: string } | boolean;
      patchOutput?: unknown;
    } | null;
    const blocked = Boolean(rawResult?.block);
    const blockReason = typeof rawResult?.block === 'object' ? (rawResult.block?.reason ?? null) : null;
    const output = {
      hookName: hook.name,
      event: hook.event,
      blocked,
      blockReason,
      patchOutput: rawResult?.patchOutput ?? null,
      result: rawResult ?? null,
    };
    const outputText = JSON.stringify(output);
    return {
      outputText,
      transcript: [
        { role: 'system', text: `Hook eval (${input.variant}): ${hook.name} [${hook.event}]` },
        { role: 'user', text: JSON.stringify(event) },
        { role: 'assistant', text: outputText },
      ],
    };
  });
}

export async function executeToolEvalTrial(input: {
  suite: LoadedEvalSuite;
  evalCase: EvalCaseDefinition;
  variant: EvalTrialVariant;
  proposalChange?: Record<string, unknown> | null;
  projectId?: string | null;
  projectRoot?: string | null;
  projectAgentsRoot?: string | null;
  userAgentsRoot?: string | null;
  sandboxCwd?: string | null;
  signal?: AbortSignal;
}): Promise<EvalExecutionOutput> {
  registerDotAgentsModuleResolver();
  const resolved = await resolveHookOrToolFilePath({
    targetType: EvalTargetType.TOOL,
    targetRef: input.suite.suite.targetRef,
    projectRoot: input.projectRoot,
    projectAgentsRoot: input.projectAgentsRoot,
    userAgentsRoot: input.userAgentsRoot,
  });
  const candidateSource =
    input.variant === 'candidate' && typeof input.proposalChange?.source === 'string' && input.proposalChange.source.trim()
      ? input.proposalChange.source
      : null;

  return withCandidateTempFile(candidateSource, 'eval-tool-', resolved?.filePath ?? null, async (modulePath) => {
    const mod = await importDotAgentsModule<{ default?: unknown }>(modulePath);
    if (!isDefinedTool(mod?.default)) {
      throw new Error(`Invalid tool module for eval target ${input.suite.suite.targetRef}`);
    }
    const tool = mod.default as AnyDefinedTool;
    const setup = input.evalCase.setup ?? {};
    const workspaceRoot = input.sandboxCwd ?? input.projectRoot ?? process.cwd();
    const agentsRoot = resolved?.agentsRoot ?? input.projectAgentsRoot ?? join(workspaceRoot, DOTAGENTS_DIR);
    const ctx = buildIsolatedEvalContext({
      projectId: input.projectId,
      workspaceRoot,
      agentsRoot,
      userAgentsRoot: input.userAgentsRoot,
      signal: input.signal,
      host: buildEvalWorkspaceHost(workspaceRoot),
    });

    let outputText: string;
    try {
      const parser = tool.input as { parse?: (value: unknown) => unknown } | undefined;
      const parsedArgs = typeof parser?.parse === 'function' ? parser.parse(setup.toolInput ?? {}) : (setup.toolInput ?? {});
      const result = await tool.execute(parsedArgs, ctx as never);
      outputText = JSON.stringify(result ?? null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!setup.expectError) throw error;
      outputText = JSON.stringify({ ok: false, error: message });
    }
    return {
      outputText,
      toolCalls: [tool.name],
      transcript: [
        { role: 'system', text: `Tool eval (${input.variant}): ${tool.name}` },
        { role: 'user', text: JSON.stringify(setup.toolInput ?? {}) },
        { role: 'assistant', text: outputText },
      ],
    };
  });
}
