export const STATUS_LABELS = {
  triggered: 'Triggered',
  acknowledged: 'Acknowledged',
  investigating: 'Investigating',
  mitigated: 'Mitigated',
  resolved: 'Resolved',
};

// Button text for moving from `from` to `to`.
export function actionLabel(from, to) {
  if (to === 'acknowledged') return 'Acknowledge';
  if (to === 'investigating') return from === 'resolved' ? 'Reopen' : from === 'mitigated' ? 'Back to investigating' : 'Start investigating';
  if (to === 'mitigated') return 'Mark mitigated';
  if (to === 'resolved') return 'Resolve';
  return to;
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined) return '—';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function formatDateTime(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

export function timeAgo(value) {
  const ms = Date.now() - new Date(value).getTime();
  return ms < 60000 ? 'just now' : `${formatDuration(ms)} ago`;
}
