export type Decision = 'eligible' | 'ineligible' | 'insufficient_info';

export interface InputDocument {
  id: string;
  text: string;
  source?: string;
  timestamp?: string;
}

export interface NormalizedCase {
  caseId: string;
  question: string;
  documents: InputDocument[];
  validDocIds: Set<string>;
}

export interface ApiOutput {
  decision: Decision;
  evidence: string[];
}

export type AuthorityLevel =
  | 'unofficial'
  | 'draft_policy'
  | 'final_policy'
  | 'policy_correction'
  | 'official_record'
  | 'official_correction';

export type CriterionKey =
  | 'cgpa'
  | 'active_backlogs'
  | 'percentage'
  | 'graduation_year'
  | 'branch';

export type ComparisonOp = '>=' | '>' | '<=' | '<' | '==' | 'in';

export type FieldValue = number | string | string[];

export interface ExtractedPolicyRule {
  docId: string;
  docIndex: number;
  authority: 'draft_policy' | 'final_policy' | 'policy_correction';
  company: string | null;
  key: CriterionKey;
  op: ComparisonOp;
  value: FieldValue;
  rawText: string;
  supersedes: string[];
}

export interface ExtractedStudentFact {
  docId: string;
  docIndex: number;
  authority: 'official_record' | 'official_correction';
  student: string | null;
  key: CriterionKey;
  value: number | string;
  rawText: string;
  supersedes: string[];
}

export interface ExtractedDocument {
  id: string;
  index: number;
  text: string;
  authority: AuthorityLevel;
  supersedes: string[];
  policyRules: ExtractedPolicyRule[];
  studentFacts: ExtractedStudentFact[];
}

export interface ParsedQuestion {
  raw: string;
  studentName: string | null;
  companyName: string | null;
}

export type RecordKind = 'policy' | 'student_fact' | 'correction' | 'noise';

export type PolicyStatusLabel = 'final' | 'draft' | 'unknown';

export type RecordAuthority = 'official' | 'unofficial';

export interface StructuredRecord {
  id: string;
  kind: RecordKind;
  status_label: PolicyStatusLabel;
  authority: RecordAuthority;
  subject: string | null;
  field: string;
  value: FieldValue | null;
  replaces: string | null;
  date: string | null;
}

export interface IgnoredRecord {
  id: string;
  reason: string;
}

export interface ResolverConflict {
  subject: string;
  field: string;
  ids: string[];
}

export interface ResolverOutput {
  live: StructuredRecord[];
  ignored: IgnoredRecord[];
  conflicts: ResolverConflict[];
}

export interface ExtractionResult {
  question: ParsedQuestion;
  documents: ExtractedDocument[];
  records: StructuredRecord[];
}

export interface ConflictRecord {
  scope: 'policy' | 'student';
  key: CriterionKey;
  docIds: string[];
  reason: string;
}

export interface ResolutionResult {
  question: ParsedQuestion;
  resolvedRules: Map<CriterionKey, ExtractedPolicyRule>;
  resolvedFacts: Map<CriterionKey, ExtractedStudentFact>;
  conflicts: ConflictRecord[];
  droppedUnofficialIds: string[];
  supersededIds: string[];
  relevantPolicyDocIds: string[];
  relevantFactDocIds: string[];
  resolverOutput: ResolverOutput;
}

export type CriterionStatus = 'met' | 'not_met' | 'missing' | 'conflict';

export interface CriterionEvaluation {
  key: CriterionKey;
  status: CriterionStatus;
  rule: ExtractedPolicyRule;
  fact?: ExtractedStudentFact;
  policyDocIds: string[];
  factDocIds: string[];
  reason: string;
}

export interface DecisionResult {
  decision: Decision;
  evaluations: CriterionEvaluation[];
  conflicts: ConflictRecord[];
  reason: string;
}
