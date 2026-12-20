import { STATUS_LABELS } from '../lib/format';

export const StatusBadge = ({ status }) => <span className={`badge status-${status}`}>{STATUS_LABELS[status] ?? status}</span>;

export const SeverityBadge = ({ severity }) => <span className={`badge sev sev-${severity}`}>{severity}</span>;
