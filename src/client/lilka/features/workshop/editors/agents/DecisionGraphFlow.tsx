import type { PointerEvent as ReactPointerEvent, WheelEvent } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import type { DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { decisionQuestionPorts, groupMemberPorts } from '@/server/shared/types/decision-graph';

/**
 * A read-and-select flow view for a decision graph, styled after the agency DAG:
 * layered nodes with drawn SVG connectors, pan/zoom, and dotted-grid canvas. Each
 * connector is labelled with the answer (port) that takes it. Selecting a node
 * bubbles up so the surrounding editor can open that node's inline editor.
 *
 * Kept intentionally presentational: all graph mutations stay in the editor; this
 * view only lays out, draws, and reports selection/entry intents.
 */

export type FlowKindLabels = Record<DecisionGraphNode['kind'], string>;

interface FlowNode {
  node: DecisionGraphNode;
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
interface FlowEdge {
  id: string;
  from: string;
  to: string;
  port: string;
  label: string;
  enabled: boolean;
  source: FlowNode;
  target: FlowNode;
}

const NODE_WIDTH = 236;
const NODE_HEIGHT = 96;
const COLUMN_GAP = 96;
const ROW_GAP = 34;
const TOP = 40;
const LEFT = 40;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.4;
const ARC_K = 0.5522847498;

function isTerminal(node: DecisionGraphNode): boolean {
  return node.kind === 'terminal';
}

/**
 * Output ports a node can route from, in the order the inline editor lists them.
 * Kept in sync with the editor's `answerVariations` (same runtime port tokens) so
 * a drag-connect targets the same ports the dropdown fallback offers. Terminals
 * have none. This is the only routing knowledge the flow needs; the actual edge
 * mutation stays in the editor via `onConnect` → `routeAnswer`.
 */
function outputPorts(node: DecisionGraphNode): string[] {
  if (node.kind === 'terminal') return [];
  if (node.kind === 'tool') return ['success', 'error'];
  if (node.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'];
  if (node.kind === 'score') return [...node.ranges.map((range) => range.id), 'error', 'abstain'];
  if (node.kind === 'group') return [...node.members.flatMap((member) => groupMemberPorts(member).map((port) => `${member.id}:${port}`)), 'error', 'abstain'];
  if (node.kind === 'decision') {
    const routes = node.assembly?.routes ?? [];
    const plans = node.assembly?.toolPlans ?? [];
    // With routes/plans declared, expose their ports; otherwise fall back to composite
    // per-question ports (group-like migration path). Node-level error/abstain always apply.
    const assemblyPorts = [...routes.map((route) => `route:${route.id}`), ...plans.flatMap((plan) => [`plan:${plan.id}:success`, `plan:${plan.id}:error`])];
    const questionPorts = routes.length === 0 ? node.questions.flatMap((q) => decisionQuestionPorts(q).map((port) => `${q.id}:${port}`)) : [];
    return [...assemblyPorts, ...questionPorts, 'error', 'abstain'];
  }
  return [...node.options.map((option) => option.id), ...node.sources, ...(node.sources.includes('schema_arguments') ? ['selected'] : []), 'error', 'abstain'];
}

/**
 * When the user drags from a node's single output dot to a target, pick which
 * answer port to route: prefer the first port that has no edge yet (so repeated
 * drags fill ports left-to-right), else fall back to the first port. Returns null
 * only for terminals (no outputs).
 */
function portForDragConnect(node: DecisionGraphNode, routedPorts: Set<string>): string | null {
  const ports = outputPorts(node);
  if (ports.length === 0) return null;
  return ports.find((port) => !routedPorts.has(port)) ?? ports[0];
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(2))));
}
function connectorY(node: FlowNode): number {
  return node.y + node.height / 2;
}
function clampCorner(...values: number[]): number {
  return Math.min(26, Math.max(12, Math.min(...values)));
}

