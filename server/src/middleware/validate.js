const { badRequest, invalidId, zodDetails } = require('../lib/errors');

// validate({ body, query }) parses each part with its zod schema.
// Express 5 makes req.query read-only, so parsed values go on req.validated instead.
function validate(schemas) {
  return (req, res, next) => {
    req.validated = req.validated || {};
    for (const part of ['body', 'query']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        throw badRequest(`Invalid request ${part}`, zodDetails(result.error));
      }
      req.validated[part] = result.data;
    }
    next();
  };
}

// Rejects malformed :id params with 400 INVALID_ID before they reach Mongoose.
function validateIdParam(req, res, next) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    throw invalidId(`"${req.params.id}" is not a valid id`);
  }
  next();
}

module.exports = { validate, validateIdParam };
