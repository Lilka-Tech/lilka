import { AGENT_NODE_H, AGENT_NODE_W } from '@/client/lilka/components/molecules/AgentNode';
import { TERMINAL_NODE_H, TERMINAL_NODE_W } from '@/client/lilka/components/molecules/TerminalNode';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';

export interface NodePosition {
  x: number;
  y: number;
}

export interface FlowEdge {
  from: string;
  to: string;
}

export interface ParallelGroup {
  parentId: string;
  childIds: string[];
  bbox: { x: number; y: number; w: number; h: number };
}

export interface FlowLayout {
  positions: Record<string, NodePosition>;
  edges: FlowEdge[];
  parallelGroups: ParallelGroup[];
  syntheticStart: NodePosition;
  syntheticEnd: NodePosition;
}

/** Synthetic node ids — never collide with backend uuids. */
export const SYNTHETIC_START_ID = '__start__';
export const SYNTHETIC_END_ID = '__end__';

const STEP_X_GAP = 220;
const ROW_Y = 220;
const PARALLEL_ROW_GAP = 24;
const PARALLEL_PAD = 16;

/** Deterministic OKLCH palette (8 hues) — good contrast on light/dark. */
const AGENT_PALETTE = [
  'oklch(0.62 0.16 30)',
  'oklch(0.62 0.16 75)',
  'oklch(0.62 0.16 130)',
  'oklch(0.6 0.14 175)',
  'oklch(0.6 0.16 230)',
  'oklch(0.58 0.18 280)',
  'oklch(0.62 0.18 320)',
  'oklch(0.6 0.16 0)',
] as const;

/** djb2-ish hash so the same agentId always maps to the same swatch. */
function hashString(value: string): number {
  let h = 5381;
  for (let i = 0; i < value.length; i++) {
    h = ((h << 5) + h + value.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function pickAgentColor(agentId: string | null | undefined): string {
  if (!agentId) return AGENT_PALETTE[0];
  return AGENT_PALETTE[hashString(agentId) % AGENT_PALETTE.length];
}

export function pickAgentAvatar(name: string | null | undefined): string {
  if (!name) return '?';
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

/**
 * Sorts top-level steps by `order`, grouping each parent's children together
 * (children inherit the parent's order so the rendering stays deterministic).
 */
function sortByOrder<T extends { order: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

/**
 * Pure layout pass. Splits steps into top-level (no parentId) and grouped
 * (siblings under a parentId), then walks left-to-right placing each top-level
 * step at a fixed X gap. Parallel groups stack their branches vertically and
 * receive a bounding box used to render the dashed container.
 */
export function autoLayout(steps: StepResponse[]): FlowLayout {
  const positions: Record<string, NodePosition> = {};
  const edges: FlowEdge[] = [];
  const parallelGroups: ParallelGroup[] = [];

  const startX = 80;
  const syntheticStart: NodePosition = { x: startX, y: ROW_Y + (AGENT_NODE_H - TERMINAL_NODE_H) / 2 };

  const topLevel = sortByOrder(steps.filter((s) => !s.parentId));
  const grouped = new Map<string, StepResponse[]>();
  for (const step of steps) {
    if (!step.parentId) continue;
    const arr = grouped.get(step.parentId) ?? [];
    arr.push(step);
    grouped.set(step.parentId, arr);
  }

  let cursorX = startX + TERMINAL_NODE_W + 80;

  for (const step of topLevel) {
    positions[step.id] = { x: cursorX, y: ROW_Y };

    const children = sortByOrder(grouped.get(step.id) ?? []);
    if (children.length > 0) {
      // Stack branches directly below the parent step so the parallel work is
      // visually attached to the step that fans it out.
      const groupX = cursorX;
      const totalH = children.length * AGENT_NODE_H + (children.length - 1) * PARALLEL_ROW_GAP;
      const groupY = ROW_Y + AGENT_NODE_H + PARALLEL_ROW_GAP;
      const childIds: string[] = [];
      children.forEach((child, i) => {
        const childPos: NodePosition = {
          x: groupX,
          y: groupY + i * (AGENT_NODE_H + PARALLEL_ROW_GAP),
        };
        positions[child.id] = childPos;
        childIds.push(child.id);
        edges.push({ from: step.id, to: child.id });
      });
      parallelGroups.push({
        parentId: step.id,
        childIds,
        bbox: {
          x: groupX - PARALLEL_PAD,
          y: groupY - PARALLEL_PAD,
          w: AGENT_NODE_W + PARALLEL_PAD * 2,
          h: totalH + PARALLEL_PAD * 2,
        },
      });
      cursorX += STEP_X_GAP + PARALLEL_PAD * 2;
    } else {
      cursorX += STEP_X_GAP;
    }
  }

  // Connect steps left-to-right, accounting for parallel fan-in.
  for (let i = 0; i < topLevel.length - 1; i++) {
    const current = topLevel[i];
    const next = topLevel[i + 1];
    const children = grouped.get(current.id) ?? [];
    if (children.length > 0) {
      for (const child of children) {
        edges.push({ from: child.id, to: next.id });
      }
    } else {
      edges.push({ from: current.id, to: next.id });
    }
  }

  // Synthetic START → first top-level (or directly to END if no steps).
  const syntheticEndX = cursorX;
  const syntheticEnd: NodePosition = { x: syntheticEndX, y: syntheticStart.y };

  if (topLevel.length === 0) {
    edges.push({ from: SYNTHETIC_START_ID, to: SYNTHETIC_END_ID });
  } else {
    edges.push({ from: SYNTHETIC_START_ID, to: topLevel[0].id });
    const last = topLevel[topLevel.length - 1];
    const lastChildren = grouped.get(last.id) ?? [];
    if (lastChildren.length > 0) {
      for (const child of lastChildren) {
        edges.push({ from: child.id, to: SYNTHETIC_END_ID });
      }
    } else {
      edges.push({ from: last.id, to: SYNTHETIC_END_ID });
    }
  }

  return { positions, edges, parallelGroups, syntheticStart, syntheticEnd };
}

/** Returns the visual bounding box of a node id for edge port math. */
export function getNodeBox(nodeId: string): { w: number; h: number } {
  if (nodeId === SYNTHETIC_START_ID || nodeId === SYNTHETIC_END_ID) {
    return { w: TERMINAL_NODE_W, h: TERMINAL_NODE_H };
  }
  return { w: AGENT_NODE_W, h: AGENT_NODE_H };
}

/** Total canvas size (width / height) given a layout — used by zoom/minimap. */
export function layoutBounds(layout: FlowLayout): { w: number; h: number } {
  let maxX = layout.syntheticEnd.x + TERMINAL_NODE_W + 80;
  let maxY = ROW_Y + AGENT_NODE_H + 60;
  for (const pos of Object.values(layout.positions)) {
    maxX = Math.max(maxX, pos.x + AGENT_NODE_W + 80);
    maxY = Math.max(maxY, pos.y + AGENT_NODE_H + 60);
  }
  for (const group of layout.parallelGroups) {
    maxY = Math.max(maxY, group.bbox.y + group.bbox.h + 60);
  }
  return { w: Math.max(maxX, 600), h: Math.max(maxY, 360) };
}