function roundedElbowPath(waypoints: Array<{ x: number; y: number }>, maxRadius = 22): string {
  if (waypoints.length < 2) return '';
  if (waypoints.length === 2) return `M ${waypoints[0].x} ${waypoints[0].y} L ${waypoints[1].x} ${waypoints[1].y}`;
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
  const bend = Math.max(40, Math.abs(x2 - x1) * 0.4);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

/** Feedback edge (loops back to an earlier or same layer): dip under the flow. */
function backPath(x1: number, y1: number, x2: number, y2: number, laneY: number): string {
  const approachX = x2 + 26;
  const hx1 = x1 + 22;
  return roundedElbowPath([
    { x: x1, y: y1 },
    { x: hx1, y: y1 },
    { x: hx1, y: laneY },
    { x: approachX, y: laneY },
    { x: approachX, y: y2 },
    { x: x2, y: y2 },
  ]);
}

function branchPath(x1: number, y1: number, x2: number, y2: number): string {
  const trunkX = x1 + Math.min(52, Math.max(26, (x2 - x1) * 0.34));
  return roundedElbowPath([
    { x: x1, y: y1 },
    { x: trunkX, y: y1 },
    { x: trunkX, y: y2 },
    { x: x2, y: y2 },
  ]);
}

/** Layer assignment: BFS from entry over forward edges; terminals pushed to the last layer. */
function assignLayers(graph: DecisionGraphV1): Map<string, number> {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), edge.to]);
  const layers = new Map<string, number>();
  const executable = graph.nodes.filter((node) => !isTerminal(node));
  const incoming = new Set(
    graph.edges
      .filter((edge) => {
        const target = byId.get(edge.to);
        return target && !isTerminal(target);
      })
      .map((edge) => edge.to),
  );
  const entry = (graph.entryNodeId && byId.get(graph.entryNodeId)) || executable.find((node) => !incoming.has(node.id)) || executable[0];
  const queue: Array<{ id: string; depth: number }> = entry ? [{ id: entry.id, depth: 0 }] : [];
  const seen = new Set<string>();
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    const { id, depth } = current;
    const node = byId.get(id);
    if (!node || isTerminal(node)) continue;
    layers.set(id, Math.max(layers.get(id) ?? 0, depth));
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of adjacency.get(id) ?? []) {
      const target = byId.get(next);
      if (target && !isTerminal(target)) queue.push({ id: next, depth: depth + 1 });
    }
  }
  // Any executable node not reached from entry still gets a column.
  for (const node of executable) if (!layers.has(node.id)) layers.set(node.id, 0);
  const terminalLayer = Math.max(0, ...layers.values()) + 1;
  for (const node of graph.nodes) if (isTerminal(node)) layers.set(node.id, terminalLayer);
  return layers;
}

export function buildDecisionFlowLayout(graph: DecisionGraphV1): {
  nodes: FlowNode[];
  edges: FlowEdge[];
  width: number;
  height: number;
} {
  const layers = assignLayers(graph);
  const byLayer = new Map<number, DecisionGraphNode[]>();
  for (const node of graph.nodes) {
    const layer = layers.get(node.id) ?? 0;
    byLayer.set(layer, [...(byLayer.get(layer) ?? []), node]);
  }
  const layerEntries = [...byLayer.entries()].sort(([a], [b]) => a - b);
  const nodes: FlowNode[] = [];
  let x = LEFT;
  for (const [layer, layerNodes] of layerEntries) {
    let y = TOP;
    for (const node of layerNodes) {
      nodes.push({ node, layer, x, y, width: NODE_WIDTH, height: NODE_HEIGHT });
      y += NODE_HEIGHT + ROW_GAP;
    }
    x += NODE_WIDTH + COLUMN_GAP;
  }
  const nodeById = new Map(nodes.map((flowNode) => [flowNode.node.id, flowNode]));
  const edges: FlowEdge[] = [];
  for (const edge of graph.edges) {
    const source = nodeById.get(edge.from);
    const target = nodeById.get(edge.to);
    if (!source || !target) continue;
    edges.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      port: edge.port,
      label: edge.port,
      enabled: edge.enabled,
      source,
      target,
    });
  }
  const width = Math.max(640, ...nodes.map((node) => node.x + node.width + LEFT));
  const bottomReserve = edges.some((edge) => edge.target.layer <= edge.source.layer) ? Math.max(0, ...nodes.map((node) => node.y + node.height)) + 96 : 0;
  const height = Math.max(360, ...nodes.map((node) => node.y + node.height + TOP), bottomReserve);
  return { nodes, edges, width, height };
}

