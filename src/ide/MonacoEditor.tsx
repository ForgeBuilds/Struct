/*
 * Monaco editor bound to Struct's editor-tab state.
 *
 * One text model per file path (kept for the session so undo history survives
 * tab switches), a single editor instance that swaps models, and two-way
 * sync: typing calls `onChange`, external writes (the agent's fs tools) arrive
 * as new `content` props and are applied as an undoable edit instead of a
 * `setValue` reset.
 */
import { useEffect, useRef } from "react";
import { languageForPath, monaco } from "./monacoSetup";

export interface MonacoEditorProps {
  path: string | null;
  content: string;
  /** Line to reveal when a file is opened from search / problems. */
  revealLine?: number | null;
  onChange: (path: string, content: string) => void;
  onSave: (path: string) => void;
  onAddToChat: (text: string, path: string | null, startLine: number) => void;
  onCursorChange?: (line: number, column: number) => void;
  /** Error/warning totals for the status bar. */
  onMarkerCountsChange?: (counts: { errors: number; warnings: number }) => void;
}

const models = new Map<string, monaco.editor.ITextModel>();
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>();

function modelFor(path: string, content: string): monaco.editor.ITextModel {
  const uri = monaco.Uri.file(path);
  let model = models.get(path);
  if (!model || model.isDisposed()) {
    model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(content, languageForPath(path), uri);
    models.set(path, model);
  } else if (model.getLanguageId() !== languageForPath(path)) {
    monaco.editor.setModelLanguage(model, languageForPath(path));
  }
  return model;
}

/** Apply an external content update as an edit so the undo stack survives. */
function applyExternalContent(model: monaco.editor.ITextModel, content: string) {
  if (model.getValue() === content) return;
  const full = model.getFullModelRange();
  model.pushEditOperations([], [{ range: full, text: content }], () => null);
  model.pushStackElement();
}

export function MonacoEditor({
  path,
  content,
  revealLine = null,
  onChange,
  onSave,
  onAddToChat,
  onCursorChange,
  onMarkerCountsChange,
}: MonacoEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const pathRef = useRef<string | null>(null);
  const currentPathRef = useRef<string | null>(null);
  const applyingRef = useRef(false);

  // Latest callbacks for the editor's long-lived listeners.
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onAddToChatRef = useRef(onAddToChat);
  const onCursorRef = useRef(onCursorChange);
  const onMarkersRef = useRef(onMarkerCountsChange);
  useEffect(() => {
    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
    onAddToChatRef.current = onAddToChat;
    onCursorRef.current = onCursorChange;
    onMarkersRef.current = onMarkerCountsChange;
  });

  // Create the editor once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    monaco.editor.setTheme("struct-dark");
    const editor = monaco.editor.create(host, {
      model: null,
      theme: "struct-dark",
      automaticLayout: true,
      fontSize: 12.5,
      lineHeight: 20,
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      fontLigatures: true,
      minimap: { enabled: true, renderCharacters: false, maxColumn: 90, scale: 0.8 },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorBlinking: "smooth",
      cursorSmoothCaretAnimation: "on",
      renderLineHighlight: "all",
      stickyScroll: { enabled: true },
      padding: { top: 8, bottom: 8 },
      tabSize: 2,
      detectIndentation: true,
      renderWhitespace: "selection",
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true },
      suggest: { showStatusBar: true },
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
      contextmenu: true,
    });
    editorRef.current = editor;

    const contentSub = editor.onDidChangeModelContent(() => {
      if (applyingRef.current) return;
      const current = pathRef.current;
      if (!current) return;
      onChangeRef.current(current, editor.getValue());
    });
    const cursorSub = editor.onDidChangeCursorPosition((event) => {
      onCursorRef.current?.(event.position.lineNumber, event.position.column);
    });

    // Workspace-wide error/warning totals for the status bar.
    const reportMarkers = () => {
      let errors = 0;
      let warnings = 0;
      for (const marker of monaco.editor.getModelMarkers({})) {
        if (marker.resource.scheme !== "file") continue;
        if (marker.severity === monaco.MarkerSeverity.Error) errors++;
        else if (marker.severity === monaco.MarkerSeverity.Warning) warnings++;
      }
      onMarkersRef.current?.({ errors, warnings });
    };
    reportMarkers();
    const markerSub = monaco.editor.onDidChangeMarkers(reportMarkers);

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const current = pathRef.current;
      if (current) onSaveRef.current(current);
    });

    editor.addAction({
      id: "struct.add-selection-to-chat",
      label: "Struct: Add selection to chat",
      contextMenuGroupId: "9_cutcopypaste",
      contextMenuOrder: 4,
      run: (instance) => {
        const selection = instance.getSelection();
        const model = instance.getModel();
        if (!selection || selection.isEmpty() || !model) return;
        const text = model.getValueInRange(selection);
        onAddToChatRef.current(text, pathRef.current, selection.startLineNumber);
      },
    });

    return () => {
      contentSub.dispose();
      cursorSub.dispose();
      markerSub.dispose();
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  // Swap models when the active file changes, and stream external content in.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    if (path === null) {
      if (currentPathRef.current) viewStates.set(currentPathRef.current, editor.saveViewState());
      currentPathRef.current = null;
      pathRef.current = null;
      editor.setModel(null);
      return;
    }

    const model = modelFor(path, content);
    if (editor.getModel() !== model) {
      if (currentPathRef.current) viewStates.set(currentPathRef.current, editor.saveViewState());
      applyingRef.current = true;
      editor.setModel(model);
      applyingRef.current = false;
      const saved = viewStates.get(path);
      if (saved) editor.restoreViewState(saved);
      currentPathRef.current = path;
      pathRef.current = path;
    }

    applyingRef.current = true;
    applyExternalContent(model, content);
    applyingRef.current = false;
  }, [path, content]);

  // Jump to a line requested by search / the problems panel / agent edits.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !path || !revealLine) return;
    if (editor.getModel() !== models.get(path)) return;
    const line = Math.max(1, Math.min(revealLine, editor.getModel()?.getLineCount() ?? 1));
    editor.revealLineInCenter(line, monaco.editor.ScrollType.Immediate);
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.focus();
  }, [path, revealLine]);

  return <div ref={hostRef} className="h-full min-h-0 w-full" data-ide="monaco" />;
}

export default MonacoEditor;
