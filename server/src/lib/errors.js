// One error type for everything the API reports on purpose.
// The error middleware turns it into { error: { code, message, details? } }.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details) => new AppError(400, 'VALIDATION_ERROR', message, details);
const invalidId = (message = 'Invalid id') => new AppError(400, 'INVALID_ID', message);
const unauthorized = (message) => new AppError(401, 'UNAUTHORIZED', message);
const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);
const invalidTransition = (message, details) => new AppError(409, 'INVALID_TRANSITION', message, details);
const conflict = (message, details) => new AppError(409, 'CONFLICT', message, details);

// Zod 4: every problem is in err.issues; we flatten each to { path, message }.
function zodDetails(zodError) {
  return zodError.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

module.exports = { AppError, badRequest, invalidId, unauthorized, notFound, invalidTransition, conflict, zodDetails };
