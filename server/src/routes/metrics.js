const { Router } = require('express');
const Incident = require('../models/Incident');
const { OPEN_STATUSES } = require('../domain/lifecycle');
const { windowStart, summarizeWindow, countOpen } = require('../domain/metrics');

const router = Router();

// GET /api/metrics: MTTA/MTTR over the last 30 days + open incidents of any age.
router.get('/', async (req, res) => {
  const now = new Date();
  const [recent, open] = await Promise.all([
    Incident.find({ createdAt: { $gte: windowStart(now) } }).select('createdAt acknowledgedAt resolvedAt').lean(),
    Incident.find({ status: { $in: OPEN_STATUSES } }).select('status severity').lean(),
  ]);
  res.json({ ...summarizeWindow(recent, now), open: countOpen(open), generatedAt: now });
});

module.exports = router;
