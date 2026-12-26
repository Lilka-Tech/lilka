import { useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { HandoffOverlayTelemetry, HandoffTargetBox } from '@/shared/models/handoff.schema';
import styles from './HandoffOverlayLayer.module.css';

type Tone = HandoffOverlayTelemetry['tone'];

interface ResolvedBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ResolvedPoint {
  x: number;
  y: number;
}

interface CursorVisual {
  x: number;
  y: number;
  label?: string;
  tone: Tone;
}

interface HighlightVisual extends ResolvedBox {
  label?: string;
  tone: Tone;
}

interface RippleVisual {
  id: number;
  x: number;
  y: number;
}

interface DragVisual {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
}

interface GuideCalloutVisual {
  x: number;
  y: number;
  label: string;
}

interface OverlayVisualState {
  cursor: CursorVisual | null;
  highlight: HighlightVisual | null;
  ripple: RippleVisual | null;
  drag: DragVisual | null;
  guideCallout: GuideCalloutVisual | null;
}

interface TelemetryRenderContext {
  readonly telemetry: HandoffOverlayTelemetry;
  readonly tone: Tone;
  readonly box: ResolvedBox | null;
  readonly pt: ResolvedPoint | null;
  readonly normalizedHint: boolean;
  readonly vw: number;
  readonly vh: number;
  readonly rippleId: number;
}

const EMPTY_STATE: OverlayVisualState = {
  cursor: null,
  highlight: null,
  ripple: null,
  drag: null,
  guideCallout: null,
};

const DEFAULT_TTL_BY_KIND = new Map<HandoffOverlayTelemetry['kind'], number>([
  ['guide_callout', 5_000],
  ['ripple', 1_200],
  ['drag_preview', 1_600],
  ['cursor', 3_500],
  ['highlight', 2_400],
]);

const TONE_BOX_CLASS = new Map<Tone, string>([
  ['guide', styles.highlightGuide],
  ['confirm', styles.highlightConfirm],
]);

const TONE_PILL_CLASS = new Map<Tone, string>([
  ['guide', styles.actionPillGuide],
  ['confirm', styles.actionPillConfirm],
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveBox(box: HandoffTargetBox | undefined, vw: number, vh: number): ResolvedBox | null {
  if (!box) return null;
  const scaleX = box.normalized ? vw : 1;
  const scaleY = box.normalized ? vh : 1;
  return {
    left: clamp(box.x * scaleX, 0, Math.max(0, vw - 12)),
    top: clamp(box.y * scaleY, 0, Math.max(0, vh - 12)),
    width: Math.min(Math.max(12, box.width * scaleX), vw),
    height: Math.min(Math.max(12, box.height * scaleY), vh),
  };
}

function isUnitInterval(value: number): boolean {
  return value > 0 && value <= 1;
}

function resolveExplicitPoint(x: number, y: number, normalizedHint: boolean, vw: number, vh: number): ResolvedPoint {
  const normalized = normalizedHint || (isUnitInterval(x) && isUnitInterval(y));
  const scaleX = normalized ? vw : 1;
  const scaleY = normalized ? vh : 1;
  return { x: clamp(x * scaleX, 0, vw), y: clamp(y * scaleY, 0, vh) };
}

function resolvePoint(
  x: number | undefined,
  y: number | undefined,
  box: ResolvedBox | null,
  normalizedHint: boolean,
  vw: number,
  vh: number,
): ResolvedPoint | null {
  if (typeof x === 'number' && typeof y === 'number') return resolveExplicitPoint(x, y, normalizedHint, vw, vh);
  return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
}

function makeCursor(ctx: TelemetryRenderContext, fallback: CursorVisual | null): CursorVisual | null {
  return ctx.pt ? { x: ctx.pt.x, y: ctx.pt.y, label: ctx.telemetry.label, tone: ctx.tone } : fallback;
}

type TelemetryStateReducer = (prev: OverlayVisualState, ctx: TelemetryRenderContext) => OverlayVisualState;

function resolveCalloutAnchorY(ctx: TelemetryRenderContext): number {
  if (ctx.box) return ctx.box.top - 10;
  if (ctx.pt) return ctx.pt.y - 16;
  return ctx.vh / 2;
}

function applyGuideCallout(prev: OverlayVisualState, ctx: TelemetryRenderContext): OverlayVisualState {
  const rawX = ctx.pt ? ctx.pt.x : ctx.vw / 2;
  const calloutX = clamp(rawX, 80, Math.max(80, ctx.vw - 80));
  return {
    ...prev,
    highlight: ctx.box ? { ...ctx.box, tone: 'guide' } : null,
    guideCallout: { x: calloutX, y: Math.max(44, resolveCalloutAnchorY(ctx)), label: ctx.telemetry.label || 'Aqui' },
  };
}

function applyDragPreview(prev: OverlayVisualState, ctx: TelemetryRenderContext): OverlayVisualState {
  const endPt = resolvePoint(ctx.telemetry.endX, ctx.telemetry.endY, null, ctx.normalizedHint, ctx.vw, ctx.vh);
  return {
    ...prev,
    cursor: makeCursor(ctx, prev.cursor),
    drag: ctx.pt && endPt ? { x1: ctx.pt.x, y1: ctx.pt.y, x2: endPt.x, y2: endPt.y, label: ctx.telemetry.label } : null,
  };
}

const TELEMETRY_REDUCERS = new Map<HandoffOverlayTelemetry['kind'], TelemetryStateReducer>([
  ['clear', () => EMPTY_STATE],
  ['cursor', (prev, ctx) => ({ ...prev, cursor: makeCursor(ctx, prev.cursor) })],
  [
    'highlight',
    (prev, ctx) => ({
      ...prev,
      highlight: ctx.box ? { ...ctx.box, label: ctx.telemetry.label, tone: ctx.tone } : null,
      cursor: makeCursor(ctx, prev.cursor),
    }),
  ],
  [
    'ripple',
    (prev, ctx) => ({
      ...prev,
      highlight: ctx.box ? { ...ctx.box, label: ctx.telemetry.label, tone: ctx.tone } : prev.highlight,
      cursor: makeCursor(ctx, prev.cursor),
      ripple: ctx.pt ? { id: ctx.rippleId, x: ctx.pt.x, y: ctx.pt.y } : null,
    }),
  ],
  ['drag_preview', applyDragPreview],
  ['guide_callout', applyGuideCallout],
]);

function buildTelemetryRenderContext(telemetry: HandoffOverlayTelemetry, rippleId: number): TelemetryRenderContext {
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const box = resolveBox(telemetry.box, vw, vh);
  const normalizedHint = telemetry.box?.normalized === true;
  return {
    telemetry,
    tone: telemetry.tone ?? 'action',
    box,
    pt: resolvePoint(telemetry.x, telemetry.y, box, normalizedHint, vw, vh),
    normalizedHint,
    vw,
    vh,
    rippleId,
  };
}

function computeNextVisualState(prev: OverlayVisualState, telemetry: HandoffOverlayTelemetry, rippleId: number): OverlayVisualState {
  const reducer = TELEMETRY_REDUCERS.get(telemetry.kind);
  return reducer ? reducer(prev, buildTelemetryRenderContext(telemetry, rippleId)) : prev;
}

function DragVectorOverlay({ drag }: { drag: DragVisual }) {
  const angle = Math.atan2(drag.y2 - drag.y1, drag.x2 - drag.x1);
  const headLen = 11;
  const a1x = drag.x2 - headLen * Math.cos(angle - Math.PI / 6);
  const a1y = drag.y2 - headLen * Math.sin(angle - Math.PI / 6);
  const a2x = drag.x2 - headLen * Math.cos(angle + Math.PI / 6);
  const a2y = drag.y2 - headLen * Math.sin(angle + Math.PI / 6);

  return (
    <svg className={styles.dragSvg} aria-hidden="true">
      <line x1={drag.x1} y1={drag.y1} x2={drag.x2} y2={drag.y2} className={styles.dragPath} />
      <circle cx={drag.x1} cy={drag.y1} r={5} fill="rgba(100, 210, 255, 0.9)" />
      <polygon points={`${drag.x2},${drag.y2} ${a1x},${a1y} ${a2x},${a2y}`} fill="rgba(100, 210, 255, 0.95)" />
    </svg>
  );
}

function VirtualCursor({ cursor }: { cursor: CursorVisual }) {
  const pillTone = TONE_PILL_CLASS.get(cursor.tone) ?? '';
  return (
    <div className={styles.cursorWrap} style={{ transform: `translate3d(${cursor.x}px, ${cursor.y}px, 0)` }}>
      <svg className={styles.cursorIcon} viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 3.5L19.5 11.2L12.6 13.4L9.8 20.2L4 3.5Z" fill="#64d2ff" stroke="#121316" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      {cursor.label ? <span className={`${styles.actionPill} ${pillTone}`}>{cursor.label}</span> : null}
    </div>
  );
}

function HighlightFrame({ highlight }: { highlight: HighlightVisual }) {
  const boxTone = TONE_BOX_CLASS.get(highlight.tone) ?? '';
  return (
    <div
      className={`${styles.highlightBox} ${boxTone}`}
      style={{
        left: `${highlight.left}px`,
        top: `${highlight.top}px`,
        width: `${highlight.width}px`,
        height: `${highlight.height}px`,
      }}
    >
      {highlight.label ? <span className={styles.boxTag}>{highlight.label}</span> : null}
    </div>
  );
}

function GuideCalloutOverlay({ callout }: { callout: GuideCalloutVisual }) {
  return (
    <div className={styles.guideCallout} style={{ left: `${callout.x}px`, top: `${callout.y}px` }}>
      <span className={styles.guideBeacon} />
      <span>{callout.label}</span>
    </div>
  );
}

function RippleOverlay({ ripple }: { ripple: RippleVisual }) {
  return <div key={ripple.id} className={styles.ripple} style={{ left: `${ripple.x}px`, top: `${ripple.y}px` }} />;
}

function resolveTelemetryTtl(telemetry: HandoffOverlayTelemetry): number {
  return telemetry.ttlMs ?? DEFAULT_TTL_BY_KIND.get(telemetry.kind) ?? 2_400;
}

function useOverlayVisualState(): OverlayVisualState {
  const handoffApi = getElectronAPI()?.handoff;
  const [visual, setVisual] = useState<OverlayVisualState>(EMPTY_STATE);
  const rippleCounterRef = useRef(0);
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    };

    const offTelemetry = handoffApi?.onOverlayTelemetry((telemetry) => {
      clearTimer();
      rippleCounterRef.current += 1;
      const rippleId = rippleCounterRef.current;
      setVisual((prev) => computeNextVisualState(prev, telemetry, rippleId));
      if (telemetry.kind !== 'clear') {
        expiryTimerRef.current = setTimeout(() => setVisual(EMPTY_STATE), resolveTelemetryTtl(telemetry));
      }
    });

    return () => {
      clearTimer();
      offTelemetry?.();
    };
  }, [handoffApi]);

  return visual;
}

export function HandoffOverlayLayer() {
  const visual = useOverlayVisualState();
  return (
    <div className={styles.layer} aria-hidden="true">
      {visual.drag && <DragVectorOverlay drag={visual.drag} />}
      {visual.highlight && <HighlightFrame highlight={visual.highlight} />}
      {visual.ripple && <RippleOverlay ripple={visual.ripple} />}
      {visual.guideCallout && <GuideCalloutOverlay callout={visual.guideCallout} />}
      {visual.cursor && <VirtualCursor cursor={visual.cursor} />}
    </div>
  );
}
