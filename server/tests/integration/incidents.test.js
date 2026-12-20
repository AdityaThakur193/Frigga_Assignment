const request = require('supertest');
const { createApp } = require('../../src/app');
const User = require('../../src/models/User');
const Service = require('../../src/models/Service');
const Incident = require('../../src/models/Incident');
const { startDb, clearDb, stopDb } = require('../helpers/db');

const app = createApp();
let asha;
let ben;
let checkout;

// First run downloads a MongoDB binary (hundreds of MB), so give setup plenty of time.
beforeAll(startDb, 10 * 60 * 1000);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  [asha, ben] = await User.insertMany([
    { name: 'Asha', email: 'asha@example.com' },
    { name: 'Ben', email: 'ben@example.com' },
  ]);
  checkout = await Service.create({ name: 'Checkout' });
});

const as = (user) => ({ 'X-User-Id': String(user._id) });

async function createIncident(overrides = {}) {
  const res = await request(app)
    .post('/api/incidents')
    .set(as(ben))
    .send({ title: 'Checkout 502s', severity: 'SEV1', serviceId: String(checkout._id), ...overrides });
  expect(res.status).toBe(201);
  return res.body;
}

const transition = (id, user, body) =>
  request(app).post(`/api/incidents/${id}/transitions`).set(as(user)).send(body);

