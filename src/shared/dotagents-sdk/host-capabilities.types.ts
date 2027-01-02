// biome-ignore-start lint/style/useNamingConvention: Host capability keys match portable DotAgents snake_case identifiers.

export interface DotAgentsWorkspaceCapability {
  validateRead(path: string): Promise<string>;
  validateWrite(path: string): Promise<string>;
}

export interface DotAgentsSkillsCapability {
  search(input: Record<string, unknown>): Promise<unknown>;
  read(input: Record<string, unknown>): Promise<unknown>;
  executeScript(input: Record<string, unknown>): Promise<unknown>;
}

export interface DotAgentsGitWorkspaceCapability {
  listBranches(input: Record<string, unknown>): Promise<unknown>;
  useBranch(input: Record<string, unknown>): Promise<unknown>;
  branchStatus(input: Record<string, unknown>): Promise<unknown>;
  syncBranch(input: Record<string, unknown>): Promise<unknown>;
  publishBranch(input: Record<string, unknown>): Promise<unknown>;
  readFile(input: Record<string, unknown>): Promise<unknown>;
  writeFile(input: Record<string, unknown>): Promise<unknown>;
  editFile(input: Record<string, unknown>): Promise<unknown>;
  deleteFile(input: Record<string, unknown>): Promise<unknown>;
  listFiles(input: Record<string, unknown>): Promise<unknown>;
  searchCode(input: Record<string, unknown>): Promise<unknown>;
  runCommand(input: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown>;
}

export interface DotAgentsOfficeCapability {
  readSpreadsheet(buffer: Buffer): unknown;
  writeSpreadsheet(data: unknown, bookType: string): Buffer;
  setSpreadsheetCells(buffer: Buffer, sheet: string | undefined, cells: unknown, bookType: string): Buffer;
  documentToMarkdown(buffer: Buffer, format: 'docx' | 'pptx'): Promise<string>;
  markdownToDocument(markdown: string, format: 'docx' | 'pptx'): Promise<Buffer>;
}

export interface DotAgentsLspMessage {
  payload: unknown;
}

export interface DotAgentsLspSession {
  send(message: unknown): void;
  close(): void;
  stream: AsyncIterable<DotAgentsLspMessage>;
}

export interface DotAgentsLspCapability {
  subscribe(rootPath: string, language: string, signal?: AbortSignal): AsyncIterable<DotAgentsLspMessage>;
  createSession(rootPath: string, language: string, signal?: AbortSignal): Promise<DotAgentsLspSession>;
}

export interface DotAgentsTranscriptionCapability {
  configuration(): Promise<unknown>;
  models(): Promise<unknown>;
  transcribeAudio(input: Record<string, unknown>): Promise<unknown>;
  transcribeVideo(input: Record<string, unknown>): Promise<unknown>;
}

export interface DotAgentsWorkBrowserCapability {
  available(): boolean | Promise<boolean>;
  listTabs(projectId: string): Promise<unknown>;
  openTab(projectId: string, url: string, activate: boolean): Promise<unknown>;
  focusTab(projectId: string, tabId: string): Promise<unknown>;
  closeTab(projectId: string, tabId: string): Promise<unknown>;
  navigate(projectId: string, url: string, tabId?: string): Promise<unknown>;
  reload(projectId: string, options?: unknown): Promise<unknown>;
  goBack(projectId: string, tabId?: string): Promise<unknown>;
  goForward(projectId: string, tabId?: string): Promise<unknown>;
  snapshot(projectId: string, options: unknown): Promise<unknown>;
  screenshot(projectId: string, options: unknown): Promise<unknown>;
  click(projectId: string, ref: string, tabId?: string): Promise<unknown>;
  type(projectId: string, ref: string, text: string, options: unknown): Promise<unknown>;
  pressKey(projectId: string, key: string, options?: unknown): Promise<unknown>;
  scroll(projectId: string, options?: unknown): Promise<unknown>;
  selectOption(projectId: string, ref: string, options?: unknown): Promise<unknown>;
  waitFor(projectId: string, options?: unknown): Promise<unknown>;
  listPageTools(projectId: string, tabId?: string): Promise<unknown>;
  callPageTool(projectId: string, name: string, args: Record<string, unknown>, options: unknown): Promise<unknown>;
  getProfileInfo(projectId: string): Promise<unknown>;
  getCookies(projectId: string, options?: unknown): Promise<unknown>;
  setCookie(projectId: string, cookie: unknown): Promise<unknown>;
  deleteCookies(projectId: string, options?: unknown): Promise<unknown>;
  getStorage(projectId: string, options?: unknown): Promise<unknown>;
  setStorage(projectId: string, options?: unknown): Promise<unknown>;
  extractAuthTokens(projectId: string, options?: unknown): Promise<unknown>;
  sessionFetch(projectId: string, url: string, options?: unknown): Promise<unknown>;
  networkRequests(projectId: string, options?: unknown): Promise<unknown>;
  consoleLogs(projectId: string, options?: unknown): Promise<unknown>;
  evaluate(projectId: string, expression: string, options?: unknown): Promise<unknown>;
}

export interface DotAgentsBackgroundProcessCapability {
  check(processId: string): Promise<unknown>;
  await(processId: string, signal?: AbortSignal): Promise<unknown>;
}

export interface DotAgentsMemoryCapability {
  readTriggerSource(taskId: string | null): Promise<unknown>;
  readReassessmentRecord(taskId: string | null, offset: number): Promise<unknown>;
  publishReassessmentDecision(taskId: string | null, input: Record<string, unknown>): Promise<unknown>;
  readCurationSources(taskId: string | null, offset?: number, textOffset?: number): Promise<unknown>;
  readPreviousChronicle(taskId: string | null, localDate: string, offset?: number): Promise<unknown>;
  publishChronicle(taskId: string | null, input: Record<string, unknown>): Promise<unknown>;
  engine(name: string, input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown>;
  listOperationalTools(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown>;
  readOperational(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown>;
  writeOperational(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown>;
  native(name: string, input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown>;
  publishCandidates(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown>;
}

export interface DotAgentsSubagentsCapability {
  [method: string]: (...args: unknown[]) => unknown;
}

export interface DotAgentsGenericCapability {
  [method: string]: (...args: unknown[]) => unknown;
}

export interface DotAgentsEvalProposalSummary {
  readonly id: string;
  readonly title: string;
  readonly targetType: string;
  readonly targetId: string | null;
  readonly targetName: string | null;
  readonly rationale: string;
  readonly status: string;
  readonly projectId: string | null;
}

export interface DotAgentsConversationProcessingCapability {
  activeTask(taskId: string): Promise<{ agencyId: string | null; conversationId: string | null; projectId: string | null } | null>;
  process(input: { agencyId: string; conversationId: string; projectId: string }): Promise<unknown>;
  readCompressionPrompt(projectId: string): Promise<{ prompt: string; revision: string }>;
  updateCompressionPrompt(
    projectId: string,
    input: { prompt: string; expectedRevision: string; reason: string },
  ): Promise<{ revision: string; updated: boolean }>;
}

export interface DotAgentsEvalsCapability {
  list(input?: { projectId?: string | null; status?: 'pending' | 'applied' | 'rejected'; limit?: number }): Promise<DotAgentsEvalProposalSummary[]>;
  propose(input: Record<string, unknown>): Promise<{
    id: string;
    title: string;
    targetType: string;
    targetId: string | null;
    status: string;
  }>;
  listSuites?(input?: { projectId?: string | null; scope?: 'project' | 'user' | 'all' }): Promise<unknown[]>;
  readSuite?(input: { projectId?: string | null; slug: string; scope?: 'project' | 'user' }): Promise<unknown>;
  saveSuite?(input: Record<string, unknown>): Promise<unknown>;
  runSuite?(input: Record<string, unknown>): Promise<unknown>;
  listSignals?(input?: { projectId?: string | null; axis?: string; polarity?: string; limit?: number }): Promise<unknown[]>;
  promoteTraceToEvalCase?(input: Record<string, unknown>): Promise<unknown>;
}

export interface DotAgentsTriggerPacksCapability {
  execute(name: string, input: Record<string, unknown>, projectId: string | null): Promise<unknown>;
}

/**
 * Typed map of host capability namespaces a DotAgents tool or hook may request.
 * Only declared keys are populated on `ctx.host` at runtime.
 */
export interface DotAgentsHostCapabilityMap {
  workspace: DotAgentsWorkspaceCapability;
  skills: DotAgentsSkillsCapability;
  git_workspace: DotAgentsGitWorkspaceCapability;
  office: DotAgentsOfficeCapability;
  lsp: DotAgentsLspCapability;
  transcription: DotAgentsTranscriptionCapability;
  work_browser: DotAgentsWorkBrowserCapability;
  background_process: DotAgentsBackgroundProcessCapability;
  memory: DotAgentsMemoryCapability;
  subagents: DotAgentsSubagentsCapability;
  code_mode: DotAgentsGenericCapability;
  agents: DotAgentsGenericCapability;
  agencies: DotAgentsGenericCapability;
  tasks: DotAgentsGenericCapability;
  conversations: DotAgentsGenericCapability;
  knowledge: DotAgentsGenericCapability;
  harness: DotAgentsGenericCapability;
  acp: DotAgentsGenericCapability;
  project: DotAgentsGenericCapability;
  projects: DotAgentsGenericCapability;
  notifications: DotAgentsGenericCapability;
  models: DotAgentsGenericCapability;
  commands: DotAgentsGenericCapability;
  remote_admin: DotAgentsGenericCapability;
  steps: DotAgentsGenericCapability;
  delegation: DotAgentsGenericCapability;
  user_hooks: DotAgentsGenericCapability;
  user_settings: {
    get(): Promise<unknown>;
    update(patch: Record<string, unknown>): Promise<unknown>;
    setupStatus(): Promise<unknown>;
  };
  hooks: DotAgentsGenericCapability;
  memory_engine: DotAgentsGenericCapability;
  goals: DotAgentsGenericCapability;
  conversation_processing: DotAgentsConversationProcessingCapability;
  triggers: DotAgentsGenericCapability;
  trigger_packs?: DotAgentsTriggerPacksCapability;
  evals: DotAgentsEvalsCapability;
  skills_admin: DotAgentsGenericCapability;
  mcps: DotAgentsGenericCapability;
  schedule: DotAgentsGenericCapability;
  secrets_status: DotAgentsGenericCapability;
  hook_packs: DotAgentsGenericCapability;
}

export type DotAgentsHostCapabilityName = keyof DotAgentsHostCapabilityMap;

export type PickHostCapabilities<TCaps extends readonly DotAgentsHostCapabilityName[]> = [TCaps[number]] extends [never]
  ? Record<string, never>
  : { readonly [K in TCaps[number]]: DotAgentsHostCapabilityMap[K] };

// biome-ignore-end lint/style/useNamingConvention: Host capability keys match portable DotAgents snake_case identifiers.
