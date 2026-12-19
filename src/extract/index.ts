import type {
  AuthorityLevel,
  ComparisonOp,
  ExtractedDocument,
  ExtractedPolicyRule,
  ExtractedStudentFact,
  ExtractionResult,
  InputDocument,
  NormalizedCase,
  ParsedQuestion,
  PolicyStatusLabel,
  StructuredRecord,
} from '../types/contextWar.ts';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanEntity(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`?.!,;:]+$/g, '')
    .replace(/\s+(?:placement\s+drive|campus\s+drive|drive|role|position|company|opening|internship|job)$/i, '')
    .replace(/^the\s+/i, '')
    .trim();
}

export function parseQuestion(question: string): ParsedQuestion {
  const raw = question.trim();

  const patterns: RegExp[] = [
    /\bis\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+(?:eligible|qualified|allowed|shortlisted)\s+(?:for|to\s+apply\s+(?:for|to))\s+([^?.,!]+)/i,
    /\bdoes\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+(?:qualify|meet\s+(?:the\s+)?(?:criteria|requirements))\s+(?:for|of)\s+([^?.,!]+)/i,
    /\bcan\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+apply\s+(?:for|to)\s+([^?.,!]+)/i,
    /\beligibility\s+of\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+for\s+([^?.,!]+)/i,
  ];

  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match?.[1] && match?.[2]) {
      const studentName = cleanEntity(match[1]);
      const companyName = cleanEntity(match[2]);
      return {
        raw,
        studentName: studentName || null,
        companyName: companyName || null,
      };
    }
  }

  return { raw, studentName: null, companyName: null };
}

const OFFICIAL_HEADER_RE =
  /^\s*(?:official|registrar|exam\s+cell|placement\s+office|placement\s+cell|corrigendum|errata|tpo|controller\s+of\s+examinations)\b/i;

const CORRECTION_HEADER_RE =
  /^\s*(?:official\s+correction|corrected\s+record|revised|amended|update\s+from\s+(?:the\s+)?registrar|registrar\s+update|exam\s+cell\s+correction)\b/i;

const UNOFFICIAL_RE =
  /\b(?:unofficial|rumou?r|gossip|hearsay|whatsapp|telegram|discord|group\s*chat|chat\s+message|student\s+message|forwarded\s+message|friend|classmate|peer|roommate|ta|teaching\s+assistant|some(?:one|body)\s+said|i\s+heard|heard\s+that|apparently|supposedly|unconfirmed|unverified|not\s+sure|speculat\w*|i\s+think|probably|told\s+me|texted|dm(?:ed)?|posted\s+on\s+chat|says|said|claims?|claimed|believes?|mentioned)\b/i;

const UNOFFICIAL_SOURCE_RE =
  /\b(?:student|friend|ta|teaching\s+assistant|rumou?r|chat|whatsapp|telegram|discord|unofficial|peer|gossip|social)\b/i;

const DRAFT_POLICY_RE =
  /(?:^\s*draft\b|\b(?:draft\s+policy|preliminary\s+policy|proposed\s+policy|tentative\s+policy|initial\s+draft|old\s+draft|earlier\s+draft|under\s+review|subject\s+to\s+approval|not\s+final|pending\s+approval)\b)/i;

const POLICY_KEYWORD_RE =
  /\b(?:policy|requires?|does\s+not\s+require|must\s+have|eligibility|eligible\s+if|criteria|criterion|cut[\s-]?off|minimum|min\b|at\s+least|not\s+below|maximum|at\s+most|no\s+more\s+than|allowed\s+branch(?:es)?|only\s+for\s+branch(?:es)?|graduating\s+in|zero\s+active\s+backlogs?|no\s+active\s+backlogs?\s+allowed)\b/i;

const CORRECTION_KEYWORD_RE =
  /\b(?:official\s+correction|corrected\s+record|update\s+from\s+(?:the\s+)?registrar|registrar\s+update|exam\s+cell\s+correction|correction|corrected|corrigendum|errata|rectif\w+|revised\b|amended\b|updated\s+(?:record|policy|criteria|notice)|amendment|supersedes|replaces|overrides)\b/i;

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const NEGATED_CGPA_POLICY_RE =
  /\b(?:does\s+not|doesn't|do\s+not|don't|will\s+not|won't)\s+(?:require|have|enforce|set|need)\s+(?:a\s+|any\s+)?(?:minimum|min\.?\s+)?c?gpa(?:\s+(?:requirement|cutoff|cut[\s-]?off|threshold))?\b|\bno\s+(?:minimum|min\.?)\s+c?gpa(?:\s+(?:requirement|cutoff|cut[\s-]?off|threshold))?\b/i;

function classifyAuthority(doc: InputDocument, hasPolicyRules: boolean): AuthorityLevel {
  const text = doc.text;
  const source = doc.source ?? '';

  if (source && UNOFFICIAL_SOURCE_RE.test(source) && !OFFICIAL_HEADER_RE.test(text)) {
    return 'unofficial';
  }

  // Explicitly unofficial markers beat everything unless preceded by an official office header
  if (/^\s*unofficial\b/i.test(text)) {
    return 'unofficial';
  }
  if (UNOFFICIAL_RE.test(text) && !OFFICIAL_HEADER_RE.test(text)) {
    return 'unofficial';
  }

  // Quoted student/friend speech like "Riya says: ..." or "A friend wrote: ..."
  if (/^\s*(?:[A-Z][a-z]+\s+)?(?:friend|student|classmate|peer|rumou?r)\s*[:\-]/i.test(text)) {
    return 'unofficial';
  }

  if (CORRECTION_HEADER_RE.test(text)) {
    return hasPolicyRules || POLICY_KEYWORD_RE.test(text)
      ? 'policy_correction'
      : 'official_correction';
  }

  if (DRAFT_POLICY_RE.test(text)) {
    return 'draft_policy';
  }

  const isCorrection = CORRECTION_KEYWORD_RE.test(text);
  const looksLikePolicy = hasPolicyRules || POLICY_KEYWORD_RE.test(text);

  if (looksLikePolicy) {
    return isCorrection ? 'policy_correction' : 'final_policy';
  }

  if (isCorrection) {
    return 'official_correction';
  }

  return 'official_record';
}

function extractSupersedes(text: string, selfId: string, validDocIds: Set<string>): string[] {
  const found = new Set<string>();
  const addIfKnown = (rawCandidate: string | undefined) => {
    if (!rawCandidate) return;
    const candidate = rawCandidate.trim();
    if (!candidate) return;
    if (candidate.toUpperCase() === selfId.toUpperCase()) return;

    // Preserve the exact ID casing from the input document set when known.
    for (const knownId of validDocIds) {
      if (knownId.toUpperCase() === candidate.toUpperCase()) {
        found.add(knownId);
      }
    }
  };

  // Prefix forms: "corrects D2", "correction to/of D2", "replaces D2", "in place of document D2", etc.
  const prefixPattern =
    /\b(?:corrects|correcting|correction\s+(?:to|of)|replaces|replacing|supersedes|superseding|overrides|overriding|updates|updating|amends|amending|revises|revising|in\s+place\s+of|instead\s+of|erratum\s+(?:for|to))\s+(?:(?:doc(?:ument)?|record)\.?\s+)?#?([A-Za-z][A-Za-z0-9_-]*)/gi;

  for (const match of text.matchAll(prefixPattern)) {
    addIfKnown(match[1]);
  }

  // Passive/suffix forms: "D2 is replaced", "document D2 is corrected", "record D2 is wrong/incorrect/void/invalid"
  const passivePattern =
    /(?:\b(?:doc(?:ument)?|record)\.?\s+)?#?\b([A-Za-z][A-Za-z0-9_-]*)\s+(?:is|was|has\s+been)\s+(?:replaced|corrected|wrong|incorrect|void|invalid)\b/gi;

  for (const match of text.matchAll(passivePattern)) {
    addIfKnown(match[1]);
  }

  return Array.from(found);
}

function mentionsName(text: string, name: string | null): boolean {
  if (!name) return false;
  const re = new RegExp(`\\b${escapeRegex(name)}\\b`, 'i');
  return re.test(text);
}

function parseOp(rawOp: string | undefined): ComparisonOp {
  if (!rawOp) return '>=';
  const norm = rawOp.trim().toLowerCase();
  if (norm === '>=' || norm === 'at least' || norm === 'minimum' || norm === 'min' || norm === 'or higher' || norm === 'or above' || norm === '+') {
    return '>=';
  }
  if (norm === '>' || norm === 'above' || norm === 'greater than' || norm === 'more than') {
    return '>';
  }
  if (norm === '<=' || norm === 'at most' || norm === 'maximum' || norm === 'max' || norm === 'no more than' || norm === 'up to') {
    return '<=';
  }
  if (norm === '<' || norm === 'below' || norm === 'less than' || norm === 'under') {
    return '<';
  }
  if (norm === '==' || norm === '=' || norm === 'is' || norm === 'of') {
    return '==';
  }
  return '>=';
}


const BRANCH_ALIASES: Array<[RegExp, string]> = [
  [/\bcomputer\s+science(?:\s+(?:and|&)\s+engineering)?\b/gi, 'CSE'],
  [/\binformation\s+technology\b/gi, 'IT'],
  [/\belectronics\s+(?:and|&)\s+communication(?:s)?(?:\s+engineering)?\b/gi, 'ECE'],
  [/\belectrical(?:\s+(?:and|&)\s+electronics)?(?:\s+engineering)?\b/gi, 'EEE'],
  [/\bmechanical(?:\s+engineering)?\b/gi, 'ME'],
  [/\bcivil(?:\s+engineering)?\b/gi, 'CE'],
  [/\bartificial\s+intelligence(?:\s+(?:and|&)\s+data\s+science)?\b/gi, 'AI'],
  [/\bdata\s+science\b/gi, 'DS'],
];

/** Collect canonical branch codes mentioned in text (codes like CSE, or names like "Mechanical"). */
function findBranchCodes(text: string): string[] {
  let t = text;
  const found: string[] = [];
  for (const [re, code] of BRANCH_ALIASES) {
    if (re.test(t)) found.push(code);
    re.lastIndex = 0;
    t = t.replace(re, ' ');
  }
  for (const m of t.match(/\b(?:CSE|CS|IT|ECE|EEE|EE|ME|CE|AI|DS|ML)\b/g) ?? []) found.push(m);
  return Array.from(new Set(found));
}

function extractPolicyRules(
  doc: InputDocument,
  index: number,
  authority: AuthorityLevel,
  companyName: string | null,
  supersedes: string[],
): ExtractedPolicyRule[] {
  if (authority === 'unofficial') return [];

  const text = doc.text;
  const isPolicyLike = POLICY_KEYWORD_RE.test(text) || DRAFT_POLICY_RE.test(text);
  if (!isPolicyLike) return [];

  // Only attribute policy rules to the target company if the doc mentions it
  // (or if we don't know the target company name yet).
  if (companyName && !mentionsName(text, companyName)) {
    return [];
  }

  const ruleAuthority: ExtractedPolicyRule['authority'] =
    authority === 'draft_policy'
      ? 'draft_policy'
      : authority === 'policy_correction'
        ? 'policy_correction'
        : 'final_policy';

  const rules: ExtractedPolicyRule[] = [];

  // 1. CGPA requirement (skip if negated, e.g. "does NOT require a minimum CGPA")
  if (!NEGATED_CGPA_POLICY_RE.test(text)) {
    const cgpaPatterns: Array<{ re: RegExp; op: (m: RegExpMatchArray) => ComparisonOp; val: (m: RegExpMatchArray) => number }> = [
      {
        re: /\bc?gpa\s*(>=|>|<=|<|==|=)\s*(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: (m) => parseOp(m[1]),
        val: (m) => Number.parseFloat(m[2]),
      },
      {
        re: /\b(?:minimum|min\.?)\s+c?gpa\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
      {
        re: /\bc?gpa\s+(?:of\s+)?(at\s+least|not\s+below|no\s+less\s+than|above|greater\s+than|more\s+than)\s+(\d+(?:\.\d+)?)(?!\s*%)/i,
        op: (m) => {
          const phrase = m[1].toLowerCase();
          return phrase.includes('not below') || phrase.includes('no less than')
            ? '>='
            : parseOp(m[1]);
        },
        val: (m) => Number.parseFloat(m[2]),
      },
      {
        re: /\bcut[\s-]?off\s+(?:of|is|:)?\s*(\d+(?:\.\d+)?)\s*c?gpa\b/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
      {
        re: /\bc?gpa\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*(\+|or\s+higher|or\s+above)/i,
        op: () => '>=',
        val: (m) => Number.parseFloat(m[1]),
      },
    ];

    for (const p of cgpaPatterns) {
      const match = text.match(p.re);
      if (match) {
        const value = p.val(match);
        if (Number.isFinite(value)) {
          rules.push({
            docId: doc.id,
            docIndex: index,
            authority: ruleAuthority,
            company: companyName,
            key: 'cgpa',
            op: p.op(match),
            value,
            rawText: match[0],
            supersedes,
          });
          break;
        }
      }
    }
  }

  // 2. Active backlogs requirement
  const zeroBacklogMatch =
    text.match(
      /\b(?:zero|no|0|nil|without(?:\s+any)?)\s+(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\b/i,
    ) ??
    text.match(
      /\b(?:backlogs?|arrears?)(?:\s+count)?\s*(?:must\s+be|should\s+be|shall\s+be|needs?\s+to\s+be|is|are|:|==|=)\s*(?:0|zero|nil|none)\b/i,
    ) ??
    text.match(
      /\b(?:cleared?|clear)\s+all\s+(?:\w+\s+)?(?:backlogs?|arrears?)\b|\bbacklog[\s-]?free\b|\b(?:backlogs?|arrears?)\s+(?:must|should)\s+(?:all\s+)?be\s+cleared\b/i,
    );
  if (zeroBacklogMatch) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'active_backlogs',
      op: '==',
      value: 0,
      rawText: zeroBacklogMatch[0],
      supersedes,
    });
  } else {
    const backlogBoundMatch =
      text.match(/\b(?:at\s+most|max(?:imum)?(?:\s+of)?|up\s+to|no\s+more\s+than|not\s+(?:more\s+than|exceed(?:ing)?)|<=)\s*(\d+)\s+(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\b/i) ??
      text.match(/\b(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\s*(<=|<|==|=)\s*(\d+)/i);

    if (backlogBoundMatch) {
      const isSecondForm = /^(<=|<|==|=)$/.test(backlogBoundMatch[1]);
      const op = isSecondForm ? parseOp(backlogBoundMatch[1]) : '<=';
      const value = Number.parseInt(isSecondForm ? backlogBoundMatch[2] : backlogBoundMatch[1], 10);
      if (Number.isFinite(value)) {
        rules.push({
          docId: doc.id,
          docIndex: index,
          authority: ruleAuthority,
          company: companyName,
          key: 'active_backlogs',
          op,
          value,
          rawText: backlogBoundMatch[0],
          supersedes,
        });
      }
    }
  }

  // 3. Aggregate percentage requirement (e.g., "percentage >= 60%", "minimum 65%")
  const pctMatch =
    text.match(/\b(?:percentage|aggregate|marks?)\s*(>=|>|<=|<)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(?:minimum|min\.?|at\s+least)\s+(\d+(?:\.\d+)?)\s*%/i);
  if (pctMatch) {
    const hasOp = /^(>=|>|<=|<)$/.test(pctMatch[1]);
    const op = hasOp ? parseOp(pctMatch[1]) : '>=';
    const value = Number.parseFloat(hasOp ? pctMatch[2] : pctMatch[1]);
    if (Number.isFinite(value)) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'percentage',
        op,
        value,
        rawText: pctMatch[0],
        supersedes,
      });
    }
  }

  // 4. Graduation year requirement (e.g., "2026 batch only", "graduating in 2026")
  const gradMatch = text.match(
    /\b(?:batch\s+of\s+|class\s+of\s+|graduating\s+in\s+|graduation\s+year\s*(?:is|of|:|=|==)?\s*)?(20\d{2})\s*(?:batch|graduates?|pass(?:ing)?[\s-]?out)?\b/i,
  );
  if (
    gradMatch &&
    /\b(?:batch|class\s+of|graduat|pass(?:ing)?[\s-]?out)\b/i.test(text)
  ) {
    rules.push({
      docId: doc.id,
      docIndex: index,
      authority: ruleAuthority,
      company: companyName,
      key: 'graduation_year',
      op: '==',
      value: Number.parseInt(gradMatch[1], 10),
      rawText: gradMatch[0],
      supersedes,
    });
  }

  // 5. Branch restriction (e.g., "only CSE and IT branches", "branches: CSE, ECE")
  const branchLineMatch = text.match(
    /\b(?:allowed\s+branches?|branches?\s*(?:allowed|eligible)?\s*:|only\s+(?:for\s+)?(?:students\s+(?:from|in)\s+)?)\s*([A-Z,\s/&]+(?:\s+branch(?:es)?)?)/i,
  );
  if (branchLineMatch) {
    const branches = Array.from(
      new Set(
        (branchLineMatch[1].match(/\b(?:CSE|CS|IT|ECE|EEE|EE|ME|CE|AI|DS|ML)\b/gi) ?? []).map((b) =>
          b.toUpperCase(),
        ),
      ),
    );
    if (branches.length > 0) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'branch',
        op: 'in',
        value: branches,
        rawText: branchLineMatch[0],
        supersedes,
      });
    }
  }

  // 5b. Branch restriction fallback: "open to CSE and IT branches only", "Mechanical not eligible"
  if (
    !rules.some((r) => r.key === 'branch') &&
    /\b(?:branch(?:es)?|department|stream)\b/i.test(text) &&
    /\b(?:only|restricted|limited|open\s+to|allowed|eligible)\b/i.test(text) &&
    !/\ball\s+branches\b/i.test(text)
  ) {
    const codes = findBranchCodes(text);
    if (codes.length > 0) {
      rules.push({
        docId: doc.id,
        docIndex: index,
        authority: ruleAuthority,
        company: companyName,
        key: 'branch',
        op: 'in',
        value: codes,
        rawText: codes.join(','),
        supersedes,
      });
    }
  }

  return rules;
}

function extractStudentFacts(
  doc: InputDocument,
  index: number,
  authority: AuthorityLevel,
  studentName: string | null,
  supersedes: string[],
): ExtractedStudentFact[] {
  if (authority === 'unofficial' || authority === 'draft_policy') {
    return [];
  }

  const text = doc.text;

  // Do not extract student facts from pure policy statements unless they name the student.
  if (studentName && !mentionsName(text, studentName)) {
    return [];
  }
  if (!studentName && POLICY_KEYWORD_RE.test(text)) {
    return [];
  }

  const factAuthority: ExtractedStudentFact['authority'] =
    authority === 'official_correction' || authority === 'policy_correction'
      ? 'official_correction'
      : 'official_record';

  const facts: ExtractedStudentFact[] = [];

  // 1. CGPA fact (handles CGPA/GPA, integers & decimals, excludes percentages like "70%")
  const cgpaFactMatch =
    text.match(/\bc?gpa\s*(?:stands\s+at|is\s+now|now\s+is|now|of|is|:|=)\s*(\d+(?:\.\d+)?)(?!\s*%)/i) ??
    text.match(/\b(?:scored|achieved|secured|obtained|holds|has)\s+(?:a\s+)?c?gpa\s+(?:of\s+)?(\d+(?:\.\d+)?)(?!\s*%)/i) ??
    text.match(/\b(?:scored|achieved|secured|obtained|holds|has)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*c?gpa\b/i) ??
    text.match(/\bc?gpa\s+(\d+(?:\.\d+)?)(?!\s*%)/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*c?gpa\b/i);

  if (cgpaFactMatch?.[1]) {
    const value = Number.parseFloat(cgpaFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 10) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'cgpa',
        value,
        rawText: cgpaFactMatch[0],
        supersedes,
      });
    }
  }

  // 2. Active backlogs fact (zero phrasings first so "no pending arrears" isn't misread as nonzero)
  const zeroMatch = text.match(
    /\b(?:no|zero|0|without(?:\s+any)?)\s+(?:history\s+of\s+|active\s+|current\s+|standing\s+|pending\s+)*(?:backlogs?|arrears?)\b|\b(?:has\s+)?cleared\s+all\s+(?:active\s+|pending\s+|standing\s+)?(?:backlogs?|arrears?)\b|\ball\s+(?:active\s+|pending\s+|standing\s+)?(?:backlogs?|arrears?)\s+(?:are\s+|have\s+been\s+)?cleared\b|\b(?:active\s+|pending\s+|standing\s+)?(?:backlogs?|arrears?)\s+count\s*(?:is|:|=)\s*(?:0|zero|none)\b|\b(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)\s*(?:is|are|:|=)?\s*(?:0|zero|none|nil)\b/i,
  );
  if (zeroMatch) {
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'active_backlogs',
      value: 0,
      rawText: zeroMatch[0],
      supersedes,
    });
  } else {
    const countMatch =
      text.match(/\b(?:has|with|carries|currently\s+has|now\s+has)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|an|a)\s+(?:active\s+|current\s+|standing\s+|pending\s+)*(?:backlogs?|arrears?)\b/i) ??
      text.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:active\s+|current\s+|standing\s+|pending\s+)*(?:backlogs?|arrears?)\b/i) ??
      text.match(/\b(?:active\s+|current\s+|standing\s+|pending\s+)?(?:backlogs?|arrears?)(?:\s+count)?\s*(?:is|are|:|=)?\s*(\d{1,2})\b/i) ??
      text.match(/\bfailed\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|an|a)\s+(?:subjects?|courses?|papers?)\b(?=[^.]*\b(?:not\s+cleared|uncleared|pending)\b)/i);

    if (countMatch?.[1]) {
      const rawToken = countMatch[1].toLowerCase();
      const value = rawToken in WORD_NUMBERS ? WORD_NUMBERS[rawToken] : Number.parseInt(rawToken, 10);
      if (Number.isFinite(value) && value >= 0) {
        facts.push({
          docId: doc.id,
          docIndex: index,
          authority: factAuthority,
          student: studentName,
          key: 'active_backlogs',
          value,
          rawText: countMatch[0],
          supersedes,
        });
      }
    } else {
      // Numberless nonzero phrasing, e.g. "has pending arrears" or "has active backlog"
      const implicitOneMatch = text.match(
        /\b(?:has|with|carries|currently\s+has|now\s+has)\s+(?:active|current|standing|pending)\s+(?:backlogs?|arrears?)\b/i,
      );
      if (implicitOneMatch) {
        facts.push({
          docId: doc.id,
          docIndex: index,
          authority: factAuthority,
          student: studentName,
          key: 'active_backlogs',
          value: 1,
          rawText: implicitOneMatch[0],
          supersedes,
        });
      }
    }
  }

  // 3. Percentage fact
  const pctFactMatch =
    text.match(/\b(?:percentage|aggregate|marks?)\s*(?:of|is|:|=)\s*(\d+(?:\.\d+)?)\s*%?/i) ??
    text.match(/\b(\d+(?:\.\d+)?)\s*%(?:\s+(?:aggregate|percentage|overall)\b)?/i);
  if (pctFactMatch?.[1]) {
    const value = Number.parseFloat(pctFactMatch[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'percentage',
        value,
        rawText: pctFactMatch[0],
        supersedes,
      });
    }
  }

  // 4. Graduation year fact
  const gradFactMatch = text.match(
    /\b(?:batch\s+of\s+|class\s+of\s+|graduating\s+in\s+|graduation\s+year\s*(?:is|of|:|=)\s*)(20\d{2})\b|\b(20\d{2})\s+batch\b/i,
  );
  if (gradFactMatch) {
    const rawYear = gradFactMatch[1] ?? gradFactMatch[2];
    const value = Number.parseInt(rawYear, 10);
    if (Number.isFinite(value)) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'graduation_year',
        value,
        rawText: gradFactMatch[0],
        supersedes,
      });
    }
  }

  // 5. Branch fact (require uppercase branch token to avoid false positives like "in it")
  const branchFactMatch = text.match(
    /\b(?:[Bb]ranch|[Dd]epartment|[Mm]ajor|[Dd]ept\.?|from|in)\s*(?:is|:|=)?\s*(CSE|CS|IT|ECE|EEE|EE|ME|CE|AI|DS|ML)\b/,
  );
  if (branchFactMatch?.[1]) {
    facts.push({
      docId: doc.id,
      docIndex: index,
      authority: factAuthority,
      student: studentName,
      key: 'branch',
      value: branchFactMatch[1].toUpperCase(),
      rawText: branchFactMatch[0],
      supersedes,
    });
  }

  if (!facts.some((f) => f.key === 'branch') && /\b(?:branch|department|stream|enrolled|studies|studying|pursuing|belongs?)\b/i.test(text)) {
    const codes = findBranchCodes(text);
    if (codes.length === 1) {
      facts.push({
        docId: doc.id,
        docIndex: index,
        authority: factAuthority,
        student: studentName,
        key: 'branch',
        value: codes[0],
        rawText: codes[0],
        supersedes,
      });
    }
  }

  return facts;
}

function extractDate(doc: InputDocument): string | null {
  if (doc.timestamp && !Number.isNaN(Date.parse(doc.timestamp))) {
    return doc.timestamp;
  }
  const isoMatch = doc.text.match(/\b(\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?Z?)?)\b/);
  if (isoMatch?.[1]) return isoMatch[1];

  const slashMatch = doc.text.match(/\b(\d{4}\/\d{2}\/\d{2})\b/);
  if (slashMatch?.[1]) return slashMatch[1].replace(/\//g, '-');

  const namedMatch = doc.text.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/i,
  );
  if (namedMatch?.[1]) return namedMatch[1];

  return null;
}

function policyFieldName(key: ExtractedPolicyRule['key']): string {
  switch (key) {
    case 'cgpa':
      return 'min_cgpa';
    case 'active_backlogs':
      return 'max_backlogs';
    case 'percentage':
      return 'min_percentage';
    default:
      return key;
  }
}

function extractOtherDriveName(text: string): string | null {
  const match = text.match(
    /\b(?:draft\s+policy|final\s+policy|policy|revised\s+policy|updated\s+policy)?\s*[:\-]?\s*([A-Z][a-zA-Z0-9&._-]*)\s+(?:requires?|cut[\s-]?off|policy|must\s+have|minimum|eligibility)\b/,
  );
  if (!match?.[1]) return null;
  const candidate = match[1].trim();
  if (/^(?:Draft|Final|Revised|Updated|Policy|Official|Placement|TPO|The|A|An)$/i.test(candidate)) {
    return null;
  }
  return candidate;
}

function toStructuredRecords(
  extractedDoc: ExtractedDocument,
  rawDoc: InputDocument,
  date: string | null,
): StructuredRecord[] {
  const replaces = extractedDoc.supersedes[0] ?? null;

  if (extractedDoc.authority === 'unofficial') {
    return [
      {
        id: extractedDoc.id,
        kind: 'noise',
        status_label: 'unknown',
        authority: 'unofficial',
        subject: null,
        field: 'unknown',
        value: null,
        replaces,
        date,
      },
    ];
  }

  const out: StructuredRecord[] = [];
  const policyStatus: PolicyStatusLabel =
    extractedDoc.authority === 'draft_policy'
      ? 'draft'
      : extractedDoc.authority === 'final_policy' || extractedDoc.authority === 'policy_correction'
        ? 'final'
        : 'unknown';

  for (const rule of extractedDoc.policyRules) {
    out.push({
      id: rule.docId,
      kind: extractedDoc.authority === 'policy_correction' ? 'correction' : 'policy',
      status_label: policyStatus,
      authority: 'official',
      subject: rule.company,
      field: policyFieldName(rule.key),
      value: rule.value,
      replaces,
      date,
    });
  }

  for (const fact of extractedDoc.studentFacts) {
    out.push({
      id: fact.docId,
      kind: fact.authority === 'official_correction' ? 'correction' : 'student_fact',
      status_label: 'unknown',
      authority: 'official',
      subject: fact.student,
      field: fact.key,
      value: fact.value,
      replaces,
      date,
    });
  }

  // Emit a policy record with the detected drive name even if it belongs to another drive,
  // so the resolver can explicitly record it in "ignored" for rule 5.
  if (out.length === 0) {
    const otherDrive =
      extractedDoc.authority === 'final_policy' ||
      extractedDoc.authority === 'draft_policy' ||
      extractedDoc.authority === 'policy_correction'
        ? extractOtherDriveName(rawDoc.text)
        : null;

    if (otherDrive) {
      out.push({
        id: extractedDoc.id,
        kind: 'policy',
        status_label: policyStatus,
        authority: 'official',
        subject: otherDrive,
        field: 'policy',
        value: null,
        replaces,
        date,
      });
    }
  }

  return out;
}

const NAME_TOKEN = "[A-Z][a-zA-Z.'-]*";
const NAME_STOP_WORDS = new Set([
  'Official', 'Corrected', 'Revised', 'Draft', 'Final', 'Policy', 'Record', 'Document',
  'Student', 'Notice', 'Update', 'Correction', 'The', 'Her', 'His', 'Their', 'Registrar',
  'Amended', 'Exam', 'Cell', 'Placement', 'Office', 'Registry', 'Per', 'Note', 'Dept',
]);

function extractNamedStudent(text: string): string | null {
  const full = `((?:${NAME_TOKEN}\\s+){0,2}${NAME_TOKEN})`;
  const patterns: RegExp[] = [
    new RegExp(`\\b${full}(?:'s)?\\s+(?:cumulative\\s+)?(?:CGPA|GPA)\\b`),
    new RegExp(
      `\\b${full}\\s+(?:has|holds|scored|achieved|carries|currently\\s+has|now\\s+has|cleared|is\\s+enrolled)\\b`,
    ),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    const tokens = match[1].split(/\s+/);
    while (tokens.length > 0 && NAME_STOP_WORDS.has(tokens[0])) tokens.shift();
    if (tokens.length > 0) return tokens.join(' ');
  }
  return null;
}