function edgePath(edge: FlowEdge, laneY: number): string {
  const x1 = edge.source.x + edge.source.width;
  const y1 = connectorY(edge.source);
  const x2 = edge.target.x;
  const y2 = connectorY(edge.target);
  if (edge.target.layer <= edge.source.layer) return backPath(x1, y1, x2, y2, laneY);
  if (Math.abs(y2 - y1) > 14) return branchPath(x1, y1, x2, y2);
  return smoothBezierPath(x1, y1, x2, y2);
}

function edgeLabelPosition(edge: FlowEdge, laneY: number): { x: number; y: number } {
  const x1 = edge.source.x + edge.source.width;
  const y1 = connectorY(edge.source);
  const x2 = edge.target.x;
  const y2 = connectorY(edge.target);
  if (edge.target.layer <= edge.source.layer) return { x: (x1 + x2) / 2, y: laneY - 8 };
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 8 };
}

const KIND_ACCENT: Record<DecisionGraphNode['kind'], string> = {
  choice: 'var(--lk-accent)',
  noul: '#0ea5a4',
  score: '#d97706',
  group: '#2563eb',
  tool: '#7c3aed',
  terminal: 'var(--lk-fg-3)',
  decision: '#db2777',
};

function nodeEyebrow(node: DecisionGraphNode, isEntry: boolean, layer: number): string {
  if (node.kind === 'terminal') return node.result === 'blocked' ? uiText('decisionFlow.blocked') : uiText('decisionFlow.completed');
  // "Step" is the node's distance (in layers) from the entry; the entry is Step 1.
  if (isEntry) return uiText('decisionFlow.stepEntry');
  return uiText('decisionFlow.stepIndex', { n: layer + 1 });
}
function nodeTitle(node: DecisionGraphNode): string {
  if (node.kind === 'terminal') return node.result === 'blocked' ? uiText('decisionFlow.blocked') : uiText('decisionFlow.completed');
  if (node.kind === 'tool') return node.toolId;
  return node.id;
}
function nodeSubtitle(node: DecisionGraphNode): string {
  if (node.kind === 'terminal') return node.reason ?? '';
  if (node.kind === 'tool') return `${uiText('decisionFlow.argumentSource')}: ${node.argumentSource}`;
  if (node.kind === 'group') return node.prompt ?? uiText('decisionFlow.groupMembersHeading');
  if (node.kind === 'decision') return node.prompt ?? node.id;
  return node.prompt;
}

