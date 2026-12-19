import { decideCase } from '../decide/index.ts';
import { selectEvidence } from '../evidence/index.ts';
import { extractCase } from '../extract/index.ts';
import { resolveCase } from '../resolve/index.ts';
import type {
  ApiOutput,
  IgnoredRecord,
  ResolverConflict,
  StructuredRecord,
} from '../types/contextWar.ts';
import {
  parseCaseInput,
  parseCaseInputSafe,
  validateApiOutput,
} from './validate.ts';

export interface ExplainOutput extends ApiOutput {
  live: StructuredRecord[];
  ignored: IgnoredRecord[];
  conflicts: ResolverConflict[];
}

export function explainContextWar(rawInput: unknown): ExplainOutput {
  const normalized = parseCaseInputSafe(rawInput);

  if (normalized.documents.length === 0) {
    return {
      decision: 'insufficient_info',
      evidence: [],
      live: [],
      ignored: [],
      conflicts: [],
    };
  }

  try {
    const extraction = extractCase(normalized);
    const resolution = resolveCase(extraction);
    const decisionResult = decideCase(resolution);
    const rawEvidence = selectEvidence(decisionResult, resolution, normalized);

    const livePolicyId =
      resolution.resolverOutput.live.find((r) => r.kind === 'policy')?.id ?? null;
    const validated = validateApiOutput(
      decisionResult.decision,
      rawEvidence,
      normalized,
      livePolicyId,
    );

    return {
      decision: validated.decision,
      evidence: validated.evidence,
      live: resolution.resolverOutput.live,
      ignored: resolution.resolverOutput.ignored,
      conflicts: resolution.resolverOutput.conflicts,
    };
  } catch {
    const fallback = validateApiOutput('insufficient_info', [], normalized);
    return {
      decision: fallback.decision,
      evidence: fallback.evidence,
      live: [],
      ignored: [],
      conflicts: [],
    };
  }
}

export function evaluateContextWar(rawInput: unknown): ApiOutput {
  const explained = explainContextWar(rawInput);
  // Guarantee EXACTLY these two keys and nothing else.
  return {
    decision: explained.decision,
    evidence: explained.evidence,
  };
}

export { parseCaseInput, parseCaseInputSafe, validateApiOutput };
