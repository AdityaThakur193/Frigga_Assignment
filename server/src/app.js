const express = require('express');
const { requireActorOnWrites } = require('./middleware/actor');
const { notFoundRoute, errorHandler } = require('./middleware/errors');
const lookups = require('./routes/lookups');
const incidents = require('./routes/incidents');
const metrics = require('./routes/metrics');

// Builds the Express app without connecting or listening, so tests can use it with Supertest.
function createApp() {
  const app = express();

  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.use('/api', requireActorOnWrites);
  app.use('/api', lookups);
  app.use('/api/incidents', incidents);
  app.use('/api/metrics', metrics);

  app.use(notFoundRoute);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
