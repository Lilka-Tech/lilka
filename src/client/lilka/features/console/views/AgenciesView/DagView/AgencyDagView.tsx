import type { CSSProperties, DragEvent, PointerEvent as ReactPointerEvent, WheelEvent } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';
import { getFlowVisibleSteps } from '../agency-flow-visibility';
import { ExecutionCard, MONITOR_TASK_GAP, MONITOR_TASK_LIST_HEIGHT, type RunColumnData, type StepExecutionCardData } from '../RunColumn';

export interface AgencyDagViewProps {
  steps: StepResponse[];
  agents: AgentResponse[];
  agencies: AgencyResponse[];
  mode?: 'edit' | 'monitor';
  columns?: RunColumnData[];
  onOpenExecution?: (execution: StepExecutionCardData) => void;
  activeStepId?: string | null;
  entryStepId?: string | null;
  onStepClick?: (stepId: string | null) => void;
  onAddStep?: () => void;
  onConnect?: (sourceId: string, targetId: string) => void;
  onDisconnect?: (sourceId: string, targetId: string) => void;
  onUpdateStep?: (
    id: string,
    data: {
      name: string;
      description: string;
      agentId: string | null;
      subAgencyId: string | null;
      parallelTasks?: Array<{
        id?: string;
        name: string;
        description: string;
        agentId: string;
        maxRetries: number;
      }>;
      maxRetries: number;
      curationStage?: StepResponse['curationStage'];
    },
  ) => void;
  onDeleteStep?: (id: string) => void;
  onSetEntryStep?: (id: string) => void;
  isSaving?: boolean;
  invalidAggregatorStepIds?: ReadonlySet<string>;
}

export interface FlowNode {
  step: StepResponse;
  layer: number;
  x: number;
  y: number;
  expanded: boolean;
  width: number;
  height: number;
}
interface FlowEdge {
  source: FlowNode;
  target: FlowNode;
  sourceIndex: number;
  sourceCount: number;
  targetIndex: number;
  targetCount: number;
  lane: number;
}
type ParallelTaskDraft = {
  id?: string;
  name: string;
  description: string;
  agentId: string;
  maxRetries: number;
};
const COMPACT_WIDTH = 224;
const COMPACT_HEIGHT = 92;
const MONITOR_HEADER_HEIGHT = 80;
const MONITOR_WIDTH = 280;
const MONITOR_NODE_HEIGHT = MONITOR_HEADER_HEIGHT + MONITOR_TASK_LIST_HEIGHT;
const COLUMN_GAP = 76;
const ROW_GAP = 32;
const TOP = 48;
const LEFT = 48;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 1.4;

function connectorY(node: FlowNode): number {
  return node.y + node.height / 2;
}

function isTerminal(step: StepResponse): boolean {
  return step.stepKind === 'final' || step.stepKind === 'fail';
}
function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(2))));
}

/** Bézier constant that approximates a circular arc corner. */
const ARC_K = 0.5522847498;
const APPROACH_GAP = 28;
const BRANCH_DY_THRESHOLD = 14;

function layerSpanNodes(edge: FlowEdge, nodes: FlowNode[]): FlowNode[] {
  const minLayer = Math.min(edge.source.layer, edge.target.layer);
  const maxLayer = Math.max(edge.source.layer, edge.target.layer);
  return nodes.filter((node) => node.layer >= minLayer && node.layer <= maxLayer);
}

function overheadLaneY(edge: FlowEdge, nodes: FlowNode[]): number {
  const spanNodes = layerSpanNodes(edge, nodes);
  const top = Math.min(...spanNodes.map((node) => node.y));
  return Math.max(18, top - 24 - edge.lane * 22);
}

function underneathLaneY(edge: FlowEdge, nodes: FlowNode[]): number {
  const bottom = Math.max(...nodes.map((node) => node.y + node.height));
  return bottom + 24 + edge.lane * 22;
}

function isBackLayoutEdge(edge: Pick<FlowEdge, 'source' | 'target'>): boolean {
  if (edge.target.layer < edge.source.layer) return true;
  if (edge.target.layer > edge.source.layer) return false;
  return edge.target.x <= edge.source.x + edge.source.width;
}

function isSkipLayerEdge(edge: Pick<FlowEdge, 'source' | 'target'>): boolean {
  return !isBackLayoutEdge(edge) && edge.target.layer > edge.source.layer + 1;
}

function clampCorner(...values: number[]): number {
  return Math.min(28, Math.max(14, Math.min(...values)));
}

