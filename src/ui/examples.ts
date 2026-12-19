export type Decision = 'eligible' | 'ineligible' | 'insufficient_info';

export interface DocInput {
  id: string;
  text: string;
}

export interface LiveRecord {
  id: string;
  kind: 'policy' | 'student_fact' | 'correction' | 'noise';
  status_label: 'final' | 'draft' | 'unknown';
  authority: 'official' | 'unofficial';
  subject: string | null;
  field: string;
  value: number | string | string[] | null;
  replaces: string | null;
  date: string | null;
}

export interface IgnoredEntry {
  id: string;
  reason: string;
}

export interface ConflictEntry {
  subject: string;
  field: string;
  ids: string[];
}

export interface ExplainResponse {
  decision: Decision;
  evidence: string[];
  live: LiveRecord[];
  ignored: IgnoredEntry[];
  conflicts: ConflictEntry[];
}

export interface CaseExample {
  key: string;
  name: string;
  summary: string;
  case_id: string;
  question: string;
  documents: DocInput[];
  expected: {
    decision: Decision;
    evidence: string[];
  };
}

export const BUILT_IN_EXAMPLES: CaseExample[] = [
  {
    key: 'demo',
    name: '1. Demo — Nexa / Asha',
    summary: 'Draft 7.5 vs final 7.0',
    case_id: 'demo-nexa-asha',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Draft policy: Nexa requires CGPA >= 7.5.' },
      { id: 'D3', text: 'Asha has a CGPA of 7.2.' },
      { id: 'D5', text: 'Asha has no active backlogs.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D3', 'D5'] },
  },
  {
    key: 'correction-flip',
    name: '2. Correction flips answer',
    summary: 'Eligible → Ineligible via official correction',
    case_id: 'correction-flips',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.5.' },
      { id: 'D3', text: 'Asha has no active backlogs.' },
      { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 6.8.' },
    ],
    expected: { decision: 'ineligible', evidence: ['D1', 'D4'] },
  },
  {
    key: 'correction-chain',
    name: '3. Correction chain',
    summary: 'D4 corrects D2, D5 corrects D4',
    case_id: 'correction-chain',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.5.' },
      { id: 'D3', text: 'Asha has no active backlogs.' },
      { id: 'D4', text: 'Official correction: corrects D2. Asha CGPA is 6.6.' },
      { id: 'D5', text: 'Official correction: corrects D4. Asha CGPA is 7.4.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D3', 'D5'] },
  },
  {
    key: 'rumor-whatsapp',
    name: '4. Rumor / WhatsApp ignored',
    summary: 'Unofficial friend message excluded',
    case_id: 'rumor-whatsapp',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.2.' },
      { id: 'D3', text: 'Asha has no active backlogs.' },
      { id: 'D4', text: 'WhatsApp rumor: a friend heard Asha has 2 active backlogs.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    key: 'similar-name',
    name: '5. Similar student name',
    summary: 'Zoya Khan vs Zoya Ali',
    case_id: 'zoya-khan-vs-ali',
    question: 'Is Zoya Khan eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Zoya Khan has a CGPA of 7.6.' },
      { id: 'D3', text: 'Zoya Khan has no active backlogs.' },
      { id: 'D4', text: 'Official correction: D2 is replaced. Zoya Ali has a CGPA of 5.9.' },
    ],
    expected: { decision: 'eligible', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    key: 'disqualifier-missing',
    name: '6. Disqualifier + missing info',
    summary: 'Ineligible despite missing CGPA',
    case_id: 'disqualifier-missing',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has 2 active backlogs.' },
    ],
    expected: { decision: 'ineligible', evidence: ['D1', 'D2'] },
  },
  {
    key: 'equal-conflict',
    name: '7. Equal-authority conflict',
    summary: 'Two conflicting official CGPA records',
    case_id: 'equal-conflict',
    question: 'Is Asha eligible for Nexa?',
    documents: [
      { id: 'D1', text: 'Nexa requires CGPA >= 7.0 and zero active backlogs.' },
      { id: 'D2', text: 'Asha has a CGPA of 7.4.' },
      { id: 'D3', text: 'Asha has a CGPA of 6.6.' },
      { id: 'D4', text: 'Asha has no active backlogs.' },
    ],
    expected: { decision: 'insufficient_info', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    key: 'branch-restriction',
    name: '8. Branch restriction',
    summary: 'Mechanical vs CSE/IT only',
    case_id: 'branch-restriction',
    question: 'Is Ravi eligible for Orbit?',
    documents: [
      { id: 'D1', text: 'Orbit policy: only CSE and IT branches. CGPA >= 7.0.' },
      { id: 'D2', text: 'Ravi has a CGPA of 8.1.' },
      { id: 'D3', text: 'Ravi is in ME.' },
    ],
    expected: { decision: 'ineligible', evidence: ['D1', 'D3'] },
  },
];

