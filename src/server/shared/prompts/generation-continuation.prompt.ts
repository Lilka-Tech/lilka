export type GenerationContinuationReason = 'cancelled' | 'failed';

export function buildGenerationContinuationPrompt(reason: GenerationContinuationReason): string {
  if (reason === 'cancelled') {
    return [
      'The user paused your previous response before it finished.',
      'Continue directly from where you stopped without repeating already written text or re-running tools that already completed successfully.',
      'Finish completing the request seamlessly.',
    ].join('\n');
  }
  return [
    'Your previous response was interrupted by an error before it finished.',
    'Continue directly from where you stopped without repeating already written text or re-running tools that already completed successfully.',
    'If a tool call was interrupted before producing a result, re-run only what is still needed and finish completing the request seamlessly.',
  ].join('\n');
}
