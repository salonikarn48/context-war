import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Clock,
  Loader2,
  Moon,
  Play,
  Plus,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  BUILT_IN_EXAMPLES,
  buildExplanationSentence,
  type CaseExample,
  type Decision,
  type DocInput,
  type ExplainResponse,
} from './ui/examples.ts';
import { AuditTrail } from './ui/components/AuditTrail.tsx';
import { JsonBlocks } from './ui/components/JsonBlocks.tsx';

type InputMode = 'form' | 'json';
type HealthState = 'checking' | 'online' | 'offline';

interface HistoryEntry {
  id: string;
  timestamp: string;
  caseId: string;
  question: string;
  documents: DocInput[];
  result: ExplainResponse;
}

interface WhatIfSnapshot {
  caseId: string;
  decision: Decision;
  evidence: string[];
  documents: DocInput[];
}

interface ExampleRunRow {
  key: string;
  name: string;
  expectedDecision: Decision;
  expectedEvidence: string[];
  actualDecision: Decision;
  actualEvidence: string[];
  passed: boolean;
}

interface EditableDoc extends DocInput {
  uid: string;
}

let uidCounter = 1;
function withUid(doc: DocInput): EditableDoc {
  return { uid: `doc-${uidCounter++}`, id: doc.id, text: doc.text };
}

function nextDocId(docs: DocInput[]): string {
  let max = 0;
  for (const doc of docs) {
    const match = doc.id.trim().match(/^D(\d+)$/i);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (n > max) max = n;
    }
  }
  return `D${max + 1}`;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getDecisionStyle(decision: Decision) {
  if (decision === 'eligible') {
    return {
      label: 'ELIGIBLE',
      icon: CheckCircle2,
      container:
        'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900/70 dark:text-emerald-300',
    };
  }
  if (decision === 'ineligible') {
    return {
      label: 'INELIGIBLE',
      icon: XCircle,
      container:
        'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-900/70 dark:text-rose-300',
    };
  }
  return {
    label: 'INSUFFICIENT INFO',
    icon: AlertTriangle,
    container:
      'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/70 dark:text-amber-300',
  };
}

