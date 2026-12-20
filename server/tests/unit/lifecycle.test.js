const {
  STATUSES,
  TRANSITIONS,
  allowedTransitions,
  canTransition,
  planTransition,
  DomainError,
} = require('../../src/domain/lifecycle');

const NOW = new Date('2026-12-19T10:00:00Z');
const ACTOR = 'actor-1';
const OTHER = 'other-user';

function expectDomainError(fn, code) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Expected DomainError ${code}`);
}

describe('transition table', () => {
  test('allows exactly the documented moves', () => {
    const allowed = [];
    for (const from of STATUSES) for (const to of STATUSES) if (canTransition(from, to)) allowed.push(`${from}->${to}`);
    expect(allowed.sort()).toEqual(
      [
        'triggered->acknowledged',
        'triggered->resolved',
        'acknowledged->investigating',
        'acknowledged->resolved',
        'investigating->mitigated',
        'investigating->resolved',
        'mitigated->resolved',
        'mitigated->investigating',
        'resolved->investigating',
      ].sort()
    );
  });

  test('no status can move to itself or back to triggered', () => {
    for (const s of STATUSES) {
      expect(canTransition(s, s)).toBe(false);
      expect(canTransition(s, 'triggered')).toBe(false);
    }
  });

  test('allowedTransitions returns a copy and handles unknown statuses', () => {
    allowedTransitions('triggered').push('mitigated');
    expect(TRANSITIONS.triggered).not.toContain('mitigated');
    expect(allowedTransitions('nope')).toEqual([]);
  });
});

describe('planTransition', () => {
  test('rejects a move that is not in the table', () => {
    const err = expectDomainError(
      () => planTransition({ status: 'triggered' }, { to: 'mitigated', actorId: ACTOR }, NOW),
      'INVALID_TRANSITION'
    );
    expect(err.details).toEqual({ from: 'triggered', to: 'mitigated', allowed: ['acknowledged', 'resolved'] });
  });

  test('acknowledge sets acknowledgedAt and self-assigns the actor', () => {
    const plan = planTransition({ status: 'triggered', assignee: null }, { to: 'acknowledged', actorId: ACTOR }, NOW);
    expect(plan.set).toEqual({ status: 'acknowledged', acknowledgedAt: NOW, assignee: ACTOR });
    expect(plan.timeline.map((e) => e.type)).toEqual(['status_changed', 'assigned']);
    expect(plan.timeline[0]).toMatchObject({ from: 'triggered', to: 'acknowledged', actor: ACTOR, at: NOW });
  });

  test('acknowledge takes over from another assignee', () => {
    const plan = planTransition({ status: 'triggered', assignee: OTHER }, { to: 'acknowledged', actorId: ACTOR }, NOW);
    expect(plan.set.assignee).toBe(ACTOR);
    expect(plan.timeline[1]).toMatchObject({ type: 'assigned', from: OTHER, to: ACTOR });
  });

  test('acknowledge by the current assignee adds no assignment entry', () => {
    const plan = planTransition({ status: 'triggered', assignee: ACTOR }, { to: 'acknowledged', actorId: ACTOR }, NOW);
    expect(plan.set.assignee).toBeUndefined();
    expect(plan.timeline).toHaveLength(1);
  });

  test('mitigate sets mitigatedAt and keeps the note', () => {
    const plan = planTransition({ status: 'investigating' }, { to: 'mitigated', actorId: ACTOR, note: ' rolled back ' }, NOW);
    expect(plan.set).toEqual({ status: 'mitigated', mitigatedAt: NOW });
    expect(plan.timeline[0].message).toBe('rolled back');
  });

  test('resolve requires a non-blank summary', () => {
    expectDomainError(() => planTransition({ status: 'investigating' }, { to: 'resolved', actorId: ACTOR }, NOW), 'VALIDATION_ERROR');
    expectDomainError(
      () => planTransition({ status: 'investigating' }, { to: 'resolved', actorId: ACTOR, resolutionSummary: '   ' }, NOW),
      'VALIDATION_ERROR'
    );
  });

  test('resolve sets resolvedAt and the summary, also straight from triggered', () => {
    const plan = planTransition({ status: 'triggered' }, { to: 'resolved', actorId: ACTOR, resolutionSummary: 'False alarm' }, NOW);
    expect(plan.set).toEqual({ status: 'resolved', resolvedAt: NOW, resolutionSummary: 'False alarm' });
    expect(plan.set.acknowledgedAt).toBeUndefined();
    expect(plan.timeline[0].message).toBe('False alarm');
  });

  test('reopen requires a note', () => {
    expectDomainError(() => planTransition({ status: 'resolved' }, { to: 'investigating', actorId: ACTOR }, NOW), 'VALIDATION_ERROR');
  });

  test('reopen clears resolvedAt and summary but keeps acknowledgedAt', () => {
    const plan = planTransition({ status: 'resolved' }, { to: 'investigating', actorId: ACTOR, note: 'Came back' }, NOW);
    expect(plan.set).toEqual({ status: 'investigating' });
    expect(plan.unset).toEqual({ resolvedAt: '', resolutionSummary: '' });
    expect(plan.set).not.toHaveProperty('acknowledgedAt');
    expect(plan.timeline[0]).toMatchObject({ from: 'resolved', to: 'investigating', message: 'Came back' });
  });

  test('mitigated back to investigating needs no note', () => {
    const plan = planTransition({ status: 'mitigated' }, { to: 'investigating', actorId: ACTOR }, NOW);
    expect(plan.set).toEqual({ status: 'investigating' });
    expect(plan.unset).toEqual({});
  });
});
