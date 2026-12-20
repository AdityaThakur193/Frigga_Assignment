const mongoose = require('mongoose');
const { AppError } = require('../lib/errors');
const { DomainError } = require('../domain/lifecycle');

function notFoundRoute(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}` } });
}

// Turns any thrown error into { error: { code, message, details? } }.
// Express 5 forwards errors from async handlers here automatically.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = 500;
  let body = { code: 'INTERNAL_ERROR', message: 'Something went wrong' };

  if (err instanceof AppError) {
    status = err.status;
    body = { code: err.code, message: err.message, details: err.details };
  } else if (err instanceof DomainError) {
    status = err.code === 'INVALID_TRANSITION' ? 409 : 400;
    body = { code: err.code, message: err.message, details: err.details };
  } else if (err.expose && err.status >= 400 && err.status < 500) {
    // express.json() client errors: bad JSON (400), bad compression (400), too large (413), bad charset (415)
    status = err.status;
    body = { code: 'VALIDATION_ERROR', message: err.type === 'entity.parse.failed' ? 'Request body is not valid JSON' : err.message };
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    body = {
      code: 'VALIDATION_ERROR',
      message: 'Invalid data',
      details: Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
    };
  } else {
    console.error(err);
  }

  if (body.details === undefined) delete body.details;
  res.status(status).json({ error: body });
}

module.exports = { notFoundRoute, errorHandler };
