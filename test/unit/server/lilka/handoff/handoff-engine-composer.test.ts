import { describe, expect, it } from 'bun:test';
import type { HandoffCapabilityVector } from '@/server/lilka/handoff/domain/contracts/handoff-cognition.port';
import { composeHandoffTopology, computeDegradedVector, recomposeAfterFailure } from '@/server/lilka/handoff/domain/engine/handoff-engine-composer';
import type { HandoffTopologyId } from '@/shared/models/handoff.schema';

const BASE_VECTOR: HandoffCapabilityVector = {
  llm: false,
  image: false,
  decisions: false,
  voiceStt: false,
  voiceTts: false,
  live: false,
  liveProtocol: null,
};

describe('HandoffEngineComposer', () => {
  const cases: Array<{
    name: string;
    patch: Partial<HandoffCapabilityVector>;
    expectedId: HandoffTopologyId;
    expectedReady: boolean;
    expectedPrimary: 'none' | 'decisions' | 'llm' | 'image' | 'live';
  }> = [
    { name: 'unconfigured', patch: {}, expectedId: 'unconfigured', expectedReady: false, expectedPrimary: 'none' },
    { name: 'decisions_only', patch: { decisions: true }, expectedId: 'decisions_only', expectedReady: true, expectedPrimary: 'decisions' },
    { name: 'llm_only', patch: { llm: true }, expectedId: 'llm_only', expectedReady: true, expectedPrimary: 'llm' },
    { name: 'image_only', patch: { image: true }, expectedId: 'image_only', expectedReady: true, expectedPrimary: 'image' },
    { name: 'live_only', patch: { live: true, liveProtocol: 'gemini_live_ws' }, expectedId: 'live_only', expectedReady: true, expectedPrimary: 'live' },
    { name: 'decisions_llm', patch: { decisions: true, llm: true }, expectedId: 'decisions_llm', expectedReady: true, expectedPrimary: 'decisions' },
    { name: 'decisions_image', patch: { decisions: true, image: true }, expectedId: 'decisions_image', expectedReady: true, expectedPrimary: 'decisions' },
    { name: 'image_llm', patch: { image: true, llm: true }, expectedId: 'image_llm', expectedReady: true, expectedPrimary: 'llm' },
    {
      name: 'decisions_image_llm',
      patch: { decisions: true, image: true, llm: true },
      expectedId: 'decisions_image_llm',
      expectedReady: true,
      expectedPrimary: 'decisions',
    },
    {
      name: 'live_decisions',
      patch: { live: true, decisions: true, liveProtocol: 'gemini_live_ws' },
      expectedId: 'live_decisions',
      expectedReady: true,
      expectedPrimary: 'live',
    },
    {
      name: 'live_image',
      patch: { live: true, image: true, liveProtocol: 'openai_realtime_ws' },
      expectedId: 'live_image',
      expectedReady: true,
      expectedPrimary: 'live',
    },
    {
      name: 'live_llm',
      patch: { live: true, llm: true, liveProtocol: 'omni_ws' },
      expectedId: 'live_llm',
      expectedReady: true,
      expectedPrimary: 'live',
    },
    {
      name: 'full_adaptive (live + decisions + image + llm)',
      patch: { live: true, decisions: true, image: true, llm: true, voiceStt: true, voiceTts: true, liveProtocol: 'gemini_live_ws' },
      expectedId: 'full_adaptive',
      expectedReady: true,
      expectedPrimary: 'live',
    },
  ];

  for (const testCase of cases) {
    it(`composes topology "${testCase.name}" deterministically`, () => {
      const summary = composeHandoffTopology({ ...BASE_VECTOR, ...testCase.patch });
      expect(summary.topologyId).toBe(testCase.expectedId);
      expect(summary.ready).toBe(testCase.expectedReady);
      expect(summary.primaryRole).toBe(testCase.expectedPrimary);
    });
  }

  it('reports capability flags and warnings accurately for decisions_only and omni_http', () => {
    const decisionsOnly = composeHandoffTopology({ ...BASE_VECTOR, decisions: true });
    expect(decisionsOnly.supportsFreeTextGeneration).toBe(false);
    expect(decisionsOnly.supportsVisualGrounding).toBe(false);
    expect(decisionsOnly.warnings.length).toBeGreaterThan(0);

    const omniHttp = composeHandoffTopology({ ...BASE_VECTOR, live: true, liveProtocol: 'omni_http' });
    expect(omniHttp.topologyId).toBe('live_only');
    expect(omniHttp.supportsLiveStreaming).toBe(false);
    expect(omniHttp.liveProtocol).toBe('omni_http');
    expect(omniHttp.warnings.some((w) => w.includes('HTTP omni'))).toBe(true);
  });

  it('degrades smoothly step-by-step when pieces fail at runtime', () => {
    const full: HandoffCapabilityVector = {
      live: true,
      decisions: true,
      image: true,
      llm: true,
      voiceStt: true,
      voiceTts: true,
      liveProtocol: 'gemini_live_ws',
    };

    const step1 = recomposeAfterFailure(full, 'live');
    expect(step1.vector.live).toBe(false);
    expect(step1.vector.liveProtocol).toBeNull();
    expect(step1.summary.topologyId).toBe('decisions_image_llm');

    const step2 = recomposeAfterFailure(step1.vector, 'decisions');
    expect(step2.summary.topologyId).toBe('image_llm');

    const step3 = recomposeAfterFailure(step2.vector, 'image');
    expect(step3.summary.topologyId).toBe('llm_only');

    const step4 = recomposeAfterFailure(step3.vector, 'llm');
    expect(step4.summary.topologyId).toBe('unconfigured');
    expect(step4.summary.ready).toBe(false);

    const degradedDirect = computeDegradedVector({ ...BASE_VECTOR, live: true, decisions: true, liveProtocol: 'gemini_live_ws' }, 'live');
    expect(composeHandoffTopology(degradedDirect).topologyId).toBe('decisions_only');
  });
});