/** Same person if one name's tokens are a subset of the other's ("Asha" ~ "Asha Rao"; "Zoya Ali" != "Zoya Khan"). */
function sameStudent(a: string, b: string): boolean {
  const ta = a.toLowerCase().split(/\s+/).filter(Boolean);
  const tb = b.toLowerCase().split(/\s+/).filter(Boolean);
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return small.every((t) => big.includes(t));
}

export function extractCase(normalized: NormalizedCase): ExtractionResult {
  const question = parseQuestion(normalized.question);
  const textById = new Map(normalized.documents.map((d) => [d.id, d.text]));
  const records: StructuredRecord[] = [];

  const documents: ExtractedDocument[] = normalized.documents.map((doc, index) => {
    const supersedes = extractSupersedes(doc.text, doc.id, normalized.validDocIds);
    const explicitStudentInDoc = extractNamedStudent(doc.text);
    const mentionsTargetStudent = mentionsName(doc.text, question.studentName);
    const hasDifferentExplicitStudent =
      explicitStudentInDoc !== null &&
      question.studentName !== null &&
      !sameStudent(explicitStudentInDoc, question.studentName);

    // Allow explicit corrections (e.g., "Official correction to D2: CGPA is 6.8") to inherit target context
    // ONLY when the correction does not name a different student or company.
    const inheritsCompany = supersedes.some((id) =>
      mentionsName(textById.get(id) ?? '', question.companyName),
    );
    const inheritsStudent =
      !hasDifferentExplicitStudent &&
      supersedes.some((id) => mentionsName(textById.get(id) ?? '', question.studentName));

    const initialAuthority = classifyAuthority(doc, false);
    const effectiveCompany =
      inheritsCompany && !mentionsName(doc.text, question.companyName)
        ? null
        : question.companyName;

    const policyRules = extractPolicyRules(
      doc,
      index,
      initialAuthority,
      effectiveCompany,
      supersedes,
    ).map((r) => ({ ...r, company: question.companyName }));

    const authority =
      initialAuthority === 'unofficial' || initialAuthority === 'draft_policy'
        ? initialAuthority
        : classifyAuthority(doc, policyRules.length > 0);

    // Keep actual subject name for same-subject enforcement in resolver.
    const recordStudentSubject = mentionsTargetStudent
      ? question.studentName
      : hasDifferentExplicitStudent
        ? explicitStudentInDoc
        : inheritsStudent
          ? question.studentName
          : question.studentName;

    const extractStudentArg =
      hasDifferentExplicitStudent
        ? explicitStudentInDoc
        : inheritsStudent && !mentionsTargetStudent
          ? null
          : question.studentName;

    const studentFacts = extractStudentFacts(
      doc,
      index,
      authority,
      extractStudentArg,
      supersedes,
    ).map((f) => ({ ...f, student: recordStudentSubject }));

    const extractedDoc: ExtractedDocument = {
      id: doc.id,
      index,
      text: doc.text,
      authority,
      supersedes,
      policyRules,
      studentFacts,
    };

    records.push(...toStructuredRecords(extractedDoc, doc, extractDate(doc)));
    return extractedDoc;
  });

  return { question, documents, records };
}
