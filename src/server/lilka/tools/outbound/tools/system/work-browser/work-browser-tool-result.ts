export type WorkBrowserToolFailure = {
  error: string;
  code: string;
  hint?: string;
};

export function workBrowserBridgeUnavailable(): WorkBrowserToolFailure {
  return {
    error: 'Work Browser bridge is unavailable',
    code: 'bridge_unavailable',
    hint: 'Open Lilka desktop, load a project workspace, and open the Work Browser panel at least once.',
  };
}

function readErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return undefined;
}

export function wrapWorkBrowserError(error: unknown): WorkBrowserToolFailure {
  const codeFromProperty = readErrorCode(error);
  if (error instanceof Error) {
    const match = error.message.match(/\[(?<code>[a-z_]+)\]/);
    const code = codeFromProperty ?? match?.groups?.code ?? 'execution_failed';
    if (code === 'bridge_unavailable') {
      return workBrowserBridgeUnavailable();
    }
    return {
      error: error.message.replace(/^\[[a-z_]+\]\s*/, ''),
      code,
    };
  }
  if (codeFromProperty === 'bridge_unavailable') {
    return workBrowserBridgeUnavailable();
  }
  return { error: String(error), code: codeFromProperty ?? 'execution_failed' };
}
