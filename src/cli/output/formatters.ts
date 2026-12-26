import type { TaskExecutionEvent } from '@/server/lilka/tasks/domain/dtos/task-execution.dto';
import type { ConversationGenerationTransportChunk } from '@/server/shared/types/message-generation.type';
import type { CliCanonicalTraceReport, CliIo, CliOutputMode, CliRunFormatter } from '../types';

function writeNdjson(io: CliIo, payload: Record<string, unknown>): void {
  io.stdoutWrite(`${JSON.stringify(payload)}\n`);
}

function toJsonSummaryOutput(report: CliCanonicalTraceReport, traceOut?: string | null): Record<string, unknown> {
  return {
    schemaVersion: report.schemaVersion,
    kind: report.kind,
    status: report.status,
    exitCode: report.exitCode,
    startedAt: report.startedAt,
    completedAt: report.completedAt,
    durationMs: report.durationMs,
    provider: report.provider,
    model: report.model,
    cwd: report.cwd,
    projectId: report.projectId,
    agentId: report.agentId,
    conversationId: report.conversationId,
    taskId: report.taskId,
    traceId: report.traceId,
    finalText: report.finalText,
    error: report.error,
    summary: report.summary,
    selfAuthoring: report.selfAuthoring,
    ...(traceOut ? { traceOut } : {}),
  };
}

const PRINTABLE_TASK_EVENT_KINDS = new Set(['step.started', 'step.completed', 'step.failed']);

function writeWithTrailingNewline(io: CliIo, text: string): void {
  io.stdoutWrite(text.endsWith('\n') ? text : `${text}\n`);
}

function shouldPrintTaskEvent(quiet: boolean, event: TaskExecutionEvent): boolean {
  if (quiet || !event.stepName) return false;
  return PRINTABLE_TASK_EVENT_KINDS.has(event.kind);
}

interface TextFormatterState {
  wroteText: boolean;
  endsWithNewline: boolean;
}

function shouldEmitFinalReportText(report: CliCanonicalTraceReport, wroteText: boolean): boolean {
  if (!report.finalText) return false;
  return report.kind === 'line' || !wroteText;
}

function writeTextFinalOutput(io: CliIo, report: CliCanonicalTraceReport, state: TextFormatterState): void {
  if (shouldEmitFinalReportText(report, state.wroteText)) {
    writeWithTrailingNewline(io, report.finalText);
    state.wroteText = true;
    state.endsWithNewline = true;
    return;
  }
  if (state.wroteText && !state.endsWithNewline) {
    io.stdoutWrite('\n');
  }
}

function writeTextCompletionError(io: CliIo, report: CliCanonicalTraceReport, quiet: boolean): void {
  if (report.error && !quiet) {
    io.stderrWrite(`Error: ${report.error}\n`);
  }
}

function createTextRunFormatter(io: CliIo, quiet: boolean): CliRunFormatter {
  const state: TextFormatterState = { wroteText: false, endsWithNewline: true };

  return {
    onStart() {},
    onChatChunk(chunk: ConversationGenerationTransportChunk) {
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text.length > 0) {
        io.stdoutWrite(chunk.text);
        state.wroteText = true;
        state.endsWithNewline = chunk.text.endsWith('\n');
      }
    },
    onTaskEvent(event: TaskExecutionEvent) {
      if (shouldPrintTaskEvent(quiet, event)) {
        io.stderrWrite(`[line] ${event.kind}: ${event.stepName}\n`);
      }
    },
    onComplete(report) {
      writeTextFinalOutput(io, report, state);
      writeTextCompletionError(io, report, quiet);
    },
  };
}

export function createCliRunFormatter(mode: CliOutputMode, io: CliIo, options: { quiet?: boolean } = {}): CliRunFormatter {
  const quiet = options.quiet === true;

  if (mode === 'json') {
    return {
      onStart() {},
      onChatChunk() {},
      onTaskEvent() {},
      onComplete(report, traceOut) {
        io.stdoutWrite(`${JSON.stringify(toJsonSummaryOutput(report, traceOut))}\n`);
      },
    };
  }

  if (mode === 'ndjson') {
    return {
      onStart(meta) {
        writeNdjson(io, { type: 'run.started', ...meta });
      },
      onChatChunk(chunk: ConversationGenerationTransportChunk) {
        writeNdjson(io, { type: 'chunk', chunk });
      },
      onTaskEvent(event: TaskExecutionEvent) {
        writeNdjson(io, { type: 'task.event', event });
      },
      onComplete(report, traceOut) {
        writeNdjson(io, { type: 'run.completed', ...toJsonSummaryOutput(report, traceOut) });
      },
    };
  }

  return createTextRunFormatter(io, quiet);
}
