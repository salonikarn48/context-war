import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveRecords } from '../src/resolve/index.ts';
import type { StructuredRecord } from '../src/types/contextWar.ts';

function makeRecord(overrides: Partial<StructuredRecord> & Pick<StructuredRecord, 'id'>): StructuredRecord {
  return {
    kind: 'student_fact',
    status_label: 'unknown',
    authority: 'official',
    subject: 'Asha',
    field: 'cgpa',
    value: 7.2,
    replaces: null,
    date: null,
    ...overrides,
  };
}

describe('Resolver - Milestone 2', () => {
  it('1. final policy beats draft policy', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'draft',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.5,
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D2');
    assert.match(out.ignored[0].reason, /final policy D1/i);
  });

  it('2. draft dated later than final still loses', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
          date: '2025-03-01',
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'draft',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 8.0,
          date: '2025-04-15',
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D2');
    assert.match(out.ignored[0].reason, /draft/i);
  });

  it('2b. when two final policies have dates, the later one wins', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
          date: '2025-02-01',
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 6.5,
          date: '2025-03-10',
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D2']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored[0].id, 'D1');
  });

  it('3. correction chain: D12 corrects D7, D7 corrects D3 -> only D12 live', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D3', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.0 }),
      makeRecord({
        id: 'D7',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 7.4,
        replaces: 'D3',
      }),
      makeRecord({
        id: 'D12',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 6.8,
        replaces: 'D7',
      }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D12']);
    assert.equal(out.live[0].value, 6.8);
    assert.equal(out.conflicts.length, 0);
    assert.deepEqual(out.ignored.map((i) => i.id).sort(), ['D3', 'D7']);
  });

  it('4. correction about a different student is NOT applied', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D3', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({
        id: 'D8',
        kind: 'correction',
        subject: 'Ravi',
        field: 'cgpa',
        value: 6.1,
        replaces: 'D3',
      }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.live[0].value, 7.2);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D8');
    assert.match(out.ignored[0].reason, /subject/i);
  });

  it('5. correction about a different field is NOT applied', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D3', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({
        id: 'D9',
        kind: 'correction',
        subject: 'Asha',
        field: 'active_backlogs',
        value: 2,
        replaces: 'D3',
      }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.live[0].value, 7.2);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D9');
    assert.match(out.ignored[0].reason, /field/i);
  });

  it('6. unofficial message ("my friend said the cutoff is 6.0") is ignored', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
        }),
        makeRecord({
          id: 'D4',
          kind: 'noise',
          authority: 'unofficial',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 6.0,
          replaces: 'D1',
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D4');
    assert.match(out.ignored[0].reason, /unofficial/i);
  });

  it('7. policy for another drive is not used', () => {
    const out = resolveRecords(
      [
        makeRecord({
          id: 'D1',
          kind: 'policy',
          status_label: 'final',
          subject: 'Nexa',
          field: 'min_cgpa',
          value: 7.0,
        }),
        makeRecord({
          id: 'D2',
          kind: 'policy',
          status_label: 'final',
          subject: 'Zeta',
          field: 'min_cgpa',
          value: 9.0,
        }),
      ],
      { targetDrive: 'Nexa' },
    );

    assert.deepEqual(out.live.map((r) => r.id), ['D1']);
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.ignored.length, 1);
    assert.equal(out.ignored[0].id, 'D2');
    assert.match(out.ignored[0].reason, /different drive/i);
  });

  it('8. two official records with different CGPA for same student -> reported in conflicts', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D4', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D9', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 6.8 }),
    ]);

    assert.equal(out.live.length, 0);
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0], {
      subject: 'Asha',
      field: 'cgpa',
      ids: ['D4', 'D9'],
    });
  });

  it('9. cyclic corrections (D5 corrects D6, D6 corrects D5) do not crash', () => {
    const out = resolveRecords([
      makeRecord({
        id: 'D5',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 7.0,
        replaces: 'D6',
      }),
      makeRecord({
        id: 'D6',
        kind: 'correction',
        subject: 'Asha',
        field: 'cgpa',
        value: 7.8,
        replaces: 'D5',
      }),
    ]);

    assert.equal(out.live.length, 0);
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D5', 'D6']);
    assert.ok(out.ignored.some((i) => /cyclic/i.test(i.reason)));
  });

  it('10. correction without explicit target links to most recent earlier same-subject, same-field record', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.0 }),
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: null }),
    ]);

    // D3 replaces the most recent earlier record (D2); untouched D1 (7.0) conflicts with D3 (6.8).
    assert.ok(out.ignored.some((i) => i.id === 'D2' && /D3/.test(i.reason)));
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D1', 'D3']);
  });

  it('10b. correction without explicit target replaces single earlier same-subject, same-field record cleanly', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: null }),
    ]);

    assert.deepEqual(out.live.map((r) => r.id), ['D3']);
    assert.equal(out.conflicts.length, 0);
    assert.ok(out.ignored.some((i) => i.id === 'D2' && /D3/.test(i.reason)));
  });

  it('11. explicit target ID takes priority over implicit fallback', () => {
    const out = resolveRecords([
      makeRecord({ id: 'D1', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.0 }),
      makeRecord({ id: 'D2', kind: 'student_fact', subject: 'Asha', field: 'cgpa', value: 7.2 }),
      makeRecord({ id: 'D3', kind: 'correction', subject: 'Asha', field: 'cgpa', value: 6.8, replaces: 'D1' }),
    ]);

    // D3 explicitly replaced D1, so D2 was NOT replaced by fallback -> D2 and D3 conflict!
    assert.equal(out.conflicts.length, 1);
    assert.deepEqual(out.conflicts[0].ids.sort(), ['D2', 'D3']);
    assert.ok(out.ignored.some((i) => i.id === 'D1'));
  });
});