export function DecisionGraphFlow({
  graph,
  edgeLabels,
  selectedNodeId,
  onSelectNode,
  invalidNodeIds,
  orphanPorts,
  unreachableNodeIds,
  onConnect,
}: {
  graph: DecisionGraphV1;
  edgeLabels: Record<string, string>;
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
  invalidNodeIds?: ReadonlySet<string>;
  orphanPorts?: ReadonlySet<string>;
  unreachableNodeIds?: ReadonlySet<string>;
  // Drag-connect callback. When present (edit mode), dragging from a node's output
  // dot onto another node routes an answer by reusing the editor's routeAnswer.
  // Absent in preview → drag is disabled and only pan/zoom/select remain.
  onConnect?: (from: string, port: string, to: string) => void;
}) {
  const [zoom, setZoom] = useState(0.9);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  // Active drag-connect gesture: the source node id + the port we will route, and
  // the current pointer position (in surface coordinates) for the rubber-band line.
  const [connectDrag, setConnectDrag] = useState<{
    from: string;
    port: string;
    x: number;
    y: number;
  } | null>(null);
  const connectDragRef = useRef<{
    from: string;
    port: string;
    x: number;
    y: number;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const hasFramed = useRef(false);
  const panStart = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const flow = useMemo(() => buildDecisionFlowLayout(graph), [graph]);

  // Assign back-edge lanes so multiple feedback arrows do not overlap.
  const laneYs = useMemo(() => {
    const bottom = Math.max(0, ...flow.nodes.map((node) => node.y + node.height));
    const backEdges = flow.edges.filter((edge) => edge.target.layer <= edge.source.layer);
    const map = new Map<string, number>();
    backEdges.forEach((edge, index) => {
      map.set(edge.id, bottom + 26 + index * 22);
    });
    return map;
  }, [flow]);

  const frame = useCallback(() => {
    if (!viewport.width || !viewport.height) return;
    const nextZoom = clampZoom(Math.min(1, (viewport.width - 80) / flow.width, (viewport.height - 80) / flow.height));
    setZoom(nextZoom);
    setPan({
      x: Math.max(32, (viewport.width - flow.width * nextZoom) / 2),
      y: Math.max(28, (viewport.height - flow.height * nextZoom) / 2),
    });
  }, [flow.height, flow.width, viewport.height, viewport.width]);

  useLayoutEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const sync = () => setViewport({ width: element.clientWidth, height: element.clientHeight });
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!hasFramed.current && viewport.width && viewport.height) {
      hasFramed.current = true;
      frame();
    }
  }, [frame, viewport.height, viewport.width]);

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, input, textarea, select, a')) return;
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

  // Ports already carrying an edge, per node — used to pick the next free port
  // when the user drag-connects from a node's output dot.
  const routedPortsByNode = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const edge of graph.edges) {
      const set = map.get(edge.from) ?? new Set<string>();
      set.add(edge.port);
      map.set(edge.from, set);
    }
    return map;
  }, [graph.edges]);

  // Visual group lanes: a bounding rectangle drawn behind every set of question
  // nodes that share a groupId, ordered by groupOrder. Purely presentational —
  // it does not alter layout, edges, or the per-node provider calls.
  const groupBoxes = useMemo(() => {
    const groups = new Map<string, FlowNode[]>();
    for (const flowNode of flow.nodes) {
      const groupId = 'groupId' in flowNode.node ? flowNode.node.groupId : undefined;
      if (!groupId) continue;
      groups.set(groupId, [...(groups.get(groupId) ?? []), flowNode]);
    }
    const pad = 16;
    return [...groups.entries()].map(([groupId, members]) => {
      const ordered = [...members].sort((a, b) => {
        const ao = 'groupOrder' in a.node ? (a.node.groupOrder ?? 0) : 0;
        const bo = 'groupOrder' in b.node ? (b.node.groupOrder ?? 0) : 0;
        return ao - bo;
      });
      const left = Math.min(...members.map((member) => member.x)) - pad;
      const top = Math.min(...members.map((member) => member.y)) - pad - 14;
      const right = Math.max(...members.map((member) => member.x + member.width)) + pad;
      const bottom = Math.max(...members.map((member) => member.y + member.height)) + pad;
      return {
        groupId,
        left,
        top,
        width: right - left,
        height: bottom - top,
        memberIds: ordered.map((member) => member.node.id),
      };
    });
  }, [flow.nodes]);

  // Translate a pointer event into surface (pre-transform) coordinates so the
  // rubber-band line and hit-testing line up with laid-out node rectangles.
  const toSurface = useCallback(
    (event: ReactPointerEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (event.clientX - rect.left - pan.x) / zoom,
        y: (event.clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom],
  );

  const beginConnect = (event: ReactPointerEvent<HTMLElement>, source: FlowNode) => {
    if (!onConnect) return;
    event.stopPropagation();
    event.preventDefault();
    const port = portForDragConnect(source.node, routedPortsByNode.get(source.node.id) ?? new Set());
    if (!port) return;
    const point = toSurface(event);
    const drag = { from: source.node.id, port, x: point.x, y: point.y };
    connectDragRef.current = drag;
    setConnectDrag(drag);
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  };
  const moveConnect = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!connectDragRef.current) return;
    const point = toSurface(event);
    setConnectDrag((current) => (current ? { ...current, x: point.x, y: point.y } : current));
  };
  const dropConnect = (target: FlowNode) => {
    const drag = connectDragRef.current;
    if (!drag || !onConnect) return;
    if (target.node.id !== drag.from) onConnect(drag.from, drag.port, target.node.id);
    connectDragRef.current = null;
    setConnectDrag(null);
  };
  const cancelConnect = () => {
    connectDragRef.current = null;
    setConnectDrag(null);
  };

  return (
    <div className="lk-decision-flow">
      <div className="lk-decision-flow__toolbar">
        <span className="lk-decision-flow__hint">{uiText('decisionFlow.canvasHint')}</span>
        <div className="lk-decision-flow__zoom">
          <button type="button" aria-label={uiText('components.zoom.out.6a1d87')} onClick={() => setZoom((current) => clampZoom(current - 0.1))}>
            −
          </button>
          <button type="button" onClick={frame}>
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" aria-label={uiText('components.zoom.in.3f2e3f')} onClick={() => setZoom((current) => clampZoom(current + 0.1))}>
            +
          </button>
        </div>
      </div>
      <div
        ref={canvasRef}
        className="lk-decision-flow__canvas"
        role="application"
        aria-label={uiText('decisionFlow.diagramCanvas')}
        onPointerDown={startPan}
        onPointerMove={(event) => {
          movePan(event);
          moveConnect(event);
        }}
        onPointerUp={() => {
          stopPan();
          cancelConnect();
        }}
        onPointerCancel={() => {
          stopPan();
          cancelConnect();
        }}
        onWheel={wheel}
        style={{ cursor: panning ? 'grabbing' : 'grab' }}
      >
        <div
          className="lk-decision-flow__surface"
          style={{
            width: flow.width,
            height: flow.height,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {groupBoxes.map((box) => (
            <div
              key={box.groupId}
              className="lk-decision-flow__group"
              data-group-id={box.groupId}
              title={uiText('decisionFlow.groupLaneLabel', {
                id: box.groupId,
              })}
              style={{
                left: box.left,
                top: box.top,
                width: box.width,
                height: box.height,
              }}
            >
              <span className="lk-decision-flow__group-label">{box.groupId}</span>
            </div>
          ))}
          <svg className="lk-decision-flow__edges" style={{ width: flow.width, height: flow.height }} aria-hidden="true">
            <defs>
              <marker
                id="decision-flow-arrow"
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
              const laneY = laneYs.get(edge.id) ?? 0;
              const path = edgePath(edge, laneY);
              const labelPos = edgeLabelPosition(edge, laneY);
              const isBack = edge.target.layer <= edge.source.layer;
              const stroke = edge.enabled ? 'var(--lk-accent)' : 'var(--lk-fg-4, var(--lk-fg-3))';
              const text = uiText('decisionFlow.portLabelIf', {
                answer: edgeLabels[edge.id] ?? edge.label,
              });
              return (
                <g key={edge.id}>
                  <path
                    d={path}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={edge.enabled ? (isBack ? '7 5' : undefined) : '3 4'}
                    markerEnd="url(#decision-flow-arrow)"
                  />
                  <g transform={`translate(${labelPos.x}, ${labelPos.y})`}>
                    <rect
                      x={-textWidth(text) / 2}
                      y={-9}
                      width={textWidth(text)}
                      height={17}
                      rx={8}
                      fill="var(--lk-bg-2)"
                      stroke="var(--lk-border)"
                      strokeWidth="1"
                    />
                    <text x={0} y={3} textAnchor="middle" fontSize="10.5" fill="var(--lk-fg-2)" style={{ fontFamily: 'var(--lk-ff)' }}>
                      {text}
                    </text>
                  </g>
                </g>
              );
            })}
            {connectDrag
              ? (() => {
                  const source = flow.nodes.find((flowNode) => flowNode.node.id === connectDrag.from);
                  if (!source) return null;
                  const x1 = source.x + source.width;
                  const y1 = connectorY(source);
                  return (
                    <path
                      className="lk-decision-flow__connect-line"
                      d={smoothBezierPath(x1, y1, connectDrag.x, connectDrag.y)}
                      fill="none"
                      stroke="var(--lk-accent)"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                    />
                  );
                })()
              : null}
          </svg>
          {flow.nodes.map((flowNode) => {
            const { node } = flowNode;
            const isEntry = graph.entryNodeId === node.id;
            const selected = selectedNodeId === node.id;
            const invalid = invalidNodeIds?.has(node.id);
            const unreachable = !isEntry && unreachableNodeIds?.has(node.id);
            const orphanHere = orphanPorts ? countOrphansForNode(orphanPorts, node.id) : 0;
            const accent = KIND_ACCENT[node.kind];
            const isConnectTarget = Boolean(connectDrag) && connectDrag?.from !== node.id;
            return (
              <button
                type="button"
                key={node.id}
                className="lk-decision-flow__node"
                data-selected={selected || undefined}
                data-entry={isEntry || undefined}
                data-unreachable={unreachable || undefined}
                data-orphan={orphanHere > 0 || undefined}
                data-connect-target={isConnectTarget || undefined}
                aria-label={uiText('decisionFlow.nodeLabel', {
                  kind: node.kind,
                  id: node.id,
                })}
                aria-pressed={selected}
                onClick={() => onSelectNode?.(selected ? null : node.id)}
                onPointerUp={() => dropConnect(flowNode)}
                style={{
                  left: flowNode.x,
                  top: flowNode.y,
                  width: flowNode.width,
                  minHeight: flowNode.height,
                  borderColor: invalid || unreachable ? 'var(--lk-err)' : selected ? 'var(--lk-accent)' : 'var(--lk-border-strong)',
                  boxShadow: selected ? '0 0 0 2px color-mix(in oklab, var(--lk-accent) 18%, transparent)' : 'var(--lk-sh-1)',
                }}
              >
                <span
                  className="lk-decision-flow__eyebrow"
                  style={{ color: isEntry ? 'var(--lk-accent)' : accent }}
                  title={node.kind === 'terminal' ? undefined : uiText('decisionFlow.stepTitle')}
                >
                  {nodeEyebrow(node, isEntry, flowNode.layer)}
                </span>
                <strong className="lk-decision-flow__title">{nodeTitle(node)}</strong>
                <span className="lk-decision-flow__subtitle">{nodeSubtitle(node) || uiText('console.no.instructions.9cdba3')}</span>
                {unreachable ? (
                  <span
                    className="lk-decision-flow__badge lk-decision-flow__badge--unreachable"
                    role="note"
                    aria-label={uiText('decisionFlow.warnUnreachable')}
                  >
                    ⚠ {uiText('decisionFlow.warnUnreachable')}
                  </span>
                ) : null}
                {orphanHere > 0 ? (
                  <span className="lk-decision-flow__badge lk-decision-flow__badge--orphan" role="note" aria-label={uiText('decisionFlow.warnOrphanPort')}>
                    ⚠ {uiText('decisionFlow.warnOrphanPort')}
                  </span>
                ) : null}
                <span className="lk-decision-flow__dot lk-decision-flow__dot--in" aria-hidden="true" />
                {!isTerminal(node) ? (
                  onConnect ? (
                    <span
                      className="lk-decision-flow__dot lk-decision-flow__dot--out lk-decision-flow__dot--handle"
                      aria-hidden="true"
                      title={uiText('decisionFlow.dragConnectHint')}
                      style={{ background: accent }}
                      onPointerDown={(event) => beginConnect(event, flowNode)}
                    />
                  ) : (
                    <span className="lk-decision-flow__dot lk-decision-flow__dot--out" aria-hidden="true" style={{ background: accent }} />
                  )
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Rough label-chip width so the rounded background fits the answer text. */
function textWidth(text: string): number {
  return Math.max(28, text.length * 6.2 + 12);
}

/**
 * Count orphan (answer-with-no-enabled-destination) ports for a node. The editor
 * encodes each orphan as `${nodeId}\u0000${port}`; we only need presence here to
 * badge the node, so a prefix match on the shared key format is enough.
 */
function countOrphansForNode(orphanPorts: ReadonlySet<string>, nodeId: string): number {
  const prefix = `${nodeId}\u0000`;
  let count = 0;
  for (const key of orphanPorts) if (key.startsWith(prefix)) count += 1;
  return count;
}