function formatField(field: string): string {
  switch (field) {
    case 'min_cgpa':
      return 'minimum CGPA';
    case 'max_backlogs':
      return 'maximum active backlogs';
    case 'min_percentage':
      return 'minimum percentage';
    case 'active_backlogs':
      return 'active backlogs';
    case 'cgpa':
      return 'CGPA';
    case 'branch':
      return 'branch';
    case 'graduation_year':
      return 'graduation year';
    default:
      return field.replace(/_/g, ' ');
  }
}

function formatVal(value: LiveRecord['value']): string {
  if (value === null || value === undefined) return 'unspecified';
  if (Array.isArray(value)) return value.join(' or ');
  return String(value);
}

/**
 * Builds a concise, human-readable "Why this decision" explanation strictly
 * on the client from the /api/context-war/explain payload (no LLM calls).
 */
export function buildExplanationSentence(result: ExplainResponse): string {
  const { decision, evidence, live, ignored, conflicts } = result;
  const evSet = new Set(evidence);
  const citedLive = live.filter((r) => evSet.has(r.id));

  if (decision === 'ineligible') {
    const policyCgpa = citedLive.find((r) => r.field === 'min_cgpa');
    const factCgpa = citedLive.find((r) => r.field === 'cgpa');
    if (policyCgpa && factCgpa && typeof policyCgpa.value === 'number' && typeof factCgpa.value === 'number') {
      const replaceNote = factCgpa.replaces ? `${factCgpa.id} corrects ${factCgpa.replaces}, so ` : '';
      const subject = factCgpa.subject ? `${factCgpa.subject}'s` : 'the student\'s';
      return `Ineligible: ${replaceNote}${subject} CGPA is ${factCgpa.value} (${factCgpa.id}), below the required ${policyCgpa.value} in ${policyCgpa.id}.`;
    }

    const policyBacklog = citedLive.find((r) => r.field === 'max_backlogs');
    const factBacklog = citedLive.find((r) => r.field === 'active_backlogs');
    if (policyBacklog && factBacklog) {
      const replaceNote = factBacklog.replaces ? `${factBacklog.id} corrects ${factBacklog.replaces}, so ` : '';
      const subject = factBacklog.subject ?? 'the student';
      const plural = factBacklog.value === 1 ? 'active backlog' : 'active backlogs';
      return `Ineligible: ${replaceNote}${subject} has ${formatVal(factBacklog.value)} ${plural} (${factBacklog.id}), violating the limit of ${formatVal(policyBacklog.value)} in ${policyBacklog.id}.`;
    }

    const policyBranch = citedLive.find((r) => r.field === 'branch' && r.kind === 'policy');
    const factBranch = citedLive.find((r) => r.field === 'branch' && r.kind !== 'policy');
    if (policyBranch && factBranch) {
      const subject = factBranch.subject ?? 'the student';
      return `Ineligible: ${subject}'s branch is ${formatVal(factBranch.value)} (${factBranch.id}), which is not in the allowed branches (${formatVal(policyBranch.value)}) in ${policyBranch.id}.`;
    }

    const policyOther = citedLive.find((r) => r.kind === 'policy' || r.field.startsWith('min_') || r.field.startsWith('max_'));
    const factOther = citedLive.find((r) => r !== policyOther);
    if (policyOther && factOther) {
      return `Ineligible: ${factOther.subject ?? 'the student'}'s ${formatField(factOther.field)} (${formatVal(factOther.value)} in ${factOther.id}) fails the ${formatField(policyOther.field)} rule (${formatVal(policyOther.value)}) in ${policyOther.id}.`;
    }

    return `Ineligible: proven disqualified using ${evidence.join(', ')}.`;
  }

  if (decision === 'eligible') {
    const metParts: string[] = [];
    const cgpaFact = citedLive.find((r) => r.field === 'cgpa');
    const cgpaRule = citedLive.find((r) => r.field === 'min_cgpa');
    if (cgpaFact && cgpaRule) {
      const repl = cgpaFact.replaces ? ` (superseding ${cgpaFact.replaces})` : '';
      metParts.push(`CGPA ${cgpaFact.value} in ${cgpaFact.id}${repl} meets ≥ ${cgpaRule.value}`);
    }

    const backlogFact = citedLive.find((r) => r.field === 'active_backlogs');
    const backlogRule = citedLive.find((r) => r.field === 'max_backlogs');
    if (backlogFact && backlogRule) {
      metParts.push(`${backlogFact.value} active backlogs in ${backlogFact.id} meets ≤ ${backlogRule.value}`);
    }

    const branchFact = citedLive.find((r) => r.field === 'branch' && r.kind !== 'policy');
    const branchRule = citedLive.find((r) => r.field === 'branch' && r.kind === 'policy');
    if (branchFact && branchRule) {
      metParts.push(`branch ${formatVal(branchFact.value)} in ${branchFact.id} is allowed`);
    }

    const ignoredNote =
      ignored.length > 0
        ? ` Ignored ${ignored.length} superseded or non-authoritative ${ignored.length === 1 ? 'record' : 'records'} (${ignored.map((i) => i.id).filter((id, idx, arr) => arr.indexOf(id) === idx).join(', ')}).`
        : '';

    if (metParts.length > 0) {
      const policyIds = Array.from(
        new Set(citedLive.filter((r) => r.kind === 'policy' || r.field.startsWith('min_') || r.field.startsWith('max_')).map((r) => r.id)),
      );
      const policyPhrase = policyIds.length > 0 ? ` under ${policyIds.join(', ')}` : '';
      return `Eligible${policyPhrase}: ${metParts.join('; ')}.${ignoredNote}`;
    }

    return `Eligible: all authoritative criteria are satisfied by ${evidence.join(', ')}.${ignoredNote}`;
  }

  // insufficient_info
  if (conflicts.length > 0) {
    const first = conflicts[0];
    return `Insufficient info: equal-authority conflict on ${first.subject}'s ${formatField(first.field)} between ${first.ids.join(' and ')}.`;
  }

  const livePolicyIds = Array.from(new Set(live.filter((r) => r.kind === 'policy').map((r) => r.id)));
  if (livePolicyIds.length === 0) {
    return 'Insufficient info: no authoritative final policy was found for the requested drive.';
  }

  const liveFactFields = new Set(live.filter((r) => r.kind !== 'policy').map((r) => r.field));
  const missingFields: string[] = [];
  if (live.some((r) => r.field === 'min_cgpa') && !liveFactFields.has('cgpa')) {
    missingFields.push('CGPA');
  }
  if (live.some((r) => r.field === 'max_backlogs') && !liveFactFields.has('active_backlogs')) {
    missingFields.push('active backlogs');
  }
  if (live.some((r) => r.field === 'branch' && r.kind === 'policy') && !liveFactFields.has('branch')) {
    missingFields.push('branch');
  }

  if (missingFields.length > 0) {
    return `Insufficient info: missing an authoritative student record for ${missingFields.join(' and ')} required by ${livePolicyIds.join(', ')}.`;
  }

  return `Insufficient info: not enough unambiguous official evidence to decide (citing ${evidence.join(', ') || 'none'}).`;
}
