const { Schema, model } = require('mongoose');
const { STATUSES, SEVERITIES, TIMELINE_TYPES } = require('../domain/lifecycle');

// One entry in the audit trail. Entries are only ever appended, never edited.
const timelineEntrySchema = new Schema(
  {
    type: { type: String, enum: TIMELINE_TYPES, required: true },
    from: { type: String }, // previous value (status, assignee name, ...) when relevant
    to: { type: String },   // new value when relevant
    message: { type: String },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const incidentSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    severity: { type: String, enum: SEVERITIES, required: true },
    status: { type: String, enum: STATUSES, required: true, default: 'triggered' },
    service: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    acknowledgedAt: { type: Date, default: null },
    mitigatedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    resolutionSummary: { type: String, trim: true, maxlength: 2000, default: null },
    timeline: { type: [timelineEntrySchema], default: [] },
    // Bumped on every save. Clients send the version they loaded so a stale page gets 409 CONFLICT.
    version: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true } // adds createdAt / updatedAt
);

module.exports = model('Incident', incidentSchema);
