// Incident lifecycle rules. Pure functions only: no database, no Express, no clock.
// Routes ask this module "what should change?" and then save the answer atomically.

const STATUSES = ['triggered', 'acknowledged', 'investigating', 'mitigated', 'resolved'];
const OPEN_STATUSES = STATUSES.filter((s) => s !== 'resolved');
const SEVERITIES = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
const TIMELINE_TYPES = ['created', 'status_changed', 'assigned', 'updated', 'note'];

// The only moves allowed. Anything not listed here is rejected with 409.
const TRANSITIONS = {
  triggered: ['acknowledged', 'resolved'],
  acknowledged: ['investigating', 'resolved'],
  investigating: ['mitigated', 'resolved'],
  mitigated: ['resolved', 'investigating'], // mitigation didn't hold
  resolved: ['investigating'], // reopen
};

class DomainError extends Error {
  // code is 'INVALID_TRANSITION' (409) or 'VALIDATION_ERROR' (400)
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function allowedTransitions(from) {
  return TRANSITIONS[from] ? [...TRANSITIONS[from]] : [];
}

function canTransition(from, to) {
  return allowedTransitions(from).includes(to);
}

const clean = (text) => (typeof text === 'string' ? text.trim() : '');

/**
 * Work out what a status change does to an incident, without saving anything.
 *
 * @param incident  current state: { status, assignee }
 * @param input     { to, actorId, note?, resolutionSummary? }
 * @param now       Date of the change (passed in so tests control time)
 * @returns { from, to, set, unset, timeline } ready for a MongoDB update
 * @throws  DomainError when the move is not allowed or required text is missing
 */
function planTransition(incident, input, now) {
  const from = incident.status;
  const { to, actorId } = input;
  const note = clean(input.note);
  const summary = clean(input.resolutionSummary);

  if (!canTransition(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `Cannot move an incident from ${from} to ${to}`, {
      from,
      to,
      allowed: allowedTransitions(from),
    });
  }
  if (to === 'resolved' && !summary) {
    throw new DomainError('VALIDATION_ERROR', 'A resolution summary is required to resolve an incident', [
      { path: 'resolutionSummary', message: 'Required when resolving' },
    ]);
  }
  const reopening = from === 'resolved';
  if (reopening && !note) {
    throw new DomainError('VALIDATION_ERROR', 'A note explaining why is required to reopen an incident', [
      { path: 'note', message: 'Required when reopening' },
    ]);
  }

  const set = { status: to };
  const unset = {};
  const timeline = [];

  if (to === 'acknowledged') {
    set.acknowledgedAt = now;
    // Whoever acknowledges takes ownership.
    const current = incident.assignee ? String(incident.assignee) : null;
    if (current !== String(actorId)) {
      set.assignee = actorId;
      timeline.push({ type: 'assigned', from: current, to: String(actorId), message: 'Self-assigned on acknowledge', actor: actorId, at: now });
    }
  }
  if (to === 'mitigated') set.mitigatedAt = now;
  if (to === 'resolved') {
    set.resolvedAt = now;
    set.resolutionSummary = summary;
  }
  if (reopening) {
    // acknowledgedAt stays: the incident was acknowledged once and MTTA should not change.
    unset.resolvedAt = '';
    unset.resolutionSummary = '';
  }

  timeline.unshift({
    type: 'status_changed',
    from,
    to,
    message: to === 'resolved' ? summary : note || undefined,
    actor: actorId,
    at: now,
  });

  return { from, to, set, unset, timeline };
}

module.exports = {
  STATUSES,
  OPEN_STATUSES,
  SEVERITIES,
  TIMELINE_TYPES,
  TRANSITIONS,
  DomainError,
  allowedTransitions,
  canTransition,
  planTransition,
};
