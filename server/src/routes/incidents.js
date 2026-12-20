const { Router } = require('express');
const Incident = require('../models/Incident');
const User = require('../models/User');
const Service = require('../models/Service');
const { OPEN_STATUSES, allowedTransitions, planTransition } = require('../domain/lifecycle');
const { validate, validateIdParam } = require('../middleware/validate');
const { badRequest, notFound, conflict } = require('../lib/errors');
const schemas = require('../schemas/incident');

const router = Router();

const POPULATE = [
  { path: 'service', select: 'name' },
  { path: 'assignee', select: 'name email' },
  { path: 'reporter', select: 'name email' },
  { path: 'timeline.actor', select: 'name' },
];

// The client shows only the buttons the server says are valid, so the rules live in one place.
function toJson(incident) {
  const json = incident.toObject();
  json.allowedTransitions = allowedTransitions(incident.status);
  return json;
}

async function loadIncident(id) {
  const incident = await Incident.findById(id).populate(POPULATE);
  if (!incident) throw notFound('Incident not found');
  return incident;
}

// 409 CONFLICT: the client's copy is out of date. currentVersion is omitted when the change
// landed between our own load and save, because we don't know the new number.
const staleConflict = (yourVersion, currentVersion) =>
  conflict('Incident was changed since you loaded it; reload and try again', { yourVersion, currentVersion });

// Referenced ids must point at real documents; otherwise it's a 400, not a 500.
async function assertExists(Model, id, path) {
  if (id && !(await Model.exists({ _id: id }))) {
    throw badRequest('Invalid request body', [{ path, message: `No ${Model.modelName.toLowerCase()} with this id` }]);
  }
}

// GET /api/incidents?status=open|<status>
router.get('/', validate({ query: schemas.listQuery }), async (req, res) => {
  const { status } = req.validated.query;
  const filter = {};
  if (status === 'open') filter.status = { $in: OPEN_STATUSES };
  else if (status) filter.status = status;

  const incidents = await Incident.find(filter)
    .sort({ createdAt: -1 })
    .limit(200) // no pagination yet; see README limitations
    .select('-timeline')
    .populate(POPULATE.slice(0, 3))
    .lean();
  res.json(incidents);
});

// POST /api/incidents
router.post('/', validate({ body: schemas.createIncident }), async (req, res) => {
  const { title, description, severity, serviceId } = req.validated.body;
  await assertExists(Service, serviceId, 'serviceId');

  const now = new Date();
  const incident = await Incident.create({
    title,
    description,
    severity,
    service: serviceId,
    reporter: req.actor._id,
    status: 'triggered',
    timeline: [{ type: 'created', to: 'triggered', message: title, actor: req.actor._id, at: now }],
  });
  res.status(201).json(toJson(await incident.populate(POPULATE)));
});

router.get('/:id', validateIdParam, async (req, res) => {
  res.json(toJson(await loadIncident(req.params.id)));
});

// PATCH /api/incidents/:id: change severity or (un)assign. Status changes go through /transitions.
router.patch('/:id', validateIdParam, validate({ body: schemas.updateIncident }), async (req, res) => {
  const { severity, assigneeId } = req.validated.body;
  const incident = await loadIncident(req.params.id);
  await assertExists(User, assigneeId, 'assigneeId');

  const now = new Date();
  const actor = req.actor._id;
  const set = {};
  const timeline = [];
  const currentAssignee = incident.assignee ? String(incident.assignee._id) : null;

  if (severity !== undefined && severity !== incident.severity) {
    set.severity = severity;
    timeline.push({ type: 'updated', message: 'severity', from: incident.severity, to: severity, actor, at: now });
  }
  if (assigneeId !== undefined && assigneeId !== currentAssignee) {
    set.assignee = assigneeId;
    timeline.push({ type: 'assigned', from: currentAssignee, to: assigneeId, actor, at: now });
  }

  if (timeline.length === 0) return res.json(toJson(incident)); // nothing actually changed

  const updated = await Incident.findByIdAndUpdate(
    incident._id,
    { $set: set, $push: { timeline: { $each: timeline } }, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true }
  ).populate(POPULATE);
  if (!updated) throw notFound('Incident not found');
  res.json(toJson(updated));
});

// POST /api/incidents/:id/transitions  { to, note?, resolutionSummary? }
router.post('/:id/transitions', validateIdParam, validate({ body: schemas.transition }), async (req, res) => {
  const { version, ...input } = req.validated.body;
  const incident = await loadIncident(req.params.id);

  // Stale page check comes BEFORE the lifecycle rules: if the client acted on an old copy,
  // the honest answer is "it changed, reload", not "that move is invalid".
  if (version !== undefined && version !== incident.version) {
    throw staleConflict(version, incident.version);
  }

  const plan = planTransition(
    { status: incident.status, assignee: incident.assignee?._id ?? null },
    { ...input, actorId: req.actor._id },
    new Date()
  );

  const update = { $set: plan.set, $push: { timeline: { $each: plan.timeline } }, $inc: { version: 1 } };
  if (Object.keys(plan.unset).length > 0) update.$unset = plan.unset;

  // Only save if nothing changed since we loaded it. If someone else saved in between,
  // this matches nothing, we return 409 and the database is untouched.
  const updated = await Incident.findOneAndUpdate(
    { _id: incident._id, status: plan.from, version: incident.version },
    update,
    { returnDocument: 'after', runValidators: true }
  ).populate(POPULATE);

  if (!updated) throw staleConflict(incident.version, undefined);
  res.json(toJson(updated));
});

// POST /api/incidents/:id/notes  { message }
router.post('/:id/notes', validateIdParam, validate({ body: schemas.addNote }), async (req, res) => {
  const entry = { type: 'note', message: req.validated.body.message, actor: req.actor._id, at: new Date() };
  const updated = await Incident.findByIdAndUpdate(
    req.params.id,
    { $push: { timeline: entry }, $inc: { version: 1 } },
    { returnDocument: 'after' }
  ).populate(POPULATE);
  if (!updated) throw notFound('Incident not found');
  res.status(201).json(toJson(updated));
});

module.exports = router;
