import type * as Monaco from 'monaco-editor';
import {
  clearExternalSelection,
  publishExternalSelection,
  type SelectionRect,
} from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';

export interface MonacoSelectionSource {
  id: string;
  sourceLabel: string;
}

export interface AttachedMonacoSelectionComment {
  openForCurrentSelection: () => boolean;
  dispose: () => void;
}

function computeMonacoSelectionRect(editor: Monaco.editor.IStandaloneCodeEditor, selection: Monaco.Selection): SelectionRect | null {
  const domNode = editor.getDomNode();
  if (!domNode) return null;
  const hostRect = domNode.getBoundingClientRect();
  const endPos = selection.getEndPosition();
  const visible = editor.getScrolledVisiblePosition(endPos);
  if (!visible) {
    return {
      left: hostRect.left + hostRect.width / 2,
      top: hostRect.top + 32,
      right: hostRect.left + hostRect.width / 2,
      bottom: hostRect.top + 52,
      width: 1,
      height: 20,
    };
  }
  const left = Math.max(hostRect.left, Math.min(hostRect.left + visible.left, hostRect.right));
  const top = Math.max(hostRect.top, Math.min(hostRect.top + visible.top, hostRect.bottom));
  const height = Math.max(16, visible.height);
  return {
    left,
    top,
    right: left,
    bottom: Math.min(hostRect.bottom, top + height),
    width: 1,
    height,
  };
}

/**
 * Connects a Monaco editor instance to the universal selection-comment layer.
 * Mouse/Shift selections show the floating "+ Comment" pill without stealing
 * normal editing keystrokes; explicit shortcuts open the comment popover directly.
 */
export function attachMonacoSelectionComment(
  editor: Monaco.editor.IStandaloneCodeEditor,
  resolveSource: (model: Monaco.editor.ITextModel) => MonacoSelectionSource | null,
): AttachedMonacoSelectionComment {
  let activeSelectionId: string | null = null;

  const clearActive = () => {
    if (!activeSelectionId) return;
    clearExternalSelection(activeSelectionId);
    activeSelectionId = null;
  };

  const emitSelection = (autoOpenComposer: boolean): boolean => {
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!selection || !model || selection.isEmpty()) {
      clearActive();
      return false;
    }
    const text = model.getValueInRange(selection).trim();
    if (!text) {
      clearActive();
      return false;
    }
    const source = resolveSource(model);
    if (!source) return false;
    const rect = computeMonacoSelectionRect(editor, selection);
    if (!rect) return false;
    activeSelectionId = source.id;
    publishExternalSelection({
      id: source.id,
      text,
      sourceLabel: source.sourceLabel,
      sourceKind: 'code',
      line: selection.startLineNumber,
      endLine: selection.endLineNumber,
      rect,
      autoOpenComposer,
    });
    return true;
  };

  const mouseUpSub = editor.onMouseUp?.(() => {
    emitSelection(false);
  });

  const keyUpSub = editor.onKeyUp?.((event) => {
    if (!event.shiftKey && event.browserEvent.key !== 'Shift' && !event.browserEvent.key.startsWith('Arrow')) return;
    emitSelection(false);
  });

  const selectionSub = editor.onDidChangeCursorSelection?.((event) => {
    if (event.selection.isEmpty()) clearActive();
  });

  const scrollSub = editor.onDidScrollChange?.(() => {
    clearActive();
  });

  return {
    openForCurrentSelection: () => emitSelection(true),
    dispose: () => {
      clearActive();
      mouseUpSub?.dispose();
      keyUpSub?.dispose();
      selectionSub?.dispose();
      scrollSub?.dispose();
    },
  };
}
