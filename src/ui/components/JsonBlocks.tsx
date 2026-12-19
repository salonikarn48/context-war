import { useState } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import type { ExplainResponse } from '../examples.ts';

interface JsonBlocksProps {
  result: ExplainResponse;
}

export function JsonBlocks({ result }: JsonBlocksProps) {
  const [openJudge, setOpenJudge] = useState(false);
  const [openExplain, setOpenExplain] = useState(false);
  const [copied, setCopied] = useState(false);

  const judgePayload = {
    decision: result.decision,
    evidence: result.evidence,
  };

  const judgeJson = JSON.stringify(judgePayload, null, 2);
  const explainJson = JSON.stringify(result, null, 2);

  async function handleCopyJudge() {
    try {
      await navigator.clipboard.writeText(judgeJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback silently if clipboard permission is unavailable
      setCopied(false);
    }
  }

  return (
    <section aria-label="Raw JSON outputs" className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      <div>
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <button
            type="button"
            aria-expanded={openJudge}
            onClick={() => setOpenJudge((prev) => !prev)}
            className="flex flex-1 items-center gap-2 text-left text-xs font-semibold text-slate-700 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:text-white"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform ${openJudge ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
            Judge response JSON (exact contract)
          </button>

          <button
            type="button"
            onClick={handleCopyJudge}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </>
            )}
          </button>
        </div>

        {openJudge && (
          <pre className="overflow-x-auto border-t border-slate-200 bg-slate-50 px-3.5 py-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200">
            {judgeJson}
          </pre>
        )}
      </div>

      <div>
        <button
          type="button"
          aria-expanded={openExplain}
          onClick={() => setOpenExplain((prev) => !prev)}
          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:text-white"
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform ${openExplain ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
          Full explain response JSON
        </button>

        {openExplain && (
          <pre className="overflow-x-auto border-t border-slate-200 bg-slate-50 px-3.5 py-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200">
            {explainJson}
          </pre>
        )}
      </div>
    </section>
  );
}
