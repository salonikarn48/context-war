import type {
  CriterionEvaluation,
  DecisionResult,
  ExtractedPolicyRule,
  ExtractedStudentFact,
  ResolutionResult,
} from '../types/contextWar.ts';

function evaluateRule(rule: ExtractedPolicyRule, fact: ExtractedStudentFact): boolean {
  if (rule.op === 'in' && Array.isArray(rule.value)) {
    return rule.value.includes(String(fact.value).toUpperCase());
  }

  if (typeof rule.value === 'number' && typeof fact.value === 'number') {
    switch (rule.op) {
      case '>=':
        return fact.value >= rule.value;
      case '>':
        return fact.value > rule.value;
      case '<=':
        return fact.value <= rule.value;
      case '<':
        return fact.value < rule.value;
      case '==':
        return fact.value === rule.value;
      default:
        return false;
    }
  }

  return String(fact.value).toUpperCase() === String(rule.value).toUpperCase();
}

export function decideCase(resolution: ResolutionResult): DecisionResult {
  const evaluations: CriterionEvaluation[] = [];

  // Map conflicts by criterion key for quick lookup
  const policyConflictByKey = new Map(
    resolution.conflicts.filter((c) => c.scope === 'policy').map((c) => [c.key, c]),
  );
  const studentConflictByKey = new Map(
    resolution.conflicts.filter((c) => c.scope === 'student').map((c) => [c.key, c]),
  );

  for (const [key, rule] of resolution.resolvedRules.entries()) {
    const studentConflict = studentConflictByKey.get(key);
    if (studentConflict) {
      evaluations.push({
        key,
        status: 'conflict',
        rule,
        policyDocIds: [rule.docId],
        factDocIds: studentConflict.docIds,
        reason: studentConflict.reason,
      });
      continue;
    }

    const fact = resolution.resolvedFacts.get(key);
    if (!fact) {
      evaluations.push({
        key,
        status: 'missing',
        rule,
        policyDocIds: [rule.docId],
        factDocIds: [],
        reason: `Missing authoritative student record for ${key}`,
      });
      continue;
    }

    const met = evaluateRule(rule, fact);
    evaluations.push({
      key,
      status: met ? 'met' : 'not_met',
      rule,
      fact,
      policyDocIds: [rule.docId],
      factDocIds: [fact.docId],
      reason: met
        ? `${key}: ${String(fact.value)} satisfies ${rule.op} ${String(rule.value)}`
        : `${key}: ${String(fact.value)} violates ${rule.op} ${String(rule.value)}`,
    });
  }

  // Rule 1: One proven disqualifier is enough -> "ineligible", even if other info is missing/conflicting.
  const disqualifier = evaluations.find((e) => e.status === 'not_met');
  if (disqualifier) {
    return {
      decision: 'ineligible',
      evaluations,
      conflicts: resolution.conflicts,
      reason: disqualifier.reason,
    };
  }

  // Rule 2: No policy rules found or any policy conflict -> "insufficient_info".
  if (resolution.resolvedRules.size === 0 || policyConflictByKey.size > 0) {
    return {
      decision: 'insufficient_info',
      evaluations,
      conflicts: resolution.conflicts,
      reason:
        policyConflictByKey.size > 0
          ? 'Conflicting authoritative policy rules'
          : 'No authoritative policy criteria found',
    };
  }

  // Rule 3: Any missing criterion or equal-authority student conflict -> "insufficient_info".
  const unresolved = evaluations.find((e) => e.status === 'missing' || e.status === 'conflict');
  if (unresolved) {
    return {
      decision: 'insufficient_info',
      evaluations,
      conflicts: resolution.conflicts,
      reason: unresolved.reason,
    };
  }

  // Rule 4: All criteria proven met -> "eligible".
  return {
    decision: 'eligible',
    evaluations,
    conflicts: resolution.conflicts,
    reason: 'All authoritative criteria are proven met',
  };
}