describe('actor header', () => {
  test('writes without X-User-Id get 401', async () => {
    const res = await request(app).post('/api/incidents').send({ title: 'x' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  test('an unknown user id gets 401', async () => {
    const res = await request(app).post('/api/incidents').set('X-User-Id', '64b7f0c2a1b2c3d4e5f60718').send({});
    expect(res.status).toBe(401);
  });

  test('reads do not need the header', async () => {
    const res = await request(app).get('/api/incidents');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('creating and reading', () => {
  test('creates a triggered incident with a "created" timeline entry', async () => {
    const body = await createIncident();
    expect(body).toMatchObject({ status: 'triggered', severity: 'SEV1', assignee: null, description: '' });
    expect(body.reporter.name).toBe('Ben');
    expect(body.service.name).toBe('Checkout');
    expect(body.timeline).toHaveLength(1);
    expect(body.timeline[0]).toMatchObject({ type: 'created', to: 'triggered' });
    expect(body.allowedTransitions).toEqual(['acknowledged', 'resolved']);
    expect(await Incident.countDocuments()).toBe(1);
  });

  test('rejects an invalid body with VALIDATION_ERROR details', async () => {
    const res = await request(app).post('/api/incidents').set(as(ben)).send({ title: 'x', severity: 'SEV9', serviceId: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d) => d.path).sort()).toEqual(['serviceId', 'severity', 'title']);
    expect(await Incident.countDocuments()).toBe(0);
  });

  test('rejects a service id that does not exist', async () => {
    const res = await request(app)
      .post('/api/incidents')
      .set(as(ben))
      .send({ title: 'Checkout 502s', severity: 'SEV1', serviceId: '64b7f0c2a1b2c3d4e5f60718' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('serviceId');
  });

  test('malformed id is 400 INVALID_ID, missing incident is 404', async () => {
    const bad = await request(app).get('/api/incidents/not-an-id');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_ID');

    const missing = await request(app).get('/api/incidents/64b7f0c2a1b2c3d4e5f60718');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});

describe('lifecycle', () => {
  test('acknowledge sets acknowledgedAt and assigns the actor', async () => {
    const { _id } = await createIncident();
    const res = await transition(_id, asha, { to: 'acknowledged' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('acknowledged');
    expect(res.body.acknowledgedAt).toBeTruthy();
    expect(res.body.assignee.name).toBe('Asha');
    expect(res.body.timeline.map((e) => e.type)).toEqual(['created', 'status_changed', 'assigned']);
  });

  test('an invalid transition is 409 and leaves the database unchanged', async () => {
    const { _id } = await createIncident();
    const before = await Incident.findById(_id).lean();

    const res = await transition(_id, asha, { to: 'mitigated' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect(res.body.error.details.allowed).toEqual(['acknowledged', 'resolved']);

    expect(await Incident.findById(_id).lean()).toEqual(before);
  });

  test('two people acknowledging at once: one wins, the other gets 409', async () => {
    const { _id } = await createIncident();
    const results = await Promise.all([
      transition(_id, asha, { to: 'acknowledged' }),
      transition(_id, ben, { to: 'acknowledged' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);

    const saved = await Incident.findById(_id).lean();
    expect(saved.timeline.filter((e) => e.type === 'status_changed')).toHaveLength(1);
  });

  test('a stale acknowledge gets 409 CONFLICT from the version check, not INVALID_TRANSITION', async () => {
    const { _id } = await createIncident();

    // Both people open the incident page and see the same copy.
    const [ashaView, benView] = await Promise.all([
      request(app).get(`/api/incidents/${_id}`),
      request(app).get(`/api/incidents/${_id}`),
    ]);
    expect(ashaView.body).toMatchObject({ status: 'triggered', version: 0 });
    expect(benView.body).toMatchObject({ status: 'triggered', version: 0 });

    // Asha acknowledges first.
    const first = await transition(_id, asha, { to: 'acknowledged', version: ashaView.body.version });
    expect(first.status).toBe(200);
    expect(first.body.version).toBe(1);

    // Ben acts on his old copy. The incident is now 'acknowledged', so if the lifecycle rules
    // ran first this would be INVALID_TRANSITION; CONFLICT proves the version check ran first.
    const stale = await transition(_id, ben, { to: 'acknowledged', version: benView.body.version });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CONFLICT');
    expect(stale.body.error.details).toEqual({ yourVersion: 0, currentVersion: 1 });

    const saved = await Incident.findById(_id).lean();
    expect(saved.timeline.filter((e) => e.type === 'status_changed' && e.to === 'acknowledged')).toHaveLength(1);
    expect(String(saved.assignee)).toBe(String(asha._id));
    expect(saved.version).toBe(1);

    // Control: with a fresh version Ben gets past the version check and hits the lifecycle rule.
    const fresh = await transition(_id, ben, { to: 'acknowledged', version: 1 });
    expect(fresh.status).toBe(409);
    expect(fresh.body.error.code).toBe('INVALID_TRANSITION');
    expect((await Incident.findById(_id).lean()).version).toBe(1);
  });

  test('resolve needs a summary; full path through to resolved', async () => {
    const { _id } = await createIncident();
    await transition(_id, asha, { to: 'acknowledged' });
    await transition(_id, asha, { to: 'investigating' });
    await transition(_id, asha, { to: 'mitigated', note: 'Rolled back' });

    const noSummary = await transition(_id, asha, { to: 'resolved' });
    expect(noSummary.status).toBe(400);
    expect(noSummary.body.error.details[0].path).toBe('resolutionSummary');
    expect((await Incident.findById(_id)).status).toBe('mitigated');

    const res = await transition(_id, asha, { to: 'resolved', resolutionSummary: 'Bad config reverted' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'resolved', resolutionSummary: 'Bad config reverted' });
    expect(res.body.mitigatedAt).toBeTruthy();
    expect(res.body.resolvedAt).toBeTruthy();
    expect(res.body.allowedTransitions).toEqual(['investigating']);
  });

  test('reopen needs a note, keeps acknowledgedAt and clears resolution', async () => {
    const { _id } = await createIncident();
    const acked = await transition(_id, asha, { to: 'acknowledged' });
    await transition(_id, asha, { to: 'resolved', resolutionSummary: 'Fixed' });

    expect((await transition(_id, ben, { to: 'investigating' })).status).toBe(400);

    const res = await transition(_id, ben, { to: 'investigating', note: 'Errors are back' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('investigating');
    expect(res.body.acknowledgedAt).toBe(acked.body.acknowledgedAt);

    const saved = await Incident.findById(_id).lean();
    expect(saved).not.toHaveProperty('resolvedAt');
    expect(saved).not.toHaveProperty('resolutionSummary');
  });
});

describe('editing, notes and metrics', () => {
  test('PATCH rejects unknown fields such as status', async () => {
    const { _id } = await createIncident();
    const res = await request(app).patch(`/api/incidents/${_id}`).set(as(asha)).send({ status: 'resolved' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect((await Incident.findById(_id)).status).toBe('triggered');
  });

  test('PATCH assigns and records who did it; notes are appended', async () => {
    const { _id } = await createIncident();
    const assigned = await request(app).patch(`/api/incidents/${_id}`).set(as(ben)).send({ assigneeId: String(asha._id), severity: 'SEV2' });
    expect(assigned.status).toBe(200);
    expect(assigned.body.assignee.name).toBe('Asha');
    expect(assigned.body.severity).toBe('SEV2');
    expect(assigned.body.version).toBe(1);
    expect(assigned.body.timeline.slice(1).map((e) => e.type).sort()).toEqual(['assigned', 'updated']);

    const noted = await request(app).post(`/api/incidents/${_id}/notes`).set(as(asha)).send({ message: '  Looking at logs  ' });
    expect(noted.status).toBe(201);
    expect(noted.body.timeline.at(-1)).toMatchObject({ type: 'note', message: 'Looking at logs' });
    expect(noted.body.timeline.at(-1).actor.name).toBe('Asha');
    expect(noted.body.version).toBe(2);
  });

  test('metrics compute MTTA/MTTR over the last 30 days and count all open incidents', async () => {
    const MIN = 60 * 1000;
    const DAY = 24 * 60 * MIN;
    const now = Date.now();
    const base = { severity: 'SEV2', service: checkout._id, reporter: ben._id };
    const at = (ms) => new Date(now - ms);
    await Incident.insertMany(
      [
        { ...base, title: 'Resolved', status: 'resolved', createdAt: at(DAY), acknowledgedAt: at(DAY - 10 * MIN), resolvedAt: at(DAY - 60 * MIN), resolutionSummary: 'ok' },
        { ...base, title: 'Open acked', status: 'investigating', createdAt: at(DAY), acknowledgedAt: at(DAY - 20 * MIN) },
        { ...base, title: 'Old open', status: 'triggered', severity: 'SEV1', createdAt: at(40 * DAY) },
        { ...base, title: 'Old resolved', status: 'resolved', createdAt: at(40 * DAY), acknowledgedAt: at(40 * DAY - 999 * MIN), resolvedAt: at(39 * DAY), resolutionSummary: 'ok' },
      ],
      { timestamps: false }
    );

    const res = await request(app).get('/api/metrics');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ windowDays: 30, created: 2, acknowledged: 2, resolved: 1, mttaMs: 15 * MIN, mttrMs: 60 * MIN });
    expect(res.body.open.total).toBe(2); // includes the 40-day-old one
    expect(res.body.open.bySeverity.SEV1).toBe(1);
  });

  test('a body over the 100kb limit is 413, not 500', async () => {
    const res = await request(app).post('/api/incidents').set(as(ben)).send({ title: 'x'.repeat(150 * 1024) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('unknown routes return the error envelope', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'No route for GET /api/nope' } });
  });
});
