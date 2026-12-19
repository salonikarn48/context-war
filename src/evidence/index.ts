import type {
  DecisionResult,
  NormalizedCase,
  ResolutionResult,
} from '../types/contextWar.ts';

function orderByInput(ids: Iterable<string>, normalized: NormalizedCase): string[] {
  const unique = new Set<string>();
  for (const id of ids) {
    if (normalized.validDocIds.has(id)) {
      unique.add(id);
    }
  }

  const ordered: string[] = [];
  for (const doc of normalized.documents) {
    if (unique.has(doc.id)) {
      ordered.push(doc.id);
    }
  }
  return ordered;
}

export function selectEvidence(
  decisionResult: DecisionResult,
  resolution: ResolutionResult,
  normalized: NormalizedCase,
): string[] {
  const chosen = new Set<string>();
  const liveIds = new Set(resolution.resolverOutput.live.map((r) => r.id));
  const conflictIds = new Set(decisionResult.conflicts.flatMap((c) => c.docIds));

  // Hard guard: only live official records or equal-authority conflict records may be cited.
  // Never cite drafts, unofficial messages, superseded records, other students, or other drives.
  const canCite = (id: string): boolean =>
    normalized.validDocIds.has(id) && (liveIds.has(id) || conflictIds.has(id));

  const addIfAllowed = (ids: Iterable<string>) => {
    for (const id of ids) {
      if (canCite(id)) chosen.add(id);
    }
  };

  if (decisionResult.decision === 'ineligible') {
    // Cite the SMALLEST proof: choose the failing criterion requiring the fewest distinct IDs.
    const failing = decisionResult.evaluations.filter((e) => e.status === 'not_met');
    failing.sort((a, b) => {
      const sizeA = new Set([...a.policyDocIds, ...a.factDocIds].filter(canCite)).size;
      const sizeB = new Set([...b.policyDocIds, ...b.factDocIds].filter(canCite)).size;
      return sizeA - sizeB;
    });
    const best = failing[0];
    if (best) {
      addIfAllowed(best.policyDocIds);
      addIfAllowed(best.factDocIds);
    }
  } else if (decisionResult.decision === 'eligible') {
    // Cite only the live policy record(s) and live student record(s) proving every criterion.
    for (const ev of decisionResult.evaluations) {
      if (ev.status === 'met') {
        addIfAllowed(ev.policyDocIds);
        addIfAllowed(ev.factDocIds);
      }
    }
  } else {
    // insufficient_info: cite policy + gap/conflict records (live/conflicting official only).
    if (decisionResult.conflicts.length > 0) {
      // Policy conflicts first, then student conflicts.
      const policyConflicts = decisionResult.conflicts.filter((c) => c.scope === 'policy');
      const studentConflicts = decisionResult.conflicts.filter((c) => c.scope === 'student');
      for (const conflict of [...policyConflicts, ...studentConflicts]) {
        addIfAllowed(conflict.docIds);
      }
      for (const ev of decisionResult.evaluations) {
        if (ev.status === 'conflict') {
          addIfAllowed(ev.policyDocIds);
        }
      }
    } else {
      for (const ev of decisionResult.evaluations) {
        if (ev.status === 'missing') {
          addIfAllowed(ev.policyDocIds);
        }
      }
      // If no missing-criterion policy was added (e.g., policy missing entirely),
      // cite any live official records matching the question's drive/student — never drafts or noise.
      if (chosen.size === 0) {
        const targetDrive = resolution.question.companyName?.trim().toLowerCase() ?? null;
        const targetStudent = resolution.question.studentName?.trim().toLowerCase() ?? null;
        for (const rec of resolution.resolverOutput.live) {
          const subject = rec.subject?.trim().toLowerCase() ?? null;
          if (
            (targetDrive && subject === targetDrive) ||
            (targetStudent && subject === targetStudent)
          ) {
            addIfAllowed([rec.id]);
          }
        }
      }
    }
  }

  return orderByInput(chosen, normalized).slice(0, 5);
}
