import type { HandoffPieceId, HandoffTopologyId, HandoffTopologySummary } from '@/shared/models/handoff.schema';
import type { HandoffCapabilityVector } from '../contracts/handoff-cognition.port';

interface TopologyDescriptor {
  readonly id: HandoffTopologyId;
  readonly label: string;
  readonly description: string;
  readonly primaryRole: HandoffTopologySummary['primaryRole'];
}

const TOPOLOGY_DESCRIPTOR_LIST: readonly TopologyDescriptor[] = [
  {
    id: 'unconfigured',
    label: 'Unconfigured',
    description: 'No cognitive model slot is active for Handoff. Configure Decisions, LLM, Image, or Live in Console › Models › Padrões.',
    primaryRole: 'none',
  },
  {
    id: 'decisions_only',
    label: 'Decisions S1 (Ultrafast AX)',
    description: 'System 1 Decisions drives the Accessibility tree directly in 1 RTT for rapid clicks, shortcuts, and literal dictated text.',
    primaryRole: 'decisions',
  },
  {
    id: 'llm_only',
    label: 'LLM AX Planner',
    description: 'Language model plans micro-batches over structured Accessibility elements, OCR blocks, and app playbooks.',
    primaryRole: 'llm',
  },
  {
    id: 'image_only',
    label: 'Visual VLM Driver',
    description: 'Vision language model interprets live screenshots, user ink marks, and OCR blocks to act by visual grounding.',
    primaryRole: 'image',
  },
  {
    id: 'live_only',
    label: 'Live Omni Stream',
    description: 'Any-to-any multimodal model handles perception, dialogue, and desktop tool calls in one unified stream.',
    primaryRole: 'live',
  },
  {
    id: 'decisions_llm',
    label: 'Dual-Process (Decisions S1 + LLM)',
    description: 'Decisions handles fast AX navigation and verification while LLM steps in for multi-step planning and free-form composition.',
    primaryRole: 'decisions',
  },
  {
    id: 'decisions_image',
    label: 'Decisions S1 + Visual Escalation',
    description: 'Decisions drives Accessibility controls first and escalates to Image VLM on canvas, PDF, or visually dense targets.',
    primaryRole: 'decisions',
  },
  {
    id: 'image_llm',
    label: 'LLM Planner + Visual Grounder',
    description: 'LLM plans desktop workflows while Image VLM performs high-precision visual coordinate grounding.',
    primaryRole: 'llm',
  },
  {
    id: 'decisions_image_llm',
    label: 'Tri-Modal Canonical (Decisions + Image + LLM)',
    description: 'Decisions steers fast AX steps, LLM handles complex reasoning/text, and Image grounds visual-only UI elements.',
    primaryRole: 'decisions',
  },
  {
    id: 'live_decisions',
    label: 'Live + Decisions S1 Co-Processor',
    description: 'Live model drives real-time perception while Decisions snaps clicks to exact AX nodes and screens for injection/risk.',
    primaryRole: 'live',
  },
  {
    id: 'live_image',
    label: 'Live + Visual Zoom Grounder',
    description: 'Live model leads real-time interaction with Image VLM providing 4K crop visual grounding on demand.',
    primaryRole: 'live',
  },
  {
    id: 'live_llm',
    label: 'Live + LLM Deep Planner',
    description: 'Live model manages real-time streaming while LLM handles structured long-form drafting and multi-step planning.',
    primaryRole: 'live',
  },
  {
    id: 'full_adaptive',
    label: 'Full Adaptive (Live + Co-Processors)',
    description: 'Live stream leads with Decisions S1 AX precision/guardrails, Image VLM detail zoom, and LLM deep planning.',
    primaryRole: 'live',
  },
];

const TOPOLOGY_DESCRIPTOR_MAP = new Map<HandoffTopologyId, TopologyDescriptor>(TOPOLOGY_DESCRIPTOR_LIST.map((item) => [item.id, item]));

