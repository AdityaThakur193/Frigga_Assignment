// Incident metrics. Pure functions over plain objects; the route does the querying.

const { OPEN_STATUSES, SEVERITIES } = require('./lifecycle');

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;

const ms = (date) => new Date(date).getTime();

function mean(values) {
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function windowStart(now, days = WINDOW_DAYS) {
  return new Date(ms(now) - days * DAY_MS);
}

/**
 * MTTA / MTTR for incidents created in the last `days` days.
 *  MTTA = mean(acknowledgedAt - createdAt) over incidents that were acknowledged
 *  MTTR = mean(resolvedAt - createdAt)     over incidents that are resolved
 * Each is null when there is nothing to average. Values are in milliseconds.
 */
function summarizeWindow(incidents, now, days = WINDOW_DAYS) {
  const since = ms(windowStart(now, days));
  const recent = incidents.filter((i) => ms(i.createdAt) >= since);

  const acked = recent.filter((i) => i.acknowledgedAt);
  const resolved = recent.filter((i) => i.resolvedAt);

  return {
    windowDays: days,
    created: recent.length,
    acknowledged: acked.length,
    resolved: resolved.length,
    mttaMs: mean(acked.map((i) => ms(i.acknowledgedAt) - ms(i.createdAt))),
    mttrMs: mean(resolved.map((i) => ms(i.resolvedAt) - ms(i.createdAt))),
  };
}

// Open incidents of any age, counted by severity.
function countOpen(incidents) {
  const open = incidents.filter((i) => OPEN_STATUSES.includes(i.status));
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  for (const i of open) bySeverity[i.severity] += 1;
  return { total: open.length, bySeverity };
}

module.exports = { DAY_MS, mean, windowStart, summarizeWindow, countOpen };