function roundedElbowPath(waypoints: Array<{ x: number; y: number }>, maxRadius = 24): string {
  if (waypoints.length < 2) return '';
  if (waypoints.length === 2) {
    return `M ${waypoints[0].x} ${waypoints[0].y} L ${waypoints[1].x} ${waypoints[1].y}`;
  }
  const parts = [`M ${waypoints[0].x} ${waypoints[0].y}`];
  for (let index = 1; index < waypoints.length - 1; index += 1) {
    const prev = waypoints[index - 1];
    const corner = waypoints[index];
    const next = waypoints[index + 1];
    const inDx = corner.x - prev.x;
    const inDy = corner.y - prev.y;
    const outDx = next.x - corner.x;
    const outDy = next.y - corner.y;
    const inLen = Math.hypot(inDx, inDy);
    const outLen = Math.hypot(outDx, outDy);
    const radius = clampCorner(maxRadius, inLen * 0.48, outLen * 0.48);
    if (radius < 2 || inLen < 1 || outLen < 1) {
      parts.push(`L ${corner.x} ${corner.y}`);
      continue;
    }
    const inUx = inDx / inLen;
    const inUy = inDy / inLen;
    const outUx = outDx / outLen;
    const outUy = outDy / outLen;
    const startX = corner.x - inUx * radius;
    const startY = corner.y - inUy * radius;
    const endX = corner.x + outUx * radius;
    const endY = corner.y + outUy * radius;
    parts.push(`L ${startX} ${startY}`);
    parts.push(
      `C ${startX + inUx * radius * ARC_K} ${startY + inUy * radius * ARC_K}, ${endX - outUx * radius * ARC_K} ${endY - outUy * radius * ARC_K}, ${endX} ${endY}`,
    );
  }
  const last = waypoints[waypoints.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(' ');
}

function smoothBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const bend = Math.max(40, Math.abs(x2 - x1) * 0.38);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

/**
 * Skip-layer route: rise into an overhead lane, travel horizontally, then
 * descend through a shared vertical trunk before entering the target.
 */
function overheadSkipPath(x1: number, y1: number, x2: number, y2: number, laneY: number): string {
  const exitPad = Math.min(32, Math.max(18, (x2 - x1) * 0.08));
  const approachX = x2 - APPROACH_GAP;
  const hx1 = x1 + exitPad;
  return roundedElbowPath(
    [
      { x: x1, y: y1 },
      { x: hx1, y: y1 },
      { x: hx1, y: laneY },
      { x: approachX, y: laneY },
      { x: approachX, y: y2 },
      { x: x2, y: y2 },
    ],
    clampCorner(Math.abs(laneY - y1) * 0.55, Math.abs(laneY - y2) * 0.55, Math.abs(approachX - hx1) * 0.42, APPROACH_GAP),
  );
}

/**
 * Back-edge route: dip below the flow, travel horizontally toward the target,
 * then rise into the target. Visually distinct from forward skip routes above.
 */
function underneathBackPath(x1: number, y1: number, x2: number, y2: number, laneY: number): string {
  const exitPad = Math.min(32, Math.max(18, Math.abs(x1 - x2) * 0.08));
  const approachX = x2 + APPROACH_GAP;
  const hx1 = x1 + exitPad;
  return roundedElbowPath(
    [
      { x: x1, y: y1 },
      { x: hx1, y: y1 },
      { x: hx1, y: laneY },
      { x: approachX, y: laneY },
      { x: approachX, y: y2 },
      { x: x2, y: y2 },
    ],
    clampCorner(Math.abs(laneY - y1) * 0.55, Math.abs(laneY - y2) * 0.55, Math.abs(hx1 - approachX) * 0.42, APPROACH_GAP),
  );
}

/**
 * Fan-out route: exit horizontally, travel on a vertical trunk, then enter the
 * target with a smooth corner. Avoids S-curves when branching to stacked nodes.
 */
function branchOutPath(x1: number, y1: number, x2: number, y2: number, edge: FlowEdge): string {
  const gap = x2 - x1;
  const dy = y2 - y1;
  const spread = edge.sourceCount > 1 ? (edge.sourceIndex - (edge.sourceCount - 1) / 2) * 12 : 0;
  const trunkX = x1 + Math.min(48, Math.max(24, gap * 0.34)) + spread;
  return roundedElbowPath(
    [
      { x: x1, y: y1 },
      { x: trunkX, y: y1 },
      { x: trunkX, y: y2 },
      { x: x2, y: y2 },
    ],
    clampCorner(trunkX - x1, x2 - trunkX, Math.abs(dy) * 0.5),
  );
}

function edgePath(edge: FlowEdge, nodes: FlowNode[]): string {
  const x1 = edge.source.x + edge.source.width;
  // Connectors are semantic endpoints, so every edge must begin and finish
  // at their visual center. Fan-out/fan-in separation belongs to the route,
  // never to a shifted connector position.
  const y1 = connectorY(edge.source);
  const x2 = edge.target.x;
  const y2 = connectorY(edge.target);
  // An expanded sibling makes the following column farther away, but does
  // not make a direct connection skip a layer. Treating that extra visual
  // distance as a skipped edge was what made unrelated arrows appear when a
  // disconnected card was opened.
  if (isBackLayoutEdge(edge)) return underneathBackPath(x1, y1, x2, y2, underneathLaneY(edge, nodes));
  if (isSkipLayerEdge(edge)) return overheadSkipPath(x1, y1, x2, y2, overheadLaneY(edge, nodes));
  const dy = Math.abs(y2 - y1);
  if (dy > BRANCH_DY_THRESHOLD || edge.sourceCount > 1) return branchOutPath(x1, y1, x2, y2, edge);
  return smoothBezierPath(x1, y1, x2, y2);
}

function edgeControlPosition(edge: FlowEdge, nodes: FlowNode[]): { x: number; y: number } {
  const x1 = edge.source.x + edge.source.width;
  const y1 = connectorY(edge.source);
  const x2 = edge.target.x;
  const y2 = connectorY(edge.target);
  if (isBackLayoutEdge(edge)) {
    const laneY = underneathLaneY(edge, nodes);
    const approachX = x2 + APPROACH_GAP;
    return { x: (Math.min(x1 + 26, approachX) + approachX) / 2, y: laneY };
  }
  if (isSkipLayerEdge(edge)) {
    const laneY = overheadLaneY(edge, nodes);
    const approachX = x2 - APPROACH_GAP;
    return { x: (Math.max(x1 + 26, approachX) + approachX) / 2, y: laneY };
  }
  const dy = Math.abs(y2 - y1);
  if (dy > BRANCH_DY_THRESHOLD || edge.sourceCount > 1) {
    const spread = edge.sourceCount > 1 ? (edge.sourceIndex - (edge.sourceCount - 1) / 2) * 12 : 0;
    const trunkX = x1 + Math.min(44, Math.max(22, (x2 - x1) * 0.32)) + spread;
    return { x: trunkX, y: (y1 + y2) / 2 };
  }
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

/** @internal Exported for path regression tests. */
export function buildAgencyFlowEdgePath(edge: FlowEdge, nodes: FlowNode[]): string {
  return edgePath(edge, nodes);
}

export function classifyAgencyFlowEdge(edge: FlowEdge): 'back' | 'skip' | 'branch' | 'forward' {
  if (isBackLayoutEdge(edge)) return 'back';
  if (isSkipLayerEdge(edge)) return 'skip';
  const y1 = connectorY(edge.source);
  const y2 = connectorY(edge.target);
  if (Math.abs(y2 - y1) > BRANCH_DY_THRESHOLD || edge.sourceCount > 1) return 'branch';
  return 'forward';
}

/** @internal Parses the move-to and line-to endpoints of a generated edge path. */
export function parseAgencyFlowEdgePathEndpoints(path: string): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const start = path.match(/^M ([\d.]+) ([\d.]+)/);
  const end = path.match(/([\d.]+) ([\d.]+)$/);
  if (!start || !end) throw new Error(`Unable to parse edge path: ${path}`);
  return {
    x1: Number(start[1]),
    y1: Number(start[2]),
    x2: Number(end[1]),
    y2: Number(end[2]),
  };
}

function monitorNodeHeight(): number {
  return MONITOR_NODE_HEIGHT;
}

function assignForwardFlowLayers(visibleSteps: StepResponse[], byId: Map<string, StepResponse>, entryStepId?: string | null): Map<string, number> {
  const executable = visibleSteps.filter((step) => !isTerminal(step)).sort(compareAgencySteps);
  const incoming = new Set(executable.flatMap((step) => step.allowedNextStepIds ?? []));
  const explicitEntry = entryStepId ? byId.get(entryStepId) : undefined;
  const entry = explicitEntry && !isTerminal(explicitEntry) ? explicitEntry : (executable.find((step) => !incoming.has(step.id)) ?? executable[0]);
  const state = new Map<string, 'visiting' | 'visited'>();
  const forward = new Map<string, string[]>();
  const postorder: string[] = [];
  // Only edges to the active DFS path are feedback. IDs are presentation data,
  // and must never decide whether a declared graph transition points forward.
  const visit = (step: StepResponse) => {
    state.set(step.id, 'visiting');
    const targets: string[] = [];
    for (const targetId of step.allowedNextStepIds ?? []) {
      const target = byId.get(targetId);
      if (!target || isTerminal(target) || state.get(targetId) === 'visiting' || layers.has(targetId)) continue;
      targets.push(targetId);
      if (!state.has(targetId)) visit(target);
    }
    forward.set(step.id, targets);
    state.set(step.id, 'visited');
    postorder.push(step.id);
  };
  const layers = new Map<string, number>();
  for (const root of entry ? [entry, ...executable.filter((step) => step.id !== entry.id)] : []) {
    if (state.has(root.id)) continue;
    const start = postorder.length;
    visit(root);
    layers.set(root.id, Math.max(-1, ...layers.values()) + 1);
    for (const id of postorder.slice(start).reverse()) {
      for (const targetId of forward.get(id) ?? []) {
        layers.set(targetId, Math.max(layers.get(targetId) ?? 0, (layers.get(id) ?? 0) + 1));
      }
    }
  }
  const terminalLayer = Math.max(0, ...layers.values()) + 1;
  for (const step of visibleSteps) if (isTerminal(step)) layers.set(step.id, terminalLayer);
  return layers;
}

function alignNodesToChildren(nodes: FlowNode[], edges: Array<{ source: FlowNode; target: FlowNode }>): void {
  const childrenByParent = new Map<string, FlowNode[]>();
  for (const edge of edges) {
    if (isBackLayoutEdge(edge)) continue;
    const children = childrenByParent.get(edge.source.step.id) ?? [];
    children.push(edge.target);
    childrenByParent.set(edge.source.step.id, children);
  }
  for (const parent of [...nodes].sort((left, right) => right.layer - left.layer || left.y - right.y)) {
    const children = childrenByParent.get(parent.step.id);
    if (!children?.length) continue;
    const uniqueChildren = [...new Map(children.map((child) => [child.step.id, child])).values()];
    const connectorYs = uniqueChildren.map((child) => connectorY(child));
    const centerY = (Math.min(...connectorYs) + Math.max(...connectorYs)) / 2;
    parent.y = Math.round(centerY - parent.height / 2);
  }
}

export function buildAgencyFlowLayout(
  steps: StepResponse[],
  activeStepId?: string | null,
  mode: 'edit' | 'monitor' = 'edit',
  _columns: RunColumnData[] = [],
  entryStepId?: string | null,
): { nodes: FlowNode[]; edges: FlowEdge[]; width: number; height: number } {
  const visibleSteps = getFlowVisibleSteps(steps);
  const byId = new Map(visibleSteps.map((step) => [step.id, step]));
  // Feedback edges must not reorder columns. Layers come from the forward-only
  // flow graph anchored at the agency entry step.
  const layers = assignForwardFlowLayers(visibleSteps, byId, entryStepId);
  const byLayer = new Map<number, StepResponse[]>();
  for (const step of visibleSteps) {
    const layer = layers.get(step.id) ?? 0;
    byLayer.set(layer, [...(byLayer.get(layer) ?? []), step]);
  }
  const layerEntries = [...byLayer.entries()].sort(([a], [b]) => a - b);
  const ranks = new Map<string, number>();
  for (const [_layer, layerSteps] of layerEntries) {
    const previousRanks = new Map(ranks);
    layerSteps.sort((left, right) => {
      const parentRank = (step: StepResponse) => {
        const parents = visibleSteps.filter((candidate) => (candidate.allowedNextStepIds ?? []).includes(step.id));
        if (parents.length === 0) return 0;
        return parents.reduce((sum, parent) => sum + (previousRanks.get(parent.id) ?? 0), 0) / parents.length;
      };
      return parentRank(left) - parentRank(right) || compareAgencySteps(left, right) || left.name.localeCompare(right.name);
    });
    layerSteps.forEach((step, index) => {
      ranks.set(step.id, index);
    });
  }
  // Step editing now happens in a floating modal, so edit-mode nodes always keep
  // their compact footprint in the graph — the card no longer grows inline.
  const stepWidth = (_step: StepResponse) => (mode === 'monitor' ? MONITOR_WIDTH : COMPACT_WIDTH);
  const stepHeight = (_step: StepResponse) => (mode === 'monitor' ? monitorNodeHeight() : COMPACT_HEIGHT);
  const parallelGroups = new Map<number, StepResponse[][]>();
  for (const [layer, layerSteps] of layerEntries) {
    const groups: StepResponse[][] = [];
    const byParentId = new Map<string, StepResponse[]>();
    for (const step of layerSteps) {
      if (!step.parentId) {
        groups.push([step]);
        continue;
      }
      const siblings = byParentId.get(step.parentId) ?? [];
      siblings.push(step);
      byParentId.set(step.parentId, siblings);
      if (siblings.length === 1) groups.push(siblings);
    }
    parallelGroups.set(layer, groups);
  }
  const layerWidths = new Map(
    layerEntries.map(([layer]) => [
      layer,
      Math.max(
        ...(parallelGroups.get(layer) ?? []).map((group) => group.reduce((width, step, index) => width + stepWidth(step) + (index > 0 ? ROW_GAP : 0), 0)),
      ),
    ]),
  );
  const layerX = new Map<number, number>();
  let nextX = LEFT;
  for (const [layer] of layerEntries) {
    layerX.set(layer, nextX);
    nextX += (layerWidths.get(layer) ?? COMPACT_WIDTH) + COLUMN_GAP;
  }
  const nodes: FlowNode[] = [];
  for (const [layer] of layerEntries) {
    let y = TOP;
    for (const group of parallelGroups.get(layer) ?? []) {
      let x = layerX.get(layer) ?? LEFT;
      let groupHeight = 0;
      for (const step of group) {
        // `expanded` now marks the step currently open in the edit modal so the
        // compact card can render a selected highlight — it no longer resizes.
        const expanded = mode === 'edit' && step.id === activeStepId && !isTerminal(step);
        const width = stepWidth(step);
        const height = stepHeight(step);
        nodes.push({ step, layer, x, y, expanded, width, height });
        x += stepWidth(step) + ROW_GAP;
        groupHeight = Math.max(groupHeight, height);
      }
      y += groupHeight + ROW_GAP;
    }
  }
  const nodeById = new Map(nodes.map((node) => [node.step.id, node]));
  const rawEdges: Array<{ source: FlowNode; target: FlowNode }> = [];
  for (const node of nodes)
    for (const targetId of node.step.allowedNextStepIds ?? []) {
      const target = nodeById.get(targetId);
      if (target) rawEdges.push({ source: node, target });
    }
  alignNodesToChildren(nodes, rawEdges);
  const outgoing = new Map<string, Array<{ source: FlowNode; target: FlowNode }>>();
  const incoming = new Map<string, Array<{ source: FlowNode; target: FlowNode }>>();
  for (const edge of rawEdges) {
    outgoing.set(edge.source.step.id, [...(outgoing.get(edge.source.step.id) ?? []), edge]);
    incoming.set(edge.target.step.id, [...(incoming.get(edge.target.step.id) ?? []), edge]);
  }
  for (const edges of outgoing.values()) edges.sort((left, right) => left.target.y - right.target.y || left.target.x - right.target.x);
  for (const edges of incoming.values()) edges.sort((left, right) => left.source.y - right.source.y || left.source.x - right.source.x);
  const edges = rawEdges.map((edge) => {
    const sourceEdges = outgoing.get(edge.source.step.id) ?? [];
    const targetEdges = incoming.get(edge.target.step.id) ?? [];
    const sourceIndex = sourceEdges.indexOf(edge);
    const targetIndex = targetEdges.indexOf(edge);
    const lanePeers = rawEdges
      .filter((candidate) => {
        if (isSkipLayerEdge(edge)) {
          return (
            isSkipLayerEdge(candidate) &&
            Math.abs(candidate.source.y - edge.source.y) < COMPACT_HEIGHT &&
            Math.abs(candidate.target.y - edge.target.y) < COMPACT_HEIGHT
          );
        }
        if (isBackLayoutEdge(edge)) {
          return (
            isBackLayoutEdge(candidate) &&
            Math.abs(candidate.source.y - edge.source.y) < COMPACT_HEIGHT &&
            Math.abs(candidate.target.y - edge.target.y) < COMPACT_HEIGHT
          );
        }
        return false;
      })
      .sort((left, right) => left.source.x - right.source.x || left.target.x - right.target.x);
    return {
      source: edge.source,
      target: edge.target,
      sourceIndex,
      sourceCount: sourceEdges.length,
      targetIndex,
      targetCount: targetEdges.length,
      lane: Math.max(0, lanePeers.indexOf(edge)),
    };
  });
  const width = Math.max(700, ...nodes.map((node) => node.x + node.width + LEFT));
  const bottomLaneReserve = rawEdges.some((edge) => isBackLayoutEdge(edge)) ? Math.max(...nodes.map((node) => node.y + node.height)) + 24 + TOP + 48 : 0;
  const height = Math.max(420, ...nodes.map((node) => node.y + node.height + TOP), bottomLaneReserve);
  return { nodes, edges, width, height };
}

const inputStyle: CSSProperties = {
  width: '100%',
  height: 32,
  boxSizing: 'border-box',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  padding: '0 9px',
};
const labelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  fontWeight: 700,
};
const segmentStyle = (active: boolean): CSSProperties => ({
  height: 30,
  border: `1px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
  borderRadius: 6,
  background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
  font: '700 11px var(--lk-ff)',
  cursor: 'pointer',
});

function StepCard({
  node,
  onSelect,
  onConnectStart,
  onConnectDrag,
  onConnectEnd,
  onConnectDrop,
  parallelSteps,
  isEntry,
  invalidAggregator,
}: {
  node: FlowNode;
  onSelect: () => void;
  onConnectStart: (event: DragEvent<HTMLButtonElement>, id: string) => void;
  onConnectDrag: (event: DragEvent<HTMLButtonElement>, id: string) => void;
  onConnectEnd: () => void;
  onConnectDrop: (event: DragEvent<HTMLElement>, id: string) => void;
  parallelSteps: StepResponse[];
  isEntry: boolean;
  invalidAggregator?: boolean;
}) {
  const terminal = isTerminal(node.step);
  const parallelCount = parallelSteps.filter((step) => Boolean(step.agentId)).length;
  const isParallel = parallelCount >= 2 && !node.step.agentId && !node.step.subAgencyId;
  const width = node.width;
  const selected = node.expanded;
  return (
    <article
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => onConnectDrop(event, node.step.id)}
      style={{
        position: 'absolute',
        left: node.x,
        top: node.y,
        width,
        minHeight: COMPACT_HEIGHT,
        padding: '13px 14px',
        boxSizing: 'border-box',
        zIndex: selected ? 2 : 1,
        background: 'var(--lk-panel-solid)',
        border: `1px solid ${invalidAggregator ? 'var(--lk-err)' : selected ? 'var(--lk-accent)' : 'var(--lk-border-strong)'}`,
        borderRadius: 10,
        boxShadow: selected ? '0 0 0 2px color-mix(in oklab, var(--lk-accent) 16%, transparent)' : 'var(--lk-sh-1)',
      }}
    >
      <button
        type="button"
        onClick={onSelect}
        style={{
          width: '100%',
          padding: 0,
          border: 0,
          textAlign: 'left',
          background: 'transparent',
          cursor: 'pointer',
          fontFamily: 'var(--lk-ff)',
        }}
      >
        <span
          style={{
            display: 'block',
            color: terminal ? 'var(--lk-fg-3)' : 'var(--lk-accent)',
            fontSize: 10,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: 0.4,
          }}
        >
          {invalidAggregator
            ? uiText('console.incomplete.flow.output.required.522fbb')
            : isEntry
              ? uiText('components.input.73f831')
              : terminal
                ? uiText('console.completion.3f5734')
                : isParallel
                  ? uiText('console.parallel.execution.tasks.713bf9', {
                      value0: parallelCount,
                    })
                  : node.step.subAgencyId
                    ? uiText('console.subagency.d2f342')
                    : uiText('components.agent.354b2d')}
        </span>
        <strong
          style={{
            display: 'block',
            marginTop: 5,
            color: 'var(--lk-fg)',
            fontSize: 13,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {node.step.name}
        </strong>
        <span
          style={{
            display: 'block',
            marginTop: 3,
            color: 'var(--lk-fg-3)',
            fontSize: 11,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {node.step.description || uiText('console.no.instructions.9cdba3')}
        </span>
      </button>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: -7,
          top: node.height / 2 - 7,
          width: 14,
          height: 14,
          borderRadius: 99,
          border: '2px solid var(--lk-panel)',
          background: 'var(--lk-accent)',
          boxSizing: 'border-box',
        }}
      />
      {!terminal ? (
        <button
          type="button"
          draggable
          aria-label={uiText('console.create.an.arrow.from.cd1ec9', {
            value0: node.step.name,
          })}
          onDragStart={(event) => onConnectStart(event, node.step.id)}
          style={{
            position: 'absolute',
            right: -8,
            top: node.height / 2 - 8,
            width: 16,
            height: 16,
            padding: 0,
            borderRadius: 99,
            border: '2px solid var(--lk-panel)',
            background: 'var(--lk-accent)',
            cursor: 'crosshair',
          }}
          onDrag={(event) => onConnectDrag(event, node.step.id)}
          onDragEnd={onConnectEnd}
        />
      ) : null}
    </article>
  );
}

const backdropDismissStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalOverlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  background: 'oklch(0.2 0.01 300 / 0.45)',
};

const modalDialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  width: 'min(560px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-pop)',
  overflow: 'hidden',
};

function StepEditModal({
  step,
  agents,
  agencies,
  parallelSteps,
  onClose,
  onUpdateStep,
  onDeleteStep,
  isEntry,
  onSetEntryStep,
  isSaving,
  allowedNextCount,
}: {
  step: StepResponse;
  agents: AgentResponse[];
  agencies: AgencyResponse[];
  parallelSteps: StepResponse[];
  onClose: () => void;
  onUpdateStep: NonNullable<AgencyDagViewProps['onUpdateStep']>;
  onDeleteStep: (id: string) => void;
  isEntry: boolean;
  onSetEntryStep: (id: string) => void;
  isSaving?: boolean;
  allowedNextCount: number;
}) {
  const terminal = isTerminal(step);
  const dialogRef = useRef<HTMLDivElement>(null);
  const storedParallelTaskKey = JSON.stringify(
    parallelSteps
      .filter((item) => Boolean(item.agentId))
      .map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description ?? '',
        agentId: item.agentId,
        maxRetries: item.maxRetries ?? 3,
      })),
  );
  const storedParallelTasks = useMemo(() => JSON.parse(storedParallelTaskKey) as ParallelTaskDraft[], [storedParallelTaskKey]);
  const storedKind: 'agent' | 'subagency' | 'parallel' =
    storedParallelTasks.length >= 2 && !step.agentId && !step.subAgencyId ? 'parallel' : step.subAgencyId ? 'subagency' : 'agent';
  const [name, setName] = useState(step.name);
  const [description, setDescription] = useState(step.description ?? '');
  const [kind, setKind] = useState<'agent' | 'subagency' | 'parallel'>(storedKind);
  const [executorId, setExecutorId] = useState(step.subAgencyId ?? step.agentId ?? '');
  const [parallelTasks, setParallelTasks] = useState<ParallelTaskDraft[]>(storedParallelTasks);
  const [maxRetries, setMaxRetries] = useState(step.maxRetries ?? 3);
  const [curationStage, setCurationStage] = useState<StepResponse['curationStage']>(step.curationStage ?? null);
  useEffect(() => {
    setName(step.name);
    setDescription(step.description ?? '');
    setKind(storedKind);
    setExecutorId(step.subAgencyId ?? step.agentId ?? '');
    setParallelTasks(storedParallelTasks);
    setMaxRetries(step.maxRetries ?? 3);
    setCurationStage(step.curationStage ?? null);
  }, [step.name, step.description, step.agentId, step.subAgencyId, step.maxRetries, step.curationStage, storedKind, storedParallelTasks]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    dialogRef.current?.focus();
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  const resources = kind === 'agent' ? agents : agencies;
  const invalidParallelTasks = kind === 'parallel' && (parallelTasks.length < 2 || parallelTasks.some((task) => !task.name.trim() || !task.agentId));
  const save = () =>
    onUpdateStep(step.id, {
      name: name.trim() || uiText('console.new.step.db32d2'),
      description,
      agentId: kind === 'agent' ? executorId || null : null,
      subAgencyId: kind === 'subagency' ? executorId || null : null,
      parallelTasks: kind === 'parallel' ? parallelTasks : undefined,
      maxRetries: Math.max(1, Math.min(10, maxRetries || 1)),
      curationStage,
    });
  return (
    <div style={modalOverlayStyle} onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}>
      <button type="button" aria-label={uiText('common.close')} onClick={onClose} style={backdropDismissStyle} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={uiText('console.step.name.6e2677')} tabIndex={-1} style={modalDialogStyle}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 16px',
            borderBottom: '1px solid var(--lk-divider)',
            flexShrink: 0,
          }}
        >
          <strong
            style={{
              fontSize: 14,
              color: 'var(--lk-fg)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {step.name}
          </strong>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('common.close')} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>
        <div
          onWheel={(event) => event.stopPropagation()}
          style={{
            padding: 18,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 13,
            minHeight: 0,
          }}
        >
          <label style={labelStyle}>
            {uiText('console.step.name.6e2677')}
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1.2fr',
              gap: 8,
            }}
          >
            <button
              type="button"
              onClick={() => {
                setKind('agent');
                setExecutorId(step.agentId ?? agents[0]?.id ?? '');
              }}
              style={segmentStyle(kind === 'agent')}
            >
              {uiText('components.agent.354b2d')}
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('subagency');
                setExecutorId(step.subAgencyId ?? agencies[0]?.id ?? '');
              }}
              style={segmentStyle(kind === 'subagency')}
            >
              {uiText('console.subagency.d2f342')}
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('parallel');
                if (parallelTasks.length < 2) {
                  setParallelTasks(
                    agents.slice(0, 2).map((agent, index) => ({
                      name: uiText('console.task.cecc6c', {
                        value0: index + 1,
                      }),
                      description: uiText('console.describe.the.specific.responsibility.of.this.task.901add'),
                      agentId: agent.id,
                      maxRetries: maxRetries || 3,
                    })),
                  );
                }
              }}
              style={segmentStyle(kind === 'parallel')}
            >
              {uiText('console.parallel.execution.b21e6e')}
            </button>
          </div>
          {kind === 'parallel' ? (
            <div
              style={{
                padding: 10,
                border: '1px solid var(--lk-accent)',
                borderRadius: 7,
                background: 'var(--lk-accent-soft)',
              }}
            >
              <strong
                style={{
                  display: 'block',
                  color: 'var(--lk-accent)',
                  fontSize: 11,
                }}
              >
                {uiText('components.tasks.running.concurrently.9993f9')}
              </strong>
              <span
                style={{
                  display: 'block',
                  marginTop: 3,
                  color: 'var(--lk-fg-2)',
                  fontSize: 10,
                }}
              >
                {uiText('console.each.assignee.receives.the.same.initial.context.but.carries.aa6c19')}
              </span>
              <div
                onWheel={(event) => event.stopPropagation()}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  marginTop: 9,
                  maxHeight: 245,
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  paddingRight: 3,
                }}
              >
                {parallelTasks.map((task, index) => (
                  <div
                    key={task.id ?? `${index}-${task.agentId}`}
                    style={{
                      padding: 8,
                      border: '1px solid var(--lk-border)',
                      borderRadius: 6,
                      background: 'var(--lk-panel-solid)',
                    }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) 150px',
                        gap: 8,
                      }}
                    >
                      <label style={labelStyle}>
                        {uiText('components.responsibility.5991c6')}
                        <input
                          value={task.name}
                          onChange={(event) =>
                            setParallelTasks((current) =>
                              current.map((item, itemIndex) => (itemIndex === index ? { ...item, name: event.target.value } : item)),
                            )
                          }
                          placeholder={uiText('components.e.g.check.risks.bd54cb')}
                        />
                      </label>
                      <label style={labelStyle}>
                        {uiText('console.assignee.b1ce0b')}
                        <select
                          className="lk-select lk-control-compact"
                          value={task.agentId}
                          onChange={(event) =>
                            setParallelTasks((current) =>
                              current.map((item, itemIndex) => (itemIndex === index ? { ...item, agentId: event.target.value } : item)),
                            )
                          }
                        >
                          <option value="">{uiText('components.select.ba8aed')}</option>
                          {agents.map((agent) => (
                            <option key={agent.id} value={agent.id}>
                              {agent.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label style={{ ...labelStyle, marginTop: 7 }}>
                      {uiText('console.specific.instructions.6eafa2')}
                      <textarea
                        value={task.description}
                        onChange={(event) =>
                          setParallelTasks((current) =>
                            current.map((item, itemIndex) => (itemIndex === index ? { ...item, description: event.target.value } : item)),
                          )
                        }
                        style={{
                          ...inputStyle,
                          height: 58,
                          padding: 8,
                          resize: 'vertical',
                          lineHeight: 1.35,
                        }}
                      />
                    </label>
                    {parallelTasks.length > 2 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setParallelTasks((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        style={{ marginTop: 6 }}
                      >
                        {uiText('console.remove.task.521d32')}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setParallelTasks((current) => [
                    ...current,
                    {
                      name: uiText('console.task.cecc6c', {
                        value0: current.length + 1,
                      }),
                      description: uiText('console.describe.the.specific.responsibility.of.this.task.901add'),
                      agentId: agents.find((agent) => !current.some((task) => task.agentId === agent.id))?.id ?? agents[0]?.id ?? '',
                      maxRetries: maxRetries || 3,
                    },
                  ])
                }
                style={{ marginTop: 8 }}
              >
                <Icon name="Plus" size="sm" /> {uiText('console.add.task.ec3413')}
              </Button>
            </div>
          ) : (
            <label style={labelStyle}>
              {uiText('console.assignee.b1ce0b')}
              <select className="lk-select lk-control-compact" value={executorId} onChange={(event) => setExecutorId(event.target.value)}>
                <option value="">{uiText('components.select.ba8aed')}</option>
                {resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label style={labelStyle}>
            {uiText('console.instructions.7961e8')}
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              style={{
                ...inputStyle,
                height: 154,
                padding: 10,
                resize: 'vertical',
                lineHeight: 1.45,
              }}
            />
          </label>
          <label style={labelStyle}>
            {uiText('console.memory.curation.role.10b92e')}
            <select
              className="lk-select lk-control-compact"
              value={curationStage ?? ''}
              onChange={(event) => setCurationStage((event.target.value || null) as StepResponse['curationStage'])}
            >
              <option value="">{uiText('console.not.configured.7cc6b8')}</option>
              <option value="classify">{uiText('components.classify.read.only.edb836')}</option>
              <option value="operational">{uiText('console.operational.memory.ai.memory.1c2fdf')}</option>
              <option value="summary">{uiText('console.summary.no.provider.access.e071d9')}</option>
              <option value="chronicle">{uiText('components.publish.chronicle.fc3776')}</option>
            </select>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-2)' }}>{uiText('console.restricts.tools.during.curation.runs.does.not.grant.agent.2e18e1')}</span>
          </label>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '106px minmax(0, 1fr)',
              gap: 10,
            }}
          >
            <label style={labelStyle}>
              Retries
              <input type="number" min={1} max={10} value={maxRetries} onChange={(event) => setMaxRetries(Number(event.target.value))} />
            </label>
            <div style={{ ...labelStyle, justifyContent: 'end' }}>
              <span>{uiText('console.next.steps.8fb164')}</span>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: 'var(--lk-fg-2)',
                }}
              >
                {allowedNextCount
                  ? uiText('console.defined.by.arrows.e6d645', {
                      value0: allowedNextCount,
                      value1: allowedNextCount === 1 ? '' : 's',
                    })
                  : uiText('components.drag.the.arrow.bc1261')}
              </span>
            </div>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 8,
            padding: '12px 16px',
            borderTop: '1px solid var(--lk-divider)',
            flexShrink: 0,
          }}
        >
          <Button variant="ghost" size="sm" onClick={() => onDeleteStep(step.id)} disabled={isSaving}>
            {uiText('console.delete.step.fe1871')}
          </Button>
          {!terminal && !isEntry ? (
            <Button variant="ghost" size="sm" onClick={() => onSetEntryStep(step.id)} disabled={isSaving}>
              {uiText('console.set.as.entry.1fd660')}
            </Button>
          ) : null}
          <Button variant="primary" size="sm" onClick={save} disabled={isSaving || invalidParallelTasks}>
            {isSaving ? uiText('common.saving') : uiText('console.save.step.1c7888')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function MonitorStepNode({
  node,
  column,
  onOpenExecution,
}: {
  node: FlowNode;
  column?: RunColumnData;
  onOpenExecution?: (execution: StepExecutionCardData) => void;
}) {
  const terminal = isTerminal(node.step);
  const failure = node.step.stepKind === 'fail';
  const count = column?.executions.length ?? 0;
  return (
    <article
      style={{
        position: 'absolute',
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        boxSizing: 'border-box',
        zIndex: 1,
        background: 'var(--lk-panel-solid)',
        border: `1px solid ${failure ? 'color-mix(in srgb, var(--lk-err) 55%, var(--lk-border))' : terminal ? 'color-mix(in srgb, var(--lk-ok) 45%, var(--lk-border))' : 'var(--lk-border-strong)'}`,
        borderRadius: 10,
        boxShadow: 'var(--lk-sh-1)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
      aria-label={`${node.step.name}, ${count === 1 ? '1 task' : `${count} tasks`}`}
    >
      <div
        style={{
          height: MONITOR_HEADER_HEIGHT,
          padding: '13px 14px',
          boxSizing: 'border-box',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            display: 'block',
            color: failure ? 'var(--lk-err)' : terminal ? 'var(--lk-fg-3)' : 'var(--lk-accent)',
            fontSize: 10,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: 0.4,
          }}
        >
          {failure
            ? uiText('console.failed.a183ed')
            : terminal
              ? uiText('console.completion.3f5734')
              : node.step.subAgencyId
                ? uiText('console.subagency.d2f342')
                : uiText('components.agent.354b2d')}
        </span>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginTop: 5,
          }}
        >
          <strong
            style={{
              flex: 1,
              minWidth: 0,
              color: 'var(--lk-fg)',
              fontSize: 13,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {node.step.name}
          </strong>
          <span className="lk-mono" style={{ color: 'var(--lk-fg-4)', fontSize: 10 }}>
            {count}
          </span>
        </div>
        <span
          style={{
            display: 'block',
            marginTop: 3,
            color: 'var(--lk-fg-3)',
            fontSize: 11,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {node.step.description || uiText('console.no.instructions.9cdba3')}
        </span>
      </div>
      <div
        onWheel={(event) => event.stopPropagation()}
        style={{
          height: MONITOR_TASK_LIST_HEIGHT,
          flexShrink: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          padding: '6px 10px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: MONITOR_TASK_GAP,
          boxSizing: 'border-box',
        }}
      >
        {(column?.executions ?? []).map((execution) => (
          <ExecutionCard
            key={execution.key}
            data={execution}
            variant="monitor"
            onOpen={onOpenExecution ? () => onOpenExecution(execution) : undefined}
            onOpenMember={onOpenExecution}
          />
        ))}
      </div>
    </article>
  );
}

export function AgencyDagView({
  steps,
  agents,
  agencies,
  mode = 'edit',
  columns = [],
  onOpenExecution,
  activeStepId,
  entryStepId,
  onStepClick,
  onAddStep,
  onConnect,
  onDisconnect,
  onUpdateStep = () => undefined,
  onDeleteStep = () => undefined,
  onSetEntryStep = () => undefined,
  isSaving,
  invalidAggregatorStepIds = new Set(),
}: AgencyDagViewProps) {
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [dragPreview, setDragPreview] = useState<{
    sourceId: string;
    x: number;
    y: number;
  } | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<{
    sourceId: string;
    targetId: string;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const framedViewport = useRef({ width: 0, height: 0 });
  const panStart = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const flow = useMemo(() => buildAgencyFlowLayout(steps, activeStepId, mode, columns, entryStepId), [steps, activeStepId, mode, columns, entryStepId]);
  const editingStep = useMemo(
    () => (mode === 'edit' && activeStepId ? (steps.find((step) => step.id === activeStepId) ?? null) : null),
    [mode, activeStepId, steps],
  );
  const editingStepEditable = editingStep && !isTerminal(editingStep) ? editingStep : null;
  const columnByStepId = useMemo(() => new Map(columns.map((column) => [column.stepId, column])), [columns]);
  const frameFlow = useCallback(() => {
    if (!viewport.width || !viewport.height) return;
    const nextZoom = clampZoom(Math.min(1, (viewport.width - 96) / flow.width, (viewport.height - 96) / flow.height));
    setZoom(nextZoom);
    setPan({
      x: Math.max(48, (viewport.width - flow.width * nextZoom) / 2),
      y: Math.max(36, (viewport.height - flow.height * nextZoom) / 2),
    });
  }, [flow.height, flow.width, viewport.height, viewport.width]);
  useLayoutEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const syncViewport = () => setViewport({ width: element.clientWidth, height: element.clientHeight });
    syncViewport();
    const observer = new ResizeObserver(syncViewport);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!viewport.width || !viewport.height) return;
    const previous = framedViewport.current;
    if (previous.width !== viewport.width || previous.height !== viewport.height) {
      framedViewport.current = {
        width: viewport.width,
        height: viewport.height,
      };
      frameFlow();
    }
  }, [frameFlow, viewport.height, viewport.width]);
  const didInitialFrame = useRef(false);
  useEffect(() => {
    if (!didInitialFrame.current && steps.length && viewport.width && viewport.height) {
      didInitialFrame.current = true;
      frameFlow();
    }
  }, [steps.length, viewport.width, viewport.height, frameFlow]);
  useEffect(() => {
    if (!selectedEdge) return;
    const stillExists = flow.edges.some((edge) => edge.source.step.id === selectedEdge.sourceId && edge.target.step.id === selectedEdge.targetId);
    if (!stillExists) setSelectedEdge(null);
  }, [flow.edges, selectedEdge]);
  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, input, textarea, select')) return;
    panStart.current = {
      x: event.clientX,
      y: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    setPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = panStart.current;
    if (start)
      setPan({
        x: start.panX + event.clientX - start.x,
        y: start.panY + event.clientY - start.y,
      });
  };
  const stopPan = () => {
    panStart.current = null;
    setPanning(false);
  };
  const wheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      setZoom((current) => clampZoom(current + (event.deltaY < 0 ? 0.08 : -0.08)));
      return;
    }
    setPan((current) => ({
      x: current.x - event.deltaX - (event.shiftKey ? event.deltaY : 0),
      y: current.y - (event.shiftKey ? 0 : event.deltaY),
    }));
  };
  const previewAt = (clientX: number, clientY: number, sourceId: string) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || (clientX === 0 && clientY === 0)) return;
    setDragPreview({
      sourceId,
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    });
  };
  const dropConnection = (event: DragEvent<HTMLElement>, targetId: string) => {
    event.preventDefault();
    const sourceId = event.dataTransfer.getData('application/x-lilka-step');
    if (sourceId && sourceId !== targetId) onConnect?.(sourceId, targetId);
    setDragPreview(null);
  };
  const selectedFlowEdge = selectedEdge
    ? flow.edges.find((edge) => edge.source.step.id === selectedEdge.sourceId && edge.target.step.id === selectedEdge.targetId)
    : null;
  const selectedEdgePosition = selectedFlowEdge ? edgeControlPosition(selectedFlowEdge, flow.nodes) : null;
  return (
    <div
      style={{
        flex: 1,
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {mode === 'edit' ? (
        <div
          style={{
            height: 48,
            minWidth: 0,
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            borderBottom: '1px solid var(--lk-border)',
            background: 'var(--lk-bg)',
            flexShrink: 0,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <strong style={{ fontSize: 12, color: 'var(--lk-fg)' }}>{uiText('components.workflow.f7cf4e')}</strong>
            <span style={{ marginLeft: 8, color: 'var(--lk-fg-3)', fontSize: 11 }}>
              {uiText('console.drag.a.connector.from.any.step.to.create.an.b98879')} · {uiText('harness.implementation.ui.34')}
            </span>
          </div>
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              gap: 4,
              alignItems: 'center',
            }}
          >
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={uiText('components.zoom.out.6a1d87')}
              onClick={() => setZoom((current) => clampZoom(current - 0.1))}
            >
              <Icon name="Minus" size="sm" />
            </Button>
            <button
              type="button"
              onClick={frameFlow}
              aria-label={uiText('harness.implementation.ui.32')}
              title={uiText('harness.implementation.ui.32')}
              style={{
                border: 0,
                background: 'transparent',
                color: 'var(--lk-fg-3)',
                fontSize: 11,
                cursor: 'pointer',
                padding: '4px 6px',
              }}
            >
              {uiText('harness.implementation.fit')} · {Math.round(zoom * 100)}%
            </button>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={uiText('components.zoom.in.3f2e3f')}
              onClick={() => setZoom((current) => clampZoom(current + 0.1))}
            >
              <Icon name="Plus" size="sm" />
            </Button>
            <Button variant="default" size="sm" onClick={onAddStep}>
              <Icon name="Plus" size="sm" /> {uiText('console.add.step.7047dc')}
            </Button>
          </div>
        </div>
      ) : null}
      <div
        ref={canvasRef}
        role="application"
        aria-label={mode === 'edit' ? uiText('components.visual.flow.editor.02863f') : uiText('components.visual.flow.monitor.c311ff')}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={stopPan}
        onPointerCancel={stopPan}
        onWheel={wheel}
        onDragOver={(event) => {
          event.preventDefault();
          const sourceId = event.dataTransfer.getData('application/x-lilka-step');
          if (sourceId) previewAt(event.clientX, event.clientY, sourceId);
        }}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          cursor: panning ? 'grabbing' : 'grab',
          touchAction: 'none',
          background: mode === 'monitor' ? 'transparent' : 'var(--lk-bg-2)',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: flow.width,
            height: flow.height,
            minWidth: '100%',
            minHeight: '100%',
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'top left',
          }}
        >
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 0,
              width: flow.width,
              height: flow.height,
              overflow: 'visible',
              pointerEvents: 'auto',
            }}
          >
            <defs>
              <marker
                id="agency-flow-arrow"
                viewBox="0 0 10 10"
                markerWidth="8"
                markerHeight="8"
                refX="8.5"
                refY="5"
                orient="auto"
                markerUnits="userSpaceOnUse"
              >
                <path d="M1.5 2.25 L8.25 5 L1.5 7.75" fill="none" stroke="context-stroke" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </marker>
            </defs>
            {flow.edges.map((edge) => {
              const path = edgePath(edge, flow.nodes);
              const isBack = isBackLayoutEdge(edge);
              const isSelected = selectedEdge?.sourceId === edge.source.step.id && selectedEdge.targetId === edge.target.step.id;
              return (
                <g key={`${edge.source.step.id}-${edge.target.step.id}`}>
                  <path
                    d={path}
                    fill="none"
                    stroke="var(--lk-accent)"
                    strokeWidth={isSelected ? '3' : '2'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={isBack ? '7 5' : undefined}
                    markerEnd="url(#agency-flow-arrow)"
                  />
                  {mode === 'edit' ? (
                    // biome-ignore lint/a11y/useSemanticElements: an SVG path provides the precise clickable area for an edge.
                    <path
                      d={path}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="14"
                      role="button"
                      tabIndex={0}
                      aria-label={uiText('console.remove.connection.from.to.1ccb79', {
                        value0: edge.source.step.name,
                        value1: edge.target.step.name,
                      })}
                      style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedEdge({
                          sourceId: edge.source.step.id,
                          targetId: edge.target.step.id,
                        });
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ')
                          setSelectedEdge({
                            sourceId: edge.source.step.id,
                            targetId: edge.target.step.id,
                          });
                      }}
                    >
                      <title>{uiText('console.remove.connection.68a9a2')}</title>
                    </path>
                  ) : null}
                </g>
              );
            })}
            {mode === 'edit' && dragPreview
              ? (() => {
                  const source = flow.nodes.find((node) => node.step.id === dragPreview.sourceId);
                  if (!source) return null;
                  const x1 = source.x + source.width;
                  const y1 = connectorY(source);
                  const bend = Math.max(52, Math.abs(dragPreview.x - x1) * 0.45);
                  return (
                    <path
                      d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${dragPreview.x - bend} ${dragPreview.y}, ${dragPreview.x} ${dragPreview.y}`}
                      fill="none"
                      stroke="var(--lk-accent)"
                      strokeDasharray="5 4"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      markerEnd="url(#agency-flow-arrow)"
                    />
                  );
                })()
              : null}
          </svg>
          {mode === 'edit'
            ? flow.nodes.map((node) => (
                <StepCard
                  key={node.step.id}
                  node={node}
                  onSelect={() => onStepClick?.(node.expanded ? null : node.step.id)}
                  onConnectStart={(event, id) => {
                    event.dataTransfer.effectAllowed = 'link';
                    event.dataTransfer.setData('application/x-lilka-step', id);
                    setDragPreview({
                      sourceId: id,
                      x: node.x + node.width,
                      y: connectorY(node),
                    });
                  }}
                  onConnectDrag={(event, id) => previewAt(event.clientX, event.clientY, id)}
                  onConnectEnd={() => setDragPreview(null)}
                  onConnectDrop={dropConnection}
                  parallelSteps={steps.filter((step) => step.parentId === node.step.id)}
                  isEntry={entryStepId === node.step.id}
                  invalidAggregator={invalidAggregatorStepIds.has(node.step.id)}
                />
              ))
            : flow.nodes.map((node) => (
                <MonitorStepNode key={node.step.id} node={node} column={columnByStepId.get(node.step.id)} onOpenExecution={onOpenExecution} />
              ))}
        </div>
        {mode === 'edit' && selectedFlowEdge && selectedEdgePosition ? (
          <button
            type="button"
            aria-label={uiText('console.remove.connection.from.to.1ccb79', {
              value0: selectedFlowEdge.source.step.name,
              value1: selectedFlowEdge.target.step.name,
            })}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onDisconnect?.(selectedFlowEdge.source.step.id, selectedFlowEdge.target.step.id);
              setSelectedEdge(null);
            }}
            style={{
              position: 'absolute',
              left: pan.x + selectedEdgePosition.x * zoom - 13,
              top: pan.y + selectedEdgePosition.y * zoom + 12,
              zIndex: 10,
              width: 26,
              height: 26,
              padding: 0,
              border: '1px solid var(--lk-accent)',
              borderRadius: 99,
              background: 'var(--lk-panel-solid)',
              color: 'var(--lk-accent)',
              cursor: 'pointer',
              font: '600 18px/1 var(--lk-ff)',
              boxShadow: '0 1px 4px color-mix(in oklab, var(--lk-bg) 75%, transparent)',
            }}
          >
            ×
          </button>
        ) : null}
      </div>
      {editingStepEditable ? (
        <StepEditModal
          step={editingStepEditable}
          agents={agents}
          agencies={agencies.filter((agency) => agency.id !== editingStepEditable.agencyId)}
          parallelSteps={steps.filter((step) => step.parentId === editingStepEditable.id)}
          onClose={() => onStepClick?.(null)}
          onUpdateStep={onUpdateStep}
          onDeleteStep={onDeleteStep}
          isEntry={entryStepId === editingStepEditable.id}
          onSetEntryStep={onSetEntryStep}
          isSaving={isSaving}
          allowedNextCount={(editingStepEditable.allowedNextStepIds ?? []).length}
        />
      ) : null}
    </div>
  );
}