function selectLiveTopologyId(decisions: boolean, image: boolean, llm: boolean): HandoffTopologyId {
  const coprocessorCount = Number(decisions) + Number(image) + Number(llm);
  if (coprocessorCount === 0) return 'live_only';
  if (coprocessorCount >= 2) return 'full_adaptive';
  if (decisions) return 'live_decisions';
  return image ? 'live_image' : 'live_llm';
}

function selectCanonicalTopologyId(decisions: boolean, image: boolean, llm: boolean): HandoffTopologyId {
  const key = `${Number(decisions)}${Number(image)}${Number(llm)}`;
  const table: Record<string, HandoffTopologyId> = {
    '111': 'decisions_image_llm',
    '101': 'decisions_llm',
    '110': 'decisions_image',
    '011': 'image_llm',
    '100': 'decisions_only',
    '001': 'llm_only',
    '010': 'image_only',
  };
  return table[key] ?? 'unconfigured';
}

function selectTopologyId(vector: HandoffCapabilityVector): HandoffTopologyId {
  return vector.live ? selectLiveTopologyId(vector.decisions, vector.image, vector.llm) : selectCanonicalTopologyId(vector.decisions, vector.image, vector.llm);
}

function collectActivePieces(vector: HandoffCapabilityVector): HandoffPieceId[] {
  const ordered: readonly HandoffPieceId[] = ['live', 'decisions', 'llm', 'image', 'voiceStt', 'voiceTts'];
  return ordered.filter((piece) => vector[piece]);
}

function buildWarnings(topologyId: HandoffTopologyId, vector: HandoffCapabilityVector): string[] {
  const warnings: string[] = [];
  if (topologyId === 'unconfigured') {
    warnings.push('No cognitive model is active. Configure at least one slot (Decisions, LLM, Image, or Live) in Console › Models › Padrões.');
  }
  if (topologyId === 'decisions_only') {
    warnings.push('Decisions-only mode handles rapid AX clicks and dictated text, but cannot draft free-form prose without an LLM slot.');
  }
  if (topologyId === 'llm_only') {
    warnings.push('No Image or Live visual model is configured; canvas and PDF surfaces rely on Accessibility metadata and OCR.');
  }
  if (vector.live && vector.liveProtocol === 'omni_http') {
    warnings.push('Live slot uses turn-based HTTP omni transport rather than full-duplex WebSocket streaming.');
  }
  return warnings;
}

export function composeHandoffTopology(vector: HandoffCapabilityVector): HandoffTopologySummary {
  const topologyId = selectTopologyId(vector);
  const descriptor = TOPOLOGY_DESCRIPTOR_MAP.get(topologyId) ?? TOPOLOGY_DESCRIPTOR_LIST[0];
  const liveProtocol = vector.live ? (vector.liveProtocol ?? null) : null;
  const supportsLiveStreaming = vector.live && liveProtocol !== 'omni_http';

  return {
    topologyId,
    ready: topologyId !== 'unconfigured',
    label: descriptor.label,
    description: descriptor.description,
    activePieces: collectActivePieces(vector),
    primaryRole: descriptor.primaryRole,
    supportsFreeTextGeneration: vector.llm || vector.image || vector.live,
    supportsVisualGrounding: vector.image || vector.live,
    supportsLiveStreaming,
    supportsVoiceInput: vector.voiceStt || vector.live,
    supportsVoiceOutput: vector.voiceTts || vector.live,
    liveProtocol,
    warnings: buildWarnings(topologyId, vector),
  };
}

export function computeDegradedVector(vector: HandoffCapabilityVector, failedPiece: HandoffPieceId): HandoffCapabilityVector {
  return {
    ...vector,
    [failedPiece]: false,
    ...(failedPiece === 'live' ? { liveProtocol: null } : {}),
  };
}

export function recomposeAfterFailure(
  vector: HandoffCapabilityVector,
  failedPiece: HandoffPieceId,
): { vector: HandoffCapabilityVector; summary: HandoffTopologySummary } {
  const nextVector = computeDegradedVector(vector, failedPiece);
  return {
    vector: nextVector,
    summary: composeHandoffTopology(nextVector),
  };
}
