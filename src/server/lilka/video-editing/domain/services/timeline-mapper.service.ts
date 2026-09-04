import { Injectable } from '@nestjs/common';
import type { EditDecisions, MaterialAnalysis, SemanticAnchor, TimeRange } from '@/server/shared/schemas/video-editing.schema';

export type SourceTimelineSegment = {
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
};

export type TimelineMapperResult = {
  keptRanges: TimeRange[];
  segments: SourceTimelineSegment[];
  durationSeconds: number;
};

@Injectable()
export class TimelineMapperService {
  buildFromEditDecisions(edit: EditDecisions): TimelineMapperResult {
    const removalRanges = [...edit.removals]
      .map((removal) => removal.sourceRange)
      .filter((range) => range.end > range.start)
      .sort((left, right) => left.start - right.start);

    const orderedSelections = this.orderSelections(edit);
    const keptRanges = orderedSelections
      .map((range) => this.subtractRemovals(range, removalRanges))
      .flat()
      .filter((range) => range.end > range.start);

    let timelineCursor = 0;
    const segments: SourceTimelineSegment[] = keptRanges.map((range) => {
      const duration = range.end - range.start;
      const segment: SourceTimelineSegment = {
        sourceStart: range.start,
        sourceEnd: range.end,
        timelineStart: timelineCursor,
        timelineEnd: timelineCursor + duration,
      };
      timelineCursor += duration;
      return segment;
    });

    return {
      keptRanges,
      segments,
      durationSeconds: timelineCursor,
    };
  }

  sourceToTimeline(sourceTime: number, segments: SourceTimelineSegment[]): number | null {
    for (const segment of segments) {
      if (sourceTime >= segment.sourceStart && sourceTime <= segment.sourceEnd) {
        return segment.timelineStart + (sourceTime - segment.sourceStart);
      }
    }
    return null;
  }

  resolveSemanticAnchor(anchor: SemanticAnchor, analysis: MaterialAnalysis, segments: SourceTimelineSegment[]): number | null {
    const semantic = analysis.semanticSegments.find((item) => item.id === anchor.semanticSegmentId);
    if (!semantic) return null;
    return this.sourceToTimeline(semantic.start + anchor.offset, segments);
  }

  resolveSourceAnchor(
    anchor: { sourceRange: TimeRange; semanticSegmentId?: string },
    segments: SourceTimelineSegment[],
    offset = 0,
  ): number | null {
    return this.sourceToTimeline(anchor.sourceRange.start + offset, segments);
  }

  private orderSelections(edit: EditDecisions): TimeRange[] {
    const selections = [...edit.sourceSelections];
    if (edit.reorderings.length === 0) {
      return selections.map((selection) => selection.sourceRange).sort((left, right) => left.start - right.start);
    }

    const byId = new Map(edit.sourceSelections.map((selection) => [selection.id, selection.sourceRange] as const));
    const reordered: TimeRange[] = [];
    const consumed = new Set<string>();

    for (const reorder of edit.reorderings) {
      for (const selectionId of reorder.selectionIds) {
        const range = byId.get(selectionId);
        if (!range) continue;
        reordered.push(range);
        consumed.add(selectionId);
      }
    }

    for (const selection of selections) {
      if (consumed.has(selection.id)) continue;
      reordered.push(selection.sourceRange);
    }

    return reordered;
  }

  private subtractRemovals(range: TimeRange, removals: TimeRange[]): TimeRange[] {
    let parts: TimeRange[] = [range];
    for (const removal of removals) {
      parts = parts.flatMap((part) => {
        if (removal.end <= part.start || removal.start >= part.end) return [part];
        const next: TimeRange[] = [];
        if (removal.start > part.start) next.push({ start: part.start, end: Math.min(removal.start, part.end) });
        if (removal.end < part.end) next.push({ start: Math.max(removal.end, part.start), end: part.end });
        return next;
      });
    }
    return parts.filter((part) => part.end > part.start);
  }
}
