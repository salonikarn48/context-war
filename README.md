# Context War

Rule-based campus placement eligibility agent with a React + Tailwind visual reasoning workbench and an Express + TypeScript backend API.

## How to run

- Development server (port from `PORT`, defaults to `3000`, bound to `0.0.0.0`):
  ```bash
  npm run dev
  ```
- Production build & start:
  ```bash
  npm run build
  npm start
  ```

## How to test

- Full test suite:
  ```bash
  npm test
  ```
- Type-check:
  ```bash
  npm run lint
  ```

## API

All API and health endpoints respond with `Content-Type: application/json` and permissive CORS headers (`Access-Control-Allow-Origin: *`, with `OPTIONS` preflight returning `204`).

### `GET /health`
Returns `{"ok": true}`.

### `POST /api/context-war`
Returns **only** these two keys:
```json
{
  "decision": "eligible" | "ineligible" | "insufficient_info",
  "evidence": ["D1", "D3", "D5"]
}
```

#### `curl` example (demo case)
```bash
curl -X POST http://localhost:3000/api/context-war \
  -H "Content-Type: application/json" \
  -d '{
    "case_id": "demo-nexa-asha",
    "question": "Is Asha eligible for Nexa?",
    "documents": [
      { "id": "D1", "text": "Nexa requires CGPA >= 7.0 and zero active backlogs." },
      { "id": "D2", "text": "Draft policy: Nexa requires CGPA >= 7.5." },
      { "id": "D3", "text": "Asha has a CGPA of 7.2." },
      { "id": "D5", "text": "Asha has no active backlogs." }
    ]
  }'
```
Expected response:
```json
{
  "decision": "eligible",
  "evidence": ["D1", "D3", "D5"]
}
```

Input parsing is tolerant:
- Document array: `"documents"`, `"docs"`, `"records"`, or `"context"` (also `"items"`).
- Document text: `"text"`, `"content"`, `"body"`, or `"message"` (also `"statement"`).
- Document ID: `"id"`, `"doc_id"`, or `"docId"` (fallback: `"D<index+1>"`).
- Unicode/whitespace normalization strips zero-width characters, replaces non-breaking spaces, normalizes smart quotes/dashes, and converts `≥`/`≤` to `>=`/`<=`.
- Empty/missing documents or unexpected errors safely return HTTP `200` with `"decision": "insufficient_info"` and a safe fallback evidence list (never a `500`).

### `POST /api/context-war/explain` *(debug & UI)*
Accepts the same input JSON and returns `decision`, `evidence`, `live`, `ignored` (with reasons), and `conflicts`.

## Deploy (Render / Railway)

| Setting | Value |
| --- | --- |
| Build command | `npm install && npm run build` |
| Start command | `npm start` *(runs `tsx server.ts`)* |
| Environment variable | `PORT` *(injected automatically by Render/Railway; defaults to `3000`)* |
| Node environment | `NODE_ENV=production` *(serves built frontend from `dist/` and falls back to `dist/index.html` for non-API `GET` routes)* |

`tsx` is listed in `dependencies` so production installs do not need `devDependencies` to start `server.ts`.

## Architecture

```text
server.ts                 # Express server (/health, /api/context-war, /api/context-war/explain, static dist/)
src/
  App.tsx                 # React + Tailwind single-page visual reasoning UI
  ui/
    examples.ts           # Built-in verified examples + client-side explanation builder
    components/
      AuditTrail.tsx      # Document audit trail with All/Cited/Ignored/Conflicts filters
      JsonBlocks.tsx      # Collapsible judge & explain Raw JSON blocks with Copy button
  types/contextWar.ts     # Shared TypeScript interfaces across pipeline stages
  pipeline/
    validate.ts           # Unicode normalization, tolerant parser, strict output validator
    index.ts              # Safe try/catch orchestrator
  extract/index.ts        # Rule-based (regex/keyword) extraction into structured records
  resolve/index.ts        # Authority, draft-vs-final + dates, cycle-safe correction chains, conflicts
  decide/index.ts         # Disqualifier-first eligibility evaluation with exact-boundary pass rules
  evidence/index.ts       # Minimal live-only citation selector (max 5 distinct IDs)
tests/
  contextWar.test.ts      # Core pipeline, demo case, and regression tests
  extraction.test.ts      # Backlog, CGPA, policy threshold, correction, and unofficial phrasing tests
  resolver.test.ts        # All resolver rules including chains, cycles, dates, and conflicts
  decision_evidence.test.ts # Decision boundary, disqualifier-first, and minimal-evidence tests
  e2e.test.ts             # Real HTTP end-to-end tests against createApp()
```

## Known limitations of rule-based extraction

- **Unusual paraphrasing**: Heavily indirect sentences, sarcasm, or multi-sentence pronoun coreference (e.g., `"She scored below the bar last term"` without naming the student) may not extract.
- **Ambiguous entities**: Complex multi-word company/student names or typos in names can miss exact word-boundary matching.
- **Implicit negation / exceptions**: Conditional waivers (e.g., `"except for gold medalists"`) and compound negations beyond the implemented patterns are not interpreted semantically.
- **Date formats**: Relative dates (e.g., `"yesterday"`, `"last Friday"`) cannot be ordered against calendar dates; only explicit parseable dates are compared.
- **Single-document multi-student facts**: If one document lists attributes for multiple students in the same sentence, regex extraction may attach only the first matched student/value pair.
