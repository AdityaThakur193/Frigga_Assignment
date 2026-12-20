const mongoose = require('mongoose');
const User = require('../models/User');
const { unauthorized } = require('../lib/errors');

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Every write must say who is acting via the X-User-Id header.
// This is attribution for the audit timeline, NOT authentication: anyone can send any id.
async function requireActorOnWrites(req, res, next) {
  if (READ_METHODS.has(req.method)) return next();

  const id = req.get('X-User-Id');
  if (!id) throw unauthorized('X-User-Id header is required for changes');
  if (!mongoose.isValidObjectId(id)) throw unauthorized('X-User-Id is not a valid user id');

  const user = await User.findById(id).lean();
  if (!user) throw unauthorized('X-User-Id does not match a known user');

  req.actor = user;
  next();
}

module.exports = { requireActorOnWrites };
