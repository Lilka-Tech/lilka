import { createHash } from 'node:crypto';
/** Test-only ACP protocol scripts. No implicit successful response. */
export const ACP_READINESS_PROMPT = 'Connection test. Reply only OK. Do not inspect files or run commands.';
export function isExactReadinessPrompt(text) {
  return matchesAcpTurn({ expectedUserMessage: ACP_READINESS_PROMPT }, text);
}
export function validateAcpScenario(value) {
  if (value?.readinessProbe !== undefined && (!value.readinessProbe || value.readinessProbe.maxPrompts !== 1))
    throw Error('ACP_FIXTURE_EXACT_READINESS_POLICY_REQUIRED');
  if (!value || value.version !== 1 || typeof value.id !== 'string' || !value.id || !Array.isArray(value.turns) || value.turns.length === 0)
    throw new Error('ACP_FIXTURE_INVALID_SCENARIO');
  if (!['cooperative', 'ignore-term', 'descendant'].includes(value.mode ?? 'cooperative')) throw new Error('ACP_FIXTURE_INVALID_MODE');
  if (value.lifetimeProfile !== undefined && !['warm-ttl', 'setup-deadline', 'capacity-cancel', 'native-pressure-replay'].includes(value.lifetimeProfile))
    throw Error('ACP_FIXTURE_INVALID_LIFETIME_PROFILE');
  if (
    !Number.isSafeInteger(value.watchdogMs) ||
    value.watchdogMs < 100 ||
    value.watchdogMs >
      (value.lifetimeProfile === 'native-pressure-replay'
        ? 600000
        : value.lifetimeProfile === 'warm-ttl'
          ? 150000
          : value.lifetimeProfile === 'setup-deadline'
            ? 90000
            : value.lifetimeProfile === 'capacity-cancel'
              ? 120000
              : 60000)
  )
    throw new Error('ACP_FIXTURE_WATCHDOG_REQUIRED');
  for (const turn of value.turns) {
    if (
      !Array.isArray(turn.steps) ||
      (turn.expectedText !== undefined && typeof turn.expectedText !== 'string') ||
      (turn.expectedUserMessage !== undefined && typeof turn.expectedUserMessage !== 'string')
    )
      throw new Error('ACP_FIXTURE_INVALID_TURN');
    for (const step of turn.steps) {
      if (step.type === 'human-question' && step.responseMode !== undefined) {
        if (
          step.responseMode !== 'cancel-and-session-cancel' ||
          JSON.stringify(step.expectedResult) !== JSON.stringify({ action: 'cancel' }) ||
          !Number.isSafeInteger(step.cancelTimeoutMs) ||
          step.cancelTimeoutMs < 100 ||
          step.cancelTimeoutMs > 5000
        )
          throw Error('ACP_FIXTURE_EXACT_HUMAN_CANCEL_REQUIRED');
      }

      if (!['text', 'reasoning', 'tool', 'tool-update', 'wait', 'barrier', 'effect-script', 'mcp-call', 'human-question', 'prompt-error'].includes(step.type))
        throw new Error('ACP_FIXTURE_INVALID_STEP');
      if (
        step.type === 'mcp-call' &&
        (!['lilka-workspace', 'lilka-orchestration'].includes(step.serverName) ||
          typeof step.name !== 'string' ||
          step.name.length > 128 ||
          !step.args ||
          typeof step.args !== 'object' ||
          Buffer.byteLength(JSON.stringify(step.args)) > 65536 ||
          (step.expectedError &&
            (!Number.isSafeInteger(step.expectedError.code) || typeof step.expectedError.message !== 'string' || step.expectedError.message.length > 1024)))
      )
        throw Error('ACP_FIXTURE_INVALID_MCP_CALL');
      if (step.type === 'mcp-call' && step.schemaAssertion) {
        const proof = step.schemaAssertion,
          ids = [proof.includedTargetIds, proof.excludedTargetIds];
        if (
          typeof proof.expectedValid !== 'boolean' ||
          !proof.validArguments ||
          typeof proof.validArguments !== 'object' ||
          Array.isArray(proof.validArguments) ||
          Buffer.byteLength(JSON.stringify(proof.validArguments)) > 65536 ||
          ids.some(
            (list) =>
              !Array.isArray(list) ||
              !list.length ||
              list.length > 16 ||
              new Set(list).size !== list.length ||
              list.some((id) => typeof id !== 'string' || !id.length || id.length > 128),
          ) ||
          proof.includedTargetIds.some((id) => proof.excludedTargetIds.includes(id))
        )
          throw Error('ACP_FIXTURE_MCP_SCHEMA_ASSERTION_INVALID');
      }
      if (step.type === 'mcp-call') {
        const positive = step.expectedJson !== undefined,
          negative = step.expectedError !== undefined;
        if (
          positive === negative ||
          (positive &&
            (!step.expectedJson ||
              typeof step.expectedJson !== 'object' ||
              Array.isArray(step.expectedJson) ||
              Object.keys(step.expectedJson).length === 0 ||
              Buffer.byteLength(JSON.stringify(step.expectedJson)) > 65536))
        )
          throw Error('ACP_FIXTURE_MCP_EXACT_EXPECTATION_REQUIRED');
      }

      if (step.type === 'prompt-error' && (!Number.isSafeInteger(step.code) || typeof step.message !== 'string' || Buffer.byteLength(step.message) > 1024))
        throw Error('ACP_FIXTURE_INVALID_PROMPT_ERROR');
      if (['text', 'reasoning'].includes(step.type) && typeof step.text !== 'string') throw new Error('ACP_FIXTURE_INVALID_TEXT');
      if (step.type.startsWith('tool') && (typeof step.id !== 'string' || !step.id)) throw new Error('ACP_FIXTURE_TOOL_ID_REQUIRED');
      if (
        step.type === 'effect-script' &&
        (!/^\//.test(step.entry ?? '') ||
          !/^\//.test(step.privateRoot ?? '') ||
          !/^[a-f0-9]{64}$/.test(step.sha256 ?? '') ||
          !Array.isArray(step.args) ||
          step.args.length > 8 ||
          step.args.some((arg) => typeof arg !== 'string' || Buffer.byteLength(arg) > 8192) ||
          (step.expectStdout !== undefined && (typeof step.expectStdout !== 'string' || Buffer.byteLength(step.expectStdout) > 1024)) ||
          Buffer.byteLength(JSON.stringify(step)) > 65536)
      )
        throw Error('ACP_FIXTURE_INVALID_EFFECT_SCRIPT');
      if (step.type === 'wait' && (!Number.isSafeInteger(step.ms) || step.ms < 0 || step.ms > value.watchdogMs)) throw new Error('ACP_FIXTURE_INVALID_WAIT');
      if (step.type === 'barrier' && (typeof step.name !== 'string' || !step.name)) throw new Error('ACP_FIXTURE_INVALID_BARRIER');
    }
  }
  if (value.turnSelection !== undefined && value.turnSelection !== 'prompt-matched') throw new Error('ACP_FIXTURE_INVALID_TURN_SELECTION');
  if (value.turnSelection === 'prompt-matched' && value.turns.some((turn) => turn.expectedText === undefined && turn.expectedUserMessage === undefined))
    throw new Error('ACP_MATCHED_TURN_REQUIRES_ORACLE');
  if (
    value.lifecycle !== undefined &&
    (!Array.isArray(value.lifecycle) ||
      value.lifecycle.length > 32 ||
      value.lifecycle.some(
        (action) =>
          !['initialize', 'authenticate', 'session/new'].includes(action.method) ||
          (action.delayMs !== undefined && (!Number.isSafeInteger(action.delayMs) || action.delayMs < 0 || action.delayMs > 60000)) ||
          (action.error &&
            (!Number.isSafeInteger(action.error.code) || typeof action.error.message !== 'string' || Buffer.byteLength(action.error.message) > 1024)) ||
          (action.barrier !== undefined && (typeof action.barrier !== 'string' || action.barrier.length > 128)),
      ))
  )
    throw new Error('ACP_FIXTURE_LIFECYCLE_SCRIPT');
  if (value.auth !== undefined && value.auth.methodId !== 'fixture_login') throw new Error('ACP_FIXTURE_AUTH_METHOD');
  if (value.stderrStream !== undefined) {
    const w = value.stderrStream;
    if (
      !Number.isSafeInteger(w.frames) ||
      w.frames < 1 ||
      w.frames > 2048 ||
      !Number.isSafeInteger(w.intervalMs) ||
      w.intervalMs < 1 ||
      w.intervalMs > 100 ||
      w.frames * w.intervalMs > 30000
    )
      throw new Error('ACP_FIXTURE_STDERR_STREAM_LIMIT');
  }
  for (const turn of value.turns)
    for (const step of turn.steps)
      if (
        step.type === 'human-question' &&
        (typeof step.id !== 'string' ||
          step.id.length > 128 ||
          !step.params ||
          typeof step.params !== 'object' ||
          Buffer.byteLength(JSON.stringify(step)) > 8192)
      )
        throw new Error('ACP_FIXTURE_HUMAN_QUESTION');
  const stderrBytes = value.stderrBytes ?? 0;
  if (!Number.isSafeInteger(stderrBytes) || stderrBytes < 0 || stderrBytes > 1024 * 1024) throw new Error('ACP_FIXTURE_STDERR_LIMIT');
  return { ...value, mode: value.mode ?? 'cooperative', stderrBytes };
}

