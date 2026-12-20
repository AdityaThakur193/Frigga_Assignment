const { DAY_MS, mean, summarizeWindow, countOpen } = require('../../src/domain/metrics');

const NOW = new Date('2026-12-19T12:00:00Z');
const MIN = 60 * 1000;
const ago = (ms) => new Date(NOW.getTime() - ms);
const after = (date, ms) => new Date(date.getTime() + ms);

describe('mean', () => {
  test('returns null for no values and rounds otherwise', () => {
    expect(mean([])).toBeNull();
    expect(mean([1, 2])).toBe(2); // 1.5 rounds to 2
  });
});

describe('summarizeWindow', () => {
  test('MTTA and MTTR are null when nothing was acknowledged or resolved', () => {
    const result = summarizeWindow([{ createdAt: ago(DAY_MS), status: 'triggered' }], NOW);
    expect(result).toEqual({ windowDays: 30, created: 1, acknowledged: 0, resolved: 0, mttaMs: null, mttrMs: null });
  });

  test('averages only over incidents that have the timestamp', () => {
    const a = ago(2 * DAY_MS);
    const b = ago(1 * DAY_MS);
    const c = ago(3 * DAY_MS);
    const incidents = [
      { createdAt: a, acknowledgedAt: after(a, 10 * MIN), resolvedAt: after(a, 60 * MIN) },
      { createdAt: b, acknowledgedAt: after(b, 20 * MIN), resolvedAt: null }, // still open
      { createdAt: c, acknowledgedAt: null, resolvedAt: after(c, 30 * MIN) }, // resolved without ack
    ];
    const result = summarizeWindow(incidents, NOW);
    expect(result.created).toBe(3);
    expect(result.acknowledged).toBe(2);
    expect(result.resolved).toBe(2);
    expect(result.mttaMs).toBe(15 * MIN); // (10 + 20) / 2
    expect(result.mttrMs).toBe(45 * MIN); // (60 + 30) / 2
  });

  test('ignores incidents created before the 30-day window', () => {
    const old = ago(31 * DAY_MS);
    const edge = ago(30 * DAY_MS); // exactly on the boundary counts
    const result = summarizeWindow(
      [
        { createdAt: old, acknowledgedAt: after(old, 999 * MIN) },
        { createdAt: edge, acknowledgedAt: after(edge, 5 * MIN) },
      ],
      NOW
    );
    expect(result.created).toBe(1);
    expect(result.mttaMs).toBe(5 * MIN);
  });
});

describe('countOpen', () => {
  test('counts every non-resolved incident by severity', () => {
    const result = countOpen([
      { status: 'triggered', severity: 'SEV1' },
      { status: 'investigating', severity: 'SEV1' },
      { status: 'mitigated', severity: 'SEV3' },
      { status: 'resolved', severity: 'SEV2' },
    ]);
    expect(result.total).toBe(3);
    expect(result.bySeverity).toEqual({ SEV1: 2, SEV2: 0, SEV3: 1, SEV4: 0 });
  });
});
