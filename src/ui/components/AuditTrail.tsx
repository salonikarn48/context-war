import { useState } from 'react';
import { PencilLine } from 'lucide-react';
import type { ConflictEntry, DocInput, ExplainResponse, IgnoredEntry } from '../examples.ts';

type AuditFilter = 'all' | 'cited' | 'ignored' | 'conflicts';
type DocStatus = 'CITED' | 'LIVE' | 'IGNORED' | 'CONFLICT';

interface AuditTrailProps {
  documents: DocInput[];
  result: ExplainResponse;
  onWhatIfEdit: (docId: string) => void;
}

interface AuditedDoc {
  id: string;
  text: string;
  status: DocStatus;
  reasons: string[];
  conflictDetails: string[];
  liveSummary: string[];
}

export function AuditTrail({ documents, result, onWhatIfEdit }: AuditTrailProps) {
  const [filter, setFilter] = useState<AuditFilter>('all');

  const citedSet = new Set(result.evidence);
  const liveByDoc = new Map<string, string[]>();
  for (const rec of result.live) {
    const valText =
      rec.value === null || rec.value === undefined
        ? ''
        : Array.isArray(rec.value)
          ? rec.value.join(', ')
          : String(rec.value);
    const label = `${rec.field}${valText !== '' ? ` = ${valText}` : ''}`;
    const list = liveByDoc.get(rec.id) ?? [];
    list.push(label);
    liveByDoc.set(rec.id, list);
  }

  const ignoredByDoc = new Map<string, IgnoredEntry[]>();
  for (const item of result.ignored) {
    const list = ignoredByDoc.get(item.id) ?? [];
    list.push(item);
    ignoredByDoc.set(item.id, list);
  }

  const conflictsByDoc = new Map<string, ConflictEntry[]>();
  for (const conflict of result.conflicts) {
    for (const id of conflict.ids) {
      const list = conflictsByDoc.get(id) ?? [];
      list.push(conflict);
      conflictsByDoc.set(id, list);
    }
  }

  const audited: AuditedDoc[] = documents.map((doc) => {
    const isCited = citedSet.has(doc.id);
    const conflicts = conflictsByDoc.get(doc.id) ?? [];
    const ignored = ignoredByDoc.get(doc.id) ?? [];
    const liveSummary = liveByDoc.get(doc.id) ?? [];

    let status: DocStatus;
    if (conflicts.length > 0) {
      status = 'CONFLICT';
    } else if (isCited) {
      status = 'CITED';
    } else if (liveSummary.length > 0) {
      status = 'LIVE';
    } else if (ignored.length > 0) {
      status = 'IGNORED';
    } else {
      status = 'IGNORED';
    }

    const uniqueReasons = Array.from(new Set(ignored.map((i) => i.reason)));
    const conflictDetails = conflicts.map(
      (c) => `${c.subject} (${c.field}): conflicts with ${c.ids.filter((id) => id !== doc.id).join(', ') || c.ids.join(', ')}`,
    );

    return {
      id: doc.id,
      text: doc.text,
      status,
      reasons:
        uniqueReasons.length > 0
          ? uniqueReasons
          : status === 'IGNORED'
            ? ['no relevant policy or student facts extracted']
            : [],
      conflictDetails,
      liveSummary,
    };
  });

  const counts = {
    all: audited.length,
    cited: audited.filter((d) => d.status === 'CITED').length,
    ignored: audited.filter((d) => d.status === 'IGNORED').length,
    conflicts: audited.filter((d) => d.status === 'CONFLICT').length,
  };

  const visible = audited.filter((doc) => {
    if (filter === 'all') return true;
    if (filter === 'cited') return doc.status === 'CITED';
    if (filter === 'ignored') return doc.status === 'IGNORED';
    return doc.status === 'CONFLICT';
  });

  const tabs: Array<{ key: AuditFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'cited', label: 'Cited', count: counts.cited },
    { key: 'ignored', label: 'Ignored', count: counts.ignored },
    { key: 'conflicts', label: 'Conflicts', count: counts.conflicts },
  ];

  const statusMeta: Record<DocStatus, { label: string; textClass: string; surfaceClass: string }> = {
    CITED: {
      label: 'CITED',
      textClass: 'text-emerald-700 dark:text-emerald-300',
      surfaceClass: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/35 dark:border-emerald-900/70',
    },
    LIVE: {
      label: 'LIVE BUT NOT CITED',
      textClass: 'text-slate-600 dark:text-slate-300',
      surfaceClass: 'bg-slate-50 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700/70',
    },
    IGNORED: {
      label: 'IGNORED',
      textClass: 'text-rose-700 dark:text-rose-300',
      surfaceClass: 'bg-rose-50/70 border-rose-200 dark:bg-rose-950/25 dark:border-rose-900/60',
    },
    CONFLICT: {
      label: 'CONFLICT',
      textClass: 'text-amber-700 dark:text-amber-300',
      surfaceClass: 'bg-amber-50/80 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/60',
    },
  };

  return (
    <section aria-labelledby="audit-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="audit-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Document audit trail
        </h3>

        <div
          role="tablist"
          aria-label="Filter documents by audit status"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
        >
          {tabs.map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.key)}
                className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No documents match the “{tabs.find((t) => t.key === filter)?.label}” filter.
        </p>
      ) : (
        <div className="space-y-2.5">
          {visible.map((doc) => {
            const meta = statusMeta[doc.status];
            return (
              <article
                key={doc.id}
                className={`rounded-lg border px-3.5 py-3 transition-colors ${meta.surfaceClass}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {doc.id}
                    </span>
                    <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                      ·
                    </span>
                    <span className={`font-semibold tracking-wide ${meta.textClass}`}>
                      {meta.label}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onWhatIfEdit(doc.id)}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-white/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-300 dark:hover:bg-slate-900/60 dark:hover:text-white"
                  >
                    <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
                    What-if edit
                  </button>
                </div>

                <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200 break-words">
                  {doc.text}
                </p>

                {doc.liveSummary.length > 0 && (
                  <p className="mt-1.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                    Extracted: {doc.liveSummary.join(' · ')}
                  </p>
                )}

                {doc.conflictDetails.length > 0 && (
                  <p className="mt-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                    Conflict: {doc.conflictDetails.join('; ')}
                  </p>
                )}

                {doc.reasons.length > 0 && doc.status !== 'CITED' && (
                  <p className="mt-1.5 text-xs text-rose-700 dark:text-rose-300">
                    Reason: {doc.reasons.join('; ')}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
