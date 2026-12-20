// Request shapes, checked with zod before any route logic runs.
const { z } = require('zod');
const { STATUSES, SEVERITIES } = require('../domain/lifecycle');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id');

const createIncident = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(5000).default(''),
  severity: z.enum(SEVERITIES),
  serviceId: objectId,
});

// .strict(): unknown keys (e.g. "status") are rejected, so PATCH can't bypass the lifecycle.
const updateIncident = z
  .object({
    severity: z.enum(SEVERITIES).optional(),
    assigneeId: objectId.nullable().optional(), // null = unassign
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Provide at least one field to update' });

const transition = z
  .object({
    to: z.enum(STATUSES),
    note: z.string().trim().max(2000).optional(),
    resolutionSummary: z.string().trim().max(2000).optional(),
    version: z.number().int().min(0).optional(), // the version the client loaded; stale → 409 CONFLICT
  })
  .strict();

const addNote = z.object({ message: z.string().trim().min(1).max(2000) }).strict();

const listQuery = z.object({
  status: z.enum([...STATUSES, 'open']).optional(),
});

module.exports = { createIncident, updateIncident, transition, addNote, listQuery };
