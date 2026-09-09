import { t as uiText } from '@/client/lilka/i18n';
import type { StreamingPhase } from './streaming-phase';

export const DEFAULT_STREAMING_STATUS_PROMPTS: Record<string, string> = {
  connecting: [
    uiText('components.preparing.context.121502'),
    uiText('components.connecting.to.the.model.0f4fc2'),
    uiText('components.organizing.the.conversation.da2e6e'),
  ].join('\n'),
  compacting: [
    uiText('components.compressing.context.0cfb5e'),
    uiText('components.summarizing.the.history.122cf5'),
    uiText('components.making.room.to.continue.b4477d'),
  ].join('\n'),
  reasoning: [
    uiText('components.analyzing.the.request.f4ac03'),
    uiText('components.connecting.the.dots.db3bfb'),
    uiText('components.thinking.through.the.details.8ca8d3'),
  ].join('\n'),
  toolCalling: [uiText('components.running.tool.5d1e12'), uiText('components.querying.tool.2275a7'), uiText('components.working.with.tool.f8ef1a')].join('\n'),
  generating: [
    uiText('components.building.the.response.2a0ea2'),
    uiText('components.organizing.ideas.c189e2'),
    uiText('components.finalizing.the.response.5ed67d'),
  ].join('\n'),
  awaitingUser: [
    uiText('components.awaiting.your.response.a7622a'),
    uiText('components.the.agent.needs.you.to.make.a.choice.46a1bb'),
    uiText('components.confirm.an.option.to.continue.58b8ee'),
  ].join('\n'),
};

const promptKeyByPhase: Record<StreamingPhase, string> = {
  connecting: 'connecting',
  compacting: 'compacting',
  reasoning: 'reasoning',
  'tool-calling': 'toolCalling',
  generating: 'generating',
  'awaiting-user': 'awaitingUser',
};

export function resolveStreamingStatusPhrases(phase: StreamingPhase, prompts?: Record<string, string>, toolName?: string): string[] {
  const promptKey = promptKeyByPhase[phase];
  const configured = prompts?.[promptKey];
  const source = configured === undefined ? DEFAULT_STREAMING_STATUS_PROMPTS[promptKey] : configured;
  const phrases = source
    .split('\n')
    .map((phrase) => phrase.trim())
    .filter(Boolean);
  const fallback = DEFAULT_STREAMING_STATUS_PROMPTS[promptKey].split('\n')[0];

  return (phrases.length > 0 ? phrases : [fallback]).map((phrase) => phrase.replaceAll('{tool}', toolName?.trim() || uiText('components.a.tool.41c319')));
}