function parsePastedPayload(raw: string): {
  caseId: string;
  question: string;
  documents: DocInput[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON syntax.';
    throw new Error(`Could not parse JSON: ${msg}`);
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object with question and documents.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawDocs = obj.documents ?? obj.docs ?? obj.records ?? obj.context;
  if (!Array.isArray(rawDocs)) {
    throw new Error('JSON must contain a "documents" (or "docs" / "records" / "context") array.');
  }

  const documents: DocInput[] = rawDocs.map((item, idx) => {
    if (typeof item === 'string') {
      return { id: `D${idx + 1}`, text: item };
    }
    if (typeof item !== 'object' || item === null) {
      return { id: `D${idx + 1}`, text: '' };
    }
    const rec = item as Record<string, unknown>;
    const id = String(rec.id ?? rec.doc_id ?? rec.docId ?? `D${idx + 1}`).trim() || `D${idx + 1}`;
    const text = String(rec.text ?? rec.content ?? rec.body ?? rec.message ?? '');
    return { id, text };
  });

  return {
    caseId: String(obj.case_id ?? obj.caseId ?? 'pasted-case').trim() || 'pasted-case',
    question: String(obj.question ?? obj.query ?? ''),
    documents,
  };
}

export default function App() {
  const initialDemo = BUILT_IN_EXAMPLES[0];

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [health, setHealth] = useState<HealthState>('checking');
  const [inputMode, setInputMode] = useState<InputMode>('form');
  const [selectedExample, setSelectedExample] = useState<string>(initialDemo.key);

  const [caseId, setCaseId] = useState<string>(initialDemo.case_id);
  const [question, setQuestion] = useState<string>(initialDemo.question);
  const [documents, setDocuments] = useState<EditableDoc[]>(() =>
    initialDemo.documents.map((d) => withUid(d)),
  );
  const [jsonText, setJsonText] = useState<string>(() =>
    JSON.stringify(
      {
        case_id: initialDemo.case_id,
        question: initialDemo.question,
        documents: initialDemo.documents,
      },
      null,
      2,
    ),
  );
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [result, setResult] = useState<ExplainResponse | null>(null);
  const [evaluatedDocs, setEvaluatedDocs] = useState<DocInput[]>([]);
  const [evaluatedCaseId, setEvaluatedCaseId] = useState<string>(initialDemo.case_id);
  const [resultVersion, setResultVersion] = useState(0);

  const [previousRun, setPreviousRun] = useState<WhatIfSnapshot | null>(null);
  const [whatIfTargetId, setWhatIfTargetId] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [runningAll, setRunningAll] = useState(false);
  const [allResults, setAllResults] = useState<ExampleRunRow[] | null>(null);

  const docTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const runIdRef = useRef(0);

  // Sync Tailwind v4 class-based dark mode
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Check GET /health for header status pill
  useEffect(() => {
    let active = true;
    fetch('/health')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('unhealthy'))))
      .then((data: { ok?: boolean }) => {
        if (!active) return;
        setHealth(data?.ok ? 'online' : 'offline');
      })
      .catch(() => {
        if (active) setHealth('offline');
      });
    return () => {
      active = false;
    };
  }, []);

  const executeEvaluate = useCallback(
    async (
      targetCaseId: string,
      targetQuestion: string,
      targetDocs: DocInput[],
      opts?: { recordWhatIf?: boolean },
    ) => {
      const cleanedDocs = targetDocs
        .map((d, idx) => ({
          id: d.id.trim() || `D${idx + 1}`,
          text: d.text.trim(),
        }))
        .filter((d) => d.text.length > 0);

      setIsEvaluating(true);
      setEvalError(null);
      const currentRunId = ++runIdRef.current;

      try {
        const res = await fetch('/api/context-war/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            case_id: targetCaseId.trim() || 'custom-case',
            question: targetQuestion.trim(),
            documents: cleanedDocs,
          }),
        });

        if (!res.ok) {
          throw new Error(`Server returned HTTP ${res.status}.`);
        }

        const data = (await res.json()) as ExplainResponse;
        if (currentRunId !== runIdRef.current) return;

        // Track before/after diff for What-if mode on the same case
        if (opts?.recordWhatIf !== false && result && evaluatedCaseId === targetCaseId) {
          setPreviousRun({
            caseId: evaluatedCaseId,
            decision: result.decision,
            evidence: result.evidence,
            documents: evaluatedDocs,
          });
        } else {
          setPreviousRun(null);
        }

        setResult(data);
        setEvaluatedDocs(cleanedDocs);
        setEvaluatedCaseId(targetCaseId);
        setResultVersion((v) => v + 1);

        const entry: HistoryEntry = {
          id: `${Date.now()}-${currentRunId}`,
          timestamp: formatTime(new Date()),
          caseId: targetCaseId.trim() || 'custom-case',
          question: targetQuestion.trim(),
          documents: cleanedDocs.map((d) => ({ ...d })),
          result: data,
        };
        setHistory((prev) => [entry, ...prev].slice(0, 10));
      } catch (err) {
        if (currentRunId !== runIdRef.current) return;
        setEvalError(
          err instanceof Error
            ? `Unable to evaluate: ${err.message}`
            : 'Network error while contacting the Context War API.',
        );
      } finally {
        if (currentRunId === runIdRef.current) {
          setIsEvaluating(false);
        }
      }
    },
    [evaluatedCaseId, evaluatedDocs, result],
  );

  // Auto-run the Demo case once on initial page load so judges immediately see reasoning
  const didBootRef = useRef(false);
  useEffect(() => {
    if (didBootRef.current) return;
    didBootRef.current = true;
    void executeEvaluate(initialDemo.case_id, initialDemo.question, initialDemo.documents, {
      recordWhatIf: false,
    });
  }, [executeEvaluate, initialDemo]);

  const handleEvaluateClick = useCallback(() => {
    if (inputMode === 'json') {
      try {
        const parsed = parsePastedPayload(jsonText);
        setJsonError(null);
        setCaseId(parsed.caseId);
        setQuestion(parsed.question);
        setDocuments(parsed.documents.map((d) => withUid(d)));
        void executeEvaluate(parsed.caseId, parsed.question, parsed.documents);
      } catch (err) {
        setJsonError(err instanceof Error ? err.message : 'Invalid JSON payload.');
      }
      return;
    }

    void executeEvaluate(caseId, question, documents);
  }, [caseId, documents, executeEvaluate, inputMode, jsonText, question]);

  // Global Ctrl+Enter / Cmd+Enter shortcut to evaluate
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleEvaluateClick();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleEvaluateClick]);

  function loadExample(key: string) {
    const example = BUILT_IN_EXAMPLES.find((ex) => ex.key === key);
    if (!example) return;
    setSelectedExample(key);
    setCaseId(example.case_id);
    setQuestion(example.question);
    const clonedDocs = example.documents.map((d) => ({ ...d }));
    setDocuments(clonedDocs.map((d) => withUid(d)));
    setJsonText(
      JSON.stringify(
        {
          case_id: example.case_id,
          question: example.question,
          documents: clonedDocs,
        },
        null,
        2,
      ),
    );
    setJsonError(null);
    setEvalError(null);
    setWhatIfTargetId(null);
    setPreviousRun(null);
    void executeEvaluate(example.case_id, example.question, clonedDocs, { recordWhatIf: false });
  }

  function handleSwitchMode(mode: InputMode) {
    if (mode === inputMode) return;
    if (mode === 'json') {
      setJsonText(JSON.stringify({ case_id: caseId, question, documents }, null, 2));
      setJsonError(null);
      setInputMode('json');
    } else {
      try {
        const parsed = parsePastedPayload(jsonText);
        setCaseId(parsed.caseId);
        setQuestion(parsed.question);
        setDocuments(parsed.documents.map((d) => withUid(d)));
        setJsonError(null);
        setInputMode('form');
      } catch (err) {
        setJsonError(err instanceof Error ? err.message : 'Fix JSON before switching back to Form.');
      }
    }
  }

  function updateDocument(index: number, patch: Partial<DocInput>) {
    setDocuments((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  function addDocument() {
    setDocuments((prev) => [...prev, withUid({ id: nextDocId(prev), text: '' })]);
  }

  function removeDocument(index: number) {
    setDocuments((prev) => prev.filter((_, i) => i !== index));
  }

  function moveDocument(index: number, direction: -1 | 1) {
    setDocuments((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function handleWhatIfEdit(docId: string) {
    setInputMode('form');
    setWhatIfTargetId(docId);
    window.setTimeout(() => {
      const el = docTextareaRefs.current.get(docId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 60);
  }

  function reloadHistoryItem(entry: HistoryEntry) {
    setCaseId(entry.caseId);
    setQuestion(entry.question);
    const cloned = entry.documents.map((d) => ({ ...d }));
    setDocuments(cloned.map((d) => withUid(d)));
    setJsonText(JSON.stringify({ case_id: entry.caseId, question: entry.question, documents: cloned }, null, 2));
    setInputMode('form');
    setPreviousRun(null);
    setWhatIfTargetId(null);
    setResult(entry.result);
    setEvaluatedDocs(cloned);
    setEvaluatedCaseId(entry.caseId);
    setResultVersion((v) => v + 1);
  }

  async function runAllExamples() {
    setRunningAll(true);
    setEvalError(null);
    const rows: ExampleRunRow[] = [];

    for (const ex of BUILT_IN_EXAMPLES) {
      try {
        const res = await fetch('/api/context-war/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            case_id: ex.case_id,
            question: ex.question,
            documents: ex.documents,
          }),
        });
        const data = (await res.json()) as ExplainResponse;
        const evidenceMatch =
          data.evidence.length === ex.expected.evidence.length &&
          data.evidence.every((id, idx) => id === ex.expected.evidence[idx]);
        rows.push({
          key: ex.key,
          name: ex.name,
          expectedDecision: ex.expected.decision,
          expectedEvidence: ex.expected.evidence,
          actualDecision: data.decision,
          actualEvidence: data.evidence,
          passed: data.decision === ex.expected.decision && evidenceMatch,
        });
      } catch {
        rows.push({
          key: ex.key,
          name: ex.name,
          expectedDecision: ex.expected.decision,
          expectedEvidence: ex.expected.evidence,
          actualDecision: 'insufficient_info',
          actualEvidence: [],
          passed: false,
        });
      }
    }

    setAllResults(rows);
    setRunningAll(false);
  }

  const docTextById = new Map(evaluatedDocs.map((d) => [d.id, d.text]));
  const decisionMeta = result ? getDecisionStyle(result.decision) : null;
  const DecisionIcon = decisionMeta?.icon ?? AlertTriangle;
  const activeExampleObj: CaseExample | undefined = BUILT_IN_EXAMPLES.find(
    (e) => e.case_id === evaluatedCaseId,
  );

  // What-if diff computation
  const showWhatIfDiff =
    result !== null &&
    previousRun !== null &&
    previousRun.caseId === evaluatedCaseId &&
    (previousRun.decision !== result.decision ||
      previousRun.evidence.join(',') !== result.evidence.join(','));

  const changedDocIds = showWhatIfDiff
    ? evaluatedDocs
        .filter((doc) => {
          const old = previousRun?.documents.find((p) => p.id === doc.id);
          return !old || old.text !== doc.text;
        })
        .map((d) => d.id)
    : [];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-[#0F1420]/95">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
              Context War
            </h1>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
              Evidence-minimal eligibility agent
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${
                health === 'online'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : health === 'offline'
                    ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300'
                    : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
              role="status"
              aria-live="polite"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  health === 'online'
                    ? 'bg-emerald-500'
                    : health === 'offline'
                      ? 'bg-rose-500'
                      : 'bg-slate-400'
                }`}
              />
              {health === 'online' ? 'API Online' : health === 'offline' ? 'API Offline' : 'Checking'}
            </span>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Two-Column Workspace */}
      <main className="mx-auto grid max-w-[1360px] grid-cols-1 items-start gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Input Panel + History */}
        <div className="space-y-5 lg:col-span-5">
          <section
            aria-label="Case input panel"
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111726] sm:p-5"
          >
            {/* Example loader & Run All */}
            <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-[190px] flex-1">
                <label htmlFor="example-select" className="sr-only">
                  Load example case
                </label>
                <select
                  id="example-select"
                  value={selectedExample}
                  onChange={(e) => loadExample(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {BUILT_IN_EXAMPLES.map((ex) => (
                    <option key={ex.key} value={ex.key}>
                      {ex.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={runAllExamples}
                disabled={runningAll}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                {runningAll ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {runningAll ? 'Running…' : 'Run all examples'}
              </button>
            </div>

            {/* Form vs Paste JSON toggle */}
            <div className="mt-4 flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Input mode"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'form'}
                  onClick={() => handleSwitchMode('form')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    inputMode === 'form'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Form
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'json'}
                  onClick={() => handleSwitchMode('json')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    inputMode === 'json'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Paste JSON
                </button>
              </div>

              <span className="hidden text-xs text-slate-500 dark:text-slate-400 sm:inline">
                Ctrl+Enter to evaluate
              </span>
            </div>

            {inputMode === 'form' ? (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-1">
                    <label
                      htmlFor="case-id-input"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Case ID
                    </label>
                    <input
                      id="case-id-input"
                      type="text"
                      value={caseId}
                      onChange={(e) => setCaseId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      placeholder="demo-nexa-asha"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="question-input"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Question
                    </label>
                    <input
                      id="question-input"
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      placeholder="Is Asha eligible for Nexa?"
                    />
                  </div>
                </div>

                {/* Documents list */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Documents ({documents.length})
                    </span>
                    <button
                      type="button"
                      onClick={addDocument}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add document
                    </button>
                  </div>

                  {documents.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      No documents yet. Add a document or load an example above.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {documents.map((doc, idx) => {
                        const isTarget = whatIfTargetId === doc.id;
                        return (
                          <div
                            key={doc.uid}
                            className={`rounded-lg border p-2.5 transition-colors ${
                              isTarget
                                ? 'border-blue-400 bg-blue-50/40 dark:border-blue-500/70 dark:bg-blue-950/20'
                                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60'
                            }`}
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <input
                                type="text"
                                value={doc.id}
                                aria-label={`Document ${idx + 1} ID`}
                                onChange={(e) => updateDocument(idx, { id: e.target.value })}
                                className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              />
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => moveDocument(idx, -1)}
                                  disabled={idx === 0}
                                  aria-label={`Move ${doc.id} up`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveDocument(idx, 1)}
                                  disabled={idx === documents.length - 1}
                                  aria-label={`Move ${doc.id} down`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeDocument(idx)}
                                  aria-label={`Remove ${doc.id}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-rose-600 transition-colors hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-rose-400 dark:hover:bg-rose-950/60"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            <textarea
                              ref={(el) => {
                                if (el) {
                                  docTextareaRefs.current.set(doc.id, el);
                                } else {
                                  docTextareaRefs.current.delete(doc.id);
                                }
                              }}
                              rows={2}
                              value={doc.text}
                              aria-label={`Document ${doc.id} text`}
                              onChange={(e) => updateDocument(idx, { text: e.target.value })}
                              placeholder="Enter policy, student record, correction, or message…"
                              className="w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                <label
                  htmlFor="paste-json-textarea"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Request body JSON
                </label>
                <textarea
                  id="paste-json-textarea"
                  rows={14}
                  value={jsonText}
                  onChange={(e) => {
                    setJsonText(e.target.value);
                    setJsonError(null);
                  }}
                  spellCheck={false}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                {jsonError && (
                  <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {jsonError}
                  </p>
                )}
              </div>
            )}

            {/* Primary Evaluate button */}
            <div className="mt-5">
              <button
                type="button"
                onClick={handleEvaluateClick}
                disabled={isEvaluating}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-blue-500 dark:hover:bg-blue-600"
              >
                {isEvaluating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Evaluating…
                  </>
                ) : (
                  'Evaluate'
                )}
              </button>
              {evalError && (
                <p role="alert" className="mt-2.5 text-center text-xs font-medium text-rose-600 dark:text-rose-400">
                  {evalError}
                </p>
              )}
            </div>
          </section>

          {/* In-memory Run History (no localStorage) */}
          <section
            aria-label="Recent run history"
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111726] sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Clock className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                Run history
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {history.length} / 10
              </span>
            </div>

            {history.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Your last 10 evaluations will appear here during this session.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                {history.map((entry) => {
                  const tone =
                    entry.result.decision === 'eligible'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : entry.result.decision === 'ineligible'
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-700 dark:text-amber-300';
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => reloadHistoryItem(entry)}
                        className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 dark:hover:bg-slate-800/50 rounded-md px-1.5 -mx-1.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {entry.question || entry.caseId}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {entry.timestamp} · [{entry.result.evidence.join(', ')}]
                          </p>
                        </div>
                        <span className={`whitespace-nowrap shrink-0 font-mono text-[11px] font-semibold ${tone}`}>
                          {entry.result.decision}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: Result Panel + All Examples Summary */}
        <div className="space-y-5 lg:col-span-7">
          {allResults && (
            <section
              aria-label="All built-in examples results"
              className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111726] sm:p-5"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Built-in suite results
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {allResults.filter((r) => r.passed).length} / {allResults.length} passed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAllResults(null)}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Dismiss
                </button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                      <th className="px-3 py-2.5 font-semibold">Example</th>
                      <th className="px-3 py-2.5 font-semibold">Expected</th>
                      <th className="px-3 py-2.5 font-semibold">Actual</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {allResults.map((row) => (
                      <tr
                        key={row.key}
                        onClick={() => loadExample(row.key)}
                        className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                          {row.name}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                          {row.expectedDecision} [{row.expectedEvidence.join(',')}]
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                          {row.actualDecision} [{row.actualEvidence.join(',')}]
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span
                            className={`font-mono font-semibold ${
                              row.passed
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {row.passed ? 'PASS' : 'FAIL'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section
            aria-label="Evaluation results panel"
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111726] sm:p-6"
          >
            {!result && !isEvaluating ? (
              <div className="py-16 text-center">
                <p className="text-base font-semibold text-slate-800 dark:text-slate-100">
                  Ready to evaluate
                </p>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Pick a built-in example or add your own placement documents on the left, then click Evaluate.
                </p>
              </div>
            ) : !result && isEvaluating ? (
              <div className="space-y-4 py-8">
                <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                <div className="h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              </div>
            ) : result && decisionMeta ? (
              <div key={resultVersion} className="space-y-6 animate-decision-settle">
                {/* Decision Badge + Why this decision */}
                <div className={`rounded-xl border p-4 sm:p-5 ${decisionMeta.container}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <DecisionIcon className="h-7 w-7 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-medium opacity-80">Final verdict</p>
                        <h2 className="text-2xl font-bold tracking-tight">{decisionMeta.label}</h2>
                      </div>
                    </div>

                    {activeExampleObj && (
                      <div className="text-right text-xs tabular-nums">
                        <p className="opacity-80">
                          Expected: <span className="font-mono font-semibold">{activeExampleObj.expected.decision}</span>
                        </p>
                        <p className="font-mono font-semibold">
                          [{activeExampleObj.expected.evidence.join(', ')}]
                        </p>
                      </div>
                    )}
                  </div>

                  <p className="mt-3 text-sm leading-relaxed">
                    {buildExplanationSentence(result)}
                  </p>
                </div>

                {/* What-if before/after diff */}
                {showWhatIfDiff && previousRun && (
                  <div
                    role="region"
                    aria-label="What-if comparison"
                    className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900/70 dark:bg-blue-950/30"
                  >
                    <p className="text-xs font-semibold text-blue-800 dark:text-blue-300">
                      What-if diff
                      {changedDocIds.length > 0 ? ` · Edited ${changedDocIds.join(', ')}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-800 dark:text-slate-100">
                      <span className="rounded bg-white px-2 py-1 border border-slate-200 dark:bg-slate-900 dark:border-slate-700">
                        {previousRun.decision} [{previousRun.evidence.join(', ')}]
                      </span>
                      <ArrowRight className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <span className="rounded bg-white px-2 py-1 border border-blue-300 font-semibold dark:bg-slate-900 dark:border-blue-700">
                        {result.decision} [{result.evidence.join(', ')}]
                      </span>
                    </div>
                  </div>
                )}

                {/* Evidence Section */}
                <section aria-labelledby="evidence-heading" className="space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 id="evidence-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Evidence
                    </h3>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      {result.evidence.length} of 5 max citations
                    </span>
                  </div>

                  {result.evidence.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      No valid documents were cited.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {result.evidence.map((id) => (
                        <div
                          key={id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70"
                        >
                          <span className="inline-block rounded-md bg-blue-100 px-2 py-0.5 font-mono text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                            {id}
                          </span>
                          <p className="mt-2 text-sm text-slate-800 dark:text-slate-200 break-words">
                            {docTextById.get(id) ?? 'Document text unavailable.'}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Document Audit Trail */}
                <AuditTrail
                  documents={evaluatedDocs}
                  result={result}
                  onWhatIfEdit={handleWhatIfEdit}
                />

                {/* Raw JSON blocks */}
                <JsonBlocks result={result} />
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
}