/** Independent wire-envelope oracle; does not import the product prompt builder. */
export function matchesAcpTurn(turn, text) {
  if (!turn || (turn.expectedText !== undefined && text !== turn.expectedText)) return false;
  if (turn.expectedUserMessage === undefined) return true;
  // Anchor the final current-message block, allowing literal tags inside JSON strings.
  const start = text.lastIndexOf('\n<messages>\n');
  const body = text.startsWith('<messages>\n') ? text.slice(11) : start >= 0 ? text.slice(start + 12) : null;
  if (body === null || !body.endsWith('\n</messages>')) return false;
  try {
    const messages = JSON.parse(body.slice(0, -12));
    return Array.isArray(messages) && messages.length === 1 && messages[0]?.role === 'user' && messages[0]?.content === turn.expectedUserMessage;
  } catch {
    return false;
  }
}

/** Bounded diagnostic for synthetic test traffic; never logs a whole context envelope. */
export function inspectRejectedAcpPrompt(text) {
  const suffix = text.slice(-4096);
  const markers = [...text.matchAll(/<messages>/g)].map((match) => match.index);
  return {
    sha256: createHash('sha256').update(text).digest('hex'),
    utf8Bytes: Buffer.byteLength(text),
    suffix,
    suffixTruncated: text.length > suffix.length,
    messagesMarkerCount: markers.length,
  };
}
